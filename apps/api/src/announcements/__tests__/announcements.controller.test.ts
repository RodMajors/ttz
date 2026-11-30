import { describe, expect, it, vi } from "vitest";
import { AnnouncementsController } from "../controller/announcements.controller";
import type { AnnouncementsService } from "../service/announcements.service";

describe("AnnouncementsController", () => {
  it("delegates list requests with the authenticated user", async () => {
    const list = vi.fn().mockResolvedValue([]);
    const controller = new AnnouncementsController({ list } as unknown as AnnouncementsService);
    const user = member();

    await controller.list(user);

    expect(list).toHaveBeenCalledWith(user);
  });

  it("delegates creation with the validated input and current user", async () => {
    const create = vi.fn().mockResolvedValue({ id: "3" });
    const controller = new AnnouncementsController({ create } as unknown as AnnouncementsService);
    const user = { ...member(), privilege: 1 as const };
    const input = announcementInput();

    await controller.create(user, input);

    expect(create).toHaveBeenCalledWith(input, user);
  });

  it("delegates updates with the path ID, validated input, and current user", async () => {
    const update = vi.fn().mockResolvedValue({ id: "3" });
    const controller = new AnnouncementsController({ update } as unknown as AnnouncementsService);
    const user = { ...member(), privilege: 1 as const };
    const input = announcementInput();

    await controller.update(user, "3", input);

    expect(update).toHaveBeenCalledWith("3", input, user);
  });
});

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
