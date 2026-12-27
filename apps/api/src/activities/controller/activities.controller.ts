import { Body, Controller, Delete, Get, Inject, Param, Patch, Post, Put, Query } from "@nestjs/common";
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
  ApiQuery,
  ApiTags,
  ApiUnauthorizedResponse,
} from "@nestjs/swagger";
import {
  type ActivityListQuery,
  type ActivityTeamLayoutSaveInput,
  activityBulkConfirmResultSchema,
  activityDetailSchema,
  activityIdResultSchema,
  activityListQuerySchema,
  activityListSchema,
  activityRosterLockResultSchema,
  activityRosterSchema,
  activityRosterUpdateResultSchema,
  activitySignupCancelledResultSchema,
  activitySignupHistorySchema,
  activityTeamLayoutSaveResultSchema,
  activityTeamLayoutSaveSchema,
  type CreateActivityInput,
  createActivitySchema,
  idSchema,
  mythicPlusDungeonCatalogSchema,
  type RosterUpdateInput,
  rosterUpdateSchema,
  type SignupDecisionInput,
  type SignupInput,
  signupDecisionSchema,
  signupSchema,
  type UpdateActivityInput,
  updateActivitySchema,
} from "@ttz/contracts";
import { CurrentUser } from "../../auth/auth.decorators";
import type { AuthUser } from "../../auth/auth.types";
import { ZodValidationPipe } from "../../common/zod-validation.pipe";
import { ActivitiesService } from "../service/activities.service";
import { API_ERROR_ENVELOPE, apiSuccessResponse, toOpenApiSchema } from "./openapi";

/** 活动 HTTP 接口：负责路由、身份提取、Zod 校验和应用服务调用。 */
@ApiTags("活动")
@ApiBearerAuth("sessionBearer")
@ApiCookieAuth("sessionCookie")
@ApiBadRequestResponse({ schema: API_ERROR_ENVELOPE, description: "参数格式或业务输入无效" })
@ApiUnauthorizedResponse({ schema: API_ERROR_ENVELOPE, description: "会话不存在、过期或已撤销" })
@ApiForbiddenResponse({ schema: API_ERROR_ENVELOPE, description: "当前用户无权执行此操作" })
@ApiNotFoundResponse({ schema: API_ERROR_ENVELOPE, description: "活动、报名或关联资源不存在" })
@ApiConflictResponse({ schema: API_ERROR_ENVELOPE, description: "活动状态冲突、版本冲突或业务约束不满足" })
@Controller("activities")
export class ActivitiesController {
  constructor(@Inject(ActivitiesService) private readonly activities: ActivitiesService) {}

  /** 按状态、日期、团本和 Boss 筛选活动；日期边界按上海本地整日解释。 */
  @Get()
  @ApiOperation({
    summary: "分页查询活动",
    description:
      "默认按开始时间倒序；普通成员看已发布活动及自己创建的草稿，管理员可查看全部。日期筛选包含所选起止日期的整天。",
  })
  @ApiQuery({ name: "page", required: false, type: Number, minimum: 1, default: 1, description: "页码" })
  @ApiQuery({
    name: "pageSize",
    required: false,
    type: Number,
    minimum: 1,
    maximum: 100,
    default: 20,
    description: "每页条数",
  })
  @ApiQuery({ name: "status", required: false, enum: ["DRAFT", "PUBLISHED", "FINISHED", "CANCELLED"] })
  @ApiQuery({ name: "search", required: false, type: String, maxLength: 100, description: "活动名称关键词" })
  @ApiQuery({ name: "startDate", required: false, type: String, format: "date", description: "开始日期（含当日）" })
  @ApiQuery({ name: "endDate", required: false, type: String, format: "date", description: "结束日期（含当日）" })
  @ApiQuery({ name: "raidId", required: false, type: String, description: "团本 ID" })
  @ApiQuery({ name: "bossId", required: false, type: String, description: "Boss ID" })
  @apiSuccessResponse(200, toOpenApiSchema(activityListSchema), "活动分页结果")
  list(@CurrentUser() user: AuthUser, @Query(new ZodValidationPipe(activityListQuerySchema)) query: ActivityListQuery) {
    return this.activities.list(user, query);
  }

  /** 返回当前赛季可用于大秘境活动的地下城列表。 */
  @Get("mythic-plus/dungeons")
  @ApiOperation({ summary: "获取当前赛季大秘境地下城" })
  @apiSuccessResponse(200, toOpenApiSchema(mythicPlusDungeonCatalogSchema), "当前赛季可选地下城")
  mythicPlusDungeons() {
    return this.activities.listCurrentMythicPlusDungeons();
  }

  /** 获取活动详情；返回当前用户可见的报名、名单和本场战术快照。 */
  @Get(":id")
  @ApiOperation({ summary: "获取活动详情" })
  @ApiParam({ name: "id", description: "活动 ID", example: "123" })
  @apiSuccessResponse(200, toOpenApiSchema(activityDetailSchema), "活动详情")
  get(@CurrentUser() user: AuthUser, @Param("id", new ZodValidationPipe(idSchema)) id: string) {
    return this.activities.get(BigInt(id), user);
  }

  /** 创建活动；团本活动必须配置团本及至少一个目标 Boss。 */
  @Post()
  @ApiOperation({
    summary: "创建活动",
    description:
      "报名截止、集合、开始、结束时间必须按顺序；团本活动需要关联团本或进度计划，并为目标 Boss 选择可选战术版本。",
  })
  @ApiBody({ schema: toOpenApiSchema(createActivitySchema, "input") })
  @apiSuccessResponse(201, toOpenApiSchema(activityIdResultSchema), "创建成功；返回新活动 ID")
  create(@CurrentUser() user: AuthUser, @Body(new ZodValidationPipe(createActivitySchema)) body: CreateActivityInput) {
    return this.activities.create(body, user);
  }

  /** 部分更新活动；必须提交当前版本号以避免覆盖并发修改。 */
  @Patch(":id")
  @ApiOperation({ summary: "更新活动", description: "使用乐观锁版本号更新活动；活动结束或取消后不可编辑。" })
  @ApiParam({ name: "id", description: "活动 ID", example: "123" })
  @ApiBody({ schema: toOpenApiSchema(updateActivitySchema, "input") })
  @apiSuccessResponse(200, toOpenApiSchema(activityDetailSchema), "更新后的活动详情")
  update(
    @CurrentUser() user: AuthUser,
    @Param("id", new ZodValidationPipe(idSchema)) id: string,
    @Body(new ZodValidationPipe(updateActivitySchema)) body: UpdateActivityInput,
  ) {
    return this.activities.update(BigInt(id), body, user);
  }

  /** 发布草稿并开启报名。 */
  @Post(":id/publish")
  @ApiOperation({ summary: "发布活动", description: "仅草稿可发布；发布前必须设置有效的报名截止时间。" })
  @ApiParam({ name: "id", description: "活动 ID" })
  @apiSuccessResponse(201, toOpenApiSchema(activityIdResultSchema), "发布后的活动 ID")
  publish(@CurrentUser() user: AuthUser, @Param("id", new ZodValidationPipe(idSchema)) id: string) {
    return this.activities.transition(BigInt(id), "publish", user);
  }

  /** 取消草稿或已发布活动。 */
  @Post(":id/cancel")
  @ApiOperation({ summary: "取消活动", description: "草稿或已发布活动可以取消；已结束活动不能取消。" })
  @ApiParam({ name: "id", description: "活动 ID" })
  @apiSuccessResponse(201, toOpenApiSchema(activityIdResultSchema), "取消后的活动 ID")
  cancel(@CurrentUser() user: AuthUser, @Param("id", new ZodValidationPipe(idSchema)) id: string) {
    return this.activities.transition(BigInt(id), "cancel", user);
  }

  /** 立即关闭报名。 */
  @Post(":id/close-signup")
  @ApiOperation({ summary: "关闭报名", description: "仅已发布且未结束的活动可关闭报名。" })
  @ApiParam({ name: "id", description: "活动 ID" })
  @apiSuccessResponse(201, toOpenApiSchema(activityIdResultSchema), "报名截止时间已更新的活动 ID")
  closeSignup(@CurrentUser() user: AuthUser, @Param("id", new ZodValidationPipe(idSchema)) id: string) {
    return this.activities.closeSignup(BigInt(id), user);
  }

  /** 结束已发布活动。 */
  @Post(":id/finish")
  @ApiOperation({ summary: "结束活动", description: "结束已发布活动；报名统计与 WCL 出勤统计均由进度计划独立计算。" })
  @ApiParam({ name: "id", description: "活动 ID" })
  @apiSuccessResponse(201, toOpenApiSchema(activityIdResultSchema), "结束后的活动 ID")
  finish(@CurrentUser() user: AuthUser, @Param("id", new ZodValidationPipe(idSchema)) id: string) {
    return this.activities.transition(BigInt(id), "finish", user);
  }

  /** 提交正常报名、主动替补或请假意图。 */
  @Post(":id/signups")
  @ApiOperation({
    summary: "提交活动报名意图",
    description: "成员可选择正常报名、主动替补或请假；请假必须填写原因，报名/替补需要本人角色和出战专精。",
  })
  @ApiParam({ name: "id", description: "活动 ID" })
  @ApiBody({ schema: toOpenApiSchema(signupSchema, "input") })
  @apiSuccessResponse(201, toOpenApiSchema(activityIdResultSchema), "报名成功；返回报名 ID")
  signup(
    @CurrentUser() user: AuthUser,
    @Param("id", new ZodValidationPipe(idSchema)) id: string,
    @Body(new ZodValidationPipe(signupSchema)) body: SignupInput,
  ) {
    return this.activities.signup(BigInt(id), body, user);
  }

  /** 取消当前用户的报名；已确认报名需由负责人调整。 */
  @Delete(":id/signups/me")
  @ApiOperation({ summary: "取消我的报名" })
  @ApiParam({ name: "id", description: "活动 ID" })
  @apiSuccessResponse(200, toOpenApiSchema(activitySignupCancelledResultSchema), "取消结果")
  cancelSignup(@CurrentUser() user: AuthUser, @Param("id", new ZodValidationPipe(idSchema)) id: string) {
    return this.activities.cancelSignup(BigInt(id), user);
  }

  /** 负责人处理单条报名，并同步清理不再有效的团队/战术人员绑定。 */
  @Post(":id/signups/:signupId/decision")
  @ApiOperation({
    summary: "处理报名",
    description:
      "可确认、安排为替补或撤销确认；撤销确认会恢复用户原始报名意图对应的状态。请假记录不可处理；替补和撤销确认须填写原因。",
  })
  @ApiParam({ name: "id", description: "活动 ID" })
  @ApiParam({ name: "signupId", description: "报名记录 ID" })
  @ApiBody({ schema: toOpenApiSchema(signupDecisionSchema, "input") })
  @apiSuccessResponse(201, toOpenApiSchema(activityIdResultSchema), "处理后的报名 ID")
  decide(
    @CurrentUser() user: AuthUser,
    @Param("id", new ZodValidationPipe(idSchema)) id: string,
    @Param("signupId", new ZodValidationPipe(idSchema)) signupId: string,
    @Body(new ZodValidationPipe(signupDecisionSchema)) body: SignupDecisionInput,
  ) {
    return this.activities.decide(BigInt(id), BigInt(signupId), body, user);
  }

  /** 查看单条报名的全部状态变更历史。 */
  @Get(":id/signups/:signupId/history")
  @ApiOperation({ summary: "查询报名操作历史", description: "按时间顺序返回报名提交、意图修改和团长处理记录。" })
  @ApiParam({ name: "id", description: "活动 ID" })
  @ApiParam({ name: "signupId", description: "报名记录 ID" })
  @apiSuccessResponse(200, toOpenApiSchema(activitySignupHistorySchema), "报名操作历史")
  signupHistory(
    @CurrentUser() user: AuthUser,
    @Param("id", new ZodValidationPipe(idSchema)) id: string,
    @Param("signupId", new ZodValidationPipe(idSchema)) signupId: string,
  ) {
    return this.activities.getSignupHistory(BigInt(id), BigInt(signupId), user);
  }

  /** 一次性确认全部待确认报名；替补和拒绝状态不受影响。 */
  @Post(":id/signups/confirm-pending")
  @ApiOperation({
    summary: "批量确认待确认报名",
    description: "只确认 PENDING 状态报名；替补、拒绝及其他状态不会被更改。",
  })
  @ApiParam({ name: "id", description: "活动 ID" })
  @apiSuccessResponse(201, toOpenApiSchema(activityBulkConfirmResultSchema), "确认数量")
  confirmPendingSignups(@CurrentUser() user: AuthUser, @Param("id", new ZodValidationPipe(idSchema)) id: string) {
    return this.activities.confirmPendingSignups(BigInt(id), user);
  }

  /** 锁定最终名单，并将团队与战术快照中的人员信息固化。 */
  @Post(":id/roster/lock")
  @ApiOperation({
    summary: "锁定最终名单",
    description: "锁定前校验团队分组及战术人员绑定；成功后固定名单和战术快照，成员不能再自行修改报名。",
  })
  @ApiParam({ name: "id", description: "活动 ID" })
  @apiSuccessResponse(201, toOpenApiSchema(activityRosterLockResultSchema), "名单锁定时间")
  lockRoster(@CurrentUser() user: AuthUser, @Param("id", new ZodValidationPipe(idSchema)) id: string) {
    return this.activities.lockRoster(BigInt(id), user);
  }

  /** 解锁最终名单并清除锁定时写入的人员快照。 */
  @Post(":id/roster/unlock")
  @ApiOperation({ summary: "解锁最终名单", description: "恢复团队及战术快照编辑；未锁定时返回 null 锁定时间。" })
  @ApiParam({ name: "id", description: "活动 ID" })
  @apiSuccessResponse(201, toOpenApiSchema(activityRosterLockResultSchema), "名单当前锁定时间")
  unlockRoster(@CurrentUser() user: AuthUser, @Param("id", new ZodValidationPipe(idSchema)) id: string) {
    return this.activities.unlockRoster(BigInt(id), user);
  }

  /** 保存成员到团队组/位置的映射；使用活动版本与分组修订号双重并发保护。 */
  @Put(":id/team-layout")
  @ApiOperation({
    summary: "保存团队分组",
    description:
      "assignment 中的报名必须已确认，位置和报名均不能重复；提交当前 revision 与活动 version 以避免并发覆盖。",
  })
  @ApiParam({ name: "id", description: "活动 ID" })
  @ApiBody({ schema: toOpenApiSchema(activityTeamLayoutSaveSchema, "input") })
  @apiSuccessResponse(200, toOpenApiSchema(activityTeamLayoutSaveResultSchema), "新的团队分组修订号")
  saveTeamLayout(
    @CurrentUser() user: AuthUser,
    @Param("id", new ZodValidationPipe(idSchema)) id: string,
    @Body(new ZodValidationPipe(activityTeamLayoutSaveSchema)) body: ActivityTeamLayoutSaveInput,
  ) {
    return this.activities.saveTeamLayout(BigInt(id), body, user);
  }

  /** 返回确认和替补名单；备注等负责人字段仅对活动管理者可见。 */
  @Get(":id/roster")
  @ApiOperation({
    summary: "获取最终名单",
    description: "返回已确认与替补成员；负责人备注和拒绝理由仅对活动创建者及管理员可见。",
  })
  @ApiParam({ name: "id", description: "活动 ID" })
  @apiSuccessResponse(200, toOpenApiSchema(activityRosterSchema), "最终名单及当前名单版本")
  roster(@CurrentUser() user: AuthUser, @Param("id", new ZodValidationPipe(idSchema)) id: string) {
    return this.activities.roster(BigInt(id), user);
  }

  /** 批量替换最终名单；未包含在新名单中的确认/替补报名会回到待确认状态。 */
  @Put(":id/roster")
  @ApiOperation({
    summary: "更新最终名单",
    description: "以 version 乐观锁批量更新确认/替补名单；未包含的现有确认/替补报名会退回待确认。",
  })
  @ApiParam({ name: "id", description: "活动 ID" })
  @ApiBody({ schema: toOpenApiSchema(rosterUpdateSchema, "input") })
  @apiSuccessResponse(200, toOpenApiSchema(activityRosterUpdateResultSchema), "更新后的名单版本与条目数量")
  updateRoster(
    @CurrentUser() user: AuthUser,
    @Param("id", new ZodValidationPipe(idSchema)) id: string,
    @Body(new ZodValidationPipe(rosterUpdateSchema)) body: RosterUpdateInput,
  ) {
    return this.activities.updateRoster(BigInt(id), body, user);
  }
}
