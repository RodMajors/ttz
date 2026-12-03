import { describe, expect, it, vi } from "vitest";
import type { PrismaService } from "../../database/prisma.service";
import { ActivitiesService } from "../service/activities.service";

describe("roster privacy", () => {
  it.each([0, 1] as const)("restricts officer notes for privilege %s", async (privilege) => {
    const prisma = {
      activity: { findFirst: vi.fn().mockResolvedValue({ id: 1n, creator: 2n, version: 1, rosterLockedAt: null }) },
      activitySignup: {
        findMany: vi.fn().mockResolvedValue([
          {
            id: 3n,
            userId: 4n,
            signupIntent: 0,
            leaveReason: null,
            preferredRole: 1,
            preferredSpecId: 62,
            groupNo: 1,
            orderIndex: 0,
            status: 1,
            note: null,
            officerNote: "private",
            decisionReason: "private reason",
            signedUpAt: new Date("2026-11-12T10:00:00.000Z"),
            user: { id: 4n, name: "Member", guildNickname: null, avatar: null },
            character: character(),
            choices: [],
          },
        ]),
      },
    };
    const service = new ActivitiesService(prisma as unknown as PrismaService);
    const result = await service.roster(1n, member(privilege));
    expect(result.entries[0]?.officerNote).toBe(privilege ? "private" : undefined);
    expect(result.entries[0]?.decisionReason).toBe(privilege ? "private reason" : undefined);
  });
});

function member(privilege: 0 | 1 | 2) {
  return {
    id: 4n,
    name: "Member",
    wxNickname: "Member",
    guildNickname: "Member",
    privilege,
    isApproved: true,
    profileComplete: true,
    status: 1,
  };
}

function character() {
  return {
    id: 8n,
    userId: 4n,
    name: "Testmage",
    serverName: "Silvermoon",
    serverSlug: "silvermoon",
    serverRegion: "eu",
    classId: 8,
    raceId: null,
    race: null,
    raceName: null,
    gender: null,
    faction: null,
    guildName: null,
    guildServerName: null,
    guildServerSlug: null,
    activeSpecName: "火焰",
    level: 80,
    activeTitle: null,
    serverTypeName: null,
    isMain: 1,
    isRetired: 0,
    wclId: 10n,
    wclCanonicalId: 10n,
    wclVerificationStatus: 2,
    wclEvidence: null,
    itemLevel: 700,
    averageItemLevel: 700,
    itemLevelUpdatedAt: null,
    lastLoginAt: null,
    achievementPoints: null,
    characterClass: { name: "法师", en_name: null, icon: null, color: null, specs: [] },
  };
}
