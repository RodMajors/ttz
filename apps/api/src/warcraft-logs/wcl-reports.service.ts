import { ConflictException, Inject, Injectable, NotFoundException } from "@nestjs/common";
import { type ApplyWclSuggestionsInput, attendanceStatusSchema, type WclActorMappingInput } from "@ttz/contracts";
import { attendanceCodeToStatus, attendanceStatusToCode } from "../activities/activity.constants";
import type { AuthUser } from "../auth/auth.types";
import { PrismaService } from "../database/prisma.service";
import { WclQueueService } from "./wcl-queue.service";

const REPORT_REGION = "CN";
const REPORT_SERVER_ID = 569;
const MANAGE_ACTIVITY_PRIVILEGE = 1;

/** WCL 报告导入、角色匹配及出勤建议应用用例。 */
@Injectable()
export class WclReportsService {
  constructor(
    @Inject(PrismaService) private readonly prisma: PrismaService,
    @Inject(WclQueueService) private readonly queue: WclQueueService,
  ) {}

  /** 登记或重新排队导入活动报告。
   *
   * @param activityId 目标活动主键。
   * @param reportCode Warcraft Logs 报告代码。
   * @param user 当前会话用户。
   * @returns 报告 ID 与队列任务 ID。
   * @throws NotFoundException 活动不可见，或报告已绑定到另一活动。
   * @remarks 仅活动负责人或管理员可登记；队列未启用时保留队列服务的服务不可用错误。
   */
  async register(activityId: bigint, reportCode: string, user: AuthUser) {
    const activity = await this.prisma.activity.findFirst({ where: { id: activityId, isDeleted: 0 } });
    if (!activity || (activity.creator !== user.id && user.privilege < MANAGE_ACTIVITY_PRIVILEGE)) {
      throw new NotFoundException({ code: "ACTIVITY_NOT_FOUND", message: "活动不存在" });
    }
    const existing = await this.prisma.wclReport.findUnique({ where: { reportCode } });
    if (existing && existing.activityId !== activityId) {
      throw new NotFoundException({ code: "WCL_REPORT_NOT_FOUND", message: "WCL 报告已关联到其他活动" });
    }
    const report = existing
      ? await this.prisma.wclReport.update({
          where: { id: existing.id },
          data: { status: 0, errorMessage: null, createdBy: user.id },
        })
      : await this.prisma.wclReport.create({
          data: { activityId, reportCode, region: REPORT_REGION, serverId: REPORT_SERVER_ID, createdBy: user.id },
        });
    return { reportId: report.id.toString(), ...(await this.queue.enqueue(report.id)) };
  }

  async list(activityId: bigint, user: AuthUser) {
    await this.requireManageableActivity(activityId, user);
    const reports = await this.prisma.wclReport.findMany({ where: { activityId }, orderBy: { createdAt: "desc" } });
    return reports.map(serializeReportSummary);
  }

  async get(reportId: bigint, user: AuthUser) {
    const report = await this.prisma.wclReport.findUnique({
      where: { id: reportId },
      include: {
        activity: { select: { creator: true } },
        actors: { include: { character: { select: { id: true, name: true, serverName: true, userId: true } } } },
        suggestions: { include: { user: { select: { id: true, name: true, guildNickname: true } } } },
      },
    });
    if (!report || (report.activity.creator !== user.id && user.privilege < MANAGE_ACTIVITY_PRIVILEGE)) {
      throw new NotFoundException({ code: "WCL_REPORT_NOT_FOUND", message: "WCL 报告不存在" });
    }
    return {
      ...serializeReportSummary(report),
      activityId: report.activityId.toString(),
      region: report.region,
      serverId: report.serverId,
      summary: isRecord(report.summaryJson) ? report.summaryJson : null,
      actors: report.actors.map((actor) => ({
        actorId: actor.actorId.toString(),
        actorName: actor.actorName,
        realmName: actor.realmName,
        characterId: actor.characterId?.toString() ?? null,
        matchStatus: actor.matchStatus,
        character: actor.character
          ? { id: actor.character.id.toString(), name: actor.character.name, realm: actor.character.serverName }
          : null,
      })),
      suggestions: report.suggestions.map((suggestion) => ({
        userId: suggestion.userId.toString(),
        memberName: suggestion.user.name ?? suggestion.user.guildNickname ?? "TTZ 成员",
        characterId: suggestion.characterId?.toString() ?? null,
        status: attendanceCodeToStatus[suggestion.status] ?? "UNKNOWN",
        appliedAt: suggestion.appliedAt?.toISOString() ?? null,
      })),
    };
  }

  async mapActors(reportId: bigint, mappings: WclActorMappingInput["mappings"], user: AuthUser) {
    const report = await this.requireManageableReport(reportId, user);
    const actorRows = await this.prisma.wclReportActor.findMany({
      where: { reportId: report.id },
      select: { actorId: true, actorName: true, realmName: true },
    });
    for (const mapping of mappings) {
      const actor = actorRows.find((row) => row.actorId === BigInt(mapping.actorId));
      if (!actor) continue;
      let characterId: bigint | null = null;
      let characterUserId: bigint | null = null;
      if (mapping.characterId && !mapping.ignored) {
        characterId = BigInt(mapping.characterId);
        const character = await this.prisma.character.findFirst({
          where: { id: characterId, isRetired: 0, user: { isApproved: 1, status: 1 } },
        });
        if (!character) {
          throw new NotFoundException({ code: "CHARACTER_NOT_FOUND", message: "角色不匹配或不属于当前成员" });
        }
        characterUserId = character.userId;
      }
      await this.prisma.$transaction(async (transaction) => {
        await transaction.wclReportActor.updateMany({
          where: { reportId: report.id, actorId: BigInt(mapping.actorId) },
          data: {
            characterId,
            matchStatus: mapping.ignored ? 2 : characterId ? 1 : 0,
            matchedBy: user.id,
            matchedAt: new Date(),
          },
        });
        if (characterId && characterUserId) {
          const existing = await transaction.wclAttendanceSuggestion.findUnique({
            where: { reportId_userId: { reportId: report.id, userId: characterUserId } },
          });
          if (!existing) {
            await transaction.wclAttendanceSuggestion.create({
              data: { reportId: report.id, userId: characterUserId, characterId, status: 1 },
            });
          } else if (!existing.appliedAt) {
            await transaction.wclAttendanceSuggestion.updateMany({
              where: { id: existing.id, appliedAt: null },
              data: { characterId },
            });
          }
        }
      });
    }
    return { updated: mappings.length };
  }

  /** 将报告建议写入出勤，并保护人工确认记录。
   *
   * @param reportId WCL 报告主键。
   * @param statuses 用户与目标出勤状态。
   * @param user 执行应用操作的会话用户。
   * @returns 请求中提交的建议数量。
   * @throws ConflictException 任何目标记录不存在或已人工确认时中止事务。
   * @remarks 所有建议和 applied 标记处于同一数据库事务，避免部分应用。
   */
  async applySuggestions(reportId: bigint, statuses: ApplyWclSuggestionsInput["statuses"], user: AuthUser) {
    const report = await this.requireManageableReport(reportId, user);
    const statusResults = statuses.map((item) => ({
      userId: BigInt(item.userId),
      status: attendanceStatusSchema.parse(item.status),
    }));
    return this.prisma.$transaction(async (transaction) => {
      for (const item of statusResults) {
        const suggestion = await transaction.wclAttendanceSuggestion.findUnique({
          where: { reportId_userId: { reportId: report.id, userId: item.userId } },
        });
        if (!suggestion) continue;
        const result = await transaction.attendanceRecord.updateMany({
          where: { activityId: report.activityId, userId: item.userId, manuallyConfirmed: false },
          data: {
            characterId: suggestion.characterId,
            wclReportId: report.id,
            status: attendanceStatusToCode[item.status],
            source: 1,
            recordedBy: user.id,
            recordedAt: new Date(),
          },
        });
        if (!result.count) {
          throw new ConflictException({
            code: "MANUAL_ATTENDANCE_PROTECTED",
            message: "出勤记录不存在或已由负责人确认，不能应用 WCL 建议",
          });
        }
        await transaction.wclAttendanceSuggestion.update({
          where: { id: suggestion.id },
          data: { appliedAt: new Date(), appliedBy: user.id, status: attendanceStatusToCode[item.status] },
        });
      }
      return { applied: statusResults.length };
    });
  }

  private async requireManageableActivity(activityId: bigint, user: AuthUser) {
    const activity = await this.prisma.activity.findFirst({ where: { id: activityId, isDeleted: 0 } });
    if (!activity || (activity.creator !== user.id && user.privilege < MANAGE_ACTIVITY_PRIVILEGE)) {
      throw new NotFoundException({ code: "ACTIVITY_NOT_FOUND", message: "活动不存在" });
    }
    return activity;
  }

  private async requireManageableReport(reportId: bigint, user: AuthUser) {
    const report = await this.prisma.wclReport.findUnique({
      where: { id: reportId },
      include: { activity: { select: { creator: true } } },
    });
    if (!report || (report.activity.creator !== user.id && user.privilege < MANAGE_ACTIVITY_PRIVILEGE)) {
      throw new NotFoundException({ code: "WCL_REPORT_NOT_FOUND", message: "WCL 报告不存在" });
    }
    return report;
  }
}

function serializeReportSummary(report: {
  id: bigint;
  reportCode: string;
  status: number;
  importedAt: Date | null;
  errorMessage: string | null;
  createdAt: Date;
}) {
  return {
    id: report.id.toString(),
    reportCode: report.reportCode,
    status: report.status,
    importedAt: report.importedAt?.toISOString() ?? null,
    errorMessage: report.errorMessage,
    createdAt: report.createdAt.toISOString(),
  };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value && typeof value === "object" && !Array.isArray(value));
}
