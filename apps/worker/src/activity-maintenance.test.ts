import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { PrismaClient } from "@ttz/database";
import {
  finishDueActivities,
  getPlanDifficultyEvidence,
  snapshotDueSignups,
  snapshotSignupIntent,
  syncGuildAttendanceForPlans,
  toEpochMilliseconds,
} from "./activity-maintenance";

describe("activity attendance snapshot helpers", () => {
  it("freezes signup, substitute and leave intents while treating withdrawn signup as no signup", () => {
    assert.equal(snapshotSignupIntent({ status: 0, signupIntent: 0 }), 0);
    assert.equal(snapshotSignupIntent({ status: 2, signupIntent: 1 }), 1);
    assert.equal(snapshotSignupIntent({ status: 5, signupIntent: 2 }), 2);
    assert.equal(snapshotSignupIntent({ status: 3, signupIntent: 0 }), 3);
    assert.equal(snapshotSignupIntent(undefined), 3);
  });

  it("accepts WCL report start times in either seconds or milliseconds", () => {
    assert.equal(toEpochMilliseconds(1_796_400_000), 1_796_400_000_000);
    assert.equal(toEpochMilliseconds(1_796_400_000_000), 1_796_400_000_000);
  });
});

describe("plan difficulty eligibility for WCL attendance", () => {
  const encounterIds = new Set([3420]);

  it("only admits actors in fights matching the plan difficulty", () => {
    const evidence = getPlanDifficultyEvidence(
      [
        { id: 1, encounterID: 3420, difficulty: 4, friendlyPlayers: [10, 11], startTime: 0, endTime: 100, kill: false },
        {
          id: 2,
          encounterID: 3420,
          difficulty: 5,
          friendlyPlayers: [10, 12],
          startTime: 200,
          endTime: 300,
          kill: false,
        },
        { id: 3, encounterID: 3513, difficulty: 0, friendlyPlayers: [13], startTime: 300, endTime: 400, kill: true },
      ],
      3,
      encounterIds,
    );

    assert.deepEqual(evidence, {
      mixedDifficulty: true,
      excludedActorIds: new Set([11]),
    });
  });

  it("rejects reports without a boss fight at the plan difficulty", () => {
    assert.equal(
      getPlanDifficultyEvidence(
        [
          { id: 1, encounterID: 3420, difficulty: 4, friendlyPlayers: [10], startTime: 0, endTime: 100, kill: false },
          { id: 2, encounterID: 0, difficulty: 5, friendlyPlayers: [10], startTime: 100, endTime: 200, kill: false },
          { id: 3, encounterID: 3513, difficulty: 0, startTime: 200, endTime: 300, kill: true },
        ],
        3,
        encounterIds,
      ),
      null,
    );
  });

  it("fails closed when a matching difficulty fight has no player evidence", () => {
    assert.throws(
      () =>
        getPlanDifficultyEvidence(
          [
            { id: 1, encounterID: 3420, difficulty: 5, startTime: 0, endTime: 100, kill: false },
            { id: 2, encounterID: 3420, difficulty: 4, startTime: 100, endTime: 200, kill: false },
          ],
          3,
          encounterIds,
        ),
      /player lists/,
    );
  });

  it("preserves report-level bench evidence when all boss fights have the same difficulty", () => {
    const evidence = getPlanDifficultyEvidence(
      [{ id: 1, encounterID: 3420, difficulty: 5, friendlyPlayers: [10], startTime: 0, endTime: 100, kill: false }],
      3,
      encounterIds,
    );
    assert.deepEqual(evidence, {
      mixedDifficulty: false,
      excludedActorIds: new Set(),
    });
  });
});

describe("independent Guild Attendance polling", () => {
  it("indexes reports outside activity windows and matches verified character identity, not WCL gameID", async () => {
    const startedAt = new Date("2026-11-19T13:06:47.442Z");
    const report = {
      code: "report-old",
      startTime: startedAt.valueOf(),
      zone: { id: 53, name: "烈毒之渊" },
      players: [
        { name: "Veliotha", type: "Warlock", presence: 1 as const },
        { name: "HeroicOnly", type: "Warlock", presence: 1 as const },
      ],
    };
    const transaction = {
      wclGuildAttendanceMember: {
        deleteMany: async () => ({ count: 0 }),
        createMany: async (args: { data: Array<Record<string, unknown>> }) => {
          transaction.savedMembers = args.data;
          return { count: args.data.length };
        },
      },
      wclGuildAttendanceReport: { update: async () => ({}) },
      savedMembers: [] as Array<Record<string, unknown>>,
    };
    const refreshUpdates: Array<{ status?: number; errorMessage?: string }> = [];
    let detailsAttempts = 0;
    let detailsUnavailable = false;
    const prisma = {
      raidProgressPlan: {
        findMany: async () => [
          {
            id: 2n,
            seasonId: 5n,
            raidId: 1n,
            raid: { wclZoneId: 53, bosses: [{ wcl_id: 3420 }] },
            difficulty: 3,
            guildGroups: [
              {
                groupId: 1n,
                activeFrom: new Date("2026-12-04T00:00:00.000Z"),
                inactiveAt: null,
                group: { wclGuildTagId: 75718 },
              },
            ],
          },
        ],
        update: async () => ({}),
      },
      character: {
        findMany: async () => [
          {
            id: 1n,
            userId: 1n,
            name: "Veliotha",
            serverName: "安苏",
            wclVerificationStatus: 2,
          },
          {
            id: 2n,
            userId: 2n,
            name: "HeroicOnly",
            serverName: "安苏",
            wclVerificationStatus: 2,
          },
        ],
      },
      wclGuildAttendanceReport: {
        upsert: async () => ({ id: 101n, status: detailsUnavailable ? 1 : 0 }),
        update: async ({ data }: { data: (typeof refreshUpdates)[number] }) => refreshUpdates.push(data),
      },
      $transaction: async (callback: (tx: typeof transaction) => Promise<unknown>) => callback(transaction),
    } as unknown as PrismaClient;
    const wcl = {
      getGuildAttendancePage: async () => ({
        total: 1,
        perPage: 25,
        currentPage: 1,
        lastPage: 1,
        from: 1,
        to: 1,
        hasMorePages: false,
        reports: [report],
      }),
      getReport: async (code: string, region?: string) => {
        assert.equal(code, report.code);
        assert.equal(region, "cn");
        detailsAttempts += 1;
        if (detailsUnavailable) throw new DOMException("WCL timed out", "TimeoutError");
        return {
          code: "report-old",
          title: "Progress",
          startTime: startedAt.valueOf(),
          endTime: startedAt.valueOf() + 60_000,
          fights: [
            {
              id: 11,
              encounterID: 3420,
              difficulty: 4,
              friendlyPlayers: [2],
              startTime: 0,
              endTime: 30_000,
              kill: false,
            },
            {
              id: 12,
              encounterID: 3420,
              difficulty: 5,
              friendlyPlayers: [1],
              startTime: 30_000,
              endTime: 60_000,
              kill: true,
            },
          ],
          actors: [
            {
              id: 1,
              name: "Veliotha",
              type: "Player",
              subType: "Warlock",
              server: "安苏",
              gameID: 137_760_612,
            },
            {
              id: 2,
              name: "HeroicOnly",
              type: "Player",
              subType: "Warlock",
              server: "安苏",
              gameID: 137_760_613,
            },
          ],
        };
      },
    };

    const result = await syncGuildAttendanceForPlans(
      prisma,
      wcl,
      { WCL_GUILD_ID: 820881, WCL_REGION: "cn" } as never,
      new Date("2026-12-04T14:00:00.000Z"),
      2n,
    );

    assert.equal(result, 1);
    assert.deepEqual(transaction.savedMembers, [
      {
        reportId: 101n,
        actorId: 1,
        userId: 1n,
        characterId: 1n,
        characterNameSnapshot: "Veliotha",
        realmSnapshot: "安苏",
        status: 1,
      },
    ]);

    detailsUnavailable = true;
    assert.equal(
      await syncGuildAttendanceForPlans(
        prisma,
        wcl,
        { WCL_GUILD_ID: 820881, WCL_REGION: "cn" } as never,
        new Date("2026-12-05T14:00:00.000Z"),
        2n,
      ),
      0,
    );
    assert.equal(detailsAttempts, 3);
    assert.deepEqual(refreshUpdates, [{ errorMessage: "WCL timed out" }]);
  });
});

describe("activity maintenance persistence", () => {
  it("deduplicates members across linked groups while preserving their cutoff intents", async () => {
    const deadline = new Date("2026-12-01T12:00:00.000Z");
    const transaction = {
      activitySignupSnapshot: {
        createMany: async (args: { data: Array<{ userId: bigint; signupIntent: number; snapshotAt: Date }> }) => {
          transaction.createdSnapshots = args.data;
          return { count: args.data.length };
        },
        findMany: async () => [
          { id: 101n, userId: 7n },
          { id: 102n, userId: 8n },
        ],
      },
      activitySignupSnapshotGroup: {
        createMany: async (args: { data: Array<{ snapshotId: bigint; groupId: bigint }> }) => {
          transaction.createdGroups = args.data;
          return { count: args.data.length };
        },
      },
      activity: { updateMany: async () => ({ count: 1 }) },
      createdSnapshots: [] as Array<{ userId: bigint; signupIntent: number; snapshotAt: Date }>,
      createdGroups: [] as Array<{ snapshotId: bigint; groupId: bigint }>,
    };
    const prisma = {
      activity: {
        findMany: async () => [{ id: 20n, signupDeadline: deadline, activity_raid_ext: { progress_plan_id: 5n } }],
      },
      guildGroupProgressPlan: {
        findMany: async () => [{ groupId: 3n }, { groupId: 4n }],
      },
      guildGroupMembershipHistory: {
        findMany: async () => [
          { userId: 7n, groupId: 3n },
          { userId: 7n, groupId: 4n },
          { userId: 8n, groupId: 4n },
        ],
      },
      activitySignup: {
        findMany: async () => [
          { userId: 7n, signupIntent: 1, status: 2 },
          { userId: 8n, signupIntent: 0, status: 3 },
        ],
      },
      $transaction: async (callback: (tx: typeof transaction) => Promise<unknown>) => callback(transaction),
    } as unknown as PrismaClient;

    const count = await snapshotDueSignups(prisma, new Date("2026-12-02T12:00:00.000Z"));

    assert.equal(count, 2);
    assert.deepEqual(
      transaction.createdSnapshots.map(({ userId, signupIntent, snapshotAt }) => [userId, signupIntent, snapshotAt]),
      [
        [7n, 1, deadline],
        [8n, 3, deadline],
      ],
    );
    assert.deepEqual(transaction.createdGroups, [
      { snapshotId: 101n, groupId: 3n },
      { snapshotId: 101n, groupId: 4n },
      { snapshotId: 102n, groupId: 4n },
    ]);
  });

  it("automatically ends due activities without writing activity-level attendance records", async () => {
    const updateMany = async () => ({ count: 1 });
    let attendanceCreateManyCalls = 0;
    const attendanceCreateMany = async () => {
      attendanceCreateManyCalls += 1;
      return { count: 0 };
    };
    const prisma = {
      activity: { findMany: async () => [{ id: 20n }], updateMany },
      attendanceRecord: { createMany: attendanceCreateMany },
    } as unknown as PrismaClient;

    const count = await finishDueActivities(prisma, new Date("2026-12-01T15:00:00.000Z"));

    assert.equal(count, 1);
    assert.equal(attendanceCreateManyCalls, 0);
  });
});
