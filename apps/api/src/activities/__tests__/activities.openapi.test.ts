import { Module } from "@nestjs/common";
import { NestFactory } from "@nestjs/core";
import { DocumentBuilder, SwaggerModule } from "@nestjs/swagger";
import { describe, expect, it } from "vitest";
import { ActivitiesController } from "../controller/activities.controller";
import { ActivitiesService } from "../service/activities.service";

@Module({
  controllers: [ActivitiesController],
  providers: [{ provide: ActivitiesService, useValue: {} }],
})
class ActivitiesOpenApiTestModule {}

describe("activities OpenAPI contract", () => {
  it("documents all routes, input schemas, response envelopes, and auth", async () => {
    const app = await NestFactory.create(ActivitiesOpenApiTestModule, { logger: false });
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
      const operations = Object.values(document.paths).flatMap((path) => Object.values(path ?? {}));
      const list = document.paths["/activities"]?.get;
      const create = document.paths["/activities"]?.post;
      const update = document.paths["/activities/{id}"]?.patch;
      const signup = document.paths["/activities/{id}/signups"]?.post;
      const decision = document.paths["/activities/{id}/signups/{signupId}/decision"]?.post;
      const history = document.paths["/activities/{id}/signups/{signupId}/history"]?.get;
      const rosterRead = document.paths["/activities/{id}/roster"]?.get;
      const roster = document.paths["/activities/{id}/roster"]?.put;
      const createResponse = create?.responses["201"] as {
        content?: Record<
          string,
          { schema?: { properties?: Record<string, { properties?: Record<string, unknown> }> } }
        >;
      };
      const signupResponse = signup?.responses["201"] as typeof createResponse;
      const rosterResponse = rosterRead?.responses["200"] as typeof createResponse;
      const requestBody = create?.requestBody as {
        content?: Record<string, { schema?: { properties?: Record<string, unknown> } }>;
      };

      expect(operations).toHaveLength(19);
      expect(document.paths["/activities/mythic-plus/dungeons"]?.get?.summary).toBe("获取当前赛季大秘境地下城");
      expect(operations.every((operation) => Boolean(operation?.summary))).toBe(true);
      expect(list?.summary).toBe("分页查询活动");
      expect(list?.security).toEqual([{ sessionCookie: [] }, { sessionBearer: [] }]);
      expect(list?.parameters?.filter((parameter) => "name" in parameter).map((parameter) => parameter.name)).toEqual(
        expect.arrayContaining(["page", "pageSize", "status", "startDate", "endDate", "raidId", "bossId"]),
      );
      expect(create?.requestBody).toBeDefined();
      expect(requestBody.content?.["application/json"]?.schema?.properties).toHaveProperty("raid");
      expect(createResponse.content?.["application/json"]?.schema?.properties?.data?.properties).toEqual({
        id: expect.any(Object),
      });
      expect(update?.responses["409"]).toBeDefined();
      expect(signup?.requestBody).toBeDefined();
      expect(signupResponse.content?.["application/json"]?.schema?.properties?.data?.properties).toEqual({
        id: expect.any(Object),
      });
      expect(decision?.requestBody).toBeDefined();
      expect(history?.responses["200"]).toBeDefined();
      expect(roster?.responses["200"]).toBeDefined();
      expect(rosterResponse.content?.["application/json"]?.schema?.properties?.data?.properties).toEqual(
        expect.objectContaining({ entries: expect.any(Object), canManage: expect.any(Object) }),
      );
    } finally {
      await app.close();
    }
  });
});
