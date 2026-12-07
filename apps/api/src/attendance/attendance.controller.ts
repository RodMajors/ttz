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
  type AttendanceBatchInput,
  attendanceBatchSchema,
  attendanceBatchUpdateResultSchema,
  attendanceRecordListSchema,
  idSchema,
  progressPlanAttendanceSummarySchema,
} from "@ttz/contracts";
import { CurrentUser } from "../auth/auth.decorators";
import type { AuthUser } from "../auth/auth.types";
import { API_ERROR_ENVELOPE, apiSuccessResponse, toOpenApiSchema } from "../common/openapi";
import { ZodValidationPipe } from "../common/zod-validation.pipe";
import { AttendanceService } from "./attendance.service";

@Controller()
@ApiTags("出勤")
@ApiBearerAuth("sessionBearer")
@ApiCookieAuth("sessionCookie")
@ApiBadRequestResponse({ schema: API_ERROR_ENVELOPE, description: "筛选参数或出勤记录无效" })
@ApiUnauthorizedResponse({ schema: API_ERROR_ENVELOPE, description: "会话不存在、过期或已撤销" })
@ApiForbiddenResponse({ schema: API_ERROR_ENVELOPE, description: "当前用户无权查看或修改该活动出勤" })
export class AttendanceController {
  constructor(@Inject(AttendanceService) private readonly attendance: AttendanceService) {}

  @Get("raid-progress/plans/:id/attendance-summary")
  @ApiOperation({
    summary: "查询进度计划报名率与 WCL 出勤率",
    description: "登录成员可查看本人报名率与按计划难度过滤后的 WCL 出勤；管理员可查看所有统计成员的明细矩阵。",
  })
  @ApiParam({ name: "id", description: "进度计划 ID" })
  @apiSuccessResponse(
    200,
    toOpenApiSchema(progressPlanAttendanceSummarySchema),
    "总体报名和难度筛选后出勤统计及成员矩阵",
  )
  progressPlanSummary(@CurrentUser() user: AuthUser, @Param("id", new ZodValidationPipe(idSchema)) id: string) {
    return this.attendance.progressPlanSummary(BigInt(id), user);
  }

  @Get("activities/:id/attendance")
  @ApiOperation({ summary: "查询活动出勤记录" })
  @ApiParam({ name: "id", description: "活动 ID" })
  @apiSuccessResponse(200, toOpenApiSchema(attendanceRecordListSchema), "活动出勤记录与当前用户管理权限")
  activityRecords(@CurrentUser() user: AuthUser, @Param("id", new ZodValidationPipe(idSchema)) id: string) {
    return this.attendance.activityRecords(BigInt(id), user);
  }
  @Put("activities/:id/attendance")
  @ApiOperation({ summary: "批量更新活动出勤", description: "由活动负责人或管理员维护活动成员出勤记录。" })
  @ApiParam({ name: "id", description: "活动 ID" })
  @ApiBody({ schema: toOpenApiSchema(attendanceBatchSchema, "input") })
  @apiSuccessResponse(200, toOpenApiSchema(attendanceBatchUpdateResultSchema), "更新后的出勤记录")
  put(
    @CurrentUser() user: AuthUser,
    @Param("id", new ZodValidationPipe(idSchema)) id: string,
    @Body(new ZodValidationPipe(attendanceBatchSchema)) body: AttendanceBatchInput,
  ) {
    return this.attendance.put(BigInt(id), body.records, user);
  }
}
