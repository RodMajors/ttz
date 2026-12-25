import { createHash } from "node:crypto";
import type { PrismaClient } from "@ttz/database";
import COS from "cos-nodejs-sdk-v5";

const defaultCatalogUrl = "https://raidplan.io/api/catalog/bosses";
const defaultCdnBaseUrl = "https://cdn.raidplan.io";
const maximumImageBytes = 25 * 1024 * 1024;

type RaidPlanMap = {
  name?: string;
  slug?: string;
  yards?: number;
  hidden?: boolean;
  world?: { mapId?: number; x?: number; y?: number; yaw?: number; height?: number };
};
type RaidPlanBoss = { id?: string; cdnId?: string; encounter?: number; maps?: RaidPlanMap[] };
type RaidPlanRaid = { path?: string; cdnId?: string; bosses?: RaidPlanBoss[] };
type RaidPlanResponse = { raids?: RaidPlanRaid[] };
type LocalBossEncounterMapping = {
  id: bigint;
  gameDataMapping: {
    encounter: { dungeonEncounterId: number | null; journalInstanceId: number | null };
  } | null;
};

/** 只按当前团本 JournalInstance 内唯一的 WCL DungeonEncounterID 匹配，歧义 fail closed。 */
export function mapBossIdsByDungeonEncounter(
  bosses: LocalBossEncounterMapping[],
  expectedJournalInstanceId: number | null,
) {
  const candidates = new Map<number, bigint[]>();
  if (expectedJournalInstanceId === null) return new Map<number, bigint>();
  for (const boss of bosses) {
    const encounter = boss.gameDataMapping?.encounter;
    if (
      encounter?.dungeonEncounterId === null ||
      encounter?.dungeonEncounterId === undefined ||
      encounter.journalInstanceId !== expectedJournalInstanceId
    ) {
      continue;
    }
    candidates.set(encounter.dungeonEncounterId, [...(candidates.get(encounter.dungeonEncounterId) ?? []), boss.id]);
  }
  const mapped: Array<[number, bigint]> = [];
  for (const [encounterId, bossIds] of candidates) {
    const bossId = bossIds.length === 1 ? bossIds[0] : undefined;
    if (bossId !== undefined) mapped.push([encounterId, bossId]);
  }
  return new Map(mapped);
}
export type PositioningMapSyncJob =
  | { mode: "PREVIEW"; runId: string; sourceId: string }
  | { mode: "APPLY"; runId: string; sourceId: string; assetIds: string[] };

/** 执行 RaidPlan 目录预览、TTZ Boss 匹配以及受限原图下载/COS 上传。 */
export async function runPositioningMapSync(
  prisma: PrismaClient,
  job: PositioningMapSyncJob,
  onProgress?: (progress: number) => Promise<void> | void,
) {
  const runId = BigInt(job.runId);
  await prisma.positioningMapSyncRun.update({
    where: { id: runId },
    data: { status: "RUNNING", startedAt: new Date(), errorMessage: null },
  });
  try {
    const result =
      job.mode === "PREVIEW"
        ? await previewMaps(prisma, BigInt(job.sourceId), onProgress)
        : await applyMaps(prisma, BigInt(job.sourceId), runId, job.assetIds.map(BigInt), onProgress);
    await prisma.positioningMapSyncRun.update({
      where: { id: runId },
      data: { status: "SUCCEEDED", summary: result, completedAt: new Date() },
    });
    return result;
  } catch (error) {
    const message = error instanceof Error ? error.message.slice(0, 2000) : "站位底图同步失败";
    await prisma.positioningMapSyncRun.update({
      where: { id: runId },
      data: { status: "FAILED", errorMessage: message, completedAt: new Date() },
    });
    throw error;
  }
}

async function previewMaps(
  prisma: PrismaClient,
  sourceId: bigint,
  onProgress?: (progress: number) => Promise<void> | void,
) {
  const source = await prisma.positioningMapSource.findUnique({
    where: { raidId: sourceId },
    include: {
      raid: {
        include: {
          gameInstanceMapping: true,
          bosses: { include: { gameDataMapping: { include: { encounter: true } } } },
        },
      },
    },
  });
  if (!source) throw new Error("站位底图来源配置不存在");
  const catalog = await fetchCatalog(source.sourcePath);
  const remoteRaid = catalog.raids?.find((raid) => raid.path === source.sourcePath);
  if (!remoteRaid) throw new Error(`RaidPlan 目录中不存在 ${source.sourcePath}`);
  const expectedInstance = source.raid.gameInstanceMapping?.journalInstanceId;
  const localBossByEncounter = mapBossIdsByDungeonEncounter(source.raid.bosses, expectedInstance ?? null);
  const seenKeys: string[] = [];
  let matched = 0;
  let unmatched = 0;
  const bosses = remoteRaid.bosses ?? [];
  for (let index = 0; index < bosses.length; index += 1) {
    const remoteBoss = bosses[index];
    if (!remoteBoss.id || !remoteBoss.cdnId) continue;
    const bossId = remoteBoss.encounter == null ? null : (localBossByEncounter.get(remoteBoss.encounter) ?? null);
    for (const map of remoteBoss.maps ?? []) {
      if (!map.slug || !map.name || map.hidden) continue;
      const sourceUrl = buildMapUrl(remoteRaid.cdnId ?? source.sourcePath, remoteBoss.id, map.slug);
      const status = bossId ? "MATCHED" : "UNMATCHED";
      const asset = await prisma.positioningMapAsset.upsert({
        where: {
          sourceId_sourceBossKey_sourceMapSlug: { sourceId, sourceBossKey: remoteBoss.id, sourceMapSlug: map.slug },
        },
        create: {
          sourceId,
          bossId,
          sourceBossKey: remoteBoss.id,
          sourceMapSlug: map.slug,
          name: map.name,
          sourceUrl,
          yards: map.yards ?? null,
          worldMapId: map.world?.mapId ?? null,
          worldX: map.world?.x ?? null,
          worldY: map.world?.y ?? null,
          worldYaw: map.world?.yaw ?? null,
          worldHeight: map.world?.height ?? null,
          hidden: false,
          status,
          lastSeenAt: new Date(),
        },
        update: {
          bossId,
          name: map.name,
          sourceUrl,
          yards: map.yards ?? null,
          worldMapId: map.world?.mapId ?? null,
          worldX: map.world?.x ?? null,
          worldY: map.world?.y ?? null,
          worldYaw: map.world?.yaw ?? null,
          worldHeight: map.world?.height ?? null,
          hidden: false,
          status,
          lastSeenAt: new Date(),
        },
      });
      seenKeys.push(asset.id.toString());
      if (bossId) matched += 1;
      else unmatched += 1;
    }
    await onProgress?.(Math.round(((index + 1) / Math.max(bosses.length, 1)) * 90));
  }
  const retired = seenKeys.length
    ? await prisma.positioningMapAsset.updateMany({
        where: { sourceId, id: { notIn: seenKeys.map(BigInt) }, hidden: false },
        data: { status: "RETIRED" },
      })
    : { count: 0 };
  await onProgress?.(100);
  return {
    sourcePath: source.sourcePath,
    remoteBossCount: bosses.length,
    visibleMapCount: matched + unmatched,
    matchedCount: matched,
    unmatchedCount: unmatched,
    retiredCount: retired.count,
  };
}

async function applyMaps(
  prisma: PrismaClient,
  sourceId: bigint,
  runId: bigint,
  assetIds: bigint[],
  onProgress?: (progress: number) => Promise<void> | void,
) {
  const assets = await prisma.positioningMapAsset.findMany({
    where: { sourceId, id: { in: assetIds }, bossId: { not: null }, status: "MATCHED" },
    include: { boss: true, source: true },
  });
  if (assets.length !== assetIds.length) throw new Error("地图候选已变化，只有仍匹配 TTZ Boss 的候选才能应用");
  let uploaded = 0;
  let reused = 0;
  const config = getCosConfig();
  const cos = new COS({ SecretId: config.secretId, SecretKey: config.secretKey });
  for (let index = 0; index < assets.length; index += 1) {
    const asset = assets[index];
    const image = await downloadImage(asset.sourceUrl);
    const hash = createHash("sha256").update(image.buffer).digest("hex");
    const existing = await prisma.positioningMapVersion.findFirst({
      where: { assetId: asset.id, sourceSha256: hash },
      orderBy: { id: "desc" },
    });
    if (existing) {
      reused += 1;
    } else {
      const key = `positioning/maps/raidplan/${safeSegment(asset.source.sourcePath)}/${safeSegment(asset.sourceBossKey)}/${safeSegment(asset.sourceMapSlug)}-${hash.slice(0, 16)}.${image.extension}`;
      await cos.putObject({
        Bucket: config.bucket,
        Region: config.region,
        Key: key,
        Body: image.buffer,
        ContentLength: image.buffer.length,
        ContentType: image.contentType,
        CacheControl: "public, max-age=31536000, immutable",
      });
      await prisma.positioningMapVersion.create({
        data: {
          bossId: asset.bossId as bigint,
          assetId: asset.id,
          name: asset.name,
          objectKey: key,
          sourceSha256: hash,
          sourceUrl: asset.sourceUrl,
          width: image.width,
          height: image.height,
        },
      });
      uploaded += 1;
    }
    await onProgress?.(Math.round(((index + 1) / Math.max(assets.length, 1)) * 100));
  }
  return { runId: runId.toString(), selectedCount: assets.length, uploadedCount: uploaded, reusedCount: reused };
}

async function fetchCatalog(sourcePath: string): Promise<RaidPlanResponse> {
  const base = process.env.RAIDPLAN_CATALOG_URL?.trim() || defaultCatalogUrl;
  const url = `${base}?raids=${encodeURIComponent(sourcePath)}`;
  const response = await fetch(url, { signal: AbortSignal.timeout(30_000), headers: { accept: "application/json" } });
  if (!response.ok) throw new Error(`RaidPlan 目录请求失败：HTTP ${response.status}`);
  const json = (await response.json()) as RaidPlanResponse;
  if (!Array.isArray(json.raids)) throw new Error("RaidPlan 目录响应格式不正确");
  return json;
}

async function downloadImage(sourceUrl: string) {
  const parsed = new URL(sourceUrl);
  const allowedHost = new URL(process.env.RAIDPLAN_CDN_BASE_URL?.trim() || defaultCdnBaseUrl).hostname;
  if (parsed.protocol !== "https:" || parsed.hostname !== allowedHost)
    throw new Error("地图图片来源域名不在允许列表中");
  const response = await fetch(parsed, { redirect: "manual", signal: AbortSignal.timeout(60_000) });
  if (response.status < 200 || response.status >= 300 || response.type === "opaqueredirect")
    throw new Error(`地图原图下载失败：HTTP ${response.status}`);
  const contentType = (response.headers.get("content-type") || "").split(";", 1)[0].toLowerCase();
  const extension =
    contentType === "image/png"
      ? "png"
      : contentType === "image/webp"
        ? "webp"
        : contentType === "image/jpeg" || contentType === "image/jpg"
          ? "jpg"
          : null;
  if (!extension) throw new Error(`地图原图类型不受支持：${contentType || "unknown"}`);
  const declared = Number(response.headers.get("content-length") || 0);
  if (declared > maximumImageBytes) throw new Error("地图原图超过 25 MiB 限制");
  const buffer = Buffer.from(await response.arrayBuffer());
  if (!buffer.length || buffer.length > maximumImageBytes) throw new Error("地图原图大小不受支持");
  const dimensions = readDimensions(buffer, extension);
  if (dimensions.width < 64 || dimensions.height < 64 || dimensions.width > 8192 || dimensions.height > 8192)
    throw new Error("地图原图尺寸不受支持");
  return { buffer, contentType, extension, ...dimensions };
}

function buildMapUrl(cdnId: string, bossKey: string, slug: string) {
  return `${process.env.RAIDPLAN_CDN_BASE_URL?.trim() || defaultCdnBaseUrl}/raid/${encodeURIComponent(cdnId)}/map/${encodeURIComponent(bossKey)}-${encodeURIComponent(slug)}.jpg`;
}

function getCosConfig() {
  const config = {
    secretId: process.env.COS_SECRET_ID?.trim(),
    secretKey: process.env.COS_SECRET_KEY?.trim(),
    bucket: process.env.COS_BUCKET?.trim(),
    region: process.env.COS_REGION?.trim(),
  };
  if (!config.secretId || !config.secretKey || !config.bucket || !config.region)
    throw new Error("站位地图同步需要配置 COS_SECRET_ID、COS_SECRET_KEY、COS_BUCKET、COS_REGION");
  return config as { secretId: string; secretKey: string; bucket: string; region: string };
}

function safeSegment(value: string) {
  return value.replace(/[^A-Za-z0-9._-]+/g, "_").slice(0, 120) || "unknown";
}

function readDimensions(buffer: Buffer, extension: string) {
  if (extension === "png" && buffer.subarray(0, 8).equals(Buffer.from("89504e470d0a1a0a", "hex")))
    return { width: buffer.readUInt32BE(16), height: buffer.readUInt32BE(20) };
  if (
    extension === "webp" &&
    buffer.subarray(0, 4).toString("ascii") === "RIFF" &&
    buffer.subarray(8, 12).toString("ascii") === "WEBP"
  )
    return readWebpDimensions(buffer);
  if (extension === "jpg" && buffer[0] === 0xff && buffer[1] === 0xd8) return readJpegDimensions(buffer);
  throw new Error("地图原图文件签名不正确");
}

function readJpegDimensions(buffer: Buffer) {
  let offset = 2;
  while (offset + 9 < buffer.length) {
    if (buffer[offset] !== 0xff) {
      offset += 1;
      continue;
    }
    const marker = buffer[offset + 1];
    const length = buffer.readUInt16BE(offset + 2);
    if ([0xc0, 0xc1, 0xc2, 0xc3, 0xc5, 0xc6, 0xc7, 0xc9, 0xca, 0xcb, 0xcd, 0xce, 0xcf].includes(marker))
      return { height: buffer.readUInt16BE(offset + 5), width: buffer.readUInt16BE(offset + 7) };
    offset += 2 + length;
  }
  throw new Error("无法读取 JPEG 地图尺寸");
}

function readWebpDimensions(buffer: Buffer) {
  const chunk = buffer.subarray(12, 16).toString("ascii");
  if (chunk === "VP8X")
    return {
      width: 1 + buffer[24] + (buffer[25] << 8) + (buffer[26] << 16),
      height: 1 + buffer[27] + (buffer[28] << 8) + (buffer[29] << 16),
    };
  throw new Error("暂不支持读取该 WebP 地图尺寸");
}
