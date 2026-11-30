import type { ApiResponseOptions, SchemaObject } from "@nestjs/swagger";
import { ApiResponse } from "@nestjs/swagger";
import { z } from "zod";

/** 将 contracts 中的 Zod schema 转成 OpenAPI 3.0 schema，避免文档 DTO 复制运行时校验规则。 */
export function toOpenApiSchema(schema: z.ZodType, io: "input" | "output" = "output") {
  return z.toJSONSchema(schema, { target: "openapi-3.0", io, unrepresentable: "any" }) as SchemaObject;
}

/** 为全局 API 响应拦截器生成统一的成功响应 envelope。 */
export function apiSuccessResponse(status: number, dataSchema: SchemaObject, description: string) {
  const response: ApiResponseOptions = {
    status,
    description,
    schema: {
      type: "object",
      properties: {
        data: dataSchema,
        requestId: { type: "string", nullable: true, description: "请求追踪 ID" },
      },
      required: ["data"],
    },
  };
  return ApiResponse(response);
}

/** 与全局异常过滤器一致的错误响应 envelope。 */
export const API_ERROR_ENVELOPE: SchemaObject = {
  type: "object",
  properties: {
    error: {
      type: "object",
      properties: {
        code: { type: "string", description: "稳定的错误代码" },
        message: { type: "string", description: "错误说明" },
        details: { type: "object", additionalProperties: true, nullable: true },
      },
      required: ["code", "message"],
    },
    requestId: { type: "string", description: "请求追踪 ID" },
  },
  required: ["error"],
};
