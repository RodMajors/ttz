import { Module } from "@nestjs/common";
import { NestFactory } from "@nestjs/core";
import { DocumentBuilder, SwaggerModule } from "@nestjs/swagger";
import { describe, expect, it } from "vitest";
import { EncounterCreatureGifStorageService } from "../encounter-creature-gif-storage.service";
import { TacticsController } from "../tactics.controller";
import { TacticsService } from "../tactics.service";

@Module({
  controllers: [TacticsController],
  providers: [
    { provide: TacticsService, useValue: {} },
    { provide: EncounterCreatureGifStorageService, useValue: {} },
  ],
})
class TacticsOpenApiTestModule {}

describe("tactics OpenAPI contract", () => {
  it("documents the additive strategy CRUD and game data APIs with response envelopes and auth", async () => {
    const app = await NestFactory.create(TacticsOpenApiTestModule, { logger: false });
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
      const strategies = document.paths["/tactics/bosses/{bossId}/strategies"]?.get;
      const mechanics = document.paths["/tactics/bosses/{bossId}/mechanics"]?.get;
      const mechanicTree = document.paths["/tactics/bosses/{bossId}/mechanic-tree"]?.get;
      const spells = document.paths["/tactics/spells"]?.get;

      expect(Object.keys(document.paths)).toHaveLength(20);
      expect(strategies?.summary).toBe("按 Boss 查询战术预案");
      expect(strategies?.security).toEqual([{ sessionCookie: [] }, { sessionBearer: [] }]);
      expect(strategies?.responses["200"]).toBeDefined();
      expect(document.paths["/tactics/strategies/manage"]?.get?.security).toEqual([
        { sessionCookie: [] },
        { sessionBearer: [] },
      ]);
      expect(document.paths["/tactics/strategies/manage"]?.get?.responses["200"]).toBeDefined();
      expect(document.paths["/tactics/raids/{raidId}/strategies"]?.get?.responses["200"]).toBeDefined();
      expect(document.paths["/tactics/task-catalog"]?.get?.responses["200"]).toBeDefined();
      expect(mechanics?.parameters?.map((parameter) => ("name" in parameter ? parameter.name : ""))).toEqual(
        expect.arrayContaining(["bossId", "search", "limit"]),
      );
      expect(mechanics?.responses["200"]).toBeDefined();
      expect(mechanicTree?.summary).toBe("获取 Boss 技能手册树");
      expect(mechanicTree?.responses["200"]).toBeDefined();
      expect(spells?.parameters?.map((parameter) => ("name" in parameter ? parameter.name : ""))).toEqual(
        expect.arrayContaining(["search", "sourceType", "limit"]),
      );
      const sourceTypeParameter = spells?.parameters?.find(
        (parameter) => "name" in parameter && parameter.name === "sourceType",
      );
      expect(sourceTypeParameter && "schema" in sourceTypeParameter ? sourceTypeParameter.schema : null).toMatchObject({
        enum: ["ENCOUNTER", "PLAYER", "UNCLASSIFIED"],
      });
      expect(spells?.responses["200"]).toBeDefined();
      expect(document.paths["/tactics/bosses/{bossId}/strategies"]?.post?.responses["201"]).toBeDefined();
      expect(document.paths["/tactics/bosses/{bossId}/creatures"]?.get?.responses["200"]).toBeDefined();
      expect(
        document.paths["/tactics/bosses/{bossId}/creatures/{source}/{creatureId}/gif"]?.post?.responses["201"],
      ).toBeDefined();
      expect(
        document.paths["/tactics/bosses/{bossId}/creatures/{source}/{creatureId}/gif"]?.delete?.responses["200"],
      ).toBeDefined();
      expect(document.paths["/tactics/strategies/{strategyId}"]?.patch?.responses["200"]).toBeDefined();
      expect(document.paths["/tactics/strategies/{strategyId}/status"]?.patch?.responses["200"]).toBeDefined();
      expect(document.paths["/tactics/bosses/{bossId}/default-strategy"]?.put?.responses["200"]).toBeDefined();
      expect(document.paths["/tactics/strategies/{strategyId}/items"]?.post?.responses["201"]).toBeDefined();
      expect(document.paths["/tactics/strategies/{strategyId}/items/{itemId}"]?.put?.responses["200"]).toBeDefined();
      expect(document.paths["/tactics/strategies/{strategyId}/items/{itemId}"]?.delete?.responses["200"]).toBeDefined();
      expect(
        document.paths["/tactics/strategies/{strategyId}/items/{itemId}/restore"]?.patch?.responses["200"],
      ).toBeDefined();
      expect(document.paths["/tactics/activities/{activityId}/execution"]?.get?.responses["200"]).toBeDefined();
      expect(
        document.paths["/tactics/activities/{activityId}/targets/{targetId}/note/images"]?.post?.responses["201"],
      ).toBeDefined();
      expect(
        document.paths["/tactics/activities/{activityId}/targets/{targetId}/items/{itemId}/execution"]?.put?.responses[
          "200"
        ],
      ).toBeDefined();
      expect(
        document.paths["/tactics/activities/{activityId}/targets/{targetId}/note/draft"]?.put?.responses["200"],
      ).toBeDefined();
      expect(
        document.paths["/tactics/activities/{activityId}/targets/{targetId}/note/commit"]?.post?.responses["200"],
      ).toBeDefined();
      expect(
        document.paths["/tactics/activities/{activityId}/targets/{targetId}/note/draft"]?.delete?.responses["200"],
      ).toBeDefined();
    } finally {
      await app.close();
    }
  });
});
