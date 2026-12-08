import { attendanceRecordListSchema, progressPlanAttendanceSummarySchema } from "@ttz/contracts";
import { describe, expect, it, vi } from "vitest";
import type { AuthUser } from "../auth/auth.types";
import type { PrismaService } from "../database/prisma.service";
import { AttendanceService } from "./attendance.service";

describe("AttendanceService visibility", () => {
  it("shows all activity attendance records to members while hiding manager notes", async () => {
    const activity = {
      id: 21n,
      creator: 7n,
      name: "Raid night",
      beginAt: new Date("2026-11-01T10:00:00.000Z"),
    };
    const records = [8n, 9n].map((userId) => ({
      id: userId,
      userId,
      characterId: null,
      characterNameSnapshot: null,
      realmSnapshot: null,
      status: 1,
      note: "internal manager note",
      user: { id: userId, name: null, guildNickname: `Member ${userId}` },
      character: null,
    }));
    const service = createService({
      activity: { findUnique: vi.fn().mockResolvedValue(activity) },
      attendanceRecord: { findMany: vi.fn().mockResolvedValue(records) },
    });

    const result = await service.activityRecords(21n, member(8n));

    expect(result.records).toHaveLength(2);
    expect(result.records.map((record) => record.userId)).toEqual(["8", "9"]);
    expect(result.records.every((record) => record.note === null)).toBe(true);
    expect(result.canManage).toBe(false);
    expect(attendanceRecordListSchema.parse(result)).toEqual(result);
  });
});

describe("AttendanceService progress plan statistics", () => {
  it("uses cutoff signup snapshots and recalculates historical WCL sessions against current members", async () => {
    const plan = {
      id: 3n,
      name: "史诗-烈毒之渊",
      raid: { icon: null },
      guildGroups: [{ groupId: 2n }],
    };
    const activity = {
      id: 20n,
      name: "开荒活动",
      beginAt: new Date("2026-12-01T13:00:00.000Z"),
      signupSnapshots: [
        { userId: 7n, signupIntent: 1, snapshotAt: new Date("2026-12-01T12:00:00.000Z") },
        { userId: 8n, signupIntent: 2, snapshotAt: new Date("2026-12-01T12:00:00.000Z") },
        { userId: 9n, signupIntent: 3, snapshotAt: new Date("2026-12-01T12:00:00.000Z") },
      ],
    };
    const activityFindUnique = vi.fn().mockResolvedValue(plan);
    const activityFindMany = vi.fn().mockResolvedValue([activity]);
    const wclAttendanceReports = vi.fn().mockResolvedValue([
      {
        id: 101n,
        reportCode: "report-a",
        startedAt: new Date("2026-11-19T13:00:00.000Z"),
        members: [{ userId: 7n, status: 5 }],
      },
      {
        id: 102n,
        reportCode: "report-b",
        startedAt: new Date("2026-11-19T13:00:01.000Z"),
        members: [
          { userId: 7n, status: 1 },
          { userId: 8n, status: 5 },
          { userId: 10n, status: 1 },
        ],
      },
      {
        id: 103n,
        reportCode: "report-c",
        startedAt: new Date("2026-11-20T13:00:00.000Z"),
        members: [
          { userId: 7n, status: 1 },
          { userId: 9n, status: 5 },
        ],
      },
    ]);
    const fightEvidence = vi.fn().mockResolvedValue([
      { reportCode: "report-a", attemptId: 500n },
      { reportCode: "report-b", attemptId: 500n },
    ]);
    const currentGroupMembers = vi.fn().mockResolvedValue([{ userId: 7n }, { userId: 8n }, { userId: 9n }]);
    const service = createService({
      raidProgressPlan: { findUnique: activityFindUnique },
      activity: { findMany: activityFindMany },
      wclGuildAttendanceReport: { findMany: wclAttendanceReports },
      wclReportFightEvidence: { findMany: fightEvidence },
      guildGroupMember: { findMany: currentGroupMembers },
      user: {
        findMany: vi.fn(({ where }: { where: { id: { in: bigint[] } } }) =>
          Promise.resolve(
            where.id.in.map((id) => ({
              id,
              name: id === 8n ? "Zed" : id === 9n ? "Alpha" : `Member ${id}`,
              guildNickname: null,
              avatar: null,
              characters: [],
            })),
          ),
        ),
      },
    });

    const result = await service.progressPlanSummary(3n, member(7n, 1));

    expect(result).toMatchObject({
      planId: "3",
      eligibleCount: 3,
      signupCount: 1,
      leaveCount: 1,
      notSignedUpCount: 1,
      signupRate: 1 / 3,
      wclReportCount: 3,
      wclSessionCount: 2,
      wclExpectedMemberCount: 6,
      wclObservedMemberCount: 4,
      wclEffectiveAttendanceCount: 2,
      wclBenchCount: 2,
      wclAbsentCount: 2,
      wclAttendanceRate: 1 / 3,
    });
    expect(progressPlanAttendanceSummarySchema.parse(result)).toEqual(result);
    expect(result.signupMatrix).toMatchObject({
      activities: [{ activityId: "20", activityName: "开荒活动" }],
      members: [
        { member: { id: "7" }, eligibleCount: 1, signupCount: 1, activities: ["SUBSTITUTE"] },
        { member: { id: "9" }, eligibleCount: 1, signupCount: 0, activities: ["NOT_SIGNED_UP"] },
        { member: { id: "8" }, eligibleCount: 1, signupCount: 0, activities: ["LEAVE"] },
      ],
    });
    expect(result.wclMatrix).toMatchObject({
      sessions: [{ reportCodes: ["report-c"] }, { reportCodes: ["report-a", "report-b"] }],
      members: [
        { member: { id: "7" }, attendedCount: 2, sessions: ["PRESENT", "PRESENT"] },
        { member: { id: "9" }, sessions: ["BENCH", "ABSENT"] },
        { member: { id: "8" }, sessions: ["ABSENT", "BENCH"] },
      ],
    });
    expect(currentGroupMembers).toHaveBeenCalledTimes(1);
    currentGroupMembers.mockResolvedValue([{ userId: 7n }, { userId: 10n }, { userId: 11n }]);

    const recalculatedResult = await service.progressPlanSummary(3n, member(7n, 1));

    expect(recalculatedResult).toMatchObject({
      wclExpectedMemberCount: 6,
      wclObservedMemberCount: 3,
      wclEffectiveAttendanceCount: 3,
      wclBenchCount: 0,
      wclAbsentCount: 3,
      wclAttendanceRate: 1 / 2,
    });
    expect(recalculatedResult.wclMatrix.members).toMatchObject([
      { member: { id: "7" }, expectedCount: 2, attendedCount: 2, sessions: ["PRESENT", "PRESENT"] },
      { member: { id: "10" }, expectedCount: 2, attendedCount: 1, sessions: ["ABSENT", "PRESENT"] },
      { member: { id: "11" }, expectedCount: 2, attendedCount: 0, sessions: ["ABSENT", "ABSENT"] },
    ]);
    expect(currentGroupMembers).toHaveBeenCalledTimes(2);
    expect(activityFindMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          signupSnapshotCompletedAt: { not: null },
          activity_raid_ext: { is: { progress_plan_id: 3n } },
        }),
      }),
    );

    activityFindMany.mockResolvedValueOnce([{ ...activity, signupSnapshots: [activity.signupSnapshots[0]] }]);
    currentGroupMembers.mockResolvedValueOnce([{ userId: 7n }]);
    const personal = await service.progressPlanSummary(3n, member(7n));

    expect(personal).toMatchObject({
      eligibleCount: 1,
      signupRate: 1,
      wclExpectedMemberCount: 2,
      wclAttendanceRate: 1,
      signupMatrix: { members: [{ member: { id: "7" } }] },
      wclMatrix: { members: [{ member: { id: "7" } }] },
    });
    expect(activityFindMany.mock.lastCall?.[0].select.signupSnapshots.where).toMatchObject({ userId: 7n });
    expect(wclAttendanceReports.mock.lastCall?.[0].select.members.where).toEqual({ userId: 7n });
    expect(currentGroupMembers.mock.lastCall?.[0].where).toMatchObject({ userId: 7n });
  });
});

function member(id: bigint, privilege: 0 | 1 | 2 = 0): AuthUser {
  return {
    id,
    name: `Member ${id}`,
    wxNickname: null,
    guildNickname: `Member ${id}`,
    privilege,
    isApproved: true,
    profileComplete: true,
    status: 1,
  };
}

function createService(prisma: Record<string, unknown>) {
  return new AttendanceService(prisma as unknown as PrismaService);
}
