import "reflect-metadata";
import { ConflictException, NotFoundException } from "@nestjs/common";
import { raidHighlightInputSchema, raidHighlightUpdateSchema } from "@ttz/contracts";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { IS_PUBLIC_KEY, MIN_PRIVILEGE_KEY } from "../auth/auth.decorators";
import type { AuthUser } from "../auth/auth.types";
import type { GuildMediaStorageService } from "../common/guild-media-storage.service";
import type { PrismaService } from "../database/prisma.service";
import { RaidKillHighlightController } from "./raid-kill-highlight.controller";
import { RaidKillHighlightService } from "./raid-kill-highlight.service";

const assetKey = "raid-highlights/2/8/record.webp";
const actor = { id: 9n } as AuthUser;
const form = { progressPlanId: "2", bossId: "8", isDefault: true };
const file = { mimetype: "image/png", size: 1, buffer: Buffer.alloc(1) };
const record = {
  id: 4n,
  progressPlanId: 2n,
  bossId: 8n,
  boss: { name: "盘卷祭坛" },
  progressPlan: { seasonNameSnapshot: "至暗之夜", raid: { name: "烈毒之渊" } },
  isDefault: true,
  videoUrl: null,
  assetKey,
  uploadedBy: actor.id,
};
function fixture() {
  const storage = {
    uploadHighlight: vi.fn().mockResolvedValue(assetKey),
    remove: vi.fn().mockResolvedValue(undefined),
  };
  const db = {
    raidProgressPlan: { findFirst: vi.fn().mockResolvedValue({ id: 2n }) },
    raidBossProgress: {
      findUnique: vi
        .fn()
        .mockResolvedValue({ boss: { raid_id: 1n, excludeFromProgress: false }, plan: { raidId: 1n } }),
    },
    raidHighlight: {
      findMany: vi.fn().mockResolvedValue([record]),
      findUnique: vi.fn().mockResolvedValue(record),
      create: vi.fn().mockResolvedValue(record),
      updateMany: vi.fn(),
      update: vi.fn().mockResolvedValue(record),
      delete: vi.fn(),
    },
  };
  const prisma = { ...db, $transaction: vi.fn(async (callback: (tx: typeof db) => Promise<unknown>) => callback(db)) };
  return {
    db,
    storage,
    service: new RaidKillHighlightService(
      prisma as unknown as PrismaService,
      storage as unknown as GuildMediaStorageService,
    ),
  };
}

describe("首杀高光", () => {
  beforeEach(() => {
    vi.stubEnv("COS_PUBLIC_BASE_URL", "https://asset.example.com");
  });
  afterEach(() => vi.unstubAllEnvs());
  it("gives members a read-only library and keeps uploads, updates and deletes admin-only", () => {
    const handler = RaidKillHighlightController.prototype;
    expect(Reflect.getMetadata(IS_PUBLIC_KEY, handler.current)).toBe(true);
    expect(Reflect.getMetadata(IS_PUBLIC_KEY, handler.list)).not.toBe(true);
    expect(Reflect.getMetadata(MIN_PRIVILEGE_KEY, handler.list)).toBeUndefined();
    for (const fn of [handler.create, handler.update, handler.remove])
      expect(Reflect.getMetadata(MIN_PRIVILEGE_KEY, fn)).toBe(1);
  });
  it("reads only the latest active plan's default images without exposing storage keys or user data", async () => {
    const { db, service } = fixture();
    expect(await service.publicHighlights()).toEqual([
      {
        id: "4",
        progressPlanId: "2",
        bossId: "8",
        raidName: "烈毒之渊",
        season: "至暗之夜",
        bossName: "盘卷祭坛",
        imageUrl: `https://asset.example.com/${assetKey}`,
        videoUrl: null,
      },
    ]);
    expect(db.raidProgressPlan.findFirst).toHaveBeenCalledWith({
      where: { status: "ACTIVE" },
      orderBy: { id: "desc" },
      select: { id: true },
    });
    expect(db.raidHighlight.findMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: { progressPlanId: 2n, isDefault: true, boss: { excludeFromProgress: false } } }),
    );
    db.raidProgressPlan.findFirst.mockResolvedValue(null);
    expect(await service.publicHighlights()).toEqual([]);
  });
  it("guards the multipart boolean and video URL", () => {
    expect(raidHighlightInputSchema.parse({ ...form, isDefault: "false" }).isDefault).toBe(false);
    expect(raidHighlightUpdateSchema.safeParse({ videoUrl: "不是链接" }).success).toBe(false);
    expect(raidHighlightUpdateSchema.safeParse({ videoUrl: "https://example:pw@video.example.org/" }).success).toBe(
      false,
    );
    expect(raidHighlightInputSchema.safeParse({ ...form, isDefault: "off" }).success).toBe(false);
    expect(raidHighlightInputSchema.safeParse({ ...form, videoUrl: "javascript:alert(1)" }).success).toBe(false);
    expect(raidHighlightUpdateSchema.safeParse({ videoUrl: "http://example.com" }).success).toBe(false);
    expect(raidHighlightUpdateSchema.safeParse({ videoUrl: "https://video.example.com/1" }).success).toBe(true);
  });
  it("rejects mismatched plans before the object store is touched", async () => {
    const { db, storage, service } = fixture();
    db.raidBossProgress.findUnique.mockResolvedValue(null);
    await expect(service.create(form, file, actor)).rejects.toBeInstanceOf(NotFoundException);
    expect(storage.uploadHighlight).not.toHaveBeenCalled();
  });
  it("clears only the same boss's prior cover and unpublishes without deleting images", async () => {
    const { db, service } = fixture();
    await service.create(form, file, actor);
    expect(db.raidHighlight.updateMany).toHaveBeenCalledWith({
      where: { progressPlanId: 2n, bossId: 8n, isDefault: true },
      data: { isDefault: false },
    });
    expect(db.raidHighlight.updateMany).toHaveBeenCalledBefore(db.raidHighlight.create);
    expect(db.raidHighlight.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: { progressPlanId: 2n, bossId: 8n, isDefault: true, uploadedBy: 9n, assetKey, videoUrl: null },
      }),
    );
    await service.update("4", { isDefault: false });
    expect(db.raidHighlight.updateMany).toHaveBeenCalledTimes(1);
    expect(db.raidHighlight.delete).not.toHaveBeenCalled();
  });
  it("cleans up only the newly uploaded COS object on a concurrent default conflict", async () => {
    const { db, storage, service } = fixture();
    db.raidHighlight.create.mockRejectedValue({ code: "P2002" });
    await expect(service.create(form, file, actor)).rejects.toBeInstanceOf(ConflictException);
    expect(storage.remove).toHaveBeenCalledWith(assetKey);
  });
});
