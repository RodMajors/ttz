import { Module } from "@nestjs/common";
import { NestFactory } from "@nestjs/core";
import { DocumentBuilder, SwaggerModule } from "@nestjs/swagger";
import { describe, expect, it } from "vitest";
import { AnnouncementsController } from "../controller/announcements.controller";
import { AnnouncementsService } from "../service/announcements.service";

@Module({
  controllers: [AnnouncementsController],
  providers: [{ provide: AnnouncementsService, useValue: {} }],
})
class AnnouncementsOpenApiTestModule {}

describe("announcements OpenAPI contract", () => {
  it("documents authentication, inputs, response envelope, and error responses", async () => {
    const app = await NestFactory.create(AnnouncementsOpenApiTestModule, { logger: false });
    try {
      const document = SwaggerModule.createDocument(
        app,
        new DocumentBuilder()
          .setTitle("Test")
          .setVersion("test")
          .addBearerAuth({ type: "http", scheme: "bearer" }, "sessionBearer")
          .addCookieAuth("ttz_session", { type: "apiKey", in: "cookie" }, "sessionCookie")
          .build(),
      );

      const list = document.paths["/announcements"]?.get;
      const create = document.paths["/announcements"]?.post;
      const update = document.paths["/announcements/{id}"]?.patch;
      const listOkResponse = list?.responses["200"] as {
        content?: Record<string, { schema?: unknown }>;
      };
      const createBadRequestResponse = create?.responses["400"] as {
        content?: Record<string, { schema?: unknown }>;
      };
      const inputSchema = document.components?.schemas?.AnnouncementInputDto as
        | { required?: string[]; properties?: Record<string, unknown> }
        | undefined;

      expect(list?.summary).toBe("获取公告列表");
      expect(list?.security).toEqual([{ sessionCookie: [] }, { sessionBearer: [] }]);
      expect(listOkResponse.content?.["application/json"]?.schema).toMatchObject({
        type: "object",
        properties: { data: { type: "array" } },
      });
      expect(create?.requestBody).toBeDefined();
      expect(create?.responses["201"]).toBeDefined();
      expect(create?.responses["403"]).toBeDefined();
      expect(createBadRequestResponse.content?.["application/json"]?.schema).toMatchObject({
        $ref: "#/components/schemas/ApiErrorResponseDto",
      });
      expect(update?.parameters).toEqual(expect.arrayContaining([expect.objectContaining({ name: "id", in: "path" })]));
      expect(update?.responses["404"]).toBeDefined();
      expect(inputSchema).toBeDefined();
      expect(inputSchema?.required).not.toContain("groupIds");
      expect(inputSchema?.properties).toMatchObject({
        audienceType: { enum: ["ALL", "GROUPS"] },
        publishAt: { format: "date-time" },
      });
      expect(document.components?.schemas?.AnnouncementResponseDto).toBeDefined();
    } finally {
      await app.close();
    }
  });
});
