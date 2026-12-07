import type { AppEnv } from "@ttz/config";
import type { Prisma, PrismaClient } from "@ttz/database";
import {
  groupReportsBySharedFightEvidence,
  type WarcraftLogsClient,
  type WclFight,
  type WclGuildAttendanceReport,
} from "@ttz/warcraft-logs";
import { matchVerifiedWclActor } from "./wcl-character-matching";

const NO_SIGNUP_INTENT = 3;
const SIGNUP_INTENT_LEAVE = 2;
const ATTENDANCE_PRESENT = 1;
const ATTENDANCE_UNEXCUSED_ABSENCE = 4;
const ATTENDANCE_BENCH = 5;
const WCL_REFRESH_INTERVAL_MS = 24 * 60 * 60_000;
const WCL_ATTENDANCE_PAGE_LIMIT = 25;
const WCL_ATTENDANCE_MAX_PAGES = 100;

interface PlanDifficultyEvidence {
  excludedActorIds: Set<number>;
  mixedDifficulty: boolean;
}

/** 提取匹配难度的 Boss 战斗证据；没有这类战斗的报告不计入计划。 */
export function getPlanDifficultyEvidence(
  fights: readonly WclFight[],
  planDifficulty: number,
): PlanDifficultyEvidence | null {
  const wclDifficulty = planDifficulty === 2 ? 4 : planDifficulty === 3 ? 5 : null;
  if (wclDifficulty === null) throw new Error(`Unsupported raid plan difficulty ${planDifficulty}`);
  const bossFights = fights.filter((fight) => fight.encounterID > 0);
  if (bossFights.some((fight) => !fight.difficulty)) {
    throw new Error("WCL report did not return difficulty for all boss fights");
  }
  const matchingFights = bossFights.filter((fight) => fight.difficulty === wclDifficulty);
  if (!matchingFights.length) return null;
  const mixedDifficulty = matchingFights.length !== bossFights.length;
  if (mixedDifficulty && bossFights.some((fight) => !fight.friendlyPlayers?.length)) {
    throw new Error("WCL report did not return player lists for mixed-difficulty fights");
  }
  const matchingActorIds = new Set(matchingFights.flatMap((fight) => fight.friendlyPlayers ?? []));
  const otherDifficultyActorIds = new Set(
    bossFights.filter((fight) => fight.difficulty !== wclDifficulty).flatMap((fight) => fight.friendlyPlayers ?? []),
  );
  return {
    excludedActorIds: new Set([...otherDifficultyActorIds].filter((actorId) => !matchingActorIds.has(actorId))),
    mixedDifficulty,
  };
}

type GuildAttendanceClient = Pick<WarcraftLogsClient, "getGuildAttendancePage" | "getReport">;

/** 执行报名截止快照、活动自动结束和 WCL 出勤刷新。 */
export async function runActivityMaintenance(
  prisma: PrismaClient,
  wcl: GuildAttendanceClient,
  env: AppEnv,
  now = new Date(),
  forcePlanId?: bigint,
) {
  const snapshotsCreated = await snapshotDueSignups(prisma, now);
  const activitiesFinished = await finishDueActivities(prisma, now);
  const guildAttendanceReports = await syncGuildAttendanceForPlans(prisma, wcl, env, now, forcePlanId);
  const activityAttendanceLinks = await linkFinishedActivitiesToWclReports(prisma, now);
  return { snapshotsCreated, activitiesFinished, guildAttendanceReports, activityAttendanceLinks };
}

/** 仅轮询指定活动，供定向联调使用；不会结束或初始化其他活动。 */
export async function runActivityAttendancePoll(
  prisma: PrismaClient,
  wcl: GuildAttendanceClient,
  env: AppEnv,
  activityId: bigint,
  now = new Date(),
): Promise<number> {
  const activity = await prisma.activity.findUnique({
    where: { id: activityId },
    select: { activity_raid_ext: { select: { progress_plan_id: true } } },
  });
  if (!activity?.activity_raid_ext?.progress_plan_id) return 0;
  const planId = activity.activity_raid_ext.progress_plan_id;
  const reportCount = await syncGuildAttendanceForPlans(prisma, wcl, env, now, planId);
  await linkGuildAttendanceReportsToActivity(prisma, activityId, now);
  await linkFinishedActivitiesToWclReports(prisma, now, planId);
  return reportCount;
}

export async function linkFinishedActivitiesToWclReports(
  prisma: PrismaClient,
  now: Date,
  planId?: bigint,
): Promise<number> {
  const activities = await prisma.activity.findMany({
    where: {
      status: 2,
      attendanceEnabled: 1,
      endAt: { lte: now },
      typeDefinition: { code: "raid_progress" },
      activity_raid_ext: { is: { progress_plan_id: { not: null } } },
      ...(planId ? { activity_raid_ext: { is: { progress_plan_id: planId } } } : {}),
    },
    orderBy: { endAt: "asc" },
    take: 100,
    select: { id: true },
  });
  let linkedReportCount = 0;
  for (const activity of activities) {
    linkedReportCount += await linkGuildAttendanceReportsToActivity(prisma, activity.id, now);
  }
  return linkedReportCount;
}

/** 将已同步的公会报告映射到指定活动时间窗口；不为活动注册专属 WCL 报告，也不影响计划级 WCL 出勤。 */
export async function linkGuildAttendanceReportsToActivity(
  prisma: PrismaClient,
  activityId: bigint,
  now = new Date(),
): Promise<number> {
  const activity = await prisma.activity.findUnique({
    where: { id: activityId },
    select: {
      creator: true,
      beginAt: true,
      endAt: true,
      activity_raid_ext: { select: { progress_plan_id: true } },
    },
  });
  const planId = activity?.activity_raid_ext?.progress_plan_id;
  if (!activity || !planId) return 0;
  const from = activity.beginAt.valueOf() - 2 * 60 * 60_000;
  const to = activity.endAt.valueOf() + 3 * 60 * 60_000;
  const reports = await prisma.wclGuildAttendanceReport.findMany({
    where: {
      progressPlanId: planId,
      status: 1,
      startedAt: { gte: new Date(from), lte: new Date(to) },
    },
    select: {
      id: true,
      reportCode: true,
      startedAt: true,
      members: { select: { userId: true, characterId: true, status: true } },
    },
  });
  const absenceGroups = await prisma.raidProgressPlan.findUnique({
    where: { id: planId },
    select: {
      guildGroups: {
        where: { inactiveAt: null },
        select: { groupId: true },
      },
    },
  });
  const reportCodes = reports.map((report) => report.reportCode);
  const evidence = reportCodes.length
    ? await prisma.wclReportFightEvidence.findMany({
        where: { reportCode: { in: reportCodes }, attempt: { progressPlanId: planId } },
        select: { reportCode: true, attemptId: true },
      })
    : [];
  const duplicateGroups = groupReportsBySharedFightEvidence(
    evidence.map((fight) => ({ reportCode: fight.reportCode, fightKey: fight.attemptId.toString() })),
  );
  const sessions = buildReportSessions(reportCodes, duplicateGroups);
  const reportByCode = new Map(reports.map((report) => [report.reportCode, report] as const));
  const candidates = new Map<bigint, { characterId: bigint | null; status: number; reportCode: string | null }>();
  for (const sessionCodes of sessions) {
    const sessionReports = sessionCodes.flatMap((code) => {
      const report = reportByCode.get(code);
      return report ? [report] : [];
    });
    const startedAt = sessionReports.map((report) => report.startedAt).sort((a, b) => a.valueOf() - b.valueOf())[0];
    if (!startedAt) continue;
    const groupIds = absenceGroups?.guildGroups.map((relation) => relation.groupId) ?? [];
    const memberships = groupIds.length
      ? await prisma.guildGroupMember.findMany({
          where: { groupId: { in: groupIds }, group: { isActive: 1 }, user: { isApproved: 1, status: 1 } },
          select: { userId: true },
        })
      : [];
    const statusByUser = new Map<bigint, { characterId: bigint | null; status: number; reportCode: string | null }>();
    for (const { userId } of memberships) {
      statusByUser.set(userId, { characterId: null, status: ATTENDANCE_UNEXCUSED_ABSENCE, reportCode: null });
    }
    for (const report of sessionReports) {
      for (const member of report.members) {
        const current = statusByUser.get(member.userId);
        if (!current || wclAttendancePriority(member.status) > wclAttendancePriority(current.status)) {
          statusByUser.set(member.userId, {
            characterId: member.characterId,
            status: member.status,
            reportCode: report.reportCode,
          });
        }
      }
    }
    for (const [userId, incoming] of statusByUser) {
      const current = candidates.get(userId);
      if (!current || wclAttendancePriority(incoming.status) > wclAttendancePriority(current.status)) {
        candidates.set(userId, incoming);
      }
    }
  }
  if (!candidates.size) return 0;
  const activityReportIds = await prisma.wclReport.findMany({
    where: {
      activityId,
      reportCode: { in: [...new Set([...candidates.values()].flatMap((candidate) => candidate.reportCode ?? []))] },
    },
    select: { id: true, reportCode: true },
  });
  const wclReportIdByCode = new Map(activityReportIds.map((report) => [report.reportCode, report.id] as const));
  const attendanceUpdatedBy = activity.creator;
  await prisma.$transaction(async (transaction) => {
    for (const [userId, candidate] of candidates) {
      const data = {
        characterId: candidate.characterId,
        wclReportId: candidate.reportCode ? (wclReportIdByCode.get(candidate.reportCode) ?? null) : null,
        status: candidate.status,
        source: 1,
        recordedBy: attendanceUpdatedBy,
        recordedAt: now,
      };
      await transaction.attendanceRecord.createMany({
        data: [{ activityId, userId, ...data }],
        skipDuplicates: true,
      });
      await transaction.attendanceRecord.updateMany({
        where: { activityId, userId, manuallyConfirmed: false },
        data,
      });
    }
  });
  return reports.length;
}

/** 每日独立轮询当前进度计划关联的 WCL Guild Tag 报告，不依赖是否存在对应活动。 */
export async function syncGuildAttendanceForPlans(
  prisma: PrismaClient,
  wcl: GuildAttendanceClient,
  env: AppEnv,
  now = new Date(),
  forcePlanId?: bigint,
): Promise<number> {
  const refreshBefore = new Date(now.valueOf() - WCL_REFRESH_INTERVAL_MS);
  const plans = await prisma.raidProgressPlan.findMany({
    where: {
      status: { in: ["ACTIVE", "COMPLETED"] },
      ...(forcePlanId
        ? { id: forcePlanId }
        : {
            OR: [{ wclAttendanceLastSyncedAt: null }, { wclAttendanceLastSyncedAt: { lte: refreshBefore } }],
          }),
      guildGroups: {
        some: { inactiveAt: null, group: { wclGuildTagId: { not: null }, isActive: 1 } },
      },
    },
    include: {
      raid: { select: { wclZoneId: true } },
      guildGroups: {
        where: { inactiveAt: null, group: { isActive: 1, wclGuildTagId: { not: null } } },
        include: { group: { select: { wclGuildTagId: true } } },
      },
    },
  });
  if (!plans.length) return 0;

  const verifiedCharacters = await prisma.character.findMany({
    where: { isRetired: 0, wclVerificationStatus: 2, user: { isApproved: 1, status: 1 } },
    select: {
      id: true,
      userId: true,
      name: true,
      serverName: true,
      wclVerificationStatus: true,
    },
  });
  let processedCount = 0;

  for (const plan of plans) {
    const zoneId = plan.raid.wclZoneId;
    if (zoneId === null) continue;
    const tags = [...new Set(plan.guildGroups.flatMap(({ group }) => group.wclGuildTagId ?? []))];
    const reports = new Map<string, { report: WclGuildAttendanceReport; guildTagId: number }>();
    let pageLimitReached = false;
    for (const guildTagId of tags) {
      for (let page = 1; page <= WCL_ATTENDANCE_MAX_PAGES; page += 1) {
        const result = await wcl.getGuildAttendancePage({
          guildId: env.WCL_GUILD_ID,
          zoneId,
          guildTagId,
          page,
          limit: WCL_ATTENDANCE_PAGE_LIMIT,
          region: env.WCL_REGION,
        });
        for (const report of result.reports) {
          if (report.zone?.id === zoneId) reports.set(report.code, { report, guildTagId });
        }
        if (!result.hasMorePages) break;
        if (page === WCL_ATTENDANCE_MAX_PAGES) pageLimitReached = true;
      }
    }

    let allReportsProcessed = !pageLimitReached;
    for (const { report, guildTagId } of reports.values()) {
      const existing = await prisma.wclGuildAttendanceReport.upsert({
        where: { progressPlanId_reportCode: { progressPlanId: plan.id, reportCode: report.code } },
        create: {
          progressPlanId: plan.id,
          reportCode: report.code,
          guildTagId,
          zoneId,
          startedAt: new Date(toEpochMilliseconds(report.startTime)),
          lastSeenAt: now,
        },
        update: {
          guildTagId,
          zoneId,
          startedAt: new Date(toEpochMilliseconds(report.startTime)),
          lastSeenAt: now,
        },
        select: { id: true },
      });
      try {
        const reportDetails = await wcl.getReport(report.code);
        const difficultyEvidence = getPlanDifficultyEvidence(reportDetails.fights, plan.difficulty);
        if (!difficultyEvidence) {
          await prisma.$transaction(async (transaction) => {
            await transaction.wclGuildAttendanceMember.deleteMany({ where: { reportId: existing.id } });
            await transaction.wclGuildAttendanceReport.update({
              where: { id: existing.id },
              data: { status: 3, importedAt: now, errorMessage: null },
            });
          });
          processedCount += 1;
          continue;
        }
        const matchedByActor = new Map<
          number,
          { userId: bigint; characterId: bigint; characterName: string; realm: string; status: number }
        >();
        for (const player of report.players) {
          const matchingActors = reportDetails.actors.filter(
            (actor) =>
              // 单难度保留 WCL 报告级替补；混合难度排除明确只打了其他难度的角色。
              !difficultyEvidence.excludedActorIds.has(actor.id) &&
              normalize(actor.name) === normalize(player.name) &&
              normalize(actor.subType ?? "") === normalize(player.type),
          );
          const characterMatches = matchingActors.flatMap((actor) => {
            const character = matchVerifiedWclActor(actor, verifiedCharacters);
            return character ? [{ actor, character }] : [];
          });
          const incomingStatus = player.presence === 1 ? ATTENDANCE_PRESENT : ATTENDANCE_BENCH;
          for (const { actor, character } of characterMatches) {
            const previous = matchedByActor.get(actor.id);
            if (!previous || (incomingStatus === ATTENDANCE_PRESENT && previous.status === ATTENDANCE_BENCH)) {
              matchedByActor.set(actor.id, {
                userId: character.userId,
                characterId: character.id,
                characterName: character.name,
                realm: character.serverName,
                status: incomingStatus,
              });
            }
          }
        }

        await prisma.$transaction(async (transaction) => {
          await transaction.wclGuildAttendanceMember.deleteMany({ where: { reportId: existing.id } });
          if (matchedByActor.size) {
            await transaction.wclGuildAttendanceMember.createMany({
              data: [...matchedByActor].map(([actorId, member]) => ({
                reportId: existing.id,
                actorId,
                userId: member.userId,
                characterId: member.characterId,
                characterNameSnapshot: member.characterName,
                realmSnapshot: member.realm,
                status: member.status,
              })),
            });
          }
          await transaction.wclGuildAttendanceReport.update({
            where: { id: existing.id },
            data: { status: 1, importedAt: now, errorMessage: null },
          });
        });
        processedCount += 1;
      } catch (error) {
        allReportsProcessed = false;
        await prisma.wclGuildAttendanceReport.update({
          where: { id: existing.id },
          data: {
            status: 2,
            errorMessage: error instanceof Error ? error.message.slice(0, 1000) : "WCL 报告出勤同步失败",
          },
        });
      }
    }
    if (allReportsProcessed) {
      await prisma.raidProgressPlan.update({
        where: { id: plan.id },
        data: { wclAttendanceLastSyncedAt: now },
      });
    }
  }

  return processedCount;
}

/** 报名率成员分母按截止时有效的身份组成员关系去重，并冻结其报名意图。 */
export async function snapshotDueSignups(prisma: PrismaClient, now: Date): Promise<number> {
  const activities = await prisma.activity.findMany({
    where: {
      status: { in: [1, 2] },
      signupDeadline: { lte: now },
      signupSnapshotCompletedAt: null,
      activity_raid_ext: {
        is: { progress_plan_id: { not: null } },
      },
    },
    select: {
      id: true,
      signupDeadline: true,
      activity_raid_ext: { select: { progress_plan_id: true } },
    },
  });
  let createdCount = 0;
  for (const activity of activities) {
    const progressPlanId = activity.activity_raid_ext?.progress_plan_id;
    const deadline = activity.signupDeadline;
    if (!progressPlanId || !deadline) continue;
    const groups = await prisma.guildGroupProgressPlan.findMany({
      where: {
        progressPlanId,
        activeFrom: { lte: deadline },
        OR: [{ inactiveAt: null }, { inactiveAt: { gt: deadline } }],
      },
      select: { groupId: true },
    });
    const groupIds = groups.map((group) => group.groupId);
    if (!groupIds.length) {
      await prisma.activity.updateMany({
        where: { id: activity.id, signupSnapshotCompletedAt: null },
        data: { signupSnapshotCompletedAt: now },
      });
      continue;
    }
    const memberships = await prisma.guildGroupMembershipHistory.findMany({
      where: {
        groupId: { in: groupIds },
        joinedAt: { lte: deadline },
        OR: [{ leftAt: null }, { leftAt: { gt: deadline } }],
      },
      select: { userId: true, groupId: true },
    });
    const groupIdsByUser = new Map<bigint, Set<bigint>>();
    for (const membership of memberships) {
      const userGroups = groupIdsByUser.get(membership.userId) ?? new Set<bigint>();
      userGroups.add(membership.groupId);
      groupIdsByUser.set(membership.userId, userGroups);
    }
    if (!groupIdsByUser.size) {
      await prisma.activity.updateMany({
        where: { id: activity.id, signupSnapshotCompletedAt: null },
        data: { signupSnapshotCompletedAt: now },
      });
      continue;
    }
    const signups = await prisma.activitySignup.findMany({
      where: { activityId: activity.id, userId: { in: [...groupIdsByUser.keys()] } },
      select: { userId: true, signupIntent: true, status: true },
    });
    const intentByUser = new Map(signups.map((signup) => [signup.userId, snapshotSignupIntent(signup)] as const));
    await prisma.$transaction(async (transaction) => {
      await transaction.activitySignupSnapshot.createMany({
        data: [...groupIdsByUser].map(([userId]) => ({
          activityId: activity.id,
          progressPlanId,
          userId,
          signupIntent: intentByUser.get(userId) ?? NO_SIGNUP_INTENT,
          snapshotAt: deadline,
        })),
        skipDuplicates: true,
      });
      const snapshots = await transaction.activitySignupSnapshot.findMany({
        where: { activityId: activity.id, userId: { in: [...groupIdsByUser.keys()] } },
        select: { id: true, userId: true },
      });
      const snapshotIdByUser = new Map(snapshots.map((snapshot) => [snapshot.userId, snapshot.id] as const));
      const snapshotGroups = [...groupIdsByUser].flatMap(([userId, membershipGroupIds]) => {
        const snapshotId = snapshotIdByUser.get(userId);
        return snapshotId ? [...membershipGroupIds].map((groupId) => ({ snapshotId, groupId })) : [];
      });
      if (snapshotGroups.length) {
        await transaction.activitySignupSnapshotGroup.createMany({ data: snapshotGroups, skipDuplicates: true });
      }
      await transaction.activity.updateMany({
        where: { id: activity.id, signupSnapshotCompletedAt: null },
        data: { signupSnapshotCompletedAt: now },
      });
    });
    createdCount += groupIdsByUser.size;
  }
  return createdCount;
}

/** end_at 到达后幂等结束活动，并以报名截止快照初始化出勤记录。 */
export async function finishDueActivities(prisma: PrismaClient, now: Date): Promise<number> {
  const due = await prisma.activity.findMany({
    where: { status: 1, endAt: { lte: now } },
    select: { id: true },
  });
  let finishedCount = 0;
  for (const { id } of due) {
    const didFinish = await prisma.$transaction(async (transaction) => {
      const transition = await transaction.activity.updateMany({
        where: { id, status: 1, endAt: { lte: now } },
        data: { status: 2, finishedAt: now, version: { increment: 1 } },
      });
      if (!transition.count) return false;
      await createAttendanceRecordsForSnapshotMembers(transaction, id, now);
      return true;
    });
    if (didFinish) finishedCount += 1;
  }
  // 处理旧版人工结束的活动：首次自动维护也会补齐缺失的快照成员记录。
  const finished = await prisma.activity.findMany({
    where: {
      status: 2,
      attendanceEnabled: 1,
      typeDefinition: { code: "raid_progress" },
      signupSnapshots: { some: {} },
      attendanceRecords: { none: {} },
    },
    select: { id: true },
  });
  for (const activity of finished) await createAttendanceRecordsForSnapshotMembers(prisma, activity.id, now);
  return finishedCount;
}

async function createAttendanceRecordsForSnapshotMembers(
  prisma: PrismaClient | Prisma.TransactionClient,
  activityId: bigint,
  now: Date,
) {
  const activity = await prisma.activity.findUnique({
    where: { id: activityId },
    select: { creator: true, attendanceEnabled: true, typeDefinition: { select: { code: true } } },
  });
  if (activity?.attendanceEnabled !== 1 || activity.typeDefinition.code !== "raid_progress") return;
  const [snapshots, signups] = await Promise.all([
    prisma.activitySignupSnapshot.findMany({
      where: { activityId },
      select: { userId: true, signupIntent: true },
    }),
    prisma.activitySignup.findMany({
      where: { activityId },
      select: {
        userId: true,
        id: true,
        status: true,
        characterId: true,
        preferredRole: true,
        preferredSpecId: true,
        character: { select: { name: true, serverName: true } },
      },
    }),
  ]);
  const signupByUser = new Map(signups.map((signup) => [signup.userId, signup] as const));
  const rows = snapshots.map((snapshot) => {
    const signup = signupByUser.get(snapshot.userId);
    const rostered = signup?.status === 1 || signup?.status === 2;
    const intent = signup?.status === 3 || signup?.status === 4 ? NO_SIGNUP_INTENT : snapshot.signupIntent;
    return {
      activityId,
      signupId: rostered ? signup.id : null,
      userId: snapshot.userId,
      characterId: rostered ? (signup.characterId ?? null) : null,
      specId: rostered ? (signup.preferredSpecId ?? null) : null,
      characterNameSnapshot: rostered ? (signup.character?.name ?? null) : null,
      realmSnapshot: rostered ? (signup.character?.serverName ?? null) : null,
      roleSnapshot: rostered ? (signup.preferredRole ?? null) : null,
      status: intent === SIGNUP_INTENT_LEAVE ? 3 : intent === NO_SIGNUP_INTENT ? 6 : signup?.status === 2 ? 5 : 0,
      source: 0,
      recordedBy: activity.creator,
      recordedAt: now,
    };
  });
  if (rows.length) await prisma.attendanceRecord.createMany({ data: rows, skipDuplicates: true });
}

export function snapshotSignupIntent(signup?: { status: number; signupIntent: number }): number {
  if (!signup || signup.status === 3 || signup.status === 4) return NO_SIGNUP_INTENT;
  return signup.signupIntent;
}

export function toEpochMilliseconds(value: number): number {
  return value < 1_000_000_000_000 ? value * 1000 : value;
}

function buildReportSessions(reportCodes: string[], duplicateGroups: string[][]): string[][] {
  const groupedCodes = new Set(duplicateGroups.flat());
  return [
    ...duplicateGroups,
    ...reportCodes.filter((reportCode) => !groupedCodes.has(reportCode)).map((reportCode) => [reportCode]),
  ];
}

function wclAttendancePriority(status: number): number {
  if (status === ATTENDANCE_PRESENT) return 3;
  if (status === ATTENDANCE_BENCH) return 2;
  return 1;
}

function normalize(value: string): string {
  return value.normalize("NFKC").replace(/[\s-]/g, "").toLocaleLowerCase("en-US");
}
