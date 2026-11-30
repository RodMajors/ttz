import { Body, Controller, Get, Inject, Param, Patch, Post } from "@nestjs/common";
import {
  ApiBadRequestResponse,
  ApiBearerAuth,
  ApiBody,
  ApiCookieAuth,
  ApiCreatedResponse,
  ApiExtraModels,
  ApiForbiddenResponse,
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiOperation,
  ApiParam,
  ApiTags,
  ApiUnauthorizedResponse,
  getSchemaPath,
} from "@nestjs/swagger";
import { type AnnouncementInput, announcementInputSchema, idSchema } from "@ttz/contracts";
import { CurrentUser, MinPrivilege } from "../../auth/auth.decorators";
import type { AuthUser } from "../../auth/auth.types";
import { ZodValidationPipe } from "../../common/zod-validation.pipe";
import { ANNOUNCEMENT_MANAGE_PRIVILEGE } from "../announcement.constants";
import { AnnouncementInputDto, AnnouncementResponseDto, ApiErrorResponseDto } from "../dto/announcement.dto";
import { AnnouncementsService } from "../service/announcements.service";

/** 公告 HTTP 接口：负责请求适配、输入校验委托和应用服务调用。 */
@ApiTags("公告")
@ApiBearerAuth("sessionBearer")
@ApiCookieAuth("sessionCookie")
@ApiExtraModels(AnnouncementResponseDto, ApiErrorResponseDto)
@Controller("announcements")
export class AnnouncementsController {
  constructor(@Inject(AnnouncementsService) private readonly announcements: AnnouncementsService) {}

  /** 返回当前用户可见的公告；管理员可以查看全部状态。 */
  @Get()
  @ApiOperation({
    summary: "获取公告列表",
    description: "普通成员仅能看到当前生效且投放范围包含自己的公告；管理者可查看全部公告。",
  })
  @ApiOkResponse({
    description: "公告列表。响应统一包装在 data 字段中。",
    schema: {
      type: "object",
      properties: {
        data: { type: "array", items: { $ref: getSchemaPath(AnnouncementResponseDto) } },
        requestId: { type: "string", nullable: true },
      },
      required: ["data"],
    },
  })
  @ApiBadRequestResponse({ type: ApiErrorResponseDto, description: "请求参数不符合要求" })
  @ApiUnauthorizedResponse({ type: ApiErrorResponseDto, description: "会话不存在、过期或已撤销" })
  @ApiForbiddenResponse({ type: ApiErrorResponseDto, description: "账号未通过审核或无权访问" })
  list(@CurrentUser() user: AuthUser) {
    return this.announcements.list(user);
  }

  /** 创建公告；仅管理员可以调用。 */
  @Post()
  @MinPrivilege(ANNOUNCEMENT_MANAGE_PRIVILEGE)
  @ApiOperation({ summary: "创建公告", description: "创建全员公告或定向投放至一个或多个有效身份组的公告。" })
  @ApiBody({ type: AnnouncementInputDto })
  @ApiCreatedResponse({
    description: "创建成功。响应统一包装在 data 字段中。",
    schema: {
      type: "object",
      properties: {
        data: { $ref: getSchemaPath(AnnouncementResponseDto) },
        requestId: { type: "string", nullable: true },
      },
      required: ["data"],
    },
  })
  @ApiBadRequestResponse({ type: ApiErrorResponseDto, description: "请求校验失败或包含无效/已停用的身份组" })
  @ApiUnauthorizedResponse({ type: ApiErrorResponseDto, description: "会话不存在、过期或已撤销" })
  @ApiForbiddenResponse({ type: ApiErrorResponseDto, description: "需要公告管理权限" })
  create(@CurrentUser() user: AuthUser, @Body(new ZodValidationPipe(announcementInputSchema)) body: AnnouncementInput) {
    return this.announcements.create(body, user);
  }

  /** 更新公告及其投放身份组；公告与身份组变更在同一事务中提交。 */
  @Patch(":id")
  @MinPrivilege(ANNOUNCEMENT_MANAGE_PRIVILEGE)
  @ApiOperation({ summary: "更新公告", description: "完整替换公告内容和投放范围；公告与身份组关系在同一事务中更新。" })
  @ApiParam({ name: "id", description: "公告 ID", example: "123" })
  @ApiBody({ type: AnnouncementInputDto })
  @ApiOkResponse({
    description: "更新成功。响应统一包装在 data 字段中。",
    schema: {
      type: "object",
      properties: {
        data: { $ref: getSchemaPath(AnnouncementResponseDto) },
        requestId: { type: "string", nullable: true },
      },
      required: ["data"],
    },
  })
  @ApiBadRequestResponse({ type: ApiErrorResponseDto, description: "公告 ID、请求内容或身份组无效" })
  @ApiUnauthorizedResponse({ type: ApiErrorResponseDto, description: "会话不存在、过期或已撤销" })
  @ApiForbiddenResponse({ type: ApiErrorResponseDto, description: "需要公告管理权限" })
  @ApiNotFoundResponse({ type: ApiErrorResponseDto, description: "公告不存在" })
  update(
    @CurrentUser() user: AuthUser,
    @Param("id", new ZodValidationPipe(idSchema)) id: string,
    @Body(new ZodValidationPipe(announcementInputSchema)) body: AnnouncementInput,
  ) {
    return this.announcements.update(id, body, user);
  }
}
