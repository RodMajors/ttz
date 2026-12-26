import { randomUUID } from "node:crypto";
import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Inject,
  Injectable,
  NotFoundException,
} from "@nestjs/common";
import {
  isUsablePositioningMap,
  type PositioningBoard,
  type PositioningCharacter,
  type PositioningFreeBoardInput,
  type PositioningMapInput,
  type PositioningSaveInput,
  positioningCharacterSchema,
  positioningDocumentSchema,
  positioningWorldMarkerDefinitions,
} from "@ttz/contracts/positioning";
import { Prisma } from "@ttz/database";
import { z } from "zod";
import { activityStatusToCode, roleToCode, signupStatusToCode } from "../../activities/activity.constants";
import type { AuthUser } from "../../auth/auth.types";
import { assetUrl } from "../../common/asset-url";
import { mergeEncounterCreatureAssets } from "../../common/encounter-creature-assets";
import { PrismaService } from "../../database/prisma.service";
import { createPositioningDocument } from "./legacy-positioning";

const itemInclude = {
  strategy: { include: { boss: { include: { raids: { select: { name: true, icon: true } } } } } },
} satisfies Prisma.BossStrategyItemInclude;
const targetInclude = { activity: true } satisfies Prisma.ActivityRaidTargetInclude;
const boardInclude = {
  item: { include: itemInclude },
  activityTarget: { include: targetInclude },
  raid: true,
  boss: true,
} satisfies Prisma.PositioningBoardInclude;
const characterSelect = {
  id: true,
  preferredRole: true,
  character: { select: { name: true, serverName: true, characterClass: { select: { color: true, icon: true } } } },
  specs: { select: { name: true, icon: true } },
} satisfies Prisma.ActivitySignupSelect;
const snapshotSchema = z.record(z.uuid(), positioningCharacterSchema);
type Item = Prisma.BossStrategyItemGetPayload<{ include: typeof itemInclude }>;
type Target = Prisma.ActivityRaidTargetGetPayload<{ include: typeof targetInclude }>;
type Board = Prisma.PositioningBoardGetPayload<{ include: typeof boardInclude }>;
type PositioningMapRecord = Prisma.PositioningMapVersionGetPayload<{ include: { asset: true } }>;
type Database = Pick<
  Prisma.TransactionClient,
  | "bossStrategyItem"
  | "activityRaidTarget"
  | "activitySignup"
  | "positioningBoard"
  | "positioningMapVersion"
  | "bosses"
  | "classes"
  | "gameEncounterCreature"
  | "gameEncounterSection"
>;
type Scope = { itemId: bigint; targetId?: bigint; activityId?: bigint };

const scopeKey = ({ itemId, targetId }: Scope) => (targetId === undefined ? `T:${itemId}` : `A:${targetId}:${itemId}`);
const missing = () =>
  new NotFoundException({ code: "POSITIONING_NOT_FOUND", message: "站位图不存在或不属于当前活动预案" });
const denied = () =>
  new ForbiddenException({ code: "POSITIONING_FORBIDDEN", message: "当前状态或账号不允许修改此站位图" });
const stale = () =>
  new ConflictException({ code: "POSITIONING_REVISION_CONFLICT", message: "站位图已被更新，本地改动仍保留" });
const isAdmin = (user: AuthUser) => user.privilege >= 1;
const available = (item: Item) =>
  item.kind === "POSITIONING" && item.archivedAt === null && item.strategy.status === "ACTIVE";
const activityVisible = (target: Target, viewer: AuthUser) =>
  target.activity.isDeleted === 0 &&
  (target.activity.status !== activityStatusToCode.DRAFT || target.activity.creator === viewer.id || isAdmin(viewer));
const activityWritable = (target: Target) =>
  !target.activity.rosterLockedAt &&
  (target.activity.status === activityStatusToCode.DRAFT ||
    (target.activity.status === activityStatusToCode.PUBLISHED && target.activity.endAt.getTime() > Date.now()));

/** 维护预案站位、活动独立站位及其来源校验。 */
@Injectable()
export class PositioningService {
  constructor(@Inject(PrismaService) private readonly prisma: PrismaService) {}

  /**
   * 读取活动中的本场站位或只读预案预览。
   *
   * @param scope 已通过活动和预案入口解析的作用域。
   * @param viewer 当前已审核成员。
   * @returns 独立的本场图；尚未创建时返回只读预案图及是否可创建。
   * @throws NotFoundException 活动、目标与预案关联不一致或不可见。
   * @remarks 不自动物化预案板，也不复制任何活动信息。
   */
  async preview(scope: Scope, viewer: AuthUser) {
    const { item, target } = await this.resolveScope(this.prisma, scope, viewer);
    if (!target) throw missing();
    const local = await this.lookup(this.prisma, scope);
    const board = local ?? (await this.lookup(this.prisma, { itemId: scope.itemId }));
    return {
      board: board ? await this.serialize(this.prisma, board, target, viewer, false) : null,
      canCreate: local === null && this.canCreate(item, target, viewer),
    };
  }

  /**
   * 幂等创建或取得站位工作台。
   *
   * @param scope 预案内容项和可选本场目标。
   * @param viewer 当前用户；本场新建限活动负责人/管理员，预案板限管理员。
   * @returns 与唯一 scope 对应的 Board UUID。
   * @throws ForbiddenException 当前活动状态、预案状态或用户不允许创建。
   * @throws NotFoundException 项目、Boss、活动目标不存在或不匹配。
   * @remarks 本场板在首次创建时复制一份预案修订；后续预案编辑不会写入本场数据。
   */
  async open(scope: Scope, viewer: AuthUser) {
    return this.transaction(async (db) => {
      const { item, target } = await this.resolveScope(db, scope, viewer);
      const existing = await this.lookup(db, scope);
      if (existing) return { id: existing.id };
      if (!this.canCreate(item, target, viewer)) throw denied();
      const source = target ? await this.lookup(db, { itemId: item.id }) : null;
      const document = source
        ? positioningDocumentSchema.parse(source.documentJson)
        : createPositioningDocument(item.config);
      if (!document.frames[0].mapVersionId) {
        const map = await this.findDefaultMap(db, item.strategy.bossId);
        if (map) {
          document.frames[0].mapVersionId = map.id.toString();
          document.frames[0].aspect = map.width / map.height;
        }
      }
      const row = await db.positioningBoard.create({
        data: {
          scopeKey: scopeKey(scope),
          strategyItemId: item.id,
          raidId: item.strategy.boss.raid_id,
          bossId: item.strategy.bossId,
          activityTargetId: target?.id,
          ownerUserId: viewer.id,
          title: source?.title ?? item.label,
          sourceBoardId: source?.id,
          sourceBoardRevision: source?.revision,
          documentJson: positioningDocumentSchema.parse(document),
          characterSnapshots: {},
        },
        select: { id: true },
      });
      return row;
    }, true);
  }

  /** 创建一个不绑定预案或活动的自由站位工作台。 */
  async openFree(input: PositioningFreeBoardInput, viewer: AuthUser) {
    return this.transaction(async (db) => {
      const { raidId, bossId } = await this.requireFreeContext(db, input);
      const document = await this.prepareDocument(db, bossId, input.document);
      if (document.entities.some(({ kind }) => kind === "PLAYER")) {
        throw new BadRequestException("自由站位不能绑定活动报名角色");
      }
      const id = randomUUID();
      return db.positioningBoard.create({
        data: {
          id,
          scopeKey: `F:${id}`,
          raidId,
          bossId,
          ownerUserId: viewer.id,
          title: input.title,
          documentJson: document,
          characterSnapshots: {},
        },
        select: { id: true },
      });
    });
  }

  /**
   * 按 UUID 读取正式站位文档及服务端编辑能力。
   *
   * @param id 站位板 UUID。
   * @param contextTargetId 可选的活动来源目标 ID。
   * @param viewer 当前已审核成员。
   * @returns 经服务端 schema 验证的文档、最低限度的角色备份和只读/编辑权限。
   * @throws NotFoundException UUID、活动目标、Boss 或预案关联不匹配。
   * @remarks 不以客户端提交的 canEdit、ownerId 或 targetId 推断权限。
   */
  async get(id: string, contextTargetId: bigint | undefined, viewer: AuthUser) {
    const board = await this.findBoard(this.prisma, id);
    const target = await this.authorize(this.prisma, board, contextTargetId, viewer);
    return this.serialize(this.prisma, board, target, viewer, true);
  }

  /**
   * CAS 保存一份完整单帧文档。
   *
   * @param id 站位板 UUID。
   * @param input 期望 revision、标题和共享 JSON 文档。
   * @param viewer 当前编辑者。
   * @returns 新修订号及服务端序列化结果。
   * @throws BadRequestException 新增活动角色不属于当前已确认名单，或地图归属错误。
   * @throws ForbiddenException 无权编辑、活动锁定或预案已归档。
   * @throws ConflictException revision 已由另一页面推进。
   * @remarks 所有 id/ref、上限和角色备份校验在事务内；旧名单条目允许继续查看但不能新加。
   */
  async save(id: string, input: PositioningSaveInput, viewer: AuthUser) {
    return this.transaction(async (db) => {
      const board = await this.findBoard(db, id);
      const target = await this.authorize(db, board, undefined, viewer);
      if (!this.canEdit(board, target, viewer)) throw denied();
      if (board.revision !== input.expectedRevision) throw stale();
      if (input.freeContext && board.item) throw new BadRequestException("预案或活动站位不能更换所属首领");
      const context = input.freeContext ? await this.requireFreeContext(db, input.freeContext) : undefined;
      const document = await this.prepareDocument(db, context?.bossId ?? board.bossId, input.document);

      const players = document.entities.filter((entity) => entity.kind === "PLAYER");
      if (players.length && !target) {
        throw new BadRequestException({ code: "POSITIONING_TEMPLATE_PLAYER", message: "预案不能绑定活动报名角色" });
      }
      const snapshots = snapshotSchema.parse(board.characterSnapshots);
      // 只允许新增该图所属活动中已确认的角色。已保存的历史图元仍可移动，不被后续报名变动阻塞。
      const freshIds = players
        .filter((player) => snapshots[player.id]?.signupId !== player.signupId)
        .map((player) => BigInt(player.signupId));
      const current = new Map(
        (target && freshIds.length ? await this.roster(db, target.activityId, freshIds) : []).map((entry) => [
          entry.signupId,
          entry,
        ]),
      );
      const nextSnapshots: Record<string, PositioningCharacter> = {};
      for (const player of players) {
        const old = snapshots[player.id];
        const snapshot = old?.signupId === player.signupId ? old : current.get(player.signupId);
        if (!snapshot) {
          throw new BadRequestException({
            code: "POSITIONING_PLAYER_UNAVAILABLE",
            message: "新增角色须来自本场活动当前已确认出战名单",
          });
        }
        nextSnapshots[player.id] = snapshot;
      }
      const updated = await db.positioningBoard.updateMany({
        where: { id, revision: input.expectedRevision },
        data: {
          ...context,
          title: input.title,
          documentJson: document,
          characterSnapshots: nextSnapshots,
          updatedBy: viewer.id,
          revision: { increment: 1 },
        },
      });
      if (!updated.count) throw stale();
      return this.serialize(db, await this.findBoard(db, id), target, viewer, true);
    });
  }

  /** 将可见站位图复制为当前用户拥有的自由工作台。 */
  async copy(boardId: string, viewer: AuthUser) {
    return this.transaction(async (db) => {
      const board = await this.findBoard(db, boardId);
      await this.authorize(db, board, undefined, viewer);
      const source = positioningDocumentSchema.parse(board.documentJson);
      const removed = new Set(
        source.entities.filter(({ kind }) => kind === "PLAYER").map(({ id: entityId }) => entityId),
      );
      const document = positioningDocumentSchema.parse({
        ...source,
        entities: source.entities.filter(({ id: entityId }) => !removed.has(entityId)),
        groups: source.groups
          ?.map((group) => ({ ...group, entityIds: group.entityIds.filter((entityId) => !removed.has(entityId)) }))
          .filter((group) => group.entityIds.length),
        frames: [
          {
            ...source.frames[0],
            states: source.frames[0].states
              .filter(({ entityId }) => !removed.has(entityId))
              .map((state) => ({
                ...state,
                pin: state.pin && removed.has(state.pin.targetId) ? undefined : state.pin,
                facingId: state.facingId && removed.has(state.facingId) ? undefined : state.facingId,
                connections: state.connections?.filter(({ targetId }) => !removed.has(targetId)),
              })),
          },
        ],
      });
      const id = randomUUID();
      const created = await db.positioningBoard.create({
        data: {
          id,
          scopeKey: `F:${id}`,
          raidId: board.raidId,
          bossId: board.bossId,
          ownerUserId: viewer.id,
          title: `${board.title} - 副本`,
          sourceBoardId: board.id,
          sourceBoardRevision: board.revision,
          documentJson: document,
          characterSnapshots: {},
        },
        select: { id: true },
      });
      return created;
    });
  }

  /**
   * 返回当前工作台所属 Boss 的受管底图。
   *
   * @param id 站位板 UUID。
   * @param viewer 当前查看者。
   * @returns 当前 Boss 可用的 map version；不尝试抓取外部图片。
   * @throws NotFoundException 工作台无权访问。
   * @remarks 只读活动用户不需要加载底图资产管理清单。
   */
  async listMaps(id: string, viewer: AuthUser) {
    const board = await this.findBoard(this.prisma, id);
    const target = await this.authorize(this.prisma, board, undefined, viewer);
    if (!this.canEdit(board, target, viewer)) throw denied();
    const maps = await this.prisma.positioningMapVersion.findMany({
      where: { bossId: board.bossId },
      include: { asset: true },
      // 由旧到新排列，列表末项始终代表当前最新登记的底图。
      orderBy: { id: "asc" },
    });
    return maps.map(serializeMap).filter(isUsablePositioningMap);
  }

  /**
   * 登记管理员手工上传到 COS 的现存地图对象。
   *
   * @param id 站位板 UUID。
   * @param input 受限 COS key、原图名称与尺寸。
   * @param viewer 当前管理员。
   * @returns 新增的地图版本。
   * @throws BadRequestException key 不是受管安全路径或 CDN 未配置。
   * @throws ForbiddenException 当前工作台或用户不允许管理底图。
   * @remarks 不代理下载、不接受任意 URL；同名对象的版本保留为独立记录。
   */
  async registerMap(id: string, input: PositioningMapInput, viewer: AuthUser) {
    const board = await this.findBoard(this.prisma, id);
    const target = await this.authorize(this.prisma, board, undefined, viewer);
    if (!isAdmin(viewer) || !this.canEdit(board, target, viewer)) throw denied();
    if (!assetUrl(input.objectKey))
      throw new BadRequestException({ code: "POSITIONING_MAP_COS_UNAVAILABLE", message: "未配置素材 CDN 地址" });
    const map = await this.prisma.positioningMapVersion.create({
      data: { ...input, bossId: board.bossId },
    });
    return serializeMap({ ...map, asset: null });
  }

  async listClasses() {
    const classes = await this.prisma.classes.findMany({
      where: { name: { not: null } },
      include: { specs: { where: { name: { not: null } }, orderBy: { id: "asc" } } },
      orderBy: { id: "asc" },
    });
    return classes.map((entry) => ({
      id: entry.id,
      name: entry.name ?? "未命名职业",
      iconUrl: assetUrl(entry.icon),
      color: /^#[0-9a-f]{6}$/i.test(entry.color ?? "") ? entry.color : null,
      specs: entry.specs.map((spec) => ({
        id: spec.id,
        name: spec.name ?? "未命名专精",
        iconUrl: assetUrl(spec.icon),
        className: entry.name,
        classColor: entry.color,
      })),
    }));
  }

  /** 自由工作台读取所选首领的底图，不创建空白数据库记录。 */
  async listBossMaps(bossId: bigint) {
    const maps = await this.prisma.positioningMapVersion.findMany({
      where: { bossId },
      include: { asset: true },
      orderBy: { id: "asc" },
    });
    return maps.map(serializeMap).filter(isUsablePositioningMap);
  }

  listMarkers() {
    return positioningWorldMarkerDefinitions.map(({ number, label, cosObjectKey }) => ({
      number,
      label,
      iconUrl: assetUrl(cosObjectKey),
    }));
  }

  private async requireFreeContext(db: Database, input: Pick<PositioningFreeBoardInput, "raidId" | "bossId">) {
    const raidId = BigInt(input.raidId);
    const bossId = BigInt(input.bossId);
    if (!(await db.bosses.findFirst({ where: { id: bossId, raid_id: raidId }, select: { id: true } }))) throw missing();
    return { raidId, bossId };
  }

  private async prepareDocument(db: Database, bossId: bigint, input: PositioningSaveInput["document"]) {
    const document = positioningDocumentSchema.parse(input);
    const frame = document.frames[0];
    const map = frame.mapVersionId
      ? await this.findMap(db, bossId, frame.mapVersionId)
      : await this.findDefaultMap(db, bossId);
    if (frame.mapVersionId && map && !isUsablePositioningMap(serializeMap(map))) {
      throw new BadRequestException({ code: "POSITIONING_MAP_INVALID", message: "底图不可用" });
    }
    if (map) {
      frame.mapVersionId = map.id.toString();
      frame.aspect = map.width / map.height;
    }
    const tokens = document.entities.filter((entity) => entity.kind === "CLASS");
    const classes = tokens.length
      ? await db.classes.findMany({
          where: { id: { in: tokens.map(({ classId }) => classId) } },
          include: { specs: true },
        })
      : [];
    for (const token of tokens) {
      const entry = classes.find(({ id }) => id === token.classId);
      const spec = entry?.specs.find(({ id }) => id === token.specId);
      const name = spec?.name ?? entry?.name;
      if (!name || (token.specId !== null && !spec)) throw new BadRequestException("专精不属于此职业");
      token.name = name;
      token.iconUrl = assetUrl(spec?.icon ?? entry?.icon);
    }
    const creatures = document.entities.filter((entity) => entity.kind === "CREATURE");
    if (creatures.length) {
      const boss = await db.bosses.findUnique({ where: { id: bossId }, select: { journalEncounterId: true } });
      const [creatureRows, sectionRows] =
        boss?.journalEncounterId != null
          ? await Promise.all([
              db.gameEncounterCreature.findMany({
                where: { journalEncounterId: boss.journalEncounterId },
                include: { model: { select: { modelFileDataId: true } } },
              }),
              db.gameEncounterSection.findMany({
                where: { journalEncounterId: boss.journalEncounterId, sourceType: 1 },
                include: { model: { select: { modelFileDataId: true } } },
              }),
            ])
          : [[], []];
      const items = mergeEncounterCreatureAssets(creatureRows, sectionRows);
      for (const token of creatures) {
        const sourceMatches = token.creatureSource
          ? items.filter(({ id, source }) => id === token.creatureId && source === token.creatureSource)
          : items.filter(
              ({ creatureIds, sectionIds }) =>
                creatureIds.includes(token.creatureId) || sectionIds.includes(token.creatureId),
            );
        const namedMatches = sourceMatches.filter(({ name }) => name === token.name);
        const creature =
          namedMatches.length === 1 ? namedMatches[0] : sourceMatches.length === 1 ? sourceMatches[0] : null;
        if (!creature) throw new BadRequestException("生物素材不属于此首领");
        token.creatureId = creature.id;
        token.creatureSource = creature.source;
        token.name = creature.name;
        token.gifUrl = assetUrl(creature.gifAssetKey);
      }
    }
    return positioningDocumentSchema.parse(document);
  }

  async listCreatures(bossId: bigint) {
    const boss = await this.prisma.bosses.findUnique({ where: { id: bossId }, select: { journalEncounterId: true } });
    if (boss?.journalEncounterId == null) return [];
    const [creatures, sections] = await Promise.all([
      this.prisma.gameEncounterCreature.findMany({
        where: { journalEncounterId: boss.journalEncounterId },
        include: { model: { select: { modelFileDataId: true } } },
        orderBy: [{ orderIndex: "asc" }, { id: "asc" }],
      }),
      this.prisma.gameEncounterSection.findMany({
        where: { journalEncounterId: boss.journalEncounterId, sourceType: 1 },
        include: { model: { select: { modelFileDataId: true } } },
        orderBy: [{ orderIndex: "asc" }, { id: "asc" }],
      }),
    ]);
    return mergeEncounterCreatureAssets(creatures, sections).map((creature) => ({
      id: creature.id,
      source: creature.source,
      name: creature.name,
      gifUrl: assetUrl(creature.gifAssetKey),
      modelId: creature.modelId,
    }));
  }

  private lookup(db: Database, scope: Scope) {
    return db.positioningBoard.findUnique({ where: { scopeKey: scopeKey(scope) }, include: boardInclude });
  }

  private async findBoard(db: Database, id: string) {
    const board = await db.positioningBoard.findUnique({ where: { id }, include: boardInclude });
    if (!board || (board.item && board.item.kind !== "POSITIONING")) throw missing();
    return board;
  }

  private async resolveScope(db: Database, scope: Scope, viewer: AuthUser) {
    const item = await db.bossStrategyItem.findUnique({ where: { id: scope.itemId }, include: itemInclude });
    if (item?.kind !== "POSITIONING") throw missing();
    if (scope.targetId !== undefined) {
      return { item, target: await this.requireTarget(db, item, scope.targetId, viewer, scope.activityId) };
    }
    if (!isAdmin(viewer)) throw missing();
    return { item, target: null };
  }

  private async requireTarget(db: Database, item: Item, id: bigint, viewer: AuthUser, activityId?: bigint) {
    const target = await db.activityRaidTarget.findUnique({ where: { id }, include: targetInclude });
    if (
      !target ||
      (activityId !== undefined && target.activityId !== activityId) ||
      target.bossId !== item.strategy.bossId ||
      target.strategyId !== item.strategyId ||
      !activityVisible(target, viewer)
    )
      throw missing();
    return target;
  }

  private authorize(db: Database, board: Board, contextTargetId: bigint | undefined, viewer: AuthUser) {
    if (board.item === null && board.activityTargetId === null && contextTargetId === undefined) return null;
    if (board.item === null) throw missing();
    if (board.activityTargetId !== null) {
      if (contextTargetId !== undefined && contextTargetId !== board.activityTargetId) throw missing();
      return this.requireTarget(db, board.item, board.activityTargetId, viewer);
    }
    if (contextTargetId !== undefined) return this.requireTarget(db, board.item, contextTargetId, viewer);
    if (!isAdmin(viewer)) throw missing();
    return null;
  }

  private canCreate(item: Item, target: Target | null, viewer: AuthUser) {
    return (
      available(item) &&
      (target
        ? activityWritable(target) && (target.activity.creator === viewer.id || isAdmin(viewer))
        : isAdmin(viewer))
    );
  }

  private canEdit(board: Board, target: Target | null, viewer: AuthUser) {
    if (board.activityTargetId === null && board.item === null)
      return board.ownerUserId === viewer.id || isAdmin(viewer);
    if (!board.item || !available(board.item)) return false;
    if (board.activityTargetId === null) return target === null && isAdmin(viewer);
    return !!target && activityWritable(target) && (board.ownerUserId === viewer.id || isAdmin(viewer));
  }

  private async findMap(db: Database, bossId: bigint, versionId: string) {
    const map = await db.positioningMapVersion.findFirst({
      where: { id: BigInt(versionId), bossId },
      include: { asset: true },
    });
    if (!map) throw new BadRequestException({ code: "POSITIONING_MAP_INVALID", message: "底图不存在或不属于该 Boss" });
    return map;
  }

  private async findDefaultMap(db: Database, bossId: bigint) {
    const maps = await db.positioningMapVersion.findMany({
      where: { bossId },
      include: { asset: true },
      orderBy: { id: "desc" },
    });
    return maps.find((map) => isUsablePositioningMap(serializeMap(map))) ?? null;
  }

  private async roster(db: Database, activityId: bigint, ids?: bigint[]) {
    const roster = await db.activitySignup.findMany({
      where: {
        activityId,
        status: signupStatusToCode.CONFIRMED,
        characterId: { not: null },
        ...(ids ? { id: { in: ids } } : {}),
      },
      orderBy: [{ orderIndex: "asc" }, { id: "asc" }],
      select: characterSelect,
    });
    return roster.flatMap(({ id, character, specs, preferredRole }) => {
      if (!character) return [];
      const matchedRole = Object.entries(roleToCode).find(([, code]) => code === preferredRole)?.[0];
      return [
        positioningCharacterSchema.parse({
          signupId: id.toString(),
          name: character.name,
          realm: character.serverName,
          spec: specs?.name ?? null,
          iconKey: specs?.icon ?? character.characterClass.icon,
          color: /^#[0-9a-f]{6}$/i.test(character.characterClass.color ?? "")
            ? character.characterClass.color
            : "#ffffff",
          role: matchedRole ?? null,
        }),
      ];
    });
  }

  private async serialize(
    db: Database,
    board: Board,
    target: Target | null,
    viewer: AuthUser,
    workspace: boolean,
  ): Promise<PositioningBoard> {
    const document = positioningDocumentSchema.parse(board.documentJson);
    const mapId = document.frames[0].mapVersionId;
    const strategy = board.item?.strategy;
    const boss = board.boss;
    const raid = board.raid;
    const canEdit = this.canEdit(board, target, viewer);
    const [map, roster] = await Promise.all([
      mapId ? this.findMap(db, board.bossId, mapId) : this.findDefaultMap(db, board.bossId),
      workspace && canEdit && target ? this.roster(db, target.activityId) : [],
    ]);
    if (map && document.frames[0].mapVersionId !== map.id.toString()) {
      document.frames[0] = { ...document.frames[0], mapVersionId: map.id.toString(), aspect: map.width / map.height };
    }
    return {
      id: board.id,
      title: board.title,
      revision: board.revision,
      scope: board.item === null ? "FREE" : board.activityTargetId === null ? "TEMPLATE" : "ACTIVITY",
      bossId: board.bossId.toString(),
      bossName: boss.name,
      bossIcon: assetUrl(boss.icon),
      raidId: board.raidId.toString(),
      raidName: raid.name,
      raidIcon: assetUrl(raid.icon),
      strategyId: strategy?.id.toString() ?? null,
      activityId: target?.activityId.toString() ?? null,
      canEdit,
      canRegisterMap: canEdit && isAdmin(viewer),
      document,
      worldMarkers: this.listMarkers(),
      map: map ? serializeMap(map) : null,
      roster: roster.map(serializeCharacter),
      placedCharacters: Object.fromEntries(
        Object.entries(snapshotSchema.parse(board.characterSnapshots)).map(([key, value]) => [
          key,
          serializeCharacter(value),
        ]),
      ),
      source:
        board.sourceBoardId && board.sourceBoardRevision !== null
          ? { boardId: board.sourceBoardId, revision: board.sourceBoardRevision }
          : null,
    };
  }

  private async transaction<T>(callback: (db: Database) => Promise<T>, retryCreate = false): Promise<T> {
    for (let attempt = 0; ; attempt += 1) {
      try {
        return await this.prisma.$transaction(callback, {
          isolationLevel: Prisma.TransactionIsolationLevel.Serializable,
        });
      } catch (error) {
        if (!(error instanceof Prisma.PrismaClientKnownRequestError) || !["P2034", "P2002"].includes(error.code))
          throw error;
        if (!retryCreate || attempt >= 2) throw stale();
      }
    }
  }
}

function serializeMap(map: PositioningMapRecord) {
  return {
    id: map.id.toString(),
    name: map.asset?.name ?? map.name,
    width: map.width,
    height: map.height,
    url: assetUrl(map.objectKey),
    yards: map.asset?.yards ?? null,
  };
}

function serializeCharacter({ iconKey, ...character }: PositioningCharacter) {
  return { ...character, iconUrl: assetUrl(iconKey) };
}
