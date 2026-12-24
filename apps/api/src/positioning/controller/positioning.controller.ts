import { Body, Controller, Get, Inject, Param, Post, Put, Query } from "@nestjs/common";
import { ApiBearerAuth, ApiBody, ApiCookieAuth, ApiOperation, ApiTags } from "@nestjs/swagger";
import { idSchema } from "@ttz/contracts";
import {
  type PositioningFreeBoardInput,
  type PositioningMapInput,
  type PositioningSaveInput,
  positioningBoardIdSchema,
  positioningBoardSchema,
  positioningClassesSchema,
  positioningCreaturesSchema,
  positioningFreeBoardInputSchema,
  positioningMapInputSchema,
  positioningMapSchema,
  positioningMapsSchema,
  positioningMarkersSchema,
  positioningOpenResultSchema,
  positioningPreviewSchema,
  positioningRouteContextSchema,
  positioningSaveSchema,
} from "@ttz/contracts/positioning";
import { CurrentUser, MinPrivilege } from "../../auth/auth.decorators";
import type { AuthUser } from "../../auth/auth.types";
import { apiSuccessResponse, toOpenApiSchema } from "../../common/openapi";
import { ZodValidationPipe } from "../../common/zod-validation.pipe";
import { PositioningService } from "../service/positioning.service";

/** 提供全局会话鉴权的站位 Board 和受管底图 HTTP 适配。 */
@Controller("positioning")
@ApiTags("站位模拟")
@ApiBearerAuth("sessionBearer")
@ApiCookieAuth("sessionCookie")
export class PositioningController {
  constructor(@Inject(PositioningService) private readonly service: PositioningService) {}

  /**
   * 创建或打开管理员维护的 Boss 预案站位板。
   *
   * @param itemId BossStrategyItem 主键。
   * @param viewer 当前会话用户。
   * @returns 可打开工作台的板 UUID。
   * @throws ForbiddenException 当前用户不是管理员。
   */
  @Post("templates/:itemId")
  @MinPrivilege(1)
  @ApiOperation({ summary: "创建或打开已有的预案站位板" })
  @apiSuccessResponse(201, toOpenApiSchema(positioningOpenResultSchema), "预案站位板标识")
  openTemplate(@Param("itemId", new ZodValidationPipe(idSchema)) itemId: string, @CurrentUser() viewer: AuthUser) {
    return this.service.open({ itemId: BigInt(itemId) }, viewer);
  }

  @Post("free")
  @ApiOperation({ summary: "创建自由站位工作台" })
  @ApiBody({ schema: toOpenApiSchema(positioningFreeBoardInputSchema, "input") })
  @apiSuccessResponse(201, toOpenApiSchema(positioningOpenResultSchema), "自由站位工作台标识")
  openFree(
    @Body(new ZodValidationPipe(positioningFreeBoardInputSchema)) input: PositioningFreeBoardInput,
    @CurrentUser() viewer: AuthUser,
  ) {
    return this.service.openFree(input, viewer);
  }

  /**
   * 查询活动中的只读预览及单场板创建能力。
   *
   * @param activityId 活动主键。
   * @param targetId 活动 Boss 目标主键。
   * @param itemId 目标活动预案中的 POSITIONING 内容项主键。
   * @param viewer 当前会话用户。
   * @returns 单场 Board、只读模板 Board，或尚未创建的空状态。
   * @throws NotFoundException 活动目标不属于请求的 Boss/预案。
   */
  @Get("activities/:activityId/targets/:targetId/items/:itemId")
  @ApiOperation({ summary: "读取活动站位预览和本场创建能力" })
  @apiSuccessResponse(200, toOpenApiSchema(positioningPreviewSchema), "已保存的站位预览")
  preview(
    @Param("activityId", new ZodValidationPipe(idSchema)) activityId: string,
    @Param("targetId", new ZodValidationPipe(idSchema)) targetId: string,
    @Param("itemId", new ZodValidationPipe(idSchema)) itemId: string,
    @CurrentUser() viewer: AuthUser,
  ) {
    return this.service.preview(
      { activityId: BigInt(activityId), targetId: BigInt(targetId), itemId: BigInt(itemId) },
      viewer,
    );
  }

  /**
   * 为负责人/管理员创建或返回唯一的本场站位板。
   *
   * @param activityId 活动主键。
   * @param targetId 活动 Boss 目标主键。
   * @param itemId 当前预案下的站位项。
   * @param viewer 当前会话用户。
   * @returns 本场 Board UUID；重复请求返回既有 UUID。
   * @throws ForbiddenException 活动无权编辑。
   * @throws NotFoundException 目标或内容项不匹配。
   */
  @Post("activities/:activityId/targets/:targetId/items/:itemId")
  @ApiOperation({ summary: "创建或打开独立的本场站位板" })
  @apiSuccessResponse(201, toOpenApiSchema(positioningOpenResultSchema), "本场站位板标识")
  openActivity(
    @Param("activityId", new ZodValidationPipe(idSchema)) activityId: string,
    @Param("targetId", new ZodValidationPipe(idSchema)) targetId: string,
    @Param("itemId", new ZodValidationPipe(idSchema)) itemId: string,
    @CurrentUser() viewer: AuthUser,
  ) {
    return this.service.open(
      { activityId: BigInt(activityId), targetId: BigInt(targetId), itemId: BigInt(itemId) },
      viewer,
    );
  }

  /**
   * 读取工作台；活动来源 Board 需附带活动目标上下文。
   *
   * @param id 站位板 UUID。
   * @param query 由活动入口提供的目标 ID；仅独立预案板管理员入口可省略。
   * @param viewer 当前会话用户。
   * @returns 正式保存文档和权限说明。
   * @throws NotFoundException 资源或活动上下文不可见。
   */
  @Get("boards/:id")
  @ApiOperation({ summary: "按出处读取站位工作台" })
  @apiSuccessResponse(200, toOpenApiSchema(positioningBoardSchema), "站位文档及操作权限")
  get(
    @Param("id", new ZodValidationPipe(positioningBoardIdSchema)) id: string,
    @Query(new ZodValidationPipe(positioningRouteContextSchema)) query: { targetId?: string },
    @CurrentUser() viewer: AuthUser,
  ) {
    return this.service.get(id, query.targetId ? BigInt(query.targetId) : undefined, viewer);
  }

  /**
   * 提交一份乐观锁保护的完整文档。
   *
   * @param id 站位板 UUID。
   * @param input 期望 revision 和目标文档。
   * @param viewer 当前会话用户。
   * @returns 保存成功后的 Board revision。
   * @throws ForbiddenException 非管理员/创建者或活动不可编辑。
   * @throws ConflictException 文档 revision 已过期。
   */
  @Put("boards/:id")
  @ApiOperation({ summary: "按修订号保存站位文档" })
  @ApiBody({ schema: toOpenApiSchema(positioningSaveSchema, "input") })
  @apiSuccessResponse(200, toOpenApiSchema(positioningBoardSchema), "新修订的正式站位图")
  save(
    @Param("id", new ZodValidationPipe(positioningBoardIdSchema)) id: string,
    @Body(new ZodValidationPipe(positioningSaveSchema)) input: PositioningSaveInput,
    @CurrentUser() viewer: AuthUser,
  ) {
    return this.service.save(id, input, viewer);
  }

  @Post("boards/:id/copy")
  @ApiOperation({ summary: "复制站位图为当前用户拥有的新工作台" })
  @apiSuccessResponse(201, toOpenApiSchema(positioningOpenResultSchema), "新站位工作台标识")
  copy(@Param("id", new ZodValidationPipe(positioningBoardIdSchema)) id: string, @CurrentUser() viewer: AuthUser) {
    return this.service.copy(id, viewer);
  }

  /**
   * 查看该工作台 Boss 的底图版本。
   *
   * @param id 站位板 UUID。
   * @param viewer 当前会话用户。
   * @returns 已登记的受管地图版本。
   */
  @Get("boards/:id/maps")
  @ApiOperation({ summary: "列出站位图所属 Boss 的受管底图" })
  @apiSuccessResponse(200, toOpenApiSchema(positioningMapsSchema), "可选的地图版本")
  maps(@Param("id", new ZodValidationPipe(positioningBoardIdSchema)) id: string, @CurrentUser() viewer: AuthUser) {
    return this.service.listMaps(id, viewer);
  }

  @Get("assets/classes")
  @ApiOperation({ summary: "列出职业和该职业可切换的专精图标" })
  @apiSuccessResponse(200, toOpenApiSchema(positioningClassesSchema), "职业与专精素材")
  classes() {
    return this.service.listClasses();
  }

  @Get("assets/markers")
  @ApiOperation({ summary: "读取站位团队光柱图标" })
  @apiSuccessResponse(200, toOpenApiSchema(positioningMarkersSchema), "团队光柱素材")
  markers() {
    return this.service.listMarkers();
  }

  @Get("bosses/:bossId/maps")
  @ApiOperation({ summary: "读取自由工作台所选首领的底图" })
  @apiSuccessResponse(200, toOpenApiSchema(positioningMapsSchema), "可选的地图版本")
  bossMaps(@Param("bossId", new ZodValidationPipe(idSchema)) bossId: string) {
    return this.service.listBossMaps(BigInt(bossId));
  }

  @Get("assets/creatures/:bossId")
  @ApiOperation({ summary: "列出站位工作台可用的 Boss/小怪模型素材" })
  @apiSuccessResponse(200, toOpenApiSchema(positioningCreaturesSchema), "生物素材")
  creatures(@Param("bossId", new ZodValidationPipe(idSchema)) bossId: string) {
    return this.service.listCreatures(BigInt(bossId));
  }

  /**
   * 管理员登记已在 COS 中人工上传的底图对象。
   *
   * @param id 站位板 UUID。
   * @param input 对象键和原图像素尺寸。
   * @param viewer 当前会话用户。
   * @returns 新地图版本。
   * @throws BadRequestException 输入对象键不安全或未配置资源 CDN。
   * @throws ForbiddenException 非管理员或来源活动已锁定。
   */
  @Post("boards/:id/maps")
  @MinPrivilege(1)
  @ApiOperation({ summary: "登记已上传的受管站位底图" })
  @ApiBody({ schema: toOpenApiSchema(positioningMapInputSchema, "input") })
  @apiSuccessResponse(201, toOpenApiSchema(positioningMapSchema), "登记后的地图版本")
  registerMap(
    @Param("id", new ZodValidationPipe(positioningBoardIdSchema)) id: string,
    @Body(new ZodValidationPipe(positioningMapInputSchema)) input: PositioningMapInput,
    @CurrentUser() viewer: AuthUser,
  ) {
    return this.service.registerMap(id, input, viewer);
  }
}
