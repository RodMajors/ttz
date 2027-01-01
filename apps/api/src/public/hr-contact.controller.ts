import { BadRequestException, Body, Controller, Get, Inject, Put, UploadedFile, UseInterceptors } from "@nestjs/common";
import { FileInterceptor } from "@nestjs/platform-express";
import { ApiBearerAuth, ApiBody, ApiConsumes, ApiCookieAuth, ApiOperation, ApiTags } from "@nestjs/swagger";
import {
  HR_ACCESS,
  HR_GROUP,
  hrContactConfigSchema,
  hrContactHistorySchema,
  hrContactUpsertSchema,
  publicHrContactSchema,
} from "@ttz/contracts";
import type { z } from "zod";
import { CurrentUser, Public, RequirePrivilegeOrGuildGroup } from "../auth/auth.decorators";
import type { AuthUser } from "../auth/auth.types";
import { type GuildImage, maxQrBytes } from "../common/guild-media-storage.service";
import { apiSuccessResponse, toOpenApiSchema } from "../common/openapi";
import { ZodValidationPipe } from "../common/zod-validation.pipe";
import { HrContactService } from "./hr-contact.service";

const requireHr = () => RequirePrivilegeOrGuildGroup(HR_ACCESS.minPrivilege, HR_GROUP.code, { groupId: HR_GROUP.id });

@Controller("recruitment/hr-contact")
@ApiTags("HR 招募联系方式")
export class HrContactController {
  constructor(@Inject(HrContactService) private readonly contacts: HrContactService) {}

  @Get()
  @Public()
  @ApiOperation({ summary: "读取当前对外展示的 HR 微信二维码" })
  @apiSuccessResponse(200, toOpenApiSchema(publicHrContactSchema), "当前有效联系人，未配置时为空")
  current() {
    return this.contacts.current();
  }

  @Get("admin")
  @requireHr()
  @ApiBearerAuth("sessionBearer")
  @ApiCookieAuth("sessionCookie")
  @ApiOperation({ summary: "管理员或 HR 查看当前招募联系人配置" })
  @apiSuccessResponse(200, toOpenApiSchema(hrContactConfigSchema.nullable()), "当前有效联系人，未配置时为空")
  config() {
    return this.contacts.config();
  }

  @Get("history")
  @requireHr()
  @ApiBearerAuth("sessionBearer")
  @ApiCookieAuth("sessionCookie")
  @ApiOperation({ summary: "管理员或 HR 查看二维码变更历史" })
  @apiSuccessResponse(200, toOpenApiSchema(hrContactHistorySchema), "历次发布的二维码、所属 HR 与操作人")
  history() {
    return this.contacts.history();
  }

  @Put("admin")
  @requireHr()
  @ApiBearerAuth("sessionBearer")
  @ApiCookieAuth("sessionCookie")
  @UseInterceptors(FileInterceptor("image", { limits: { fileSize: maxQrBytes, files: 1 } }))
  @ApiConsumes("multipart/form-data")
  @ApiBody({
    schema: {
      type: "object",
      required: ["ownerUserId", "image"],
      properties: { ownerUserId: { type: "string" }, image: { type: "string", format: "binary" } },
    },
  })
  @ApiOperation({ summary: "管理员或 HR 上传微信名片并保存历史" })
  @apiSuccessResponse(200, toOpenApiSchema(hrContactConfigSchema), "更新后的 HR 联系人")
  save(
    @CurrentUser() actor: AuthUser,
    @Body(new ZodValidationPipe(hrContactUpsertSchema)) input: z.infer<typeof hrContactUpsertSchema>,
    @UploadedFile() file?: GuildImage,
  ) {
    if (!file) throw new BadRequestException("请选择二维码图片");
    return this.contacts.save(actor, BigInt(input.ownerUserId), file);
  }
}
