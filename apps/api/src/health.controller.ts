import { Controller, Get, Inject, ServiceUnavailableException } from "@nestjs/common";
import { ApiOperation, ApiServiceUnavailableResponse, ApiTags } from "@nestjs/swagger";

import { healthReadyResponseSchema, healthResponseSchema } from "@ttz/contracts";
import { Public } from "./auth/auth.decorators";
import { API_ERROR_ENVELOPE, apiSuccessResponse, toOpenApiSchema } from "./common/openapi";
import { PrismaService } from "./database/prisma.service";

@Public()
@Controller("health")
@ApiTags("健康检查")
export class HealthController {
  constructor(@Inject(PrismaService) private readonly prisma: PrismaService) {}

  @Get()
  @ApiOperation({ summary: "获取 API 健康状态" })
  @apiSuccessResponse(200, toOpenApiSchema(healthResponseSchema), "API 存活状态")
  getHealth() {
    return this.live();
  }

  @Get("live")
  @ApiOperation({ summary: "存活探针" })
  @apiSuccessResponse(200, toOpenApiSchema(healthResponseSchema), "进程存活状态")
  live() {
    return healthResponseSchema.parse({
      status: "ok",
      service: "ttz-api",
      timestamp: new Date().toISOString(),
    });
  }

  @Get("ready")
  @ApiOperation({ summary: "就绪探针", description: "确认 API 进程可用且数据库连接正常。" })
  @apiSuccessResponse(200, toOpenApiSchema(healthReadyResponseSchema), "服务及数据库依赖就绪")
  @ApiServiceUnavailableResponse({ schema: API_ERROR_ENVELOPE, description: "数据库依赖尚未就绪" })
  async ready() {
    try {
      await this.prisma.$queryRaw`SELECT 1`;
      return { ...this.live(), dependencies: { database: "ok" } };
    } catch {
      throw new ServiceUnavailableException({
        code: "DEPENDENCY_UNAVAILABLE",
        message: "数据库尚未就绪",
        details: { database: "unavailable" },
      });
    }
  }
}
