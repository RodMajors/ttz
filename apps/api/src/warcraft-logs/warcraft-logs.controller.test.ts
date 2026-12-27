import { wclActivityAttendancePreviewSchema, wclReportDetailSchema, wclReportListSchema } from "@ttz/contracts";
import { describe, expect, it, vi } from "vitest";
import type { PrismaService } from "../database/prisma.service";
import { WarcraftLogsController } from "./warcraft-logs.controller";
import type { WclQueueService } from "./wcl-queue.service";
import { WclReportsService } from "./wcl-reports.service";

describe("WCL attendance confirmation", () => {
  it("lists reports only for the activity owner", async () => {
    const prisma = {
      activity: { findFirst: vi.fn().mockResolvedValue({ id: 2n, creator: 3n, isDeleted: 0 }) },
      wclReport: {
        findMany: vi.fn().mockResolvedValue([
          {
            id: 9n,
            reportCode: "AbCdEf123",
            status: 2,
            importedAt: new Date("2026-11-13T00:00:00.000Z"),
            errorMessage: null,
            createdAt: new Date("2026-11-12T00:00:00.000Z"),
          },
        ]),
      },
    };
    const controller = new WarcraftLogsController(
      new WclReportsService(prisma as unknown as PrismaService, {} as WclQueueService),
      {} as never,
    );

    const result = await controller.list(member(), "2");
    expect(wclReportListSchema.parse(result)).toEqual(result);
    await expect(Promise.resolve(result)).resolves.toEqual([
      {
        id: "9",
        reportCode: "AbCdEf123",
        status: 2,
        importedAt: "2026-11-13T00:00:00.000Z",
        errorMessage: null,
        createdAt: "2026-11-12T00:00:00.000Z",
      },
    ]);
  });

  it("deduplicates attendance across linked report logs using mapped TTZ members", async () => {
    const actor = (reportId: bigint, characterId: bigint, characterName: string) => ({
      id: reportId * 10n,
      reportId,
      actorName: "Player",
      matchStatus: 1,
      characterId,
      character: {
        id: characterId,
        userId: 6n,
        name: characterName,
        serverName: "Realm",
        characterClass: { en_name: "Warrior", wclSlug: "Warrior" },
        user: { id: 6n, name: "Member", guildNickname: null },
      },
    });
    const prisma = {
      raids: { findFirst: vi.fn().mockResolvedValue({ wclZoneId: 53 }) },
      activity: {
        findFirst: vi.fn().mockResolvedValue({
          id: 2n,
          name: "Progress",
          creator: 3n,
          status: 2,
          typeDefinition: { code: "raid_progress" },
          activity_raid_ext: {
            progress_plan_id: 7n,
            raids: { id: 1n },
            progressPlan: { raidId: 1n, seasonId: 2n },
          },
        }),
      },
      wclReport: {
        findMany: vi.fn().mockResolvedValue([
          { id: 10n, reportCode: "report-a", status: 2 },
          { id: 11n, reportCode: "report-b", status: 2 },
        ]),
      },
      wclReportActor: { findMany: vi.fn().mockResolvedValue([actor(10n, 100n, "Player"), actor(11n, 100n, "Player")]) },
      wclReportFightEvidence: {
        findMany: vi.fn().mockResolvedValue([
          { reportCode: "report-a", attemptId: 20n },
          { reportCode: "report-b", attemptId: 20n },
        ]),
      },
      attendanceRecord: {
        findMany: vi.fn().mockResolvedValue([{ userId: 6n, status: 4, manuallyConfirmed: true }]),
      },
    };
    const wcl = {
      getGuildAttendancePage: vi.fn().mockResolvedValue({
        total: 2,
        perPage: 25,
        currentPage: 1,
        lastPage: 1,
        from: 1,
        to: 2,
        hasMorePages: false,
        reports: [
          {
            code: "report-a",
            startTime: 1_000,
            zone: { id: 53, name: "Zone" },
            players: [
              { name: "Player", type: "Warrior", presence: 2 as const },
              { name: "Unknown", type: "Mage", presence: 1 as const },
            ],
          },
          {
            code: "report-b",
            startTime: 2_000,
            zone: { id: 53, name: "Zone" },
            players: [{ name: "Player", type: "Warrior", presence: 1 as const }],
          },
        ],
      }),
    };
    const controller = new WarcraftLogsController(
      new WclReportsService(prisma as unknown as PrismaService, {} as WclQueueService, wcl as never),
      {} as never,
    );

    const result = await controller.activityAttendancePreview(member(), "2");

    expect(wclActivityAttendancePreviewSchema.parse(result)).toEqual(result);
    expect(result.scanLimitReached).toBe(false);
    expect(result.duplicateReportGroups).toEqual([["report-a", "report-b"]]);
    expect(result.suggestions).toEqual([
      {
        userId: "6",
        memberName: "Member",
        characterId: "100",
        characterName: "Player",
        realm: "Realm",
        status: "PRESENT",
        reportCodes: ["report-a", "report-b"],
        sourceReportCode: "report-b",
        manuallyConfirmed: true,
        existingStatus: "UNEXCUSED_ABSENCE",
      },
    ]);
    expect(result.unmatchedPlayers).toEqual([
      { reportCode: "report-a", name: "Unknown", className: "Mage", presence: 1, reason: "UNMAPPED" },
    ]);
    expect(wcl.getGuildAttendancePage).toHaveBeenCalledWith({
      guildId: 820881,
      zoneId: 53,
      page: 1,
      limit: 25,
      region: "cn",
    });
  });

  it("applies an activity-level suggestion once and preserves WCL source evidence", async () => {
    const attendanceUpdate = vi.fn().mockResolvedValue({ count: 1 });
    const suggestionUpsert = vi.fn().mockResolvedValue({});
    const transaction = {
      attendanceRecord: {
        findUnique: vi.fn().mockResolvedValue({ manuallyConfirmed: false }),
        updateMany: attendanceUpdate,
      },
      wclAttendanceSuggestion: { upsert: suggestionUpsert },
    };
    const report = { id: 10n, reportCode: "report-a", status: 2 };
    const prisma = {
      raids: { findFirst: vi.fn().mockResolvedValue({ wclZoneId: 53 }) },
      activity: {
        findFirst: vi.fn().mockResolvedValue({
          id: 2n,
          name: "Progress",
          creator: 3n,
          status: 2,
          typeDefinition: { code: "raid_progress" },
          activity_raid_ext: {
            progress_plan_id: 7n,
            raids: { id: 1n },
            progressPlan: { raidId: 1n, seasonId: 2n },
          },
        }),
      },
      wclReport: {
        findMany: vi
          .fn()
          .mockResolvedValueOnce([report])
          .mockResolvedValueOnce([{ id: 10n, reportCode: "report-a" }]),
      },
      wclReportActor: {
        findMany: vi.fn().mockResolvedValue([
          {
            id: 100n,
            reportId: 10n,
            actorName: "Player",
            matchStatus: 1,
            characterId: 20n,
            character: {
              id: 20n,
              userId: 6n,
              name: "Player",
              serverName: "Realm",
              characterClass: { en_name: "Warrior", wclSlug: "Warrior" },
              user: { id: 6n, name: "Member", guildNickname: null },
            },
          },
        ]),
      },
      wclReportFightEvidence: { findMany: vi.fn().mockResolvedValue([]) },
      attendanceRecord: {
        findMany: vi.fn().mockResolvedValue([{ userId: 6n, status: 0, manuallyConfirmed: false }]),
      },
      $transaction: vi.fn(async (callback: (tx: typeof transaction) => unknown) => callback(transaction)),
    };
    const wcl = {
      getGuildAttendancePage: vi.fn().mockResolvedValue({
        total: 1,
        perPage: 25,
        currentPage: 1,
        lastPage: 1,
        from: 1,
        to: 1,
        hasMorePages: false,
        reports: [
          {
            code: "report-a",
            startTime: 1_000,
            zone: { id: 53, name: "Zone" },
            players: [{ name: "Player", type: "Warrior", presence: 1 as const }],
          },
        ],
      }),
    };
    const controller = new WarcraftLogsController(
      new WclReportsService(prisma as unknown as PrismaService, {} as WclQueueService, wcl as never),
      {} as never,
    );

    await expect(
      controller.applyActivityAttendanceSuggestions(member(), "2", {
        statuses: [{ userId: "6", status: "PRESENT" }],
      }),
    ).resolves.toEqual({ applied: 1 });
    expect(attendanceUpdate).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { activityId: 2n, userId: 6n, manuallyConfirmed: false },
        data: expect.objectContaining({
          characterId: 20n,
          wclReportId: 10n,
          status: 1,
          source: 1,
          manuallyConfirmed: false,
        }),
      }),
    );
    expect(suggestionUpsert).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { reportId_userId: { reportId: 10n, userId: 6n } },
        create: expect.objectContaining({ status: 1, appliedBy: 3n }),
      }),
    );
  });

  it("does not overwrite a manual attendance confirmation made during WCL suggestion application", async () => {
    const updateMany = vi.fn().mockResolvedValue({ count: 0 });
    const suggestionUpsert = vi.fn();
    const transaction = {
      attendanceRecord: {
        findUnique: vi.fn().mockResolvedValue({ manuallyConfirmed: false }),
        updateMany,
      },
      wclAttendanceSuggestion: { upsert: suggestionUpsert },
    };
    const prisma = {
      wclReport: { findMany: vi.fn().mockResolvedValue([{ id: 10n, reportCode: "report-a" }]) },
      $transaction: vi.fn(async (callback: (tx: typeof transaction) => unknown) => callback(transaction)),
    };
    const service = new WclReportsService(prisma as unknown as PrismaService, {} as WclQueueService, {} as never);
    vi.spyOn(service, "activityAttendancePreview").mockResolvedValue({
      activityId: "2",
      activityName: "Progress",
      zoneId: 53,
      scannedPages: 1,
      scanLimitReached: false,
      reports: [{ reportCode: "report-a", imported: true, attendanceFound: true, matchedPlayerCount: 1 }],
      duplicateReportGroups: [],
      suggestions: [
        {
          userId: "6",
          memberName: "Member",
          characterId: "20",
          characterName: "Player",
          realm: "Realm",
          status: "PRESENT",
          reportCodes: ["report-a"],
          sourceReportCode: "report-a",
          manuallyConfirmed: false,
          existingStatus: "UNKNOWN",
        },
      ],
      unmatchedPlayers: [],
    });

    await expect(
      service.applyActivityAttendanceSuggestions(2n, { statuses: [{ userId: "6", status: "PRESENT" }] }, member()),
    ).rejects.toMatchObject({ response: { code: "MANUAL_ATTENDANCE_PROTECTED" } });
    expect(updateMany).toHaveBeenCalledOnce();
    expect(suggestionUpsert).not.toHaveBeenCalled();
  });

  it("serializes actor mappings and attendance suggestions", async () => {
    const prisma = {
      wclReport: {
        findUnique: vi.fn().mockResolvedValue({
          id: 1n,
          activityId: 2n,
          reportCode: "AbCdEf123",
          region: "CN",
          serverId: 569,
          status: 2,
          importedAt: new Date("2026-11-13T00:00:00.000Z"),
          errorMessage: null,
          createdAt: new Date("2026-11-12T00:00:00.000Z"),
          summaryJson: { fightCount: 10 },
          activity: { creator: 3n },
          actors: [
            {
              actorId: 7n,
              actorName: "Actor",
              realmName: "伊森利恩",
              characterId: 5n,
              matchStatus: 1,
              character: { id: 5n, name: "Actor", serverName: "伊森利恩", userId: 6n },
            },
          ],
          suggestions: [
            {
              userId: 6n,
              characterId: 5n,
              status: 1,
              appliedAt: null,
              user: { id: 6n, name: "Member", guildNickname: null },
            },
          ],
        }),
      },
    };
    const controller = new WarcraftLogsController(
      new WclReportsService(prisma as unknown as PrismaService, {} as WclQueueService),
      {} as never,
    );

    const result = await controller.get(member(), "1");

    expect(wclReportDetailSchema.parse(result)).toEqual(result);
    expect(result.summary).toEqual({ fightCount: 10 });
    expect(result.actors[0]).toEqual({
      actorId: "7",
      actorName: "Actor",
      realmName: "伊森利恩",
      characterId: "5",
      matchStatus: 1,
      character: { id: "5", name: "Actor", realm: "伊森利恩" },
    });
    expect(result.suggestions[0]).toEqual({
      userId: "6",
      memberName: "Member",
      characterId: "5",
      status: "PRESENT",
      appliedAt: null,
    });
  });

  it("creates a suggestion when a leader manually matches an actor", async () => {
    const create = vi.fn().mockResolvedValue({});
    const transaction = {
      wclReportActor: { updateMany: vi.fn().mockResolvedValue({ count: 1 }) },
      wclAttendanceSuggestion: { findUnique: vi.fn().mockResolvedValue(null), create },
    };
    const prisma = {
      wclReport: { findUnique: vi.fn().mockResolvedValue({ id: 1n, activityId: 2n, activity: { creator: 3n } }) },
      wclReportActor: { findMany: vi.fn().mockResolvedValue([{ actorId: 7n, actorName: "Actor", realmName: null }]) },
      character: { findFirst: vi.fn().mockResolvedValue({ id: 5n, userId: 6n }) },
      $transaction: vi.fn(async (fn: (tx: typeof transaction) => unknown) => fn(transaction)),
    };
    const controller = new WarcraftLogsController(
      new WclReportsService(prisma as unknown as PrismaService, {} as WclQueueService),
      {} as never,
    );
    await controller.mapActors(member(), "1", {
      mappings: [{ actorId: "7", characterId: "5", ignored: false }],
    });
    expect(create).toHaveBeenCalledWith({ data: { reportId: 1n, userId: 6n, characterId: 5n, status: 1 } });
  });

  it.each([false, true])("protects manually confirmed records: %s", async (manuallyConfirmed) => {
    const updateAttendance = vi.fn().mockResolvedValue({ count: manuallyConfirmed ? 0 : 1 });
    const update = vi.fn().mockResolvedValue({});
    const transaction = {
      wclAttendanceSuggestion: { findUnique: vi.fn().mockResolvedValue({ id: 4n, characterId: 5n }), update },
      attendanceRecord: { updateMany: updateAttendance },
    };
    const prisma = {
      wclReport: { findUnique: vi.fn().mockResolvedValue({ id: 1n, activityId: 2n, activity: { creator: 3n } }) },
      $transaction: vi.fn(async (fn: (tx: typeof transaction) => unknown) => fn(transaction)),
    };
    const controller = new WarcraftLogsController(
      new WclReportsService(prisma as unknown as PrismaService, {} as WclQueueService),
      {} as never,
    );
    const request = controller.applySuggestions(member(), "1", { statuses: [{ userId: "6", status: "PRESENT" }] });
    if (manuallyConfirmed) {
      await expect(request).rejects.toMatchObject({ response: { code: "MANUAL_ATTENDANCE_PROTECTED" } });
      expect(update).not.toHaveBeenCalled();
    } else {
      await expect(request).resolves.toEqual({ applied: 1 });
      expect(updateAttendance).toHaveBeenCalledWith(
        expect.objectContaining({
          where: { activityId: 2n, userId: 6n, manuallyConfirmed: false },
        }),
      );
      expect(update).toHaveBeenCalledOnce();
    }
  });
});

function member() {
  return {
    id: 3n,
    name: "Leader",
    wxNickname: "Leader",
    guildNickname: "Leader",
    privilege: 0 as const,
    isApproved: true,
    profileComplete: true,
    status: 1,
  };
}
