import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { AppEnv } from "@ttz/config";
import type { Prisma, PrismaClient } from "@ttz/database";
import { findMatchingAttempt, syncGuildRaidProgress } from "./raid-progress-sync";

describe("WCL encounter catalog synchronization", () => {
  it("updates WCL boss data without creating progress plans or moving an existing boss", async () => {
    const movedBoss = { id: 19n, raid_id: 99n, wcl_id: 3379, name: "尼姆瑞莎·唤波者" };
    const updates: Array<{ where: unknown; data: Record<string, unknown> }> = [];
    let planLookup: unknown;
    const transaction = {
      raids: {},
      bosses: {
        findUnique: async ({ where }: { where: { wcl_id: number } }) => {
          assert.deepEqual(where, { wcl_id: 3379 });
          return movedBoss;
        },
        update: async (args: { where: unknown; data: Record<string, unknown> }) => {
          updates.push(args);
          return { ...movedBoss, ...args.data };
        },
        create: async () => assert.fail("existing WCL Boss should not be duplicated"),
        findMany: async () => [{ id: movedBoss.id, excludeFromProgress: false }],
      },
    };
    const prisma = {
      gameVersionState: {
        findUnique: async () => ({
          currentSeasonId: 1n,
          currentSeason: {
            raids: [{ id: 1n, name: "烈毒之渊", sort: 1, wclZoneId: 53 }],
          },
        }),
      },
      $transaction: async (operation: (tx: typeof transaction) => Promise<unknown>) => operation(transaction),
      raidProgressPlan: {
        findMany: async (args: { where: unknown }) => {
          planLookup = args.where;
          return [];
        },
      },
    } as unknown as PrismaClient;

    const wcl = {
      getRaidZoneInfo: async () => [{ id: 53, name: "烈毒之渊", encounters: [{ id: 3379, name: "尼姆瑞莎·唤波者" }] }],
      getGuildReportPage: async () => assert.fail("no WCL progress plan should be synchronized"),
    };
    await syncGuildRaidProgress(prisma, wcl, { WCL_REGION: "cn", WCL_GUILD_ID: 1 } as AppEnv);

    assert.deepEqual(updates, [
      {
        where: { id: 19n },
        data: { name: "尼姆瑞莎·唤波者", order_index: 1, is_final: 1 },
      },
    ]);
    assert.deepEqual(planLookup, {
      seasonId: 1n,
      raidId: { in: [1n] },
      status: { in: ["ACTIVE", "COMPLETED"] },
    });
  });
});

describe("raid progress backfill", () => {
  it("retries the historical window after a zero-report run and preserves an established watermark", async () => {
    const lastSyncedAt = new Date(Date.now() - 10_000);
    let hasPriorReports = false;
    const updates: Prisma.RaidProgressPlanUpdateArgs[] = [];
    const transaction = {
      bosses: {
        findUnique: async () => ({ id: 1n, raid_id: 1n }),
        update: async () => ({}),
      },
      raidProgressPlan: {
        update: async (args: Prisma.RaidProgressPlanUpdateArgs) => {
          updates.push(args);
        },
      },
    };
    const prisma = {
      gameVersionState: {
        findUnique: async () => ({
          currentSeasonId: 1n,
          currentSeason: {
            raids: [{ id: 1n, name: "团本", sort: 1, wclZoneId: 53 }],
          },
        }),
      },
      raidProgressPlan: {
        findMany: async () => [
          {
            id: 2n,
            status: "ACTIVE",
            name: "史诗-团本",
            difficulty: 3,
            lastSyncedAt,
            syncCursorAt: null,
            syncCursorEndAt: null,
            syncCursorPage: 1,
          },
        ],
      },
      raidProgressSyncRun: {
        create: async () => ({ id: 2n }),
        findFirst: async () => (hasPriorReports ? { id: 1n } : null),
        update: async () => ({}),
      },
      raidBossProgress: { findMany: async () => [] },
      $transaction: async (operation: (tx: typeof transaction) => Promise<unknown>) => operation(transaction),
    } as unknown as PrismaClient;
    const windows: Array<{ startTime?: number; endTime?: number }> = [];
    const wcl = {
      getRaidZoneInfo: async () => [{ id: 53, name: "团本", encounters: [{ id: 1, name: "Boss" }] }],
      getGuildReportPage: async (input: { startTime?: number; endTime?: number }) => {
        windows.push(input);
        return { reports: [], hasMorePages: false };
      },
    };
    const env = { WCL_REGION: "cn", WCL_GUILD_ID: 1 } as AppEnv;

    await syncGuildRaidProgress(prisma, wcl, env, 2n);
    const firstWindow = windows[0];
    assert.ok(firstWindow);
    assert.equal(firstWindow.endTime, (firstWindow.startTime ?? 0) + 180 * 86_400_000);
    assert.equal(updates[0]?.data.lastSyncedAt, undefined);

    hasPriorReports = true;
    await syncGuildRaidProgress(prisma, wcl, env, 2n);
    const secondWindow = windows[1];
    assert.ok(secondWindow);
    assert.equal(secondWindow.startTime, lastSyncedAt.getTime() - 48 * 60 * 60_000);
    assert.deepEqual(updates[1]?.data.lastSyncedAt, new Date(secondWindow.endTime ?? 0));
  });
});

const start = Date.parse("2026-10-29T12:00:00.000Z");
function fight(code: string, offset: number, players: string[]) {
  return {
    id: 1,
    encounterId: 42,
    name: "Boss",
    difficulty: 4,
    kill: false,
    bossPercent: 32,
    fightPercent: 72,
    startTime: 0,
    endTime: 100_000,
    code,
    startedAt: start + offset,
    durationMs: 100_000,
    friendlyPlayers: players,
    phaseData: {
      phases: [{ id: 1, name: "Stage One", isIntermission: false }],
      transitions: [{ phaseId: 1, offsetMs: 0 }],
    },
  };
}
function attempt(offset: number, players: string[], reportCode = "report-a") {
  return {
    id: 1n,
    startedAt: new Date(start + offset),
    durationMs: 100_000,
    bossPercent: 35,
    fightPercent: 70,
    phaseData: {
      phases: [{ id: 1, name: "Stage One", isIntermission: false }],
      transitions: [{ phaseId: 1, offsetMs: 0 }],
    },
    players,
    evidence: [{ reportCode }],
  };
}

describe("WCL pull matching", () => {
  it("merges guild fights within five seconds when rosters are compatible", () => {
    assert.equal(findMatchingAttempt(fight("report-b", 4_900, ["a", "b", "c"]), [attempt(0, ["a", "b", "c"])])?.id, 1n);
  });

  it("uses roster overlap for the wider thirty-second window", () => {
    assert.equal(
      findMatchingAttempt(fight("report-b", 20_000, ["a", "b", "c", "d"]), [attempt(0, ["a", "b", "c", "d"])])?.id,
      1n,
    );
    assert.equal(
      findMatchingAttempt(fight("report-b", 20_000, ["x", "y", "z"]), [attempt(0, ["a", "b", "c"])]),
      undefined,
    );
  });

  it("rejects a contradictory roster even when timestamps are close", () => {
    assert.equal(findMatchingAttempt(fight("report-b", 1_000, ["x", "y"]), [attempt(0, ["a", "b"])]), undefined);
  });

  it("keeps same-report and ambiguous candidates separate", () => {
    assert.equal(findMatchingAttempt(fight("report-a", 0, ["a"]), [attempt(0, ["a"])]), undefined);
    assert.equal(
      findMatchingAttempt(fight("report-b", 0, ["a"]), [attempt(0, ["a"]), { ...attempt(0, ["a"]), id: 2n }]),
      undefined,
    );
  });
});
