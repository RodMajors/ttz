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
  Query,
  UploadedFile,
  UseInterceptors,
} from "@nestjs/common";
import { FileInterceptor } from "@nestjs/platform-express";
import {
  ApiBearerAuth,
  ApiBody,
  ApiConsumes,
  ApiCookieAuth,
  ApiOperation,
  ApiParam,
  ApiQuery,
  ApiTags,
} from "@nestjs/swagger";
import {
  idSchema,
  publicRaidHighlightsSchema,
  raidHighlightDeleteResultSchema,
  raidHighlightInputSchema,
  raidHighlightListSchema,
  raidHighlightSchema,
  raidHighlightUpdateSchema,
} from "@ttz/contracts";
import type { z } from "zod";
import { CurrentUser, MinPrivilege, Public } from "../auth/auth.decorators";
import type { AuthUser } from "../auth/auth.types";
import { type GuildImage, maxHighlightBytes } from "../common/guild-media-storage.service";
import { apiSuccessResponse, toOpenApiSchema } from "../common/openapi";
import { ZodValidationPipe } from "../common/zod-validation.pipe";
import { RaidKillHighlightService } from "./raid-kill-highlight.service";

@Controller("raid-progress/highlights")
@ApiTags("首杀高光")
export class RaidKillHighlightController {
  constructor(@Inject(RaidKillHighlightService) private readonly highlights: RaidKillHighlightService) {}

  @Get()
  @Public()
  @ApiOperation({ summary: "获取最新启用团本计划的首页首杀图片" })
  @apiSuccessResponse(200, toOpenApiSchema(publicRaidHighlightsSchema), "每个首领最多一张默认图")
  current() {
    return this.highlights.publicHighlights();
  }

  @Get("library")
  @ApiBearerAuth("sessionBearer")
  @ApiCookieAuth("sessionCookie")
  @ApiOperation({ summary: "公会成员查看所有首杀图片" })
  @ApiQuery({ name: "progressPlanId", required: false, type: String, description: "团本计划 ID" })
  @apiSuccessResponse(200, toOpenApiSchema(raidHighlightListSchema), "按计划和首领排序的所有首杀图片")
  list(@Query("progressPlanId", new ZodValidationPipe(idSchema.optional())) progressPlanId?: string) {
    return this.highlights.memberHighlights(progressPlanId);
  }

  @Post("upload")
  @MinPrivilege(1)
  @ApiBearerAuth("sessionBearer")
  @ApiCookieAuth("sessionCookie")
  @UseInterceptors(FileInterceptor("image", { limits: { fileSize: maxHighlightBytes, files: 1 } }))
  @ApiConsumes("multipart/form-data")
  @ApiOperation({ summary: "管理员上传首杀图片和可选的 HTTPS 视频链接" })
  @ApiBody({
    schema: {
      type: "object",
      required: ["image", "progressPlanId", "bossId"],
      properties: {
        image: { type: "string", format: "binary" },
        progressPlanId: { type: "string" },
        bossId: { type: "string" },
        videoUrl: { type: "string", format: "uri" },
        isDefault: { type: "boolean" },
      },
    },
  })
  @apiSuccessResponse(201, toOpenApiSchema(raidHighlightSchema), "首杀图片")
  create(
    @CurrentUser() user: AuthUser,
    @Body(new ZodValidationPipe(raidHighlightInputSchema)) body: z.infer<typeof raidHighlightInputSchema>,
    @UploadedFile() file?: GuildImage,
  ) {
    if (!file) throw new BadRequestException("请选择首杀图片");
    return this.highlights.create(body, file, user);
  }

  @Patch(":id")
  @MinPrivilege(1)
  @ApiBearerAuth("sessionBearer")
  @ApiCookieAuth("sessionCookie")
  @ApiParam({ name: "id", description: "首杀图片 ID" })
  @ApiBody({ schema: toOpenApiSchema(raidHighlightUpdateSchema, "input") })
  @ApiOperation({ summary: "更新首杀视频链接或首页默认状态" })
  @apiSuccessResponse(200, toOpenApiSchema(raidHighlightSchema), "更新后的首杀图片")
  update(
    @Param("id", new ZodValidationPipe(idSchema)) id: string,
    @Body(new ZodValidationPipe(raidHighlightUpdateSchema)) body: z.infer<typeof raidHighlightUpdateSchema>,
  ) {
    return this.highlights.update(id, body);
  }

  @Delete(":id")
  @MinPrivilege(1)
  @ApiBearerAuth("sessionBearer")
  @ApiCookieAuth("sessionCookie")
  @ApiParam({ name: "id", description: "首杀图片 ID" })
  @ApiOperation({ summary: "删除首杀图片" })
  @apiSuccessResponse(200, toOpenApiSchema(raidHighlightDeleteResultSchema), "首杀图片删除结果")
  remove(@Param("id", new ZodValidationPipe(idSchema)) id: string) {
    return this.highlights.remove(id);
  }
}
