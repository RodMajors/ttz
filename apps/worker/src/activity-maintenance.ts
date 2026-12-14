import type { AppEnv } from "@ttz/config";
import type { PrismaClient } from "@ttz/database";
import type { WarcraftLogsClient, WclFight, WclGuildAttendanceReport } from "@ttz/warcraft-logs";
import { matchVerifiedWclActor } from "./wcl-character-matching";

const NO_SIGNUP_INTENT = 3;
const ATTENDANCE_PRESENT = 1;
const ATTENDANCE_BENCH = 5;
const WCL_REFRESH_INTERVAL_MS = 24 * 60 * 60_000;
const WCL_ATTENDANCE_PAGE_LIMIT = 25;
const WCL_ATTENDANCE_MAX_PAGES = 100;

interface PlanDifficultyEvidence {
  excludedActorIds: Set<number>;
  mixedDifficulty: boolean;
}

/** 从纳入团本进度的 Boss 战斗中提取难度及参与者证据。 */
export function getPlanDifficultyEvidence(
  fights: readonly WclFight[],
  planDifficulty: number,
  encounterIds: ReadonlySet<number>,
): PlanDifficultyEvidence | null {
  const wclDifficulty = planDifficulty === 2 ? 4 : planDifficulty === 3 ? 5 : null;
  if (wclDifficulty === null) throw new Error(`Unsupported raid plan difficulty ${planDifficulty}`);
  const bossFights = fights.filter((fight) => encounterIds.has(fight.encounterID));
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
  return { snapshotsCreated, activitiesFinished, guildAttendanceReports };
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
  return syncGuildAttendanceForPlans(prisma, wcl, env, now, planId);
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
      raid: {
        select: {
          wclZoneId: true,
          bosses: { where: { excludeFromProgress: false }, select: { wcl_id: true } },
        },
      },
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
    const encounterIds = new Set(plan.raid.bosses.map((boss) => boss.wcl_id));
    if (zoneId === null || !encounterIds.size) continue;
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
        select: { id: true, status: true },
      });
      try {
        const reportDetails = await getAttendanceReportDetails(wcl, report.code, env.WCL_REGION);
        const difficultyEvidence = getPlanDifficultyEvidence(reportDetails.fights, plan.difficulty, encounterIds);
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
        const keepPreviousStatus = isTransientWclError(error) && (existing.status === 1 || existing.status === 3);
        await prisma.wclGuildAttendanceReport.update({
          where: { id: existing.id },
          data: {
            ...(keepPreviousStatus ? {} : { status: 2 }),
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

async function getAttendanceReportDetails(
  wcl: GuildAttendanceClient,
  reportCode: string,
  region: AppEnv["WCL_REGION"],
) {
  try {
    return await wcl.getReport(reportCode, region);
  } catch (error) {
    if (!isTransientWclError(error)) throw error;
    return wcl.getReport(reportCode, region);
  }
}

function isTransientWclError(error: unknown) {
  return (
    (error instanceof TypeError && error.message === "fetch failed") ||
    (error instanceof Error && error.name === "TimeoutError")
  );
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

/** end_at 到达后幂等结束活动；报名率和 WCL 出勤由各自的计划级数据维护。 */
export async function finishDueActivities(prisma: PrismaClient, now: Date): Promise<number> {
  const due = await prisma.activity.findMany({
    where: { status: 1, endAt: { lte: now } },
    select: { id: true },
  });
  let finishedCount = 0;
  for (const { id } of due) {
    const transition = await prisma.activity.updateMany({
      where: { id, status: 1, endAt: { lte: now } },
      data: { status: 2, finishedAt: now, version: { increment: 1 } },
    });
    if (transition.count) finishedCount += 1;
  }
  return finishedCount;
}

export function snapshotSignupIntent(signup?: { status: number; signupIntent: number }): number {
  if (!signup || signup.status === 3 || signup.status === 4) return NO_SIGNUP_INTENT;
  return signup.signupIntent;
}

export function toEpochMilliseconds(value: number): number {
  return value < 1_000_000_000_000 ? value * 1000 : value;
}

function normalize(value: string): string {
  return value.normalize("NFKC").replace(/[\s-]/g, "").toLocaleLowerCase("en-US");
}
