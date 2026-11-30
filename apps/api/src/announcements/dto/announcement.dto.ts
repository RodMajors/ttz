import { ApiProperty, ApiPropertyOptional } from "@nestjs/swagger";

/** 公告创建与更新请求的 OpenAPI 描述；请求的实际校验由共享 Zod schema 执行。 */
export class AnnouncementInputDto {
  @ApiProperty({ type: String, description: "公告标题", minLength: 2, maxLength: 128, example: "本周开荒安排" })
  title!: string;

  @ApiProperty({
    type: String,
    description: "公告正文，支持 Markdown",
    minLength: 1,
    maxLength: 50_000,
    example: "周四晚 20:00 集合。",
  })
  content!: string;

  @ApiProperty({ type: String, description: "公告状态", enum: ["DRAFT", "ACTIVE", "ARCHIVED"] })
  status!: "DRAFT" | "ACTIVE" | "ARCHIVED";

  @ApiProperty({ type: String, description: "投放范围", enum: ["ALL", "GROUPS"] })
  audienceType!: "ALL" | "GROUPS";

  @ApiPropertyOptional({
    description: "目标身份组 ID；省略时默认为空数组，GROUPS 范围至少需要一个",
    type: [String],
    maxItems: 50,
    example: ["2", "5"],
    default: [],
  })
  groupIds!: string[];

  @ApiPropertyOptional({ type: Boolean, description: "是否置顶", default: false })
  isPinned!: boolean;

  @ApiProperty({
    type: String,
    description: "发布时间（ISO 8601）",
    format: "date-time",
    example: "2026-11-30T12:00:00.000Z",
  })
  publishAt!: string;

  @ApiPropertyOptional({
    type: String,
    description: "到期时间（ISO 8601）；null 表示永不过期",
    format: "date-time",
    nullable: true,
  })
  expireAt?: string | null;
}

/** 公告查询/写入接口返回的数据项，不含全局 API envelope。 */
export class AnnouncementResponseDto {
  @ApiProperty({ type: String, description: "公告 ID", example: "123" })
  id!: string;

  @ApiProperty({ type: String, description: "公告标题" })
  title!: string;

  @ApiProperty({ type: String, description: "公告正文，支持 Markdown" })
  content!: string;

  @ApiProperty({ type: String, description: "公告状态", enum: ["DRAFT", "ACTIVE", "ARCHIVED"] })
  status!: "DRAFT" | "ACTIVE" | "ARCHIVED";

  @ApiProperty({ type: String, description: "投放范围", enum: ["ALL", "GROUPS"] })
  audienceType!: "ALL" | "GROUPS";

  @ApiProperty({ type: Boolean, description: "是否置顶" })
  isPinned!: boolean;

  @ApiProperty({ type: String, description: "发布时间", format: "date-time" })
  publishAt!: string;

  @ApiProperty({ type: String, description: "到期时间；null 表示永不过期", format: "date-time", nullable: true })
  expireAt!: string | null;

  @ApiProperty({ type: String, description: "创建时间", format: "date-time" })
  createdAt!: string;

  @ApiProperty({ type: String, description: "最后更新时间", format: "date-time" })
  updatedAt!: string;

  @ApiProperty({ type: [String], description: "目标身份组 ID 列表" })
  groupIds!: string[];

  @ApiProperty({ type: Boolean, description: "当前用户是否可以管理此公告" })
  canManage!: boolean;
}

/** 单个 API 错误字段。 */
export class ApiErrorDto {
  @ApiProperty({ type: String, description: "稳定的错误代码", example: "REQUEST_FAILED" })
  code!: string;

  @ApiProperty({ type: String, description: "面向调用方的错误说明", example: "请求参数不符合要求" })
  message!: string;

  @ApiPropertyOptional({
    description: "可选的校验或业务错误详情",
    type: Object,
    additionalProperties: true,
  })
  details?: Record<string, unknown>;
}

/** 全局异常过滤器使用的错误响应 envelope。 */
export class ApiErrorResponseDto {
  @ApiProperty({ type: () => ApiErrorDto })
  error!: ApiErrorDto;

  @ApiPropertyOptional({ type: String, description: "本次请求的追踪 ID" })
  requestId?: string;
}
