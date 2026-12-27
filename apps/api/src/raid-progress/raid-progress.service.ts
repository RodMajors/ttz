import { BadGatewayException, ConflictException, Inject, Injectable, NotFoundException } from "@nestjs/common";
import type { Prisma } from "@ttz/database";
import { WarcraftLogsClient, type WclFightMetricGraph, type WclFightMetricPoint } from "@ttz/warcraft-logs";
import { assetUrl } from "../common/asset-url";
import { PrismaService } from "../database/prisma.service";

type GuildSettingInput = {
  guildId: number;
  guildName: string;
  serverId: number;
  serverName: string;
  serverSlug: string;
  serverRegion: string;
};
type ManualOverrideInput = {
  status: "NOT_STARTED" | "PROGRESSING" | "DEFEATED" | null;
  bestPercent: number | null;
  firstKillAt: string | null;
  lastKillAt: string | null;
  reason: string | null;
};
const raidProgressPlanInclude = {
  raid: { select: { id: true, name: true, icon: true, background: true, wclZoneId: true } },
  gameSeason: {
    select: {
      code: true,
      name: true,
    },
  },
  bosses: {
    where: { boss: { excludeFromProgress: false } },
    orderBy: { boss: { order_index: "asc" as const } },
    include: {
      boss: { include: { defaultStrategy: { select: { id: true, name: true } } } },
      attempts: {
        orderBy: [{ startedAt: "asc" as const }, { id: "asc" as const }],
        select: { kill: true, bossPercent: true, phaseData: true },
      },
    },
  },
} satisfies Prisma.RaidProgressPlanInclude;
type RaidProgressPlanWithBosses = Prisma.RaidProgressPlanGetPayload<{ include: typeof raidProgressPlanInclude }>;

const metricGraphCacheTtlMs = 30 * 60_000;
const metricGraphCacheMaxEntries = 32;

type BestPullMetrics = {
  pull: number;
  selection: "FIRST_KILL" | "LOWEST_HEALTH";
  kill: boolean;
  bossPercent: number | null;
  fightPercent: number | null;
  durationMs: number;
  reportCode: string;
  fightId: number;
  phaseData: Prisma.JsonValue | null;
  points: WclFightMetricPoint[];
};

@Injectable()
export class RaidProgressService {
  private readonly wcl = new WarcraftLogsClient(process.env.WCL_CLIENT_ID ?? "", process.env.WCL_CLIENT_SECRET ?? "");
  private readonly metricGraphCache = new Map<string, { expiresAt: number; points: WclFightMetricPoint[] }>();
  private readonly metricGraphRequests = new Map<string, Promise<WclFightMetricGraph>>();

  constructor(@Inject(PrismaService) private readonly prisma: PrismaService) {}

  async getGuildSetting() {
    const row = await this.prisma.wclGuildProgressSetting.findUnique({ where: { id: 1 } });
    return row ? serializeGuildSetting(row) : defaultGuildSetting();
  }

  async saveGuildSetting(input: GuildSettingInput, userId: bigint) {
    const row = await this.prisma.wclGuildProgressSetting.upsert({
      where: { id: 1 },
      create: { id: 1, ...input, updatedBy: userId },
      update: { ...input, updatedBy: userId },
    });
    return serializeGuildSetting(row);
  }

  async listCatalog() {
    const version = await this.prisma.gameVersionState.findUnique({
      where: { id: 1 },
      include: {
        currentSeason: {
          include: {
            raids: {
              where: { is_active: 1 },
              orderBy: [{ sort: "asc" }, { id: "asc" }],
              include: { bosses: { orderBy: { order_index: "asc" } } },
            },
          },
        },
      },
    });
    if (!version) return [];
    return version.currentSeason.raids.map((raid) => ({
      id: raid.id.toString(),
      name: raid.name,
      wclZoneId: raid.wclZoneId,
      icon: assetUrl(raid.icon),
      background: assetUrl(raid.background),
      bosses: raid.bosses.map((boss) => ({
        id: boss.id.toString(),
        raidId: raid.id.toString(),
        wclId: boss.wcl_id,
        name: boss.name,
        icon: assetUrl(boss.icon),
        orderIndex: boss.order_index,
        excludeFromProgress: boss.excludeFromProgress,
      })),
    }));
  }

  async getCurrentGameVersion() {
    const version = await this.prisma.gameVersionState.findUnique({
      where: { id: 1 },
      include: { currentSeason: { include: { expansion: true } }, currentPatch: true },
    });
    if (!version) return null;
    const currentDataset = await this.prisma.gameDataSyncRun.findFirst({
      where: { currentDatasetSlot: 1, isCurrent: true, status: "APPLIED" },
      select: { sourceBuild: true },
    });
    return {
      expansion: {
        code: version.currentSeason.expansion.code,
        name: version.currentSeason.expansion.name,
        nameEn: version.currentSeason.expansion.nameEn,
        versionMajor: version.currentSeason.expansion.versionMajor,
      },
      season: {
        id: version.currentSeason.id.toString(),
        code: version.currentSeason.code,
        name: version.currentSeason.name,
        nameEn: version.currentSeason.nameEn,
        ordinal: version.currentSeason.ordinal,
      },
      patch: version.currentPatch
        ? { id: version.currentPatch.id.toString(), version: version.currentPatch.version }
        : null,
      clientBuild: currentDataset?.sourceBuild ?? null,
    };
  }

  async listPlans() {
    const plans = await this.prisma.raidProgressPlan.findMany({
      where: { status: { in: ["ACTIVE", "COMPLETED"] } },
      orderBy: { id: "desc" },
      include: raidProgressPlanInclude,
    });
    return plans.map(serializePlan);
  }

  async getEpicTimeline() {
    const plan = await this.prisma.raidProgressPlan.findFirst({
      where: { status: "ACTIVE", difficulty: 3 },
      orderBy: { id: "desc" },
      include: raidProgressPlanInclude,
    });
    return plan ? serializePlan(plan) : null;
  }

  async getBossAttempts(planId: bigint, bossId: bigint) {
    const progress = await this.prisma.raidBossProgress.findUnique({
      where: { progressPlanId_bossId: { progressPlanId: planId, bossId } },
      include: { boss: { select: { excludeFromProgress: true } } },
    });
    if (!progress || progress.boss.excludeFromProgress)
      throw new NotFoundException({ code: "RAID_BOSS_PROGRESS_NOT_FOUND", message: "Boss 进度不存在" });
    const attempts = await this.prisma.raidBossAttempt.findMany({
      where: { progressId: progress.id },
      orderBy: [{ startedAt: "asc" }, { id: "asc" }],
      take: 2000,
      select: {
        startedAt: true,
        durationMs: true,
        kill: true,
        bossPercent: true,
        fightPercent: true,
        phaseData: true,
        sources: {
          select: { reportCode: true, fightId: true },
          orderBy: { createdAt: "asc" },
          take: 1,
        },
      },
    });
    const firstKillIndex = attempts.findIndex((attempt) => attempt.kill || attempt.bossPercent === 0);
    const progressionAttempts = firstKillIndex < 0 ? attempts : attempts.slice(0, firstKillIndex + 1);
    return progressionAttempts.map((attempt, index) => ({
      pull: index + 1,
      startedAt: attempt.startedAt.toISOString(),
      durationMs: attempt.durationMs,
      kill: attempt.kill,
      bossPercent: attempt.bossPercent,
      fightPercent: attempt.fightPercent,
      phaseData: attempt.phaseData,
      reportCode: attempt.sources[0]?.reportCode ?? null,
      fightId: attempt.sources[0] ? Number(attempt.sources[0].fightId) : null,
    }));
  }

  async getBestAttemptMetrics(planId: bigint, bossId: bigint): Promise<BestPullMetrics | null> {
    const progress = await this.prisma.raidBossProgress.findUnique({
      where: { progressPlanId_bossId: { progressPlanId: planId, bossId } },
      include: { boss: { select: { excludeFromProgress: true } } },
    });
    if (!progress || progress.boss.excludeFromProgress)
      throw new NotFoundException({ code: "RAID_BOSS_PROGRESS_NOT_FOUND", message: "Boss 进度不存在" });
    const attempts = await this.prisma.raidBossAttempt.findMany({
      where: { progressId: progress.id },
      orderBy: [{ startedAt: "asc" }, { id: "asc" }],
      take: 2000,
      select: {
        startedAt: true,
        durationMs: true,
        kill: true,
        bossPercent: true,
        fightPercent: true,
        phaseData: true,
        sources: {
          select: { reportCode: true, fightId: true },
          orderBy: { createdAt: "asc" },
          take: 1,
        },
      },
    });
    const firstKillIndex = attempts.findIndex((attempt) => attempt.kill);
    const selection = firstKillIndex >= 0 ? "FIRST_KILL" : "LOWEST_HEALTH";
    let bestIndex = firstKillIndex;
    if (bestIndex < 0) {
      bestIndex = attempts.reduce((best, attempt, index) => {
        if (attempt.bossPercent === null) return best;
        if (best < 0) return index;
        const bestPercent = attempts[best]?.bossPercent;
        return bestPercent === null || bestPercent === undefined || attempt.bossPercent < bestPercent ? index : best;
      }, -1);
    }
    if (bestIndex < 0) return null;
    const best = attempts[bestIndex];
    const source = best?.sources[0];
    if (!best || !source) return null;
    const cacheKey = `${source.reportCode}:${source.fightId}`;
    let points = this.getCachedMetricGraph(cacheKey);
    if (!points) {
      const pending = this.metricGraphRequests.get(cacheKey);
      const request =
        pending ??
        this.wcl.getFightMetricGraph(
          source.reportCode,
          Number(source.fightId),
          process.env.WCL_REGION === "global" ? "global" : "cn",
        );
      if (!pending) this.metricGraphRequests.set(cacheKey, request);
      try {
        points = (await request).points;
        this.cacheMetricGraph(cacheKey, points);
      } catch {
        throw new BadGatewayException({
          code: "WCL_FIGHT_GRAPH_UNAVAILABLE",
          message: "暂时无法读取这场 WCL 战斗的输出曲线，请稍后重试",
        });
      } finally {
        if (!pending) this.metricGraphRequests.delete(cacheKey);
      }
    }
    return {
      pull: bestIndex + 1,
      selection,
      kill: best.kill,
      bossPercent: best.bossPercent,
      fightPercent: best.fightPercent,
      durationMs: best.durationMs,
      reportCode: source.reportCode,
      fightId: Number(source.fightId),
      phaseData: best.phaseData,
      points,
    };
  }

  private getCachedMetricGraph(key: string) {
    const entry = this.metricGraphCache.get(key);
    if (!entry) return null;
    if (entry.expiresAt <= Date.now()) {
      this.metricGraphCache.delete(key);
      return null;
    }
    this.metricGraphCache.delete(key);
    this.metricGraphCache.set(key, entry);
    return entry.points;
  }

  private cacheMetricGraph(key: string, points: WclFightMetricPoint[]) {
    this.metricGraphCache.delete(key);
    this.metricGraphCache.set(key, { expiresAt: Date.now() + metricGraphCacheTtlMs, points });
    if (this.metricGraphCache.size > metricGraphCacheMaxEntries) {
      const oldestKey = this.metricGraphCache.keys().next().value;
      if (oldestKey) this.metricGraphCache.delete(oldestKey);
    }
  }

  async createPlan(input: { raidId: string; difficulty: "HEROIC" | "MYTHIC"; name: string }, userId: bigint) {
    const raidId = BigInt(input.raidId);
    const raid = await this.prisma.raids.findUnique({ where: { id: raidId }, include: { bosses: true } });
    if (!raid) throw new NotFoundException({ code: "RAID_NOT_FOUND", message: "团本资料不存在" });
    const version = await this.prisma.gameVersionState.findUnique({
      where: { id: 1 },
      select: { currentSeasonId: true, currentSeason: { select: { name: true } } },
    });
    if (!version) throw new ConflictException({ code: "GAME_VERSION_MISSING", message: "当前游戏版本尚未配置" });
    const currentRaid = await this.prisma.raids.findFirst({
      where: { id: raidId, seasonId: version.currentSeasonId, is_active: 1 },
      select: { wclZoneId: true },
    });
    if (!currentRaid?.wclZoneId)
      throw new ConflictException({ code: "RAID_WCL_ZONE_MISSING", message: "请先同步 WCL 团本目录" });
    if (!raid.bosses.length)
      throw new ConflictException({ code: "RAID_BOSSES_NOT_READY", message: "团本 Boss 尚未同步" });
    const existing = await this.prisma.raidProgressPlan.findFirst({
      where: {
        raidId,
        difficulty: input.difficulty === "MYTHIC" ? 3 : 2,
        seasonId: version.currentSeasonId,
        status: { in: ["ACTIVE", "COMPLETED"] },
      },
      select: { id: true },
    });
    if (existing) {
      throw new ConflictException({ code: "RAID_PROGRESS_PLAN_EXISTS", message: "同一团本、难度和赛季已有进度计划" });
    }
    const plan = await this.prisma.$transaction(async (tx) => {
      const created = await tx.raidProgressPlan.create({
        data: {
          raidId,
          seasonId: version.currentSeasonId,
          difficulty: input.difficulty === "MYTHIC" ? 3 : 2,
          seasonNameSnapshot: version.currentSeason.name,
          name: input.name,
          createdBy: userId,
        },
      });
      await tx.raidBossProgress.createMany({
        data: raid.bosses.map((boss) => ({ progressPlanId: created.id, bossId: boss.id })),
      });
      return created;
    });
    return { id: plan.id.toString(), name: plan.name };
  }

  async overrideBoss(progressId: bigint, userId: bigint, input: ManualOverrideInput) {
    const current = await this.prisma.raidBossProgress.findUnique({ where: { id: progressId } });
    if (!current) throw new NotFoundException({ code: "RAID_BOSS_PROGRESS_NOT_FOUND", message: "Boss 进度不存在" });
    const data =
      input.status === null
        ? {
            manualStatus: null,
            manualBestPercent: null,
            manualFirstKillAt: null,
            manualLastKillAt: null,
            manualReason: null,
            manualUpdatedBy: null,
            manualUpdatedAt: null,
          }
        : {
            manualStatus: input.status,
            manualBestPercent: input.status === "DEFEATED" ? 0 : input.bestPercent,
            manualFirstKillAt: input.firstKillAt ? new Date(input.firstKillAt) : null,
            manualLastKillAt: input.lastKillAt ? new Date(input.lastKillAt) : null,
            manualReason: input.reason,
            manualUpdatedBy: userId,
            manualUpdatedAt: new Date(),
          };
    const row = await this.prisma.$transaction(async (tx) => {
      const updated = await tx.raidBossProgress.update({ where: { id: progressId }, data });
      await tx.raidBossProgressOverrideLog.create({
        data: {
          progressId,
          beforeValue: manualValue(current),
          afterValue: input.status === null ? { cleared: true } : input,
          reason: input.reason,
          updatedBy: userId,
        },
      });
      return updated;
    });
    return { id: row.id.toString(), manuallyOverridden: row.manualStatus !== null };
  }
}

function defaultGuildSetting() {
  return {
    guildId: Number(process.env.WCL_GUILD_ID ?? 820881),
    guildName: process.env.WCL_GUILD_NAME ?? "TheTwilightZone",
    serverId: 569,
    serverName: "伊森利恩",
    serverSlug: process.env.WCL_GUILD_SERVER_SLUG ?? "isillien",
    serverRegion: (process.env.WCL_GUILD_SERVER_REGION ?? "CN").toUpperCase(),
    source: "ENVIRONMENT" as const,
    updatedAt: null,
  };
}
function serializeGuildSetting(row: GuildSettingInput & { updatedAt: Date }) {
  return { ...row, source: "DATABASE" as const, updatedAt: row.updatedAt.toISOString() };
}
function manualValue(row: {
  manualStatus: string | null;
  manualBestPercent: number | null;
  manualFirstKillAt: Date | null;
  manualLastKillAt: Date | null;
  manualReason: string | null;
}) {
  return {
    status: row.manualStatus,
    bestPercent: row.manualBestPercent,
    firstKillAt: row.manualFirstKillAt?.toISOString() ?? null,
    lastKillAt: row.manualLastKillAt?.toISOString() ?? null,
    reason: row.manualReason,
  };
}
function jsonRecord(value: unknown): Record<string, unknown> | null {
  return value && typeof value === "object" && !Array.isArray(value) ? (value as Record<string, unknown>) : null;
}

function progressionAttemptCount(attempts: Array<{ kill: boolean; bossPercent: number | null }>) {
  const firstKillIndex = attempts.findIndex((attempt) => attempt.kill || attempt.bossPercent === 0);
  return firstKillIndex < 0 ? attempts.length : firstKillIndex + 1;
}

type PullPhase = {
  phaseId: number | null;
  phaseNumber: number | null;
  phaseName: string | null;
  isIntermission: boolean | null;
};

function phaseReachedInAttempt(phaseData: Prisma.JsonValue | null): PullPhase {
  const data = jsonRecord(phaseData);
  const phases = Array.isArray(data?.phases)
    ? data.phases.map((value) => jsonRecord(value)).filter((value): value is Record<string, unknown> => value !== null)
    : [];
  const transitions = Array.isArray(data?.transitions)
    ? data.transitions
        .map((value) => jsonRecord(value))
        .filter((value): value is Record<string, unknown> => value !== null)
    : [];
  const phaseId = transitions.reduce<number>((furthest, transition) => {
    const id = transition.phaseId;
    return typeof id === "number" ? Math.max(furthest, id) : furthest;
  }, 0);
  const phase = phases.find((value) => value.id === phaseId);
  if (phaseId <= 0) return { phaseId: null, phaseNumber: null, phaseName: null, isIntermission: null };
  const completedStages = phases.filter(
    (value) => value.isIntermission === false && typeof value.id === "number" && value.id <= phaseId,
  ).length;
  return {
    phaseId,
    phaseNumber: completedStages || phaseId,
    phaseName: typeof phase?.name === "string" ? phase.name : null,
    isIntermission: typeof phase?.isIntermission === "boolean" ? phase.isIntermission : null,
  };
}

export function progressionPullPhases(
  attempts: Array<{ kill: boolean; bossPercent: number | null; phaseData: Prisma.JsonValue | null }>,
) {
  const firstKillIndex = attempts.findIndex((attempt) => attempt.kill || attempt.bossPercent === 0);
  const progressionAttempts = firstKillIndex < 0 ? attempts : attempts.slice(0, firstKillIndex + 1);
  let furthest: PullPhase = { phaseId: null, phaseNumber: null, phaseName: null, isIntermission: null };
  return progressionAttempts.map((attempt) => {
    const reached = phaseReachedInAttempt(attempt.phaseData);
    if (reached.phaseId !== null && (furthest.phaseId === null || reached.phaseId > furthest.phaseId)) {
      furthest = reached;
    } else if (
      reached.phaseId === furthest.phaseId &&
      reached.phaseId !== null &&
      furthest.phaseName === null &&
      reached.phaseName !== null
    ) {
      furthest = reached;
    }
    return furthest;
  });
}

export function bestPhaseProgress(
  attempts: Array<{ kill: boolean; bossPercent: number | null; phaseData: Prisma.JsonValue | null }>,
) {
  const phases = attempts.map((attempt) => phaseReachedInAttempt(attempt.phaseData));
  const firstKillIndex = attempts.findIndex((attempt) => attempt.kill);
  if (firstKillIndex >= 0) {
    return {
      bestPercent: 0,
      bestPhaseNumber: phases[firstKillIndex]?.phaseNumber ?? null,
      bestPhaseIsIntermission: phases[firstKillIndex]?.isIntermission ?? null,
    };
  }
  const candidates = attempts
    .map((attempt, index) => ({ attempt, phase: phases[index] }))
    .filter((item) => item.attempt.bossPercent !== null);
  if (!candidates.length) return { bestPercent: null, bestPhaseNumber: null, bestPhaseIsIntermission: null };
  const furthestPhaseNumber = Math.max(0, ...candidates.map((item) => item.phase?.phaseNumber ?? 0));
  let phaseCandidates = candidates.filter((item) => (item.phase?.phaseNumber ?? 0) === furthestPhaseNumber);
  if (furthestPhaseNumber > 0) {
    const mainPhaseCandidates = phaseCandidates.filter((item) => item.phase?.isIntermission === false);
    if (mainPhaseCandidates.length) phaseCandidates = mainPhaseCandidates;
  }
  const best = phaseCandidates.reduce((current, item) =>
    current.attempt.bossPercent !== null &&
    item.attempt.bossPercent !== null &&
    item.attempt.bossPercent < current.attempt.bossPercent
      ? item
      : current,
  );
  return {
    bestPercent: best.attempt.bossPercent,
    bestPhaseNumber: best.phase?.phaseNumber ?? null,
    bestPhaseIsIntermission: best.phase?.isIntermission ?? null,
  };
}

function serializePlan(plan: RaidProgressPlanWithBosses) {
  return {
    id: String(plan.id),
    raidId: String(plan.raidId),
    raidName: plan.raid.name,
    raidIcon: assetUrl(plan.raid.icon),
    raidBackground: assetUrl(plan.raid.background),
    zoneId: plan.raid.wclZoneId,
    difficulty: plan.difficulty === 3 ? "MYTHIC" : "HEROIC",
    season: plan.seasonNameSnapshot,
    name: plan.name,
    status: plan.status,
    startedAt: plan.startedAt.toISOString(),
    completedAt: plan.completedAt?.toISOString() ?? null,
    lastSyncedAt: plan.lastSyncedAt?.toISOString() ?? null,
    bosses: plan.bosses.map((entry) => {
      const bestProgress = bestPhaseProgress(entry.attempts);
      return {
        progressId: String(entry.id),
        id: String(entry.bossId),
        wclId: entry.boss.wcl_id,
        name: entry.boss.name,
        icon: assetUrl(entry.boss.icon),
        orderIndex: entry.boss.order_index,
        attemptCount: progressionAttemptCount(entry.attempts),
        pullPhases: progressionPullPhases(entry.attempts),
        status: entry.wclStatus,
        bestPercent: entry.wclStatus === "DEFEATED" ? 0 : bestProgress.bestPercent,
        bestPhaseNumber: bestProgress.bestPhaseNumber,
        bestPhaseIsIntermission: bestProgress.bestPhaseIsIntermission,
        firstKillAt: entry.wclFirstKillAt?.toISOString() ?? null,
        lastKillAt: entry.wclLastKillAt?.toISOString() ?? null,
        manuallyOverridden: false,
        defaultStrategy: entry.boss.defaultStrategy
          ? { id: String(entry.boss.defaultStrategy.id), name: entry.boss.defaultStrategy.name }
          : null,
      };
    }),
  };
}
