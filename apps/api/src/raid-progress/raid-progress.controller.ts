import { Controller, Get, Inject, Param, Post } from "@nestjs/common";
import {
  ApiBadRequestResponse,
  ApiBearerAuth,
  ApiConflictResponse,
  ApiCookieAuth,
  ApiForbiddenResponse,
  ApiNotFoundResponse,
  ApiOperation,
  ApiParam,
  ApiTags,
  ApiUnauthorizedResponse,
} from "@nestjs/swagger";
import {
  gameVersionSchema,
  idSchema,
  raidBossAttemptListSchema,
  raidBossBestPullGraphSchema,
  raidCatalogSchema,
  raidEpicTimelineSchema,
  raidProgressPlanListSchema,
  raidProgressSyncEnqueueResultSchema,
  raidProgressSyncStatusSchema,
} from "@ttz/contracts";
import { MinPrivilege, Public } from "../auth/auth.decorators";
import { API_ERROR_ENVELOPE, apiSuccessResponse, toOpenApiSchema } from "../common/openapi";
import { ZodValidationPipe } from "../common/zod-validation.pipe";
import { RaidProgressQueue } from "./raid-progress.queue";
import { RaidProgressService } from "./raid-progress.service";

@Controller("raid-progress")
@ApiTags("团本进度与 WCL 同步")
@ApiBadRequestResponse({ schema: API_ERROR_ENVELOPE, description: "请求参数无效" })
@ApiUnauthorizedResponse({ schema: API_ERROR_ENVELOPE, description: "会话不存在、过期或已撤销" })
@ApiForbiddenResponse({ schema: API_ERROR_ENVELOPE, description: "当前用户无权执行此操作" })
@ApiNotFoundResponse({ schema: API_ERROR_ENVELOPE, description: "团本、Boss 或进度记录不存在" })
@ApiConflictResponse({ schema: API_ERROR_ENVELOPE, description: "进度状态、覆盖或并发冲突" })
export class RaidProgressController {
  constructor(
    @Inject(RaidProgressService) private readonly service: RaidProgressService,
    @Inject(RaidProgressQueue) private readonly queue: RaidProgressQueue,
  ) {}

  @Get("epic-timeline")
  @Public()
  @ApiOperation({ summary: "获取当前史诗开荒时间轴", description: "公开接口，返回最新启用进度计划的 Boss 进度。" })
  @apiSuccessResponse(200, toOpenApiSchema(raidEpicTimelineSchema), "史诗进度时间轴")
  epicTimeline() {
    return this.service.getEpicTimeline();
  }

  @Get("plans")
  @ApiBearerAuth("sessionBearer")
  @ApiCookieAuth("sessionCookie")
  @ApiOperation({ summary: "列出团本进度计划" })
  @apiSuccessResponse(200, toOpenApiSchema(raidProgressPlanListSchema), "进度计划及 Boss 进度")
  plans() {
    return this.service.listPlans();
  }

  @Get("catalog")
  @ApiBearerAuth("sessionBearer")
  @ApiCookieAuth("sessionCookie")
  @ApiOperation({ summary: "获取团本与 Boss 目录" })
  @apiSuccessResponse(200, toOpenApiSchema(raidCatalogSchema), "团本目录")
  catalog() {
    return this.service.listCatalog();
  }

  @Get("game-version")
  @Public()
  @ApiOperation({ summary: "获取当前游戏版本" })
  @apiSuccessResponse(200, toOpenApiSchema(gameVersionSchema.nullable()), "当前资料片、赛季、补丁和 Wowdata build")
  gameVersion() {
    return this.service.getCurrentGameVersion();
  }

  @Post("sync")
  @ApiBearerAuth("sessionBearer")
  @ApiCookieAuth("sessionCookie")
  @MinPrivilege(1)
  @ApiOperation({ summary: "提交 Warcraft Logs 进度同步任务", description: "需要管理员权限；同步在后台队列中运行。" })
  @apiSuccessResponse(201, toOpenApiSchema(raidProgressSyncEnqueueResultSchema), "当前任务与排队的后续任务 ID")
  sync() {
    return this.queue.enqueue();
  }

  @Get("sync/:jobId")
  @ApiBearerAuth("sessionBearer")
  @ApiCookieAuth("sessionCookie")
  @MinPrivilege(1)
  @ApiOperation({ summary: "查询进度同步任务状态" })
  @ApiParam({ name: "jobId", description: "队列任务 ID" })
  @apiSuccessResponse(200, toOpenApiSchema(raidProgressSyncStatusSchema), "后台同步状态与结果")
  syncStatus(@Param("jobId") jobId: string) {
    return this.queue.getSyncStatus(jobId);
  }

  @Get("plans/:planId/bosses/:bossId/best-attempt-metrics")
  @ApiBearerAuth("sessionBearer")
  @ApiCookieAuth("sessionCookie")
  @ApiOperation({ summary: "查询 Boss 最佳尝试指标" })
  @ApiParam({ name: "planId", description: "进度计划 ID" })
  @ApiParam({ name: "bossId", description: "Boss ID" })
  @apiSuccessResponse(
    200,
    toOpenApiSchema(raidBossBestPullGraphSchema.nullable()),
    "最佳尝试战斗指标及曲线；无可用报告时返回 null",
  )
  bestAttemptMetrics(
    @Param("planId", new ZodValidationPipe(idSchema)) planId: string,
    @Param("bossId", new ZodValidationPipe(idSchema)) bossId: string,
  ) {
    return this.service.getBestAttemptMetrics(BigInt(planId), BigInt(bossId));
  }

  @Get("plans/:planId/bosses/:bossId/attempts")
  @ApiBearerAuth("sessionBearer")
  @ApiCookieAuth("sessionCookie")
  @ApiOperation({ summary: "查询 Boss 的开荒尝试记录" })
  @ApiParam({ name: "planId", description: "进度计划 ID" })
  @ApiParam({ name: "bossId", description: "Boss ID" })
  @apiSuccessResponse(200, toOpenApiSchema(raidBossAttemptListSchema), "Boss 尝试列表")
  attempts(
    @Param("planId", new ZodValidationPipe(idSchema)) planId: string,
    @Param("bossId", new ZodValidationPipe(idSchema)) bossId: string,
  ) {
    return this.service.getBossAttempts(BigInt(planId), BigInt(bossId));
  }
}
