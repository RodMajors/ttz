import { describe, expect, it, vi } from "vitest";
import type { PrismaService } from "../../database/prisma.service";
import { AnnouncementsService } from "../service/announcements.service";

describe("AnnouncementsService", () => {
  it("limits ordinary members to current announcements addressed to them", async () => {
    const findMany = vi.fn().mockResolvedValue([]);
    const service = new AnnouncementsService(prisma({ announcement: { findMany } }));

    await service.list(member());

    expect(findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          status: 1,
          publishAt: { lte: expect.any(Date) },
          AND: expect.arrayContaining([
            expect.objectContaining({
              OR: expect.arrayContaining([
                { audienceType: 0 },
                { audienceType: 1, groups: { some: { group: { members: { some: { userId: 7n } } } } } },
              ]),
            }),
          ]),
        }),
        orderBy: [{ isPinned: "desc" }, { publishAt: "desc" }, { id: "desc" }],
      }),
    );
  });

  it("returns all announcements to managers and serializes database values", async () => {
    const findMany = vi.fn().mockResolvedValue([announcementRow()]);
    const service = new AnnouncementsService(prisma({ announcement: { findMany } }));

    const result = await service.list({ ...member(), privilege: 1 });

    expect(findMany).toHaveBeenCalledWith(expect.objectContaining({ where: {} }));
    expect(result[0]).toMatchObject({
      id: "3",
      status: "ACTIVE",
      audienceType: "GROUPS",
      groupIds: ["5"],
      canManage: true,
    });
  });

  it("creates an announcement after validating its target groups", async () => {
    const count = vi.fn().mockResolvedValue(1);
    const create = vi.fn().mockResolvedValue(announcementRow());
    const service = new AnnouncementsService(prisma({ guildGroup: { count }, announcement: { create } }));

    const result = await service.create(
      {
        ...announcementInput(),
        audienceType: "GROUPS",
        groupIds: ["5"],
      },
      { ...member(), privilege: 1 },
    );

    expect(count).toHaveBeenCalledWith({ where: { id: { in: [5n] }, isActive: 1 } });
    expect(create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          status: 1,
          audienceType: 1,
          createdBy: 7n,
          groups: { create: [{ groupId: 5n }] },
        }),
      }),
    );
    expect(result.id).toBe("3");
  });

  it("rejects a target list containing inactive or missing groups", async () => {
    const count = vi.fn().mockResolvedValue(0);
    const create = vi.fn();
    const service = new AnnouncementsService(prisma({ guildGroup: { count }, announcement: { create } }));

    await expect(
      service.create(
        { ...announcementInput(), audienceType: "GROUPS", groupIds: ["5"] },
        { ...member(), privilege: 1 },
      ),
    ).rejects.toMatchObject({
      response: { code: "ANNOUNCEMENT_GROUP_INVALID" },
    });
    expect(create).not.toHaveBeenCalled();
  });

  it("updates the announcement and group relations in one transaction", async () => {
    const deleteMany = vi.fn().mockResolvedValue({ count: 0 });
    const update = vi.fn().mockResolvedValue(announcementRow());
    const transaction = vi.fn(async (callback: (tx: unknown) => unknown) =>
      callback({ announcementGroup: { deleteMany }, announcement: { update } }),
    );
    const service = new AnnouncementsService(prisma({ $transaction: transaction }));

    const result = await service.update("3", announcementInput(), { ...member(), privilege: 1 });

    expect(deleteMany).toHaveBeenCalledWith({ where: { announcementId: 3n } });
    expect(update).toHaveBeenCalledWith(expect.objectContaining({ where: { id: 3n } }));
    expect(result.id).toBe("3");
  });
});

function prisma(overrides: Record<string, unknown> = {}) {
  return {
    announcement: { findMany: vi.fn(), create: vi.fn(), ...(overrides.announcement as object | undefined) },
    announcementGroup: { deleteMany: vi.fn(), ...(overrides.announcementGroup as object | undefined) },
    guildGroup: { count: vi.fn(), ...(overrides.guildGroup as object | undefined) },
    $transaction: overrides.$transaction ?? vi.fn(),
  } as unknown as PrismaService;
}

function member() {
  return {
    id: 7n,
    name: "Member",
    wxNickname: "Member",
    guildNickname: "Member",
    privilege: 0 as const,
    isApproved: true,
    approvalStatus: "APPROVED" as const,
    rejectReason: null,
    profileComplete: true,
    status: 1,
  };
}

function announcementInput() {
  return {
    title: "开荒安排",
    content: "今晚集合",
    status: "ACTIVE" as const,
    audienceType: "ALL" as const,
    groupIds: [],
    isPinned: false,
    publishAt: "2026-11-13T12:00:00.000Z",
  };
}

function announcementRow() {
  return {
    id: 3n,
    title: "开荒安排",
    content: "今晚集合",
    status: 1,
    audienceType: 1,
    isPinned: 1,
    publishAt: new Date("2026-11-13T12:00:00.000Z"),
    expireAt: null,
    createdAt: new Date("2026-11-13T10:00:00.000Z"),
    updatedAt: new Date("2026-11-13T11:00:00.000Z"),
    groups: [{ groupId: 5n }],
  };
}
