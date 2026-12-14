import { describe, expect, it, vi } from "vitest";
import type { AuthUser } from "../../auth/auth.types";
import type { PrismaService } from "../../database/prisma.service";
import { ActivitiesService } from "../service/activities.service";

describe("raid activity direct strategy references", () => {
  it("creates a direct Boss strategy reference and an empty revision-zero note without a legacy snapshot", async () => {
    const createActivity = vi.fn().mockResolvedValue({ id: 101n });
    const prisma = {
      activityType: { findUnique: vi.fn().mockResolvedValue({ id: 1n }) },
      bosses: { findMany: vi.fn().mockResolvedValue([{ id: 4n }]) },
      bossStrategy: { findMany: vi.fn().mockResolvedValue([{ id: 12n, bossId: 4n }]) },
      $transaction: vi.fn(async (callback) => callback({ activity: { create: createActivity } })),
    } as unknown as PrismaService;

    await new ActivitiesService(prisma).create(
      {
        name: "新版直接预案活动",
        type: "raid_farm",
        beginAt: "2026-12-01T12:00:00.000Z",
        signupDeadline: "2026-12-01T10:00:00.000Z",
        durationMinutes: 180,
        raid: { raidId: "3", targets: [{ bossId: "4", orderIndex: 0, strategyId: "12" }] },
      },
      admin(),
    );

    const target = createActivity.mock.calls[0]?.[0].data.raidTargets.create[0];
    expect(target).toMatchObject({
      bossId: 4n,
      strategyId: 12n,
      bossNote: {
        create: { revision: 0, contentJson: { type: "doc", content: [{ type: "paragraph" }] } },
      },
    });
    expect(target).not.toHaveProperty("strategyVersionId");
    expect(target).not.toHaveProperty("strategySnapshot");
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
