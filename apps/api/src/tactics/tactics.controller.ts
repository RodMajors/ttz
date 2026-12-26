import {
  BadRequestException,
  Body,
  Controller,
  Delete,
  Get,
  Inject,
  Param,
  Patch,
  Post,
  Put,
  Query,
  UploadedFile,
  UseInterceptors,
} from "@nestjs/common";
import { FileInterceptor } from "@nestjs/platform-express";
import {
  ApiBadRequestResponse,
  ApiBearerAuth,
  ApiBody,
  ApiConflictResponse,
  ApiConsumes,
  ApiCookieAuth,
  ApiForbiddenResponse,
  ApiNotFoundResponse,
  ApiOperation,
  ApiParam,
  ApiQuery,
  ApiTags,
  ApiUnauthorizedResponse,
} from "@nestjs/swagger";
import {
  type ActivityBossNoteDraftDeleteInput,
  activityBossNoteCommitResultSchema,
  activityBossNoteCommitSchema,
  activityBossNoteDraftDeleteResultSchema,
  activityBossNoteDraftDeleteSchema,
  activityBossNoteDraftSaveResultSchema,
  activityBossNoteDraftSaveSchema,
  activityBossNoteImageUploadResultSchema,
  activityTacticExecutionSaveSchema,
  activityTacticTargetListSchema,
  type BossMechanicSearchQuery,
  type BossStrategyDefaultInput,
  type BossStrategyStatusInput,
  bossMechanicSearchQuerySchema,
  bossMechanicSearchResultSchema,
  bossMechanicTreeSchema,
  bossStrategiesByRaidSchema,
  bossStrategyCreateInputSchema,
  bossStrategyDefaultDtoSchema,
  bossStrategyDefaultInputSchema,
  bossStrategyDtoSchema,
  bossStrategyForBossSchema,
  bossStrategyItemArchivedDtoSchema,
  bossStrategyItemDtoSchema,
  bossStrategyItemInputSchema,
  bossStrategyManagementSchema,
  bossStrategyStatusDtoSchema,
  bossStrategyStatusInputSchema,
  bossStrategyUpdateInputSchema,
  type GameSpellSearchQuery,
  gameSpellSearchQuerySchema,
  gameSpellSearchResultSchema,
  idSchema,
  strategyTaskCatalogSchema,
} from "@ttz/contracts";
import {
  bossEncounterCreatureIdSchema,
  bossEncounterCreatureSchema,
  bossEncounterCreaturesSchema,
  positioningCreatureSourceSchema,
} from "@ttz/contracts/positioning";
import { CurrentUser, MinPrivilege } from "../auth/auth.decorators";
import type { AuthUser } from "../auth/auth.types";
import { API_ERROR_ENVELOPE, apiSuccessResponse, toOpenApiSchema } from "../common/openapi";
import { ZodValidationPipe } from "../common/zod-validation.pipe";
import type { ActivityNoteImageFile } from "./activity-note-image-storage.service";
import {
  type EncounterCreatureGifFile,
  EncounterCreatureGifStorageService,
} from "./encounter-creature-gif-storage.service";
import { TacticsService } from "./tactics.service";

/**
 * 暴露新版 Boss 预案、活动执行与笔记 API。
 *
 * @remarks 所有路由使用统一 session bearer/cookie 鉴权；请求与响应结构来自共享 contracts。
 * @since 2026-12-10
 */
@Controller("tactics")
@ApiTags("Boss 战术")
@ApiBearerAuth("sessionBearer")
@ApiCookieAuth("sessionCookie")
@ApiBadRequestResponse({ schema: API_ERROR_ENVELOPE, description: "请求参数或预案内容无效" })
@ApiUnauthorizedResponse({ schema: API_ERROR_ENVELOPE, description: "会话不存在、过期或已撤销" })
@ApiForbiddenResponse({ schema: API_ERROR_ENVELOPE, description: "当前用户无权执行管理操作" })
@ApiConflictResponse({ schema: API_ERROR_ENVELOPE, description: "预案引用、状态或并发冲突" })
@ApiNotFoundResponse({ schema: API_ERROR_ENVELOPE, description: "Boss 或战术不存在" })
export class TacticsController {
  constructor(
    @Inject(TacticsService) private readonly service: TacticsService,
    @Inject(EncounterCreatureGifStorageService) private readonly creatureGifStorage: EncounterCreatureGifStorageService,
  ) {}

  /** 管理员查询所有新模型预案。 */
  @Get("strategies/manage")
  @MinPrivilege(1)
  @ApiOperation({
    summary: "查询新版战术预案管理列表",
    description: "返回新版预案及内容项；历史版本已由受控迁移归档，不提供在线访问。",
  })
  @apiSuccessResponse(200, toOpenApiSchema(bossStrategyManagementSchema), "新版预案及团本 Boss 摘要")
  manageStrategies() {
    return this.service.listStrategiesForManagement();
  }

  /** 查询新版预案编辑器的分类与技能目录。 */
  @Get("task-catalog")
  @ApiOperation({ summary: "获取战术预案编辑目录" })
  @apiSuccessResponse(200, toOpenApiSchema(strategyTaskCatalogSchema), "任务类型与技能目录")
  taskCatalog() {
    return this.service.getTaskCatalog();
  }

  /** 一次查询团本范围内每个 Boss 的启用预案。 */
  @Get("raids/:raidId/strategies")
  @ApiOperation({ summary: "按团本批量查询 Boss 战术预案" })
  @ApiParam({ name: "raidId", description: "TTZ 团本主键" })
  @apiSuccessResponse(200, toOpenApiSchema(bossStrategiesByRaidSchema), "按 Boss 分组的启用预案")
  strategiesForRaid(@Param("raidId", new ZodValidationPipe(idSchema)) raidId: string) {
    return this.service.listStrategiesForRaid(BigInt(raidId));
  }

  /** 获取活动关联的新预案、本场执行配置与当前用户笔记草稿。 */
  @Get("activities/:activityId/execution")
  @ApiOperation({
    summary: "获取活动新版战术执行数据",
    description: "读取活动目标当前直接引用的预案定义、本场人员安排、正式笔记和当前用户私有草稿；不读取旧快照。",
  })
  @ApiParam({ name: "activityId", description: "活动主键" })
  @apiSuccessResponse(200, toOpenApiSchema(activityTacticTargetListSchema), "活动目标与当前预案执行数据")
  getActivityExecution(
    @Param("activityId", new ZodValidationPipe(idSchema)) activityId: string,
    @CurrentUser() viewer: AuthUser,
  ) {
    return this.service.getActivityExecution(BigInt(activityId), viewer);
  }

  /** 上传一张活动 Boss 笔记图片并返回可嵌入 TipTap 文档的 HTTPS 地址。 */
  @Post("activities/:activityId/targets/:targetId/note/images")
  @UseInterceptors(FileInterceptor("image", { limits: { fileSize: 5 * 1024 * 1024 } }))
  @ApiOperation({ summary: "上传活动 Boss 笔记图片", description: "multipart/form-data，单张图片最大 5 MiB。" })
  @ApiConsumes("multipart/form-data")
  @ApiParam({ name: "activityId", description: "活动主键" })
  @ApiParam({ name: "targetId", description: "活动 Boss 目标主键" })
  @ApiBody({
    schema: {
      type: "object",
      properties: { image: { type: "string", format: "binary" } },
      required: ["image"],
    },
  })
  @apiSuccessResponse(201, toOpenApiSchema(activityBossNoteImageUploadResultSchema), "COS 图片地址")
  uploadActivityNoteImage(
    @Param("activityId", new ZodValidationPipe(idSchema)) activityId: string,
    @Param("targetId", new ZodValidationPipe(idSchema)) targetId: string,
    @UploadedFile() file: ActivityNoteImageFile | undefined,
    @CurrentUser() editor: AuthUser,
  ) {
    if (!file) throw new BadRequestException("请选择要上传的笔记图片");
    return this.service.uploadActivityBossNoteImage(BigInt(activityId), BigInt(targetId), file, editor);
  }

  /** 保存单一活动任务的人员安排与时间参数。 */
  @Put("activities/:activityId/targets/:targetId/items/:itemId/execution")
  @ApiOperation({ summary: "保存活动战术任务执行安排" })
  @ApiParam({ name: "activityId", description: "活动主键" })
  @ApiParam({ name: "targetId", description: "活动 Boss 目标主键" })
  @ApiParam({ name: "itemId", description: "预案内容项主键" })
  @ApiBody({ schema: toOpenApiSchema(activityTacticExecutionSaveSchema, "input") })
  @ApiConflictResponse({ schema: API_ERROR_ENVELOPE, description: "活动状态、成员资格或乐观锁 revision 冲突" })
  @apiSuccessResponse(
    200,
    toOpenApiSchema(activityTacticTargetListSchema.element.shape.items.element.shape.execution),
    "更新后的执行配置",
  )
  saveActivityExecution(
    @Param("activityId", new ZodValidationPipe(idSchema)) activityId: string,
    @Param("targetId", new ZodValidationPipe(idSchema)) targetId: string,
    @Param("itemId", new ZodValidationPipe(idSchema)) itemId: string,
    @Body(new ZodValidationPipe(activityTacticExecutionSaveSchema)) body: Parameters<
      TacticsService["saveActivityTaskExecution"]
    >[3],
    @CurrentUser() editor: AuthUser,
  ) {
    return this.service.saveActivityTaskExecution(BigInt(activityId), BigInt(targetId), BigInt(itemId), body, editor);
  }

  /** 自动保存当前管理员自己的富文本笔记草稿。 */
  @Put("activities/:activityId/targets/:targetId/note/draft")
  @ApiOperation({ summary: "自动保存活动 Boss 笔记草稿" })
  @ApiParam({ name: "activityId", description: "活动主键" })
  @ApiParam({ name: "targetId", description: "活动 Boss 目标主键" })
  @ApiBody({ schema: toOpenApiSchema(activityBossNoteDraftSaveSchema, "input") })
  @ApiConflictResponse({ schema: API_ERROR_ENVELOPE, description: "正式笔记 revision 或当前用户草稿 revision 冲突" })
  @apiSuccessResponse(200, toOpenApiSchema(activityBossNoteDraftSaveResultSchema), "已保存的个人草稿 revision")
  saveActivityNoteDraft(
    @Param("activityId", new ZodValidationPipe(idSchema)) activityId: string,
    @Param("targetId", new ZodValidationPipe(idSchema)) targetId: string,
    @Body(new ZodValidationPipe(activityBossNoteDraftSaveSchema)) body: Parameters<
      TacticsService["saveActivityBossNoteDraft"]
    >[2],
    @CurrentUser() editor: AuthUser,
  ) {
    return this.service.saveActivityBossNoteDraft(BigInt(activityId), BigInt(targetId), body, editor);
  }

  /** 将自己的指定草稿 revision 提交为正式本场笔记。 */
  @Post("activities/:activityId/targets/:targetId/note/commit")
  @ApiOperation({ summary: "提交活动 Boss 正式笔记" })
  @ApiParam({ name: "activityId", description: "活动主键" })
  @ApiParam({ name: "targetId", description: "活动 Boss 目标主键" })
  @ApiBody({ schema: toOpenApiSchema(activityBossNoteCommitSchema, "input") })
  @ApiConflictResponse({ schema: API_ERROR_ENVELOPE, description: "正式笔记或草稿 revision 冲突" })
  @apiSuccessResponse(200, toOpenApiSchema(activityBossNoteCommitResultSchema), "正式笔记 revision")
  commitActivityNote(
    @Param("activityId", new ZodValidationPipe(idSchema)) activityId: string,
    @Param("targetId", new ZodValidationPipe(idSchema)) targetId: string,
    @Body(new ZodValidationPipe(activityBossNoteCommitSchema)) body: Parameters<
      TacticsService["commitActivityBossNote"]
    >[2],
    @CurrentUser() editor: AuthUser,
  ) {
    return this.service.commitActivityBossNote(BigInt(activityId), BigInt(targetId), body, editor);
  }

  /** 丢弃当前用户自己的自动草稿。 */
  @Delete("activities/:activityId/targets/:targetId/note/draft")
  @ApiOperation({ summary: "丢弃当前用户的活动 Boss 笔记草稿" })
  @ApiParam({ name: "activityId", description: "活动主键" })
  @ApiParam({ name: "targetId", description: "活动 Boss 目标主键" })
  @ApiBody({ schema: toOpenApiSchema(activityBossNoteDraftDeleteSchema, "input") })
  @apiSuccessResponse(200, toOpenApiSchema(activityBossNoteDraftDeleteResultSchema), "是否已删除个人草稿")
  deleteActivityNoteDraft(
    @Param("activityId", new ZodValidationPipe(idSchema)) activityId: string,
    @Param("targetId", new ZodValidationPipe(idSchema)) targetId: string,
    @Body(new ZodValidationPipe(activityBossNoteDraftDeleteSchema)) body: ActivityBossNoteDraftDeleteInput,
    @CurrentUser() editor: AuthUser,
  ) {
    return this.service.deleteActivityBossNoteDraft(BigInt(activityId), BigInt(targetId), body.draftRevision, editor);
  }

  /**
   * 查询 Boss 可用于活动选择的预案与统一内容项。
   *
   * @param bossId 路径中的 TTZ Boss 主键。
   * @returns 启用预案及未归档内容项。
   */
  @Get("bosses/:bossId/strategies")
  @ApiOperation({
    summary: "按 Boss 查询战术预案",
    description: "仅返回启用预案和未归档内容项；没有新模型数据时 items 为空。",
  })
  @ApiParam({ name: "bossId", description: "TTZ Boss 主键" })
  @apiSuccessResponse(200, toOpenApiSchema(bossStrategyForBossSchema), "Boss 战术预案及其内容项")
  strategiesForBoss(@Param("bossId", new ZodValidationPipe(idSchema)) bossId: string) {
    return this.service.listStrategiesForBoss(BigInt(bossId));
  }

  /** 管理员读取指定 Boss 的遭遇生物、模型 ID 和动画预览地址。 */
  @Get("bosses/:bossId/creatures")
  @MinPrivilege(1)
  @ApiOperation({ summary: "查询 Boss JournalEncounterSection.Type=1 生物模型资源" })
  @ApiParam({ name: "bossId", description: "TTZ Boss 主键" })
  @apiSuccessResponse(200, toOpenApiSchema(bossEncounterCreaturesSchema), "Boss 战斗生物与 GIF 管理信息")
  manageBossCreatures(@Param("bossId", new ZodValidationPipe(idSchema)) bossId: string) {
    return this.service.listBossCreaturesForManagement(BigInt(bossId));
  }

  /** 上传或替换指定 Boss 战斗生物的图片模型预览。 */
  @Post("bosses/:bossId/creatures/:source/:creatureId/gif")
  @MinPrivilege(1)
  @UseInterceptors(FileInterceptor("gif", { limits: { fileSize: 32 * 1024 * 1024 } }))
  @ApiOperation({ summary: "上传 Boss Type=1 生物章节图片模型" })
  @ApiConsumes("multipart/form-data")
  @ApiParam({ name: "bossId", description: "TTZ Boss 主键" })
  @ApiParam({ name: "source", description: "生物数据来源表", enum: ["CREATURE", "SECTION"] })
  @ApiParam({ name: "creatureId", description: "来源表中的生物主键" })
  @ApiBody({ schema: { type: "object", properties: { gif: { type: "string", format: "binary" } }, required: ["gif"] } })
  @apiSuccessResponse(201, toOpenApiSchema(bossEncounterCreatureSchema), "上传后的 Boss 战斗生物资源")
  async uploadBossCreatureGif(
    @Param("bossId", new ZodValidationPipe(idSchema)) bossId: string,
    @Param("source", new ZodValidationPipe(positioningCreatureSourceSchema)) source: "CREATURE" | "SECTION",
    @Param("creatureId", new ZodValidationPipe(bossEncounterCreatureIdSchema)) creatureId: number,
    @UploadedFile() file: EncounterCreatureGifFile | undefined,
  ) {
    if (!file) throw new BadRequestException("请选择 GIF、PNG、JPEG 或 WebP 图片");
    await this.service.requireBossEncounterCreature(BigInt(bossId), source, creatureId);
    const key = await this.creatureGifStorage.upload(source, creatureId, file);
    return this.service.setBossEncounterCreatureGif(BigInt(bossId), source, creatureId, key);
  }

  /** 解除动画资源关联；不会删除 COS 对象，避免破坏其他引用或缓存。 */
  @Delete("bosses/:bossId/creatures/:source/:creatureId/gif")
  @MinPrivilege(1)
  @ApiOperation({ summary: "清除 Boss 战斗生物 GIF 关联" })
  @ApiParam({ name: "bossId", description: "TTZ Boss 主键" })
  @ApiParam({ name: "source", description: "生物数据来源表", enum: ["CREATURE", "SECTION"] })
  @ApiParam({ name: "creatureId", description: "来源表中的生物主键" })
  @apiSuccessResponse(200, toOpenApiSchema(bossEncounterCreatureSchema), "已清除 GIF 关联的 Boss 战斗生物")
  removeBossCreatureGif(
    @Param("bossId", new ZodValidationPipe(idSchema)) bossId: string,
    @Param("source", new ZodValidationPipe(positioningCreatureSourceSchema)) source: "CREATURE" | "SECTION",
    @Param("creatureId", new ZodValidationPipe(bossEncounterCreatureIdSchema)) creatureId: number,
  ) {
    return this.service.setBossEncounterCreatureGif(BigInt(bossId), source, creatureId, null);
  }

  /** 创建指定 Boss 的预案。 */
  @Post("bosses/:bossId/strategies")
  @MinPrivilege(1)
  @ApiOperation({ summary: "创建 Boss 战术预案" })
  @ApiParam({ name: "bossId", description: "TTZ Boss 主键" })
  @ApiBody({ schema: toOpenApiSchema(bossStrategyCreateInputSchema, "input") })
  @apiSuccessResponse(201, toOpenApiSchema(bossStrategyDtoSchema), "新建预案")
  createStrategy(
    @Param("bossId", new ZodValidationPipe(idSchema)) bossId: string,
    @Body(new ZodValidationPipe(bossStrategyCreateInputSchema)) body: Parameters<TacticsService["createStrategy"]>[1],
    @CurrentUser() user: AuthUser,
  ) {
    return this.service.createStrategy(BigInt(bossId), body, user.id);
  }

  /** 修改预案的名称和描述。 */
  @Patch("strategies/:strategyId")
  @MinPrivilege(1)
  @ApiOperation({ summary: "更新战术预案名称或描述" })
  @ApiParam({ name: "strategyId", description: "战术预案主键" })
  @ApiBody({ schema: toOpenApiSchema(bossStrategyUpdateInputSchema, "input") })
  @apiSuccessResponse(
    200,
    toOpenApiSchema(bossStrategyDtoSchema.pick({ id: true, name: true, description: true })),
    "更新后的预案",
  )
  updateStrategy(
    @Param("strategyId", new ZodValidationPipe(idSchema)) strategyId: string,
    @Body(new ZodValidationPipe(bossStrategyUpdateInputSchema)) body: Parameters<TacticsService["updateStrategy"]>[1],
  ) {
    return this.service.updateStrategy(BigInt(strategyId), body);
  }

  /** 启用或归档预案。 */
  @Patch("strategies/:strategyId/status")
  @MinPrivilege(1)
  @ApiOperation({ summary: "启用或归档战术预案" })
  @ApiParam({ name: "strategyId", description: "战术预案主键" })
  @ApiBody({ schema: toOpenApiSchema(bossStrategyStatusInputSchema, "input") })
  @ApiConflictResponse({ schema: API_ERROR_ENVELOPE, description: "归档被活动引用的预案时冲突" })
  @apiSuccessResponse(200, toOpenApiSchema(bossStrategyStatusDtoSchema), "预案状态")
  setStrategyStatus(
    @Param("strategyId", new ZodValidationPipe(idSchema)) strategyId: string,
    @Body(new ZodValidationPipe(bossStrategyStatusInputSchema)) body: BossStrategyStatusInput,
  ) {
    return this.service.setStrategyActive(BigInt(strategyId), body.status === "ACTIVE");
  }

  /** 设置或清空指定 Boss 的默认预案。 */
  @Put("bosses/:bossId/default-strategy")
  @MinPrivilege(1)
  @ApiOperation({ summary: "设置或清空 Boss 默认战术预案" })
  @ApiParam({ name: "bossId", description: "TTZ Boss 主键" })
  @ApiBody({ schema: toOpenApiSchema(bossStrategyDefaultInputSchema, "input") })
  @ApiConflictResponse({ schema: API_ERROR_ENVELOPE, description: "预案不属于此 Boss 或已归档" })
  @apiSuccessResponse(200, toOpenApiSchema(bossStrategyDefaultDtoSchema), "Boss 默认预案")
  setDefaultStrategy(
    @Param("bossId", new ZodValidationPipe(idSchema)) bossId: string,
    @Body(new ZodValidationPipe(bossStrategyDefaultInputSchema)) body: BossStrategyDefaultInput,
  ) {
    return this.service.setDefaultStrategy(BigInt(bossId), body.strategyId ? BigInt(body.strategyId) : null);
  }

  /** 在预案中新增一个稳定 ID 的内容项。 */
  @Post("strategies/:strategyId/items")
  @MinPrivilege(1)
  @ApiOperation({ summary: "新增战术预案内容项" })
  @ApiParam({ name: "strategyId", description: "战术预案主键" })
  @ApiBody({ schema: toOpenApiSchema(bossStrategyItemInputSchema, "input") })
  @apiSuccessResponse(201, toOpenApiSchema(bossStrategyForBossSchema.element.shape.items.element), "新建预案内容项")
  createStrategyItem(
    @Param("strategyId", new ZodValidationPipe(idSchema)) strategyId: string,
    @Body(new ZodValidationPipe(bossStrategyItemInputSchema)) body: Parameters<TacticsService["createStrategyItem"]>[1],
  ) {
    return this.service.createStrategyItem(BigInt(strategyId), body);
  }

  /** 更新预案内容项但保持其主键稳定。 */
  @Put("strategies/:strategyId/items/:itemId")
  @MinPrivilege(1)
  @ApiOperation({ summary: "更新战术预案内容项" })
  @ApiParam({ name: "strategyId", description: "战术预案主键" })
  @ApiParam({ name: "itemId", description: "预案内容项主键" })
  @ApiBody({ schema: toOpenApiSchema(bossStrategyItemInputSchema, "input") })
  @apiSuccessResponse(200, toOpenApiSchema(bossStrategyForBossSchema.element.shape.items.element), "更新后的预案内容项")
  updateStrategyItem(
    @Param("strategyId", new ZodValidationPipe(idSchema)) strategyId: string,
    @Param("itemId", new ZodValidationPipe(idSchema)) itemId: string,
    @Body(new ZodValidationPipe(bossStrategyItemInputSchema)) body: Parameters<TacticsService["updateStrategyItem"]>[2],
  ) {
    return this.service.updateStrategyItem(BigInt(strategyId), BigInt(itemId), body);
  }

  /** 软归档预案内容项；有活动执行数据时服务层拒绝归档。 */
  @Delete("strategies/:strategyId/items/:itemId")
  @MinPrivilege(1)
  @ApiOperation({ summary: "归档战术预案内容项" })
  @ApiParam({ name: "strategyId", description: "战术预案主键" })
  @ApiParam({ name: "itemId", description: "预案内容项主键" })
  @ApiConflictResponse({ schema: API_ERROR_ENVELOPE, description: "内容项仍被活动执行记录引用" })
  @apiSuccessResponse(200, toOpenApiSchema(bossStrategyItemArchivedDtoSchema), "归档时间")
  archiveStrategyItem(
    @Param("strategyId", new ZodValidationPipe(idSchema)) strategyId: string,
    @Param("itemId", new ZodValidationPipe(idSchema)) itemId: string,
  ) {
    return this.service.archiveStrategyItem(BigInt(strategyId), BigInt(itemId));
  }

  /** 恢复已软归档的预案内容项。 */
  @Patch("strategies/:strategyId/items/:itemId/restore")
  @MinPrivilege(1)
  @ApiOperation({ summary: "恢复已归档的战术预案内容项" })
  @ApiParam({ name: "strategyId", description: "战术预案主键" })
  @ApiParam({ name: "itemId", description: "预案内容项主键" })
  @apiSuccessResponse(200, toOpenApiSchema(bossStrategyItemDtoSchema), "恢复后的预案内容项")
  restoreStrategyItem(
    @Param("strategyId", new ZodValidationPipe(idSchema)) strategyId: string,
    @Param("itemId", new ZodValidationPipe(idSchema)) itemId: string,
  ) {
    return this.service.restoreStrategyItem(BigInt(strategyId), BigInt(itemId));
  }

  /**
   * 按 Boss 查询已导入的遭遇机制章节，供预案编辑器选择。
   *
   * @param bossId 路径中的 TTZ Boss 主键。
   * @param query 搜索关键词和返回数量上限。
   * @returns 当前已应用资料中的机制章节，未映射时为空数组。
   */
  @Get("bosses/:bossId/mechanics")
  @ApiOperation({
    summary: "搜索 Boss 遭遇机制",
    description: "机制只从当前已应用的游戏资料 build 查询；没有映射或资料时返回空列表。",
  })
  @ApiParam({ name: "bossId", description: "TTZ Boss 主键" })
  @ApiQuery({ name: "search", required: false, description: "按机制标题或说明搜索" })
  @ApiQuery({ name: "limit", required: false, description: "返回上限，默认 50，最大 100" })
  @apiSuccessResponse(200, toOpenApiSchema(bossMechanicSearchResultSchema), "遭遇机制搜索结果")
  mechanicsForBoss(
    @Param("bossId", new ZodValidationPipe(idSchema)) bossId: string,
    @Query(new ZodValidationPipe(bossMechanicSearchQuerySchema)) query: BossMechanicSearchQuery,
  ) {
    return this.service.searchBossMechanics(BigInt(bossId), query);
  }

  /** 获取指定 Boss 的树形战斗阶段与技能手册。 */
  @Get("bosses/:bossId/mechanic-tree")
  @ApiOperation({
    summary: "获取 Boss 技能手册树",
    description: "返回当前资料版本的阶段、实体和技能节点；职责提示章节不返回。",
  })
  @ApiParam({ name: "bossId", description: "TTZ Boss 主键" })
  @apiSuccessResponse(200, toOpenApiSchema(bossMechanicTreeSchema), "Boss 战斗阶段与技能树")
  mechanicTreeForBoss(@Param("bossId", new ZodValidationPipe(idSchema)) bossId: string) {
    return this.service.getBossMechanicTree(BigInt(bossId));
  }

  /**
   * 搜索当前资料目录中的机制技能或现有玩家技能项。
   *
   * @param query 技能名搜索词、可选来源类别和返回数量上限。
   * @returns 当前 build 及兼容手工维护的技能项。
   */
  @Get("spells")
  @ApiOperation({
    summary: "搜索战术技能目录",
    description: "优先使用当前已应用 build；兼容显示尚未迁移到游戏资料 build 的现有目录项。",
  })
  @ApiQuery({ name: "search", required: false, description: "按技能名称、副标题或说明搜索" })
  @ApiQuery({ name: "sourceType", required: false, enum: ["ENCOUNTER", "PLAYER", "UNCLASSIFIED"] })
  @ApiQuery({ name: "limit", required: false, description: "返回上限，默认 50，最大 100" })
  @apiSuccessResponse(200, toOpenApiSchema(gameSpellSearchResultSchema), "技能目录搜索结果")
  searchSpells(@Query(new ZodValidationPipe(gameSpellSearchQuerySchema)) query: GameSpellSearchQuery) {
    return this.service.searchSpells(query);
  }
}
