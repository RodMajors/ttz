import { ConflictException, Inject, Injectable, NotFoundException } from "@nestjs/common";
import {
  publicRaidHighlightsSchema,
  type RaidHighlightInputDto,
  type RaidHighlightUpdateDto,
  raidHighlightSchema,
} from "@ttz/contracts";
import type { Prisma } from "@ttz/database";
import type { AuthUser } from "../auth/auth.types";
import { type GuildImage, GuildMediaStorageService, guildMediaUrl } from "../common/guild-media-storage.service";
import { PrismaService } from "../database/prisma.service";

const include = {
  boss: { select: { name: true } },
  progressPlan: { select: { seasonNameSnapshot: true, raid: { select: { name: true } } } },
} satisfies Prisma.RaidHighlightInclude;

type Highlight = Prisma.RaidHighlightGetPayload<{ include: typeof include }>;

function serialize(entry: Highlight) {
  return raidHighlightSchema.parse({
    id: entry.id.toString(),
    progressPlanId: entry.progressPlanId.toString(),
    bossId: entry.bossId.toString(),
    raidName: entry.progressPlan.raid.name,
    season: entry.progressPlan.seasonNameSnapshot,
    bossName: entry.boss.name,
    assetKey: entry.assetKey,
    imageUrl: guildMediaUrl(entry.assetKey),
    videoUrl: entry.videoUrl,
    isDefault: entry.isDefault,
  });
}

async function clearCover(tx: Prisma.TransactionClient, progressPlanId: bigint, bossId: bigint) {
  await tx.raidHighlight.updateMany({
    where: { progressPlanId, bossId, isDefault: true },
    data: { isDefault: false },
  });
}

function rethrowConflict(error: unknown): never {
  if (error && typeof error === "object" && "code" in error && (error.code === "P2002" || error.code === "P2034")) {
    throw new ConflictException({ code: "RAID_HIGHLIGHT_CONFLICT", message: "首页默认图已被其他人更新，请刷新后重试" });
  }
  throw error;
}

@Injectable()
export class RaidKillHighlightService {
  constructor(
    @Inject(PrismaService) private readonly prisma: PrismaService,
    @Inject(GuildMediaStorageService) private readonly storage: GuildMediaStorageService,
  ) {}

  async publicHighlights() {
    const currentPlan = await this.prisma.raidProgressPlan.findFirst({
      where: { status: "ACTIVE" },
      orderBy: { id: "desc" },
      select: { id: true },
    });
    if (!currentPlan) return [];
    const entries = await this.prisma.raidHighlight.findMany({
      where: { progressPlanId: currentPlan.id, isDefault: true, boss: { excludeFromProgress: false } },
      include,
      orderBy: [{ boss: { order_index: "asc" } }, { id: "desc" }],
    });
    return publicRaidHighlightsSchema.parse(entries.map(serialize));
  }

  async memberHighlights(progressPlanId?: string) {
    const rows = await this.prisma.raidHighlight.findMany({
      ...(progressPlanId ? { where: { progressPlanId: BigInt(progressPlanId) } } : {}),
      include,
      orderBy: [{ progressPlanId: "desc" }, { boss: { order_index: "asc" } }, { id: "desc" }],
    });
    return rows.map(serialize);
  }

  async create(input: RaidHighlightInputDto, file: GuildImage, user: AuthUser) {
    const progressPlanId = BigInt(input.progressPlanId);
    const bossId = BigInt(input.bossId);
    const progress = await this.prisma.raidBossProgress.findUnique({
      where: { progressPlanId_bossId: { progressPlanId, bossId } },
      select: { boss: { select: { excludeFromProgress: true, raid_id: true } }, plan: { select: { raidId: true } } },
    });
    if (!progress || progress.boss.raid_id !== progress.plan.raidId || progress.boss.excludeFromProgress) {
      throw new NotFoundException({ code: "RAID_BOSS_NOT_FOUND", message: "该团本计划中不存在此首领" });
    }
    const assetKey = await this.storage.uploadHighlight(progressPlanId, bossId, file);
    try {
      return await this.prisma.$transaction(async (tx) => {
        if (input.isDefault) await clearCover(tx, progressPlanId, bossId);
        const row = await tx.raidHighlight.create({
          data: {
            progressPlanId,
            bossId,
            assetKey,
            videoUrl: input.videoUrl ?? null,
            isDefault: input.isDefault,
            uploadedBy: user.id,
          },
          include,
        });
        return serialize(row);
      });
    } catch (error) {
      await this.storage.remove(assetKey).catch(() => undefined);
      rethrowConflict(error);
    }
  }

  async update(id: string, input: RaidHighlightUpdateDto) {
    const where = { id: BigInt(id) };
    try {
      return await this.prisma.$transaction(async (tx) => {
        const existing = await tx.raidHighlight.findUnique({ where, select: { progressPlanId: true, bossId: true } });
        if (!existing) throw new NotFoundException("首杀图片不存在");
        if (input.isDefault) await clearCover(tx, existing.progressPlanId, existing.bossId);
        const row = await tx.raidHighlight.update({
          where,
          data: { videoUrl: input.videoUrl, isDefault: input.isDefault },
          include,
        });
        return serialize(row);
      });
    } catch (error) {
      rethrowConflict(error);
    }
  }

  async remove(id: string) {
    const where = { id: BigInt(id) };
    const entry = await this.prisma.raidHighlight.findUnique({ where, select: { assetKey: true } });
    if (!entry) throw new NotFoundException("首杀图片不存在");
    await this.prisma.raidHighlight.delete({ where });
    await this.storage.remove(entry.assetKey).catch(() => undefined);
    return { deleted: true as const };
  }
}
