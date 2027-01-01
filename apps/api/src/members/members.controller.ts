import {
  Body,
  Controller,
  Delete,
  ForbiddenException,
  Get,
  Inject,
  Param,
  Patch,
  Post,
  Query,
  Req,
} from "@nestjs/common";
import {
  ApiBadRequestResponse,
  ApiBearerAuth,
  ApiBody,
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
  type CreateCharacterInput,
  characterActivateResultSchema,
  characterListSchema,
  characterRetireResultSchema,
  characterSearchQuerySchema,
  characterSearchResultsSchema,
  characterSetMainResultSchema,
  characterSummarySchema,
  characterVerificationDecisionSchema,
  characterVerificationRequestResultSchema,
  createCharacterSchema,
  type GuildGroupInput,
  type GuildGroupUpdateInput,
  guildGroupInputSchema,
  guildGroupListSchema,
  guildGroupMemberSchema,
  guildGroupMembershipResultSchema,
  guildGroupRemoveResultSchema,
  guildGroupUpdateSchema,
  HR_ACCESS,
  HR_GROUP,
  idSchema,
  type MemberListQuery,
  memberApprovalResultSchema,
  memberApprovalSchema,
  memberListQuerySchema,
  memberListSchema,
  memberManagementHistorySchema,
  memberManagementProfileSchema,
  memberPrivilegeResultSchema,
  memberPrivilegeSchema,
  memberStatusSchema,
  memberStatusUpdateResultSchema,
  notificationPreferenceSchema,
  pageQuerySchema,
  pendingCharacterVerificationSchema,
  pendingMemberListSchema,
  publicMemberProfileSchema,
} from "@ttz/contracts";
import { CurrentUser, MinPrivilege, RequirePrivilegeOrGuildGroup } from "../auth/auth.decorators";
import type { AuthRequest, AuthUser } from "../auth/auth.types";
import { API_ERROR_ENVELOPE, apiSuccessResponse, toOpenApiSchema } from "../common/openapi";
import { ZodValidationPipe } from "../common/zod-validation.pipe";
import { CharactersService, serializeCharacter } from "./characters.service";
import { MembersService } from "./members.service";

@Controller()
@ApiTags("成员与角色")
@ApiBearerAuth("sessionBearer")
@ApiCookieAuth("sessionCookie")
@ApiBadRequestResponse({ schema: API_ERROR_ENVELOPE, description: "请求参数或请求体无效" })
@ApiUnauthorizedResponse({ schema: API_ERROR_ENVELOPE, description: "会话不存在、过期或已撤销" })
@ApiForbiddenResponse({ schema: API_ERROR_ENVELOPE, description: "账号未审核或权限不足" })
export class MembersController {
  constructor(
    @Inject(MembersService) private readonly members: MembersService,
    @Inject(CharactersService) private readonly characters: CharactersService,
  ) {}

  @Get("members")
  @RequirePrivilegeOrGuildGroup(HR_ACCESS.minPrivilege, HR_GROUP.code, {
    groupId: HR_GROUP.id,
    whenQuery: "includeUnapproved",
  })
  @ApiOperation({
    summary: "分页查询成员",
    description: "默认仅返回已审核成员。管理员和 HR 可请求包含待审核和已拒绝成员。",
  })
  @ApiQuery({ name: "page", required: false, type: Number, minimum: 1 })
  @ApiQuery({ name: "pageSize", required: false, type: Number, minimum: 1, maximum: 100 })
  @ApiQuery({ name: "search", required: false, type: String, description: "成员或角色名称" })
  @ApiQuery({ name: "groupId", required: false, type: String, description: "身份组 ID" })
  @ApiQuery({
    name: "includeUnapproved",
    required: false,
    type: Boolean,
    description: "管理员和 HR 可包含待审核及已拒绝成员",
  })
  @apiSuccessResponse(200, toOpenApiSchema(memberListSchema), "成员列表与分页信息")
  membersList(
    @Query(new ZodValidationPipe(memberListQuerySchema)) query: MemberListQuery,
    @CurrentUser() user: AuthUser,
    @Req() request: AuthRequest,
  ) {
    const canIncludeUnapproved =
      user.privilege >= HR_ACCESS.minPrivilege || request.authorizedGuildGroups?.includes(HR_GROUP.code);
    return this.members.list(query, query.includeUnapproved === true && !!canIncludeUnapproved);
  }

  @Get("members/:id/profile")
  @ApiOperation({ summary: "获取公开成员主页", description: "仅能查询已审核且启用的成员；不会返回角色验证凭据。" })
  @ApiParam({ name: "id", description: "成员 ID" })
  @ApiNotFoundResponse({ schema: API_ERROR_ENVELOPE, description: "成员不存在或不可公开查看" })
  @apiSuccessResponse(200, toOpenApiSchema(publicMemberProfileSchema), "公开成员资料与角色列表")
  publicProfile(@Param("id", new ZodValidationPipe(idSchema)) id: string) {
    return this.members.publicProfile(id);
  }

  @Get("members/:id/management-profile")
  @MinPrivilege(1)
  @ApiOperation({
    summary: "获取成员管理资料",
    description: "管理员专用，返回 TTZ 成员审核状态、审核原因及权限；普通公开资料不包含这些管理字段。",
  })
  @ApiParam({ name: "id", description: "成员 ID" })
  @ApiNotFoundResponse({ schema: API_ERROR_ENVELOPE, description: "成员不存在" })
  @apiSuccessResponse(200, toOpenApiSchema(memberManagementProfileSchema), "成员管理资料及角色列表")
  managementProfile(@Param("id", new ZodValidationPipe(idSchema)) id: string) {
    return this.members.managementProfile(id);
  }

  @Get("members/:id/management-history")
  @MinPrivilege(1)
  @ApiOperation({ summary: "查询成员管理历史", description: "返回最近 100 条账号、权限、身份组及角色验证管理操作。" })
  @ApiParam({ name: "id", description: "成员 ID" })
  @apiSuccessResponse(200, toOpenApiSchema(memberManagementHistorySchema), "成员管理操作历史")
  managementHistory(@Param("id", new ZodValidationPipe(idSchema)) id: string) {
    return this.members.managementHistory(id);
  }

  @Get("members/pending")
  @RequirePrivilegeOrGuildGroup(HR_ACCESS.minPrivilege, HR_GROUP.code, { groupId: HR_GROUP.id })
  @ApiOperation({ summary: "查询待审核成员", description: "管理员和 HR 可查看待审核成员。管理账号仅由管理员审核。" })
  @apiSuccessResponse(200, toOpenApiSchema(pendingMemberListSchema), "待审核成员列表")
  pendingMembers(
    @Query(new ZodValidationPipe(pageQuerySchema)) query: { page: number; pageSize: number },
    @CurrentUser() user: AuthUser,
  ) {
    return this.members.pending(query, user);
  }

  @Get("characters/search")
  @ApiOperation({ summary: "搜索可用角色", description: "返回已审核成员的未退役角色，用于活动邀请人等选择场景。" })
  @ApiQuery({ name: "search", required: true, type: String, minLength: 1, maxLength: 100 })
  @apiSuccessResponse(200, toOpenApiSchema(characterSearchResultsSchema), "角色搜索结果")
  searchCharacters(@Query(new ZodValidationPipe(characterSearchQuerySchema)) query: { search: string }) {
    return this.members.searchCharacters(query.search.trim());
  }

  @Get("characters")
  @ApiOperation({ summary: "列出我的角色" })
  @apiSuccessResponse(200, toOpenApiSchema(characterListSchema), "当前成员的角色列表")
  async myCharacters(@CurrentUser() user: AuthUser) {
    return (await this.characters.list(user.id)).map(serializeCharacter);
  }

  @Post("characters")
  @ApiOperation({ summary: "添加角色", description: "通过 Warcraft Logs 查询角色并绑定到当前成员。" })
  @ApiBody({ schema: toOpenApiSchema(createCharacterSchema, "input") })
  @apiSuccessResponse(201, toOpenApiSchema(characterListSchema.element), "已创建的角色")
  async createCharacter(
    @CurrentUser() user: AuthUser,
    @Body(new ZodValidationPipe(createCharacterSchema)) body: CreateCharacterInput,
  ) {
    return serializeCharacter(await this.characters.create(user.id, body));
  }

  @Post("characters/:id/sync-wcl")
  @ApiOperation({ summary: "从 Warcraft Logs 同步角色资料" })
  @ApiParam({ name: "id", description: "角色 ID" })
  @ApiNotFoundResponse({ schema: API_ERROR_ENVELOPE, description: "角色不存在或不属于当前成员" })
  @apiSuccessResponse(201, toOpenApiSchema(characterSummarySchema), "从 WCL 同步后的角色资料")
  async syncCharacterFromWcl(@CurrentUser() user: AuthUser, @Param("id", new ZodValidationPipe(idSchema)) id: string) {
    return serializeCharacter(await this.characters.syncFromWcl(user.id, BigInt(id)));
  }

  @Post("characters/:id/set-main")
  @ApiOperation({ summary: "设为主角色" })
  @ApiParam({ name: "id", description: "角色 ID" })
  @apiSuccessResponse(201, toOpenApiSchema(characterSetMainResultSchema), "主角色已更新")
  setMain(@CurrentUser() user: AuthUser, @Param("id", new ZodValidationPipe(idSchema)) id: string) {
    return this.characters.setMain(user.id, BigInt(id));
  }

  @Post("characters/:id/retire")
  @ApiOperation({ summary: "退役角色" })
  @ApiParam({ name: "id", description: "角色 ID" })
  @apiSuccessResponse(201, toOpenApiSchema(characterRetireResultSchema), "角色已退役")
  retire(@CurrentUser() user: AuthUser, @Param("id", new ZodValidationPipe(idSchema)) id: string) {
    return this.characters.retire(user.id, BigInt(id));
  }

  @Post("characters/:id/activate")
  @ApiOperation({ summary: "恢复角色" })
  @ApiParam({ name: "id", description: "角色 ID" })
  @apiSuccessResponse(201, toOpenApiSchema(characterActivateResultSchema), "角色已恢复")
  activate(@CurrentUser() user: AuthUser, @Param("id", new ZodValidationPipe(idSchema)) id: string) {
    return this.characters.activate(user.id, BigInt(id));
  }

  @Post("characters/:id/request-verification")
  @ApiOperation({ summary: "申请角色验证" })
  @ApiParam({ name: "id", description: "角色 ID" })
  @apiSuccessResponse(201, toOpenApiSchema(characterVerificationRequestResultSchema), "验证申请已提交")
  requestCharacterVerification(
    @CurrentUser() user: AuthUser,
    @Param("id", new ZodValidationPipe(idSchema)) id: string,
  ) {
    return this.characters.requestVerification(user.id, BigInt(id));
  }

  @Get("characters/pending-verification")
  @MinPrivilege(1)
  @ApiOperation({ summary: "查询待验证角色", description: "需要成员管理权限。" })
  @apiSuccessResponse(200, toOpenApiSchema(pendingCharacterVerificationSchema), "待验证角色列表")
  async pendingCharacterVerification() {
    const characters = await this.characters.pendingVerification();
    return characters.map((character) => ({
      ...serializeCharacter(character),
      memberName: character.user.name ?? character.user.guildNickname ?? "TTZ 成员",
    }));
  }

  @Post("characters/:id/verification-decision")
  @MinPrivilege(1)
  @ApiOperation({ summary: "审核或变更角色验证状态", description: "管理员可通过或拒绝验证，也可撤销既有验证结果。" })
  @ApiParam({ name: "id", description: "角色 ID" })
  @ApiBody({ schema: toOpenApiSchema(characterVerificationDecisionSchema, "input") })
  @apiSuccessResponse(201, toOpenApiSchema(characterSummarySchema), "审核后的角色资料")
  async decideCharacterVerification(
    @CurrentUser() user: AuthUser,
    @Param("id", new ZodValidationPipe(idSchema)) id: string,
    @Body(new ZodValidationPipe(characterVerificationDecisionSchema)) body: { approved: boolean; note?: string | null },
  ) {
    return serializeCharacter(await this.characters.decideVerification(BigInt(id), body.approved, body.note, user.id));
  }

  @Get("notification-preferences")
  @ApiOperation({ summary: "获取我的通知偏好" })
  @apiSuccessResponse(200, toOpenApiSchema(notificationPreferenceSchema), "当前通知偏好")
  notificationPreferences(@CurrentUser() user: AuthUser) {
    return this.members.getNotificationPreferences(user.id);
  }

  @Patch("notification-preferences")
  @ApiOperation({ summary: "更新我的通知偏好" })
  @ApiBody({ schema: toOpenApiSchema(notificationPreferenceSchema, "input") })
  @apiSuccessResponse(200, toOpenApiSchema(notificationPreferenceSchema), "更新后的通知偏好")
  updateNotificationPreferences(
    @CurrentUser() user: AuthUser,
    @Body(new ZodValidationPipe(notificationPreferenceSchema))
    body: { activityPublished: boolean; signupResult: boolean; beforeTeamUp: boolean; activityCancelled: boolean },
  ) {
    return this.members.updateNotificationPreferences(user.id, body);
  }

  @Post("members/:id/approval")
  @RequirePrivilegeOrGuildGroup(HR_ACCESS.minPrivilege, HR_GROUP.code, { groupId: HR_GROUP.id })
  @ApiOperation({ summary: "审核成员申请" })
  @ApiParam({ name: "id", description: "成员 ID" })
  @ApiBody({ schema: toOpenApiSchema(memberApprovalSchema, "input") })
  @apiSuccessResponse(201, toOpenApiSchema(memberApprovalResultSchema), "成员审核结果")
  async approve(
    @CurrentUser() user: AuthUser,
    @Param("id", new ZodValidationPipe(idSchema)) id: string,
    @Body(new ZodValidationPipe(memberApprovalSchema)) body: { approved: boolean; reason?: string },
  ) {
    if (user.id === BigInt(id)) {
      throw new ForbiddenException({ code: "SELF_MEMBERSHIP_APPROVAL", message: "不能审核或撤销自己的成员资格" });
    }
    return this.members.approve(id, user, body);
  }

  @Patch("members/:id/status")
  @MinPrivilege(1)
  @ApiOperation({ summary: "启用或停用成员", description: "停用成员时同时撤销其有效会话。" })
  @ApiParam({ name: "id", description: "成员 ID" })
  @ApiBody({ schema: toOpenApiSchema(memberStatusSchema, "input") })
  @apiSuccessResponse(200, toOpenApiSchema(memberStatusUpdateResultSchema), "成员启用状态更新结果")
  setMemberStatus(
    @CurrentUser() user: AuthUser,
    @Param("id", new ZodValidationPipe(idSchema)) id: string,
    @Body(new ZodValidationPipe(memberStatusSchema)) body: { status: "ACTIVE" | "DISABLED" },
  ) {
    return this.members.setStatus(id, body.status, user.id);
  }

  @Patch("members/:id/privilege")
  @MinPrivilege(2)
  @ApiOperation({ summary: "调整成员权限等级", description: "仅最高级管理员可操作；不能修改自己的权限等级。" })
  @ApiParam({ name: "id", description: "成员 ID" })
  @ApiBody({ schema: toOpenApiSchema(memberPrivilegeSchema, "input") })
  @apiSuccessResponse(200, toOpenApiSchema(memberPrivilegeResultSchema), "成员权限等级")
  setPrivilege(
    @CurrentUser() currentUser: AuthUser,
    @Param("id", new ZodValidationPipe(idSchema)) id: string,
    @Body(new ZodValidationPipe(memberPrivilegeSchema)) body: { privilege: 0 | 1 | 2 },
  ) {
    return this.members.setPrivilege(currentUser, id, body.privilege);
  }

  @Get("guild-groups")
  @ApiOperation({ summary: "列出启用的身份组" })
  @apiSuccessResponse(200, toOpenApiSchema(guildGroupListSchema), "身份组列表")
  groups() {
    return this.members.groups();
  }

  @Post("guild-groups")
  @MinPrivilege(1)
  @ApiOperation({ summary: "创建身份组" })
  @ApiBody({ schema: toOpenApiSchema(guildGroupInputSchema, "input") })
  @apiSuccessResponse(201, toOpenApiSchema(guildGroupListSchema.element), "新建身份组")
  createGroup(@Body(new ZodValidationPipe(guildGroupInputSchema)) body: GuildGroupInput) {
    return this.members.createGroup(body);
  }

  @Patch("guild-groups/:id")
  @MinPrivilege(1)
  @ApiOperation({ summary: "更新身份组" })
  @ApiParam({ name: "id", description: "身份组 ID" })
  @ApiBody({ schema: toOpenApiSchema(guildGroupUpdateSchema, "input") })
  @apiSuccessResponse(200, toOpenApiSchema(guildGroupListSchema.element), "更新后的身份组")
  updateGroup(
    @Param("id", new ZodValidationPipe(idSchema)) id: string,
    @Body(new ZodValidationPipe(guildGroupUpdateSchema)) body: GuildGroupUpdateInput,
  ) {
    return this.members.updateGroup(id, body);
  }

  @Post("guild-groups/:id/members")
  @MinPrivilege(1)
  @ApiOperation({ summary: "将成员加入身份组" })
  @ApiParam({ name: "id", description: "身份组 ID" })
  @ApiBody({ schema: toOpenApiSchema(guildGroupMemberSchema, "input") })
  @apiSuccessResponse(201, toOpenApiSchema(guildGroupMembershipResultSchema), "身份组成员关联")
  addToGroup(
    @CurrentUser() user: AuthUser,
    @Param("id", new ZodValidationPipe(idSchema)) id: string,
    @Body(new ZodValidationPipe(guildGroupMemberSchema)) body: { userId: string },
  ) {
    return this.members.addToGroup(id, body.userId, user.id);
  }

  @Delete("guild-groups/:id/members/:userId")
  @MinPrivilege(1)
  @ApiOperation({ summary: "将成员移出身份组" })
  @ApiParam({ name: "id", description: "身份组 ID" })
  @ApiParam({ name: "userId", description: "成员 ID" })
  @apiSuccessResponse(200, toOpenApiSchema(guildGroupRemoveResultSchema), "移除结果")
  removeFromGroup(
    @CurrentUser() user: AuthUser,
    @Param("id", new ZodValidationPipe(idSchema)) id: string,
    @Param("userId", new ZodValidationPipe(idSchema)) userId: string,
  ) {
    return this.members.removeFromGroup(id, userId, user.id);
  }
}
