import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Inject,
  Injectable,
  NotFoundException,
} from "@nestjs/common";
import {
  type GuildGroupInput,
  type GuildGroupUpdateInput,
  HR_GROUP,
  type MemberListQuery,
  type PublicMemberProfile,
} from "@ttz/contracts";
import type { Prisma } from "@ttz/database";
import type { AuthUser } from "../auth/auth.types";
import { PrismaService } from "../database/prisma.service";
import { characterInclude, serializeCharacter, serializePublicCharacter } from "./characters.service";
import { serializePublicMember } from "./public-member";

/** 成员、成员分组和通知偏好的查询与管理用例。 */
@Injectable()
export class MembersService {
  constructor(@Inject(PrismaService) private readonly prisma: PrismaService) {}

  /** 查询成员，并按成员、角色名称或身份组筛选。未审核成员仅供管理员或 HR 显式请求。
   *
   * @param query 页码、分页大小及可选筛选条件。
   * @returns 成员摘要、成员审核状态和分页总数。
   * @remarks 角色列表只包含未退役角色，数据库 ID 在响应中序列化为字符串。
   */
  async list(query: MemberListQuery, canViewUnapproved = false) {
    const includeUnapproved = query.includeUnapproved === true && canViewUnapproved;
    const where = {
      isApproved: includeUnapproved ? { in: [0, 1, 2] } : 1,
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
          isApproved: true,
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
        approvalStatus: user.isApproved === 1 ? "APPROVED" : user.isApproved === 2 ? "REJECTED" : "PENDING",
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

  /** 查询供成员管理者使用的成员资格审核信息与完整角色资料。
   *
   * @param id 成员主键字符串。
   * @returns 含公会成员审核状态和权限等级的管理资料。
   * @throws NotFoundException 成员不存在。
   * @remarks 此资料仅由带有管理员权限的独立路由调用，普通公开主页不会返回审核原因。
   */
  async managementProfile(id: string) {
    const user = await this.prisma.user.findUnique({
      where: { id: BigInt(id), isApproved: { in: [0, 1, 2] } },
      select: {
        id: true,
        name: true,
        guildNickname: true,
        wxNickname: true,
        avatar: true,
        privilege: true,
        isApproved: true,
        reviewedAt: true,
        rejectReason: true,
        characters: {
          orderBy: [{ isMain: "desc" }, { name: "asc" }],
          include: characterInclude,
        },
        groupMemberships: { include: { group: { select: { id: true, name: true, code: true } } } },
      },
    });
    if (!user) throw new NotFoundException({ code: "MEMBER_NOT_FOUND", message: "成员不存在" });
    return {
      ...serializePublicMember(user),
      guildNickname: user.guildNickname,
      wxNickname: user.wxNickname,
      characters: user.characters.map(serializePublicCharacter),
      approvalStatus: user.isApproved === 1 ? "APPROVED" : user.isApproved === 2 ? "REJECTED" : "PENDING",
      privilege: user.privilege as 0 | 1 | 2,
      reviewedAt: user.reviewedAt?.toISOString() ?? null,
      rejectReason: user.rejectReason,
      groups: user.groupMemberships.map(({ group }) => ({
        id: group.id.toString(),
        name: group.name,
        code: group.code,
      })),
    };
  }

  /** 列出当前审核人可以处理的待审核申请。 */
  async pending(query: { page: number; pageSize: number }, reviewer: Pick<AuthUser, "privilege">) {
    const where = { isApproved: 0, status: 1, ...(reviewer.privilege === 0 ? { privilege: 0 } : {}) };
    const [users, total] = await this.prisma.$transaction([
      this.prisma.user.findMany({
        where,
        skip: (query.page - 1) * query.pageSize,
        take: query.pageSize,
        orderBy: [{ appliedAt: "asc" }, { id: "asc" }],
        select: {
          id: true,
          name: true,
          wxNickname: true,
          guildNickname: true,
          avatar: true,
          appliedAt: true,
          createdAt: true,
        },
      }),
      this.prisma.user.count({ where }),
    ]);
    return {
      items: users.map(({ createdAt, ...user }) => ({
        ...user,
        appliedAt: (user.appliedAt ?? createdAt).toISOString(),
        id: user.id.toString(),
      })),
      pagination: { ...query, total },
    };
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

  async approve(
    id: string,
    reviewer: Pick<AuthUser, "id" | "privilege">,
    input: { approved: boolean; reason?: string },
  ) {
    const userId = BigInt(id);
    return this.prisma.$transaction(async (transaction) => {
      const previous = await transaction.user.findUnique({
        where: { id: userId },
        select: { isApproved: true, privilege: true },
      });
      if (!previous) throw new NotFoundException({ code: "MEMBER_NOT_FOUND", message: "成员不存在" });
      if (reviewer.privilege === 0 && previous.privilege !== 0) {
        throw new ForbiddenException({
          code: "ADMIN_MEMBERSHIP_PROTECTED",
          message: "仅管理员可以审核管理账号的成员资格",
        });
      }
      if (previous.isApproved === 3) {
        throw new ConflictException({ code: "APPLICATION_REQUIRED", message: "访客尚未提交入会申请" });
      }
      const revokingMembership = !input.approved && previous.isApproved === 1;
      const result = await transaction.user
        .update({
          where: { id: userId, isApproved: previous.isApproved, ...(reviewer.privilege === 0 ? { privilege: 0 } : {}) },
          data: {
            isApproved: input.approved ? 1 : 2,
            reviewedBy: reviewer.id,
            reviewedAt: new Date(),
            rejectReason: input.approved ? null : input.reason,
          },
          select: { id: true, isApproved: true, reviewedBy: true, reviewedAt: true, rejectReason: true },
        })
        .catch((error: unknown) => {
          if (error && typeof error === "object" && "code" in error && error.code === "P2025") {
            throw new ConflictException({
              code: "MEMBERSHIP_CHANGED",
              message: "成员资格或权限已变更，请刷新后重新审核",
            });
          }
          throw error;
        });
      await transaction.memberManagementEvent.create({
        data: {
          userId,
          actorId: reviewer.id,
          action: input.approved ? "MEMBER_APPROVED" : revokingMembership ? "MEMBERSHIP_REVOKED" : "MEMBER_REJECTED",
          details: input.approved
            ? "批准为 TTZ 公会成员"
            : (
                (revokingMembership ? "撤销 TTZ 公会成员资格：" : "拒绝成员申请：") + (input.reason ?? "未提供原因")
              ).slice(0, 255),
        },
      });
      return result;
    });
  }

  /** 更新成员启用状态；停用时撤销其所有未撤销会话。
   *
   * @param id 成员主键字符串。
   * @param status 目标启用状态。
   * @returns 是否找到并更新成员，以及新的状态。
   * @remarks 会话撤销在成员停用写入后执行，保持与既有 API 行为一致。
   */
  async setStatus(id: string, status: "ACTIVE" | "DISABLED", actorId: bigint) {
    const value = status === "ACTIVE" ? 1 : 0;
    const userId = BigInt(id);
    return this.prisma.$transaction(async (transaction) => {
      const existing = await transaction.user.findUnique({ where: { id: userId }, select: { status: true } });
      if (!existing) return { updated: false as const };
      if (existing.status === value) return { updated: true as const, status };
      const result = await transaction.user.updateMany({ where: { id: userId }, data: { status: value } });
      if (!result.count) return { updated: false as const };
      if (value === 0) {
        await transaction.authSession.updateMany({
          where: { userId, revokedAt: null },
          data: { revokedAt: new Date() },
        });
      }
      await transaction.memberManagementEvent.create({
        data: {
          userId,
          actorId,
          action: "MEMBER_STATUS_CHANGED",
          details: value ? "启用成员账号" : "停用成员账号并撤销有效会话",
        },
      });
      return { updated: true as const, status };
    });
  }

  async setPrivilege(currentUser: Pick<AuthUser, "id">, id: string, privilege: 0 | 1 | 2) {
    const userId = BigInt(id);
    if (currentUser.id === userId) {
      return this.prisma.user.findUnique({ where: { id: userId }, select: { id: true, privilege: true } });
    }
    return this.prisma.$transaction(async (transaction) => {
      const previous = await transaction.user.findUnique({ where: { id: userId }, select: { privilege: true } });
      const result = await transaction.user.update({
        where: { id: userId },
        data: { privilege },
        select: { id: true, privilege: true },
      });
      if (previous && previous.privilege !== privilege) {
        const labels = ["普通成员", "管理员", "超级管理员"];
        await transaction.memberManagementEvent.create({
          data: {
            userId,
            actorId: currentUser.id,
            action: "MEMBER_PRIVILEGE_CHANGED",
            details: `权限：${labels[previous.privilege] ?? "未知"} → ${labels[privilege]}`,
          },
        });
      }
      return result;
    });
  }

  /** 查询成员管理历史，供管理员排查账号、权限及身份组变更。
   *
   * @param id 被管理成员主键字符串。
   * @returns 最近 100 条管理操作，按时间倒序排列。
   */
  async managementHistory(id: string) {
    const events = await this.prisma.memberManagementEvent.findMany({
      where: { userId: BigInt(id) },
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
      take: 100,
      include: {
        actor: {
          select: {
            id: true,
            name: true,
            guildNickname: true,
            avatar: true,
            characters: { where: { isMain: 1 }, take: 1, include: characterInclude },
          },
        },
      },
    });
    return events.map((event) => ({
      id: event.id.toString(),
      actor: serializePublicMember(event.actor),
      action: event.action,
      details: event.details,
      createdAt: event.createdAt.toISOString(),
    }));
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
    if (input.code === HR_GROUP.code) {
      throw new BadRequestException({ code: "RESERVED_GROUP_CODE", message: "hr 为 HR 身份组保留编码" });
    }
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
    if (input.code !== undefined && (groupId === BigInt(HR_GROUP.id)) !== (input.code === HR_GROUP.code)) {
      throw new BadRequestException({
        code: "RESERVED_GROUP_CODE",
        message: "HR 身份组的编码固定为 hr，其他组不能使用该编码",
      });
    }
    const group = await this.prisma.$transaction(async (transaction) => {
      const affectedPlanIds = new Set<bigint>();
      const existingGroup =
        input.wclGuildTagId !== undefined || input.isActive !== undefined
          ? await transaction.guildGroup.findUniqueOrThrow({
              where: { id: groupId },
              select: { wclGuildTagId: true, isActive: true },
            })
          : null;
      const tagChanged =
        existingGroup !== null &&
        input.wclGuildTagId !== undefined &&
        existingGroup.wclGuildTagId !== input.wclGuildTagId;
      const activeChanged =
        existingGroup !== null && input.isActive !== undefined && existingGroup.isActive !== (input.isActive ? 1 : 0);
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
      if (tagChanged || activeChanged) {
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
        await transaction.raidProgressPlan.updateMany({
          where: { id: { in: [...affectedPlanIds] } },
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
      const group = await transaction.guildGroup.findUnique({ where: { id: groupKey }, select: { name: true } });
      const now = new Date();
      const inserted = await transaction.guildGroupMember.createMany({
        data: [{ groupId: groupKey, userId: userKey, addedBy, createdAt: now }],
        skipDuplicates: true,
      });
      if (inserted.count) {
        await invalidatePlanAttendanceForGroup(transaction, groupKey);
        await transaction.guildGroupMembershipHistory.create({
          data: { groupId: groupKey, userId: userKey, addedBy, joinedAt: now },
        });
        await transaction.memberManagementEvent.create({
          data: {
            userId: userKey,
            actorId: addedBy,
            action: "GROUP_JOINED",
            details: `加入身份组 ${group?.name ?? groupKey}`,
          },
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
      const group = await transaction.guildGroup.findUnique({ where: { id: groupKey }, select: { name: true } });
      const result = await transaction.guildGroupMember.deleteMany({
        where: { groupId: groupKey, userId: userKey },
      });
      if (result.count) {
        await invalidatePlanAttendanceForGroup(transaction, groupKey);
        await transaction.guildGroupMembershipHistory.updateMany({
          where: { groupId: groupKey, userId: userKey, leftAt: null },
          data: { leftAt: new Date(), removedBy },
        });
        await transaction.memberManagementEvent.create({
          data: {
            userId: userKey,
            actorId: removedBy,
            action: "GROUP_LEFT",
            details: `移出身份组 ${group?.name ?? groupKey}`,
          },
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

async function invalidatePlanAttendanceForGroup(transaction: Prisma.TransactionClient, groupId: bigint) {
  const plans = await transaction.guildGroupProgressPlan.findMany({
    where: { groupId, inactiveAt: null },
    select: { progressPlanId: true },
  });
  if (!plans.length) return;
  await transaction.raidProgressPlan.updateMany({
    where: { id: { in: plans.map(({ progressPlanId }) => progressPlanId) } },
    data: { wclAttendanceLastSyncedAt: null },
  });
}
