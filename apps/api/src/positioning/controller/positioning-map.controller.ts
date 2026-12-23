import { Body, Controller, Get, Inject, Param, Post, Put } from "@nestjs/common";
import { ApiBearerAuth, ApiBody, ApiCookieAuth, ApiOperation, ApiParam, ApiTags } from "@nestjs/swagger";
import { idSchema } from "@ttz/contracts";
import {
  type PositioningMapApplyInput,
  positioningMapApplyInputSchema,
  positioningMapRunDetailSchema,
  positioningMapSourcesSchema,
  positioningMapSyncEnqueueSchema,
  positioningMapSyncStatusSchema,
  type RaidPlanSourceInput,
  raidPlanSourceInputSchema,
} from "@ttz/contracts/positioning-map-sync";
import { CurrentUser, MinPrivilege } from "../../auth/auth.decorators";
import type { AuthUser } from "../../auth/auth.types";
import { apiSuccessResponse, toOpenApiSchema } from "../../common/openapi";
import { ZodValidationPipe } from "../../common/zod-validation.pipe";
import { PositioningMapSyncService } from "../service/positioning-map-sync.service";

/** 提供管理员使用的 RaidPlan 地图来源、预览、审核和应用接口。 */
@Controller("positioning/map-sync")
@ApiTags("站位底图同步")
@ApiBearerAuth("sessionBearer")
@ApiCookieAuth("sessionCookie")
@MinPrivilege(1)
export class PositioningMapController {
  constructor(@Inject(PositioningMapSyncService) private readonly service: PositioningMapSyncService) {}

  @Get("sources")
  @ApiOperation({ summary: "列出已配置的 RaidPlan 地图来源" })
  @apiSuccessResponse(200, toOpenApiSchema(positioningMapSourcesSchema), "地图来源配置")
  sources() {
    return this.service.listSources();
  }

  @Put("sources/:raidId")
  @ApiOperation({ summary: "配置一个团本的 RaidPlan path" })
  @ApiParam({ name: "raidId", description: "TTZ 团本 ID" })
  @ApiBody({ schema: toOpenApiSchema(raidPlanSourceInputSchema, "input") })
  @apiSuccessResponse(200, toOpenApiSchema(positioningMapSourcesSchema.element), "地图来源配置")
  configure(
    @Param("raidId", new ZodValidationPipe(idSchema)) raidId: string,
    @Body(new ZodValidationPipe(raidPlanSourceInputSchema)) input: RaidPlanSourceInput,
  ) {
    return this.service.configureSource(BigInt(raidId), input);
  }

  @Post("sources/:raidId/preview")
  @ApiOperation({ summary: "刷新 RaidPlan 目录并生成待审核候选" })
  @ApiParam({ name: "raidId", description: "TTZ 团本 ID" })
  @apiSuccessResponse(201, toOpenApiSchema(positioningMapSyncEnqueueSchema), "预览任务")
  preview(@Param("raidId", new ZodValidationPipe(idSchema)) raidId: string, @CurrentUser() viewer: AuthUser) {
    return this.service.preview(BigInt(raidId), viewer);
  }

  @Get("runs/:runId")
  @ApiOperation({ summary: "查看地图同步候选及审计结果" })
  @apiSuccessResponse(200, toOpenApiSchema(positioningMapRunDetailSchema), "同步运行详情")
  run(@Param("runId", new ZodValidationPipe(idSchema)) runId: string) {
    return this.service.getRun(BigInt(runId));
  }

  @Post("runs/:runId/apply")
  @ApiOperation({ summary: "显式应用已匹配的地图候选并上传 COS" })
  @ApiBody({ schema: toOpenApiSchema(positioningMapApplyInputSchema, "input") })
  @apiSuccessResponse(201, toOpenApiSchema(positioningMapSyncEnqueueSchema), "应用任务")
  apply(
    @Param("runId", new ZodValidationPipe(idSchema)) runId: string,
    @Body(new ZodValidationPipe(positioningMapApplyInputSchema)) input: PositioningMapApplyInput,
    @CurrentUser() viewer: AuthUser,
  ) {
    return this.service.apply(BigInt(runId), input, viewer);
  }

  @Get("jobs/:jobId")
  @ApiOperation({ summary: "查询地图同步任务状态" })
  @apiSuccessResponse(200, toOpenApiSchema(positioningMapSyncStatusSchema), "队列任务状态")
  status(@Param("jobId") jobId: string) {
    return this.service.getQueueStatus(jobId);
  }
}
