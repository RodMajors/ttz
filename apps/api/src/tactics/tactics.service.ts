import { ConflictException, ForbiddenException, Inject, Injectable, NotFoundException, Optional } from "@nestjs/common";
import {
  type ActivityBossNoteCommitInput,
  type ActivityBossNoteDraftSaveInput,
  type ActivityTacticExecutionSaveInput,
  activityBossNoteCommitResultSchema,
  activityBossNoteDraftDeleteResultSchema,
  activityBossNoteDraftSaveResultSchema,
  activityBossNoteImageUploadResultSchema,
  activityTacticExecutionSchema,
  activityTacticTargetListSchema,
  type BossMechanicTree,
  type BossStrategyCreateInput,
  type BossStrategyItemInput,
  type BossStrategyUpdateInput,
  bossMechanicTreeSchema,
  bossStrategiesByRaidSchema,
  emptyTiptapNoteDocument,
  positioningCanvasSchema,
  type TiptapNoteDocument,
  tiptapNoteDocumentSchema,
} from "@ttz/contracts";
import { bossEncounterCreatureSchema, bossEncounterCreaturesSchema } from "@ttz/contracts/positioning";
import { Prisma } from "@ttz/database";
import type { AuthUser } from "../auth/auth.types";
import { assetUrl } from "../common/asset-url";
import { findMergedEncounterCreature, mergeEncounterCreatureAssets } from "../common/encounter-creature-assets";
import { PrismaService } from "../database/prisma.service";
import { type ActivityNoteImageFile, ActivityNoteImageStorageService } from "./activity-note-image-storage.service";

const strategyItemInclude = {
  taskType: { select: { id: true, code: true, label: true } },
  encounterSection: {
    select: {
      id: true,
      title: true,
      iconAssetKey: true,
      spellId: true,
      spell: {
        select: {
          name: true,
          iconAssetKey: true,
          variants: { orderBy: { difficultyId: "asc" }, take: 1, select: { iconAssetKey: true } },
        },
      },
    },
  },
  playerSpell: {
    select: {
      spellId: true,
      name: true,
      icon: true,
      iconAssetKey: true,
    },
  },
} satisfies Prisma.BossStrategyItemInclude;
type StrategyItemWithRelations = Prisma.BossStrategyItemGetPayload<{ include: typeof strategyItemInclude }>;
type ActivityBossNoteWithEditor = Prisma.ActivityBossNoteGetPayload<{
  include: {
    updater: { select: { id: true; name: true; guildNickname: true } };
    drafts: true;
  };
}>;
const executionInclude = {
  entries: {
    orderBy: [{ orderIndex: "asc" as const }, { id: "asc" as const }],
    include: {
      signup: {
        include: {
          user: { select: { id: true, name: true, guildNickname: true, avatar: true } },
          character: { include: { characterClass: true } },
          specs: true,
        },
      },
    },
  },
} satisfies Prisma.ActivityStrategyTaskExecutionInclude;
type ActivityExecutionWithEntries = Prisma.ActivityStrategyTaskExecutionGetPayload<{
  include: typeof executionInclude;
}>;

/**
 * 新版战术预案维护及当前游戏资料查询的领域服务。
 *
 * @remarks 预案定义只写入 Boss 直接关联的新模型；历史版本仅用于离线归档转换。
 * @since 2026-12-10
 */
@Injectable()
export class TacticsService {
  constructor(
    @Inject(PrismaService) private readonly prisma: PrismaService,
    @Optional()
    @Inject(ActivityNoteImageStorageService)
    private readonly noteImageStorage?: ActivityNoteImageStorageService,
  ) {}

  /**
   * 列出指定 Boss 的启用预案及非归档内容项。
   *
   * @param bossId TTZ Boss 主键。
   * @returns 按创建时间排序的预案及其任务分类、机制、技能信息。
   * @throws NotFoundException Boss 不存在。
   * @remarks 旧版本内容不会在查询请求中隐式转换；历史转换由受控的一次性本地工具执行。
   */
  async listStrategiesForBoss(bossId: bigint) {
    const boss = await this.prisma.bosses.findUnique({
      where: { id: bossId },
      select: { id: true, defaultStrategyId: true },
    });
    if (!boss) throw new NotFoundException({ code: "RAID_BOSS_NOT_FOUND", message: "Boss 不存在" });

    const strategies = await this.prisma.bossStrategy.findMany({
      where: { bossId, status: "ACTIVE" },
      orderBy: [{ createdAt: "asc" }, { id: "asc" }],
      include: {
        definitionItems: {
          where: { archivedAt: null },
          orderBy: [{ orderIndex: "asc" }, { id: "asc" }],
          include: strategyItemInclude,
        },
      },
    });

    return strategies.map((strategy) => ({
      id: strategy.id.toString(),
      bossId: strategy.bossId.toString(),
      name: strategy.name,
      description: strategy.description,
      isDefault: boss.defaultStrategyId === strategy.id,
      items: strategy.definitionItems.map((item) => ({
        id: item.id.toString(),
        strategyId: item.strategyId.toString(),
        kind: item.kind as "POSITIONING" | "ASSIGNMENT" | "SEQUENCE" | "TIMELINE",
        orderIndex: item.orderIndex,
        label: item.label,
        description: item.description,
        config: isJsonObject(item.config) ? item.config : null,
        taskType: item.taskType,
        encounterSection: item.encounterSection
          ? {
              id: item.encounterSection.id,
              title: item.encounterSection.title,
              icon: assetUrl(
                item.encounterSection.spell?.variants?.[0]?.iconAssetKey ??
                  item.encounterSection.spell?.iconAssetKey ??
                  item.encounterSection.iconAssetKey,
              ),
              spellId: item.encounterSection.spellId,
              spellName: item.encounterSection.spell?.name ?? null,
            }
          : null,
        playerSpell: item.playerSpell?.spellId
          ? {
              spellId: item.playerSpell.spellId,
              name: item.playerSpell.name,
              icon: assetUrl(item.playerSpell.iconAssetKey ?? item.playerSpell.icon),
            }
          : null,
        archivedAt: item.archivedAt?.toISOString() ?? null,
      })),
    }));
  }

  /** 列出指定 Boss 对应 JournalEncounterSection.Type=1 的生物及模型 GIF 管理信息。 */
  async listBossCreaturesForManagement(bossId: bigint) {
    const boss = await this.prisma.bosses.findUnique({
      where: { id: bossId },
      select: { id: true, journalEncounterId: true },
    });
    if (!boss) throw new NotFoundException({ code: "RAID_BOSS_NOT_FOUND", message: "Boss 不存在" });
    if (boss.journalEncounterId === null) {
      return [];
    }
    const creatures = await this.listEncounterCreatureAssets(boss.journalEncounterId);
    return bossEncounterCreaturesSchema.parse(
      creatures.map((creature) => ({
        id: creature.id,
        source: creature.source,
        name: creature.name,
        description: creature.description,
        orderIndex: creature.orderIndex,
        modelId: creature.modelId,
        modelFileDataId: creature.modelFileDataId,
        gifUrl: assetUrl(creature.gifAssetKey),
      })),
    );
  }

  /** 校验合并后的遭遇生物确实隶属于当前 Boss。 */
  async requireBossEncounterCreature(bossId: bigint, source: "CREATURE" | "SECTION", creatureId: number) {
    const boss = await this.prisma.bosses.findUnique({
      where: { id: bossId },
      select: { id: true, journalEncounterId: true },
    });
    if (!boss || boss.journalEncounterId === null)
      throw new NotFoundException({ code: "BOSS_GAME_MAPPING_MISSING", message: "Boss 尚未关联游戏遭遇战" });
    const journalEncounterId = boss.journalEncounterId;
    const creatures = await this.listEncounterCreatureAssets(journalEncounterId);
    const creature = findMergedEncounterCreature(creatures, source, creatureId);
    if (!creature) throw new NotFoundException({ code: "BOSS_CREATURE_NOT_FOUND", message: "该生物不属于当前 Boss" });
  }

  /** 仅写入已完成 COS 上传并通过 Boss 归属校验的 GIF 对象键。 */
  async setBossEncounterCreatureGif(
    bossId: bigint,
    source: "CREATURE" | "SECTION",
    creatureId: number,
    gifAssetKey: string | null,
  ) {
    const boss = await this.prisma.bosses.findUnique({
      where: { id: bossId },
      select: { id: true, journalEncounterId: true },
    });
    if (!boss || boss.journalEncounterId === null)
      throw new NotFoundException({ code: "BOSS_GAME_MAPPING_MISSING", message: "Boss 尚未关联游戏遭遇战" });
    const journalEncounterId = boss.journalEncounterId;
    const creatures = await this.listEncounterCreatureAssets(journalEncounterId);
    const creature = findMergedEncounterCreature(creatures, source, creatureId);
    if (!creature) throw new NotFoundException({ code: "BOSS_CREATURE_NOT_FOUND", message: "该生物不属于当前 Boss" });

    await this.prisma.$transaction(async (tx) => {
      if (creature.creatureIds.length) {
        await tx.gameEncounterCreature.updateMany({
          where: { id: { in: creature.creatureIds }, journalEncounterId },
          data: { gifAssetKey },
        });
      }
      if (creature.sectionIds.length) {
        await tx.gameEncounterSection.updateMany({
          where: { id: { in: creature.sectionIds }, journalEncounterId, sourceType: 1 },
          data: { gifAssetKey },
        });
      }
    });

    return bossEncounterCreatureSchema.parse({
      id: creature.id,
      source: creature.source,
      name: creature.name,
      description: creature.description,
      orderIndex: creature.orderIndex,
      modelId: creature.modelId,
      modelFileDataId: creature.modelFileDataId,
      gifUrl: assetUrl(gifAssetKey),
    });
  }

  private async listEncounterCreatureAssets(journalEncounterId: number) {
    const [creatures, sections] = await Promise.all([
      this.prisma.gameEncounterCreature.findMany({
        where: { journalEncounterId },
        include: { model: { select: { modelFileDataId: true } } },
        orderBy: [{ orderIndex: "asc" }, { id: "asc" }],
      }),
      this.prisma.gameEncounterSection.findMany({
        where: { journalEncounterId, sourceType: 1 },
        include: { model: { select: { modelFileDataId: true } } },
        orderBy: [{ orderIndex: "asc" }, { id: "asc" }],
      }),
    ]);
    return mergeEncounterCreatureAssets(creatures, sections);
  }

  /** 批量查询团本内各 Boss 的启用预案，供活动创建表单单次加载。 */
  async listStrategiesForRaid(raidId: bigint) {
    const bosses = await this.prisma.bosses.findMany({
      where: { raid_id: raidId },
      orderBy: [{ order_index: "asc" }, { id: "asc" }],
      select: { id: true, defaultStrategyId: true },
    });
    if (!bosses.length) {
      const raid = await this.prisma.raids.findUnique({ where: { id: raidId }, select: { id: true } });
      if (!raid) throw new NotFoundException({ code: "RAID_NOT_FOUND", message: "团本不存在" });
      return [];
    }
    const strategies = await this.prisma.bossStrategy.findMany({
      where: { bossId: { in: bosses.map((boss) => boss.id) }, status: "ACTIVE" },
      orderBy: [{ createdAt: "asc" }, { id: "asc" }],
      include: {
        definitionItems: {
          where: { archivedAt: null },
          orderBy: [{ orderIndex: "asc" }, { id: "asc" }],
          include: strategyItemInclude,
        },
      },
    });
    const strategiesByBoss = new Map<string, typeof strategies>();
    for (const strategy of strategies) {
      const key = strategy.bossId.toString();
      strategiesByBoss.set(key, [...(strategiesByBoss.get(key) ?? []), strategy]);
    }
    const defaultByBoss = new Map(bosses.map((boss) => [boss.id.toString(), boss.defaultStrategyId]));
    return bossStrategiesByRaidSchema.parse(
      bosses.map((boss) => ({
        bossId: boss.id.toString(),
        strategies: (strategiesByBoss.get(boss.id.toString()) ?? []).map((strategy) => ({
          id: strategy.id.toString(),
          bossId: strategy.bossId.toString(),
          name: strategy.name,
          description: strategy.description,
          isDefault: defaultByBoss.get(boss.id.toString()) === strategy.id,
          items: strategy.definitionItems.map(serializeStrategyItem),
        })),
      })),
    );
  }

  /**
   * 查询管理员使用的全部新模型预案，包括已归档方案。
   *
   * @returns 按团本、Boss 顺序排列的预案、默认状态及内容项。
   * @remarks 此端点仅返回新版模型；旧版本管理入口已退役。
   */
  async listStrategiesForManagement() {
    const strategies = await this.prisma.bossStrategy.findMany({
      orderBy: [{ boss: { raid_id: "asc" } }, { boss: { order_index: "asc" } }, { id: "asc" }],
      include: {
        boss: {
          select: {
            id: true,
            name: true,
            icon: true,
            defaultStrategyId: true,
            raids: { select: { id: true, name: true, icon: true } },
          },
        },
        definitionItems: {
          orderBy: [{ orderIndex: "asc" }, { id: "asc" }],
          include: strategyItemInclude,
        },
      },
    });

    return strategies.map((strategy) => ({
      id: strategy.id.toString(),
      bossId: strategy.bossId.toString(),
      bossName: strategy.boss.name,
      bossIcon: assetUrl(strategy.boss.icon),
      raidId: strategy.boss.raids.id.toString(),
      raidName: strategy.boss.raids.name,
      raidIcon: assetUrl(strategy.boss.raids.icon),
      name: strategy.name,
      description: strategy.description,
      status: strategy.status === "ARCHIVED" ? ("ARCHIVED" as const) : ("ACTIVE" as const),
      isDefault: strategy.boss.defaultStrategyId === strategy.id,
      items: strategy.definitionItems.map(serializeStrategyItem),
    }));
  }

  /** 查询预案编辑器所需的启用任务分类与机制/玩家技能目录。 */
  async getTaskCatalog() {
    const [taskTypes, spells] = await Promise.all([
      this.prisma.strategyTaskType.findMany({
        where: { isActive: true },
        orderBy: [{ isBuiltIn: "desc" }, { label: "asc" }],
      }),
      this.prisma.gameSpell.findMany({
        where: { isActive: true, sourceType: { in: ["ENCOUNTER", "PLAYER"] } },
        orderBy: [{ sourceType: "asc" }, { name: "asc" }],
      }),
    ]);
    return {
      taskTypes: taskTypes.map(({ id, code, label, isBuiltIn }) => ({ id, code, label, isBuiltIn })),
      spells: spells.map(({ id, spellId, name, sourceType, classId, specId, icon, dataSource, isActive }) => ({
        id,
        spellId,
        name,
        sourceType,
        classId,
        specId,
        icon,
        dataSource,
        isActive,
      })),
    };
  }

  /**
   * 创建一个立即可用于新活动选择的 Boss 预案。
   *
   * @param bossId TTZ Boss 主键。
   * @param input 已校验的预案名称和描述。
   * @param userId 创建者用户主键。
   * @returns 新预案的序列化数据，初始不设为 Boss 默认方案。
   * @throws NotFoundException Boss 不存在。
   */
  async createStrategy(bossId: bigint, input: BossStrategyCreateInput, userId: bigint) {
    const boss = await this.prisma.bosses.findUnique({ where: { id: bossId }, select: { id: true } });
    if (!boss) throw new NotFoundException({ code: "RAID_BOSS_NOT_FOUND", message: "Boss 不存在" });

    const strategy = await this.prisma.bossStrategy.create({
      data: {
        bossId,
        name: input.name,
        description: input.description ?? null,
        createdBy: userId,
        status: "ACTIVE",
      },
      select: { id: true, bossId: true, name: true, description: true, status: true, createdAt: true },
    });
    return {
      id: strategy.id.toString(),
      bossId: strategy.bossId.toString(),
      name: strategy.name,
      description: strategy.description,
      status: "ACTIVE" as const,
      createdAt: strategy.createdAt.toISOString(),
    };
  }

  /**
   * 更新预案的名称和描述，不创建版本或复制内容。
   *
   * @param strategyId 预案主键。
   * @param input 至少一个可变预案字段。
   * @returns 更新后的预案基础信息。
   * @throws NotFoundException 预案不存在。
   * @remarks 修改会立即反映到所有引用此预案的活动，因为新模型不保存定义快照。
   */
  async updateStrategy(strategyId: bigint, input: BossStrategyUpdateInput) {
    const existing = await this.prisma.bossStrategy.findUnique({
      where: { id: strategyId },
      select: { id: true, status: true },
    });
    if (!existing) throw new NotFoundException({ code: "STRATEGY_NOT_FOUND", message: "战术方案不存在" });
    if (existing.status !== "ACTIVE") {
      throw new ConflictException({ code: "STRATEGY_ARCHIVED", message: "已归档方案不可修改" });
    }

    const strategy = await this.prisma.bossStrategy.update({
      where: { id: strategyId },
      data: {
        ...(input.name !== undefined ? { name: input.name } : {}),
        ...(input.description !== undefined ? { description: input.description } : {}),
      },
      select: { id: true, name: true, description: true },
    });
    return { id: strategy.id.toString(), name: strategy.name, description: strategy.description };
  }

  /**
   * 启用或归档预案；已有活动仍可读取当前预案定义。
   *
   * @param strategyId 预案主键。
   * @param active 是否改为 ACTIVE。
   * @returns 预案 ID 与新状态。
   * @throws NotFoundException 预案不存在。
   * @remarks 已有活动继续读取归档预案，归档只影响新活动选择。
   */
  async setStrategyActive(strategyId: bigint, active: boolean) {
    const strategy = await this.prisma.bossStrategy.findUnique({
      where: { id: strategyId },
      select: { id: true },
    });
    if (!strategy) throw new NotFoundException({ code: "STRATEGY_NOT_FOUND", message: "战术方案不存在" });

    const updated = await this.prisma.$transaction(
      async (tx) => {
        if (!active) {
          await tx.bosses.updateMany({
            where: { defaultStrategyId: strategyId },
            data: { defaultStrategyId: null },
          });
        }
        return tx.bossStrategy.update({
          where: { id: strategyId },
          data: { status: active ? "ACTIVE" : "ARCHIVED" },
          select: { id: true, status: true },
        });
      },
      { isolationLevel: Prisma.TransactionIsolationLevel.Serializable },
    );
    return { id: updated.id.toString(), status: updated.status as "ACTIVE" | "ARCHIVED" };
  }

  /**
   * 将同一 Boss 的启用预案设为默认，或清空默认预案。
   *
   * @param bossId TTZ Boss 主键。
   * @param strategyId 要设为默认的方案主键；null 表示清空默认。
   * @returns Boss 与当前默认策略 ID。
   * @throws NotFoundException Boss 或预案不存在。
   * @throws ConflictException 预案不属于该 Boss 或已归档。
   */
  async setDefaultStrategy(bossId: bigint, strategyId: bigint | null) {
    await this.prisma.$transaction(
      async (tx) => {
        const boss = await tx.bosses.findUnique({ where: { id: bossId }, select: { id: true } });
        if (!boss) throw new NotFoundException({ code: "RAID_BOSS_NOT_FOUND", message: "Boss 不存在" });

        if (strategyId !== null) {
          const strategy = await tx.bossStrategy.findUnique({
            where: { id: strategyId },
            select: { id: true, bossId: true, status: true },
          });
          if (!strategy) throw new NotFoundException({ code: "STRATEGY_NOT_FOUND", message: "战术方案不存在" });
          if (strategy.bossId !== bossId || strategy.status !== "ACTIVE") {
            throw new ConflictException({
              code: "STRATEGY_DEFAULT_INVALID",
              message: "默认方案必须属于该 Boss 且处于启用状态",
            });
          }
        }

        await tx.bosses.update({ where: { id: bossId }, data: { defaultStrategyId: strategyId } });
      },
      { isolationLevel: Prisma.TransactionIsolationLevel.Serializable },
    );
    return { bossId: bossId.toString(), strategyId: strategyId?.toString() ?? null };
  }

  /**
   * 创建一个新的稳定 ID 预案内容项。
   *
   * @param strategyId 所属预案主键。
   * @param input 统一内容项定义。
   * @returns 创建后的预案 DTO；归档时间为 null。
   * @throws NotFoundException 预案不存在。
   * @throws ConflictException 分类、机制或技能不属于当前有效目录。
   */
  async createStrategyItem(strategyId: bigint, input: BossStrategyItemInput) {
    const strategy = await this.prisma.bossStrategy.findUnique({
      where: { id: strategyId },
      select: { id: true, status: true },
    });
    if (!strategy) throw new NotFoundException({ code: "STRATEGY_NOT_FOUND", message: "战术方案不存在" });
    if (strategy.status !== "ACTIVE") {
      throw new ConflictException({ code: "STRATEGY_ARCHIVED", message: "已归档方案不可修改" });
    }
    await this.validateStrategyItemReferences(strategyId, input);

    const item = await this.prisma.$transaction(
      async (tx) => {
        const activeStrategy = await tx.bossStrategy.findFirst({ where: { id: strategyId, status: "ACTIVE" } });
        if (!activeStrategy) {
          throw new ConflictException({ code: "STRATEGY_ARCHIVED", message: "已归档方案不可修改" });
        }
        return tx.bossStrategyItem.create({
          data: {
            strategyId,
            kind: input.kind,
            orderIndex: input.orderIndex,
            label: input.label,
            description: input.description ?? null,
            taskTypeId: input.taskTypeId ?? null,
            encounterSectionId: input.encounterSectionId ?? null,
            playerSpellId: input.playerSpellId ?? null,
            config:
              input.kind === "POSITIONING" && input.config !== undefined
                ? (input.config as Prisma.InputJsonValue | typeof Prisma.DbNull)
                : undefined,
          },
          include: strategyItemInclude,
        });
      },
      { isolationLevel: Prisma.TransactionIsolationLevel.Serializable },
    );
    return serializeStrategyItem(item);
  }

  /**
   * 更新同一预案中的内容项，沿用其主键以稳定活动执行关联。
   *
   * @param strategyId 所属预案主键。
   * @param itemId 内容项主键。
   * @param input 完整的内容项字段。
   * @returns 更新后的预案内容 DTO。
   * @throws NotFoundException 预案或内容项不存在。
   * @throws ConflictException 方案已归档或目录关联无效。
   */
  async updateStrategyItem(strategyId: bigint, itemId: bigint, input: BossStrategyItemInput) {
    await this.validateStrategyItemReferences(strategyId, input);

    const updated = await this.prisma.$transaction(
      async (tx) => {
        const item = await tx.bossStrategyItem.findFirst({
          where: { id: itemId, strategyId },
          select: { id: true, kind: true, archivedAt: true, strategy: { select: { status: true } } },
        });
        if (!item) throw new NotFoundException({ code: "STRATEGY_ITEM_NOT_FOUND", message: "预案内容项不存在" });
        if (item.strategy.status !== "ACTIVE") {
          throw new ConflictException({ code: "STRATEGY_ARCHIVED", message: "已归档方案不可修改" });
        }
        if (item.archivedAt) {
          throw new ConflictException({ code: "STRATEGY_ITEM_ARCHIVED", message: "已归档内容项不可修改" });
        }
        if (item.kind !== input.kind) {
          const executionCount = await tx.activityStrategyTaskExecution.count({ where: { strategyItemId: itemId } });
          if (executionCount > 0) {
            throw new ConflictException({
              code: "STRATEGY_ITEM_KIND_IN_USE",
              message: "已有活动执行配置的内容项不能更改类型",
            });
          }
        }

        return tx.bossStrategyItem.update({
          where: { id: itemId },
          data: {
            kind: input.kind,
            orderIndex: input.orderIndex,
            label: input.label,
            description: input.description ?? null,
            taskTypeId: input.taskTypeId ?? null,
            encounterSectionId: input.encounterSectionId ?? null,
            playerSpellId: input.playerSpellId ?? null,
            config:
              input.kind === "POSITIONING"
                ? input.config == null
                  ? Prisma.DbNull
                  : (input.config as Prisma.InputJsonValue)
                : Prisma.DbNull,
          },
          include: strategyItemInclude,
        });
      },
      { isolationLevel: Prisma.TransactionIsolationLevel.Serializable },
    );
    return serializeStrategyItem(updated);
  }

  /**
   * 软归档预案内容项；已有活动的执行记录保留并继续显示。
   *
   * @param strategyId 所属预案主键。
   * @param itemId 内容项主键。
   * @returns 已归档的内容项 ID 和时间。
   * @throws NotFoundException 目标内容项不存在。
   * @remarks 已归档内容项不供新活动配置；既有活动仍可管理其已经建立的执行配置。
   */
  async archiveStrategyItem(strategyId: bigint, itemId: bigint) {
    const archivedAt = new Date();
    await this.prisma.$transaction(
      async (tx) => {
        const item = await tx.bossStrategyItem.findFirst({
          where: { id: itemId, strategyId },
          select: { id: true, archivedAt: true, strategy: { select: { status: true } } },
        });
        if (!item) throw new NotFoundException({ code: "STRATEGY_ITEM_NOT_FOUND", message: "预案内容项不存在" });
        if (item.strategy.status !== "ACTIVE") {
          throw new ConflictException({ code: "STRATEGY_ARCHIVED", message: "请先启用预案再归档内容项" });
        }
        if (item.archivedAt) {
          throw new ConflictException({ code: "STRATEGY_ITEM_ARCHIVED", message: "该内容项已经归档" });
        }
        // Soft archival preserves activity execution rows and keeps the referenced item readable.
        await tx.bossStrategyItem.update({ where: { id: itemId }, data: { archivedAt } });
      },
      { isolationLevel: Prisma.TransactionIsolationLevel.Serializable },
    );
    return { id: itemId.toString(), archivedAt: archivedAt.toISOString() };
  }

  /**
   * 恢复已软归档的预案内容项。
   *
   * @param strategyId 所属预案主键。
   * @param itemId 内容项主键。
   * @returns 恢复后的内容项 DTO。
   * @throws NotFoundException 预案或内容项不存在。
   * @throws ConflictException 所属预案仍归档，或内容项当前未归档。
   */
  async restoreStrategyItem(strategyId: bigint, itemId: bigint) {
    const item = await this.prisma.bossStrategyItem.findFirst({
      where: { id: itemId, strategyId },
      select: { id: true, archivedAt: true, strategy: { select: { status: true } } },
    });
    if (!item) throw new NotFoundException({ code: "STRATEGY_ITEM_NOT_FOUND", message: "预案内容项不存在" });
    if (item.strategy.status !== "ACTIVE") {
      throw new ConflictException({ code: "STRATEGY_ARCHIVED", message: "请先启用预案再恢复内容项" });
    }
    if (!item.archivedAt) {
      throw new ConflictException({ code: "STRATEGY_ITEM_NOT_ARCHIVED", message: "该内容项当前未归档" });
    }

    const restored = await this.prisma.bossStrategyItem.update({
      where: { id: itemId },
      data: { archivedAt: null },
      include: strategyItemInclude,
    });
    return serializeStrategyItem(restored);
  }

  /**
   * 查询活动 Boss 目标当前引用的预案项、本场执行安排和当前用户的笔记草稿。
   *
   * @param activityId 活动主键。
   * @param viewer 当前会话用户。
   * @returns 每个 Boss 目标的实时预案定义、执行人员与正式/个人草稿笔记。
   * @throws NotFoundException 活动不存在或当前用户无权查看草稿活动。
   * @remarks 未创建执行配置的内容项以 revision 0、空人员集合返回；不读取旧策略快照。
   */
  async getActivityExecution(activityId: bigint, viewer: AuthUser) {
    const activity = await this.getTacticsActivity(activityId, viewer, false);
    const targets = await this.prisma.activityRaidTarget.findMany({
      where: { activityId },
      orderBy: [{ orderIndex: "asc" }, { id: "asc" }],
      include: {
        boss: { select: { id: true, name: true } },
        strategy: {
          include: {
            definitionItems: {
              orderBy: [{ orderIndex: "asc" }, { id: "asc" }],
              include: strategyItemInclude,
            },
          },
        },
      },
    });
    if (!targets.length) return [];
    const targetIds = targets.map(({ id }) => id);
    const [executions, notes] = await Promise.all([
      this.prisma.activityStrategyTaskExecution.findMany({
        where: { targetId: { in: targetIds } },
        orderBy: [{ targetId: "asc" }, { id: "asc" }],
        include: executionInclude,
      }),
      this.prisma.activityBossNote.findMany({
        where: { targetId: { in: targetIds } },
        include: {
          updater: { select: { id: true, name: true, guildNickname: true } },
          drafts: activity.canEditBossNotes ? { where: { userId: viewer.id }, take: 1 } : false,
        },
      }),
    ]);
    const entrySignupIds = [
      ...new Set(executions.flatMap((execution) => execution.entries.map((entry) => entry.signupId))),
    ];
    const validSignups = entrySignupIds.length
      ? await this.prisma.activitySignup.findMany({
          where: {
            activityId,
            id: { in: entrySignupIds },
            characterId: { not: null },
          },
          select: { id: true },
        })
      : [];
    const validSignupIds = new Set(validSignups.map((signup) => signup.id.toString()));
    const executionByTargetItem = new Map<string, ActivityExecutionWithEntries>();
    for (const execution of executions) {
      const key = `${execution.targetId}:${execution.strategyItemId}`;
      // A stale member entry should not hide the task itself, its notes, revision,
      // or other still-valid assignments. Roster transitions normally clean up
      // entries; this also handles a roster change racing an assignment save.
      executionByTargetItem.set(key, {
        ...execution,
        entries: execution.entries.filter((entry) => validSignupIds.has(entry.signupId.toString())),
      });
    }
    const noteByTarget = new Map(notes.map((note) => [note.targetId.toString(), note]));
    return activityTacticTargetListSchema.parse(
      targets.map((target) => ({
        targetId: target.id.toString(),
        bossId: target.boss.id.toString(),
        bossName: target.boss.name,
        strategyId: target.strategy?.id.toString() ?? null,
        strategyName: target.strategy?.name ?? null,
        strategyStatus: target.strategy?.status === "ARCHIVED" ? "ARCHIVED" : target.strategy ? "ACTIVE" : null,
        items:
          target.strategy?.definitionItems.map((item) => {
            const execution = executionByTargetItem.get(`${target.id}:${item.id}`);
            return {
              ...serializeStrategyItem(item),
              execution: execution
                ? {
                    id: execution.id.toString(),
                    strategyItemId: execution.strategyItemId.toString(),
                    revision: execution.revision,
                    notes: execution.notes,
                    updatedAt: execution.updatedAt.toISOString(),
                    entries: execution.entries.map(serializeActivityTacticEntry),
                  }
                : null,
            };
          }) ?? [],
        note: serializeActivityBossNote(noteByTarget.get(target.id.toString()), viewer.id, activity.canEditBossNotes),
      })),
    );
  }

  /**
   * 保存某个活动任务本场的人员安排与时序参数。
   *
   * @param activityId 活动主键。
   * @param targetId 活动 Boss 目标主键。
   * @param itemId 被配置的预案内容项主键。
   * @param input 乐观锁修订号、备注和成员执行条目。
   * @param editor 当前操作用户。
   * @returns 更新后的执行配置修订号和条目。
   * @throws ForbiddenException 当前用户不是活动负责人或管理员。
   * @throws NotFoundException 活动、Boss 目标、任务项或报名不存在。
   * @throws ConflictException 任务类型约束、活动状态或 revision 冲突。
   */
  async saveActivityTaskExecution(
    activityId: bigint,
    targetId: bigint,
    itemId: bigint,
    input: ActivityTacticExecutionSaveInput,
    editor: AuthUser,
  ) {
    await this.getTacticsActivity(activityId, editor, true);
    const target = await this.prisma.activityRaidTarget.findFirst({
      where: { id: targetId, activityId },
      select: { id: true, strategyId: true },
    });
    if (!target)
      throw new NotFoundException({ code: "ACTIVITY_BOSS_TARGET_NOT_FOUND", message: "活动 Boss 目标不存在" });
    if (!target.strategyId) {
      throw new ConflictException({ code: "ACTIVITY_BOSS_STRATEGY_MISSING", message: "该 Boss 目标尚未关联新版预案" });
    }
    const strategyId = target.strategyId;

    const item = await this.prisma.bossStrategyItem.findFirst({
      where: { id: itemId, strategyId },
      select: { id: true, kind: true },
    });
    if (!item) throw new NotFoundException({ code: "STRATEGY_ITEM_NOT_FOUND", message: "预案内容项不存在" });
    validateExecutionEntries(item.kind, input.entries);

    const signupIds = [...new Set(input.entries.map((entry) => BigInt(entry.signupId)))];
    const updated = await this.prisma.$transaction(
      async (tx) => {
        const activity = await tx.activity.findFirst({
          where: activityWritableWhere(activityId, new Date()),
          select: { id: true },
        });
        if (!activity) {
          throw new ConflictException({ code: "ACTIVITY_ROSTER_LOCKED", message: "名单已锁定或活动已结束" });
        }
        const currentTarget = await tx.activityRaidTarget.findFirst({
          where: { id: targetId, activityId, strategyId },
          select: { id: true },
        });
        if (!currentTarget) {
          throw new ConflictException({
            code: "ACTIVITY_BOSS_STRATEGY_CHANGED",
            message: "活动关联预案已变化，请刷新后重试",
          });
        }
        const currentItem = await tx.bossStrategyItem.findFirst({
          where: { id: itemId, strategyId },
          select: { id: true, kind: true, archivedAt: true },
        });
        if (!currentItem) {
          throw new ConflictException({ code: "STRATEGY_ITEM_ARCHIVED", message: "内容项已归档或不再属于当前预案" });
        }
        validateExecutionEntries(currentItem.kind, input.entries);
        if (signupIds.length) {
          const signups = await tx.activitySignup.findMany({
            where: {
              activityId,
              id: { in: signupIds },
              characterId: { not: null },
            },
            select: { id: true },
          });
          if (signups.length !== signupIds.length) {
            throw new ConflictException({
              code: "STRATEGY_SIGNUP_INVALID",
              message: "战术安排只能选择本场活动中已指定角色的成员",
            });
          }
        }
        let execution = await tx.activityStrategyTaskExecution.findUnique({
          where: { targetId_strategyItemId: { targetId, strategyItemId: itemId } },
          select: { id: true, revision: true },
        });
        if (currentItem.archivedAt && !execution) {
          throw new ConflictException({
            code: "STRATEGY_ITEM_ARCHIVED",
            message: "已归档内容项仅允许编辑已有活动安排，不能新增安排",
          });
        }
        if (!execution) {
          if (input.revision !== 0) {
            throw new ConflictException({ code: "VERSION_CONFLICT", message: "战术执行配置已变化，请刷新后重试" });
          }
          if (currentItem.archivedAt) {
            throw new ConflictException({
              code: "STRATEGY_ITEM_ARCHIVED",
              message: "已归档内容项不能新增活动执行安排",
            });
          }
          execution = await tx.activityStrategyTaskExecution.create({
            data: { targetId, strategyItemId: itemId, revision: 1 },
            select: { id: true, revision: true },
          });
        } else {
          const changed = await tx.activityStrategyTaskExecution.updateMany({
            where: { id: execution.id, revision: input.revision },
            data: {
              revision: { increment: 1 },
              notes: input.notes,
              updatedBy: editor.id,
            },
          });
          if (!changed.count) {
            throw new ConflictException({
              code: "VERSION_CONFLICT",
              message: "战术执行配置已被其他人修改，请刷新后重试",
            });
          }
          execution = { ...execution, revision: execution.revision + 1 };
        }

        if (input.revision === 0 && execution.revision === 1) {
          await tx.activityStrategyTaskExecution.update({
            where: { id: execution.id },
            data: { notes: input.notes, updatedBy: editor.id },
          });
        }
        await tx.activityStrategyTaskEntry.deleteMany({ where: { executionId: execution.id } });
        if (input.entries.length) {
          await tx.activityStrategyTaskEntry.createMany({
            data: input.entries.map((entry) => ({
              executionId: execution.id,
              signupId: BigInt(entry.signupId),
              orderIndex: entry.orderIndex,
              offsetMs: entry.offsetMs,
              windowMs: entry.windowMs ?? null,
              phaseLabel: entry.phaseLabel ?? null,
              occurrence:
                currentItem.kind === "SEQUENCE"
                  ? entry.orderIndex
                  : currentItem.kind === "TIMELINE"
                    ? entry.occurrence
                    : 0,
              reminderMs: entry.reminderMs ?? null,
              assignedBy: editor.id,
            })),
          });
        }
        const result = await tx.activityStrategyTaskExecution.findUniqueOrThrow({
          where: { id: execution.id },
          include: executionInclude,
        });
        return result;
      },
      { isolationLevel: Prisma.TransactionIsolationLevel.Serializable },
    );

    return activityTacticExecutionResult(updated);
  }

  /**
   * 上传活动 Boss 笔记图片；仅活动负责人/管理员可上传，且目标 Boss 必须属于该活动。
   *
   * @param activityId 活动主键。
   * @param targetId 活动 Boss 目标主键。
   * @param file 已由 multipart 中间件读取的图片。
   * @param editor 当前编辑者。
   * @returns COS 中图片的公开 HTTPS 地址。
   * @throws ForbiddenException 当前用户无权编辑活动战术。
   * @throws NotFoundException 活动或 Boss 目标不存在。
   * @remarks 草稿活动不因计划结束时间已过而失去编辑能力；图片存储在 `activity-notes/` 前缀。
   */
  async uploadActivityBossNoteImage(
    activityId: bigint,
    targetId: bigint,
    file: ActivityNoteImageFile,
    editor: AuthUser,
  ) {
    await this.getTacticsActivity(activityId, editor, true, true);
    const target = await this.prisma.activityRaidTarget.findFirst({
      where: { id: targetId, activityId },
      select: { id: true },
    });
    if (!target)
      throw new NotFoundException({ code: "ACTIVITY_BOSS_TARGET_NOT_FOUND", message: "活动 Boss 目标不存在" });
    if (!this.noteImageStorage)
      throw new ConflictException({ code: "COS_NOT_CONFIGURED", message: "图片上传服务不可用" });
    const uploaded = await this.noteImageStorage.upload(activityId, targetId, file);
    return activityBossNoteImageUploadResultSchema.parse({ url: uploaded.url });
  }

  /**
   * 为当前编辑者自动保存一份互不覆盖的本场 Boss 笔记草稿。
   *
   * @param activityId 活动主键。
   * @param targetId 活动 Boss 目标主键。
   * @param input 正式笔记基准 revision、草稿 revision 与 TipTap JSON。
   * @param editor 当前操作用户。
   * @returns 下一草稿 revision 和保存时间。
   * @throws ForbiddenException 当前用户不是活动负责人或管理员。
   * @throws ConflictException 正式笔记或该用户草稿已变化。
   */
  async saveActivityBossNoteDraft(
    activityId: bigint,
    targetId: bigint,
    input: ActivityBossNoteDraftSaveInput,
    editor: AuthUser,
  ) {
    await this.getTacticsActivity(activityId, editor, true, true);
    assertActivityNoteImageUrls(input.content);
    const now = new Date();
    const draftRevision = await this.prisma.$transaction(
      async (tx) => {
        const currentActivity = await tx.activity.findFirst({
          where: activityWritableWhere(activityId, now),
          select: { id: true },
        });
        if (!currentActivity) {
          throw new ConflictException({
            code: "ACTIVITY_ROSTER_LOCKED",
            message: "活动已锁定或结束，不能修改本场笔记",
          });
        }
        const target = await tx.activityRaidTarget.findFirst({
          where: { id: targetId, activityId },
          select: { id: true },
        });
        if (!target)
          throw new NotFoundException({ code: "ACTIVITY_BOSS_TARGET_NOT_FOUND", message: "活动 Boss 目标不存在" });
        const note = await tx.activityBossNote.upsert({
          where: { targetId },
          create: {
            targetId,
            contentJson: emptyTiptapNoteDocument as unknown as Prisma.InputJsonValue,
            revision: 0,
          },
          update: {},
          select: { id: true, revision: true },
        });
        if (note.revision !== input.baseNoteRevision) {
          throw new ConflictException({ code: "ACTIVITY_NOTE_CONFLICT", message: "正式笔记已更新，请刷新后合并草稿" });
        }
        const draft = await tx.activityBossNoteDraft.findUnique({
          where: { noteId_userId: { noteId: note.id, userId: editor.id } },
        });
        if (!draft) {
          if (input.draftRevision !== 0) {
            throw new ConflictException({
              code: "ACTIVITY_NOTE_DRAFT_CONFLICT",
              message: "个人草稿已变化，请刷新后重试",
            });
          }
          const created = await tx.activityBossNoteDraft.create({
            data: {
              noteId: note.id,
              userId: editor.id,
              contentJson: input.content as unknown as Prisma.InputJsonValue,
              draftRevision: 1,
              baseNoteRevision: note.revision,
            },
            select: { draftRevision: true },
          });
          return created.draftRevision;
        }
        if (draft.draftRevision !== input.draftRevision || draft.baseNoteRevision !== input.baseNoteRevision) {
          throw new ConflictException({
            code: "ACTIVITY_NOTE_DRAFT_CONFLICT",
            message: "个人草稿已变化，请刷新后重试",
          });
        }
        const changed = await tx.activityBossNoteDraft.updateMany({
          where: { id: draft.id, draftRevision: input.draftRevision, baseNoteRevision: input.baseNoteRevision },
          data: {
            contentJson: input.content as unknown as Prisma.InputJsonValue,
            draftRevision: { increment: 1 },
            updatedAt: now,
          },
        });
        if (!changed.count) {
          throw new ConflictException({
            code: "ACTIVITY_NOTE_DRAFT_CONFLICT",
            message: "个人草稿已变化，请刷新后重试",
          });
        }
        return input.draftRevision + 1;
      },
      { isolationLevel: Prisma.TransactionIsolationLevel.Serializable },
    );
    return activityBossNoteDraftSaveResultSchema.parse({ draftRevision, updatedAt: now.toISOString() });
  }

  /**
   * 将当前编辑者的自动草稿提交为所有活动成员可见的正式笔记。
   *
   * @param activityId 活动主键。
   * @param targetId 活动 Boss 目标主键。
   * @param input 正式笔记基准 revision 与最后一次草稿 revision。
   * @param editor 当前操作用户。
   * @returns 新正式笔记 revision 和更新时间。
   * @throws ConflictException 正式笔记或草稿已变化。
   */
  async commitActivityBossNote(
    activityId: bigint,
    targetId: bigint,
    input: ActivityBossNoteCommitInput,
    editor: AuthUser,
  ) {
    await this.getTacticsActivity(activityId, editor, true, true);
    const updatedAt = new Date();
    const revision = await this.prisma.$transaction(
      async (tx) => {
        const target = await tx.activityRaidTarget.findFirst({
          where: { id: targetId, activityId },
          select: { id: true },
        });
        if (!target)
          throw new NotFoundException({ code: "ACTIVITY_BOSS_TARGET_NOT_FOUND", message: "活动 Boss 目标不存在" });
        const currentActivity = await tx.activity.findFirst({
          where: activityWritableWhere(activityId, updatedAt),
          select: { id: true },
        });
        if (!currentActivity) {
          throw new ConflictException({
            code: "ACTIVITY_ROSTER_LOCKED",
            message: "活动已锁定或结束，不能提交本场笔记",
          });
        }
        const note = await tx.activityBossNote.findUnique({ where: { targetId } });
        if (!note) throw new NotFoundException({ code: "ACTIVITY_NOTE_NOT_FOUND", message: "本场 Boss 笔记不存在" });
        if (note.revision !== input.baseNoteRevision) {
          throw new ConflictException({
            code: "ACTIVITY_NOTE_CONFLICT",
            message: "正式笔记已由其他人更新，请刷新后检查草稿",
          });
        }
        const draft = await tx.activityBossNoteDraft.findUnique({
          where: { noteId_userId: { noteId: note.id, userId: editor.id } },
        });
        if (!draft || draft.draftRevision !== input.draftRevision || draft.baseNoteRevision !== note.revision) {
          throw new ConflictException({
            code: "ACTIVITY_NOTE_DRAFT_CONFLICT",
            message: "草稿已变化或基于旧版本，请刷新后重试",
          });
        }
        const changed = await tx.activityBossNote.updateMany({
          where: { id: note.id, revision: input.baseNoteRevision },
          data: {
            contentJson: draft.contentJson as Prisma.InputJsonValue,
            revision: { increment: 1 },
            updatedBy: editor.id,
            updatedAt,
          },
        });
        if (!changed.count)
          throw new ConflictException({ code: "ACTIVITY_NOTE_CONFLICT", message: "正式笔记已变化，请刷新后重试" });
        await tx.activityBossNoteDraft.delete({ where: { id: draft.id } });
        return input.baseNoteRevision + 1;
      },
      { isolationLevel: Prisma.TransactionIsolationLevel.Serializable },
    );
    return activityBossNoteCommitResultSchema.parse({ revision, updatedAt: updatedAt.toISOString() });
  }

  /**
   * 删除当前编辑者自己的笔记草稿，不影响正式笔记或其他人的草稿。
   *
   * @param activityId 活动主键。
   * @param targetId 活动 Boss 目标主键。
   * @param draftRevision 客户端读取到的草稿 revision。
   * @param editor 当前操作用户。
   * @returns 是否删除了草稿。
   * @throws ConflictException 草稿已由其他页面更新。
   */
  async deleteActivityBossNoteDraft(activityId: bigint, targetId: bigint, draftRevision: number, editor: AuthUser) {
    await this.getTacticsActivity(activityId, editor, true, true);
    const target = await this.prisma.activityRaidTarget.findFirst({
      where: { id: targetId, activityId },
      select: { id: true },
    });
    if (!target)
      throw new NotFoundException({ code: "ACTIVITY_BOSS_TARGET_NOT_FOUND", message: "活动 Boss 目标不存在" });
    const activity = await this.prisma.activity.findFirst({
      where: activityWritableWhere(activityId, new Date()),
      select: { id: true },
    });
    if (!activity)
      throw new ConflictException({ code: "ACTIVITY_ROSTER_LOCKED", message: "活动已锁定或结束，不能丢弃笔记草稿" });
    const note = await this.prisma.activityBossNote.findUnique({ where: { targetId }, select: { id: true } });
    if (!note) return { deleted: false };
    const deleted = await this.prisma.activityBossNoteDraft.deleteMany({
      where: { noteId: note.id, userId: editor.id, draftRevision },
    });
    if (!deleted.count) {
      const draft = await this.prisma.activityBossNoteDraft.findUnique({
        where: { noteId_userId: { noteId: note.id, userId: editor.id } },
        select: { id: true },
      });
      if (draft)
        throw new ConflictException({ code: "ACTIVITY_NOTE_DRAFT_CONFLICT", message: "个人草稿已变化，请刷新后重试" });
    }
    return activityBossNoteDraftDeleteResultSchema.parse({ deleted: deleted.count > 0 });
  }

  private async validateStrategyItemReferences(strategyId: bigint, input: BossStrategyItemInput) {
    if (input.kind === "POSITIONING" && input.config != null) {
      const configResult = positioningCanvasSchema.safeParse(input.config);
      if (!configResult.success) {
        throw new ConflictException({
          code: "STRATEGY_POSITIONING_CONFIG_INVALID",
          message: configResult.error.issues[0]?.message ?? "站位画布配置无效",
        });
      }
    }
    if (input.taskTypeId != null) {
      const taskType = await this.prisma.strategyTaskType.findFirst({
        where: { id: input.taskTypeId, isActive: true },
        select: { id: true },
      });
      if (!taskType) {
        throw new ConflictException({ code: "STRATEGY_TASK_TYPE_INVALID", message: "任务分类不存在或已停用" });
      }
    }

    if (input.encounterSectionId != null) {
      const section = await this.prisma.gameEncounterSection.findFirst({
        where: {
          id: input.encounterSectionId,
          encounter: { mappedBosses: { some: { bossStrategies: { some: { id: strategyId } } } } },
        },
        select: { id: true },
      });
      if (!section) {
        throw new ConflictException({
          code: "STRATEGY_MECHANIC_INVALID",
          message: "所选机制不属于该预案 Boss 的已导入目录",
        });
      }
    }

    if (input.playerSpellId != null) {
      const spell = await this.prisma.gameSpell.findFirst({
        where: {
          spellId: input.playerSpellId,
          sourceType: "PLAYER",
          isActive: true,
          ...(input.kind === "POSITIONING" ? {} : { isSearchable: true }),
        },
        select: { id: true },
      });
      if (!spell) {
        throw new ConflictException({ code: "STRATEGY_PLAYER_SPELL_INVALID", message: "所选玩家技能不存在或已停用" });
      }
    }
  }

  /**
   * 搜索指定 Boss 对应遭遇的当前资料 build 机制章节。
   *
   * @param bossId TTZ Boss 主键。
   * @param query 已校验的搜索词及结果数量上限。
   * @returns 按 Journal 顺序排列的机制；无映射或未应用资料时返回空数组。
   * @throws NotFoundException Boss 不存在。
   * @remarks 查询同时约束 JournalEncounter ID、当前 build 和 locale，不进行名称猜测或外部网络调用。
   */
  async searchBossMechanics(bossId: bigint, query: { search?: string; limit: number }) {
    const [boss, currentDataset] = await Promise.all([
      this.prisma.bosses.findUnique({ where: { id: bossId }, select: { id: true, journalEncounterId: true } }),
      this.getCurrentDataset(),
    ]);
    if (!boss) throw new NotFoundException({ code: "RAID_BOSS_NOT_FOUND", message: "Boss 不存在" });
    if (boss.journalEncounterId === null || !currentDataset) return [];

    const search = query.search?.trim();
    const sections = await this.prisma.gameEncounterSection.findMany({
      where: {
        journalEncounterId: boss.journalEncounterId,
        sourceBuild: currentDataset.sourceBuild,
        locale: currentDataset.locale,
        ...(search
          ? {
              OR: [
                { title: { contains: search } },
                { bodyText: { contains: search } },
                { spell: { name: { contains: search } } },
              ],
            }
          : {}),
      },
      orderBy: [{ orderIndex: "asc" }, { id: "asc" }],
      take: query.limit,
      select: {
        id: true,
        title: true,
        bodyText: true,
        iconAssetKey: true,
        spellId: true,
        parentSectionId: true,
        orderIndex: true,
        spell: { select: { name: true } },
      },
    });

    return sections.map((section) => ({
      id: section.id,
      title: section.title,
      bodyText: section.bodyText,
      icon: assetUrl(section.iconAssetKey),
      spellId: section.spellId,
      spellName: section.spell?.name ?? null,
      parentSectionId: section.parentSectionId,
      orderIndex: section.orderIndex,
    }));
  }

  /**
   * 获取指定 Boss 当前资料版本的技能手册章节树。
   *
   * @param bossId TTZ Boss 主键。
   * @returns 阶段/实体/技能节点及递归解析 spellname/spelldesc 所需的技能字典；职责提示不包含在结果中。
   * @throws NotFoundException Boss 不存在。
   * @remarks 标题、说明和技能图标均来自当前已应用 build/locale，不根据名称推断资料映射。
   */
  async getBossMechanicTree(bossId: bigint): Promise<BossMechanicTree> {
    const [boss, currentDataset] = await Promise.all([
      this.prisma.bosses.findUnique({ where: { id: bossId }, select: { id: true, journalEncounterId: true } }),
      this.getCurrentDataset(),
    ]);
    if (!boss) throw new NotFoundException({ code: "RAID_BOSS_NOT_FOUND", message: "Boss 不存在" });
    if (boss.journalEncounterId === null || !currentDataset) return { nodes: [], spellReferences: [] };

    const sections = await this.prisma.gameEncounterSection.findMany({
      where: {
        journalEncounterId: boss.journalEncounterId,
        sourceBuild: currentDataset.sourceBuild,
        locale: currentDataset.locale,
        sourceType: { not: 3 },
      },
      orderBy: [{ orderIndex: "asc" }, { id: "asc" }],
      select: {
        id: true,
        parentSectionId: true,
        firstChildSectionId: true,
        nextSiblingSectionId: true,
        orderIndex: true,
        sourceType: true,
        title: true,
        bodyText: true,
        spellId: true,
        iconAssetKey: true,
        spell: {
          select: {
            name: true,
            description: true,
            iconAssetKey: true,
            variants: {
              orderBy: { difficultyId: "asc" },
              take: 1,
              select: { iconAssetKey: true },
            },
          },
        },
      },
    });

    const spellReferences = new Map<number, { spellId: number; name: string; description: string | null }>();
    const pendingSpellIds = new Set<number>();
    for (const section of sections) {
      if (section.spellId && section.spell) {
        spellReferences.set(section.spellId, {
          spellId: section.spellId,
          name: section.spell.name,
          description: section.spell.description,
        });
      }
      for (const source of [section.bodyText, section.spell?.description]) {
        for (const spellId of extractSpellReferenceIds(source)) pendingSpellIds.add(spellId);
      }
    }

    const queriedSpellIds = new Set<number>();
    for (let depth = 0; depth < 8 && pendingSpellIds.size && queriedSpellIds.size < 2_000; depth += 1) {
      const nextIds = [...pendingSpellIds]
        .filter((spellId) => !queriedSpellIds.has(spellId) && !spellReferences.has(spellId))
        .slice(0, 2_000 - queriedSpellIds.size);
      pendingSpellIds.clear();
      if (!nextIds.length) break;
      for (const spellId of nextIds) queriedSpellIds.add(spellId);

      for (let offset = 0; offset < nextIds.length; offset += 200) {
        const batch = nextIds.slice(offset, offset + 200);
        const referencedSpells = await this.prisma.gameSpell.findMany({
          where: {
            spellId: { in: batch },
            sourceBuild: currentDataset.sourceBuild,
            locale: currentDataset.locale,
          },
          select: { spellId: true, name: true, description: true },
        });
        for (const spell of referencedSpells) {
          if (!spell.spellId) continue;
          spellReferences.set(spell.spellId, {
            spellId: spell.spellId,
            name: spell.name,
            description: spell.description,
          });
          for (const nestedSpellId of extractSpellReferenceIds(spell.description)) {
            if (!queriedSpellIds.has(nestedSpellId)) pendingSpellIds.add(nestedSpellId);
          }
        }
      }
    }

    const nodes = sections.map((section) => ({
      id: section.id,
      parentSectionId: section.parentSectionId,
      firstChildSectionId: section.firstChildSectionId,
      nextSiblingSectionId: section.nextSiblingSectionId,
      orderIndex: section.orderIndex,
      sourceType: section.sourceType,
      title: section.title,
      bodyText: section.bodyText,
      spellId: section.spellId,
      spellName: section.spell?.name ?? null,
      spellDescription: section.spell?.description ?? null,
      icon:
        section.sourceType === 2
          ? assetUrl(section.spell?.variants[0]?.iconAssetKey ?? section.spell?.iconAssetKey ?? section.iconAssetKey)
          : null,
      inlineTextures: getInlineTexturePaths(
        [section.bodyText, section.spell?.description].filter(Boolean).join("\n"),
      ).map((path) => ({ path, url: assetUrl(path) })),
    }));

    return bossMechanicTreeSchema.parse({
      nodes,
      spellReferences: [...spellReferences.values()]
        .sort((left, right) => left.spellId - right.spellId)
        .map((spell) => ({
          ...spell,
          inlineTextures: getInlineTexturePaths(spell.description).map((path) => ({ path, url: assetUrl(path) })),
        })),
    });
  }

  /**
   * 按名称搜索当前 build 的技能，并兼容已有手工目录条目。
   *
   * @param query 已校验的名称、副标题/说明搜索词、来源类别与结果上限。
   * @returns 技能目录项及由当前 ListFile/COS object key 生成的图标地址。
   * @remarks 未设置当前已应用资料时只返回旧手工项；搜索结果不包含不可搜索或已停用技能。
   */
  async searchSpells(query: { search?: string; sourceType?: "ENCOUNTER" | "PLAYER" | "UNCLASSIFIED"; limit: number }) {
    const currentDataset = await this.getCurrentDataset();
    const search = query.search?.trim();
    const filters: Prisma.GameSpellWhereInput[] = [];
    filters.push(
      currentDataset
        ? {
            OR: [{ sourceBuild: currentDataset.sourceBuild, locale: currentDataset.locale }, { sourceBuild: null }],
          }
        : { sourceBuild: null },
    );
    if (search) {
      filters.push({
        OR: [
          { name: { contains: search } },
          { nameSubtext: { contains: search } },
          { description: { contains: search } },
        ],
      });
    }
    const spells = await this.prisma.gameSpell.findMany({
      where: {
        isActive: true,
        isSearchable: true,
        ...(query.sourceType ? { sourceType: query.sourceType } : {}),
        ...(query.sourceType === "PLAYER" ? { spellId: { not: null } } : {}),
        AND: filters,
      },
      orderBy: [{ name: "asc" }, { id: "asc" }],
      take: query.limit,
      include: {
        variants: currentDataset
          ? { where: { sourceBuild: currentDataset.sourceBuild, difficultyId: 0 }, take: 1 }
          : false,
      },
    });

    return spells.map((spell) => ({
      id: spell.id,
      spellId: spell.spellId,
      name: spell.name,
      nameSubtext: spell.nameSubtext,
      description: spell.description,
      sourceType: spell.sourceType as "ENCOUNTER" | "PLAYER" | "UNCLASSIFIED",
      icon: assetUrl(spell.variants[0]?.iconAssetKey ?? spell.iconAssetKey ?? spell.icon),
    }));
  }

  /**
   * 读取最近标记为 current 且状态为 APPLIED 的资料版本。
   *
   * @returns 当前 build 与 locale；未完成首次导入时为 null。
   */
  private getCurrentDataset() {
    return this.prisma.gameDataSyncRun.findFirst({
      where: { isCurrent: true, currentDatasetSlot: 1, status: "APPLIED" },
      orderBy: [{ finishedAt: "desc" }, { id: "desc" }],
      select: { sourceBuild: true, locale: true },
    });
  }

  /** 校验活动可见性、管理权限及战术编辑时的活动生命周期。 */
  private async getTacticsActivity(activityId: bigint, viewer: AuthUser, forWrite: boolean, administratorOnly = false) {
    const activity = await this.prisma.activity.findFirst({
      where: { id: activityId, isDeleted: 0 },
      select: { id: true, creator: true, status: true, endAt: true, rosterLockedAt: true },
    });
    if (!activity || (activity.status === 0 && activity.creator !== viewer.id && viewer.privilege < 1)) {
      throw new NotFoundException({ code: "ACTIVITY_NOT_FOUND", message: "活动不存在" });
    }
    const canManage = activity.creator === viewer.id || viewer.privilege >= 1;
    const canEditBossNotes = viewer.privilege >= 1;
    if (forWrite && administratorOnly && !canEditBossNotes) {
      throw new ForbiddenException({ code: "BOSS_NOTE_ADMIN_ONLY", message: "本场 Boss 笔记仅管理员可编辑" });
    }
    if (forWrite && !canManage) {
      throw new ForbiddenException({ code: "ACTIVITY_NOT_OWNED", message: "无权编辑本场活动战术" });
    }
    if (
      forWrite &&
      (activity.status >= 2 || (activity.status === 1 && activity.endAt <= new Date()) || activity.rosterLockedAt)
    ) {
      throw new ConflictException({ code: "ACTIVITY_ROSTER_LOCKED", message: "名单已锁定或活动已结束" });
    }
    return { ...activity, canEditBossNotes, canManage };
  }
}

/** Prisma JSON 顶层只接受对象配置；其他结构不向预案 UI 暴露。 */
function isJsonObject(value: Prisma.JsonValue | null): value is Prisma.JsonObject {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** 写入阶段的活动过滤：草稿优先于计划时间；已发布活动仍需在结束时间之前。 */
function activityWritableWhere(activityId: bigint, now: Date): Prisma.ActivityWhereInput {
  return {
    id: activityId,
    isDeleted: 0,
    rosterLockedAt: null,
    OR: [{ status: 0 }, { status: 1, endAt: { gt: now } }],
  };
}

/** 提取说明中可映射到游戏资源 CDN 的内嵌纹理路径。 */
function getInlineTexturePaths(bodyText: string | null): string[] {
  return [
    ...new Set(
      [...(bodyText ?? "").matchAll(/\|T([^:|]+)(?::[^|]*)?\|t/gu)].flatMap((match) =>
        match[1]?.trim() ? [match[1].trim()] : [],
      ),
    ),
  ];
}

/** 收集手册 spellname/spelldesc 宏及技能数值宏引用的 SpellID。 */
function extractSpellReferenceIds(value: string | null | undefined): number[] {
  const ids = new Set<number>();
  for (const match of (value ?? "").matchAll(/\$@spell(?:name|desc)(\d+)|\$(\d+)[A-Za-z]\d*/giu)) {
    const spellId = Number(match[1] ?? match[2]);
    if (Number.isSafeInteger(spellId) && spellId > 0) ids.add(spellId);
  }
  return [...ids];
}

/** 将 Prisma 预案项及目录关系序列化为共享 API DTO。 */
function serializeStrategyItem(item: StrategyItemWithRelations) {
  return {
    id: item.id.toString(),
    strategyId: item.strategyId.toString(),
    kind: item.kind as "POSITIONING" | "ASSIGNMENT" | "SEQUENCE" | "TIMELINE",
    orderIndex: item.orderIndex,
    label: item.label,
    description: item.description,
    config: isJsonObject(item.config) ? item.config : null,
    taskType: item.taskType,
    encounterSection: item.encounterSection
      ? {
          id: item.encounterSection.id,
          title: item.encounterSection.title,
          icon: assetUrl(
            item.encounterSection.spell?.variants?.[0]?.iconAssetKey ??
              item.encounterSection.spell?.iconAssetKey ??
              item.encounterSection.iconAssetKey,
          ),
          spellId: item.encounterSection.spellId,
          spellName: item.encounterSection.spell?.name ?? null,
        }
      : null,
    playerSpell: item.playerSpell?.spellId
      ? {
          spellId: item.playerSpell.spellId,
          name: item.playerSpell.name,
          icon: assetUrl(item.playerSpell.iconAssetKey ?? item.playerSpell.icon),
        }
      : null,
    archivedAt: item.archivedAt?.toISOString() ?? null,
  };
}

/** 校验执行条目字段与对应预案类型相符。 */
function validateExecutionEntries(kind: string, entries: ActivityTacticExecutionSaveInput["entries"]) {
  if (
    kind !== "TIMELINE" &&
    entries.some(
      (entry) => entry.offsetMs !== 0 || entry.windowMs != null || entry.phaseLabel != null || entry.reminderMs != null,
    )
  ) {
    throw new ConflictException({
      code: "STRATEGY_ENTRY_TIMING_INVALID",
      message: "仅时序任务可以设置时间、阶段或施法次数",
    });
  }
  if (kind === "POSITIONING" && entries.length > 0) {
    throw new ConflictException({ code: "STRATEGY_POSITIONING_HAS_PEOPLE", message: "站位内容项不接受任务人员分配" });
  }
}

/** 解析并序列化数据库 JSON，遇到历史或非预期结构时不将其作为富文本输出。 */
function parseTiptapNoteDocument(value: Prisma.JsonValue | null | undefined) {
  const parsed = value == null ? emptyTiptapNoteDocument : value;
  const result = tiptapNoteDocumentSchema.safeParse(parsed);
  if (!result.success) {
    throw new ConflictException({ code: "ACTIVITY_NOTE_FORMAT_INVALID", message: "笔记格式无效，请联系管理员处理" });
  }
  assertActivityNoteImageUrls(result.data);
  return result.data;
}

/** 笔记图片必须来自服务端管理的 COS 活动笔记对象前缀，不接受外链图片。 */
function assertActivityNoteImageUrls(document: TiptapNoteDocument) {
  const publicBaseUrl = (process.env.COS_PUBLIC_BASE_URL || process.env.ASSET_BASE_URL)?.trim().replace(/[/]+$/, "");
  const allowedPrefix = publicBaseUrl ? `${publicBaseUrl}/activity-notes/` : null;
  const stack: unknown[] = [document];
  while (stack.length) {
    const value = stack.pop();
    if (typeof value !== "object" || value === null) continue;
    const node = value as { type?: unknown; attrs?: { src?: unknown } };
    if (node.type === "image") {
      const src = node.attrs?.src;
      if (typeof src !== "string" || !allowedPrefix || !src.startsWith(allowedPrefix)) {
        throw new ConflictException({
          code: "ACTIVITY_NOTE_IMAGE_INVALID",
          message: "笔记图片必须先上传到 TTZ 图片存储后再插入",
        });
      }
    }
    for (const child of Object.values(value)) stack.push(child);
  }
}

/** 将活动执行行及已确认报名成员信息映射为 API 契约。 */
function activityTacticExecutionResult(execution: ActivityExecutionWithEntries) {
  return activityTacticExecutionSchema.parse({
    id: execution.id.toString(),
    strategyItemId: execution.strategyItemId.toString(),
    revision: execution.revision,
    notes: execution.notes,
    updatedAt: execution.updatedAt.toISOString(),
    entries: execution.entries.map(serializeActivityTacticEntry),
  });
}

/** 序列化任务执行人员及其当前角色/专精身份。 */
function serializeActivityTacticEntry(entry: ActivityExecutionWithEntries["entries"][number]) {
  const signup = entry.signup;
  const character = signup.character;
  if (!character) {
    throw new ConflictException({ code: "STRATEGY_SIGNUP_CHARACTER_MISSING", message: "本场战术成员已没有有效角色" });
  }
  return {
    id: entry.id.toString(),
    signupId: signup.id.toString(),
    orderIndex: entry.orderIndex,
    offsetMs: entry.offsetMs,
    windowMs: entry.windowMs,
    phaseLabel: entry.phaseLabel,
    occurrence: entry.occurrence,
    reminderMs: entry.reminderMs,
    member: {
      id: signup.user.id.toString(),
      name: signup.user.guildNickname ?? signup.user.name ?? "公会成员",
      guildNickname: signup.user.guildNickname,
      avatar: signup.user.avatar,
    },
    character: {
      id: character.id.toString(),
      name: character.name,
      serverName: character.serverName,
      classId: character.classId,
      specId: signup.preferredSpecId,
      specName: signup.specs?.name ?? null,
    },
  };
}

/** 正式笔记无数据库行时返回空文档；草稿与编辑能力仅对管理员返回。 */
function serializeActivityBossNote(note: ActivityBossNoteWithEditor | undefined, userId: bigint, canEdit: boolean) {
  const draft = canEdit ? note?.drafts.find((entry) => entry.userId === userId) : undefined;
  return {
    canEdit,
    id: note?.id.toString() ?? null,
    content: parseTiptapNoteDocument(note?.contentJson),
    revision: note?.revision ?? 0,
    updatedAt: note?.updatedAt.toISOString() ?? null,
    updatedBy: note?.updater
      ? {
          id: note.updater.id.toString(),
          name: note.updater.guildNickname ?? note.updater.name ?? "公会成员",
          guildNickname: note.updater.guildNickname,
        }
      : null,
    draft: draft
      ? {
          content: parseTiptapNoteDocument(draft.contentJson),
          draftRevision: draft.draftRevision,
          baseNoteRevision: draft.baseNoteRevision,
          updatedAt: draft.updatedAt.toISOString(),
        }
      : null,
  };
}
