import { WarcraftLogsClient } from "@ttz/warcraft-logs";
import { describe, expect, it, vi } from "vitest";
import type { PrismaService } from "../database/prisma.service";
import { bestPhaseProgress, progressionPullPhases, RaidProgressService } from "./raid-progress.service";

describe("RaidProgressService", () => {
  it("includes a source WCL report and fight link for each attempt", async () => {
    const prisma = {
      raidBossProgress: {
        findUnique: vi.fn().mockResolvedValue({ id: 7n, boss: { excludeFromProgress: false } }),
      },
      raidBossAttempt: {
        findMany: vi.fn().mockResolvedValue([
          {
            startedAt: new Date("2026-11-20T12:00:00.000Z"),
            durationMs: 120_000,
            kill: false,
            bossPercent: 54.99,
            fightPercent: 90.99,
            phaseData: {
              phases: [{ id: 1, name: "Stage One", isIntermission: false }],
              transitions: [{ phaseId: 1, offsetMs: 0 }],
            },
            sources: [{ reportCode: "abc123", fightId: 4 }],
          },
        ]),
      },
    } as unknown as PrismaService;

    const result = await new RaidProgressService(prisma).getBossAttempts(2n, 3n);

    expect(result).toEqual([
      {
        pull: 1,
        startedAt: "2026-11-20T12:00:00.000Z",
        durationMs: 120_000,
        kill: false,
        bossPercent: 54.99,
        fightPercent: 90.99,
        phaseData: {
          phases: [{ id: 1, name: "Stage One", isIntermission: false }],
          transitions: [{ phaseId: 1, offsetMs: 0 }],
        },
        reportCode: "abc123",
        fightId: 4,
      },
    ]);
  });

  it("selects the first kill before a lower-health wipe for best-pull graphs", async () => {
    const getGraph = vi.spyOn(WarcraftLogsClient.prototype, "getFightMetricGraph").mockResolvedValue({
      durationMs: 60_000,
      points: [{ timeMs: 0, dps: 100, hps: 20, dtps: 30 }],
    });
    const prisma = {
      raidBossProgress: {
        findUnique: vi.fn().mockResolvedValue({ id: 7n, boss: { excludeFromProgress: false } }),
      },
      raidBossAttempt: {
        findMany: vi.fn().mockResolvedValue([
          {
            startedAt: new Date("2026-11-20T12:00:00.000Z"),
            durationMs: 70_000,
            kill: false,
            bossPercent: 0.01,
            fightPercent: 80,
            phaseData: null,
            sources: [{ reportCode: "wipe", fightId: 1 }],
          },
          {
            startedAt: new Date("2026-11-20T12:10:00.000Z"),
            durationMs: 60_000,
            kill: true,
            bossPercent: 0,
            fightPercent: 100,
            phaseData: null,
            sources: [{ reportCode: "kill", fightId: 2 }],
          },
        ]),
      },
    } as unknown as PrismaService;

    await expect(new RaidProgressService(prisma).getBestAttemptMetrics(2n, 3n)).resolves.toMatchObject({
      pull: 2,
      selection: "FIRST_KILL",
      kill: true,
      reportCode: "kill",
      fightId: 2,
      points: [{ dps: 100, hps: 20, dtps: 30 }],
    });
    expect(getGraph).toHaveBeenCalledWith("kill", 2, "cn");
    getGraph.mockRestore();
  });

  it("prefers the lowest-health Pull within the furthest reached phase", () => {
    const phases = [
      { id: 1, name: "Stage One", isIntermission: false },
      { id: 2, name: "Stage Two", isIntermission: false },
    ];
    expect(
      bestPhaseProgress([
        { kill: false, bossPercent: 54, phaseData: { phases, transitions: [{ phaseId: 1, offsetMs: 0 }] } },
        {
          kill: false,
          bossPercent: 2.86,
          phaseData: {
            phases,
            transitions: [
              { phaseId: 1, offsetMs: 0 },
              { phaseId: 2, offsetMs: 90_000 },
            ],
          },
        },
        { kill: false, bossPercent: 0.01, phaseData: { phases, transitions: [{ phaseId: 1, offsetMs: 0 }] } },
      ]),
    ).toEqual({ bestPercent: 2.86, bestPhaseNumber: 2, bestPhaseIsIntermission: false });
  });

  it("uses the pull with the lowest remaining Boss health when no kill exists", async () => {
    const getGraph = vi.spyOn(WarcraftLogsClient.prototype, "getFightMetricGraph").mockResolvedValue({
      durationMs: 90_000,
      points: [{ timeMs: 0, dps: 200, hps: 30, dtps: 40 }],
    });
    const attempts = [45, 12, 30].map((bossPercent, index) => ({
      startedAt: new Date(`2026-11-20T12:${String(index).padStart(2, "0")}:00.000Z`),
      durationMs: 90_000,
      kill: false,
      bossPercent,
      fightPercent: 90 - index,
      phaseData: null,
      sources: [{ reportCode: `report-${index}`, fightId: index + 1 }],
    }));
    const prisma = {
      raidBossProgress: {
        findUnique: vi.fn().mockResolvedValue({ id: 7n, boss: { excludeFromProgress: false } }),
      },
      raidBossAttempt: { findMany: vi.fn().mockResolvedValue(attempts) },
    } as unknown as PrismaService;

    await expect(new RaidProgressService(prisma).getBestAttemptMetrics(2n, 3n)).resolves.toMatchObject({
      pull: 2,
      selection: "LOWEST_HEALTH",
      bossPercent: 12,
      reportCode: "report-1",
      fightId: 2,
    });
    expect(getGraph).toHaveBeenCalledWith("report-1", 2, "cn");
    getGraph.mockRestore();
  });

  it("carries the furthest WCL phase forward across later pulls", () => {
    const phases = [
      { id: 1, name: "Stage One", isIntermission: false },
      { id: 2, name: "Stage Two", isIntermission: false },
      { id: 3, name: "Intermission", isIntermission: true },
      { id: 4, name: "Stage Three", isIntermission: false },
    ];
    expect(
      progressionPullPhases([
        {
          kill: false,
          bossPercent: 40,
          phaseData: { phases, transitions: [{ phaseId: 1, offsetMs: 0 }] },
        },
        {
          kill: false,
          bossPercent: 25,
          phaseData: {
            phases,
            transitions: [
              { phaseId: 1, offsetMs: 0 },
              { phaseId: 2, offsetMs: 60_000 },
            ],
          },
        },
        {
          kill: false,
          bossPercent: 15,
          phaseData: { phases, transitions: [{ phaseId: 1, offsetMs: 0 }] },
        },
      ]),
    ).toEqual([
      { phaseId: 1, phaseNumber: 1, phaseName: "Stage One", isIntermission: false },
      { phaseId: 2, phaseNumber: 2, phaseName: "Stage Two", isIntermission: false },
      { phaseId: 2, phaseNumber: 2, phaseName: "Stage Two", isIntermission: false },
    ]);
  });

  it("records a manual override without changing WCL evidence", async () => {
    const update = vi.fn().mockResolvedValue({ id: 7n, manualStatus: "PROGRESSING" });
    const createLog = vi.fn().mockResolvedValue({ id: 1n });
    const prisma = {
      raidBossProgress: {
        findUnique: vi.fn().mockResolvedValue({
          id: 7n,
          wclStatus: "DEFEATED",
          wclBestPercent: 0,
          manualStatus: null,
          manualBestPercent: null,
          manualFirstKillAt: null,
          manualLastKillAt: null,
          manualReason: null,
        }),
      },
      $transaction: vi.fn(async (callback) =>
        callback({
          raidBossProgress: { update },
          raidBossProgressOverrideLog: { create: createLog },
        }),
      ),
    } as unknown as PrismaService;

    const result = await new RaidProgressService(prisma).overrideBoss(7n, 9n, {
      status: "PROGRESSING",
      bestPercent: 31.5,
      firstKillAt: null,
      lastKillAt: null,
      reason: "WCL 尚未上传",
    });

    expect(result).toEqual({ id: "7", manuallyOverridden: true });
    expect(update).toHaveBeenCalledWith({
      where: { id: 7n },
      data: expect.objectContaining({
        manualStatus: "PROGRESSING",
        manualBestPercent: 31.5,
        manualUpdatedBy: 9n,
      }),
    });
    expect(update.mock.calls[0]?.[0].data).not.toHaveProperty("wclStatus");
    expect(createLog).toHaveBeenCalledWith({
      data: expect.objectContaining({
        progressId: 7n,
        beforeValue: expect.objectContaining({ status: null }),
        afterValue: expect.objectContaining({ status: "PROGRESSING" }),
        updatedBy: 9n,
      }),
    });
  });
});
