import { Inject, Injectable, NotFoundException } from "@nestjs/common";
import type { GuildGroupInput, GuildGroupUpdateInput, MemberListQuery, PublicMemberProfile } from "@ttz/contracts";
import type { Prisma } from "@ttz/database";
import type { AuthUser } from "../auth/auth.types";
import { PrismaService } from "../database/prisma.service";
import { characterInclude, serializeCharacter, serializePublicCharacter } from "./characters.service";
import { serializePublicMember } from "./public-member";

/** 成员、成员分组和通知偏好的查询与管理用例。 */
@Injectable()
export class MembersService {
  constructor(@Inject(PrismaService) private readonly prisma: PrismaService) {}

  /** 查询已审核成员，并按成员、角色名称或身份组筛选。
   *
   * @param query 页码、分页大小及可选筛选条件。
   * @returns 成员摘要和分页总数。
   * @remarks 角色列表只包含未退役角色，数据库 ID 在响应中序列化为字符串。
   */
  async list(query: MemberListQuery) {
    const where = {
      isApproved: 1,
      status: 1,
      ...(query.search
        ? {
            OR: [
              { name: { contains: query.search } },
              { guildNickname: { contains: query.search } },
              { wxNickname: { contains: query.search } },
              { characters: { some: { name: { contains: query.search }, isRetired: 0 } } },
            ],
          }
        : {}),
      ...(query.groupId ? { groupMemberships: { some: { groupId: BigInt(query.groupId) } } } : {}),
    };
    const [users, total] = await this.prisma.$transaction([
      this.prisma.user.findMany({
        where,
        skip: (query.page - 1) * query.pageSize,
        take: query.pageSize,
        orderBy: [{ name: "asc" }, { id: "asc" }],
        select: {
          id: true,
          name: true,
          wxNickname: true,
          guildNickname: true,
          avatar: true,
          privilege: true,
          characters: {
            where: { isRetired: 0 },
            include: characterInclude,
            orderBy: [{ isMain: "desc" }, { name: "asc" }],
          },
          groupMemberships: { include: { group: true } },
        },
      }),
      this.prisma.user.count({ where }),
    ]);
    return {
      items: users.map((user) => ({
        id: user.id.toString(),
        name: user.name,
        wxNickname: user.wxNickname,
        guildNickname: user.guildNickname,
        avatar: user.avatar,
        privilege: user.privilege,
        characters: user.characters.map(serializeCharacter),
        groups: user.groupMemberships.map(({ group }) => serializeGroup(group)),
      })),
      pagination: { page: query.page, pageSize: query.pageSize, total },
    };
  }

  /** 查询公开成员主页；未审核、停用或不存在的成员统一返回不存在。
   *
   * @param id 成员主键字符串。
   * @returns 已公开字段与角色列表，不包含角色验证凭据。
   * @throws NotFoundException 成员不存在、未通过审核或已停用。
   */
  async publicProfile(id: string): Promise<PublicMemberProfile> {
    const user = await this.prisma.user.findFirst({
      where: { id: BigInt(id), isApproved: 1, status: 1 },
      select: {
        id: true,
        name: true,
        guildNickname: true,
        wxNickname: true,
        avatar: true,
        characters: {
          orderBy: [{ isMain: "desc" }, { name: "asc" }],
          include: characterInclude,
        },
      },
    });
    if (!user) throw new NotFoundException({ code: "MEMBER_NOT_FOUND", message: "成员不存在" });
    return {
      ...serializePublicMember(user),
      guildNickname: user.guildNickname,
      wxNickname: user.wxNickname,
      characters: user.characters.map(serializePublicCharacter),
    };
  }

  /** 列出等待管理员审核的账号。 */
  async pending(query: { page: number; pageSize: number }) {
    const where = { isApproved: 0, status: 1 };
    const [users, total] = await this.prisma.$transaction([
      this.prisma.user.findMany({
        where,
        skip: (query.page - 1) * query.pageSize,
        take: query.pageSize,
        orderBy: { createdAt: "asc" },
        select: { id: true, name: true, wxNickname: true, guildNickname: true, avatar: true, createdAt: true },
      }),
      this.prisma.user.count({ where }),
    ]);
    return { items: users.map((user) => ({ ...user, id: user.id.toString() })), pagination: { ...query, total } };
  }

  /** 搜索已审核成员的未退役角色。 */
  async searchCharacters(search: string) {
    const characters = await this.prisma.character.findMany({
      where: {
        isRetired: 0,
        user: { isApproved: 1, status: 1 },
        OR: [
          { name: { contains: search } },
          { serverName: { contains: search } },
          { user: { name: { contains: search } } },
          { user: { guildNickname: { contains: search } } },
        ],
      },
      include: { ...characterInclude, user: { select: { name: true, guildNickname: true } } },
      orderBy: [{ isMain: "desc" }, { name: "asc" }],
      take: 30,
    });
    return characters.map((character) => ({
      memberName: character.user.guildNickname ?? character.user.name ?? "TTZ 成员",
      character: serializeCharacter(character),
    }));
  }

  async getNotificationPreferences(userId: bigint) {
    const preference = await this.prisma.notificationPreference.findUnique({ where: { userId } });
    return {
      activityPublished: preference ? preference.activityPublished === 1 : true,
      signupResult: preference ? preference.signupResult === 1 : true,
      beforeTeamUp: preference ? preference.beforeTeamUp === 1 : true,
      activityCancelled: preference ? preference.activityCancelled === 1 : true,
    };
  }

  async updateNotificationPreferences(
    userId: bigint,
    body: { activityPublished: boolean; signupResult: boolean; beforeTeamUp: boolean; activityCancelled: boolean },
  ) {
    const values = {
      activityPublished: body.activityPublished ? 1 : 0,
      signupResult: body.signupResult ? 1 : 0,
      beforeTeamUp: body.beforeTeamUp ? 1 : 0,
      activityCancelled: body.activityCancelled ? 1 : 0,
    };
    await this.prisma.notificationPreference.upsert({
      where: { userId },
      create: { userId, ...values },
      update: values,
    });
    return body;
  }

  approve(id: string, reviewerId: bigint, input: { approved: boolean; reason?: string }) {
    return this.prisma.user.update({
      where: { id: BigInt(id) },
      data: {
        isApproved: input.approved ? 1 : 2,
        reviewedBy: reviewerId,
        reviewedAt: new Date(),
        rejectReason: input.approved ? null : input.reason,
      },
      select: { id: true, isApproved: true, reviewedBy: true, reviewedAt: true, rejectReason: true },
    });
  }

  /** 更新成员启用状态；停用时撤销其所有未撤销会话。
   *
   * @param id 成员主键字符串。
   * @param status 目标启用状态。
   * @returns 是否找到并更新成员，以及新的状态。
   * @remarks 会话撤销在成员停用写入后执行，保持与既有 API 行为一致。
   */
  async setStatus(id: string, status: "ACTIVE" | "DISABLED") {
    const value = status === "ACTIVE" ? 1 : 0;
    const result = await this.prisma.user.updateMany({ where: { id: BigInt(id) }, data: { status: value } });
    if (!result.count) return { updated: false };
    if (value === 0) {
      await this.prisma.authSession.updateMany({
        where: { userId: BigInt(id), revokedAt: null },
        data: { revokedAt: new Date() },
      });
    }
    return { updated: true, status };
  }

  async setPrivilege(currentUser: Pick<AuthUser, "id">, id: string, privilege: 0 | 1 | 2) {
    if (currentUser.id === BigInt(id)) {
      return this.prisma.user.findUnique({ where: { id: BigInt(id) }, select: { id: true, privilege: true } });
    }
    return this.prisma.user.update({
      where: { id: BigInt(id) },
      data: { privilege },
      select: { id: true, privilege: true },
    });
  }

  async groups() {
    return (
      await this.prisma.guildGroup.findMany({
        where: { isActive: 1 },
        orderBy: [{ sort: "asc" }, { name: "asc" }],
        include: { progressPlans: { where: { inactiveAt: null }, select: { progressPlanId: true } } },
      })
    ).map(serializeGroup);
  }

  async createGroup(input: GuildGroupInput) {
    const progressPlanIds = [...new Set(input.progressPlanIds.map((id) => BigInt(id)))];
    const group = await this.prisma.$transaction(async (transaction) => {
      await assertProgressPlansExist(transaction, progressPlanIds);
      const created = await transaction.guildGroup.create({
        data: {
          name: input.name,
          code: input.code,
          description: input.description,
          isActive: input.isActive ? 1 : 0,
          sort: input.sort,
          wclGuildTagId: input.wclGuildTagId ?? null,
        },
      });
      if (progressPlanIds.length) {
        await transaction.guildGroupProgressPlan.createMany({
          data: progressPlanIds.map((progressPlanId) => ({ groupId: created.id, progressPlanId })),
        });
      }
      return transaction.guildGroup.findUniqueOrThrow({
        where: { id: created.id },
        include: { progressPlans: { where: { inactiveAt: null }, select: { progressPlanId: true } } },
      });
    });
    return serializeGroup(group);
  }

  async updateGroup(id: string, input: GuildGroupUpdateInput) {
    const groupId = BigInt(id);
    const group = await this.prisma.$transaction(async (transaction) => {
      const affectedPlanIds = new Set<bigint>();
      const existingGroup =
        input.wclGuildTagId !== undefined
          ? await transaction.guildGroup.findUniqueOrThrow({
              where: { id: groupId },
              select: { wclGuildTagId: true },
            })
          : null;
      const tagChanged = existingGroup !== null && existingGroup.wclGuildTagId !== input.wclGuildTagId;
      if (input.progressPlanIds !== undefined) {
        const progressPlanIds = [...new Set(input.progressPlanIds.map((planId) => BigInt(planId)))];
        await assertProgressPlansExist(transaction, progressPlanIds);
        const currentRelations = await transaction.guildGroupProgressPlan.findMany({
          where: { groupId, inactiveAt: null },
          select: { progressPlanId: true },
        });
        const currentIds = new Set(currentRelations.map((relation) => relation.progressPlanId));
        const desiredIds = new Set(progressPlanIds);
        const removedIds = [...currentIds].filter((planId) => !desiredIds.has(planId));
        const addedIds = progressPlanIds.filter((planId) => !currentIds.has(planId));
        for (const planId of [...removedIds, ...addedIds]) affectedPlanIds.add(planId);
        if (removedIds.length) {
          await transaction.guildGroupProgressPlan.updateMany({
            where: { groupId, progressPlanId: { in: removedIds }, inactiveAt: null },
            data: { inactiveAt: new Date() },
          });
        }
        if (addedIds.length) {
          const reactivationDates = await Promise.all(
            addedIds.map(async (progressPlanId) => {
              const previous = await transaction.guildGroupProgressPlan.findFirst({
                where: { groupId, progressPlanId },
                orderBy: { activeFrom: "desc" },
                select: { activeFrom: true },
              });
              const now = new Date();
              return {
                groupId,
                progressPlanId,
                activeFrom: previous && previous.activeFrom >= now ? new Date(previous.activeFrom.valueOf() + 1) : now,
              };
            }),
          );
          await transaction.guildGroupProgressPlan.createMany({
            data: reactivationDates,
          });
        }
      }
      if (tagChanged) {
        const relations = await transaction.guildGroupProgressPlan.findMany({
          where: { groupId },
          select: { progressPlanId: true },
        });
        for (const relation of relations) affectedPlanIds.add(relation.progressPlanId);
      }
      await transaction.guildGroup.update({
        where: { id: groupId },
        data: {
          ...(input.name !== undefined ? { name: input.name } : {}),
          ...(input.code !== undefined ? { code: input.code } : {}),
          ...(input.description !== undefined ? { description: input.description } : {}),
          ...(input.sort !== undefined ? { sort: input.sort } : {}),
          ...(input.isActive !== undefined ? { isActive: input.isActive ? 1 : 0 } : {}),
          ...(input.wclGuildTagId !== undefined ? { wclGuildTagId: input.wclGuildTagId } : {}),
        },
      });
      if (affectedPlanIds.size) {
        await transaction.activity.updateMany({
          where: {
            status: 2,
            attendanceEnabled: 1,
            activity_raid_ext: { is: { progress_plan_id: { in: [...affectedPlanIds] } } },
          },
          data: { wclAttendanceLastSyncedAt: null },
        });
      }
      return transaction.guildGroup.findUniqueOrThrow({
        where: { id: groupId },
        include: { progressPlans: { where: { inactiveAt: null }, select: { progressPlanId: true } } },
      });
    });
    return serializeGroup(group);
  }

  async addToGroup(groupId: string, userId: string, addedBy: bigint) {
    const groupKey = BigInt(groupId);
    const userKey = BigInt(userId);
    return this.prisma.$transaction(async (transaction) => {
      const now = new Date();
      const inserted = await transaction.guildGroupMember.createMany({
        data: [{ groupId: groupKey, userId: userKey, addedBy, createdAt: now }],
        skipDuplicates: true,
      });
      if (inserted.count) {
        await transaction.guildGroupMembershipHistory.create({
          data: { groupId: groupKey, userId: userKey, addedBy, joinedAt: now },
        });
      }
      return transaction.guildGroupMember.findUniqueOrThrow({
        where: { groupId_userId: { groupId: groupKey, userId: userKey } },
      });
    });
  }

  async removeFromGroup(groupId: string, userId: string, removedBy: bigint) {
    return this.prisma.$transaction(async (transaction) => {
      const groupKey = BigInt(groupId);
      const userKey = BigInt(userId);
      const result = await transaction.guildGroupMember.deleteMany({
        where: { groupId: groupKey, userId: userKey },
      });
      if (result.count) {
        await transaction.guildGroupMembershipHistory.updateMany({
          where: { groupId: groupKey, userId: userKey, leftAt: null },
          data: { leftAt: new Date(), removedBy },
        });
      }
      return { removed: result.count > 0 };
    });
  }
}

type GuildGroupRecord = Prisma.GuildGroupGetPayload<Prisma.GuildGroupDefaultArgs> & {
  progressPlans?: { progressPlanId: bigint }[];
};

function serializeGroup(group: GuildGroupRecord) {
  return {
    id: group.id.toString(),
    name: group.name,
    code: group.code,
    description: group.description,
    isActive: group.isActive === 1,
    sort: group.sort,
    wclGuildTagId: group.wclGuildTagId,
    progressPlanIds: group.progressPlans?.map((relation) => relation.progressPlanId.toString()) ?? [],
  };
}

async function assertProgressPlansExist(
  transaction: Prisma.TransactionClient,
  progressPlanIds: bigint[],
): Promise<void> {
  if (!progressPlanIds.length) return;
  const existingCount = await transaction.raidProgressPlan.count({ where: { id: { in: progressPlanIds } } });
  if (existingCount !== progressPlanIds.length) {
    throw new NotFoundException({ code: "RAID_PROGRESS_PLAN_NOT_FOUND", message: "部分进度计划不存在" });
  }
}
