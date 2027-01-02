import {
  BadRequestException,
  Body,
  Controller,
  Get,
  Headers,
  Inject,
  NotFoundException,
  Param,
  Patch,
  Post,
  Put,
  Req,
  Res,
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
  ApiCreatedResponse,
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiOperation,
  ApiParam,
  ApiTags,
  ApiUnauthorizedResponse,
} from "@nestjs/swagger";
import {
  authLogoutResultSchema,
  authSessionResultSchema,
  authUserSchema,
  idSchema,
  type MemberProfileInput,
  memberProfileSchema,
  qrSessionProofSchema,
  qrSessionSchema,
  qrSessionStatusSchema,
  refreshTokenSchema,
  type WechatCodeLoginInput,
  type WechatLoginConsentInput,
  type WechatProfileInput,
  wechatCodeLoginSchema,
  wechatLoginConsentSchema,
  wechatProfileSchema,
} from "@ttz/contracts";
import type { Request, Response } from "express";
import { API_ERROR_ENVELOPE, toOpenApiSchema } from "../common/openapi";
import { ZodValidationPipe } from "../common/zod-validation.pipe";
import { AllowUnapproved, CurrentUser, Public } from "./auth.decorators";
import { AuthService } from "./auth.service";
import type { AuthRequest, AuthUser } from "./auth.types";
import { type AvatarFile, AvatarStorageService } from "./avatar-storage.service";

@Controller("auth")
@ApiTags("认证与个人资料")
@ApiBadRequestResponse({ schema: API_ERROR_ENVELOPE, description: "请求字段或上传文件无效" })
@ApiUnauthorizedResponse({ schema: API_ERROR_ENVELOPE, description: "登录凭证或会话无效" })
export class AuthController {
  constructor(
    @Inject(AuthService) private readonly auth: AuthService,
    @Inject(AvatarStorageService) private readonly avatarStorage: AvatarStorageService,
  ) {}

  @Public()
  @Post(["wechat/code-login", "wechat/sign-in"])
  @ApiOperation({ summary: "微信登录，未完善身份时返回 WECHAT_PROFILE_REQUIRED，不创建用户或会话" })
  @ApiBody({ schema: toOpenApiSchema(wechatCodeLoginSchema, "input") })
  @ApiCreatedResponse({ schema: toOpenApiSchema(authSessionResultSchema) })
  codeLogin(@Body(new ZodValidationPipe(wechatCodeLoginSchema)) body: WechatCodeLoginInput) {
    return this.auth.loginWithWechat(body);
  }

  @Public()
  @Post("wechat/complete-login")
  @ApiOperation({
    summary: "确认微信昵称和头像后完成登录",
    description: "首次提交采用 multipart/form-data，头像字段为 avatar，最大 2 MiB。已有头像时可使用 JSON。",
  })
  @ApiConsumes("multipart/form-data", "application/json")
  @ApiBody({
    schema: {
      type: "object",
      required: ["code", "consent"],
      properties: {
        code: { type: "string" },
        consent: { type: "string", enum: ["yes"] },
        wxNickname: { type: "string" },
        avatar: { type: "string", format: "binary" },
      },
    },
  })
  @ApiCreatedResponse({ schema: toOpenApiSchema(authSessionResultSchema) })
  @UseInterceptors(FileInterceptor("avatar", { limits: { fileSize: 2 * 1024 * 1024, fields: 3, files: 1 } }))
  completeLogin(
    @Body(new ZodValidationPipe(wechatLoginConsentSchema)) body: WechatLoginConsentInput,
    @UploadedFile() file?: AvatarFile,
  ) {
    return this.auth.loginWithWechat(body, file);
  }

  @Public()
  @Get("local-dev-accounts")
  @ApiOperation({ summary: "列出本地开发测试账号", description: "仅开发环境、显式启用且来自本机的请求可用。" })
  @ApiOkResponse({ schema: { type: "array", items: toOpenApiSchema(authUserSchema) } })
  @ApiNotFoundResponse({ schema: API_ERROR_ENVELOPE, description: "当前环境未启用本地登录" })
  async localDevAccounts(@Req() request: Request) {
    if (!isLoopbackRequest(request)) throw new NotFoundException();
    return this.auth.listLocalDevAccounts();
  }

  @Public()
  @Post("local-dev-login/:accountId")
  @ApiOperation({ summary: "以指定本地开发测试账号登录", description: "仅开发环境、显式启用且来自本机的请求可用。" })
  @ApiParam({ name: "accountId", description: "本地测试账号 ID" })
  @ApiCreatedResponse({ schema: toOpenApiSchema(authUserSchema) })
  @ApiNotFoundResponse({ schema: API_ERROR_ENVELOPE, description: "当前环境未启用本地登录" })
  async localDevAccountLogin(
    @Req() request: Request,
    @Param("accountId", new ZodValidationPipe(idSchema)) accountId: string,
    @Res({ passthrough: true }) response: Response,
  ) {
    if (!isLoopbackRequest(request)) throw new NotFoundException();
    const result = await this.auth.loginWithLocalDevAccount(0, accountId);
    setSessionCookie(response, result.accessToken);
    return result.user;
  }

  @Public()
  @Post("local-dev-login")
  @ApiOperation({ summary: "本地开发环境登录", description: "仅显式启用的开发环境及 loopback 请求可用。" })
  @ApiCreatedResponse({ schema: toOpenApiSchema(authUserSchema) })
  @ApiNotFoundResponse({ schema: API_ERROR_ENVELOPE, description: "当前环境未启用本地登录" })
  async localDevLogin(@Req() request: Request, @Res({ passthrough: true }) response: Response) {
    if (!isLoopbackRequest(request)) throw new NotFoundException();
    const result = await this.auth.loginWithLocalDevAccount(0);
    setSessionCookie(response, result.accessToken);
    return result.user;
  }

  @Public()
  @Post("local-dev-token")
  @ApiOperation({ summary: "获取本地开发访问令牌", description: "仅显式启用的开发环境及 loopback 请求可用。" })
  @ApiCreatedResponse({ schema: toOpenApiSchema(authSessionResultSchema) })
  async localDevToken(@Req() request: Request) {
    if (!isLoopbackRequest(request)) throw new NotFoundException();
    return this.auth.loginWithLocalDevAccount(1);
  }

  @Public()
  @Post("token/refresh")
  @ApiOperation({ summary: "轮换刷新令牌" })
  @ApiBody({ schema: toOpenApiSchema(refreshTokenSchema, "input") })
  @ApiCreatedResponse({ schema: toOpenApiSchema(authSessionResultSchema) })
  refresh(@Body(new ZodValidationPipe(refreshTokenSchema)) body: { refreshToken: string }) {
    return this.auth.refresh(body.refreshToken);
  }

  @AllowUnapproved()
  @Post("logout")
  @ApiBearerAuth("sessionBearer")
  @ApiCookieAuth("sessionCookie")
  @ApiOperation({ summary: "注销当前会话" })
  @ApiCreatedResponse({ schema: toOpenApiSchema(authLogoutResultSchema) })
  async logout(@Req() request: AuthRequest, @Res({ passthrough: true }) response: Response) {
    clearSessionCookie(response);
    return this.auth.revoke(request.authSessionId);
  }

  @AllowUnapproved()
  @Get("me")
  @ApiBearerAuth("sessionBearer")
  @ApiCookieAuth("sessionCookie")
  @ApiOperation({ summary: "获取当前登录用户" })
  @ApiOkResponse({ schema: toOpenApiSchema(authUserSchema) })
  me(@CurrentUser() user: AuthUser) {
    return { ...user, id: user.id.toString() };
  }

  @AllowUnapproved()
  @Post("membership-application")
  @ApiBearerAuth("sessionBearer")
  @ApiCookieAuth("sessionCookie")
  @ApiOperation({ summary: "访客申请入会或被拒绝后重新申请" })
  @ApiBody({ schema: toOpenApiSchema(memberProfileSchema, "input") })
  @ApiCreatedResponse({ schema: toOpenApiSchema(authUserSchema) })
  applyForMembership(
    @CurrentUser() user: AuthUser,
    @Body(new ZodValidationPipe(memberProfileSchema)) body: MemberProfileInput,
  ) {
    return this.auth.applyForMembership(user, body);
  }

  @AllowUnapproved()
  @Patch("profile")
  @ApiBearerAuth("sessionBearer")
  @ApiCookieAuth("sessionCookie")
  @ApiOperation({ summary: "更新个人资料" })
  @ApiBody({ schema: toOpenApiSchema(memberProfileSchema, "input") })
  @ApiOkResponse({ schema: toOpenApiSchema(authUserSchema) })
  profile(@CurrentUser() user: AuthUser, @Body(new ZodValidationPipe(memberProfileSchema)) body: MemberProfileInput) {
    return this.auth.updateProfile(user, body);
  }

  @AllowUnapproved()
  @Put("profile")
  @ApiBearerAuth("sessionBearer")
  @ApiCookieAuth("sessionCookie")
  @ApiOperation({ summary: "更新个人资料（小程序兼容接口）" })
  @ApiBody({ schema: toOpenApiSchema(memberProfileSchema, "input") })
  @ApiOkResponse({ schema: toOpenApiSchema(authUserSchema) })
  profileFromMiniapp(
    @CurrentUser() user: AuthUser,
    @Body(new ZodValidationPipe(memberProfileSchema)) body: MemberProfileInput,
  ) {
    return this.auth.updateProfile(user, body);
  }

  @AllowUnapproved()
  @Put("wechat-profile")
  @ApiBearerAuth("sessionBearer")
  @ApiCookieAuth("sessionCookie")
  @ApiOperation({ summary: "首次设置微信昵称" })
  @ApiBody({ schema: toOpenApiSchema(wechatProfileSchema, "input") })
  @ApiOkResponse({ schema: toOpenApiSchema(authUserSchema) })
  updateWechatProfile(
    @CurrentUser() user: AuthUser,
    @Body(new ZodValidationPipe(wechatProfileSchema)) body: WechatProfileInput,
  ) {
    return this.auth.updateWechatProfile(user.id, body);
  }

  @AllowUnapproved()
  @Post("avatar")
  @ApiBearerAuth("sessionBearer")
  @ApiCookieAuth("sessionCookie")
  @ApiOperation({ summary: "上传头像", description: "multipart/form-data，最大 2 MiB。" })
  @ApiCreatedResponse({ schema: toOpenApiSchema(authUserSchema) })
  @UseInterceptors(FileInterceptor("avatar", { limits: { fileSize: 2 * 1024 * 1024 } }))
  async uploadAvatar(@CurrentUser() user: AuthUser, @UploadedFile() file?: AvatarFile) {
    if (!file) throw new BadRequestException("请选择头像图片");
    const uploaded = await this.avatarStorage.upload(user.id, file);
    try {
      return await this.auth.updateAvatar(user.id, uploaded.url);
    } catch (error) {
      await this.avatarStorage.remove(uploaded.key).catch(() => undefined);
      throw error;
    }
  }

  @Public()
  @Post("qr-sessions")
  @ApiOperation({ summary: "创建扫码登录会话" })
  @ApiCreatedResponse({ schema: toOpenApiSchema(qrSessionSchema) })
  createQrSession() {
    return this.auth.createQrSession();
  }

  @Public()
  @Get("qr-sessions/:loginNo")
  @ApiOperation({ summary: "轮询扫码登录状态", description: "必须提供创建会话时返回的 browserSecret 请求头。" })
  @ApiParam({ name: "loginNo", description: "扫码登录会话编号" })
  @ApiOkResponse({ schema: toOpenApiSchema(qrSessionStatusSchema) })
  async pollQrSession(
    @Param("loginNo") loginNo: string,
    @Headers("x-ttz-browser-secret") browserSecret: string,
    @Res({ passthrough: true }) response: Response,
  ) {
    const result = await this.auth.pollQr(loginNo, browserSecret);
    if (result.status !== "CONFIRMED") return result;
    setSessionCookie(response, result.session.accessToken);
    return { status: result.status };
  }

  @AllowUnapproved()
  @Post("qr-sessions/:loginNo/scan")
  @ApiBearerAuth("sessionBearer")
  @ApiCookieAuth("sessionCookie")
  @ApiOperation({ summary: "扫描网页扫码登录二维码" })
  @ApiParam({ name: "loginNo", description: "扫码登录会话编号" })
  @ApiBody({ schema: toOpenApiSchema(qrSessionProofSchema, "input") })
  @ApiCreatedResponse({ schema: toOpenApiSchema(qrSessionStatusSchema) })
  scanQr(
    @Param("loginNo") loginNo: string,
    @CurrentUser() user: AuthUser,
    @Body(new ZodValidationPipe(qrSessionProofSchema)) body: { nonce: string },
  ) {
    return this.auth.scanQr(loginNo, body.nonce, user);
  }

  @AllowUnapproved()
  @Post("qr-sessions/:loginNo/confirm")
  @ApiBearerAuth("sessionBearer")
  @ApiCookieAuth("sessionCookie")
  @ApiOperation({ summary: "确认网页扫码登录" })
  @ApiParam({ name: "loginNo", description: "扫码登录会话编号" })
  @ApiCreatedResponse({ schema: toOpenApiSchema(qrSessionStatusSchema) })
  confirmQr(@Param("loginNo") loginNo: string, @CurrentUser() user: AuthUser) {
    return this.auth.confirmQr(loginNo, user);
  }

  @AllowUnapproved()
  @Post("qr-sessions/:loginNo/cancel")
  @ApiBearerAuth("sessionBearer")
  @ApiCookieAuth("sessionCookie")
  @ApiOperation({ summary: "取消网页扫码登录" })
  @ApiParam({ name: "loginNo", description: "扫码登录会话编号" })
  @ApiCreatedResponse({ schema: toOpenApiSchema(qrSessionStatusSchema) })
  cancelQr(@Param("loginNo") loginNo: string, @CurrentUser() user: AuthUser) {
    return this.auth.cancelQr(loginNo, user);
  }
}

function setSessionCookie(response: Response, token: string) {
  response.cookie(cookieName(), token, {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "strict",
    path: "/",
    maxAge: Number(process.env.SESSION_TTL_SECONDS ?? 604_800) * 1000,
  });
}

function clearSessionCookie(response: Response) {
  response.clearCookie(cookieName(), {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "strict",
    path: "/",
  });
}

function cookieName() {
  return process.env.SESSION_COOKIE_NAME ?? "ttz_session";
}

function isLoopbackRequest(request: Request) {
  const address = request.socket.remoteAddress?.toLowerCase().replace(/^::ffff:/, "");
  const loopbackAddress = address === "::1" || Boolean(address?.startsWith("127."));
  const hostHeader = request.headers.host;
  if (!hostHeader) return false;
  let host = "";
  try {
    host = new URL(`http://${hostHeader}`).hostname.toLowerCase().replace(/^\[|\]$/g, "");
  } catch {
    return false;
  }
  return loopbackAddress && (host === "localhost" || host === "::1" || host.startsWith("127."));
}
