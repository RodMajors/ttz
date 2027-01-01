import "reflect-metadata";
import { BadRequestException } from "@nestjs/common";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { IS_PUBLIC_KEY, PRIVILEGE_OR_GUILD_GROUP_KEY } from "../auth/auth.decorators";
import type { AuthUser } from "../auth/auth.types";
import type { GuildMediaStorageService } from "../common/guild-media-storage.service";
import type { PrismaService } from "../database/prisma.service";
import { HrContactController } from "./hr-contact.controller";
import { HrContactService } from "./hr-contact.service";

const assetKey = "hr-contact/record.png";
const person = { id: 4n, name: "招募甲", guildNickname: "甲" };
const actor = { id: 9n, name: "招募乙", guildNickname: "乙" };
const now = new Date("2026-12-30T10:00:00Z");
const record = { id: 1, ownerUserId: 4n, assetKey, owner: person, updater: actor, updatedAt: now };
const image = { mimetype: "image/png", size: 1, buffer: Buffer.alloc(1) };
function fixture() {
  const storage = { uploadQr: vi.fn().mockResolvedValue(assetKey), remove: vi.fn().mockResolvedValue(undefined) };
  const db = {
    user: { findFirst: vi.fn().mockResolvedValue(person) },
    hrContactConfig: { upsert: vi.fn().mockResolvedValue(record), findFirst: vi.fn().mockResolvedValue(record) },
    hrContactHistory: {
      create: vi.fn(),
      findMany: vi.fn().mockResolvedValue([{ ...record, id: 10n, actor, changedAt: now }]),
    },
  };
  const prisma = { ...db, $transaction: vi.fn(async (callback: (tx: typeof db) => Promise<unknown>) => callback(db)) };
  const service = new HrContactService(
    prisma as unknown as PrismaService,
    storage as unknown as GuildMediaStorageService,
  );
  return { storage, db, prisma, service };
}

describe("HR 招募二维码", () => {
  beforeEach(() => {
    vi.stubEnv("COS_PUBLIC_BASE_URL", "https://asset.example.com");
  });
  afterEach(() => vi.unstubAllEnvs());
  it("restricts the admin operations and history to HR or admins", () => {
    const handler = HrContactController.prototype;
    expect(Reflect.getMetadata(IS_PUBLIC_KEY, handler.current)).toBe(true);
    for (const fn of [handler.config, handler.history, handler.save]) {
      expect(Reflect.getMetadata(IS_PUBLIC_KEY, fn)).not.toBe(true);
      expect(Reflect.getMetadata(PRIVILEGE_OR_GUILD_GROUP_KEY, fn)).toEqual({
        level: 1,
        groupCode: "hr",
        groupId: "2",
      });
    }
  });
  it("returns only the display name and QR URL for an active approved HR", async () => {
    const { db, service } = fixture();
    expect(await service.current()).toEqual({
      ownerName: "甲",
      qrUrl: "https://asset.example.com/hr-contact/record.png",
    });
    expect(db.hrContactConfig.findFirst).toHaveBeenCalledWith(
      expect.objectContaining({
        where: {
          id: 1,
          owner: {
            status: 1,
            isApproved: 1,
            groupMemberships: { some: { groupId: 2n, group: { code: "hr", isActive: 1 } } },
          },
        },
      }),
    );
    db.hrContactConfig.findFirst.mockResolvedValue(null);
    expect(await service.current()).toBeNull();
  });
  it("saves immutable image snapshots, preserving distinct owner and actor", async () => {
    const { db, service, prisma, storage } = fixture();
    const config = await service.save(actor as AuthUser, 4n, image);
    expect(prisma.$transaction).toHaveBeenCalledTimes(1);
    expect(db.hrContactHistory.create).toHaveBeenCalledWith({
      data: { ownerUserId: 4n, changedBy: 9n, assetKey, changedAt: now },
    });
    expect(config.owner.displayName).toBe("甲");
    expect(config.updatedBy.displayName).toBe("乙");
    const history = await service.history();
    expect(history[0].changedBy.id).toBe("9");
    expect(history[0].qrUrl).toBe(config.qrUrl);
    expect(storage.remove).not.toHaveBeenCalled();
  });
  it("checks HR eligibility before upload and again before publishing", async () => {
    const { db, service, storage } = fixture();
    db.user.findFirst.mockResolvedValueOnce(null);
    await expect(service.save(actor as AuthUser, 4n, image)).rejects.toBeInstanceOf(BadRequestException);
    expect(storage.uploadQr).not.toHaveBeenCalled();
    db.user.findFirst.mockResolvedValueOnce(person).mockResolvedValueOnce(null);
    await expect(service.save(actor as AuthUser, 4n, image)).rejects.toBeInstanceOf(BadRequestException);
    expect(storage.remove).toHaveBeenCalledWith(assetKey);
    expect(db.hrContactConfig.upsert).not.toHaveBeenCalled();
  });
});
