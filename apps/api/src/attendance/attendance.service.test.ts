import {
  attendanceRecordListSchema,
  attendanceSummarySchema,
  progressPlanAttendanceSummarySchema,
} from "@ttz/contracts";
import { describe, expect, it, vi } from "vitest";
import type { AuthUser } from "../auth/auth.types";
import type { PrismaService } from "../database/prisma.service";
import { AttendanceService } from "./attendance.service";

describe("AttendanceService visibility", () => {
  it("lets an approved member view another member's summary", async () => {
    const findMany = vi.fn().mockResolvedValue([
      {
        id: 21n,
        name: "Raid night",
        beginAt: new Date("2026-11-01T10:00:00.000Z"),
        attendanceRecords: [{ status: 1 }],
      },
    ]);
    const service = createService({ activity: { findMany } });

    const result = await service.summary(member(8n), { memberId: 9n });

    expect(findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        select: expect.objectContaining({ attendanceRecords: { where: { userId: 9n }, select: { status: true } } }),
      }),
    );
    expect(result).toMatchObject({ activityCount: 1, effectiveCount: 1, rate: 1 });
    expect(attendanceSummarySchema.parse(result)).toEqual(result);
  });

  it("does not treat missing WCL evidence or unregistered state as confirmed absence", async () => {
    const findMany = vi.fn().mockResolvedValue([
      {
        id: 31n,
        name: "Unknown report",
        beginAt: new Date("2026-11-01T10:00:00.000Z"),
        attendanceRecords: [{ status: 0 }],
      },
      { id: 32n, name: "No signup", beginAt: new Date("2026-11-02T10:00:00.000Z"), attendanceRecords: [{ status: 6 }] },
    ]);
    const service = createService({ activity: { findMany } });

    const result = await service.summary(member(8n));

    expect(result).toMatchObject({ activityCount: 2, attendanceKnownCount: 0, effectiveCount: 0, rate: null });
    expect(result.counts.UNKNOWN).toBe(1);
    expect(result.counts.NOT_SIGNED_UP).toBe(1);
    expect(attendanceSummarySchema.parse(result)).toEqual(result);
  });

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
    const recordFindMany = vi.fn().mockResolvedValue([
      { activityId: 20n, userId: 7n, status: 1 },
      { activityId: 20n, userId: 8n, status: 3 },
      { activityId: 20n, userId: 9n, status: 6 },
    ]);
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
    ]);
    const fightEvidence = vi.fn().mockResolvedValue([
      { reportCode: "report-a", attemptId: 500n },
      { reportCode: "report-b", attemptId: 500n },
    ]);
    const currentGroupMembers = vi.fn().mockResolvedValue([{ userId: 7n }, { userId: 8n }, { userId: 9n }]);
    const service = createService({
      raidProgressPlan: { findUnique: activityFindUnique },
      activity: { findMany: activityFindMany },
      attendanceRecord: { findMany: recordFindMany },
      wclGuildAttendanceReport: { findMany: wclAttendanceReports },
      wclReportFightEvidence: { findMany: fightEvidence },
      guildGroupMember: { findMany: currentGroupMembers },
      user: {
        findMany: vi.fn(({ where }: { where: { id: { in: bigint[] } } }) =>
          Promise.resolve(
            where.id.in.map((id) => ({
              id,
              name: `Member ${id}`,
              guildNickname: null,
              avatar: null,
              characters: [],
            })),
          ),
        ),
      },
    });

    const result = await service.progressPlanSummary(3n);

    expect(result).toMatchObject({
      planId: "3",
      eligibleCount: 3,
      signupCount: 1,
      leaveCount: 1,
      notSignedUpCount: 1,
      signupRate: 1 / 3,
      attendanceKnownCount: 1,
      effectiveAttendanceCount: 1,
      attendanceRate: 1,
      wclReportCount: 2,
      wclSessionCount: 1,
      wclExpectedMemberCount: 3,
      wclObservedMemberCount: 2,
      wclEffectiveAttendanceCount: 1,
      wclBenchCount: 1,
      wclAbsentCount: 1,
      wclAttendanceRate: 1 / 3,
    });
    expect(progressPlanAttendanceSummarySchema.parse(result)).toEqual(result);
    expect(result.signupMatrix).toMatchObject({
      activities: [{ activityId: "20", activityName: "开荒活动" }],
      members: [
        { member: { id: "7" }, eligibleCount: 1, signupCount: 1, activities: ["SUBSTITUTE"] },
        { member: { id: "8" }, eligibleCount: 1, signupCount: 0, activities: ["LEAVE"] },
        { member: { id: "9" }, eligibleCount: 1, signupCount: 0, activities: ["NOT_SIGNED_UP"] },
      ],
    });
    expect(result.wclMatrix).toMatchObject({
      sessions: [{ reportCodes: ["report-a", "report-b"] }],
      members: [
        { member: { id: "7" }, attendedCount: 1, sessions: ["PRESENT"] },
        { member: { id: "8" }, benchCount: 1, sessions: ["BENCH"] },
        { member: { id: "9" }, absentCount: 1, sessions: ["ABSENT"] },
      ],
    });
    expect(currentGroupMembers).toHaveBeenCalledTimes(1);
    currentGroupMembers.mockResolvedValue([{ userId: 7n }, { userId: 10n }, { userId: 11n }]);

    const recalculatedResult = await service.progressPlanSummary(3n);

    expect(recalculatedResult).toMatchObject({
      wclExpectedMemberCount: 3,
      wclObservedMemberCount: 2,
      wclEffectiveAttendanceCount: 2,
      wclBenchCount: 0,
      wclAbsentCount: 1,
      wclAttendanceRate: 2 / 3,
    });
    expect(recalculatedResult.wclMatrix.members.map(({ member }) => member.id)).toEqual(["7", "10", "11"]);
    expect(currentGroupMembers).toHaveBeenCalledTimes(2);
    expect(activityFindMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          signupSnapshotCompletedAt: { not: null },
          activity_raid_ext: { is: { progress_plan_id: 3n } },
        }),
      }),
    );
  });
});

function member(id: bigint): AuthUser {
  return {
    id,
    name: `Member ${id}`,
    wxNickname: null,
    guildNickname: `Member ${id}`,
    privilege: 0,
    isApproved: true,
    profileComplete: true,
    status: 1,
  };
}

function createService(prisma: Record<string, unknown>) {
  return new AttendanceService(prisma as unknown as PrismaService);
}
