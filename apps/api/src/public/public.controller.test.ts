import { describe, expect, it, vi } from "vitest";
import type { PrismaService } from "../database/prisma.service";
import { SiteSettingsController } from "./public.controller";
import { PublicService } from "./public.service";

describe("Public roster", () => {
  it("selects one non-retired main per approved core member without exposing account or character IDs", async () => {
    const findMany = vi.fn().mockResolvedValue([
      {
        id: 1n,
        name: "private",
        wxNickname: "not public",
        characters: [
          {
            id: 1n,
            name: "主力",
            activeSpecName: "防护",
            characterClass: { name: "战士", color: "#C69B6D", specs: [{ name: "防护", role: 1 }] },
          },
        ],
      },
      { characters: [] },
      {
        characters: [
          {
            name: "未知",
            activeSpecName: null,
            characterClass: { name: "牧师", color: "#FFFFFF", specs: [{ name: "神圣", role: 2 }] },
          },
        ],
      },
    ]);
    const service = new PublicService({ user: { findMany } } as unknown as PrismaService, {} as never);
    expect(await service.roster()).toEqual([
      { name: "主力", className: "战士", classColor: "#C69B6D", activeSpecName: "防护", role: "TANK" },
      { name: "未知", className: "牧师", classColor: "#FFFFFF", activeSpecName: null, role: null },
    ]);
    expect(findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { status: 1, isApproved: 1, groupMemberships: { some: { groupId: 1n, group: { isActive: 1 } } } },
        select: { characters: expect.objectContaining({ where: { isMain: 1, isRetired: 0 }, take: 1 }) },
      }),
    );
  });
});

describe("SiteSettingsController", () => {
  it("records the administrator updating structured public content", async () => {
    const upsert = vi.fn().mockResolvedValue({ jsonValue: { tagline: "Updated" } });
    const controller = new SiteSettingsController(
      new PublicService({ siteSetting: { upsert } } as unknown as PrismaService, {} as never),
    );

    const body = {
      name: "TTZ",
      tagline: "Updated",
      description: "Guild",
      realm: "伊森利恩",
      faction: "部落",
      schedule: [],
      highlights: [],
    };
    await expect(controller.put(admin(), "guild_profile", body)).resolves.toEqual({
      tagline: "Updated",
    });
    expect(upsert).toHaveBeenCalledWith({
      where: { key: "guild_profile" },
      create: { key: "guild_profile", jsonValue: body, updatedBy: 3n },
      update: { jsonValue: body, updatedBy: 3n },
    });
  });
});

function admin() {
  return {
    id: 3n,
    name: "Admin",
    wxNickname: "Admin",
    guildNickname: "Admin",
    privilege: 1 as const,
    isApproved: true,
    approvalStatus: "APPROVED" as const,
    rejectReason: null,
    profileComplete: true,
    status: 1,
  };
}
