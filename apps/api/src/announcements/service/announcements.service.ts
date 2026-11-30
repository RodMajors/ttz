import { BadRequestException, Inject, Injectable, NotFoundException } from "@nestjs/common";
import type { AnnouncementInput } from "@ttz/contracts";
import { Prisma } from "@ttz/database";
import type { AuthUser } from "../../auth/auth.types";
import { PrismaService } from "../../database/prisma.service";
import {
  ANNOUNCEMENT_AUDIENCE_CODE,
  ANNOUNCEMENT_MANAGE_PRIVILEGE,
  ANNOUNCEMENT_STATUS_CODE,
  ANNOUNCEMENT_STATUS_NAME,
} from "../announcement.constants";

const announcementInclude = {
  groups: { select: { groupId: true } },
} satisfies Prisma.AnnouncementInclude;

/** 公告及其投放身份组的 Prisma 查询结果。 */
type AnnouncementWithGroups = Prisma.AnnouncementGetPayload<{
  include: typeof announcementInclude;
}>;

/** 公告应用服务：维护投放规则、持久化事务与 API 响应映射。 */
@Injectable()
export class AnnouncementsService {
  constructor(@Inject(PrismaService) private readonly prisma: PrismaService) {}

  /**
   * 查询当前用户可见的公告，并按置顶、发布时间和 ID 稳定排序。
   *
   * @param user 当前会话用户；管理员可以查看全部公告。
   * @returns 已转换为 API 状态、字符串 ID 和 ISO 时间的公告列表。
   * @remarks 普通成员只能看到已发布、处于有效期内且投放范围匹配其当前身份组的公告。
   */
  async list(user: AuthUser) {
    const now = new Date();
    const rows = await this.prisma.announcement.findMany({
      where: buildAnnouncementVisibilityWhere(user, now),
      include: announcementInclude,
      orderBy: [{ isPinned: "desc" }, { publishAt: "desc" }, { id: "desc" }],
    });
    const canManage = canManageAnnouncements(user);
    return rows.map((row) => serializeAnnouncement(row, canManage));
  }

  /**
   * 创建公告，并在同一写入中建立目标身份组关系。
   *
   * @param input 已通过共享 Zod schema 校验的公告内容。
   * @param user 当前管理员，记录为创建者和最后更新者。
   * @returns 已序列化的公告响应。
   * @throws BadRequestException 指定的身份组不存在或已停用。
   */
  async create(input: AnnouncementInput, user: AuthUser) {
    await this.validateGroups(input);
    const announcement = await this.prisma.announcement.create({
      data: {
        title: input.title,
        content: input.content,
        status: ANNOUNCEMENT_STATUS_CODE[input.status],
        audienceType: ANNOUNCEMENT_AUDIENCE_CODE[input.audienceType],
        isPinned: input.isPinned ? 1 : 0,
        publishAt: new Date(input.publishAt),
        expireAt: input.expireAt ? new Date(input.expireAt) : null,
        createdBy: user.id,
        updatedBy: user.id,
        groups:
          input.audienceType === "GROUPS"
            ? { create: input.groupIds.map((groupId) => ({ groupId: BigInt(groupId) })) }
            : undefined,
      },
      include: announcementInclude,
    });
    return serializeAnnouncement(announcement, true);
  }

  /**
   * 更新公告及投放身份组；两类变更要么全部成功，要么全部回滚。
   *
   * @param id 公告字符串 ID。
   * @param input 要替换的完整公告字段和投放身份组。
   * @param user 当前管理员，作为最后更新者记录。
   * @returns 更新后的公告响应。
   * @throws BadRequestException 指定的身份组不存在或已停用。
   * @throws NotFoundException 公告不存在。
   * @remarks 先删除旧关联再创建新关联的操作与公告更新处于同一数据库事务。
   */
  async update(id: string, input: AnnouncementInput, user: AuthUser) {
    await this.validateGroups(input);
    const announcementId = BigInt(id);

    try {
      return await this.prisma.$transaction(async (transaction) => {
        await transaction.announcementGroup.deleteMany({ where: { announcementId } });
        const announcement = await transaction.announcement.update({
          where: { id: announcementId },
          data: {
            title: input.title,
            content: input.content,
            status: ANNOUNCEMENT_STATUS_CODE[input.status],
            audienceType: ANNOUNCEMENT_AUDIENCE_CODE[input.audienceType],
            isPinned: input.isPinned ? 1 : 0,
            publishAt: new Date(input.publishAt),
            expireAt: input.expireAt ? new Date(input.expireAt) : null,
            updatedBy: user.id,
            groups:
              input.audienceType === "GROUPS"
                ? { create: input.groupIds.map((groupId) => ({ groupId: BigInt(groupId) })) }
                : undefined,
          },
          include: announcementInclude,
        });
        return serializeAnnouncement(announcement, true);
      });
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2025") {
        throw new NotFoundException({ code: "ANNOUNCEMENT_NOT_FOUND", message: "公告不存在" });
      }
      throw error;
    }
  }

  /**
   * 校验定向投放所引用的身份组均存在且仍处于启用状态。
   *
   * @param input 公告投放字段。
   * @throws BadRequestException 某个目标身份组不存在或已停用。
   */
  private async validateGroups(input: AnnouncementInput) {
    if (input.audienceType !== "GROUPS") return;
    const count = await this.prisma.guildGroup.count({
      where: { id: { in: input.groupIds.map(BigInt) }, isActive: 1 },
    });
    if (count !== input.groupIds.length) {
      throw new BadRequestException({
        code: "ANNOUNCEMENT_GROUP_INVALID",
        message: "公告包含不存在或已停用的身份组",
      });
    }
  }
}

/** 判断用户是否具备公告管理权限，避免在查询和响应映射中重复解释权限等级。 */
function canManageAnnouncements(user: AuthUser) {
  return user.privilege >= ANNOUNCEMENT_MANAGE_PRIVILEGE;
}

/**
 * 构造公告列表的可见性条件；普通成员仅可见已发布、在有效期内且面向自己的公告。
 *
 * @param user 当前会话用户。
 * @param now 本次查询使用的统一时间基准。
 * @returns 可直接用于 Prisma 查询的公告过滤条件。
 * @remarks 使用调用时身份组关系，不将用户身份组写入公告副本或缓存快照。
 */
function buildAnnouncementVisibilityWhere(user: AuthUser, now: Date): Prisma.AnnouncementWhereInput {
  if (canManageAnnouncements(user)) return {};
  return {
    status: ANNOUNCEMENT_STATUS_CODE.ACTIVE,
    publishAt: { lte: now },
    OR: [{ expireAt: null }, { expireAt: { gt: now } }],
    AND: [
      {
        OR: [
          { audienceType: ANNOUNCEMENT_AUDIENCE_CODE.ALL },
          {
            audienceType: ANNOUNCEMENT_AUDIENCE_CODE.GROUPS,
            groups: { some: { group: { members: { some: { userId: user.id } } } } },
          },
        ],
      },
    ],
  };
}

/**
 * 将 Prisma 公告数据映射为稳定的 API 响应，避免暴露数据库整数和 BigInt。
 *
 * @param row 包含目标身份组 ID 的 Prisma 公告查询结果。
 * @param canManage 当前查看者是否具备公告管理权限。
 * @returns 可被 contracts 公告响应 schema 校验的 API 数据对象。
 */
function serializeAnnouncement(row: AnnouncementWithGroups, canManage: boolean) {
  return {
    id: row.id.toString(),
    title: row.title,
    content: row.content,
    status: ANNOUNCEMENT_STATUS_NAME[row.status] ?? "DRAFT",
    audienceType: row.audienceType === ANNOUNCEMENT_AUDIENCE_CODE.GROUPS ? "GROUPS" : "ALL",
    isPinned: row.isPinned === 1,
    publishAt: row.publishAt.toISOString(),
    expireAt: row.expireAt?.toISOString() ?? null,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
    groupIds: row.groups.map((group) => group.groupId.toString()),
    canManage,
  };
}
