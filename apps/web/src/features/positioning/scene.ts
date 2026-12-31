import meleeIcon from "@media/roles/dps-melee.png";
import rangedIcon from "@media/roles/dps-ranged.png";
import healerIcon from "@media/roles/healer.png";
import tankIcon from "@media/roles/tank.png";
import type {
  PositioningCharacterView,
  PositioningDocument,
  PositioningEntity,
  PositioningRole,
  PositioningState,
  PositioningWorldMarkerView,
} from "@ttz/contracts/positioning";
import { clamp, logicalHeight } from "./geometry";

export const roleAssets: Record<PositioningRole, { label: string; icon: string }> = {
  TANK: { label: "坦克", icon: tankIcon.src },
  HEALER: { label: "治疗", icon: healerIcon.src },
  MELEE: { label: "近战输出", icon: meleeIcon.src },
  RANGED: { label: "远程输出", icon: rangedIcon.src },
};

export const kindLabels: Record<PositioningEntity["kind"], string> = {
  ROLE: "职责",
  CLASS: "职业",
  PLAYER: "出战角色",
  SPELL: "技能",
  SPEC: "专精",
  CREATURE: "生物",
  WORLD_MARKER: "团队光柱",
  CIRCLE: "范围圈",
  RECTANGLE: "矩形范围",
  TRIANGLE: "三角范围",
  CONE: "扇形顺劈",
  PATH: "路径",
  TEXT: "文字",
};

export function entityIcon(
  entity: PositioningEntity,
  character?: PositioningCharacterView,
  markers: PositioningWorldMarkerView[] = [],
) {
  switch (entity.kind) {
    case "ROLE":
      return roleAssets[entity.role].icon;
    case "PLAYER":
      return character?.iconUrl;
    case "SPELL":
    case "SPEC":
    case "CLASS":
      return entity.iconUrl;
    case "CREATURE":
      return entity.gifUrl;
    case "WORLD_MARKER":
      return markers.find(({ number }) => number === entity.number)?.iconUrl;
  }
}

export function entityName(
  entity: PositioningEntity,
  character?: PositioningCharacterView,
  markers?: PositioningWorldMarkerView[],
) {
  return (
    character?.name ??
    ("name" in entity
      ? entity.name
      : entity.kind === "ROLE"
        ? roleAssets[entity.role].label
        : entity.kind === "WORLD_MARKER"
          ? (markers?.find(({ number }) => number === entity.number)?.label ?? kindLabels.WORLD_MARKER)
          : entity.kind === "PATH" && entity.settings.freehand
            ? "画笔"
            : kindLabels[entity.kind])
  );
}

export function orderedStates(document: PositioningDocument) {
  const frame = document.frames[0];
  if (frame.manualOrder) return frame.states;
  const kinds = new Map(document.entities.map((entity) => [entity.id, layerOf(entity)]));
  return [...frame.states].sort((a, b) => (kinds.get(a.entityId) ?? 0) - (kinds.get(b.entityId) ?? 0));
}

/** 固定关系只继承位移；面向及路径端点读取最终位置，不形成旋转依赖。 */
export function resolveScene(document: PositioningDocument, moved?: { id: string; x: number; y: number } | null) {
  const width = document.frames[0].aspect * logicalHeight;
  const entities = new Map(document.entities.map((entity) => [entity.id, entity]));
  const base = new Map(document.frames[0].states.map((state) => [state.entityId, state]));
  const points = new Map<string, { x: number; y: number }>();
  function position(id: string): { x: number; y: number } {
    const cached = points.get(id);
    if (cached) return cached;
    const state = base.get(id);
    if (!state) return { x: 0, y: 0 };
    const current = { x: state.x, y: state.y };
    if (moved?.id === id) {
      const dragged = { x: moved.x, y: moved.y };
      points.set(id, dragged);
      return dragged;
    }
    points.set(id, current);
    if (state.pin) {
      const anchor = position(state.pin.targetId);
      current.x = clamp(current.x + anchor.x - state.pin.x, 0, 1);
      current.y = clamp(current.y + anchor.y - state.pin.y, 0, 1);
    }
    return current;
  }
  return orderedStates(document).flatMap((source) => {
    let entity = entities.get(source.entityId);
    if (!entity) return [];
    if (entity.kind === "CREATURE" && entity.settings.width !== entity.settings.height) {
      const size = Math.min(entity.settings.width, entity.settings.height);
      entity = { ...entity, settings: { ...entity.settings, width: size, height: size } };
    }
    const current = position(source.entityId);
    const face = source.facingId ? position(source.facingId) : null;
    const dx = face ? (face.x - current.x) * width : 0;
    const dy = face ? (face.y - current.y) * logicalHeight : 0;
    const pathDirection = entity.kind === "PATH" ? entity.settings.points.at(-1) : undefined;
    const first = entity.kind === "PATH" ? entity.settings.points[0] : undefined;
    const facingOffset =
      pathDirection && first
        ? (-Math.atan2(pathDirection[1] - first[1], pathDirection[0] - first[0]) * 180) / Math.PI
        : 90;
    const rotationDeg = dx || dy ? ((Math.atan2(dy, dx) * 180) / Math.PI + facingOffset) % 360 : source.rotationDeg;
    const state = { ...source, ...current, rotationDeg };
    if (entity.kind !== "PATH" || (!entity.settings.startTargetId && !entity.settings.endTargetId))
      return [{ entity, state, source }];
    const pathPoints = [...entity.settings.points];
    const angle = -rotationDeg * (Math.PI / 180);
    const connect = (id: string | undefined, i: number) => {
      if (!id) return;
      const target = position(id);
      const x = (target.x - current.x) * width;
      const y = (target.y - current.y) * logicalHeight;
      pathPoints[i] = [x * Math.cos(angle) - y * Math.sin(angle), x * Math.sin(angle) + y * Math.cos(angle)];
    };
    connect(entity.settings.startTargetId, 0);
    connect(entity.settings.endTargetId, pathPoints.length - 1);
    return [{ entity: { ...entity, settings: { ...entity.settings, points: pathPoints } }, state, source }];
  });
}

export function layerOf({ kind }: PositioningEntity) {
  return kind === "CIRCLE" || kind === "RECTANGLE" || kind === "TRIANGLE" || kind === "CONE"
    ? 0
    : kind === "PATH"
      ? 1
      : 2;
}

/** Canvas 与轻量 SVG 共同使用的局部坐标几何。 */
export function regionPath(entity: Extract<PositioningEntity, { kind: "CIRCLE" | "RECTANGLE" | "TRIANGLE" | "CONE" }>) {
  const x = entity.settings.width / 2;
  const y = entity.settings.height / 2;
  if (entity.kind === "RECTANGLE") return ["M", -x, -y, "H", x, "V", y, "H", -x, "Z"].join(" ");
  if (entity.kind === "TRIANGLE") return ["M", 0, -y, "L", x, y, "L", -x, y, "Z"].join(" ");
  if (entity.kind === "CONE") {
    // 扇形锚点即施法起点，0 度朝上。
    const half = ((entity.settings.angle / 2) * Math.PI) / 180;
    const edgeX = Math.sin(half) * x * 2;
    const edgeY = -Math.cos(half) * y * 2;
    return ["M 0 0 L", -edgeX, edgeY, "A", x * 2, y * 2, 0, half > Math.PI / 2 ? 1 : 0, 1, edgeX, edgeY, "Z"].join(" ");
  }
  const start = entity.settings.arcStartDeg ?? 0;
  const sweep = entity.settings.arcSweepDeg ?? entity.settings.sweep ?? 360;
  const inner = entity.settings.innerRatio;
  const point = (angle: number, rx: number, ry: number) => {
    const radians = (angle * Math.PI) / 180;
    return { x: Math.sin(radians) * rx, y: -Math.cos(radians) * ry };
  };
  if (Math.abs(sweep) >= 359.999) {
    const outerStart = point(start, x, y);
    const outerMid = point(start + 180, x, y);
    const outer = `M ${outerStart.x} ${outerStart.y} A ${x} ${y} 0 1 1 ${outerMid.x} ${outerMid.y} A ${x} ${y} 0 1 1 ${outerStart.x} ${outerStart.y} Z`;
    if (!inner) return outer;
    const innerStart = point(start, x * inner, y * inner);
    const innerMid = point(start + 180, x * inner, y * inner);
    return `${outer} M ${innerStart.x} ${innerStart.y} A ${x * inner} ${y * inner} 0 1 0 ${innerMid.x} ${innerMid.y} A ${x * inner} ${y * inner} 0 1 0 ${innerStart.x} ${innerStart.y} Z`;
  }
  const end = point(start + sweep, x, y);
  const from = point(start, x, y);
  const innerEnd = point(start + sweep, x * inner, y * inner);
  const innerFrom = point(start, x * inner, y * inner);
  const large = Math.abs(sweep) > 180 ? 1 : 0;
  const direction = sweep > 0 ? 1 : 0;
  return inner
    ? `M ${from.x} ${from.y} A ${x} ${y} 0 ${large} ${direction} ${end.x} ${end.y} L ${innerEnd.x} ${innerEnd.y} A ${x * inner} ${y * inner} 0 ${large} ${direction ? 0 : 1} ${innerFrom.x} ${innerFrom.y} Z`
    : `M 0 0 L ${from.x} ${from.y} A ${x} ${y} 0 ${large} ${direction} ${end.x} ${end.y} Z`;
}

export function linePath(entity: Extract<PositioningEntity, { kind: "PATH" }>) {
  const { points, arrows, strokeWidth, startCap, endCap } = entity.settings;
  const segments = entity.settings.freehand
    ? [smoothOpenPath(points)]
    : points.map(([x, y], i) => [i === 0 ? "M" : "L", x, y].join(" "));
  const head = (tip: [number, number] | undefined, previous: [number, number] | undefined) => {
    if (!tip || !previous) return;
    const angle = Math.atan2(tip[1] - previous[1], tip[0] - previous[0]);
    const size = 10 + strokeWidth * 1.7;
    const side = (spread: number) =>
      [tip[0] - Math.cos(angle + spread) * size, tip[1] - Math.sin(angle + spread) * size].join(" ");
    segments.push(["M", side(0.52), "L", tip[0], tip[1], "L", side(-0.52)].join(" "));
  };
  const start = startCap ?? (arrows === "BOTH" ? "ARROW" : "NONE");
  const end = endCap ?? (arrows !== "NONE" ? "ARROW" : "NONE");
  if (end === "ARROW") head(points.at(-1), points.at(-2));
  if (start === "ARROW") head(points[0], points[1]);
  for (const [cap, tip] of [
    [start, points[0]],
    [end, points.at(-1)],
  ] as const) {
    if (cap !== "DOT" || !tip) continue;
    const [x, y] = tip;
    const r = Math.max(2, strokeWidth);
    segments.push(`M ${x - r} ${y} a ${r} ${r} 0 1 0 ${2 * r} 0 a ${r} ${r} 0 1 0 ${-2 * r} 0`);
  }
  return segments.join(" ");
}

export function smoothOpenPath(points: readonly [number, number][]) {
  if (points.length === 0) return "";
  if (points.length === 1) return `M ${points[0][0]} ${points[0][1]}`;

  const path = [`M ${points[0][0]} ${points[0][1]}`];
  for (let index = 0; index < points.length - 1; index += 1) {
    const point = points[index];
    const next = points[index + 1];
    const midpointX = (point[0] + next[0]) / 2;
    const midpointY = (point[1] + next[1]) / 2;
    path.push(`Q ${point[0]} ${point[1]} ${midpointX} ${midpointY}`);
  }
  const last = points.at(-1) as [number, number];
  path.push(`Q ${last[0]} ${last[1]} ${last[0]} ${last[1]}`);
  return path.join(" ");
}

export function smoothClosedPath(points: readonly [number, number][]) {
  if (points.length < 3) return "";
  const midpoint = (a: [number, number], b: [number, number]): [number, number] => [
    (a[0] + b[0]) / 2,
    (a[1] + b[1]) / 2,
  ];
  const path: Array<string | [number, number]> = ["M", points[0], "Q"];
  const last = points.length - 1;
  for (let index = 0; index < points.length; index += 1) {
    const point = points[index];
    if (index === last) path.push(point, midpoint(point, points[0]), "L", points[0], "Z");
    else path.push(point, midpoint(point, points[index + 1]));
  }
  return path.join(" ");
}

export function isIcon(entity: PositioningEntity) {
  return ["ROLE", "PLAYER", "SPELL", "SPEC", "CLASS", "CREATURE", "WORLD_MARKER"].includes(entity.kind);
}

export function isRoundIcon(entity: PositioningEntity, state: PositioningState) {
  return (
    entity.kind === "CREATURE" ||
    (state.iconShape ? state.iconShape === "ROUND" : ["PLAYER", "SPEC", "CLASS"].includes(entity.kind))
  );
}

export function markerOf(entity: PositioningEntity, state: PositioningState) {
  return entity.kind === "WORLD_MARKER"
    ? entity.number
    : state.targetMarker !== undefined
      ? state.targetMarker
      : "marker" in entity.settings
        ? entity.settings.marker
        : null;
}

export function attachedMarkerSize(width: number) {
  return width > 0 ? clamp(width * 0.42, 12, 24) : 24;
}

export function dashArray(dash: "SOLID" | "DASH" | "DOT" | undefined) {
  return dash === "DASH" ? [12, 7] : dash === "DOT" ? [2, 6] : undefined;
}

export function labelLayout(entity: PositioningEntity, state: PositioningState, classColor?: string | null) {
  const style = state.labelStyle;
  const size = style?.size ?? (entity.kind === "TEXT" ? entity.settings.fontSize : 14);
  const centeredShape =
    entity.kind === "PATH" ||
    entity.kind === "CIRCLE" ||
    entity.kind === "RECTANGLE" ||
    entity.kind === "TRIANGLE" ||
    entity.kind === "CONE";
  const anchor = style?.anchor ?? (entity.kind === "TEXT" || centeredShape ? "CENTER" : "BOTTOM");
  const { width, height } = "width" in entity.settings ? entity.settings : { width: 0, height: 0 };
  const bounds =
    entity.kind === "PATH"
      ? {
          left: Math.min(...entity.settings.points.map(([x]) => x)),
          right: Math.max(...entity.settings.points.map(([x]) => x)),
          top: Math.min(...entity.settings.points.map(([, y]) => y)),
          bottom: Math.max(...entity.settings.points.map(([, y]) => y)),
        }
      : { left: -width / 2, right: width / 2, top: -height / 2, bottom: height / 2 };
  const gap = style?.gap ?? 2;
  const fontFamily = style?.font === "MONO" ? "monospace" : style?.font === "SERIF" ? "serif" : "sans-serif";
  return {
    size,
    fontFamily,
    x:
      anchor === "LEFT"
        ? bounds.left - gap
        : anchor === "RIGHT"
          ? bounds.right + gap
          : (bounds.left + bounds.right) / 2,
    y:
      anchor === "TOP"
        ? bounds.top - gap
        : anchor === "BOTTOM"
          ? bounds.bottom + gap
          : (bounds.top + bounds.bottom) / 2,
    align: style?.align ?? (anchor === "LEFT" ? "RIGHT" : anchor === "RIGHT" ? "LEFT" : "CENTER"),
    vertical: style?.vertical ?? (anchor === "TOP" ? "BOTTOM" : anchor === "BOTTOM" ? "TOP" : "MIDDLE"),
    color: style?.color ?? classColor ?? (entity.kind === "SPEC" ? entity.classColor : null) ?? state.color,
    opacity: style?.opacity ?? 1,
    strokeColor: style?.strokeColor ?? "#111827",
    strokeWidth: style?.strokeEnabled === false ? 0 : (style?.strokeWidth ?? 3),
    strokeOpacity: style?.strokeOpacity ?? 1,
    shadowColor: style?.shadowColor ?? "#111827",
    shadowBlur: style?.shadowEnabled === false ? 0 : (style?.shadowBlur ?? (style?.shadowEnabled ? 3 : 0)),
    shadowOpacity: style?.shadowOpacity ?? 1,
  };
}

export function creatureFacing(entity: Extract<PositioningEntity, { kind: "CREATURE" }>) {
  const config = entity.settings.facing;
  const radius = Math.max(entity.settings.width, entity.settings.height) / 2 + (config?.offset ?? 5);
  const sweep = config?.sweep ?? 90;
  const half = (sweep * Math.PI) / 360;
  const x = Math.sin(half) * radius;
  const y = -Math.cos(half) * radius;
  return {
    hidden: config?.hidden ?? false,
    hidePointer: config?.hidePointer ?? false,
    color: config?.color ?? "#ef4444",
    opacity: config?.opacity ?? 0.9,
    ring:
      sweep === 360
        ? `M 0 ${-radius} A ${radius} ${radius} 0 1 1 0 ${radius} A ${radius} ${radius} 0 1 1 0 ${-radius}`
        : `M ${-x} ${y} A ${radius} ${radius} 0 ${sweep > 180 ? 1 : 0} 1 ${x} ${y}`,
    pointer: `M -6 ${-radius} L 0 ${-radius - 9} L 6 ${-radius} Z`,
  };
}

/** 裁掉图标自带的边框，不裁切透明的生物模型。 */
export const iconCrop = 0.06;

/** 连线不作为独立图元；两端均使用解析后的坐标，隐藏任意一端时不绘制。 */
export function sceneConnections(scene: ReturnType<typeof resolveScene>, width: number) {
  const byId = new Map(scene.map(({ state }) => [state.entityId, state]));
  const point = (state: PositioningState) => ({
    x: state.x * width,
    y: state.y * logicalHeight,
  });
  return scene.flatMap(({ state }) =>
    state.hidden
      ? []
      : (state.connections ?? []).flatMap((line) => {
          const target = byId.get(line.targetId);
          if (!target || target.hidden) return [];
          return [{ ...line, key: `${state.entityId}:${target.entityId}`, from: point(state), to: point(target) }];
        }),
  );
}

export function withAlpha(color: string, opacity: number) {
  return (
    color +
    Math.round(opacity * 255)
      .toString(16)
      .padStart(2, "0")
  );
}
