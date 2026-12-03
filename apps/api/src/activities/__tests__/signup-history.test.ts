import { describe, expect, it, vi } from "vitest";
import type { AuthUser } from "../../auth/auth.types";
import type { PrismaService } from "../../database/prisma.service";
import { ActivitiesService } from "../service/activities.service";

describe("signup history privacy", () => {
  it("hides leave reasons from other members but keeps them visible to the owner", async () => {
    const prisma = {
      activitySignup: {
        findFirst: vi.fn().mockResolvedValue({ id: 5n, userId: 7n, activity: { creator: 9n } }),
      },
      activitySignupEvent: {
        findMany: vi.fn().mockResolvedValue([
          {
            id: 11n,
            actor: { id: 7n, name: "成员", guildNickname: null, avatar: null },
            action: "SUBMITTED",
            fromIntent: null,
            toIntent: 2,
            fromStatus: null,
            toStatus: 5,
            reason: "临时有事",
            createdAt: new Date("2026-12-03T10:00:00.000Z"),
          },
        ]),
      },
    } as unknown as PrismaService;
    const service = new ActivitiesService(prisma);

    await expect(service.getSignupHistory(1n, 5n, member(8n))).resolves.toMatchObject([{ reason: null }]);
    await expect(service.getSignupHistory(1n, 5n, member(7n))).resolves.toMatchObject([{ reason: "临时有事" }]);
  });
});

function member(id: bigint): AuthUser {
  return {
    id,
    name: "成员",
    wxNickname: null,
    guildNickname: null,
    privilege: 0,
    isApproved: true,
    profileComplete: true,
    status: 1,
  };
}
