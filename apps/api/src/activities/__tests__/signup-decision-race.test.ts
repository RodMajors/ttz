import { describe, expect, it, vi } from "vitest";
import type { PrismaService } from "../../database/prisma.service";
import { ActivitiesService } from "../service/activities.service";

describe("signup decision serialization", () => {
  it("locks the activity version before updating a signup without enforcing display guidance", async () => {
    const calls: string[] = [];
    const transaction = {
      activity: {
        update: vi.fn().mockImplementation(async () => {
          calls.push("lock");
          return { status: 1, rosterLockedAt: null };
        }),
      },
      activityStrategyTaskEntry: { deleteMany: vi.fn().mockResolvedValue({ count: 0 }) },
      activitySignup: {
        findFirst: vi.fn().mockImplementation(async () => {
          calls.push("find");
          return { id: 8n, status: 0 };
        }),
        update: vi.fn().mockImplementation(async () => {
          calls.push("update");
          return { id: 8n };
        }),
      },
      activitySignupEvent: { create: vi.fn().mockResolvedValue({ id: 20n }) },
    };
    const prisma = {
      activity: { findFirst: vi.fn().mockResolvedValue({ id: 1n, creator: 3n, status: 1 }) },
      $transaction: vi.fn(async (callback: (tx: typeof transaction) => unknown) => callback(transaction)),
    };
    const service = new ActivitiesService(prisma as unknown as PrismaService);

    await service.decide(1n, 8n, { action: "CONFIRM", orderIndex: 0 }, leader());

    expect(calls).toEqual(["lock", "find", "update"]);
    expect(transaction.activity.update).toHaveBeenCalledWith({
      where: { id: 1n },
      data: { version: { increment: 1 } },
      select: { status: true, rosterLockedAt: true, endAt: true },
    });
  });

  it("records a rejection with status 4 and keeps the reason private in history", async () => {
    const create = vi.fn();
    const update = vi.fn().mockResolvedValue({ id: 8n });
    const transaction = {
      activity: {
        update: vi.fn().mockResolvedValue({ status: 1, rosterLockedAt: null, endAt: new Date(Date.now() + 60000) }),
      },
      activitySignup: { findFirst: vi.fn().mockResolvedValue({ id: 8n, status: 0, signupIntent: 0 }), update },
      activitySignupEvent: { create },
    };
    const service = new ActivitiesService({
      activity: { findFirst: vi.fn().mockResolvedValue({ creator: 3n }) },
      activitySignup: { findFirst: vi.fn().mockResolvedValue({ userId: 5n, activity: { creator: 3n } }) },
      activitySignupEvent: {
        findMany: vi.fn(() => [
          { ...create.mock.calls[0][0].data, actor: { ...leader(), avatar: null }, id: 1n, createdAt: new Date() },
        ]),
      },
      $transaction: vi.fn((handler) => handler(transaction)),
    } as unknown as PrismaService);
    await service.decide(1n, 8n, { action: "REJECT", reason: "出战角色不符合要求", orderIndex: 0 }, leader());
    expect(update).toHaveBeenCalledWith(
      expect.objectContaining({ data: expect.objectContaining({ status: 4, decisionReason: "出战角色不符合要求" }) }),
    );
    expect(create.mock.calls[0][0].data).toMatchObject({ fromStatus: 0, toStatus: 4, actorId: 3n });
    for (const id of [3n, 5n, 7n]) {
      const history = await service.getSignupHistory(1n, 8n, { ...leader(), id });
      expect(history[0]).toMatchObject({ toStatus: "REJECTED", reason: id === 7n ? null : "出战角色不符合要求" });
    }
  });

  it("clears team seats and new execution entries when a confirmed signup is returned to pending", async () => {
    const transaction = {
      activity: {
        update: vi.fn().mockResolvedValue({ status: 1, rosterLockedAt: null }),
      },
      activitySignup: {
        findFirst: vi.fn().mockResolvedValue({ id: 8n, status: 1, signupIntent: 0 }),
        update: vi.fn().mockResolvedValue({ id: 8n }),
      },
      activitySignupEvent: { create: vi.fn().mockResolvedValue({ id: 20n }) },
      activityStrategyTaskExecution: { updateMany: vi.fn().mockResolvedValue({ count: 0 }) },
      activityStrategyTaskEntry: { deleteMany: vi.fn().mockResolvedValue({ count: 0 }) },
      activityTeamLayout: {
        findUnique: vi.fn().mockResolvedValue({ id: 5n }),
        update: vi.fn().mockResolvedValue({}),
      },
      activityTeamSeat: { updateMany: vi.fn().mockResolvedValue({ count: 1 }) },
    };
    const prisma = {
      activity: { findFirst: vi.fn().mockResolvedValue({ id: 1n, creator: 3n, status: 1 }) },
      $transaction: vi.fn(async (callback: (tx: typeof transaction) => unknown) => callback(transaction)),
    };
    const service = new ActivitiesService(prisma as unknown as PrismaService);

    await service.decide(1n, 8n, { action: "REOPEN", reason: "名单调整", orderIndex: 0 }, leader());

    expect(transaction.activitySignup.update).toHaveBeenCalledWith(
      expect.objectContaining({ data: expect.objectContaining({ status: 0, groupNo: null }) }),
    );
    expect(transaction.activityTeamSeat.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: { layoutId: 5n, signupId: 8n } }),
    );
    expect(transaction.activityTeamLayout.update).toHaveBeenCalledWith({
      where: { id: 5n },
      data: { revision: { increment: 1 } },
    });
    expect(transaction.activityStrategyTaskExecution.updateMany).toHaveBeenCalledWith({
      where: { target: { activityId: 1n }, entries: { some: { signupId: 8n } } },
      data: { revision: { increment: 1 } },
    });
    expect(transaction.activityStrategyTaskEntry.deleteMany).toHaveBeenCalledWith({
      where: { signupId: 8n, execution: { target: { activityId: 1n } } },
    });
  });
});

function leader() {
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
