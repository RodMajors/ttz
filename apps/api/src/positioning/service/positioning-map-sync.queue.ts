import { Inject, Injectable, type OnModuleDestroy, ServiceUnavailableException } from "@nestjs/common";
import { Queue } from "bullmq";
import IORedis from "ioredis";
import { PrismaService } from "../../database/prisma.service";

type PreviewJobData = { mode: "PREVIEW"; runId: string; sourceId: string };
type ApplyJobData = { mode: "APPLY"; runId: string; sourceId: string; assetIds: string[] };

/** 将站位底图目录预览和 COS 应用操作提交到独立 BullMQ 队列。 */
@Injectable()
export class PositioningMapSyncQueue implements OnModuleDestroy {
  private connection?: IORedis;
  private queue?: Queue;

  constructor(@Inject(PrismaService) private readonly prisma: PrismaService) {}

  async enqueuePreview(sourceId: bigint, requestedBy: bigint) {
    const source = await this.prisma.positioningMapSource.findUnique({ where: { raidId: sourceId } });
    if (!source?.enabled)
      throw new ServiceUnavailableException({
        code: "POSITIONING_MAP_SOURCE_DISABLED",
        message: "该团本的地图来源未配置或已停用",
      });
    const run = await this.prisma.positioningMapSyncRun.create({
      data: { sourceId, requestedBy, mode: "PREVIEW", status: "QUEUED" },
    });
    const job = await this.getQueue().add(
      "preview-raidplan-maps",
      { mode: "PREVIEW", runId: run.id.toString(), sourceId: sourceId.toString() } satisfies PreviewJobData,
      {
        jobId: `positioning-map-preview-${sourceId}-${run.id}`,
        attempts: 3,
        backoff: { type: "exponential", delay: 5000 },
        removeOnComplete: 20,
        removeOnFail: 100,
      },
    );
    await this.prisma.positioningMapSyncRun.update({ where: { id: run.id }, data: { jobId: String(job.id) } });
    return { jobId: String(job.id), runId: run.id.toString() };
  }

  async enqueueApply(previewRunId: bigint, assetIds: bigint[], requestedBy: bigint) {
    const preview = await this.prisma.positioningMapSyncRun.findUnique({ where: { id: previewRunId } });
    if (!preview || preview.mode !== "PREVIEW")
      throw new ServiceUnavailableException({ code: "POSITIONING_MAP_RUN_NOT_FOUND", message: "地图预览运行不存在" });
    const run = await this.prisma.positioningMapSyncRun.create({
      data: {
        sourceId: preview.sourceId,
        requestedBy,
        mode: "APPLY",
        status: "QUEUED",
        summary: { previewRunId: previewRunId.toString(), assetCount: assetIds.length },
      },
    });
    const job = await this.getQueue().add(
      "apply-raidplan-maps",
      {
        mode: "APPLY",
        runId: run.id.toString(),
        sourceId: preview.sourceId.toString(),
        assetIds: assetIds.map(String),
      } satisfies ApplyJobData,
      {
        jobId: `positioning-map-apply-${run.id}`,
        attempts: 3,
        backoff: { type: "exponential", delay: 5000 },
        removeOnComplete: 20,
        removeOnFail: 100,
      },
    );
    await this.prisma.positioningMapSyncRun.update({ where: { id: run.id }, data: { jobId: String(job.id) } });
    return { jobId: String(job.id), runId: run.id.toString() };
  }

  async getStatus(jobId: string) {
    const job = await this.getQueue().getJob(jobId);
    if (!job) return { jobId, state: "missing", progress: null, result: null, failedReason: null };
    const state = await job.getState();
    return {
      jobId,
      state,
      progress: job.progress ?? null,
      result: state === "completed" ? job.returnvalue : null,
      failedReason: job.failedReason || null,
    };
  }

  async onModuleDestroy() {
    await this.queue?.close();
    await this.connection?.quit();
  }

  private getQueue() {
    if (!this.queue) {
      if (process.env.REDIS_ENABLED !== "true" || !process.env.REDIS_URL)
        throw new ServiceUnavailableException({ code: "POSITIONING_MAP_QUEUE_DISABLED", message: "后台队列尚未启用" });
      this.connection = new IORedis(process.env.REDIS_URL, { maxRetriesPerRequest: null, lazyConnect: true });
      this.queue = new Queue("ttz-positioning-map-sync", { connection: this.connection });
    }
    return this.queue;
  }
}

export type PositioningMapSyncJobData = PreviewJobData | ApplyJobData;
