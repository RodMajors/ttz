import { Body, Controller, Get, Inject, Param, Put } from "@nestjs/common";
import {
  ApiBadRequestResponse,
  ApiBearerAuth,
  ApiBody,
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
  publicProgressSchema,
  publicSiteSettingSchema,
  recruitmentSettingSchema,
  siteSettingKeySchema,
  siteSettingValueSchema,
  toolLinksSettingSchema,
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
  @ApiOperation({ summary: "获取公会工具链接" })
  @apiSuccessResponse(200, toOpenApiSchema(toolLinksSettingSchema), "工具链接配置")
  tools() {
    return this.service.getSetting("tool_links");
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
  @ApiParam({ name: "key", enum: ["guild_profile", "recruitment", "contact", "tool_links"] })
  @apiSuccessResponse(200, toOpenApiSchema(publicSiteSettingSchema), "配置值结构由 key 决定")
  get(@Param("key", new ZodValidationPipe(siteSettingKeySchema)) key: string) {
    return this.service.getSetting(key);
  }

  @Put(":key")
  @MinPrivilege(1)
  @ApiOperation({ summary: "更新站点配置", description: "按配置键选择对应 schema 校验并保存结构化配置。" })
  @ApiParam({ name: "key", enum: ["guild_profile", "recruitment", "contact", "tool_links"] })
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
