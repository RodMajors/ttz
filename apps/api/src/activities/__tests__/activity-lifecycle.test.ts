import { describe, expect, it, vi } from "vitest";
import type { AuthUser } from "../../auth/auth.types";
import type { PrismaService } from "../../database/prisma.service";
import { ActivitiesService } from "../service/activities.service";
import { getActivityLifecycleStatus } from "../service/activity-lifecycle";

const schedule = {
  status: 1,
  signupDeadline: new Date("2026-12-01T19:00:00"),
  teamUpAt: new Date("2026-12-01T20:00:00"),
  beginAt: new Date("2026-12-01T20:20:00"),
  endAt: new Date("2026-12-01T22:20:00"),
};

describe("activity lifecycle status", () => {
  it.each([
    [0, "DRAFT"],
    [3, "CANCELLED"],
    [2, "COMPLETED"],
  ] as const)("keeps persisted terminal status %i", (status, expected) => {
    expect(getActivityLifecycleStatus({ ...schedule, status, now: new Date("2026-12-01T18:00:00") })).toBe(expected);
  });

  it.each([
    ["2026-12-01T18:59:59", "SIGNUP_OPEN"],
    ["2026-12-01T19:00:00", "PREPARATION"],
    ["2026-12-01T19:59:59", "PREPARATION"],
    ["2026-12-01T20:00:00", "GATHERING"],
    ["2026-12-01T20:20:00", "IN_PROGRESS"],
    ["2026-12-01T22:20:00", "COMPLETED"],
  ] as const)("maps %s to %s", (now, expected) => {
    expect(getActivityLifecycleStatus({ ...schedule, now: new Date(now) })).toBe(expected);
  });
});

describe("draft activity operations", () => {
  const expiredDraft = {
    id: 12n,
    creator: 7n,
    status: 0,
    isDeleted: 0,
    beginAt: new Date("2020-01-01T20:00:00"),
    endAt: new Date("2020-01-01T22:00:00"),
    signupDeadline: new Date("2020-01-01T18:00:00"),
    teamUpAt: new Date("2020-01-01T19:40:00"),
    durationMinutes: 120,
    version: 1,
  };

  it("allows editing a draft even when its scheduled end time is in the past", async () => {
    const updateMany = vi.fn().mockResolvedValue({ count: 1 });
    const prisma = {
      activity: { findFirst: vi.fn().mockResolvedValue(expiredDraft), updateMany },
    } as unknown as PrismaService;
    const service = new ActivitiesService(prisma);
    vi.spyOn(service, "get").mockResolvedValue({} as never);

    await expect(service.update(12n, { version: 1 }, admin())).resolves.toEqual({});
    expect(updateMany).toHaveBeenCalledOnce();
  });

  it("allows publishing a draft even when its scheduled end time is in the past", async () => {
    const update = vi.fn().mockResolvedValue({ id: 12n });
    const prisma = {
      activity: { findFirst: vi.fn().mockResolvedValue(expiredDraft), update },
    } as unknown as PrismaService;

    await expect(new ActivitiesService(prisma).transition(12n, "publish", admin())).resolves.toEqual({ id: "12" });
    expect(update).toHaveBeenCalledWith(
      expect.objectContaining({ where: { id: 12n }, data: expect.objectContaining({ status: 1 }) }),
    );
  });

  it("still blocks an expired published activity from being edited or published again", async () => {
    const published = { ...expiredDraft, status: 1 };
    const prisma = {
      activity: { findFirst: vi.fn().mockResolvedValue(published), updateMany: vi.fn() },
    } as unknown as PrismaService;
    const service = new ActivitiesService(prisma);

    await expect(service.update(12n, { version: 1 }, admin())).rejects.toMatchObject({
      response: { code: "ACTIVITY_READ_ONLY" },
    });
    await expect(service.transition(12n, "cancel", admin())).rejects.toMatchObject({
      response: { code: "ACTIVITY_READ_ONLY" },
    });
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
