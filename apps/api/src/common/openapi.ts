import type { ApiResponseOptions, SchemaObject } from "@nestjs/swagger";
import { ApiResponse } from "@nestjs/swagger";
import { z } from "zod";

/** 将共享 Zod schema 转为 OpenAPI 3.0，避免另行维护一份字段定义。 */
export function toOpenApiSchema(schema: z.ZodType, io: "input" | "output" = "output") {
  return z.toJSONSchema(schema, { target: "openapi-3.0", io, unrepresentable: "any" }) as SchemaObject;
}

/** 为全局响应拦截器描述统一的成功响应 envelope。 */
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

/** 描述全局异常过滤器返回的错误 envelope。 */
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
