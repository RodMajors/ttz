import type { Server } from "node:http";
import { createBullBoard } from "@bull-board/api";
import { BullMQAdapter } from "@bull-board/api/bullMQAdapter";
import { ExpressAdapter } from "@bull-board/express";
import { parseEnv } from "@ttz/config";
import { PrismaClient } from "@ttz/database";
import { WarcraftLogsClient } from "@ttz/warcraft-logs";
import { Queue, Worker } from "bullmq";
import express from "express";
import IORedis from "ioredis";
import { runActivityAttendancePoll, runActivityMaintenance, syncGuildAttendanceForPlans } from "./activity-maintenance";
import { type PositioningMapSyncJob, runPositioningMapSync } from "./positioning-map-sync";
import { syncGuildRaidProgress } from "./raid-progress-sync";
import { matchVerifiedWclActor } from "./wcl-character-matching";

const redisUrl = process.env.REDIS_URL;
if (process.env.REDIS_ENABLED !== "true") {
  process.stdout.write("TTZ worker is disabled; set REDIS_ENABLED=true to start background jobs.\n");
  process.exit(0);
}
if (!redisUrl) throw new Error("REDIS_URL is required for the enabled worker");

const connection = new IORedis(redisUrl, { maxRetriesPerRequest: null });
const prisma = new PrismaClient();
const wcl = new WarcraftLogsClient(process.env.WCL_CLIENT_ID ?? "", process.env.WCL_CLIENT_SECRET ?? "");
const progressQueue = new Queue("ttz-raid-progress", { connection });
const importQueue = new Queue("ttz-wcl-import", { connection });
const activityMaintenanceQueue = new Queue("ttz-activity-maintenance", { connection });
const positioningMapQueue = new Queue("ttz-positioning-map-sync", { connection });
const env = parseEnv(process.env);
const targetedWclActivityId = process.env.TTZ_WCL_ACTIVITY_ID ? BigInt(process.env.TTZ_WCL_ACTIVITY_ID) : undefined;
const targetedWclPlanId = process.env.TTZ_WCL_PLAN_ID ? BigInt(process.env.TTZ_WCL_PLAN_ID) : undefined;
if (targetedWclActivityId && targetedWclPlanId) {
  throw new Error("Set only one of TTZ_WCL_ACTIVITY_ID or TTZ_WCL_PLAN_ID for a targeted worker run");
}

const worker = new Worker(
  "ttz-wcl-import",
  async (job) => {
    const reportId = BigInt(job.data.reportId as string);
    const report = await prisma.wclReport.findUnique({ where: { id: reportId } });
    if (!report) throw new Error("WCL report record was not found");
    await prisma.wclReport.update({ where: { id: reportId }, data: { status: 1, errorMessage: null } });
    try {
      const imported = await wcl.getReport(report.reportCode);
      const candidateCharacters = await prisma.character.findMany({
        where: { isRetired: 0, user: { isApproved: 1, status: 1 } },
        select: {
          id: true,
          userId: true,
          name: true,
          serverName: true,
          wclVerificationStatus: true,
        },
      });
      const previousActors = await prisma.wclReportActor.findMany({
        where: { reportId, matchedBy: { not: null } },
        select: { actorId: true, characterId: true, matchStatus: true },
      });
      const actors = imported.actors.map((actor) => {
        const previous = previousActors.find((entry) => entry.actorId === BigInt(actor.id));
        const matched = previous
          ? candidateCharacters.find((character) => character.id === previous.characterId)
          : matchVerifiedWclActor(actor, candidateCharacters);
        return {
          reportId,
          actorId: BigInt(actor.id),
          actorName: actor.name.slice(0, 64),
          realmName: actor.server?.slice(0, 64) ?? null,
          characterId: matched?.id ?? null,
          matchStatus: previous?.matchStatus ?? (matched ? 1 : 0),
          matchedAt: matched ? new Date() : null,
        };
      });
      const reportStartAt = new Date(imported.startTime);
      const reportEndAt = new Date(imported.endTime);
      await prisma.$transaction(async (transaction) => {
        for (const actor of actors) {
          await transaction.wclReportActor.createMany({ data: [actor], skipDuplicates: true });
          await transaction.wclReportActor.updateMany({
            where: { reportId, actorId: actor.actorId, matchedBy: null },
            data: {
              actorName: actor.actorName,
              realmName: actor.realmName,
              characterId: actor.characterId,
              matchStatus: actor.matchStatus,
              matchedAt: actor.matchedAt,
            },
          });
        }
        const savedActors = await transaction.wclReportActor.findMany({
          where: {
            reportId,
            actorId: { in: actors.map((actor) => actor.actorId) },
            matchStatus: 1,
            characterId: { not: null },
          },
          include: { character: { select: { id: true, userId: true } } },
        });
        const savedSuggestions = new Map(
          savedActors.flatMap((actor) =>
            actor.character ? [[actor.character.userId.toString(), actor.character.id] as const] : [],
          ),
        );
        if (savedSuggestions.size) {
          for (const [userId, characterId] of savedSuggestions) {
            const suggestion = { reportId, userId: BigInt(userId), characterId, status: 1 };
            await transaction.wclAttendanceSuggestion.createMany({ data: [suggestion], skipDuplicates: true });
            await transaction.wclAttendanceSuggestion.updateMany({
              where: { reportId, userId: suggestion.userId, appliedAt: null },
              data: { characterId: suggestion.characterId, status: suggestion.status },
            });
          }
        }
        await transaction.wclReport.update({
          where: { id: reportId },
          data: {
            status: 2,
            reportStartAt,
            reportEndAt,
            importedAt: new Date(),
            errorMessage: null,
            summaryJson: {
              title: imported.title,
              fightCount: imported.fights.length,
              killCount: imported.fights.filter((fight) => fight.kill).length,
              actorCount: imported.actors.length,
              matchedActorCount: actors.filter((actor) => actor.matchStatus === 1).length,
            },
          },
        });
      });
      try {
        await activityMaintenanceQueue.add(
          "refresh-activity-attendance-after-import",
          { activityId: report.activityId.toString() },
          {
            delay: 1000,
            attempts: 3,
            backoff: { type: "exponential", delay: 5000 },
            removeOnComplete: 20,
            removeOnFail: 100,
          },
        );
      } catch (error) {
        process.stderr.write(`Unable to queue post-import attendance refresh: ${String(error)}\n`);
      }
    } catch (error) {
      await prisma.wclReport.update({
        where: { id: reportId },
        data: {
          status: 3,
          errorMessage: error instanceof Error ? error.message.slice(0, 1000) : "WCL 导入失败",
        },
      });
      throw error;
    }
  },
  { connection, concurrency: 1 },
);

const progressWorker = new Worker(
  "ttz-raid-progress",
  async (job) => {
    const followUpJobIds: string[] = [];
    const plans = await syncGuildRaidProgress(
      prisma,
      wcl,
      env,
      job.data.planId ? BigInt(job.data.planId as string) : undefined,
      (progress) => job.updateProgress(progress),
    );
    if (job.data.planId) {
      const result = plans.find((plan) => plan.planId === job.data.planId);
      if (result?.hasMorePages) {
        followUpJobIds.push(
          await queueProgress("continue-guild-raid-progress", { planId: String(job.data.planId) }, 1000),
        );
      }
    } else {
      for (const plan of plans.filter((entry) => entry.hasMorePages)) {
        followUpJobIds.push(await queueProgress("continue-guild-raid-progress", { planId: plan.planId }, 1000));
      }
    }
    return { plans, followUpJobIds };
  },
  { connection, concurrency: 1, autorun: false },
);

const activityMaintenanceWorker = new Worker(
  "ttz-activity-maintenance",
  async (job) => {
    if (targetedWclPlanId) {
      if (String(job.data.planId ?? "") !== targetedWclPlanId.toString()) {
        return { skipped: true, reason: "targeted-wcl-plan-mode" };
      }
      const reportCount = await syncGuildAttendanceForPlans(prisma, wcl, env, new Date(), targetedWclPlanId);
      return { reportCount };
    }
    if (targetedWclActivityId) {
      if (String(job.data.activityId ?? "") !== targetedWclActivityId.toString()) {
        return { skipped: true, reason: "targeted-wcl-activity-mode" };
      }
      return runActivityAttendancePoll(prisma, wcl, env, targetedWclActivityId);
    }
    if (job.data.activityId) {
      return runActivityAttendancePoll(prisma, wcl, env, BigInt(job.data.activityId as string));
    }
    return runActivityMaintenance(prisma, wcl, env);
  },
  { connection, concurrency: 1 },
);

const positioningMapWorker = new Worker(
  "ttz-positioning-map-sync",
  async (job) =>
    runPositioningMapSync(prisma, job.data as PositioningMapSyncJob, (progress) => job.updateProgress(progress)),
  { connection, concurrency: 1 },
);

let bullBoardServer: Server | undefined;
if (process.env.BULL_BOARD_ENABLED === "true") {
  bullBoardServer = startBullBoard([progressQueue, importQueue, activityMaintenanceQueue, positioningMapQueue]);
}

if (!targetedWclActivityId && !targetedWclPlanId) {
  void startProgressWorker().catch((error: unknown) => {
    process.stderr.write(`Unable to start raid progress worker: ${String(error)}\n`);
    process.exitCode = 1;
    void shutdown();
  });
}

void startActivityMaintenanceWorker().catch((error: unknown) => {
  process.stderr.write(`Unable to start activity maintenance worker: ${String(error)}\n`);
  process.exitCode = 1;
  void shutdown();
});

async function startProgressWorker() {
  await progressQueue.setGlobalConcurrency(1);
  await progressQueue.add(
    "sync-guild-raid-progress",
    {},
    {
      jobId: "sync-guild-raid-progress-repeat",
      repeat: { every: 30 * 60_000, immediately: true },
      attempts: 3,
      backoff: { type: "exponential", delay: 5000 },
      removeOnComplete: 20,
      removeOnFail: 100,
    },
  );
  await progressWorker.run();
}

async function startActivityMaintenanceWorker() {
  if (targetedWclPlanId) {
    await activityMaintenanceQueue.add(
      "targeted-wcl-plan-attendance-poll",
      { planId: targetedWclPlanId.toString() },
      {
        jobId: `targeted-wcl-plan-attendance-${targetedWclPlanId}-${Date.now()}`,
        attempts: 3,
        backoff: { type: "exponential", delay: 5000 },
        removeOnComplete: 20,
        removeOnFail: 100,
      },
    );
    process.stdout.write(`Worker running targeted WCL attendance history poll for plan ${targetedWclPlanId}.\n`);
    return;
  }
  if (targetedWclActivityId) {
    await activityMaintenanceQueue.add(
      "targeted-wcl-activity-attendance-poll",
      { activityId: targetedWclActivityId.toString() },
      {
        jobId: `targeted-wcl-activity-attendance-${targetedWclActivityId}-${Date.now()}`,
        attempts: 3,
        backoff: { type: "exponential", delay: 5000 },
        removeOnComplete: 20,
        removeOnFail: 100,
      },
    );
    process.stdout.write(`Worker running targeted WCL attendance integration for activity ${targetedWclActivityId}.\n`);
    return;
  }
  await activityMaintenanceQueue.add(
    "maintain-activity-lifecycle-and-attendance",
    {},
    {
      jobId: "maintain-activity-lifecycle-and-attendance-repeat",
      repeat: { every: 5 * 60_000, immediately: true },
      attempts: 3,
      backoff: { type: "exponential", delay: 5000 },
      removeOnComplete: 20,
      removeOnFail: 100,
    },
  );
}

async function queueProgress(jobName: string, data: { planId?: string }, delay = 0) {
  const jobId = `${jobName}-${data.planId ?? "all"}-${Date.now()}`;
  const job = await progressQueue.add(jobName, data, {
    jobId,
    delay,
    attempts: 3,
    backoff: { type: "exponential", delay: 5000 },
    removeOnComplete: 20,
    removeOnFail: 100,
  });
  return String(job.id);
}

progressWorker.on("failed", (job, error) => {
  process.stderr.write(`raid-progress-sync-failed job=${String(job?.id)} error=${error.message}\n`);
});

activityMaintenanceWorker.on("failed", (job, error) => {
  process.stderr.write(`activity-maintenance-failed job=${String(job?.id)} error=${error.message}\n`);
});

positioningMapWorker.on("failed", (job, error) => {
  process.stderr.write(`positioning-map-sync-failed job=${String(job?.id)} error=${error.message}\n`);
});

worker.on("failed", (job, error) => {
  process.stderr.write(`${JSON.stringify({ event: "wcl-import-failed", jobId: job?.id, message: error.message })}\n`);
});

async function shutdown() {
  await worker.close();
  await progressWorker.close();
  await activityMaintenanceWorker.close();
  await positioningMapWorker.close();
  await progressQueue.close();
  await importQueue.close();
  await activityMaintenanceQueue.close();
  await positioningMapQueue.close();
  await new Promise<void>((resolve, reject) => {
    if (!bullBoardServer) return resolve();
    bullBoardServer.close((error) => (error ? reject(error) : resolve()));
  });
  await connection.quit();
  await prisma.$disconnect();
}

process.on("SIGINT", () => void shutdown());
process.on("SIGTERM", () => void shutdown());

function startBullBoard(queues: Queue[]) {
  const username = process.env.BULL_BOARD_USER?.trim();
  const password = process.env.BULL_BOARD_PASSWORD?.trim();
  if (!username || !password)
    throw new Error("BULL_BOARD_ENABLED=true 时必须配置 BULL_BOARD_USER 和 BULL_BOARD_PASSWORD");
  const host = process.env.BULL_BOARD_HOST?.trim() || "127.0.0.1";
  const port = Number(process.env.BULL_BOARD_PORT || 3002);
  if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error("BULL_BOARD_PORT 不合法");

  const adapter = new ExpressAdapter();
  adapter.setBasePath("/bull-board");
  createBullBoard({ queues: queues.map((queue) => new BullMQAdapter(queue)), serverAdapter: adapter });
  const app = express();
  app.use("/bull-board", (request, response, next) => {
    const authorization = request.headers.authorization;
    if (!authorization?.startsWith("Basic ")) {
      response.setHeader("WWW-Authenticate", 'Basic realm="TTZ Bull Board"');
      response.status(401).send("Authentication required");
      return;
    }
    const credentials = Buffer.from(authorization.slice(6), "base64").toString("utf8");
    const separator = credentials.indexOf(":");
    const providedUser = separator < 0 ? credentials : credentials.slice(0, separator);
    const providedPassword = separator < 0 ? "" : credentials.slice(separator + 1);
    if (providedUser !== username || providedPassword !== password) {
      response.status(403).send("Forbidden");
      return;
    }
    next();
  });
  app.use("/bull-board", adapter.getRouter());
  const server = app.listen(port, host, () =>
    process.stdout.write(`Bull Board listening at http://${host}:${port}/bull-board\n`),
  );
  return server;
}
