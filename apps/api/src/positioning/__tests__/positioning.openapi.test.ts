import { Module } from "@nestjs/common";
import { NestFactory } from "@nestjs/core";
import { DocumentBuilder, SwaggerModule } from "@nestjs/swagger";
import { describe, expect, it } from "vitest";
import { PositioningController } from "../controller/positioning.controller";
import { PositioningService } from "../service/positioning.service";

@Module({
  controllers: [PositioningController],
  providers: [{ provide: PositioningService, useValue: {} }],
})
class PositioningOpenApiModule {}

describe("positioning OpenAPI contract", () => {
  it("documents template, activity, viewer, save and map routes with authentication", async () => {
    const app = await NestFactory.create(PositioningOpenApiModule, { logger: false });
    try {
      const document = SwaggerModule.createDocument(
        app,
        new DocumentBuilder()
          .setTitle("test")
          .setVersion("test")
          .addBearerAuth({ type: "http", scheme: "bearer" }, "sessionBearer")
          .addCookieAuth("ttz_session", { type: "apiKey", in: "cookie" }, "sessionCookie")
          .build(),
      );
      expect(Object.keys(document.paths)).toEqual(
        expect.arrayContaining([
          "/positioning/templates/{itemId}",
          "/positioning/activities/{activityId}/targets/{targetId}/items/{itemId}",
          "/positioning/free",
          "/positioning/boards/{id}",
          "/positioning/boards/{id}/maps",
          "/positioning/bosses/{bossId}/maps",
          "/positioning/assets/classes",
          "/positioning/assets/markers",
          "/positioning/assets/creatures/{bossId}",
        ]),
      );
      for (const [path, methods] of Object.entries(document.paths)) {
        expect(path.startsWith("/positioning/")).toBe(true);
        for (const method of Object.values(methods ?? {})) {
          expect(method?.responses["201"] ?? method?.responses["200"]).toBeDefined();
          expect(method?.security).toEqual([{ sessionCookie: [] }, { sessionBearer: [] }]);
        }
      }
      expect(document.paths["/positioning/boards/{id}"]?.put?.requestBody).toBeDefined();
      expect(document.paths["/positioning/free"]?.post?.requestBody).toBeDefined();
      expect(
        document.paths["/positioning/activities/{activityId}/targets/{targetId}/items/{itemId}"]?.get?.responses["200"],
      ).toBeDefined();
    } finally {
      await app.close();
    }
  });
});
