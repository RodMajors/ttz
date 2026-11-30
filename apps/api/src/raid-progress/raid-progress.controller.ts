import { Body, Controller, Get, Inject, Param, Patch, Post, Put } from "@nestjs/common";
import {
  ApiBadRequestResponse,
  ApiBearerAuth,
  ApiBody,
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
  activitySnapshotSaveResultSchema,
  activityStrategyAssignmentsSchema,
  activityStrategyPositioningSaveSchema,
  activityTacticSnapshotListSchema,
  bossStrategyCreateResultSchema,
  bossStrategyCreateSchema,
  bossStrategyDefaultResultSchema,
  bossStrategyManagementListSchema,
  bossStrategyStatusResultSchema,
  bossStrategyUpdateResultSchema,
  bossStrategyUpdateSchema,
  bossStrategyVersionCreateResultSchema,
  bossStrategyVersionPublishResultSchema,
  gameSpellInputSchema,
  gameSpellSchema,
  gameSpellStatusResultSchema,
  gameSpellStatusSchema,
  idSchema,
  publishedRaidStrategySchema,
  raidBossAttemptListSchema,
  raidBossBestPullGraphSchema,
  raidCatalogSchema,
  raidEpicTimelineSchema,
  raidProgressPlanListSchema,
  raidProgressSyncEnqueueResultSchema,
  raidProgressSyncStatusSchema,
  strategyActivitySaveSchema,
  strategyPresetSaveSchema,
  strategyTaskCatalogSchema,
  strategyTaskTypeCreateResultSchema,
  strategyTaskTypeInputSchema,
  strategyVersionDtoSchema,
  strategyVersionPublishSchema,
} from "@ttz/contracts";
import { CurrentUser, MinPrivilege, Public } from "../auth/auth.decorators";
import type { AuthUser } from "../auth/auth.types";
import { API_ERROR_ENVELOPE, apiSuccessResponse, toOpenApiSchema } from "../common/openapi";
import { ZodValidationPipe } from "../common/zod-validation.pipe";
import { RaidProgressQueue } from "./raid-progress.queue";
import { RaidProgressService } from "./raid-progress.service";

@Controller("raid-progress")
@ApiTags("团本进度与战术")
@ApiBadRequestResponse({ schema: API_ERROR_ENVELOPE, description: "请求参数或战术内容无效" })
@ApiUnauthorizedResponse({ schema: API_ERROR_ENVELOPE, description: "会话不存在、过期或已撤销" })
@ApiForbiddenResponse({ schema: API_ERROR_ENVELOPE, description: "当前用户无权执行此操作" })
@ApiNotFoundResponse({ schema: API_ERROR_ENVELOPE, description: "团本、Boss、活动或战术不存在" })
@ApiConflictResponse({ schema: API_ERROR_ENVELOPE, description: "版本、状态或并发冲突" })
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

  @Get("task-catalog")
  @ApiBearerAuth("sessionBearer")
  @ApiCookieAuth("sessionCookie")
  @ApiOperation({ summary: "获取战术任务目录" })
  @apiSuccessResponse(200, toOpenApiSchema(strategyTaskCatalogSchema), "任务类型与技能目录")
  taskCatalog() {
    return this.service.getStrategyTaskCatalog();
  }

  @Post("task-types")
  @ApiBearerAuth("sessionBearer")
  @ApiCookieAuth("sessionCookie")
  @MinPrivilege(1)
  @ApiOperation({ summary: "创建战术任务类型" })
  @ApiBody({ schema: toOpenApiSchema(strategyTaskTypeInputSchema, "input") })
  @apiSuccessResponse(201, toOpenApiSchema(strategyTaskTypeCreateResultSchema), "新建任务类型")
  createTaskType(@Body(new ZodValidationPipe(strategyTaskTypeInputSchema)) body: { code: string; label: string }) {
    return this.service.createStrategyTaskType(body);
  }

  @Post("game-spells")
  @ApiBearerAuth("sessionBearer")
  @ApiCookieAuth("sessionCookie")
  @MinPrivilege(1)
  @ApiOperation({ summary: "添加游戏技能目录项" })
  @ApiBody({ schema: toOpenApiSchema(gameSpellInputSchema, "input") })
  @apiSuccessResponse(201, toOpenApiSchema(gameSpellSchema), "新建技能目录项")
  createGameSpell(
    @Body(new ZodValidationPipe(gameSpellInputSchema)) body: Parameters<RaidProgressService["createGameSpell"]>[0],
  ) {
    return this.service.createGameSpell(body);
  }

  @Patch("game-spells/:id")
  @ApiBearerAuth("sessionBearer")
  @ApiCookieAuth("sessionCookie")
  @MinPrivilege(1)
  @ApiOperation({ summary: "更新游戏技能目录项" })
  @ApiParam({ name: "id", description: "技能目录项 ID" })
  @ApiBody({ schema: toOpenApiSchema(gameSpellInputSchema, "input") })
  @apiSuccessResponse(200, toOpenApiSchema(gameSpellSchema), "更新后的技能目录项")
  updateGameSpell(
    @Param("id", new ZodValidationPipe(idSchema)) id: string,
    @Body(new ZodValidationPipe(gameSpellInputSchema)) body: Parameters<RaidProgressService["updateGameSpell"]>[1],
  ) {
    return this.service.updateGameSpell(Number(id), body);
  }

  @Patch("game-spells/:id/status")
  @ApiBearerAuth("sessionBearer")
  @ApiCookieAuth("sessionCookie")
  @MinPrivilege(1)
  @ApiOperation({ summary: "启用或停用游戏技能目录项" })
  @ApiParam({ name: "id", description: "技能目录项 ID" })
  @ApiBody({ schema: toOpenApiSchema(gameSpellStatusSchema, "input") })
  @apiSuccessResponse(200, toOpenApiSchema(gameSpellStatusResultSchema), "技能启用状态")
  setGameSpellStatus(
    @Param("id", new ZodValidationPipe(idSchema)) id: string,
    @Body(new ZodValidationPipe(gameSpellStatusSchema)) body: { isActive: boolean },
  ) {
    return this.service.setGameSpellActive(Number(id), body.isActive);
  }

  @Get("strategies/manage")
  @ApiBearerAuth("sessionBearer")
  @ApiCookieAuth("sessionCookie")
  @MinPrivilege(1)
  @ApiOperation({ summary: "查询战术方案管理列表" })
  @apiSuccessResponse(200, toOpenApiSchema(bossStrategyManagementListSchema), "按团本与 Boss 汇总的战术方案及版本")
  manageStrategies() {
    return this.service.listStrategiesForManagement();
  }

  @Get("raids/:id/strategies")
  @ApiBearerAuth("sessionBearer")
  @ApiCookieAuth("sessionCookie")
  @ApiOperation({ summary: "列出团本内已发布战术" })
  @ApiParam({ name: "id", description: "团本 ID" })
  @apiSuccessResponse(200, toOpenApiSchema(publishedRaidStrategySchema), "团本内有已发布版本的战术方案")
  strategies(@Param("id", new ZodValidationPipe(idSchema)) id: string) {
    return this.service.getPublishedStrategies(BigInt(id));
  }

  @Get("activities/:id/snapshots")
  @ApiBearerAuth("sessionBearer")
  @ApiCookieAuth("sessionCookie")
  @ApiOperation({ summary: "获取活动战术快照" })
  @ApiParam({ name: "id", description: "活动 ID" })
  @apiSuccessResponse(200, toOpenApiSchema(activityTacticSnapshotListSchema), "各 Boss 的战术快照、任务与人员分配")
  snapshots(@Param("id", new ZodValidationPipe(idSchema)) id: string, @CurrentUser() user: AuthUser) {
    return this.service.listSnapshots(BigInt(id), user);
  }

  @Put("activities/:activityId/snapshots/:snapshotId/positioning")
  @ApiBearerAuth("sessionBearer")
  @ApiCookieAuth("sessionCookie")
  @ApiOperation({ summary: "保存活动快照站位画板" })
  @ApiParam({ name: "activityId", description: "活动 ID" })
  @ApiParam({ name: "snapshotId", description: "战术快照 ID" })
  @ApiBody({ schema: toOpenApiSchema(activityStrategyPositioningSaveSchema, "input") })
  @apiSuccessResponse(200, toOpenApiSchema(activitySnapshotSaveResultSchema), "已保存的站位画板修订号")
  saveSnapshotPositioning(
    @Param("activityId", new ZodValidationPipe(idSchema)) activityId: string,
    @Param("snapshotId", new ZodValidationPipe(idSchema)) snapshotId: string,
    @Body(new ZodValidationPipe(activityStrategyPositioningSaveSchema)) body: Parameters<
      RaidProgressService["saveSnapshotPositioning"]
    >[2],
    @CurrentUser() user: AuthUser,
  ) {
    return this.service.saveSnapshotPositioning(BigInt(activityId), BigInt(snapshotId), body, user);
  }

  @Put("activities/:activityId/snapshots/:snapshotId/tactics")
  @ApiBearerAuth("sessionBearer")
  @ApiCookieAuth("sessionCookie")
  @ApiOperation({ summary: "保存活动战术快照内容" })
  @ApiParam({ name: "activityId", description: "活动 ID" })
  @ApiParam({ name: "snapshotId", description: "战术快照 ID" })
  @ApiBody({ schema: toOpenApiSchema(strategyActivitySaveSchema, "input") })
  @apiSuccessResponse(200, toOpenApiSchema(activitySnapshotSaveResultSchema), "已保存的战术内容修订号")
  saveActivityTactics(
    @Param("activityId", new ZodValidationPipe(idSchema)) activityId: string,
    @Param("snapshotId", new ZodValidationPipe(idSchema)) snapshotId: string,
    @Body(new ZodValidationPipe(strategyActivitySaveSchema)) body: Parameters<
      RaidProgressService["saveActivityTactics"]
    >[2],
    @CurrentUser() user: AuthUser,
  ) {
    return this.service.saveActivityTactics(BigInt(activityId), BigInt(snapshotId), body, user);
  }

  @Put("activities/:activityId/snapshots/:snapshotId/assignments")
  @ApiBearerAuth("sessionBearer")
  @ApiCookieAuth("sessionCookie")
  @ApiOperation({ summary: "保存活动战术人员分配" })
  @ApiParam({ name: "activityId", description: "活动 ID" })
  @ApiParam({ name: "snapshotId", description: "战术快照 ID" })
  @ApiBody({ schema: toOpenApiSchema(activityStrategyAssignmentsSchema, "input") })
  @apiSuccessResponse(200, toOpenApiSchema(activitySnapshotSaveResultSchema), "已保存的人员分配修订号")
  saveSnapshotAssignments(
    @Param("activityId", new ZodValidationPipe(idSchema)) activityId: string,
    @Param("snapshotId", new ZodValidationPipe(idSchema)) snapshotId: string,
    @Body(new ZodValidationPipe(activityStrategyAssignmentsSchema)) body: Parameters<
      RaidProgressService["saveSnapshotAssignments"]
    >[2],
    @CurrentUser() user: AuthUser,
  ) {
    return this.service.saveSnapshotAssignments(BigInt(activityId), BigInt(snapshotId), body, user);
  }

  @Get("strategy-versions/:id")
  @ApiBearerAuth("sessionBearer")
  @ApiCookieAuth("sessionCookie")
  @ApiOperation({ summary: "获取战术方案版本内容" })
  @ApiParam({ name: "id", description: "战术版本 ID" })
  @apiSuccessResponse(200, toOpenApiSchema(strategyVersionDtoSchema), "战术版本完整内容")
  strategyVersion(@Param("id", new ZodValidationPipe(idSchema)) id: string, @CurrentUser() user: AuthUser) {
    return this.service.getStrategyVersion(BigInt(id), user.privilege >= 1);
  }

  @Post("strategies")
  @ApiBearerAuth("sessionBearer")
  @ApiCookieAuth("sessionCookie")
  @MinPrivilege(1)
  @ApiOperation({ summary: "创建 Boss 战术方案" })
  @ApiBody({ schema: toOpenApiSchema(bossStrategyCreateSchema, "input") })
  @apiSuccessResponse(201, toOpenApiSchema(bossStrategyCreateResultSchema), "新战术方案与首个草稿版本")
  createStrategy(
    @CurrentUser() user: AuthUser,
    @Body(new ZodValidationPipe(bossStrategyCreateSchema)) body: Parameters<RaidProgressService["createStrategy"]>[0],
  ) {
    return this.service.createStrategy(body, user.id);
  }

  @Patch("strategies/:id")
  @ApiBearerAuth("sessionBearer")
  @ApiCookieAuth("sessionCookie")
  @MinPrivilege(1)
  @ApiOperation({ summary: "更新 Boss 战术方案" })
  @ApiParam({ name: "id", description: "战术方案 ID" })
  @ApiBody({ schema: toOpenApiSchema(bossStrategyUpdateSchema, "input") })
  @apiSuccessResponse(200, toOpenApiSchema(bossStrategyUpdateResultSchema), "更新后的战术方案")
  updateStrategy(
    @Param("id", new ZodValidationPipe(idSchema)) id: string,
    @Body(new ZodValidationPipe(bossStrategyUpdateSchema)) body: Parameters<RaidProgressService["updateStrategy"]>[1],
  ) {
    return this.service.updateStrategy(BigInt(id), body);
  }

  @Post("strategies/:id/default")
  @ApiBearerAuth("sessionBearer")
  @ApiCookieAuth("sessionCookie")
  @MinPrivilege(1)
  @ApiOperation({ summary: "将战术方案设为 Boss 默认方案" })
  @ApiParam({ name: "id", description: "战术方案 ID" })
  @apiSuccessResponse(201, toOpenApiSchema(bossStrategyDefaultResultSchema), "Boss 当前默认战术方案")
  setDefaultStrategy(@Param("id", new ZodValidationPipe(idSchema)) id: string) {
    return this.service.setDefaultStrategy(BigInt(id));
  }

  @Post("strategies/:id/archive")
  @ApiBearerAuth("sessionBearer")
  @ApiCookieAuth("sessionCookie")
  @MinPrivilege(1)
  @ApiOperation({ summary: "归档战术方案" })
  @ApiParam({ name: "id", description: "战术方案 ID" })
  @apiSuccessResponse(201, toOpenApiSchema(bossStrategyStatusResultSchema), "归档后的方案状态")
  archiveStrategy(@Param("id", new ZodValidationPipe(idSchema)) id: string) {
    return this.service.setStrategyArchived(BigInt(id), true);
  }

  @Post("strategies/:id/restore")
  @ApiBearerAuth("sessionBearer")
  @ApiCookieAuth("sessionCookie")
  @MinPrivilege(1)
  @ApiOperation({ summary: "恢复已归档战术方案" })
  @ApiParam({ name: "id", description: "战术方案 ID" })
  @apiSuccessResponse(201, toOpenApiSchema(bossStrategyStatusResultSchema), "恢复后的方案状态")
  restoreStrategy(@Param("id", new ZodValidationPipe(idSchema)) id: string) {
    return this.service.setStrategyArchived(BigInt(id), false);
  }

  @Post("strategies/:id/versions")
  @ApiBearerAuth("sessionBearer")
  @ApiCookieAuth("sessionCookie")
  @MinPrivilege(1)
  @ApiOperation({ summary: "从战术方案创建新版本" })
  @ApiParam({ name: "id", description: "战术方案 ID" })
  @apiSuccessResponse(201, toOpenApiSchema(bossStrategyVersionCreateResultSchema), "新建草稿版本")
  createVersion(@Param("id", new ZodValidationPipe(idSchema)) id: string, @CurrentUser() user: AuthUser) {
    return this.service.createVersion(BigInt(id), user.id);
  }

  @Put("strategy-versions/:id")
  @ApiBearerAuth("sessionBearer")
  @ApiCookieAuth("sessionCookie")
  @MinPrivilege(1)
  @ApiOperation({ summary: "保存战术方案草稿版本" })
  @ApiParam({ name: "id", description: "战术版本 ID" })
  @ApiBody({ schema: toOpenApiSchema(strategyPresetSaveSchema, "input") })
  @apiSuccessResponse(200, toOpenApiSchema(strategyVersionDtoSchema), "保存后的草稿版本内容")
  saveVersion(
    @Param("id", new ZodValidationPipe(idSchema)) id: string,
    @Body(new ZodValidationPipe(strategyPresetSaveSchema)) body: Parameters<RaidProgressService["savePreset"]>[1],
  ) {
    return this.service.savePreset(BigInt(id), body);
  }

  @Post("strategy-versions/:id/publish")
  @ApiBearerAuth("sessionBearer")
  @ApiCookieAuth("sessionCookie")
  @MinPrivilege(1)
  @ApiOperation({ summary: "发布战术方案版本" })
  @ApiParam({ name: "id", description: "战术版本 ID" })
  @ApiBody({ schema: toOpenApiSchema(strategyVersionPublishSchema, "input") })
  @apiSuccessResponse(201, toOpenApiSchema(bossStrategyVersionPublishResultSchema), "已发布版本")
  publishVersion(
    @Param("id", new ZodValidationPipe(idSchema)) id: string,
    @CurrentUser() user: AuthUser,
    @Body(new ZodValidationPipe(strategyVersionPublishSchema)) body: { makeDefault?: boolean },
  ) {
    return this.service.publishVersion(BigInt(id), user.id, body.makeDefault ?? false);
  }
}
