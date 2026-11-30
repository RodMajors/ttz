import { Controller, Get, Inject, Post, Query, Res } from "@nestjs/common";
import {
  ApiBearerAuth,
  ApiCookieAuth,
  ApiCreatedResponse,
  ApiFoundResponse,
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiOperation,
  ApiQuery,
  ApiTags,
  ApiUnauthorizedResponse,
} from "@nestjs/swagger";
import { wclAuthorizeSchema, wclLinkStatusSchema } from "@ttz/contracts";
import type { Response } from "express";
import { CurrentUser, Public } from "../auth/auth.decorators";
import type { AuthUser } from "../auth/auth.types";
import { API_ERROR_ENVELOPE, toOpenApiSchema } from "../common/openapi";
import { WclBindingService } from "./wcl-binding.service";

@Controller("auth/wcl")
@ApiTags("Warcraft Logs 账号授权")
@ApiUnauthorizedResponse({ schema: API_ERROR_ENVELOPE, description: "会话不存在、过期或已撤销" })
export class WclAuthController {
  constructor(@Inject(WclBindingService) private readonly binding: WclBindingService) {}

  @Post("authorize")
  @ApiBearerAuth("sessionBearer")
  @ApiCookieAuth("sessionCookie")
  @ApiOperation({ summary: "开始 Warcraft Logs 账号授权" })
  @ApiCreatedResponse({ schema: toOpenApiSchema(wclAuthorizeSchema) })
  authorize(@CurrentUser() user: AuthUser) {
    return this.binding.authorization(user.id);
  }

  @Get("status")
  @ApiBearerAuth("sessionBearer")
  @ApiCookieAuth("sessionCookie")
  @ApiOperation({ summary: "获取 Warcraft Logs 账号绑定状态" })
  @ApiOkResponse({ schema: toOpenApiSchema(wclLinkStatusSchema) })
  status(@CurrentUser() user: AuthUser) {
    return this.binding.status(user.id);
  }

  @Get("verify")
  @ApiBearerAuth("sessionBearer")
  @ApiCookieAuth("sessionCookie")
  @ApiOperation({ summary: "重新验证已绑定的 Warcraft Logs 账号" })
  @ApiOkResponse({ schema: toOpenApiSchema(wclAuthorizeSchema) })
  @ApiNotFoundResponse({ schema: API_ERROR_ENVELOPE, description: "尚未绑定 Warcraft Logs 账号" })
  verify(@CurrentUser() user: AuthUser) {
    return this.binding.verifyLinkedAccount(user.id);
  }

  @Public()
  @Get("callback")
  @ApiOperation({ summary: "Warcraft Logs OAuth 回调", description: "处理授权服务器回调并重定向回个人资料页面。" })
  @ApiQuery({ name: "code", required: false, type: String })
  @ApiQuery({ name: "state", required: false, type: String })
  @ApiQuery({ name: "error", required: false, type: String })
  @ApiFoundResponse({ description: "处理完成后重定向至 Web 个人资料页" })
  async callback(
    @Query("code") code: string,
    @Query("state") state: string,
    @Query("error") error: string | undefined,
    @Res() response: Response,
  ) {
    const returnUrl = new URL("/dashboard/profile", process.env.WEB_ORIGIN ?? "http://localhost:3000");
    if (error || !code || !state) {
      returnUrl.searchParams.set("wcl", "cancelled");
      return response.redirect(returnUrl.href);
    }
    try {
      const result = await this.binding.callback(code, state);
      returnUrl.searchParams.set("wcl", "success");
      returnUrl.searchParams.set("synced", String(result.synced));
      returnUrl.searchParams.set("conflicts", String(result.conflicts));
    } catch {
      returnUrl.searchParams.set("wcl", "failed");
    }
    return response.redirect(returnUrl.href);
  }
}
