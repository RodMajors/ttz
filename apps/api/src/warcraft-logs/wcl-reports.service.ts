import {
  BadGatewayException,
  ConflictException,
  Inject,
  Injectable,
  NotFoundException,
  Optional,
} from "@nestjs/common";
import {
  type ApplyWclActivityAttendanceInput,
  type ApplyWclSuggestionsInput,
  type AttendanceStatus,
  attendanceStatusSchema,
  type WclActivityAttendancePreview,
  type WclActorMappingInput,
} from "@ttz/contracts";
import {
  groupReportsBySharedFightEvidence,
  WarcraftLogsClient,
  type WclGuildAttendancePlayer,
} from "@ttz/warcraft-logs";
import { attendanceCodeToStatus, attendanceStatusToCode } from "../activities/activity.constants";
import type { AuthUser } from "../auth/auth.types";
import { PrismaService } from "../database/prisma.service";
import { WCL_CLIENT } from "./wcl-client.provider";
import { WclQueueService } from "./wcl-queue.service";

const REPORT_REGION = "CN";
const REPORT_SERVER_ID = 569;
const MANAGE_ACTIVITY_PRIVILEGE = 1;

/** WCL 报告导入、角色匹配及出勤建议应用用例。 */
@Injectable()
export class WclReportsService {
  private readonly wcl: Pick<WarcraftLogsClient, "getGuildAttendancePage">;

  constructor(
    @Inject(PrismaService) private readonly prisma: PrismaService,
    @Inject(WclQueueService) private readonly queue: WclQueueService,
    @Optional() @Inject(WCL_CLIENT) wcl?: Pick<WarcraftLogsClient, "getGuildAttendancePage">,
  ) {
    this.wcl = wcl ?? new WarcraftLogsClient(process.env.WCL_CLIENT_ID ?? "", process.env.WCL_CLIENT_SECRET ?? "");
  }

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

  /** 依据活动已关联的 WCL 报告生成去重后的出勤预览。
   *
   * @param activityId 活动主键。
   * @param user 当前负责人或管理员。
   * @returns 按 TTZ 成员去重的出勤建议、未匹配玩家以及与团本进度 Pull 证据重合的报告组。
   * @throws NotFoundException 活动不存在或当前用户无管理权限。
   * @throws ConflictException 活动未结束或不是团本进度活动。
   * @throws BadGatewayException WCL 公会出勤 API 不可用。
   * @remarks 只扫描活动已登记且导入成功的 report code；不同报告中匹配到同一用户的记录合并，PRESENT 优先于 BENCH，人工确认出勤只标记不覆盖。
   */
  async activityAttendancePreview(activityId: bigint, user: AuthUser): Promise<WclActivityAttendancePreview> {
    const activity = await this.prisma.activity.findFirst({
      where: { id: activityId, isDeleted: 0 },
      select: {
        id: true,
        name: true,
        creator: true,
        status: true,
        signupSnapshotCompletedAt: true,
        typeDefinition: { select: { code: true } },
        activity_raid_ext: {
          select: {
            progress_plan_id: true,
            raids: { select: { id: true } },
            progressPlan: { select: { raidId: true, seasonId: true } },
          },
        },
      },
    });
    if (!activity || (activity.creator !== user.id && user.privilege < MANAGE_ACTIVITY_PRIVILEGE)) {
      throw new NotFoundException({ code: "ACTIVITY_NOT_FOUND", message: "活动不存在" });
    }
    if (activity.status !== 2 || activity.typeDefinition.code !== "raid_progress") {
      throw new ConflictException({
        code: "ATTENDANCE_NOT_ALLOWED",
        message: "只有已结束的团本进度活动可以生成 WCL 出勤预览",
      });
    }

    const raidId = activity.activity_raid_ext?.progressPlan?.raidId ?? activity.activity_raid_ext?.raids.id;
    const seasonId = activity.activity_raid_ext?.progressPlan?.seasonId;
    const version = seasonId
      ? null
      : await this.prisma.gameVersionState.findUnique({ where: { id: 1 }, select: { currentSeasonId: true } });
    const raid = raidId
      ? await this.prisma.raids.findFirst({
          where: { id: raidId, seasonId: seasonId ?? version?.currentSeasonId ?? -1n },
          select: { wclZoneId: true },
        })
      : null;
    const zoneId = raid?.wclZoneId;
    if (zoneId === null || zoneId === undefined) {
      throw new ConflictException({ code: "RAID_WCL_ZONE_MISSING", message: "该团本没有配置 WCL 同步区域" });
    }
    const reports = await this.prisma.wclReport.findMany({
      where: { activityId },
      orderBy: { createdAt: "asc" },
      select: { id: true, reportCode: true, status: true },
    });
    const reportCodes = reports.map((report) => report.reportCode);
    const reportByCode = new Map(reports.map((report) => [report.reportCode, report]));
    if (!reports.length) {
      return {
        activityId: activity.id.toString(),
        activityName: activity.name,
        zoneId,
        scannedPages: 0,
        scanLimitReached: false,
        reports: [],
        duplicateReportGroups: [],
        suggestions: [],
        unmatchedPlayers: [],
      };
    }

    const foundAttendance = new Map<string, { reportCode: string; players: WclGuildAttendancePlayer[] }>();
    let scannedPages = 0;
    let page = 1;
    let hasMorePages = true;
    const targetCodes = new Set(reports.filter((report) => report.status === 2).map((report) => report.reportCode));
    const maxPages = 100;
    try {
      while (targetCodes.size > 0 && hasMorePages && scannedPages < maxPages) {
        const result = await this.wcl.getGuildAttendancePage({
          guildId: Number(process.env.WCL_GUILD_ID ?? 820881),
          zoneId,
          page,
          limit: 25,
          region: process.env.WCL_REGION === "global" ? "global" : "cn",
        });
        scannedPages += 1;
        for (const report of result.reports) {
          if (targetCodes.has(report.code)) {
            foundAttendance.set(report.code, { reportCode: report.code, players: report.players });
          }
        }
        hasMorePages = result.hasMorePages;
        page += 1;
        if ([...targetCodes].every((code) => foundAttendance.has(code))) break;
      }
    } catch (error) {
      throw new BadGatewayException({
        code: "WCL_ATTENDANCE_UNAVAILABLE",
        message: error instanceof Error ? error.message : "暂时无法读取 WCL 公会出勤数据",
      });
    }

    const importedReports = reports.filter((report) => report.status === 2);
    const importedReportIds = importedReports.map((report) => report.id);
    const actors = importedReportIds.length
      ? await this.prisma.wclReportActor.findMany({
          where: { reportId: { in: importedReportIds } },
          include: {
            character: {
              include: {
                user: { select: { id: true, name: true, guildNickname: true } },
                characterClass: { select: { en_name: true, wclSlug: true } },
              },
            },
          },
        })
      : [];
    const actorsByReport = new Map<bigint, typeof actors>();
    for (const actor of actors) {
      const current = actorsByReport.get(actor.reportId) ?? [];
      current.push(actor);
      actorsByReport.set(actor.reportId, current);
    }

    type AttendanceCandidate = {
      userId: string;
      memberName: string;
      characterId: string;
      characterName: string;
      realm: string;
      presence: 1 | 2;
      reportCodes: Set<string>;
      sourceReportCode: string;
    };
    const candidatesByUser = new Map<string, AttendanceCandidate>();
    const unmatchedPlayers: WclActivityAttendancePreview["unmatchedPlayers"] = [];
    const matchedCountByReport = new Map<string, number>();
    for (const [reportCode, attendanceReport] of foundAttendance) {
      const report = reportByCode.get(reportCode);
      if (!report) continue;
      const reportActors = actorsByReport.get(report.id) ?? [];
      let matchedCount = 0;
      for (const player of attendanceReport.players) {
        const nameMatches = reportActors.filter(
          (actor) => normalizeWclName(actor.actorName) === normalizeWclName(player.name),
        );
        const verifiedMatches = nameMatches.flatMap((actor) => {
          const character = actor.character;
          if (
            actor.matchStatus !== 1 ||
            !character ||
            !matchesWclClass(player.type, character.characterClass.en_name, character.characterClass.wclSlug)
          ) {
            return [];
          }
          return [{ character }];
        });
        const userMatches = new Map<
          bigint,
          { character: (typeof verifiedMatches)[number]["character"]; characterIds: Set<bigint> }
        >();
        for (const match of verifiedMatches) {
          const current = userMatches.get(match.character.user.id);
          if (current) current.characterIds.add(match.character.id);
          else
            userMatches.set(match.character.user.id, {
              character: match.character,
              characterIds: new Set([match.character.id]),
            });
        }
        const uniqueUserMatch = [...userMatches.values()][0];
        const ambiguous =
          userMatches.size > 1 || (uniqueUserMatch !== undefined && uniqueUserMatch.characterIds.size > 1);
        if (userMatches.size !== 1 || uniqueUserMatch?.characterIds.size !== 1) {
          const reason = ambiguous
            ? "AMBIGUOUS"
            : nameMatches.some((actor) => actor.matchStatus === 1 && actor.character)
              ? "CLASS_MISMATCH"
              : "UNMAPPED";
          unmatchedPlayers.push({
            reportCode,
            name: player.name,
            className: player.type,
            presence: player.presence,
            reason,
          });
          continue;
        }
        const character = uniqueUserMatch.character;
        const userId = character.user.id.toString();
        const memberName = character.user.guildNickname ?? character.user.name ?? "TTZ 成员";
        const existing = candidatesByUser.get(userId);
        if (existing) {
          existing.reportCodes.add(reportCode);
          if (player.presence === 1) {
            existing.presence = 1;
            existing.sourceReportCode = reportCode;
          }
          if (player.presence === 1 || existing.presence === 2) {
            existing.characterId = character.id.toString();
            existing.characterName = character.name;
            existing.realm = character.serverName;
            existing.memberName = memberName;
          }
        } else {
          candidatesByUser.set(userId, {
            userId,
            memberName,
            characterId: character.id.toString(),
            characterName: character.name,
            realm: character.serverName,
            presence: player.presence,
            reportCodes: new Set([reportCode]),
            sourceReportCode: reportCode,
          });
        }
        matchedCount += 1;
      }
      matchedCountByReport.set(reportCode, matchedCount);
    }

    const eligibleUserIds = activity.signupSnapshotCompletedAt
      ? new Set(
          (
            await this.prisma.activitySignupSnapshot.findMany({
              where: { activityId },
              select: { userId: true },
            })
          ).map((snapshot) => snapshot.userId.toString()),
        )
      : null;
    const candidates = [...candidatesByUser.values()].filter(
      (candidate) => eligibleUserIds === null || eligibleUserIds.has(candidate.userId),
    );
    const userIds = candidates.map((candidate) => BigInt(candidate.userId));
    const currentRecords = userIds.length
      ? await this.prisma.attendanceRecord.findMany({
          where: { activityId, userId: { in: userIds } },
          select: { userId: true, status: true, manuallyConfirmed: true },
        })
      : [];
    const currentByUser = new Map(currentRecords.map((record) => [record.userId.toString(), record]));
    const progressPlanId = activity.activity_raid_ext?.progress_plan_id;
    const fightEvidence = progressPlanId
      ? await this.prisma.wclReportFightEvidence.findMany({
          where: { reportCode: { in: reportCodes }, attempt: { progressPlanId } },
          select: { reportCode: true, attemptId: true },
        })
      : [];
    const duplicateReportGroups = groupReportsBySharedFightEvidence(
      fightEvidence.map((evidence) => ({ reportCode: evidence.reportCode, fightKey: evidence.attemptId.toString() })),
    );

    return {
      activityId: activity.id.toString(),
      activityName: activity.name,
      zoneId,
      scannedPages,
      scanLimitReached: hasMorePages && scannedPages >= maxPages,
      reports: reports.map((report) => ({
        reportCode: report.reportCode,
        imported: report.status === 2,
        attendanceFound: foundAttendance.has(report.reportCode),
        matchedPlayerCount: matchedCountByReport.get(report.reportCode) ?? 0,
      })),
      duplicateReportGroups,
      suggestions: candidates
        .sort((left, right) => left.memberName.localeCompare(right.memberName, "zh-CN"))
        .map((candidate) => {
          const current = currentByUser.get(candidate.userId);
          return {
            userId: candidate.userId,
            memberName: candidate.memberName,
            characterId: candidate.characterId,
            characterName: candidate.characterName,
            realm: candidate.realm,
            status: candidate.presence === 1 ? "PRESENT" : "BENCH",
            reportCodes: [...candidate.reportCodes].sort(),
            sourceReportCode: candidate.sourceReportCode,
            manuallyConfirmed: current?.manuallyConfirmed ?? false,
            existingStatus: current ? (attendanceCodeToStatus[current.status] ?? "UNKNOWN") : null,
          };
        }),
      unmatchedPlayers,
    };
  }

  /** 应用活动级去重后的 WCL 出勤建议。
   *
   * @param activityId 活动主键。
   * @param statuses 成员出勤建议；仅允许正常出勤或替补，可在应用前调整。
   * @param user 当前负责人或管理员。
   * @returns 写入出勤记录的成员数量。
   * @throws ConflictException 成员不在最终出勤记录中、重复提交或记录已人工确认。
   * @remarks 会重新读取 WCL 预览以校验用户/角色映射；同一活动多个报告中的同一成员只应用一次，数据库变更与建议应用标记在同一事务中。
   */
  async applyActivityAttendanceSuggestions(activityId: bigint, input: ApplyWclActivityAttendanceInput, user: AuthUser) {
    const requested = input.statuses;
    const userIds = requested.map((item) => BigInt(item.userId));
    if (new Set(userIds.map(String)).size !== userIds.length) {
      throw new ConflictException({ code: "DUPLICATE_ATTENDANCE_USER", message: "同一成员不能重复登记" });
    }
    const preview = await this.activityAttendancePreview(activityId, user);
    const suggestionsByUser = new Map(preview.suggestions.map((suggestion) => [suggestion.userId, suggestion]));
    const selected = requested.map((item) => {
      const suggestion = suggestionsByUser.get(item.userId);
      if (!suggestion) {
        throw new ConflictException({
          code: "WCL_ATTENDANCE_SUGGESTION_INVALID",
          message: "所选成员不在当前活动的去重 WCL 出勤建议中，请刷新后重试",
        });
      }
      if (suggestion.manuallyConfirmed) {
        throw new ConflictException({
          code: "MANUAL_ATTENDANCE_PROTECTED",
          message: `${suggestion.memberName} 的出勤已人工确认，不能应用 WCL 建议`,
        });
      }
      return { userId: BigInt(item.userId), status: item.status as AttendanceStatus, suggestion };
    });
    const reports = await this.prisma.wclReport.findMany({
      where: { activityId, reportCode: { in: [...new Set(selected.flatMap((item) => item.suggestion.reportCodes))] } },
      select: { id: true, reportCode: true },
    });
    const reportIdByCode = new Map(reports.map((report) => [report.reportCode, report.id]));
    const now = new Date();
    await this.prisma.$transaction(async (transaction) => {
      for (const item of selected) {
        const current = await transaction.attendanceRecord.findUnique({
          where: { activityId_userId: { activityId, userId: item.userId } },
          select: { manuallyConfirmed: true },
        });
        if (!current) {
          throw new ConflictException({
            code: "ATTENDANCE_RECORD_MISSING",
            message: `${item.suggestion.memberName} 不在活动结束时的出勤名单中`,
          });
        }
        if (current.manuallyConfirmed) {
          throw new ConflictException({
            code: "MANUAL_ATTENDANCE_PROTECTED",
            message: `${item.suggestion.memberName} 的出勤已人工确认，不能应用 WCL 建议`,
          });
        }
        const sourceReportCode = item.suggestion.sourceReportCode;
        const sourceReportId = sourceReportCode ? reportIdByCode.get(sourceReportCode) : undefined;
        if (!sourceReportId) {
          throw new ConflictException({
            code: "WCL_ATTENDANCE_REPORT_MISSING",
            message: "WCL 出勤来源报告已不在活动报告列表中，请重新生成预览",
          });
        }
        const attendanceUpdate = await transaction.attendanceRecord.updateMany({
          where: { activityId, userId: item.userId, manuallyConfirmed: false },
          data: {
            characterId: BigInt(item.suggestion.characterId),
            characterNameSnapshot: item.suggestion.characterName,
            realmSnapshot: item.suggestion.realm,
            wclReportId: sourceReportId,
            status: attendanceStatusToCode[item.status],
            source: 1,
            recordedBy: user.id,
            recordedAt: now,
            manuallyConfirmed: false,
          },
        });
        if (!attendanceUpdate.count) {
          throw new ConflictException({
            code: "MANUAL_ATTENDANCE_PROTECTED",
            message: `${item.suggestion.memberName} 的出勤已人工确认，不能应用 WCL 建议`,
          });
        }
        for (const reportCode of item.suggestion.reportCodes) {
          const reportId = reportIdByCode.get(reportCode);
          if (!reportId) continue;
          await transaction.wclAttendanceSuggestion.upsert({
            where: { reportId_userId: { reportId, userId: item.userId } },
            create: {
              reportId,
              userId: item.userId,
              characterId: BigInt(item.suggestion.characterId),
              status: attendanceStatusToCode[item.status],
              appliedAt: now,
              appliedBy: user.id,
            },
            update: {
              characterId: BigInt(item.suggestion.characterId),
              status: attendanceStatusToCode[item.status],
              appliedAt: now,
              appliedBy: user.id,
            },
          });
        }
      }
    });
    return { applied: selected.length };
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

function normalizeWclName(value: string) {
  return value.trim().toLocaleLowerCase("en-US");
}

function matchesWclClass(playerClass: string, className: string | null, classSlug: string | null) {
  const normalized = normalizeWclName(playerClass);
  return [className, classSlug].some((value) => value != null && normalizeWclName(value) === normalized);
}
