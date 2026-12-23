import { BadRequestException, Inject, Injectable, NotFoundException } from "@nestjs/common";
import type { PositioningMapApplyInput, RaidPlanSourceInput } from "@ttz/contracts/positioning-map-sync";
import type { AuthUser } from "../../auth/auth.types";
import { assetUrl } from "../../common/asset-url";
import { PrismaService } from "../../database/prisma.service";
import { PositioningMapSyncQueue } from "./positioning-map-sync.queue";

/** 维护 RaidPlan 来源配置、同步审计和待审核地图候选。 */
@Injectable()
export class PositioningMapSyncService {
  constructor(
    @Inject(PrismaService) private readonly prisma: PrismaService,
    @Inject(PositioningMapSyncQueue) private readonly queue: PositioningMapSyncQueue,
  ) {}

  async listSources() {
    const sources = await this.prisma.positioningMapSource.findMany({
      include: { raid: { select: { id: true, name: true } }, runs: { orderBy: { id: "desc" }, take: 1 } },
      orderBy: { raidId: "asc" },
    });
    return sources.map((source) => ({
      raidId: source.raidId.toString(),
      raidName: source.raid.name,
      provider: "RAIDPLAN" as const,
      sourcePath: source.sourcePath,
      enabled: source.enabled,
      latestRunId: source.runs[0]?.id.toString() ?? null,
      latestRunStatus: source.runs[0]?.status ?? null,
    }));
  }

  async configureSource(raidId: bigint, input: RaidPlanSourceInput) {
    const raid = await this.prisma.raids.findUnique({ where: { id: raidId }, select: { id: true } });
    if (!raid) throw new NotFoundException({ code: "RAID_NOT_FOUND", message: "团本不存在" });
    await this.prisma.positioningMapSource.upsert({
      where: { raidId },
      create: { raidId, provider: "RAIDPLAN", sourcePath: input.sourcePath, enabled: input.enabled },
      update: { sourcePath: input.sourcePath, enabled: input.enabled },
    });
    return (await this.listSources()).find((source) => source.raidId === raidId.toString());
  }

  async preview(raidId: bigint, viewer: AuthUser) {
    return this.queue.enqueuePreview(raidId, viewer.id);
  }

  async apply(runId: bigint, input: PositioningMapApplyInput, viewer: AuthUser) {
    const assetIds = input.assetIds.map((id) => BigInt(id));
    const run = await this.prisma.positioningMapSyncRun.findUnique({ where: { id: runId } });
    if (!run || run.mode !== "PREVIEW")
      throw new NotFoundException({ code: "POSITIONING_MAP_RUN_NOT_FOUND", message: "地图预览运行不存在" });
    const assets = await this.prisma.positioningMapAsset.findMany({
      where: { id: { in: assetIds }, sourceId: run.sourceId, bossId: { not: null }, status: "MATCHED" },
      select: { id: true },
    });
    if (assets.length !== assetIds.length)
      throw new BadRequestException({
        code: "POSITIONING_MAP_ASSET_INVALID",
        message: "只能应用已匹配 TTZ Boss 的地图候选",
      });
    return this.queue.enqueueApply(runId, assetIds, viewer.id);
  }

  async getRun(runId: bigint) {
    const run = await this.prisma.positioningMapSyncRun.findUnique({
      where: { id: runId },
      include: { source: { include: { raid: { select: { id: true, name: true } } } } },
    });
    if (!run) throw new NotFoundException({ code: "POSITIONING_MAP_RUN_NOT_FOUND", message: "地图同步运行不存在" });
    const assets = await this.prisma.positioningMapAsset.findMany({
      where: { sourceId: run.sourceId },
      include: { boss: { select: { id: true, name: true } }, versions: { orderBy: { id: "desc" }, take: 1 } },
      orderBy: [{ bossId: "asc" }, { sourceMapSlug: "asc" }],
    });
    return { run: serializeRun(run), assets: assets.map(serializeAsset) };
  }

  async getQueueStatus(jobId: string) {
    return this.queue.getStatus(jobId);
  }
}

function serializeRun(run: {
  id: bigint;
  sourceId: bigint;
  mode: string;
  status: string;
  jobId: string | null;
  summary: unknown;
  errorMessage: string | null;
  createdAt: Date;
  startedAt: Date | null;
  completedAt: Date | null;
  source: { raid: { id: bigint; name: string } };
}) {
  return {
    id: run.id.toString(),
    raidId: run.source.raid.id.toString(),
    raidName: run.source.raid.name,
    mode: run.mode,
    status: run.status,
    jobId: run.jobId,
    summary: (run.summary as Record<string, unknown> | null) ?? null,
    errorMessage: run.errorMessage,
    createdAt: run.createdAt.toISOString(),
    startedAt: run.startedAt?.toISOString() ?? null,
    completedAt: run.completedAt?.toISOString() ?? null,
  };
}

function serializeAsset(asset: {
  id: bigint;
  bossId: bigint | null;
  sourceBossKey: string;
  sourceMapSlug: string;
  name: string;
  sourceUrl: string;
  yards: number | null;
  worldMapId: number | null;
  worldX: number | null;
  worldY: number | null;
  worldYaw: number | null;
  worldHeight: number | null;
  hidden: boolean;
  status: string;
  boss: { id: bigint; name: string } | null;
  versions: { id: bigint; objectKey: string }[];
}) {
  const version = asset.versions[0];
  return {
    id: asset.id.toString(),
    bossId: asset.bossId?.toString() ?? null,
    bossName: asset.boss?.name ?? null,
    sourceBossKey: asset.sourceBossKey,
    sourceMapSlug: asset.sourceMapSlug,
    name: asset.name,
    sourceUrl: asset.sourceUrl,
    yards: asset.yards,
    worldMapId: asset.worldMapId,
    worldX: asset.worldX,
    worldY: asset.worldY,
    worldYaw: asset.worldYaw,
    worldHeight: asset.worldHeight,
    hidden: asset.hidden,
    status: asset.status,
    versionId: version?.id.toString() ?? null,
    versionUrl: version ? assetUrl(version.objectKey) : null,
  };
}
