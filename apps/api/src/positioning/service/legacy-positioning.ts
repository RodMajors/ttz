import { randomUUID } from "node:crypto";
import { positioningCanvasSchema } from "@ttz/contracts";
import type { PositioningDocument, PositioningEntity, PositioningState } from "@ttz/contracts/positioning";

const colors = {
  red: "#ef4444",
  orange: "#fb923c",
  yellow: "#facc15",
  green: "#4ade80",
  blue: "#60a5fa",
  purple: "#c084fc",
  white: "#ffffff",
  black: "#000000",
};

/** 转换已有 v1 站位形状。地图外链不会转写；原始 config 始终保留。 */
/**
 * 将兼容期 POSITIONING v1 shapes 转成工作台 v1 单帧文档。
 *
 * @param config 未受信任的旧 config JSON。
 * @returns 校验过的编辑文档；无效/空 config 返回带网格默认纵横比的空文档。
 * @remarks 忽略未支持的旧项，不将旧 slot 猜成活动成员；不会修改来源 JSON。
 */
export function createPositioningDocument(config: unknown): PositioningDocument {
  const parsed = positioningCanvasSchema.safeParse(config);
  const legacy = parsed.success ? parsed.data : null;
  const result: PositioningDocument = {
    schemaVersion: 1,
    entities: [],
    frames: [
      {
        id: randomUUID(),
        title: "站位",
        mapVersionId: null,
        aspect: legacy ? legacy.width / legacy.height : 1.4,
        states: [],
      },
    ],
  };
  if (!legacy) return result;
  const unit = 1000 / legacy.height;
  const normalize = (value: number, extent: number) => Math.min(1, Math.max(0, value / extent));
  for (const shape of legacy.shapes) {
    const id = randomUUID();
    const state: PositioningState = {
      entityId: id,
      x: 0,
      y: 0,
      label: "",
      color: colors[shape.color],
      opacity: 1,
      locked: false,
      rotationDeg: 0,
    };
    let entity: PositioningEntity;
    if ("points" in shape) {
      const x = shape.points[0] ?? 0;
      const y = shape.points[1] ?? 0;
      state.x = normalize(x, legacy.width);
      state.y = normalize(y, legacy.height);
      const points: [number, number][] = [];
      for (let i = 0; i < shape.points.length; i += 2) {
        const px = shape.points[i] ?? x;
        const py = shape.points[i + 1] ?? y;
        points.push([
          Math.max(-4000, Math.min(4000, (px - state.x * legacy.width) * unit)),
          Math.max(-4000, Math.min(4000, (py - state.y * legacy.height) * unit)),
        ]);
      }
      entity = {
        id,
        kind: "PATH",
        settings: {
          points,
          strokeWidth: Math.min(40, Math.max(1, shape.strokeWidth * unit)),
          arrows: shape.type === "arrow" ? "END" : "NONE",
        },
      };
    } else {
      state.x = normalize(shape.x + (shape.type === "rect" ? shape.width / 2 : 0), legacy.width);
      state.y = normalize(shape.y + (shape.type === "rect" ? shape.height / 2 : 0), legacy.height);
      if (shape.type === "circle") {
        const size = Math.max(4, shape.radius * 2 * unit);
        entity = {
          id,
          kind: "CIRCLE",
          settings: {
            width: size,
            height: size,
            innerRatio: 0,
            fillOpacity: shape.fill ? 0.3 : 0,
            strokeWidth: 5 * unit,
            marker: null,
          },
        };
      } else if (shape.type === "rect") {
        entity = {
          id,
          kind: "RECTANGLE",
          settings: {
            width: Math.max(4, shape.width * unit),
            height: Math.max(4, shape.height * unit),
            fillOpacity: shape.fill ? 0.3 : 0,
            strokeWidth: 5 * unit,
            marker: null,
          },
        };
      } else {
        state.label = shape.type === "text" ? shape.text : shape.slotKey;
        entity = {
          id,
          kind: "TEXT",
          settings: { fontSize: Math.min(200, Math.max(8, (shape.type === "text" ? shape.fontSize : 18) * unit)) },
        };
      }
    }
    result.entities.push(entity);
    result.frames[0].states.push(state);
  }
  return result;
}
