import { Body, Controller, Get, Inject, Param, Put, Query } from "@nestjs/common";
import {
  ApiBadRequestResponse,
  ApiBearerAuth,
  ApiBody,
  ApiCookieAuth,
  ApiForbiddenResponse,
  ApiOperation,
  ApiParam,
  ApiQuery,
  ApiTags,
  ApiUnauthorizedResponse,
} from "@nestjs/swagger";
import { attendanceBatchSchema, attendanceQuerySchema, idSchema } from "@ttz/contracts";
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

  @Get("attendance/summary")
  @ApiOperation({ summary: "查询出勤统计", description: "普通成员只能查询本人；管理员可按成员和身份组筛选。" })
  @ApiQuery({ name: "memberId", required: false, type: String })
  @ApiQuery({ name: "groupId", required: false, type: String })
  @ApiQuery({ name: "from", required: false, type: String, format: "date-time" })
  @ApiQuery({ name: "to", required: false, type: String, format: "date-time" })
  @apiSuccessResponse(200, { type: "object", additionalProperties: true }, "出勤统计")
  summary(
    @CurrentUser() user: AuthUser,
    @Query(new ZodValidationPipe(attendanceQuerySchema)) query: {
      memberId?: string;
      groupId?: string;
      from?: string;
      to?: string;
    },
  ) {
    return this.attendance.summary(user, {
      memberId: query.memberId ? BigInt(query.memberId) : undefined,
      groupId: query.groupId ? BigInt(query.groupId) : undefined,
      from: query.from ? new Date(query.from) : undefined,
      to: query.to ? new Date(query.to) : undefined,
    });
  }

  @Get("activities/:id/attendance")
  @ApiOperation({ summary: "查询活动出勤记录" })
  @ApiParam({ name: "id", description: "活动 ID" })
  @apiSuccessResponse(200, { type: "object", additionalProperties: true }, "活动出勤记录")
  activityRecords(@CurrentUser() user: AuthUser, @Param("id", new ZodValidationPipe(idSchema)) id: string) {
    return this.attendance.activityRecords(BigInt(id), user);
  }
  @Put("activities/:id/attendance")
  @ApiOperation({ summary: "批量更新活动出勤", description: "由活动负责人或管理员维护活动成员出勤记录。" })
  @ApiParam({ name: "id", description: "活动 ID" })
  @ApiBody({ schema: toOpenApiSchema(attendanceBatchSchema, "input") })
  @apiSuccessResponse(200, { type: "object", additionalProperties: true }, "更新结果")
  put(
    @CurrentUser() user: AuthUser,
    @Param("id", new ZodValidationPipe(idSchema)) id: string,
    @Body(new ZodValidationPipe(attendanceBatchSchema)) body: {
      records: Array<{
        userId: string;
        characterId?: string | null;
        status: "UNKNOWN" | "PRESENT" | "LATE" | "EXCUSED_ABSENCE" | "UNEXCUSED_ABSENCE" | "BENCH" | "NOT_SIGNED_UP";
        note?: string | null;
      }>;
    },
  ) {
    return this.attendance.put(BigInt(id), body.records, user);
  }
}
