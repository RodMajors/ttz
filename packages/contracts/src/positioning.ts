import { z } from "zod";

const rowId = z.string().regex(/^[1-9][0-9]{0,19}$/);
export const positioningBoardIdSchema = z.uuid();
export const positioningEntityLimit = 300;
export const positioningDocumentByteLimit = 90 * 1024;
export const positioningRoleSchema = z.enum(["TANK", "HEALER", "MELEE", "RANGED"]);
export const positioningSpecSchema = z.object({
  id: z.number().int().positive(),
  name: z.string(),
  iconUrl: z.string().nullable(),
  className: z.string().nullable(),
  classColor: z.string().nullable(),
});
export const positioningSpecsSchema = z.array(positioningSpecSchema);
export type PositioningSpec = z.infer<typeof positioningSpecSchema>;
export const positioningClassSchema = z.object({
  id: z.number().int().positive(),
  name: z.string(),
  iconUrl: z.string().url().nullable(),
  color: z
    .string()
    .regex(/^#[0-9a-f]{6}$/i)
    .nullable()
    .optional(),
  specs: positioningSpecsSchema,
});
export const positioningClassesSchema = z.array(positioningClassSchema);
export type PositioningClass = z.infer<typeof positioningClassSchema>;
export const positioningCreatureSourceSchema = z.enum(["CREATURE", "SECTION"]);
export type PositioningCreatureSource = z.infer<typeof positioningCreatureSourceSchema>;
export const positioningCreatureSchema = z.object({
  id: z.number().int().positive(),
  source: positioningCreatureSourceSchema,
  name: z.string(),
  gifUrl: z.string().url().nullable(),
  modelId: z.number().int().nullable(),
});
export const positioningCreaturesSchema = z.array(positioningCreatureSchema);
export type PositioningCreature = z.infer<typeof positioningCreatureSchema>;
export const bossEncounterCreatureSchema = z.object({
  id: z.number().int().positive(),
  source: positioningCreatureSourceSchema,
  name: z.string(),
  description: z.string().nullable(),
  orderIndex: z.number().int().nonnegative(),
  modelId: z.number().int().nullable(),
  modelFileDataId: z.number().int().nullable(),
  gifUrl: z.string().url().nullable(),
});
export type BossEncounterCreature = z.infer<typeof bossEncounterCreatureSchema>;
export const bossEncounterCreaturesSchema = z.array(bossEncounterCreatureSchema);
export const bossEncounterCreatureIdSchema = z.coerce.number().int().positive().max(4_294_967_295);
/** 固定的游戏内置团队光柱；客户端源路径与已核实的 COS key 分开记录，不作为可编辑业务数据。 */
export const positioningWorldMarkerDefinitions = [
  {
    number: 1,
    label: "星星",
    fileDataId: 137001,
    sourcePath: "Interface/TargetingFrame/UI-RaidTargetingIcon_1.blp",
    cosObjectKey: "Interface/TARGETINGFRAME/UI-RaidTargetingIcon_1.png",
  },
  {
    number: 2,
    label: "大饼",
    fileDataId: 137002,
    sourcePath: "Interface/TargetingFrame/UI-RaidTargetingIcon_2.blp",
    cosObjectKey: "Interface/TARGETINGFRAME/UI-RaidTargetingIcon_2.png",
  },
  {
    number: 3,
    label: "紫菱",
    fileDataId: 137003,
    sourcePath: "Interface/TargetingFrame/UI-RaidTargetingIcon_3.blp",
    cosObjectKey: "Interface/TARGETINGFRAME/UI-RAIDTARGETINGICON_3.png",
  },
  {
    number: 4,
    label: "三角",
    fileDataId: 137004,
    sourcePath: "Interface/TargetingFrame/UI-RaidTargetingIcon_4.blp",
    cosObjectKey: "Interface/TARGETINGFRAME/UI-RaidTargetingIcon_4.png",
  },
  {
    number: 5,
    label: "月亮",
    fileDataId: 137005,
    sourcePath: "Interface/TargetingFrame/UI-RaidTargetingIcon_5.blp",
    cosObjectKey: "Interface/TARGETINGFRAME/UI-RaidTargetingIcon_5.png",
  },
  {
    number: 6,
    label: "方块",
    fileDataId: 137006,
    sourcePath: "Interface/TargetingFrame/UI-RaidTargetingIcon_6.blp",
    cosObjectKey: "Interface/TARGETINGFRAME/UI-RaidTargetingIcon_6.png",
  },
  {
    number: 7,
    label: "红叉",
    fileDataId: 137007,
    sourcePath: "Interface/TargetingFrame/UI-RaidTargetingIcon_7.blp",
    cosObjectKey: "Interface/TARGETINGFRAME/UI-RaidTargetingIcon_7.png",
  },
  {
    number: 8,
    label: "骷髅",
    fileDataId: 137008,
    sourcePath: "Interface/TargetingFrame/UI-RaidTargetingIcon_8.blp",
    cosObjectKey: "Interface/TARGETINGFRAME/UI-RaidTargetingIcon_8.png",
  },
] as const;
export const positioningWorldMarkerViewSchema = z.object({
  number: z.number().int().min(1).max(8),
  label: z.string(),
  iconUrl: z.string().nullable(),
});
export type PositioningWorldMarkerView = z.infer<typeof positioningWorldMarkerViewSchema>;
export const positioningMarkersSchema = z.array(positioningWorldMarkerViewSchema).length(8);
const coordinate = z.number().min(0).max(1);
const color = z.string().regex(/^#[0-9a-f]{6}$/i);
const point = z.tuple([z.number().min(-4000).max(4000), z.number().min(-4000).max(4000)]);
export const positioningLabelStyleSchema = z.strictObject({
  font: z.enum(["SANS", "SERIF", "MONO"]).optional(),
  size: z.number().min(8).max(200).optional(),
  color: color.optional(),
  opacity: coordinate.optional(),
  strokeColor: color.optional(),
  strokeWidth: z.number().min(0).max(16).optional(),
  strokeEnabled: z.boolean().optional(),
  strokeOpacity: coordinate.optional(),
  shadowColor: color.optional(),
  shadowBlur: z.number().min(0).max(40).optional(),
  shadowEnabled: z.boolean().optional(),
  shadowOpacity: coordinate.optional(),
  anchor: z.enum(["TOP", "BOTTOM", "LEFT", "RIGHT", "CENTER"]).optional(),
  gap: z.number().min(0).max(100).optional(),
  align: z.enum(["LEFT", "CENTER", "RIGHT"]).optional(),
  vertical: z.enum(["TOP", "MIDDLE", "BOTTOM"]).optional(),
});
export type PositioningLabelStyle = z.infer<typeof positioningLabelStyleSchema>;
const dash = z.enum(["SOLID", "DASH", "DOT"]);
const geometry = z.strictObject({
  width: z.number().min(4).max(4000),
  height: z.number().min(4).max(4000),
  marker: z.number().int().min(1).max(8).nullable(),
});
const region = geometry.extend({
  fillOpacity: coordinate,
  strokeWidth: z.number().min(0).max(40),
  fillColor: color.optional(),
  fillEnabled: z.boolean().optional(),
  strokeColor: color.optional(),
  strokeEnabled: z.boolean().optional(),
  strokeOpacity: coordinate.optional(),
  dash: dash.optional(),
});

export const positioningEntitySchema = z.discriminatedUnion("kind", [
  z.strictObject({ id: z.uuid(), kind: z.literal("ROLE"), role: positioningRoleSchema, settings: geometry }),
  z.strictObject({ id: z.uuid(), kind: z.literal("PLAYER"), signupId: rowId, settings: geometry }),
  z.strictObject({
    id: z.uuid(),
    kind: z.literal("CLASS"),
    classId: z.number().int().positive(),
    specId: z.number().int().positive().nullable(),
    name: z.string().trim().min(1).max(64),
    iconUrl: z.string().url().nullable(),
    settings: geometry,
  }),
  z.strictObject({
    id: z.uuid(),
    kind: z.literal("SPEC"),
    specId: z.number().int().positive(),
    name: z.string().trim().min(1).max(64),
    iconUrl: z.string().url().nullable(),
    classColor: color.nullable(),
    settings: geometry,
  }),
  z.strictObject({
    id: z.uuid(),
    kind: z.literal("CREATURE"),
    creatureId: z.number().int().positive(),
    creatureSource: positioningCreatureSourceSchema.optional(),
    name: z.string().trim().min(1).max(128),
    gifUrl: z.string().url().nullable(),
    settings: geometry.extend({
      /** 是否让透明 GIF 直接透出底图；默认 false，显示可配置的灰色底。 */
      transparentBackground: z.boolean().optional(),
      backgroundColor: color.optional(),
      facing: z
        .strictObject({
          hidden: z.boolean().optional(),
          hidePointer: z.boolean().optional(),
          color: color.optional(),
          opacity: coordinate.optional(),
          sweep: z.number().min(5).max(360).optional(),
          offset: z.number().min(0).max(100).optional(),
        })
        .optional(),
    }),
  }),
  z.strictObject({
    id: z.uuid(),
    kind: z.literal("SPELL"),
    spellId: z.number().int().positive(),
    name: z.string().trim().min(1).max(128),
    iconUrl: z.string().url().nullable(),
    settings: geometry,
  }),
  z.strictObject({
    id: z.uuid(),
    kind: z.literal("WORLD_MARKER"),
    number: z.number().int().min(1).max(8),
    settings: geometry.omit({ marker: true }),
  }),
  z.strictObject({
    id: z.uuid(),
    kind: z.literal("CIRCLE"),
    settings: region.extend({
      innerRatio: z.number().min(0).max(0.95),
      sweep: z.number().min(5).max(360).optional(),
      arcStartDeg: z.number().min(0).max(360).optional(),
      arcSweepDeg: z
        .number()
        .min(-360)
        .max(360)
        .refine((value) => Math.abs(value) >= 18)
        .optional(),
      innerAngleDeg: z.number().min(-360).max(360).optional(),
      center: z.strictObject({ color, size: z.number().min(1).max(60) }).optional(),
      pulse: z.boolean().optional(),
    }),
  }),
  z.strictObject({ id: z.uuid(), kind: z.literal("RECTANGLE"), settings: region }),
  z.strictObject({ id: z.uuid(), kind: z.literal("TRIANGLE"), settings: region }),
  z.strictObject({
    id: z.uuid(),
    kind: z.literal("CONE"),
    settings: region.extend({ angle: z.number().min(5).max(350) }),
  }),
  z.strictObject({
    id: z.uuid(),
    kind: z.literal("PATH"),
    settings: z.strictObject({
      points: z.array(point).min(2).max(360),
      strokeWidth: z.number().min(1).max(40),
      arrows: z.enum(["NONE", "END", "BOTH"]),
      startCap: z.enum(["NONE", "ARROW", "DOT"]).optional(),
      endCap: z.enum(["NONE", "ARROW", "DOT"]).optional(),
      outlineColor: color.optional(),
      outlineWidth: z.number().min(0).max(20).optional(),
      dash: dash.optional(),
      freehand: z.boolean().optional(),
      startTargetId: z.uuid().optional(),
      endTargetId: z.uuid().optional(),
    }),
  }),
  z.strictObject({
    id: z.uuid(),
    kind: z.literal("TEXT"),
    settings: z.strictObject({ fontSize: z.number().min(8).max(200) }),
  }),
]);
export type PositioningEntity = z.infer<typeof positioningEntitySchema>;
export type PositioningRole = z.infer<typeof positioningRoleSchema>;

const state = z.strictObject({
  entityId: z.uuid(),
  x: coordinate,
  y: coordinate,
  rotationDeg: z.number().min(-360).max(360),
  opacity: coordinate,
  color,
  label: z.string().max(120),
  locked: z.boolean(),
  hidden: z.boolean().optional(),
  keepAspect: z.boolean().optional(),
  iconShape: z.enum(["ROUND", "SQUARE"]).optional(),
  labelStyle: positioningLabelStyleSchema.optional(),
  targetMarker: z.number().int().min(1).max(8).nullable().optional(),
  pin: z.strictObject({ targetId: z.uuid(), x: coordinate, y: coordinate }).optional(),
  facingId: z.uuid().optional(),
  connections: z
    .array(
      z.strictObject({
        targetId: z.uuid(),
        dash: dash.optional(),
        color: color.optional(),
        opacity: coordinate.optional(),
        width: z.number().min(1).max(40).optional(),
      }),
    )
    .max(24)
    .optional(),
});
export type PositioningState = z.infer<typeof state>;

const positioningGroupSchema = z.strictObject({
  id: z.uuid(),
  name: z.string().trim().min(1).max(64),
  entityIds: z.array(z.uuid()).min(1).max(positioningEntityLimit),
});
export type PositioningGroup = z.infer<typeof positioningGroupSchema>;

const frame = z.strictObject({
  id: z.uuid(),
  title: z.string().trim().min(1).max(128),
  mapVersionId: rowId.nullable(),
  aspect: z.number().min(0.16).max(6.25),
  // 旧图保持按类型的默认层级；首次手动排序后，数组顺序即全局 z-order。
  manualOrder: z.boolean().optional(),
  states: z.array(state).max(positioningEntityLimit),
});

export const positioningDocumentSchema = z
  .strictObject({
    schemaVersion: z.literal(1),
    entities: z.array(positioningEntitySchema).max(positioningEntityLimit),
    groups: z.array(positioningGroupSchema).max(100).optional(),
    // 保留稳定的帧/实体 ID；首期只开放单帧编辑。
    frames: z.tuple([frame]),
  })
  .superRefine((document, context) => {
    const entityIds = new Set(document.entities.map(({ id }) => id));
    const groups = document.groups ?? [];
    const states = document.frames[0].states;
    const stateIds = new Set(states.map(({ entityId }) => entityId));
    if (
      entityIds.size !== document.entities.length ||
      stateIds.size !== states.length ||
      stateIds.size !== entityIds.size ||
      states.some(({ entityId }) => !entityIds.has(entityId))
    ) {
      context.addIssue({ code: "custom", message: "站位图元存在重复 ID 或无效的帧引用" });
    }
    const byId = new Map(states.map((entry) => [entry.entityId, entry]));
    const groupIds = new Set<string>();
    const groupedEntityIds = new Set<string>();
    for (const group of groups) {
      if (groupIds.has(group.id)) {
        context.addIssue({ code: "custom", message: "站位图层组存在重复 ID" });
        break;
      }
      groupIds.add(group.id);
      for (const entityId of group.entityIds) {
        if (!entityIds.has(entityId) || groupedEntityIds.has(entityId)) {
          context.addIssue({ code: "custom", message: "站位图层组包含无效或重复图元" });
          break;
        }
        groupedEntityIds.add(entityId);
      }
    }
    const invalidRef = (id: string, ref?: string) => !!ref && (ref === id || !entityIds.has(ref));
    const visited = new Set<string>();
    for (const { entityId, pin, facingId, connections } of states) {
      if (
        invalidRef(entityId, pin?.targetId) ||
        invalidRef(entityId, facingId) ||
        connections?.some(({ targetId }) => invalidRef(entityId, targetId)) ||
        (connections && new Set(connections.map(({ targetId }) => targetId)).size !== connections.length)
      ) {
        context.addIssue({ code: "custom", message: "固定或面向目标不存在，或指向自身" });
        break;
      }
      const chain = new Set<string>();
      let next: string | undefined = entityId;
      while (next && !visited.has(next) && !chain.has(next)) {
        chain.add(next);
        next = byId.get(next)?.pin?.targetId;
      }
      if (next && chain.has(next)) {
        context.addIssue({ code: "custom", message: "固定关系不能形成循环" });
        break;
      }
      for (const id of chain) visited.add(id);
    }
    if (
      document.entities.some(
        ({ id, kind, settings }) =>
          kind === "PATH" && (invalidRef(id, settings.startTargetId) || invalidRef(id, settings.endTargetId)),
      )
    ) {
      context.addIssue({ code: "custom", message: "路径端点目标不存在，或指向自身" });
    }
    if (new TextEncoder().encode(JSON.stringify(document)).byteLength > positioningDocumentByteLimit) {
      context.addIssue({ code: "custom", message: "站位文档过大，请减少图元或笔迹点数" });
    }
  });
export type PositioningDocument = z.infer<typeof positioningDocumentSchema>;

const freeContext = z.strictObject({ raidId: rowId, bossId: rowId });
export const positioningSaveSchema = z.strictObject({
  expectedRevision: z.number().int().nonnegative(),
  title: z.string().trim().min(1).max(128),
  document: positioningDocumentSchema,
  freeContext: freeContext.optional(),
});
export type PositioningSaveInput = z.infer<typeof positioningSaveSchema>;

export const positioningMapInputSchema = z
  .strictObject({
    name: z.string().trim().min(1).max(128),
    // 只注册维护者已上传的受管 COS 对象，不允许外链或路径跳转。
    objectKey: z
      .string()
      .max(512)
      .regex(/^positioning\/maps\/(?:[A-Za-z0-9_-]+\/)*[A-Za-z0-9_-]+\.(?:png|jpe?g|webp)$/i),
    width: z.number().int().min(64).max(8192),
    height: z.number().int().min(64).max(8192),
  })
  .refine(({ width, height }) => width / height >= 0.16 && width / height <= 6.25, { message: "地图宽高比例不受支持" });
export type PositioningMapInput = z.infer<typeof positioningMapInputSchema>;
export const positioningMapSchema = z.object({
  id: rowId,
  name: z.string(),
  url: z.string().nullable(),
  width: z.number(),
  height: z.number(),
  yards: z.number().positive().nullable(),
});
export type PositioningMap = z.infer<typeof positioningMapSchema>;
export const positioningMapsSchema = z.array(positioningMapSchema);

/** 底图需要可显示的 URL，且宽高比必须符合单帧文档约束。 */
export function isUsablePositioningMap({ url, width, height }: Pick<PositioningMap, "url" | "width" | "height">) {
  const aspect = width / height;
  return Boolean(url) && width > 0 && height > 0 && aspect >= 0.16 && aspect <= 6.25;
}

export const positioningCharacterSchema = z.strictObject({
  signupId: rowId,
  name: z.string().min(1).max(64),
  realm: z.string().max(64),
  spec: z.string().nullable(),
  color: color,
  iconKey: z.string().max(512).nullable(),
  role: positioningRoleSchema.nullable(),
});
const characterView = positioningCharacterSchema.omit({ iconKey: true }).extend({ iconUrl: z.string().nullable() });
export type PositioningCharacter = z.infer<typeof positioningCharacterSchema>;
export type PositioningCharacterView = z.infer<typeof characterView>;

export const positioningRouteContextSchema = z.object({ targetId: rowId.optional() });
export const positioningBoardSchema = z.object({
  id: positioningBoardIdSchema,
  bossId: rowId,
  bossName: z.string(),
  raidId: rowId,
  raidName: z.string(),
  raidIcon: z.string().nullable(),
  bossIcon: z.string().nullable(),
  strategyId: rowId.nullable(),
  activityId: rowId.nullable(),
  title: z.string(),
  scope: z.enum(["TEMPLATE", "ACTIVITY", "FREE"]),
  revision: z.number().int().nonnegative(),
  canEdit: z.boolean(),
  canRegisterMap: z.boolean(),
  document: positioningDocumentSchema,
  worldMarkers: z.array(positioningWorldMarkerViewSchema).length(8),
  map: positioningMapSchema.nullable(),
  roster: z.array(characterView),
  placedCharacters: z.record(z.uuid(), characterView),
  source: z.object({ boardId: positioningBoardIdSchema, revision: z.number().int().nonnegative() }).nullable(),
});
export type PositioningBoard = z.infer<typeof positioningBoardSchema>;
export const positioningPreviewSchema = z.object({
  board: positioningBoardSchema.nullable(),
  canCreate: z.boolean(),
});
export const positioningOpenResultSchema = z.object({ id: positioningBoardIdSchema });
export const positioningFreeBoardInputSchema = freeContext.extend({
  title: positioningSaveSchema.shape.title,
  document: positioningDocumentSchema,
});
export type PositioningFreeBoardInput = z.infer<typeof positioningFreeBoardInputSchema>;
