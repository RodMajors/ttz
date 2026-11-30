import { BadRequestException, Inject, Injectable } from "@nestjs/common";
import {
  contactSettingSchema,
  guildProfileSchema,
  recruitmentSettingSchema,
  siteSettingKeySchema,
  siteSettingValueSchema,
  toolLinksSettingSchema,
} from "@ttz/contracts";
import type { Prisma } from "@ttz/database";
import type { AuthUser } from "../auth/auth.types";
import { PrismaService } from "../database/prisma.service";

const siteSettingSchemas = {
  guild_profile: guildProfileSchema,
  recruitment: recruitmentSettingSchema,
  contact: contactSettingSchema,
  tool_links: toolLinksSettingSchema,
} as const;

/** 公开站点内容读取与管理员配置写入用例。 */
@Injectable()
export class PublicService {
  constructor(@Inject(PrismaService) private readonly prisma: PrismaService) {}

  getSetting(key: string) {
    return this.prisma.siteSetting.findUnique({ where: { key } }).then((setting) => setting?.jsonValue ?? {});
  }

  async getPublicProgress() {
    const reports = await this.prisma.wclReport.findMany({
      where: { status: 2, activity: { isDeleted: 0 } },
      orderBy: { importedAt: "desc" },
      take: 10,
      include: { activity: { select: { name: true, beginAt: true } } },
    });
    return {
      source: "WCL" as const,
      region: "CN" as const,
      serverId: 569 as const,
      reports: reports.map((report) => ({
        reportCode: report.reportCode,
        activityName: report.activity.name,
        beginAt: report.activity.beginAt.toISOString(),
        summary: isRecord(report.summaryJson) ? report.summaryJson : null,
      })),
    };
  }

  /** 按设置键选择领域 schema 校验并保存 JSON 配置。
   *
   * @param user 执行变更的管理员，用于写入审计用户 ID。
   * @param key 外部路由传入的设置键；写库前会再次验证白名单。
   * @param body 未信任的 JSON 请求内容。
   * @returns 已持久化的结构化配置。
   * @throws BadRequestException 设置键不支持或内容未通过对应领域 schema。
   */
  async updateSetting(user: AuthUser, key: string, body: Record<string, unknown>) {
    const parsedKey = siteSettingKeySchema.safeParse(key);
    if (!parsedKey.success) {
      throw new BadRequestException({ code: "SITE_SETTING_KEY_INVALID", message: "不支持的站点设置项" });
    }
    const schema = siteSettingSchemas[parsedKey.data];
    const parsed = schema.safeParse(siteSettingValueSchema.parse(body));
    if (!parsed.success) {
      throw new BadRequestException({
        code: "SITE_SETTING_INVALID",
        message: parsed.error.issues[0]?.message ?? "站点配置格式无效",
      });
    }
    const value = parsed.data as Prisma.InputJsonObject;
    const setting = await this.prisma.siteSetting.upsert({
      where: { key: parsedKey.data },
      create: { key: parsedKey.data, jsonValue: value, updatedBy: user.id },
      update: { jsonValue: value, updatedBy: user.id },
    });
    return setting.jsonValue;
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value && typeof value === "object" && !Array.isArray(value));
}
