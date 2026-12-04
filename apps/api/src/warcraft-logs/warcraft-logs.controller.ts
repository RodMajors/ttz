import { Body, Controller, Get, Inject, Param, Post, Put, Query } from "@nestjs/common";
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
  type ApplyWclActivityAttendanceInput,
  type ApplyWclSuggestionsInput,
  applyWclActivityAttendanceResultSchema,
  applyWclActivityAttendanceSchema,
  applyWclSuggestionsResultSchema,
  applyWclSuggestionsSchema,
  idSchema,
  registerWclReportSchema,
  type WclActorMappingInput,
  wclActivityAttendancePreviewSchema,
  wclActorMappingResultSchema,
  wclActorMappingSchema,
  wclCharacterCandidateSchema,
  wclCharacterSearchSchema,
  wclReferenceSyncResultSchema,
  wclReportDetailSchema,
  wclReportListSchema,
  wclReportRegistrationResultSchema,
  wclServerListSchema,
  wclServerQuerySchema,
} from "@ttz/contracts";
import { CurrentUser, MinPrivilege } from "../auth/auth.decorators";
import type { AuthUser } from "../auth/auth.types";
import { API_ERROR_ENVELOPE, apiSuccessResponse, toOpenApiSchema } from "../common/openapi";
import { ZodValidationPipe } from "../common/zod-validation.pipe";
import { WclBindingService } from "./wcl-binding.service";
import { WclReportsService } from "./wcl-reports.service";

@Controller()
@ApiTags("Warcraft Logs")
@ApiBearerAuth("sessionBearer")
@ApiCookieAuth("sessionCookie")
@ApiBadRequestResponse({ schema: API_ERROR_ENVELOPE, description: "请求参数或请求体无效" })
@ApiUnauthorizedResponse({ schema: API_ERROR_ENVELOPE, description: "会话不存在、过期或已撤销" })
@ApiForbiddenResponse({ schema: API_ERROR_ENVELOPE, description: "当前用户无权访问此报告或资源" })
@ApiNotFoundResponse({ schema: API_ERROR_ENVELOPE, description: "报告、活动或角色不存在" })
export class WarcraftLogsController {
  constructor(
    @Inject(WclReportsService) private readonly reports: WclReportsService,
    @Inject(WclBindingService) private readonly binding: WclBindingService,
  ) {}

  @Get("wcl/characters")
  @ApiOperation({ summary: "搜索 Warcraft Logs 角色" })
  @ApiQuery({ name: "name", required: true, type: String })
  @ApiQuery({ name: "serverSlug", required: true, type: String })
  @ApiQuery({ name: "serverRegion", required: true, type: String })
  @apiSuccessResponse(200, toOpenApiSchema(wclCharacterCandidateSchema), "角色基本资料及 Warcraft Logs 标识")
  async searchCharacter(
    @Query(new ZodValidationPipe(wclCharacterSearchSchema)) query: {
      name: string;
      serverSlug: string;
      serverRegion: string;
    },
  ) {
    const { gameData: _gameData, ...candidate } = await this.binding.searchCharacter(
      query.name,
      query.serverSlug,
      query.serverRegion,
    );
    return candidate;
  }

  @Get("wcl/servers")
  @ApiOperation({ summary: "搜索 Warcraft Logs 服务器" })
  @ApiQuery({ name: "search", required: false, type: String })
  @apiSuccessResponse(200, toOpenApiSchema(wclServerListSchema), "服务器目录列表")
  listServers(@Query(new ZodValidationPipe(wclServerQuerySchema)) query: { search?: string }) {
    return this.binding.listServers(query.search);
  }

  @Post("wcl/reference-data/sync")
  @MinPrivilege(1)
  @ApiOperation({ summary: "同步 Warcraft Logs 参考数据", description: "需要管理员权限。" })
  @apiSuccessResponse(200, toOpenApiSchema(wclReferenceSyncResultSchema), "已同步的服务器、职业与专精数量")
  syncReferenceData() {
    return this.binding.syncReferenceData();
  }

  @Post("activities/:id/wcl-reports")
  @ApiOperation({ summary: "登记活动 WCL 报告并加入导入队列" })
  @ApiParam({ name: "id", description: "活动 ID" })
  @ApiBody({ schema: toOpenApiSchema(registerWclReportSchema, "input") })
  @ApiConflictResponse({ schema: API_ERROR_ENVELOPE, description: "报告已关联到其他活动" })
  @apiSuccessResponse(201, toOpenApiSchema(wclReportRegistrationResultSchema), "报告登记及队列任务 ID")
  register(
    @CurrentUser() user: AuthUser,
    @Param("id", new ZodValidationPipe(idSchema)) id: string,
    @Body(new ZodValidationPipe(registerWclReportSchema)) body: { reportCode: string },
  ) {
    return this.reports.register(BigInt(id), body.reportCode, user);
  }

  @Get("activities/:id/wcl-reports")
  @ApiOperation({ summary: "列出活动的 WCL 报告" })
  @ApiParam({ name: "id", description: "活动 ID" })
  @apiSuccessResponse(200, toOpenApiSchema(wclReportListSchema), "活动报告列表")
  list(@CurrentUser() user: AuthUser, @Param("id", new ZodValidationPipe(idSchema)) id: string) {
    return this.reports.list(BigInt(id), user);
  }

  @Get("activities/:id/attendance/wcl-suggestions")
  @ApiOperation({
    summary: "预览活动 WCL 出勤建议",
    description: "读取活动关联的报告，按映射到的 TTZ 成员去重；不会写入出勤记录，也不会覆盖人工确认。",
  })
  @ApiParam({ name: "id", description: "活动 ID" })
  @apiSuccessResponse(200, toOpenApiSchema(wclActivityAttendancePreviewSchema), "去重后的 WCL 出勤建议和未匹配玩家")
  activityAttendancePreview(@CurrentUser() user: AuthUser, @Param("id", new ZodValidationPipe(idSchema)) id: string) {
    return this.reports.activityAttendancePreview(BigInt(id), user);
  }

  @Post("activities/:id/attendance/apply-wcl-suggestions")
  @ApiOperation({
    summary: "应用活动级 WCL 出勤建议",
    description: "同一活动多个报告中的成员建议先去重；不会覆盖已人工确认的记录。",
  })
  @ApiParam({ name: "id", description: "活动 ID" })
  @ApiBody({ schema: toOpenApiSchema(applyWclActivityAttendanceSchema, "input") })
  @ApiConflictResponse({ schema: API_ERROR_ENVELOPE, description: "成员不在最终出勤记录中或记录已人工确认" })
  @apiSuccessResponse(200, toOpenApiSchema(applyWclActivityAttendanceResultSchema), "应用的去重出勤建议数量")
  applyActivityAttendanceSuggestions(
    @CurrentUser() user: AuthUser,
    @Param("id", new ZodValidationPipe(idSchema)) id: string,
    @Body(new ZodValidationPipe(applyWclActivityAttendanceSchema)) body: ApplyWclActivityAttendanceInput,
  ) {
    return this.reports.applyActivityAttendanceSuggestions(BigInt(id), body, user);
  }

  @Get("wcl-reports/:id")
  @ApiOperation({ summary: "获取 WCL 报告详情、角色匹配及出勤建议" })
  @ApiParam({ name: "id", description: "WCL 报告 ID" })
  @apiSuccessResponse(200, toOpenApiSchema(wclReportDetailSchema), "报告详情、角色匹配与出勤建议")
  get(@CurrentUser() user: AuthUser, @Param("id", new ZodValidationPipe(idSchema)) id: string) {
    return this.reports.get(BigInt(id), user);
  }

  @Put("wcl-reports/:id/actor-mappings")
  @ApiOperation({ summary: "保存 WCL 报告角色匹配" })
  @ApiParam({ name: "id", description: "WCL 报告 ID" })
  @ApiBody({ schema: toOpenApiSchema(wclActorMappingSchema, "input") })
  @apiSuccessResponse(200, toOpenApiSchema(wclActorMappingResultSchema), "角色匹配更新数量")
  mapActors(
    @CurrentUser() user: AuthUser,
    @Param("id", new ZodValidationPipe(idSchema)) id: string,
    @Body(new ZodValidationPipe(wclActorMappingSchema)) body: WclActorMappingInput,
  ) {
    return this.reports.mapActors(BigInt(id), body.mappings, user);
  }

  @Post("wcl-reports/:id/apply-attendance-suggestions")
  @ApiOperation({ summary: "将 WCL 建议写入出勤", description: "不会覆盖负责人已手工确认的出勤记录。" })
  @ApiParam({ name: "id", description: "WCL 报告 ID" })
  @ApiBody({ schema: toOpenApiSchema(applyWclSuggestionsSchema, "input") })
  @ApiConflictResponse({ schema: API_ERROR_ENVELOPE, description: "手工确认的出勤记录受到保护" })
  @apiSuccessResponse(200, toOpenApiSchema(applyWclSuggestionsResultSchema), "应用的出勤建议数量")
  applySuggestions(
    @CurrentUser() user: AuthUser,
    @Param("id", new ZodValidationPipe(idSchema)) id: string,
    @Body(new ZodValidationPipe(applyWclSuggestionsSchema)) body: ApplyWclSuggestionsInput,
  ) {
    return this.reports.applySuggestions(BigInt(id), body.statuses, user);
  }
}
