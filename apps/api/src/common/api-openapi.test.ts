import { Module } from "@nestjs/common";
import { NestFactory } from "@nestjs/core";
import { DocumentBuilder, SwaggerModule } from "@nestjs/swagger";
import { describe, expect, it } from "vitest";
import { AttendanceController } from "../attendance/attendance.controller";
import { AttendanceService } from "../attendance/attendance.service";
import { CharactersService } from "../members/characters.service";
import { MembersController } from "../members/members.controller";
import { MembersService } from "../members/members.service";
import { PublicController, SiteSettingsController } from "../public/public.controller";
import { PublicService } from "../public/public.service";
import { RaidProgressController } from "../raid-progress/raid-progress.controller";
import { RaidProgressQueue } from "../raid-progress/raid-progress.queue";
import { RaidProgressService } from "../raid-progress/raid-progress.service";
import { WarcraftLogsController } from "../warcraft-logs/warcraft-logs.controller";
import { WclBindingService } from "../warcraft-logs/wcl-binding.service";
import { WclQueueService } from "../warcraft-logs/wcl-queue.service";
import { WclReportsService } from "../warcraft-logs/wcl-reports.service";

@Module({
  controllers: [
    MembersController,
    PublicController,
    SiteSettingsController,
    AttendanceController,
    WarcraftLogsController,
    RaidProgressController,
  ],
  providers: [
    { provide: MembersService, useValue: {} },
    { provide: CharactersService, useValue: {} },
    { provide: PublicService, useValue: {} },
    { provide: AttendanceService, useValue: {} },
    { provide: WclReportsService, useValue: {} },
    { provide: WclQueueService, useValue: {} },
    { provide: WclBindingService, useValue: {} },
    { provide: RaidProgressService, useValue: {} },
    { provide: RaidProgressQueue, useValue: {} },
  ],
})
class ApiOpenApiTestModule {}

describe("API OpenAPI coverage", () => {
  it("documents member, public, attendance, WCL, and raid-progress endpoints", async () => {
    const app = await NestFactory.create(ApiOpenApiTestModule, { logger: false });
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
      const publicGuild = document.paths["/public/guild"]?.get;
      const members = document.paths["/members"]?.get;
      const report = document.paths["/activities/{id}/wcl-reports"]?.post;
      const raidTimeline = document.paths["/raid-progress/epic-timeline"]?.get;
      const attendance = document.paths["/activities/{id}/attendance"]?.put;

      expect(operations.length).toBeGreaterThan(45);
      expect(operations.every((operation) => Boolean(operation?.summary))).toBe(true);
      expect(publicGuild?.security).toBeUndefined();
      expect(members?.security).toEqual([{ sessionCookie: [] }, { sessionBearer: [] }]);
      expect(report?.requestBody).toBeDefined();
      expect(report?.responses["404"]).toBeDefined();
      expect(attendance?.requestBody).toBeDefined();
      expect(raidTimeline?.security).toBeUndefined();
      expect(raidTimeline?.responses["200"]).toBeDefined();
      expect(document.paths["/site-settings/{key}"]?.put?.requestBody).toBeDefined();
    } finally {
      await app.close();
    }
  });
});
