import { describe, expect, it, vi } from "vitest";
import type { PrismaService } from "../database/prisma.service";
import { MembersService } from "./members.service";

describe("MembersService member directory approval filter", () => {
  it("includes pending and rejected active members only when an administrator requests them", async () => {
    const findMany = vi.fn().mockResolvedValue([
      {
        id: 9n,
        name: "Member",
        wxNickname: null,
        guildNickname: null,
        avatar: null,
        privilege: 0,
        isApproved: 2,
        characters: [],
        groupMemberships: [],
      },
    ]);
    const count = vi.fn().mockResolvedValue(1);
    const service = new MembersService({
      user: { findMany, count },
      $transaction: vi.fn((queries) => Promise.all(queries)),
    } as unknown as PrismaService);

    const result = await service.list({ page: 1, pageSize: 20, includeUnapproved: true }, true);

    expect(findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({ isApproved: { in: [0, 1, 2] }, status: 1 }),
      }),
    );
    expect(result.items[0]).toMatchObject({ id: "9", approvalStatus: "REJECTED" });
  });

  it("does not allow an unprivileged caller to include unapproved members", async () => {
    const findMany = vi.fn().mockResolvedValue([]);
    const count = vi.fn().mockResolvedValue(0);
    const service = new MembersService({
      user: { findMany, count },
      $transaction: vi.fn((queries) => Promise.all(queries)),
    } as unknown as PrismaService);

    await service.list({ page: 1, pageSize: 20, includeUnapproved: true }, false);

    expect(findMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: expect.objectContaining({ isApproved: 1 }) }),
    );
  });
});

describe("MembersService guild group membership history", () => {
  it("creates an effective membership history row when a member joins", async () => {
    const membership = { groupId: 4n, userId: 9n };
    const transaction = {
      guildGroupMember: {
        createMany: vi.fn().mockResolvedValue({ count: 1 }),
        findUniqueOrThrow: vi.fn().mockResolvedValue(membership),
      },
      guildGroup: { findUnique: vi.fn().mockResolvedValue({ name: "开荒组" }) },
      guildGroupProgressPlan: { findMany: vi.fn().mockResolvedValue([{ progressPlanId: 6n }]) },
      raidProgressPlan: { updateMany: vi.fn().mockResolvedValue({ count: 1 }) },
      guildGroupMembershipHistory: { create: vi.fn().mockResolvedValue({}) },
      memberManagementEvent: { create: vi.fn().mockResolvedValue({}) },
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
    expect(transaction.memberManagementEvent.create).toHaveBeenCalledWith({
      data: { userId: 9n, actorId: 2n, action: "GROUP_JOINED", details: "加入身份组 开荒组" },
    });
    expect(transaction.raidProgressPlan.updateMany).toHaveBeenCalledWith({
      where: { id: { in: [6n] } },
      data: { wclAttendanceLastSyncedAt: null },
    });
  });

  it("closes rather than deletes the effective membership history row when a member leaves", async () => {
    const transaction = {
      guildGroupMember: { deleteMany: vi.fn().mockResolvedValue({ count: 1 }) },
      guildGroup: { findUnique: vi.fn().mockResolvedValue({ name: "开荒组" }) },
      guildGroupProgressPlan: { findMany: vi.fn().mockResolvedValue([]) },
      raidProgressPlan: { updateMany: vi.fn().mockResolvedValue({ count: 0 }) },
      guildGroupMembershipHistory: { updateMany: vi.fn().mockResolvedValue({ count: 1 }) },
      memberManagementEvent: { create: vi.fn().mockResolvedValue({}) },
    };
    const prisma = { $transaction: vi.fn((callback) => callback(transaction)) };
    const service = new MembersService(prisma as unknown as PrismaService);

    await expect(service.removeFromGroup("4", "9", 2n)).resolves.toEqual({ removed: true });

    expect(transaction.guildGroupMembershipHistory.updateMany).toHaveBeenCalledWith({
      where: { groupId: 4n, userId: 9n, leftAt: null },
      data: { leftAt: expect.any(Date), removedBy: 2n },
    });
    expect(transaction.memberManagementEvent.create).toHaveBeenCalledWith({
      data: { userId: 9n, actorId: 2n, action: "GROUP_LEFT", details: "移出身份组 开荒组" },
    });
  });

  it("invalidates WCL attendance sync when a group becomes inactive", async () => {
    const findUniqueOrThrow = vi.fn().mockResolvedValueOnce({ wclGuildTagId: 30, isActive: 1 }).mockResolvedValueOnce({
      id: 4n,
      name: "开荒组",
      code: "PROG",
      description: null,
      isActive: 0,
      sort: 0,
      wclGuildTagId: 30,
      progressPlans: [],
    });
    const updateMany = vi.fn().mockResolvedValue({ count: 1 });
    const transaction = {
      guildGroup: { findUniqueOrThrow, update: vi.fn().mockResolvedValue({}) },
      guildGroupProgressPlan: { findMany: vi.fn().mockResolvedValue([{ progressPlanId: 12n }]) },
      raidProgressPlan: { updateMany },
    };
    const prisma = { $transaction: vi.fn((callback) => callback(transaction)) };
    const service = new MembersService(prisma as unknown as PrismaService);

    await service.updateGroup("4", { isActive: false });

    expect(updateMany).toHaveBeenCalledWith({
      where: { id: { in: [12n] } },
      data: { wclAttendanceLastSyncedAt: null },
    });
  });

  it("returns member management history with actor identity and stable ordering", async () => {
    const createdAt = new Date("2026-12-04T09:00:00.000Z");
    const findMany = vi.fn().mockResolvedValue([
      {
        id: 15n,
        action: "GROUP_JOINED",
        details: "加入身份组 开荒组",
        createdAt,
        actor: { id: 2n, name: "Admin", guildNickname: null, avatar: null, characters: [] },
      },
    ]);
    const service = new MembersService({ memberManagementEvent: { findMany } } as unknown as PrismaService);

    await expect(service.managementHistory("9")).resolves.toEqual([
      {
        id: "15",
        action: "GROUP_JOINED",
        details: "加入身份组 开荒组",
        createdAt: createdAt.toISOString(),
        actor: { id: "2", name: "Admin", avatar: null, mainCharacter: null },
      },
    ]);
    expect(findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { userId: 9n },
        orderBy: [{ createdAt: "desc" }, { id: "desc" }],
        take: 100,
      }),
    );
  });

  it("returns restricted member management state together with current role and group data", async () => {
    const findUnique = vi.fn().mockResolvedValue({
      id: 9n,
      name: "Member",
      guildNickname: "群昵称",
      wxNickname: "微信名",
      avatar: null,
      privilege: 0,
      isApproved: 0,
      reviewedAt: null,
      rejectReason: null,
      characters: [],
      groupMemberships: [{ group: { id: 4n, name: "开荒组", code: "progress" } }],
    });
    const service = new MembersService({ user: { findUnique } } as unknown as PrismaService);

    await expect(service.managementProfile("9")).resolves.toMatchObject({
      id: "9",
      approvalStatus: "PENDING",
      privilege: 0,
      groups: [{ id: "4", name: "开荒组", code: "progress" }],
    });
    expect(findUnique).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: 9n, isApproved: { in: [0, 1, 2] } },
        select: expect.objectContaining({ isApproved: true }),
      }),
    );
  });

  it("reserves the fixed HR code when creating and editing groups", async () => {
    const service = new MembersService({} as PrismaService);
    await expect(
      service.createGroup({ code: "hr", name: "Other", sort: 1, isActive: true, progressPlanIds: [] }),
    ).rejects.toMatchObject({ response: { code: "RESERVED_GROUP_CODE" } });
    await expect(service.updateGroup("02", { code: "other" })).rejects.toMatchObject({
      response: { code: "RESERVED_GROUP_CODE" },
    });
    await expect(service.updateGroup("4", { code: "hr" })).rejects.toMatchObject({
      response: { code: "RESERVED_GROUP_CODE" },
    });
  });

  it("limits HR pending counts and rows to active non-admin applicants", async () => {
    const findMany = vi.fn().mockResolvedValue([]);
    const count = vi.fn().mockResolvedValue(0);
    const service = new MembersService({
      user: { findMany, count },
      $transaction: vi.fn((q) => Promise.all(q)),
    } as unknown as PrismaService);
    await service.pending({ page: 1, pageSize: 10 }, { privilege: 0 });
    const where = { isApproved: 0, status: 1, privilege: 0 };
    expect(findMany).toHaveBeenCalledWith(expect.objectContaining({ where }));
    expect(count).toHaveBeenCalledWith({ where });
    await service.pending({ page: 1, pageSize: 10 }, { privilege: 1 });
    expect(count).toHaveBeenLastCalledWith({ where: { isApproved: 0, status: 1 } });
  });

  it.each([1, 2])("prevents HR deciding membership of privilege %i accounts", async (privilege) => {
    const transaction = {
      user: { findUnique: vi.fn().mockResolvedValue({ privilege, isApproved: 1 }), update: vi.fn() },
      memberManagementEvent: { create: vi.fn() },
    };
    const service = new MembersService({
      $transaction: vi.fn((callback) => callback(transaction)),
    } as unknown as PrismaService);
    for (const approved of [true, false]) {
      await expect(service.approve("9", { id: 2n, privilege: 0 }, { approved })).rejects.toMatchObject({
        response: { code: "ADMIN_MEMBERSHIP_PROTECTED" },
      });
    }
    expect(transaction.user.update).not.toHaveBeenCalled();
    expect(transaction.memberManagementEvent.create).not.toHaveBeenCalled();
  });

  it("does not review a guest who has not applied", async () => {
    const transaction = { user: { findUnique: vi.fn().mockResolvedValue({ isApproved: 3, privilege: 0 }) } };
    const service = new MembersService({
      $transaction: vi.fn((callback) => callback(transaction)),
    } as unknown as PrismaService);
    await expect(service.approve("9", { id: 2n, privilege: 1 }, { approved: true })).rejects.toMatchObject({
      response: { code: "APPLICATION_REQUIRED" },
    });
  });

  it("reports a concurrent change without appending a second decision", async () => {
    const transaction = {
      user: {
        findUnique: vi.fn().mockResolvedValue({ isApproved: 0, privilege: 0 }),
        update: vi.fn().mockRejectedValue({ code: "P2025" }),
      },
      memberManagementEvent: { create: vi.fn() },
    };
    const service = new MembersService({
      $transaction: vi.fn((callback) => callback(transaction)),
    } as unknown as PrismaService);
    await expect(service.approve("9", { id: 2n, privilege: 0 }, { approved: true })).rejects.toMatchObject({
      response: { code: "MEMBERSHIP_CHANGED" },
    });
    expect(transaction.memberManagementEvent.create).not.toHaveBeenCalled();
  });

  it("records member approval and audit event atomically", async () => {
    const transaction = {
      user: {
        findUnique: vi.fn().mockResolvedValue({ isApproved: 0, privilege: 0 }),
        update: vi
          .fn()
          .mockResolvedValue({ id: 9n, isApproved: 1, reviewedBy: 2n, reviewedAt: new Date(), rejectReason: null }),
      },
      memberManagementEvent: { create: vi.fn().mockResolvedValue({}) },
    };
    const prisma = { $transaction: vi.fn((callback) => callback(transaction)) };
    const service = new MembersService(prisma as unknown as PrismaService);

    await service.approve("9", { id: 2n, privilege: 0 }, { approved: true });
    expect(transaction.user.update).toHaveBeenCalledWith(
      expect.objectContaining({ where: { id: 9n, privilege: 0, isApproved: 0 } }),
    );

    expect(transaction.memberManagementEvent.create).toHaveBeenCalledWith({
      data: { userId: 9n, actorId: 2n, action: "MEMBER_APPROVED", details: "批准为 TTZ 公会成员" },
    });
  });

  it("records revoking approved membership as a distinct audit action", async () => {
    const transaction = {
      user: {
        findUnique: vi.fn().mockResolvedValue({ isApproved: 1, privilege: 1 }),
        update: vi.fn().mockResolvedValue({
          id: 9n,
          isApproved: 2,
          reviewedBy: 2n,
          reviewedAt: new Date(),
          rejectReason: "不再属于公会",
        }),
      },
      memberManagementEvent: { create: vi.fn().mockResolvedValue({}) },
    };
    const prisma = { $transaction: vi.fn((callback) => callback(transaction)) };
    const service = new MembersService(prisma as unknown as PrismaService);

    await service.approve("9", { id: 2n, privilege: 1 }, { approved: false, reason: "不再属于公会" });
    expect(transaction.user.update).toHaveBeenCalledWith(expect.objectContaining({ where: { id: 9n, isApproved: 1 } }));

    expect(transaction.memberManagementEvent.create).toHaveBeenCalledWith({
      data: {
        userId: 9n,
        actorId: 2n,
        action: "MEMBERSHIP_REVOKED",
        details: "撤销 TTZ 公会成员资格：不再属于公会",
      },
    });
  });
});
