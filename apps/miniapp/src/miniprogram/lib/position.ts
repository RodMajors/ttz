import type { PositionBoard } from "./contracts";

type Entity = PositionBoard["document"]["entities"][number];
type State = PositionBoard["document"]["frames"][number]["states"][number];
type Context = WechatMiniprogram.CanvasRenderingContext.CanvasRenderingContext2D;
type ImageMap = Map<string, WechatMiniprogram.Image>;
const unit = Math.PI / 180;
const height = 1000;
const roles = { TANK: "tank", HEALER: "healer", MELEE: "dps-melee", RANGED: "dps-ranged" };
const dash = (style?: string) => (style === "DASH" ? [12, 7] : style === "DOT" ? [2, 6] : []);
const clamp = (value: number) => Math.min(1, Math.max(0, value));

function layer(kind: Entity["kind"]) {
  return ["CIRCLE", "CONE", "RECTANGLE", "TRIANGLE"].includes(kind) ? 0 : kind === "PATH" ? 1 : 2;
}
function icon(board: PositionBoard, entity: Entity) {
  switch (entity.kind) {
    case "ROLE":
      return `/assets/${roles[entity.role]}.png`;
    case "PLAYER":
      return board.placedCharacters[entity.id]?.iconUrl;
    case "CREATURE":
      return entity.gifUrl;
    case "CLASS":
    case "SPEC":
    case "SPELL":
      return entity.iconUrl;
    case "WORLD_MARKER":
      return board.worldMarkers.find((marker) => marker.number === entity.number)?.iconUrl;
  }
}
function marker(board: PositionBoard, entity: Entity, state: State) {
  const number =
    state.targetMarker !== undefined ? state.targetMarker : "marker" in entity.settings ? entity.settings.marker : null;
  return board.worldMarkers.find((item) => item.number === number)?.iconUrl;
}

export function resolveBoard(board: PositionBoard) {
  const frame = board.document.frames[0];
  const width = height * frame.aspect;
  const states = new Map(frame.states.map((state) => [state.entityId, state]));
  const entities = new Map(board.document.entities.map((entity) => [entity.id, entity]));
  const positions = new Map<string, { left: number; top: number }>();
  function locate(id: string) {
    const cached = positions.get(id);
    if (cached) return cached;
    const state = states.get(id);
    const point = { left: (state?.x ?? 0) * width, top: (state?.y ?? 0) * height };
    positions.set(id, point);
    if (state?.pin) {
      const parent = locate(state.pin.targetId);
      point.left = clamp(state.x + parent.left / width - state.pin.x) * width;
      point.top = clamp(state.y + parent.top / height - state.pin.y) * height;
    }
    return point;
  }
  const scene = frame.states.flatMap((state) => {
    const entity = entities.get(state.entityId);
    if (!entity || state.hidden) return [];
    const point = locate(entity.id);
    const facing = state.facingId ? locate(state.facingId) : null;
    let angle = state.rotationDeg * unit;
    if (facing && (facing.left !== point.left || facing.top !== point.top)) {
      const points = entity.kind === "PATH" ? entity.settings.points : null;
      const offset = points
        ? Math.atan2(points[points.length - 1][1] - points[0][1], points[points.length - 1][0] - points[0][0])
        : -Math.PI / 2;
      angle = Math.atan2(facing.top - point.top, facing.left - point.left) - offset;
    }
    return [{ entity, state, point, angle }];
  });
  if (!frame.manualOrder) scene.sort((first, second) => layer(first.entity.kind) - layer(second.entity.kind));
  return { scene, width, locate };
}

async function loadAssets(canvas: WechatMiniprogram.Canvas, urls: Set<string>) {
  const images: ImageMap = new Map();
  await Promise.all(
    [...urls].map(
      (url) =>
        new Promise<void>((resolve) => {
          const image = canvas.createImage();
          const timeout = setTimeout(resolve, 10000);
          image.onload = () => {
            clearTimeout(timeout);
            images.set(url, image);
            resolve();
          };
          image.onerror = () => {
            clearTimeout(timeout);
            resolve();
          };
          image.src = url;
        }),
    ),
  );
  return images;
}
function ellipse(ctx: Context, horizontal: number, vertical: number, start = 0, end = 2 * Math.PI, reverse = false) {
  ctx.save();
  ctx.scale(horizontal, vertical);
  ctx.arc(0, 0, 1, start, end, reverse);
  ctx.restore();
}
function region(
  ctx: Context,
  entity: Extract<Entity, { kind: "RECTANGLE" | "TRIANGLE" | "CONE" | "CIRCLE" }>,
  state: State,
) {
  const settings = entity.settings;
  const halfWidth = settings.width / 2,
    halfHeight = settings.height / 2;
  ctx.save();
  ctx.beginPath();
  if (entity.kind === "RECTANGLE") ctx.rect(-halfWidth, -halfHeight, settings.width, settings.height);
  if (entity.kind === "TRIANGLE") {
    ctx.moveTo(0, -halfHeight);
    ctx.lineTo(halfWidth, halfHeight);
    ctx.lineTo(-halfWidth, halfHeight);
  }
  if (entity.kind === "CONE") {
    const half = (entity.settings.angle * unit) / 2;
    ctx.moveTo(0, 0);
    ellipse(ctx, settings.width, settings.height, -Math.PI / 2 - half, -Math.PI / 2 + half);
  }
  if (entity.kind === "CIRCLE") {
    const { arcStartDeg = 0, arcSweepDeg, sweep, innerRatio } = entity.settings;
    const start = unit * (arcStartDeg - 90),
      span = unit * (arcSweepDeg ?? sweep ?? 360),
      end = start + span;
    const full = Math.abs(span) >= Math.PI * 2 - 0.00001;
    ellipse(ctx, halfWidth, halfHeight, start, end, span < 0);
    if (innerRatio) {
      if (full) ctx.moveTo(Math.cos(end) * innerRatio * halfWidth, Math.sin(end) * innerRatio * halfHeight);
      ellipse(ctx, halfWidth * innerRatio, halfHeight * innerRatio, end, start, span > 0);
    } else if (!full) ctx.lineTo(0, 0);
  }
  ctx.closePath();
  if (settings.fillEnabled !== false) {
    ctx.globalAlpha = state.opacity * settings.fillOpacity;
    ctx.fillStyle = settings.fillColor ?? state.color;
    ctx.fill();
  }
  if (settings.strokeEnabled !== false && settings.strokeWidth) {
    ctx.globalAlpha = state.opacity * (settings.strokeOpacity ?? 1);
    ctx.strokeStyle = settings.strokeColor ?? state.color;
    ctx.lineWidth = settings.strokeWidth;
    ctx.setLineDash(dash(settings.dash));
    ctx.stroke();
  }
  ctx.restore();
  if (entity.kind === "CIRCLE" && entity.settings.center) {
    ctx.beginPath();
    ctx.arc(0, 0, entity.settings.center.size / 2, 0, 2 * Math.PI);
    ctx.fillStyle = entity.settings.center.color;
    ctx.fill();
  }
}
type SceneRow = ReturnType<typeof resolveBoard>["scene"][number];
function path(ctx: Context, row: SceneRow, locate: ReturnType<typeof resolveBoard>["locate"]) {
  if (row.entity.kind !== "PATH") return;
  const settings = row.entity.settings;
  const points = settings.points.slice();
  for (const [index, id] of [
    [0, settings.startTargetId],
    [points.length - 1, settings.endTargetId],
  ] as const) {
    if (!id) continue;
    const target = locate(id),
      left = target.left - row.point.left,
      top = target.top - row.point.top;
    points[index] = [
      left * Math.cos(row.angle) + top * Math.sin(row.angle),
      top * Math.cos(row.angle) - left * Math.sin(row.angle),
    ];
  }
  ctx.beginPath();
  points.forEach(([left, top], index) => {
    if (index) ctx.lineTo(left, top);
    else ctx.moveTo(left, top);
  });
  ctx.setLineDash(dash(settings.dash));
  if (settings.outlineWidth) {
    ctx.lineWidth = settings.strokeWidth + settings.outlineWidth * 2;
    ctx.strokeStyle = settings.outlineColor ?? "#000000";
    ctx.stroke();
  }
  ctx.strokeStyle = row.state.color;
  ctx.lineWidth = settings.strokeWidth;
  ctx.stroke();
  ctx.setLineDash([]);
  const last = points.length - 1;
  for (const [index, near, cap] of [
    [0, 1, settings.startCap ?? (settings.arrows === "BOTH" ? "ARROW" : "NONE")],
    [last, last - 1, settings.endCap ?? (settings.arrows !== "NONE" ? "ARROW" : "NONE")],
  ] as const) {
    if (cap === "NONE") continue;
    const [left, top] = points[index];
    ctx.beginPath();
    if (cap === "DOT") {
      ctx.arc(left, top, Math.max(2, settings.strokeWidth), 0, 2 * Math.PI);
      ctx.fillStyle = row.state.color;
      ctx.fill();
      continue;
    }
    const angle = Math.atan2(top - points[near][1], left - points[near][0]);
    for (const direction of [angle - 0.52, angle + 0.52]) {
      ctx.moveTo(left, top);
      ctx.lineTo(
        left - Math.cos(direction) * (10 + 1.7 * settings.strokeWidth),
        top - Math.sin(direction) * (10 + 1.7 * settings.strokeWidth),
      );
    }
    ctx.stroke();
  }
}
function drawIcon(ctx: Context, board: PositionBoard, row: SceneRow, images: ImageMap) {
  const { entity, state } = row;
  if (!("width" in entity.settings)) return;
  const size = entity.settings;
  const radius = Math.min(size.width, size.height) / 2;
  const round =
    entity.kind === "CREATURE" ||
    (state.iconShape ? state.iconShape === "ROUND" : ["PLAYER", "CLASS", "SPEC"].includes(entity.kind));
  const player = board.placedCharacters[entity.id];
  const image = images.get(icon(board, entity) ?? "");
  ctx.save();
  if (entity.kind === "CREATURE") {
    const facing = entity.settings.facing;
    const offset = radius + (facing?.offset ?? 4);
    ctx.save();
    ctx.globalAlpha *= facing?.opacity ?? 1;
    ctx.strokeStyle = ctx.fillStyle = facing?.color ?? "#f87171";
    if (!facing?.hidden) {
      const half = ((facing?.sweep ?? 90) * unit) / 2;
      ctx.beginPath();
      ctx.arc(0, 0, offset, -Math.PI / 2 - half, -Math.PI / 2 + half);
      ctx.lineWidth = 4;
      ctx.stroke();
    }
    if (!facing?.hidePointer) {
      ctx.beginPath();
      ctx.moveTo(0, -offset - 10);
      ctx.lineTo(-7, -offset + 2);
      ctx.lineTo(7, -offset + 2);
      ctx.fill();
    }
    ctx.restore();
    ctx.rotate(-row.angle);
  }
  ctx.beginPath();
  if (round) ellipse(ctx, size.width / 2, size.height / 2);
  else ctx.rect(-size.width / 2, -size.height / 2, size.width, size.height);
  ctx.save();
  ctx.clip();
  if (entity.kind === "CREATURE" && !entity.settings.transparentBackground) {
    ctx.fillStyle = entity.settings.backgroundColor ?? "#000000";
    ctx.fill();
  }
  if (image) {
    const zoom = round && entity.kind !== "CREATURE" ? 1.1 : 1;
    ctx.drawImage(image, (-size.width * zoom) / 2, (-size.height * zoom) / 2, size.width * zoom, size.height * zoom);
  } else {
    const name =
      player?.name ||
      ("name" in entity
        ? entity.name
        : entity.kind === "WORLD_MARKER"
          ? String(entity.number)
          : entity.kind === "ROLE"
            ? { TANK: "坦", HEALER: "疗", MELEE: "近", RANGED: "远" }[entity.role]
            : "?");
    ctx.fillStyle = "#142136";
    ctx.fill();
    ctx.fillStyle = "#ffffff";
    ctx.font = "18px sans-serif";
    ctx.fillText(name.slice(0, 4), 0, 0, size.width);
  }
  ctx.restore();
  if (round) {
    ctx.lineWidth = 2;
    ctx.strokeStyle = player?.color ?? (entity.kind === "SPEC" ? entity.classColor : null) ?? state.color;
    ctx.stroke();
  }
  ctx.restore();
}
function drawLabel(ctx: Context, row: SceneRow, player?: PositionBoard["placedCharacters"][string]) {
  const { entity, state } = row;
  const label = state.label;
  if (!label) return;
  const style = state.labelStyle;
  const size = style?.size ?? (entity.kind === "TEXT" ? entity.settings.fontSize : 14);
  const bounds = "width" in entity.settings ? entity.settings : { width: 0, height: 0 };
  const gap = style?.gap ?? 2;
  const anchor = style?.anchor ?? (entity.kind === "TEXT" || layer(entity.kind) < 2 ? "CENTER" : "BOTTOM");
  const left = (anchor === "LEFT" ? -1 : anchor === "RIGHT" ? 1 : 0) * (bounds.width / 2 + gap);
  const top = (anchor === "TOP" ? -1 : anchor === "BOTTOM" ? 1 : 0) * (bounds.height / 2 + gap);
  const color = style?.color ?? player?.color ?? (entity.kind === "SPEC" ? entity.classColor : null) ?? state.color;
  ctx.save();
  ctx.font = `${size}px sans-serif`;
  ctx.textAlign = style?.align
    ? ({ LEFT: "left", CENTER: "center", RIGHT: "right" } as const)[style.align]
    : left < 0
      ? "right"
      : left > 0
        ? "left"
        : "center";
  ctx.textBaseline = style?.vertical
    ? ({ TOP: "top", BOTTOM: "bottom", MIDDLE: "middle" } as const)[style.vertical]
    : top > 0
      ? "top"
      : top < 0
        ? "bottom"
        : "middle";
  ctx.globalAlpha *= style?.opacity ?? 1;
  label.split("\n").forEach((line, index) => {
    if (style?.strokeEnabled !== false && style?.strokeWidth !== 0) {
      ctx.strokeStyle = style?.strokeColor ?? "#111827";
      ctx.lineWidth = style?.strokeWidth ?? 3;
      ctx.strokeText(line, left, top + index * size * 1.2);
    }
    ctx.fillStyle = color;
    ctx.fillText(line, left, top + index * size * 1.2);
  });
  ctx.restore();
}

export async function renderPosition(canvas: WechatMiniprogram.Canvas, board: PositionBoard) {
  const { scene, width, locate } = resolveBoard(board);
  const scale = 1920 / Math.max(width, height);
  canvas.width = Math.round(width * scale);
  canvas.height = Math.round(height * scale);
  const ctx = canvas.getContext("2d");
  const urls = new Set<string>();
  if (board.map?.url) urls.add(board.map.url);
  for (const { entity, state } of scene) {
    const src = icon(board, entity);
    if (src) urls.add(src);
    const badge = marker(board, entity, state);
    if (badge) urls.add(badge);
  }
  const images = await loadAssets(canvas, urls);
  ctx.scale(scale, scale);
  ctx.lineCap = "round";
  ctx.lineJoin = "round";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillStyle = "#111827";
  ctx.fillRect(0, 0, width, height);
  const map = images.get(board.map?.url ?? "");
  if (map) ctx.drawImage(map, 0, 0, width, height);
  else {
    ctx.strokeStyle = "#334155";
    ctx.lineWidth = 1;
    ctx.beginPath();
    for (let left = 0; left < width; left += 50) {
      ctx.moveTo(left, 0);
      ctx.lineTo(left, height);
    }
    for (let top = 0; top < height; top += 50) {
      ctx.moveTo(0, top);
      ctx.lineTo(width, top);
    }
    ctx.stroke();
  }
  const visible = new Set(scene.map((row) => row.entity.id));
  for (const { state, point } of scene) {
    for (const link of state.connections ?? []) {
      if (!visible.has(link.targetId)) continue;
      const target = locate(link.targetId);
      ctx.save();
      ctx.beginPath();
      ctx.moveTo(point.left, point.top);
      ctx.lineTo(target.left, target.top);
      ctx.setLineDash(dash(link.dash));
      ctx.strokeStyle = link.color ?? "#7dd3fc";
      ctx.globalAlpha = link.opacity ?? 1;
      ctx.lineWidth = link.width ?? 3;
      ctx.stroke();
      ctx.restore();
    }
  }
  for (const row of scene) {
    const { entity, state, point, angle } = row;
    ctx.save();
    ctx.translate(point.left, point.top);
    ctx.rotate(angle);
    ctx.globalAlpha = state.opacity;
    if (entity.kind === "PATH") path(ctx, row, locate);
    else if (
      entity.kind === "CIRCLE" ||
      entity.kind === "CONE" ||
      entity.kind === "RECTANGLE" ||
      entity.kind === "TRIANGLE"
    )
      region(ctx, entity, state);
    else if (entity.kind !== "TEXT") drawIcon(ctx, board, row, images);
    const badge = images.get(marker(board, entity, state) ?? "");
    if (badge) {
      const bounds = "width" in entity.settings ? entity.settings : { width: 0, height: 0 };
      const size = Math.min(24, Math.max(12, bounds.width * 0.42));
      ctx.drawImage(badge, -size / 2, -bounds.height / 2 - size / 2, size, size);
    }
    drawLabel(ctx, row, board.placedCharacters[entity.id]);
    ctx.restore();
  }
  return images.size !== urls.size || !!(board.map && !map);
}
