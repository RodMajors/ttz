import { createHash } from "node:crypto";
import type { AppEnv } from "@ttz/config";
import { Prisma, type PrismaClient } from "@ttz/database";
import { addMillisecondsToDate } from "@ttz/time";
import {
  findMatchingGuildFight,
  type WarcraftLogsClient,
  type WclGuildReportsPage,
  type WclRaidZoneInfo,
} from "@ttz/warcraft-logs";

const modes = [
  { difficulty: 2, wcl: 4, label: "英雄" },
  { difficulty: 3, wcl: 5, label: "史诗" },
] as const;
const initialLookbackMs = 180 * 86_400_000;
const incrementalOverlapMs = 48 * 60 * 60_000;
type Fight = WclGuildReportsPage["reports"][number]["fights"][number] & {
  code: string;
  startedAt: number;
  durationMs: number;
  friendlyPlayers: string[];
};
type Candidate = {
  id: bigint;
  startedAt: Date;
  durationMs: number;
  bossPercent: number | null;
  fightPercent: number | null;
  phaseData: Prisma.JsonValue | null;
  players: Prisma.JsonValue;
  evidence: { reportCode: string }[];
};
type StoredAttempt = Prisma.RaidBossAttemptGetPayload<{ include: { sources: { select: { reportCode: true } } } }>;

export type RaidProgressSyncProgress = {
  phase: "preparing" | "syncing";
  planId: string;
  planName: string;
  planIndex?: number;
  planCount?: number;
  pagesRead: number;
  page: number;
  reportsRead: number;
  fightsRead: number;
};

export function findMatchingAttempt<T extends Candidate>(fight: Fight, candidates: T[]): T | undefined {
  const normalizedCandidates = candidates.map((candidate) => ({
    candidate,
    startedAt: candidate.startedAt.valueOf(),
    durationMs: candidate.durationMs,
    players: Array.isArray(candidate.players)
      ? candidate.players.filter((value): value is string => typeof value === "string")
      : [],
    reportCodes: candidate.evidence.map((source) => source.reportCode),
  }));
  return findMatchingGuildFight(
    {
      reportCode: fight.code,
      startedAt: fight.startedAt,
      durationMs: fight.durationMs,
      players: fight.friendlyPlayers,
    },
    normalizedCandidates,
  )?.candidate;
}

export async function syncGuildRaidProgress(
  prisma: PrismaClient,
  wcl: Pick<WarcraftLogsClient, "getRaidZoneInfo" | "getGuildReportPage">,
  env: AppEnv,
  planId?: bigint,
  onProgress?: (progress: RaidProgressSyncProgress) => Promise<void> | void,
) {
  const zones = await wcl.getRaidZoneInfo(env.WCL_REGION);
  const syncEnd = Math.floor(Date.now() / 1000) * 1000;
  const results = [];
  for (const zoneId of env.WCL_RAID_ZONE_IDS ?? [env.WCL_RAID_ZONE_ID]) {
    const zone = zones.find((item) => item.id === zoneId);
    if (!zone?.encounters.length) throw new Error("WCL zone " + zoneId + " has no raid encounters");
    const plans =
      planId === undefined
        ? await ensurePlans(prisma, zone, env.WCL_SEASON)
        : await prisma.raidProgressPlan.findMany({
            where: { id: planId, raid: { wclZoneId: zoneId } },
          });
    const pages = new Map<string, WclGuildReportsPage>();
    const getPage = async (startTime: number, endTime: number, page: number) => {
      const key = [startTime, endTime, page].join(":");
      const cached = pages.get(key);
      if (cached) return cached;
      const result = await wcl.getGuildReportPage({
        guildId: env.WCL_GUILD_ID,
        zoneId,
        region: env.WCL_REGION,
        page,
        startTime,
        endTime,
      });
      pages.set(key, result);
      return result;
    };
    const activePlans = plans.filter((plan) => plan.status === "ACTIVE" || plan.status === "COMPLETED");
    for (const [index, plan] of activePlans.entries()) {
      await onProgress?.({
        phase: "preparing",
        planId: String(plan.id),
        planName: plan.name,
        pagesRead: 0,
        page: 1,
        reportsRead: 0,
        fightsRead: 0,
      });
      results.push(
        await syncPlan(prisma, plan, zoneId, getPage, syncEnd, env.WCL_SEASON_START_AT, async (progress) => {
          await onProgress?.({ ...progress, planName: plan.name, planIndex: index + 1, planCount: activePlans.length });
        }),
      );
    }
    if (planId !== undefined && plans.length) break;
  }
  return results;
}

export async function ensurePlans(prisma: PrismaClient, zone: WclRaidZoneInfo, season: string) {
  return prisma.$transaction(
    async (tx) => {
      const oldRaid = await tx.raids.findFirst({
        where: { wclZoneId: zone.id },
        orderBy: { id: "asc" },
      });
      const raid = oldRaid
        ? await tx.raids.update({
            where: { id: oldRaid.id },
            data: { wclZoneId: zone.id, name: zone.name, is_active: 1 },
          })
        : await tx.raids.create({ data: { wclZoneId: zone.id, name: zone.name, is_active: 1 } });
      const bosses = [];
      for (const [i, encounter] of zone.encounters.entries()) {
        const fields = { name: encounter.name, order_index: i + 1, is_final: i === zone.encounters.length - 1 ? 1 : 0 };
        const existingBoss = await tx.bosses.findUnique({ where: { wcl_id: encounter.id } });
        const boss = existingBoss
          ? await tx.bosses.update({ where: { id: existingBoss.id }, data: fields })
          : await tx.bosses.create({
              data: { raid_id: raid.id, wcl_id: encounter.id, short_name: encounter.name, ...fields },
            });
        bosses.push(boss);
      }
      const plans = [];
      for (const mode of modes) {
        const identity = { raidId: raid.id, difficulty: mode.difficulty };
        const plan = await tx.raidProgressPlan.upsert({
          where: { raidId_difficulty: identity },
          create: { ...identity, season, name: mode.label + "-" + raid.name },
          update: { season, status: "ACTIVE", completedAt: null },
        });
        await tx.raidBossProgress.createMany({
          data: bosses
            .filter((boss) => !boss.excludeFromProgress)
            .map((boss) => ({ progressPlanId: plan.id, bossId: boss.id })),
          skipDuplicates: true,
        });
        plans.push(plan);
      }
      return plans;
    },
    { timeout: 15_000 },
  );
}

async function syncPlan(
  prisma: PrismaClient,
  plan: Prisma.RaidProgressPlanGetPayload<Record<string, never>>,
  zoneId: number,
  getPage: (start: number, end: number, page: number) => Promise<WclGuildReportsPage>,
  syncEnd: number,
  seasonStart?: string,
  onProgress?: (
    progress: Omit<RaidProgressSyncProgress, "planName"> & {
      planName?: string;
      planIndex?: number;
      planCount?: number;
    },
  ) => Promise<void> | void,
) {
  const mode = modes.find((item) => item.difficulty === plan.difficulty);
  if (!mode) throw new Error("Unsupported raid difficulty " + plan.difficulty);
  const run = await prisma.raidProgressSyncRun.create({ data: { progressPlanId: plan.id, zoneId } });
  const lowerBound = seasonStart ? Date.parse(seasonStart) : 0;
  let reportsRead = 0;
  let fightsRead = 0;
  try {
    // Preserve both window bounds when resuming a paginated scan.
    const { syncCursorAt, syncCursorEndAt } = plan;
    const hasCursor = syncCursorAt !== null && syncCursorEndAt !== null;
    // Earlier versions advanced the watermark even when WCL returned no reports.
    const lastSyncedAt =
      !hasCursor &&
      plan.lastSyncedAt &&
      (await prisma.raidProgressSyncRun.findFirst({
        where: { progressPlanId: plan.id, status: "SUCCEEDED", reportsRead: { gt: 0 } },
        select: { id: true },
      }))
        ? plan.lastSyncedAt
        : null;
    const start = hasCursor
      ? syncCursorAt.valueOf()
      : Math.max(
          lowerBound,
          lastSyncedAt ? lastSyncedAt.valueOf() - incrementalOverlapMs : syncEnd - initialLookbackMs,
        );
    const end = hasCursor ? syncCursorEndAt.valueOf() : syncEnd;
    let page = hasCursor ? plan.syncCursorPage : 1;
    let more = start < end;
    let pagesRead = 0;
    const progress = await prisma.raidBossProgress.findMany({
      where: { progressPlanId: plan.id, boss: { excludeFromProgress: false } },
      include: { boss: { select: { wcl_id: true } } },
    });
    const progressIds = new Map(progress.map((item) => [item.boss.wcl_id, item.id]));
    while (more && pagesRead < 20) {
      const result = await getPage(start, end, page);
      const fights = result.reports
        .flatMap((report) =>
          report.fights.map(
            (fight): Fight => ({
              ...fight,
              code: report.code,
              startedAt: report.startTime + fight.startTime,
              durationMs: fight.endTime - fight.startTime,
              friendlyPlayers: fight.friendlyPlayers,
            }),
          ),
        )
        .filter(
          (fight) =>
            fight.difficulty === mode.wcl &&
            progressIds.has(fight.encounterId) &&
            fight.startedAt >= lowerBound &&
            fight.startedAt <= end &&
            fight.durationMs > 0,
        );
      const touched = new Set<bigint>();
      await prisma.$transaction(
        async (tx) => {
          for (const fight of fights) {
            const progressId = progressIds.get(fight.encounterId)!;
            await saveFight(tx, plan.id, progressId, fight);
            touched.add(progressId);
          }
          for (const id of touched) await updateSummary(tx, id);
          await tx.raidProgressPlan.update({
            where: { id: plan.id },
            data: result.hasMorePages
              ? { syncCursorAt: new Date(start), syncCursorEndAt: new Date(end), syncCursorPage: page + 1 }
              : {
                  syncCursorAt: null,
                  syncCursorEndAt: null,
                  syncCursorPage: 1,
                  ...(hasCursor || lastSyncedAt || reportsRead > 0 || result.reports.length
                    ? { lastSyncedAt: new Date(end) }
                    : {}),
                },
          });
        },
        { timeout: 60_000 },
      );
      page += 1;
      pagesRead += 1;
      reportsRead += result.reports.length;
      fightsRead += fights.length;
      await onProgress?.({
        phase: "syncing",
        planId: String(plan.id),
        pagesRead,
        page: page - 1,
        reportsRead,
        fightsRead,
      });
      more = result.hasMorePages;
    }
    await prisma.raidProgressSyncRun.update({
      where: { id: run.id },
      data: {
        status: "SUCCEEDED",
        reportsRead,
        fightsRead,
        finishedAt: new Date(),
        summary: {
          pagesRead,
          hasMorePages: more,
          nextPage: page,
          windowStart: new Date(start).toISOString(),
          windowEnd: new Date(end).toISOString(),
        },
      },
    });
    return { planId: String(plan.id), reportsRead, fightsRead, hasMorePages: more };
  } catch (error) {
    await prisma.raidProgressSyncRun.update({
      where: { id: run.id },
      data: {
        status: "FAILED",
        reportsRead,
        fightsRead,
        finishedAt: new Date(),
        errorMessage: error instanceof Error ? error.message.slice(0, 1000) : "WCL raid sync failed",
      },
    });
    throw error;
  }
}

async function saveFight(tx: Prisma.TransactionClient, planId: bigint, progressId: bigint, fight: Fight) {
  const source = { reportCode: fight.code, fightId: fight.id };
  const existing = await tx.wclReportFightEvidence.findFirst({
    where: { ...source, attempt: { progressPlanId: planId } },
    include: { attempt: true },
  });
  const percent = fight.kill
    ? 0
    : fight.bossPercent !== null && fight.bossPercent >= 0 && fight.bossPercent <= 100
      ? fight.bossPercent
      : null;
  const candidates = existing
    ? []
    : await tx.raidBossAttempt.findMany({
        where: {
          progressId,
          encounterId: fight.encounterId,
          difficulty: fight.difficulty,
          kill: fight.kill,
          startedAt: {
            gte: addMillisecondsToDate(fight.startedAt, -30_000),
            lte: addMillisecondsToDate(fight.startedAt, 30_000),
          },
        },
        include: { sources: { select: { reportCode: true } } },
      });
  const compatibleCandidates: (StoredAttempt & Candidate)[] = candidates.map((candidate) => ({
    ...candidate,
    evidence: candidate.sources,
  }));
  const attempt = existing?.attempt ?? findMatchingAttempt(fight, compatibleCandidates);
  if (attempt) {
    const previousPlayers = Array.isArray(attempt.players)
      ? attempt.players.filter((value): value is string => typeof value === "string")
      : [];
    const players = [...new Set([...previousPlayers, ...fight.friendlyPlayers])];
    const update: Prisma.RaidBossAttemptUpdateInput = { players };
    if (percent !== null && (attempt.bossPercent === null || percent < attempt.bossPercent))
      update.bossPercent = percent;
    const fightPercent = isPercentage(fight.fightPercent) ? fight.fightPercent : null;
    if (fightPercent !== null && (attempt.fightPercent === null || fightPercent > attempt.fightPercent))
      update.fightPercent = fightPercent;
    if (fight.phaseData && shouldReplacePhaseData(attempt.phaseData, fight.phaseData))
      update.phaseData = toInputPhaseData(fight.phaseData);
    await tx.raidBossAttempt.update({ where: { id: attempt.id }, data: update });
    if (!existing) await tx.wclReportFightEvidence.create({ data: { ...source, attemptId: attempt.id } });
    return;
  }
  await tx.raidBossAttempt.create({
    data: {
      progressPlanId: planId,
      progressId,
      encounterId: fight.encounterId,
      difficulty: fight.difficulty,
      startedAt: new Date(fight.startedAt),
      durationMs: fight.durationMs,
      kill: fight.kill,
      bossPercent: percent,
      fightPercent: isPercentage(fight.fightPercent) ? fight.fightPercent : null,
      phaseData: fight.phaseData ? toInputPhaseData(fight.phaseData) : Prisma.DbNull,
      players: fight.friendlyPlayers,
      dedupKey: createHash("sha256").update([planId, source.reportCode, source.fightId].join(":")).digest("hex"),
      sources: { create: source },
    },
  });
}

function toInputPhaseData(phaseData: NonNullable<Fight["phaseData"]>): Prisma.InputJsonValue {
  return {
    phases: phaseData.phases.map((phase) => ({
      id: phase.id,
      name: phase.name,
      isIntermission: phase.isIntermission,
    })),
    transitions: phaseData.transitions.map((transition) => ({
      phaseId: transition.phaseId,
      offsetMs: transition.offsetMs,
    })),
  };
}

function isPercentage(value: number | null): value is number {
  return value !== null && Number.isFinite(value) && value >= 0 && value <= 100;
}

function shouldReplacePhaseData(current: Prisma.JsonValue | null, incoming: Fight["phaseData"]): boolean {
  if (!incoming) return false;
  if (!current || typeof current !== "object" || Array.isArray(current)) return true;
  const currentTransitions = Array.isArray(current.transitions) ? current.transitions : [];
  const currentMaxPhase = phaseScore(currentTransitions);
  const incomingMaxPhase = phaseScore(incoming.transitions);
  if (incomingMaxPhase !== currentMaxPhase) return incomingMaxPhase > currentMaxPhase;
  return incoming.transitions.length > currentTransitions.length;
}

function phaseScore(transitions: unknown[]): number {
  let max = 0;
  for (const transition of transitions) {
    if (!transition || typeof transition !== "object" || Array.isArray(transition)) continue;
    const phaseId = (transition as { phaseId?: unknown }).phaseId;
    if (typeof phaseId === "number") max = Math.max(max, phaseId);
  }
  return max;
}

async function updateSummary(tx: Prisma.TransactionClient, progressId: bigint) {
  const where = { progressId };
  const aggregate = await tx.raidBossAttempt.aggregate({ where, _min: { bossPercent: true }, _count: true });
  const first = await tx.raidBossAttempt.findFirst({
    where: { ...where, kill: true },
    orderBy: [{ startedAt: "asc" }, { id: "asc" }],
  });
  const last =
    first &&
    (await tx.raidBossAttempt.findFirst({
      where: { ...where, kill: true },
      orderBy: [{ startedAt: "desc" }, { id: "desc" }],
    }));
  await tx.raidBossProgress.update({
    where: { id: progressId },
    data: {
      wclStatus: first ? "DEFEATED" : aggregate._count ? "PROGRESSING" : "NOT_STARTED",
      wclBestPercent: first ? 0 : aggregate._min.bossPercent,
      wclFirstKillAt: first ? new Date(first.startedAt.valueOf() + first.durationMs) : null,
      wclLastKillAt: last ? new Date(last.startedAt.valueOf() + last.durationMs) : null,
      wclUpdatedAt: new Date(),
    },
  });
}
