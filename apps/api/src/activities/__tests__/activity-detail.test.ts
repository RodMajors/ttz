import { describe, expect, it, vi } from "vitest";
import type { PrismaService } from "../../database/prisma.service";
import { ActivitiesService } from "../service/activities.service";

describe("activity detail DTO", () => {
  it("serializes mythic-plus dungeon and key level without raid details", async () => {
    const activity = {
      ...fixture(0),
      typeDefinition: { code: "mythic_plus_push", name: "大秘境冲层" },
      activity_mythic_plus_ext: {
        dungeon_id: 12n,
        key_level: 15,
        dungeons: { name: "时序幽影", icon: null, background: null },
      },
    };
    const service = new ActivitiesService({
      activity: { findFirst: vi.fn().mockResolvedValue(activity) },
    } as unknown as PrismaService);

    const result = await service.get(1n, member());

    expect(result.raid).toBeNull();
    expect(result.mythicPlus).toEqual({
      dungeonId: "12",
      dungeonName: "时序幽影",
      dungeonIcon: null,
      dungeonBackground: null,
      keyLevel: 15,
    });
    expect(result.teamLayout).toBeNull();
  });

  it("hides another creator's draft from ordinary members", async () => {
    const activity = fixture(0);
    activity.status = 0;
    const service = new ActivitiesService({
      activity: { findFirst: vi.fn().mockResolvedValue(activity) },
    } as unknown as PrismaService);

    await expect(service.get(1n, member())).rejects.toMatchObject({ response: { code: "ACTIVITY_NOT_FOUND" } });
  });

  it.each([
    { signupStatus: 0, canChange: true },
    { signupStatus: 1, canChange: false },
  ])("reports member change policy for signup status $signupStatus", async ({ signupStatus, canChange }) => {
    const activity = fixture(signupStatus);
    const service = new ActivitiesService({
      activity: { findFirst: vi.fn().mockResolvedValue(activity) },
    } as unknown as PrismaService);

    const result = await service.get(1n, member());

    expect(result.canChangeMySignup).toBe(canChange);
    expect(result.creator).toMatchObject({ id: "9", name: "Leader", mainCharacter: null });
    expect(result.creator).toMatchObject({ id: "9", name: "Leader", mainCharacter: null });
    expect(result.mySignup?.status).toBe(signupStatus === 1 ? "CONFIRMED" : "PENDING");
    expect(result.mySignup?.officerNote).toBeUndefined();
    expect(result.mySignup?.decisionReason).toBeUndefined();
    expect(result.mySignup?.character).toMatchObject({ id: "10", userId: "7", isMain: true });
    expect(result.inviter).toMatchObject({ id: "10", name: "Main" });
  });

  it("shows a rejection reason only to the applicant and managers", async () => {
    const service = new ActivitiesService({
      activity: { findFirst: vi.fn().mockResolvedValue(fixture(4)) },
    } as unknown as PrismaService);
    for (const id of [7n, 9n, 11n]) {
      const result = await service.get(1n, { ...member(), id });
      expect(result.signups[0].decisionReason).toBe(id === 11n ? undefined : "private");
      expect(result.signups[0].officerNote).toBe(id === 9n ? "private" : undefined);
    }
  });

  it("lists active members from progress-plan groups as signup targets without signup rows", async () => {
    const activity = {
      ...fixture(0),
      signupSnapshotCompletedAt: null,
      activity_raid_ext: {
        raid_id: 4n,
        progress_plan_id: 5n,
        difficulty: 3,
        raids: {
          name: "烈毒之渊",
          icon: null,
          background: null,
          season: { name: "乌拉特克的诅咒", expansion: { name: "至暗之夜", nameEn: "Midnight" } },
        },
      },
    };
    const groupFindMany = vi.fn().mockResolvedValue([{ groupId: 2n }, { groupId: 3n }]);
    const membershipFindMany = vi.fn().mockResolvedValue([{ userId: 8n }, { userId: 8n }, { userId: 9n }]);
    const userFindMany = vi.fn().mockResolvedValue([
      { id: 8n, name: "Member 8", guildNickname: "八号", avatar: null, characters: [] },
      { id: 9n, name: "Member 9", guildNickname: "九号", avatar: null, characters: [] },
    ]);
    const service = new ActivitiesService({
      activity: { findFirst: vi.fn().mockResolvedValue(activity) },
      guildGroupProgressPlan: { findMany: groupFindMany },
      guildGroupMember: { findMany: membershipFindMany },
      user: { findMany: userFindMany },
    } as unknown as PrismaService);

    const result = await service.get(1n, member());

    expect(result.raid).toMatchObject({
      expansionName: "至暗之夜",
      expansionNameEn: "Midnight",
      seasonName: "乌拉特克的诅咒",
    });
    expect(result.signupTargetMembers.map(({ id }) => id)).toEqual(["8", "9"]);
    expect(result.signups.map(({ userId }) => userId)).toEqual(["7"]);
    expect(membershipFindMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: expect.objectContaining({ groupId: { in: [2n, 3n] } }) }),
    );
    expect(userFindMany).toHaveBeenCalledWith(expect.objectContaining({ where: { id: { in: [8n, 9n] } } }));
  });
});

function fixture(signupStatus: number) {
  const beginAt = new Date(Date.now() + 7_200_000);
  const character = {
    id: 10n,
    userId: 7n,
    name: "Main",
    serverName: "伊森利恩",
    serverSlug: "yishenlien",
    serverRegion: "cn",
    classId: 1,
    gender: null,
    guildName: null,
    guildServerName: null,
    guildServerSlug: null,
    activeSpecName: "武器",
    level: 80,
    activeTitle: null,
    serverTypeName: null,
    faction: 1,
    wclId: 1n,
    wclCanonicalId: 1n,
    wclVerificationStatus: 2,
    wclEvidence: "claimed",
    isMain: 1,
    isRetired: 0,
    itemLevel: 700,
    averageItemLevel: 700,
    lastLoginAt: null,
    achievementPoints: null,
    itemLevelUpdatedAt: null,
    wclVerifiedAt: new Date(),
    wclVerifiedBy: null,
    wclVerificationNote: null,
    raceId: null,
    remark: null,
    created_at: new Date(),
    updated_at: new Date(),
    characterClass: {
      name: "战士",
      en_name: "WARRIOR",
      icon: null,
      color: null,
      specs: [{ id: 1, name: "武器", icon: null, role: 3 }],
    },
    race: null,
    verifiedByUser: null,
  };
  return {
    id: 1n,
    name: "M 团本开荒",
    status: 1,
    creator: 9n,
    description: null,
    passphrase: null,
    beginAt,
    endAt: new Date(beginAt.getTime() + 7_200_000),
    teamUpAt: null,
    signupDeadline: new Date(Date.now() + 3_600_000),
    maxPlayers: 20,
    tankSlots: 2,
    healerSlots: 4,
    meleeSlots: 7,
    rangedSlots: 7,
    rosterLockedAt: null,
    version: 1,
    typeDefinition: { code: "raid_progress", name: "团本开荒" },
    characters: character,
    creatorUser: { id: 9n, name: "Leader", guildNickname: null, avatar: null, characters: [] },
    raidTargets: [],
    signups: [
      {
        id: 12n,
        userId: 7n,
        signupIntent: 0,
        leaveReason: null,
        preferredRole: 1,
        preferredSpecId: 250,
        groupNo: null,
        orderIndex: 0,
        status: signupStatus,
        note: null,
        officerNote: "private",
        decisionReason: "private",
        signedUpAt: new Date(),
        user: { id: 7n, name: "Member", guildNickname: null, avatar: null },
        character,
        choices: [],
      },
    ],
  };
}

function member() {
  return {
    id: 7n,
    name: "Member",
    wxNickname: "Member",
    guildNickname: "Member",
    privilege: 0 as const,
    isApproved: true,
    profileComplete: true,
    status: 1,
  };
}
