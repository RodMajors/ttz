import { ConflictException, ForbiddenException, Inject, Injectable, NotFoundException } from "@nestjs/common";
import type { AttendanceStatus } from "@ttz/contracts";
import { groupReportsBySharedFightEvidence } from "@ttz/warcraft-logs";
import { attendanceCodeToStatus, attendanceStatusToCode } from "../activities/activity.constants";
import type { AuthUser } from "../auth/auth.types";
import { PrismaService } from "../database/prisma.service";
import { characterInclude } from "../members/characters.service";
import { serializePublicMember } from "../members/public-member";

interface AttendanceFilter {
  memberId?: bigint;
  groupId?: bigint;
  from?: Date;
  to?: Date;
}

const knownAttendanceStatuses = new Set<AttendanceStatus>(["PRESENT", "LATE", "UNEXCUSED_ABSENCE", "BENCH"]);

@Injectable()
export class AttendanceService {
  constructor(@Inject(PrismaService) private readonly prisma: PrismaService) {}

  async summary(user: AuthUser, filter: AttendanceFilter = {}) {
    const userId = filter.memberId ?? user.id;
    const activities = await this.prisma.activity.findMany({
      where: {
        status: 2,
        attendanceEnabled: 1,
        typeDefinition: { code: "raid_progress" },
        finishedAt: { ...(filter.from ? { gte: filter.from } : {}), ...(filter.to ? { lte: filter.to } : {}) },
        ...(filter.groupId
          ? {
              signupSnapshots: {
                some: { userId, groups: { some: { groupId: filter.groupId } } },
              },
            }
          : {
              OR: [
                { signupSnapshots: { some: { userId } } },
                { signupSnapshotCompletedAt: null, signupSnapshots: { none: {} } },
              ],
            }),
      },
      select: {
        id: true,
        name: true,
        beginAt: true,
        attendanceRecords: { where: { userId }, select: { status: true } },
      },
      orderBy: { beginAt: "desc" },
    });
    const counts = Object.fromEntries(attendanceCodeToStatus.map((status) => [status, 0])) as Record<
      AttendanceStatus,
      number
    >;
    let effectiveCount = 0;
    let attendanceKnownCount = 0;
    for (const activity of activities) {
      const status = attendanceCodeToStatus[activity.attendanceRecords[0]?.status] ?? "UNKNOWN";
      counts[status] += 1;
      if (knownAttendanceStatuses.has(status)) attendanceKnownCount += 1;
      if (status === "PRESENT" || status === "LATE") effectiveCount += 1;
    }
    return {
      activityCount: activities.length,
      attendanceKnownCount,
      effectiveCount,
      rate: attendanceKnownCount ? effectiveCount / attendanceKnownCount : null,
      counts,
      activities: activities.map(({ id, name, beginAt, attendanceRecords }) => ({
        id: id.toString(),
        name,
        beginAt: beginAt.toISOString(),
        status: attendanceCodeToStatus[attendanceRecords[0]?.status] ?? "UNKNOWN",
      })),
    };
  }

  /** 查询进度计划下按报名截止成员快照计算的报名率和已确认出勤率。
   *
   * @param planId 进度计划主键。
   * @returns 每场活动及计划汇总；未产生快照的活动不会进入统计，缺失/未知 WCL 结果不会推断为缺席。
   * @remarks 报名率分母为截止时关联身份组成员数，SIGNUP 与 SUBSTITUTE 计入报名；LEAVE 与未报名均不计入报名，但分开展示。WCL 历史场次则按当前启用且关联计划的身份组成员回算，非当前成员不会进入分母；成员关系变更会立即反映在实时汇总中。
   */
  async progressPlanSummary(planId: bigint) {
    const plan = await this.prisma.raidProgressPlan.findUnique({
      where: { id: planId },
      select: {
        id: true,
        name: true,
        guildGroups: {
          where: { inactiveAt: null, group: { isActive: 1 } },
          select: { groupId: true },
        },
      },
    });
    if (!plan) throw new NotFoundException({ code: "RAID_PROGRESS_PLAN_NOT_FOUND", message: "进度计划不存在" });
    const activities = await this.prisma.activity.findMany({
      where: {
        status: { in: [1, 2] },
        signupDeadline: { lte: new Date() },
        activity_raid_ext: { is: { progress_plan_id: planId } },
        signupSnapshotCompletedAt: { not: null },
      },
      orderBy: [{ beginAt: "desc" }, { id: "desc" }],
      select: {
        id: true,
        name: true,
        beginAt: true,
        signupDeadline: true,
        signupSnapshots: {
          where: { progressPlanId: planId },
          select: { userId: true, signupIntent: true, snapshotAt: true },
        },
      },
    });
    const activityIds = activities.map((activity) => activity.id);
    const userIds = [
      ...new Set(activities.flatMap((activity) => activity.signupSnapshots.map((snapshot) => snapshot.userId))),
    ];
    const records =
      activityIds.length && userIds.length
        ? await this.prisma.attendanceRecord.findMany({
            where: { activityId: { in: activityIds }, userId: { in: userIds } },
            select: { activityId: true, userId: true, status: true },
          })
        : [];
    const recordByMember = new Map(
      records.map((record) => [`${record.activityId}:${record.userId}`, record.status] as const),
    );
    const summarized = activities.map((activity) => {
      const eligibleCount = activity.signupSnapshots.length;
      const signupCount = activity.signupSnapshots.filter(
        (snapshot) => snapshot.signupIntent === 0 || snapshot.signupIntent === 1,
      ).length;
      const leaveCount = activity.signupSnapshots.filter((snapshot) => snapshot.signupIntent === 2).length;
      const notSignedUpCount = activity.signupSnapshots.filter((snapshot) => snapshot.signupIntent === 3).length;
      const statuses = activity.signupSnapshots.map((snapshot) =>
        recordByMember.get(`${activity.id}:${snapshot.userId}`),
      );
      const attendanceKnownCount = statuses.filter(
        (status) => status !== undefined && knownAttendanceStatuses.has(attendanceCodeToStatus[status] ?? "UNKNOWN"),
      ).length;
      const effectiveAttendanceCount = statuses.filter((status) => status === 1 || status === 2).length;
      return {
        activityId: activity.id.toString(),
        activityName: activity.name,
        beginAt: activity.beginAt.toISOString(),
        snapshotAt: (
          activity.signupDeadline ??
          activity.signupSnapshots[0]?.snapshotAt ??
          activity.beginAt
        ).toISOString(),
        eligibleCount,
        signupCount,
        leaveCount,
        notSignedUpCount,
        signupRate: eligibleCount ? signupCount / eligibleCount : null,
        attendanceKnownCount,
        effectiveAttendanceCount,
        attendanceRate: attendanceKnownCount ? effectiveAttendanceCount / attendanceKnownCount : null,
      };
    });
    const eligibleCount = summarized.reduce((sum, item) => sum + item.eligibleCount, 0);
    const signupCount = summarized.reduce((sum, item) => sum + item.signupCount, 0);
    const attendanceKnownCount = summarized.reduce((sum, item) => sum + item.attendanceKnownCount, 0);
    const effectiveAttendanceCount = summarized.reduce((sum, item) => sum + item.effectiveAttendanceCount, 0);
    const wclReports = await this.prisma.wclGuildAttendanceReport.findMany({
      where: { progressPlanId: planId, status: 1 },
      orderBy: [{ startedAt: "asc" }, { reportCode: "asc" }],
      select: {
        id: true,
        reportCode: true,
        startedAt: true,
        members: { select: { userId: true, status: true } },
      },
    });
    const reportCodes = wclReports.map((report) => report.reportCode);
    const fightEvidence = reportCodes.length
      ? await this.prisma.wclReportFightEvidence.findMany({
          where: { reportCode: { in: reportCodes }, attempt: { progressPlanId: planId } },
          select: { reportCode: true, attemptId: true },
        })
      : [];
    const duplicateReportGroups = groupReportsBySharedFightEvidence(
      fightEvidence.map((evidence) => ({ reportCode: evidence.reportCode, fightKey: evidence.attemptId.toString() })),
    );
    const reportCodesBySession = buildReportSessions(reportCodes, duplicateReportGroups);
    const reportByCode = new Map(wclReports.map((report) => [report.reportCode, report] as const));
    const wclMembersBySession = reportCodesBySession.map((sessionReportCodes) => {
      const attendanceByUser = new Map<bigint, number>();
      const startedAt = sessionReportCodes
        .map((code) => reportByCode.get(code)?.startedAt)
        .filter((date): date is Date => date !== undefined)
        .sort((left, right) => left.valueOf() - right.valueOf())[0];
      for (const reportCode of sessionReportCodes) {
        const report = reportByCode.get(reportCode);
        for (const member of report?.members ?? []) {
          const current = attendanceByUser.get(member.userId);
          if (current === undefined || wclAttendancePriority(member.status) > wclAttendancePriority(current)) {
            attendanceByUser.set(member.userId, member.status);
          }
        }
      }
      return { reportCodes: sessionReportCodes, startedAt, attendanceByUser };
    });
    const wclReportCount = wclReports.length;
    const associatedGroupIds = plan.guildGroups.map((relation) => relation.groupId);
    const expectedMemberships = associatedGroupIds.length
      ? await this.prisma.guildGroupMember.findMany({
          where: { groupId: { in: associatedGroupIds }, group: { isActive: 1 } },
          select: { userId: true },
        })
      : [];
    const expectedUserIds = new Set(expectedMemberships.map((membership) => membership.userId));
    const signupIntentByActivity = new Map(
      activities.map(
        (activity) =>
          [
            activity.id,
            new Map(
              activity.signupSnapshots.map((snapshot) => [snapshot.userId, signupIntentName(snapshot.signupIntent)]),
            ),
          ] as const,
      ),
    );
    const signupUserIds = new Set(
      activities.flatMap((activity) => activity.signupSnapshots.map(({ userId }) => userId)),
    );
    const allMemberIds = new Set([...signupUserIds, ...expectedUserIds]);
    const memberRecords = allMemberIds.size
      ? await this.prisma.user.findMany({
          where: { id: { in: [...allMemberIds] } },
          orderBy: [{ name: "asc" }, { id: "asc" }],
          select: {
            id: true,
            name: true,
            guildNickname: true,
            avatar: true,
            characters: { where: { isMain: 1 }, take: 1, include: characterInclude },
          },
        })
      : [];
    const memberById = new Map(memberRecords.map((member) => [member.id, serializePublicMember(member)] as const));
    let wclExpectedMemberCount = 0;
    let wclObservedMemberCount = 0;
    let wclEffectiveAttendanceCount = 0;
    let wclBenchCount = 0;
    let wclAbsentCount = 0;
    for (const session of wclMembersBySession) {
      if (!session.startedAt) continue;
      wclExpectedMemberCount += expectedUserIds.size;
      for (const userId of expectedUserIds) {
        if (session.attendanceByUser.has(userId)) wclObservedMemberCount += 1;
      }
      for (const userId of expectedUserIds) {
        const status = session.attendanceByUser.get(userId);
        if (status === 1) wclEffectiveAttendanceCount += 1;
        else if (status === 5) wclBenchCount += 1;
        else wclAbsentCount += 1;
      }
    }
    const signupMatrixMembers = memberRecords
      .filter(({ id }) => signupUserIds.has(id))
      .map(({ id }) => {
        const member = memberById.get(id);
        if (!member) return null;
        const cells = activities.map((activity) => signupIntentByActivity.get(activity.id)?.get(id) ?? null);
        const eligibleCount = cells.filter((status) => status !== null).length;
        const signupCount = cells.filter((status) => status === "SIGNUP" || status === "SUBSTITUTE").length;
        return {
          member,
          eligibleCount,
          signupCount,
          signupRate: eligibleCount ? signupCount / eligibleCount : null,
          activities: cells,
        };
      })
      .filter((row): row is NonNullable<typeof row> => row !== null);
    const wclMatrixSessions = wclMembersBySession.flatMap((session) =>
      session.startedAt ? [{ startedAt: session.startedAt.toISOString(), reportCodes: session.reportCodes }] : [],
    );
    const wclMatrixMembers = memberRecords
      .filter(({ id }) => expectedUserIds.has(id))
      .map(({ id }) => {
        const member = memberById.get(id);
        if (!member) return null;
        const statuses = wclMembersBySession.flatMap((session) => {
          if (!session.startedAt) return [];
          const status = session.attendanceByUser.get(id);
          return [status === 1 ? ("PRESENT" as const) : status === 5 ? ("BENCH" as const) : ("ABSENT" as const)];
        });
        const attendedCount = statuses.filter((status) => status === "PRESENT").length;
        const benchCount = statuses.filter((status) => status === "BENCH").length;
        const absentCount = statuses.filter((status) => status === "ABSENT").length;
        return {
          member,
          expectedCount: statuses.length,
          attendedCount,
          benchCount,
          absentCount,
          attendanceRate: statuses.length ? attendedCount / statuses.length : null,
          sessions: statuses,
        };
      })
      .filter((row): row is NonNullable<typeof row> => row !== null);
    return {
      planId: plan.id.toString(),
      planName: plan.name,
      activityCount: summarized.length,
      eligibleCount,
      signupCount,
      leaveCount: summarized.reduce((sum, item) => sum + item.leaveCount, 0),
      notSignedUpCount: summarized.reduce((sum, item) => sum + item.notSignedUpCount, 0),
      signupRate: eligibleCount ? signupCount / eligibleCount : null,
      attendanceKnownCount,
      effectiveAttendanceCount,
      attendanceRate: attendanceKnownCount ? effectiveAttendanceCount / attendanceKnownCount : null,
      wclReportCount,
      wclSessionCount: wclMembersBySession.length,
      wclExpectedMemberCount,
      wclObservedMemberCount,
      wclEffectiveAttendanceCount,
      wclBenchCount,
      wclAbsentCount,
      wclAttendanceRate: wclExpectedMemberCount ? wclEffectiveAttendanceCount / wclExpectedMemberCount : null,
      activities: summarized,
      signupMatrix: {
        activities: activities.map((activity) => ({
          activityId: activity.id.toString(),
          activityName: activity.name,
          beginAt: activity.beginAt.toISOString(),
        })),
        members: signupMatrixMembers,
      },
      wclMatrix: { sessions: wclMatrixSessions, members: wclMatrixMembers },
    };
  }

  async activityRecords(activityId: bigint, user: AuthUser) {
    const activity = await this.prisma.activity.findUnique({ where: { id: activityId } });
    if (!activity) throw new NotFoundException({ code: "ACTIVITY_NOT_FOUND", message: "活动不存在" });
    const canManage = activity.creator === user.id || user.privilege >= 1;
    const records = await this.prisma.attendanceRecord.findMany({
      where: { activityId },
      include: {
        user: { select: { id: true, name: true, guildNickname: true } },
        character: { select: { id: true, name: true, serverName: true } },
      },
      orderBy: [{ status: "asc" }, { user: { guildNickname: "asc" } }],
    });
    return {
      activityId: activity.id.toString(),
      activityName: activity.name,
      beginAt: activity.beginAt.toISOString(),
      canManage,
      records: records.map((record) => ({
        id: record.id.toString(),
        userId: record.userId.toString(),
        memberName: record.user.name ?? record.user.guildNickname ?? "TTZ 成员",
        guildNickname: record.user.guildNickname,
        characterId: record.characterId?.toString() ?? null,
        characterName: record.characterNameSnapshot ?? record.character?.name ?? null,
        realm: record.realmSnapshot ?? record.character?.serverName ?? null,
        status: attendanceCodeToStatus[record.status] ?? "UNKNOWN",
        note: canManage ? record.note : null,
      })),
    };
  }

  async put(
    activityId: bigint,
    records: Array<{ userId: string; characterId?: string | null; status: AttendanceStatus; note?: string | null }>,
    user: AuthUser,
  ) {
    const activity = await this.prisma.activity.findUnique({ where: { id: activityId } });
    if (!activity) throw new NotFoundException({ code: "ACTIVITY_NOT_FOUND", message: "活动不存在" });
    const activityType = await this.prisma.activityType.findUnique({
      where: { id: activity.type },
      select: { code: true },
    });
    if (
      activity.status !== 2 ||
      activity.attendanceEnabled !== 1 ||
      activityType?.code !== "raid_progress" ||
      (activity.creator !== user.id && user.privilege < 1)
    ) {
      throw new ForbiddenException({
        code: "ATTENDANCE_NOT_ALLOWED",
        message: "只有结束后的计入出勤活动负责人可登记出勤",
      });
    }
    const userIds = records.map((record) => BigInt(record.userId));
    if (new Set(userIds.map(String)).size !== userIds.length) {
      throw new ConflictException({ code: "DUPLICATE_ATTENDANCE_USER", message: "同一成员不能重复登记" });
    }
    const eligible = await this.prisma.user.findMany({
      where: { id: { in: userIds }, isApproved: 1 },
      select: { id: true },
    });
    if (eligible.length !== userIds.length) {
      throw new ConflictException({ code: "ATTENDANCE_MEMBER_INVALID", message: "出勤成员必须属于已审核成员池" });
    }
    const existingRecords = await this.prisma.attendanceRecord.findMany({
      where: { activityId, userId: { in: userIds } },
      select: { userId: true },
    });
    if (existingRecords.length !== userIds.length) {
      throw new ConflictException({ code: "ATTENDANCE_RECORD_MISSING", message: "成员不在活动结束时的统计名单中" });
    }
    for (const record of records) {
      if (!record.characterId) continue;
      const character = await this.prisma.character.findFirst({
        where: { id: BigInt(record.characterId), userId: BigInt(record.userId), isRetired: 0 },
      });
      if (!character)
        throw new ForbiddenException({ code: "CHARACTER_NOT_OWNED", message: "出勤角色必须属于对应成员" });
    }
    return this.prisma.$transaction(
      records.map((record) =>
        this.prisma.attendanceRecord.upsert({
          where: { activityId_userId: { activityId, userId: BigInt(record.userId) } },
          create: {
            activityId,
            userId: BigInt(record.userId),
            characterId: record.characterId ? BigInt(record.characterId) : null,
            status: attendanceStatusToCode[record.status],
            note: record.note,
            manuallyConfirmed: true,
            recordedBy: user.id,
          },
          update: {
            characterId: record.characterId ? BigInt(record.characterId) : null,
            status: attendanceStatusToCode[record.status],
            note: record.note,
            source: 0,
            manuallyConfirmed: true,
            recordedBy: user.id,
            recordedAt: new Date(),
          },
        }),
      ),
    );
  }
}

function buildReportSessions(reportCodes: string[], duplicateGroups: string[][]): string[][] {
  const groupedCodes = new Set(duplicateGroups.flat());
  return [
    ...duplicateGroups,
    ...reportCodes.filter((reportCode) => !groupedCodes.has(reportCode)).map((reportCode) => [reportCode]),
  ];
}

function wclAttendancePriority(status: number): number {
  if (status === 1 || status === 2) return 3;
  if (status === 5) return 2;
  return 1;
}

function signupIntentName(intent: number): "SIGNUP" | "SUBSTITUTE" | "LEAVE" | "NOT_SIGNED_UP" {
  if (intent === 0) return "SIGNUP";
  if (intent === 1) return "SUBSTITUTE";
  if (intent === 2) return "LEAVE";
  return "NOT_SIGNED_UP";
}
