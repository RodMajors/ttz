import { describe, expect, it, vi } from "vitest";
import type { PrismaService } from "../database/prisma.service";
import { MembersService } from "./members.service";

describe("MembersService guild group membership history", () => {
  it("creates an effective membership history row when a member joins", async () => {
    const membership = { groupId: 4n, userId: 9n };
    const transaction = {
      guildGroupMember: {
        createMany: vi.fn().mockResolvedValue({ count: 1 }),
        findUniqueOrThrow: vi.fn().mockResolvedValue(membership),
      },
      guildGroupMembershipHistory: { create: vi.fn().mockResolvedValue({}) },
    };
    const prisma = { $transaction: vi.fn((callback) => callback(transaction)) };
    const service = new MembersService(prisma as unknown as PrismaService);

    await service.addToGroup("4", "9", 2n);

    expect(transaction.guildGroupMember.createMany).toHaveBeenCalledWith({
      data: [expect.objectContaining({ groupId: 4n, userId: 9n, addedBy: 2n })],
      skipDuplicates: true,
    });
    expect(transaction.guildGroupMembershipHistory.create).toHaveBeenCalledWith({
      data: expect.objectContaining({ groupId: 4n, userId: 9n, addedBy: 2n, joinedAt: expect.any(Date) }),
    });
  });

  it("closes rather than deletes the effective membership history row when a member leaves", async () => {
    const transaction = {
      guildGroupMember: { deleteMany: vi.fn().mockResolvedValue({ count: 1 }) },
      guildGroupMembershipHistory: { updateMany: vi.fn().mockResolvedValue({ count: 1 }) },
    };
    const prisma = { $transaction: vi.fn((callback) => callback(transaction)) };
    const service = new MembersService(prisma as unknown as PrismaService);

    await expect(service.removeFromGroup("4", "9", 2n)).resolves.toEqual({ removed: true });

    expect(transaction.guildGroupMembershipHistory.updateMany).toHaveBeenCalledWith({
      where: { groupId: 4n, userId: 9n, leftAt: null },
      data: { leftAt: expect.any(Date), removedBy: 2n },
    });
  });
});
