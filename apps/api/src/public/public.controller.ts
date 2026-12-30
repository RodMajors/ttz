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
  UploadedFile,
  UseInterceptors,
} from "@nestjs/common";
import { FileInterceptor } from "@nestjs/platform-express";
import {
  ApiBadRequestResponse,
  ApiBearerAuth,
  ApiBody,
  ApiConsumes,
  ApiCookieAuth,
  ApiForbiddenResponse,
  ApiOperation,
  ApiParam,
  ApiTags,
  ApiUnauthorizedResponse,
} from "@nestjs/swagger";
import {
  contactSettingSchema,
  guildProfileSchema,
  idSchema,
  publicProgressSchema,
  publicSiteSettingSchema,
  publicToolDirectorySchema,
  recruitmentSettingSchema,
  siteSettingKeySchema,
  siteSettingValueSchema,
  toolCategoryInputSchema,
  toolDirectoryAdminSchema,
  toolDirectoryDeleteResultSchema,
  toolDirectoryIdResultSchema,
  toolIconSourceSchema,
  toolLinkIconUploadSchema,
  toolLinkInputSchema,
} from "@ttz/contracts";
import { CurrentUser, MinPrivilege, Public } from "../auth/auth.decorators";
import type { AuthUser } from "../auth/auth.types";
import { API_ERROR_ENVELOPE, apiSuccessResponse, toOpenApiSchema } from "../common/openapi";
import { ZodValidationPipe } from "../common/zod-validation.pipe";
import { PublicService } from "./public.service";

@Public()
@Controller("public")
@ApiTags("公开站点")
export class PublicController {
  constructor(@Inject(PublicService) private readonly service: PublicService) {}

  @Get("guild")
  @ApiOperation({ summary: "获取公会公开资料" })
  @apiSuccessResponse(200, toOpenApiSchema(guildProfileSchema), "公会资料")
  guild() {
    return this.service.getSetting("guild_profile");
  }

  @Get("recruitment")
  @ApiOperation({ summary: "获取招募信息" })
  @apiSuccessResponse(200, toOpenApiSchema(recruitmentSettingSchema), "招募信息")
  recruitment() {
    return this.service.getSetting("recruitment");
  }

  @Get("contact")
  @ApiOperation({ summary: "获取联系信息" })
  @apiSuccessResponse(200, toOpenApiSchema(contactSettingSchema), "联系方式")
  contact() {
    return this.service.getSetting("contact");
  }

  @Get("tools")
  @ApiOperation({ summary: "获取公开工具分类与链接" })
  @apiSuccessResponse(200, toOpenApiSchema(publicToolDirectorySchema), "公开工具目录")
  tools() {
    return this.service.getPublicToolDirectory();
  }

  @Get("progress")
  @ApiOperation({ summary: "获取最近导入的 Warcraft Logs 报告" })
  @apiSuccessResponse(200, toOpenApiSchema(publicProgressSchema), "最近公开进度报告")
  progress() {
    return this.service.getPublicProgress();
  }
}

@Controller("site-settings")
@ApiTags("站点设置管理")
@ApiBearerAuth("sessionBearer")
@ApiCookieAuth("sessionCookie")
@ApiBadRequestResponse({ schema: API_ERROR_ENVELOPE, description: "设置键或配置内容无效" })
@ApiUnauthorizedResponse({ schema: API_ERROR_ENVELOPE, description: "会话不存在、过期或已撤销" })
@ApiForbiddenResponse({ schema: API_ERROR_ENVELOPE, description: "需要管理员权限" })
export class SiteSettingsController {
  constructor(@Inject(PublicService) private readonly service: PublicService) {}

  @Get(":key")
  @MinPrivilege(1)
  @ApiOperation({ summary: "读取站点配置" })
  @ApiParam({ name: "key", enum: ["guild_profile", "recruitment", "contact"] })
  @apiSuccessResponse(200, toOpenApiSchema(publicSiteSettingSchema), "配置值结构由 key 决定")
  get(@Param("key", new ZodValidationPipe(siteSettingKeySchema)) key: string) {
    return this.service.getSetting(key);
  }

  @Put(":key")
  @MinPrivilege(1)
  @ApiOperation({ summary: "更新站点配置", description: "按配置键选择对应 schema 校验并保存结构化配置。" })
  @ApiParam({ name: "key", enum: ["guild_profile", "recruitment", "contact"] })
  @ApiBody({ schema: toOpenApiSchema(publicSiteSettingSchema, "input") })
  @apiSuccessResponse(200, toOpenApiSchema(publicSiteSettingSchema), "已保存的站点配置")
  put(
    @CurrentUser() user: AuthUser,
    @Param("key", new ZodValidationPipe(siteSettingKeySchema)) key: string,
    @Body(new ZodValidationPipe(siteSettingValueSchema)) body: Record<string, unknown>,
  ) {
    return this.service.updateSetting(user, key, body);
  }
}

@Controller("tool-directory-admin")
@ApiTags("常用工具管理")
@ApiBearerAuth("sessionBearer")
@ApiCookieAuth("sessionCookie")
@ApiForbiddenResponse({ schema: API_ERROR_ENVELOPE, description: "需要管理员权限" })
@ApiUnauthorizedResponse({ schema: API_ERROR_ENVELOPE, description: "会话不存在、过期或已撤销" })
export class ToolDirectoryAdminController {
  constructor(@Inject(PublicService) private readonly service: PublicService) {}

  @Get()
  @MinPrivilege(1)
  @ApiOperation({ summary: "读取工具目录管理数据" })
  @apiSuccessResponse(200, toOpenApiSchema(toolDirectoryAdminSchema), "所有分类和网站，包括停用项")
  list() {
    return this.service.getAdminToolDirectory();
  }

  @Post("categories")
  @MinPrivilege(1)
  @ApiOperation({ summary: "创建工具分类" })
  @ApiBody({ schema: toOpenApiSchema(toolCategoryInputSchema, "input") })
  @apiSuccessResponse(201, toOpenApiSchema(toolDirectoryIdResultSchema), "创建的分类 ID")
  createCategory(@CurrentUser() user: AuthUser, @Body(new ZodValidationPipe(toolCategoryInputSchema)) body: unknown) {
    return this.service.createToolCategory(user, body);
  }

  @Patch("categories/:id")
  @MinPrivilege(1)
  @ApiOperation({ summary: "更新工具分类" })
  @ApiBody({ schema: toOpenApiSchema(toolCategoryInputSchema, "input") })
  @apiSuccessResponse(200, toOpenApiSchema(toolDirectoryIdResultSchema), "更新的分类 ID")
  updateCategory(
    @CurrentUser() user: AuthUser,
    @Param("id", new ZodValidationPipe(idSchema)) id: string,
    @Body(new ZodValidationPipe(toolCategoryInputSchema)) body: unknown,
  ) {
    return this.service.updateToolCategory(user, BigInt(id), body);
  }

  @Delete("categories/:id")
  @MinPrivilege(1)
  @ApiOperation({ summary: "删除空工具分类" })
  @apiSuccessResponse(200, toOpenApiSchema(toolDirectoryDeleteResultSchema), "删除结果")
  deleteCategory(@Param("id", new ZodValidationPipe(idSchema)) id: string) {
    return this.service.deleteToolCategory(BigInt(id));
  }

  @Post("icon")
  @MinPrivilege(1)
  @ApiOperation({ summary: "获取网站图标并上传 COS" })
  @ApiBody({ schema: toOpenApiSchema(toolIconSourceSchema, "input") })
  @apiSuccessResponse(201, toOpenApiSchema(toolLinkIconUploadSchema), "已上传网站图标")
  uploadIcon(@Body(new ZodValidationPipe(toolIconSourceSchema)) body: unknown) {
    return this.service.uploadToolIcon(body);
  }

  @Post("links/:id/icon")
  @MinPrivilege(1)
  @UseInterceptors(FileInterceptor("icon"))
  @ApiConsumes("multipart/form-data")
  @ApiOperation({ summary: "手动上传网站图标" })
  @ApiBody({
    schema: { type: "object", properties: { icon: { type: "string", format: "binary" } }, required: ["icon"] },
  })
  @apiSuccessResponse(201, toOpenApiSchema(toolLinkIconUploadSchema), "已替换网站图标")
  uploadLinkIcon(
    @CurrentUser() user: AuthUser,
    @Param("id", new ZodValidationPipe(idSchema)) id: string,
    @UploadedFile() file?: { buffer: Buffer; mimetype: string; size: number },
  ) {
    if (!file) throw new BadRequestException("请选择网站图标");
    return this.service.replaceToolLinkIcon(user, BigInt(id), file);
  }

  @Post("links")
  @MinPrivilege(1)
  @ApiOperation({ summary: "添加工具网站" })
  @ApiBody({ schema: toOpenApiSchema(toolLinkInputSchema, "input") })
  @apiSuccessResponse(201, toOpenApiSchema(toolDirectoryIdResultSchema), "创建的网站 ID")
  createLink(@CurrentUser() user: AuthUser, @Body(new ZodValidationPipe(toolLinkInputSchema)) body: unknown) {
    return this.service.createToolLink(user, body);
  }

  @Patch("links/:id")
  @MinPrivilege(1)
  @ApiOperation({ summary: "更新工具网站" })
  @ApiBody({ schema: toOpenApiSchema(toolLinkInputSchema, "input") })
  @apiSuccessResponse(200, toOpenApiSchema(toolDirectoryIdResultSchema), "更新的网站 ID")
  updateLink(
    @CurrentUser() user: AuthUser,
    @Param("id", new ZodValidationPipe(idSchema)) id: string,
    @Body(new ZodValidationPipe(toolLinkInputSchema)) body: unknown,
  ) {
    return this.service.updateToolLink(user, BigInt(id), body);
  }

  @Delete("links/:id")
  @MinPrivilege(1)
  @ApiOperation({ summary: "删除工具网站" })
  @apiSuccessResponse(200, toOpenApiSchema(toolDirectoryDeleteResultSchema), "删除结果")
  deleteLink(@Param("id", new ZodValidationPipe(idSchema)) id: string) {
    return this.service.deleteToolLink(BigInt(id));
  }
}
