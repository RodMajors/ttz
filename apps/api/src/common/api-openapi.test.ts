import { Module } from "@nestjs/common";
import { NestFactory } from "@nestjs/core";
import { DocumentBuilder, SwaggerModule } from "@nestjs/swagger";
import { describe, expect, it } from "vitest";
import { AnnouncementsController } from "../announcements/controller/announcements.controller";
import { AnnouncementsService } from "../announcements/service/announcements.service";
import { AttendanceController } from "../attendance/attendance.controller";
import { AttendanceService } from "../attendance/attendance.service";
import { AuthController } from "../auth/auth.controller";
import { AuthService } from "../auth/auth.service";
import { AvatarStorageService } from "../auth/avatar-storage.service";
import { PrismaService } from "../database/prisma.service";
import { HealthController } from "../health.controller";
import { CharactersService } from "../members/characters.service";
import { MembersController } from "../members/members.controller";
import { MembersService } from "../members/members.service";
import { HrContactController } from "../public/hr-contact.controller";
import { HrContactService } from "../public/hr-contact.service";
import { PublicController } from "../public/public.controller";
import { PublicService } from "../public/public.service";
import { RaidProgressController } from "../raid-progress/raid-progress.controller";
import { RaidProgressQueue } from "../raid-progress/raid-progress.queue";
import { RaidProgressService } from "../raid-progress/raid-progress.service";
import { WarcraftLogsController } from "../warcraft-logs/warcraft-logs.controller";
import { WclAuthController } from "../warcraft-logs/wcl-auth.controller";
import { WclBindingService } from "../warcraft-logs/wcl-binding.service";
import { WclQueueService } from "../warcraft-logs/wcl-queue.service";
import { WclReportsService } from "../warcraft-logs/wcl-reports.service";

@Module({
  controllers: [
    MembersController,
    PublicController,
    HrContactController,
    AttendanceController,
    WarcraftLogsController,
    WclAuthController,
    RaidProgressController,
    AuthController,
    AnnouncementsController,
    HealthController,
  ],
  providers: [
    { provide: MembersService, useValue: {} },
    { provide: CharactersService, useValue: {} },
    { provide: PublicService, useValue: {} },
    { provide: HrContactService, useValue: {} },
    { provide: AttendanceService, useValue: {} },
    { provide: WclReportsService, useValue: {} },
    { provide: AuthService, useValue: {} },
    { provide: AvatarStorageService, useValue: {} },
    { provide: AnnouncementsService, useValue: {} },
    { provide: PrismaService, useValue: { $queryRaw: async () => 1 } },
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
      const roster = document.paths["/public/roster"]?.get;
      const hrContact = document.paths["/recruitment/hr-contact"]?.get;
      const members = document.paths["/members"]?.get;
      const report = document.paths["/activities/{id}/wcl-reports"]?.post;
      const raidTimeline = document.paths["/raid-progress/epic-timeline"]?.get;
      const attendance = document.paths["/activities/{id}/attendance"]?.put;
      const planAttendanceSummary = document.paths["/raid-progress/plans/{id}/attendance-summary"]?.get;
      const attendanceRecords = document.paths["/activities/{id}/attendance"]?.get;
      const reportDetail = document.paths["/wcl-reports/{id}"]?.get;
      const planList = document.paths["/raid-progress/plans"]?.get;
      const login = document.paths["/auth/wechat/code-login"]?.post;
      const consentLogin = document.paths["/auth/wechat/complete-login"]?.post;
      const healthReady = document.paths["/health/ready"]?.get;
      const attendanceOk = attendance?.responses["200"] as {
        content?: Record<
          string,
          {
            schema?: {
              properties?: {
                data?: { items?: { properties?: Record<string, unknown> } };
              };
            };
          }
        >;
      };
      const announcementResponse = document.components?.schemas?.AnnouncementResponseDto as {
        properties?: Record<string, { type?: string }>;
      };

      expect(operations.length).toBeGreaterThan(45);
      expect(operations.every((operation) => Boolean(operation?.summary))).toBe(true);
      expect(
        operations.every((operation) =>
          Object.keys(operation?.responses ?? {}).some((status) => /^[23]\d\d$/.test(status)),
        ),
      ).toBe(true);
      expect(roster?.responses["200"]).toBeDefined();
      expect(roster?.security).toBeUndefined();
      expect(hrContact?.responses["200"]).toBeDefined();
      expect(hrContact?.security).toBeUndefined();
      expect(document.paths["/recruitment/hr-contact/admin"]?.put?.requestBody).toBeDefined();
      expect(document.paths["/public/guild"]).toBeUndefined();
      expect(document.paths["/public/recruitment"]).toBeUndefined();
      expect(members?.security).toEqual([{ sessionCookie: [] }, { sessionBearer: [] }]);
      expect(report?.requestBody).toBeDefined();
      expect(report?.responses["404"]).toBeDefined();
      expect(attendance?.requestBody).toBeDefined();
      expect(attendanceOk.content?.["application/json"]?.schema?.properties?.data?.items?.properties).toEqual(
        expect.objectContaining({ activityId: expect.any(Object), recordedAt: expect.any(Object) }),
      );
      expect(planAttendanceSummary?.responses["200"]).toBeDefined();
      expect(planAttendanceSummary?.responses["200"]).toMatchObject({
        content: {
          "application/json": {
            schema: {
              properties: {
                data: { properties: { signupMatrix: { type: "object" }, wclMatrix: { type: "object" } } },
              },
            },
          },
        },
      });
      expect(attendanceRecords?.responses["200"]).toBeDefined();
      expect(reportDetail?.responses["200"]).toMatchObject({
        content: {
          "application/json": {
            schema: {
              properties: { data: { properties: { actors: { type: "array" } } } },
            },
          },
        },
      });
      expect(planList?.responses["200"]).toMatchObject({
        content: {
          "application/json": {
            schema: {
              properties: { data: { type: "array", items: { properties: { bosses: { type: "array" } } } } },
            },
          },
        },
      });
      expect(document.paths["/raid-progress/activities/{id}/snapshots"]).toBeUndefined();
      expect(login?.responses["201"]).toBeDefined();
      const consentLoginBody = consentLogin?.requestBody as { content?: Record<string, { schema?: object }> };
      expect(consentLoginBody.content?.["multipart/form-data"]?.schema).toMatchObject({
        properties: { avatar: { type: "string", format: "binary" } },
      });
      expect(document.paths["/auth/qr-sessions"]?.post?.responses["201"]).toBeDefined();
      expect(healthReady?.security).toBeUndefined();
      expect(healthReady?.responses["503"]).toBeDefined();
      expect(announcementResponse?.properties?.id?.type).toBe("string");
      expect(announcementResponse?.properties?.groupIds?.type).toBe("array");
      expect(raidTimeline?.security).toBeUndefined();
      expect(raidTimeline?.responses["200"]).toBeDefined();
    } finally {
      await app.close();
    }
  });
});
