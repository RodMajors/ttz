import { characterSearchResultsSchema } from "@ttz/contracts";
import { describe, expect, it, vi } from "vitest";
import type { PrismaService } from "../database/prisma.service";
import type { CharactersService } from "./characters.service";
import { MembersController } from "./members.controller";
import { MembersService } from "./members.service";

describe("MembersController current-state settings", () => {
  it("rejects self-approval and self-revocation before calling the service", async () => {
    const approve = vi.fn();
    const controller = new MembersController({ approve } as unknown as MembersService, {} as CharactersService);

    await expect(controller.approve(member(), "3", { approved: true })).rejects.toMatchObject({
      response: { code: "SELF_MEMBERSHIP_APPROVAL" },
    });
    await expect(
      controller.approve(member(), "3", { approved: false, reason: "需要由其他管理员审核" }),
    ).rejects.toMatchObject({
      response: { code: "SELF_MEMBERSHIP_APPROVAL" },
    });
    expect(approve).not.toHaveBeenCalled();
  });

  it("returns a public profile only for approved active members and omits private character identifiers", async () => {
    const character = {
      id: 12n,
      userId: 3n,
      name: "Main",
      serverName: "伊森利恩",
      serverSlug: "yishenlien",
      serverRegion: "cn",
      classId: 1,
      raceId: null,
      race: null,
      raceName: null,
      gender: null,
      faction: 1,
      guildName: null,
      guildServerName: null,
      guildServerSlug: null,
      activeSpecName: "防护",
      level: 80,
      activeTitle: null,
      serverTypeName: null,
      itemLevel: 700,
      averageItemLevel: 700,
      lastLoginAt: null,
      achievementPoints: null,
      isMain: 1,
      isRetired: 0,
      wclId: 100n,
      wclCanonicalId: 100n,
      wclVerificationStatus: 2,
      wclEvidence: "private proof",
      characterClass: {
        name: "战士",
        en_name: "WARRIOR",
        icon: null,
        color: "#c79c6e",
        specs: [],
      },
      verifiedByUser: null,
      itemLevelUpdatedAt: null,
      wclVerifiedAt: null,
      wclVerifiedBy: null,
      wclVerificationNote: null,
      remark: null,
      created_at: new Date(),
      updated_at: new Date(),
    };
    const findFirst = vi.fn().mockResolvedValue({
      id: 3n,
      name: "Member",
      guildNickname: "团员",
      wxNickname: "微信名",
      avatar: "https://cos.example/avatar.png",
      characters: [character],
    });
    const controller = createController({ user: { findFirst } });

    const profile = await controller.publicProfile("3");

    expect(findFirst).toHaveBeenCalledWith(expect.objectContaining({ where: { id: 3n, isApproved: 1, status: 1 } }));
    expect(profile).toMatchObject({
      id: "3",
      name: "Member",
      guildNickname: "团员",
      wxNickname: "微信名",
      mainCharacter: { id: "12", name: "Main" },
    });
    expect(profile.characters[0]).not.toHaveProperty("verificationEvidence");
    expect(profile.characters[0]).not.toHaveProperty("wclId");
  });

  it("searches active guild characters by name or member name for activity inviters", async () => {
    const character = {
      id: 12n,
      userId: 3n,
      name: "Main",
      serverName: "伊森利恩",
      serverSlug: "yishenlien",
      serverRegion: "cn",
      classId: 1,
      raceId: null,
      race: null,
      raceName: null,
      gender: null,
      faction: 1,
      guildName: null,
      guildServerName: null,
      guildServerSlug: null,
      activeSpecName: "防护",
      level: 80,
      activeTitle: null,
      serverTypeName: null,
      itemLevel: 700,
      averageItemLevel: 700,
      lastLoginAt: null,
      achievementPoints: null,
      isMain: 1,
      isRetired: 0,
      wclId: 100n,
      wclCanonicalId: 100n,
      wclVerificationStatus: 2,
      wclEvidence: "verified",
      characterClass: {
        name: "战士",
        en_name: "WARRIOR",
        icon: null,
        color: "#c79c6e",
        specs: [{ id: 1, name: "防护", icon: null, role: 1 }],
      },
      verifiedByUser: null,
      user: { name: "Member", guildNickname: "团员" },
      itemLevelUpdatedAt: null,
      wclVerifiedAt: null,
      wclVerifiedBy: null,
      wclVerificationNote: null,
      remark: null,
      created_at: new Date(),
      updated_at: new Date(),
    };
    const findMany = vi.fn().mockResolvedValue([character]);
    const controller = createController({ character: { findMany } });

    const results = await controller.searchCharacters({ search: "团员" });

    expect(findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          isRetired: 0,
          user: { isApproved: 1, status: 1 },
          OR: expect.arrayContaining([
            { name: { contains: "团员" } },
            { user: { guildNickname: { contains: "团员" } } },
          ]),
        }),
        take: 30,
      }),
    );
    expect(results).toMatchObject([{ memberName: "团员", character: { id: "12", name: "Main" } }]);
    expect(characterSearchResultsSchema.parse(results)).toHaveLength(1);
  });

  it("returns enabled notification defaults before a preference row exists", async () => {
    const prisma = { notificationPreference: { findUnique: vi.fn().mockResolvedValue(null) } };
    const controller = createController(prisma);

    await expect(controller.notificationPreferences(member())).resolves.toEqual({
      activityPublished: true,
      signupResult: true,
      beforeTeamUp: true,
      activityCancelled: true,
    });
  });

  it("persists notification flags as database booleans", async () => {
    const upsert = vi.fn().mockResolvedValue({});
    const controller = createController({ notificationPreference: { upsert } });
    const body = { activityPublished: false, signupResult: true, beforeTeamUp: false, activityCancelled: true };

    await expect(controller.updateNotificationPreferences(member(), body)).resolves.toEqual(body);
    expect(upsert).toHaveBeenCalledWith({
      where: { userId: 3n },
      create: { userId: 3n, activityPublished: 0, signupResult: 1, beforeTeamUp: 0, activityCancelled: 1 },
      update: { activityPublished: 0, signupResult: 1, beforeTeamUp: 0, activityCancelled: 1 },
    });
  });

  it("records the administrator assigning a current identity-group label", async () => {
    const transaction = {
      guildGroupMember: {
        createMany: vi.fn().mockResolvedValue({ count: 1 }),
        findUniqueOrThrow: vi.fn().mockResolvedValue({ id: 8n }),
      },
      guildGroup: { findUnique: vi.fn().mockResolvedValue({ name: "开荒组" }) },
      guildGroupProgressPlan: { findMany: vi.fn().mockResolvedValue([]) },
      raidProgressPlan: { updateMany: vi.fn().mockResolvedValue({ count: 0 }) },
      guildGroupMembershipHistory: { create: vi.fn().mockResolvedValue({ id: 9n }) },
      memberManagementEvent: { create: vi.fn().mockResolvedValue({ id: 10n }) },
    };
    const prisma = {
      $transaction: vi.fn(async (callback: (tx: typeof transaction) => Promise<unknown>) => callback(transaction)),
    };
    const controller = createController(prisma);

    await controller.addToGroup(member(), "4", { userId: "7" });

    expect(transaction.guildGroupMember.createMany).toHaveBeenCalledWith({
      data: [expect.objectContaining({ groupId: 4n, userId: 7n, addedBy: 3n })],
      skipDuplicates: true,
    });
    expect(transaction.guildGroupMembershipHistory.create).toHaveBeenCalledWith({
      data: expect.objectContaining({ groupId: 4n, userId: 7n, addedBy: 3n }),
    });
    expect(transaction.memberManagementEvent.create).toHaveBeenCalledWith({
      data: { userId: 7n, actorId: 3n, action: "GROUP_JOINED", details: "加入身份组 开荒组" },
    });
  });
});

function createController(prisma: Record<string, unknown>) {
  return new MembersController(new MembersService(prisma as unknown as PrismaService), {} as CharactersService);
}

function member() {
  return {
    id: 3n,
    name: "Admin",
    wxNickname: "Admin",
    guildNickname: "Admin",
    privilege: 1 as const,
    isApproved: true,
    profileComplete: true,
    status: 1,
  };
}
