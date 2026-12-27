import { describe, expect, it, vi } from "vitest";
import type { AuthUser } from "../../auth/auth.types";
import type { PrismaService } from "../../database/prisma.service";
import { ActivitiesService } from "../service/activities.service";

describe("activity creation guidance and inviter", () => {
  it("returns only active dungeons in the current season in configured order", async () => {
    const prisma = {
      gameVersionState: { findUnique: vi.fn().mockResolvedValue({ currentSeasonId: 8n }) },
      gameSeasonDungeon: {
        findMany: vi.fn().mockResolvedValue([
          {
            sortOrder: 3,
            dungeon: { id: 12n, name: "时序幽影", short_name: "幽影", icon: null, background: null },
          },
        ]),
      },
    } as unknown as PrismaService;

    await expect(new ActivitiesService(prisma).listCurrentMythicPlusDungeons()).resolves.toEqual([
      { id: "12", name: "时序幽影", shortName: "幽影", icon: null, background: null, sortOrder: 3 },
    ]);
    expect(prisma.gameSeasonDungeon.findMany).toHaveBeenCalledWith({
      where: { seasonId: 8n, dungeon: { is_active: 1 } },
      orderBy: [{ sortOrder: "asc" }, { dungeonId: "asc" }],
      select: {
        sortOrder: true,
        dungeon: { select: { id: true, name: true, short_name: true, icon: true, background: true } },
      },
    });
  });

  it("creates a mythic-plus activity with a current-season dungeon and key level without a team layout", async () => {
    const create = vi.fn().mockResolvedValue({ id: 21n });
    const prisma = {
      activityType: { findUnique: vi.fn().mockResolvedValue({ id: 3n }) },
      gameVersionState: { findUnique: vi.fn().mockResolvedValue({ currentSeasonId: 8n }) },
      gameSeasonDungeon: { findFirst: vi.fn().mockResolvedValue({ dungeonId: 12n }) },
      $transaction: vi.fn(async (callback: (tx: unknown) => unknown) => callback({ activity: { create } })),
    } as unknown as PrismaService;

    await new ActivitiesService(prisma).create(
      {
        name: "大秘境冲层",
        type: "mythic_plus_push",
        beginAt: "2026-12-01T12:00:00.000Z",
        signupDeadline: "2026-12-01T10:00:00.000Z",
        durationMinutes: 120,
        mythicPlus: { dungeonId: "12", keyLevel: 15 },
      },
      admin(),
    );

    expect(create.mock.calls[0]?.[0].data).toMatchObject({
      activity_mythic_plus_ext: { create: { dungeon_id: 12n, key_level: 15 } },
    });
    expect(create.mock.calls[0]?.[0].data.teamLayout).toBeUndefined();
    expect(prisma.gameSeasonDungeon.findFirst).toHaveBeenCalledWith({
      where: { seasonId: 8n, dungeonId: 12n, dungeon: { is_active: 1 } },
      select: { dungeonId: true },
    });
  });

  it("rejects a dungeon outside the current mythic-plus pool", async () => {
    const prisma = {
      activityType: { findUnique: vi.fn().mockResolvedValue({ id: 3n }) },
      gameVersionState: { findUnique: vi.fn().mockResolvedValue({ currentSeasonId: 8n }) },
      gameSeasonDungeon: { findFirst: vi.fn().mockResolvedValue(null) },
    } as unknown as PrismaService;

    await expect(
      new ActivitiesService(prisma).create(
        {
          name: "大秘境低保",
          type: "mythic_plus_vault",
          beginAt: "2026-12-01T12:00:00.000Z",
          signupDeadline: "2026-12-01T10:00:00.000Z",
          durationMinutes: 120,
          mythicPlus: { dungeonId: "999", keyLevel: 10 },
        },
        admin(),
      ),
    ).rejects.toMatchObject({ response: { code: "MYTHIC_PLUS_DUNGEON_UNAVAILABLE" } });
  });

  it("creates an unlimited activity and binds a valid inviter character", async () => {
    const create = vi.fn().mockResolvedValue({ id: 20n });
    const prisma = {
      activityType: { findUnique: vi.fn().mockResolvedValue({ id: 1n }) },
      character: { findFirst: vi.fn().mockResolvedValue({ id: 30n }) },
      $transaction: vi.fn(async (callback: (tx: unknown) => unknown) => callback({ activity: { create } })),
    } as unknown as PrismaService;

    await new ActivitiesService(prisma).create(
      {
        name: "无限人数活动",
        type: "casual",
        description: "",
        beginAt: "2026-12-01T12:00:00.000Z",
        signupDeadline: "2026-12-01T10:00:00.000Z",
        durationMinutes: 120,
        maxPlayers: null,
        tankSlots: null,
        healerSlots: null,
        meleeSlots: null,
        rangedSlots: null,
        inviterId: "30",
      },
      admin(),
    );

    expect(create.mock.calls[0]?.[0].data).toMatchObject({
      passphrase: "123",
      inviter: 30n,
      maxPlayers: null,
      tankSlots: null,
      healerSlots: null,
      meleeSlots: null,
      rangedSlots: null,
    });
  });

  it("rejects an unavailable inviter character", async () => {
    const prisma = {
      activityType: { findUnique: vi.fn().mockResolvedValue({ id: 1n }) },
      character: { findFirst: vi.fn().mockResolvedValue(null) },
    } as unknown as PrismaService;

    await expect(
      new ActivitiesService(prisma).create(
        {
          name: "活动",
          type: "casual",
          description: "",
          beginAt: "2026-12-01T12:00:00.000Z",
          signupDeadline: "2026-12-01T10:00:00.000Z",
          durationMinutes: 120,
          maxPlayers: null,
          inviterId: "99",
        },
        admin(),
      ),
    ).rejects.toMatchObject({ response: { code: "ACTIVITY_INVITER_INVALID" } });
  });
});

function admin(): AuthUser {
  return {
    id: 7n,
    name: "Admin",
    wxNickname: null,
    guildNickname: null,
    privilege: 1,
    isApproved: true,
    profileComplete: true,
    status: 1,
  };
}
