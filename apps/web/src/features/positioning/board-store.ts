import {
  type PositioningDocument,
  type PositioningEntity,
  type PositioningRole,
  type PositioningState,
  positioningEntityLimit,
  positioningEntitySchema,
} from "@ttz/contracts/positioning";
import { createStore } from "zustand/vanilla";
import type { Point } from "./geometry";

type BoardChange = (current: PositioningDocument) => PositioningDocument;
type EditorState = {
  document: PositioningDocument;
  past: PositioningDocument[];
  future: PositioningDocument[];
  gestureStart: PositioningDocument | null;
  change: (command: BoardChange) => void;
  beginGesture: () => void;
  preview: (command: BoardChange) => void;
  commitGesture: () => void;
  reset: (document: PositioningDocument) => void;
  undo: () => void;
  redo: () => void;
};

/** 连续指针手势只在结束时写入一次撤销历史，同时允许预览态实时渲染。 */
export function createBoardStore(document: PositioningDocument) {
  return createStore<EditorState>((set) => ({
    document,
    past: [],
    future: [],
    gestureStart: null,
    change: (command) =>
      set((state) => {
        const next = command(state.document);
        return next === state.document
          ? state
          : { document: next, past: [...state.past.slice(-39), state.document], future: [] };
      }),
    beginGesture: () => set((state) => (state.gestureStart ? state : { ...state, gestureStart: state.document })),
    preview: (command) =>
      set((state) => {
        const next = command(state.document);
        return next === state.document
          ? state
          : {
              document: next,
              past: state.past,
              future: state.future,
              gestureStart: state.gestureStart ?? state.document,
            };
      }),
    commitGesture: () =>
      set((state) => {
        const start = state.gestureStart;
        if (!start) return state;
        return {
          document: state.document,
          past: start === state.document ? state.past : [...state.past.slice(-39), start],
          future: start === state.document ? state.future : [],
          gestureStart: null,
        };
      }),
    reset: (next) => set({ document: next, past: [], future: [], gestureStart: null }),
    undo: () =>
      set((state) => {
        if (state.gestureStart) return state;
        const previous = state.past.at(-1);
        return previous
          ? { document: previous, past: state.past.slice(0, -1), future: [state.document, ...state.future] }
          : state;
      }),
    redo: () =>
      set((state) => {
        if (state.gestureStart) return state;
        const next = state.future[0];
        return next ? { document: next, past: [...state.past, state.document], future: state.future.slice(1) } : state;
      }),
  }));
}

export type Placement =
  | { kind: "ROLE"; role: PositioningRole }
  | { kind: "PLAYER"; signupId: string; name: string; color: string }
  | { kind: "CLASS"; classId: number; name: string; iconUrl: string | null; color?: string | null }
  | { kind: "SPEC"; specId: number; name: string; iconUrl: string; classColor: string | null }
  | {
      kind: "CREATURE";
      creatureId: number;
      creatureSource?: "CREATURE" | "SECTION";
      name: string;
      gifUrl: string | null;
    }
  | { kind: "SPELL"; spellId: number; name: string; iconUrl: string }
  | { kind: "WORLD_MARKER"; number: number }
  | { kind: "CIRCLE" | "RECTANGLE" | "TRIANGLE" | "CONE" | "TEXT" | "LINE" | "ARROW" | "PEN" | "FADE_PEN" | "MEASURE" };

export type BrushSettings = {
  color: string;
  strokeWidth: number;
  dash: "SOLID" | "DASH" | "DOT";
};

export function makePlacement(
  tool: Placement,
  coords: Point,
  drawn?: [number, number][],
  drawnSize?: { width: number; height: number; rotationDeg: number },
) {
  const id = crypto.randomUUID();
  const state: PositioningState = {
    entityId: id,
    ...coords,
    rotationDeg: drawnSize?.rotationDeg ?? 0,
    opacity: 1,
    locked: false,
    color: "#38bdf8",
    label: "",
  };
  const geometry = { width: 48, height: 48, marker: null };
  const region = {
    width: 140,
    height: 140,
    marker: null,
    fillOpacity: 0.75,
    fillColor: "#ffffff",
    fillEnabled: true,
    strokeWidth: 0,
    strokeColor: "#000000",
    strokeOpacity: 1,
    strokeEnabled: false,
  };
  let entity: PositioningEntity;
  switch (tool.kind) {
    case "ROLE":
      entity = { id, ...tool, settings: geometry };
      break;
    case "PLAYER":
      entity = { id, kind: "PLAYER", signupId: tool.signupId, settings: geometry };
      state.label = tool.name;
      state.color = tool.color;
      break;
    case "CLASS":
      entity = {
        id,
        kind: "CLASS",
        classId: tool.classId,
        name: tool.name,
        iconUrl: tool.iconUrl,
        specId: null,
        settings: geometry,
      };
      if (tool.color) state.labelStyle = { color: tool.color };
      break;
    case "SPEC":
      entity = {
        id,
        kind: "SPEC",
        specId: tool.specId,
        name: tool.name,
        iconUrl: tool.iconUrl,
        classColor: tool.classColor,
        settings: geometry,
      };
      state.color = tool.classColor ?? "#ffffff";
      break;
    case "CREATURE":
      entity = {
        id,
        kind: "CREATURE",
        creatureId: tool.creatureId,
        creatureSource: tool.creatureSource,
        name: tool.name,
        gifUrl: tool.gifUrl,
        settings: {
          width: 88,
          height: 88,
          marker: null,
          transparentBackground: false,
          backgroundColor: "#000000",
        },
      };
      break;
    case "SPELL":
      entity = { id, kind: "SPELL", spellId: tool.spellId, name: tool.name, iconUrl: tool.iconUrl, settings: geometry };
      break;
    case "WORLD_MARKER":
      entity = { id, ...tool, settings: { width: 44, height: 44 } };
      break;
    case "CIRCLE":
      entity = {
        id,
        kind: "CIRCLE",
        settings: {
          ...region,
          width: drawnSize?.width ?? region.width,
          height: drawnSize?.height ?? region.height,
          innerRatio: 0,
        },
      };
      state.keepAspect = false;
      break;
    case "RECTANGLE":
      entity = {
        id,
        kind: "RECTANGLE",
        settings: {
          ...region,
          width: drawnSize?.width ?? 200,
          height: drawnSize?.height ?? 100,
        },
      };
      state.keepAspect = false;
      break;
    case "TRIANGLE":
      entity = {
        id,
        kind: "TRIANGLE",
        settings: {
          ...region,
          width: drawnSize?.width ?? region.width,
          height: drawnSize?.height ?? region.height,
        },
      };
      state.keepAspect = false;
      break;
    case "CONE":
      entity = {
        id,
        kind: "CONE",
        settings: {
          ...region,
          width: drawnSize?.width ?? 180,
          height: drawnSize?.height ?? 180,
          angle: 60,
        },
      };
      state.keepAspect = false;
      break;
    case "TEXT":
      entity = { id, kind: "TEXT", settings: { fontSize: 40 } };
      state.label = "战术标注";
      state.color = "#ffffff";
      break;
    case "LINE":
    case "ARROW":
    case "PEN":
      entity = {
        id,
        kind: "PATH",
        settings: {
          points: drawn ?? [
            [0, 0],
            [120, 0],
          ],
          strokeWidth: tool.kind === "PEN" ? 4 : 3,
          arrows: tool.kind === "ARROW" ? "END" : "NONE",
          endCap: tool.kind === "ARROW" ? "ARROW" : "NONE",
          ...(tool.kind !== "PEN" ? { outlineColor: "#000000", outlineWidth: 1 } : {}),
          ...(tool.kind === "PEN" ? { freehand: true } : {}),
        },
      };
      state.color = "#ffffff";
      break;
    case "FADE_PEN":
    case "MEASURE":
      throw new Error("临时工具不会生成持久化图元");
  }
  return { entity, state };
}

export function withPlacement(
  document: PositioningDocument,
  placement: ReturnType<typeof makePlacement>,
): PositioningDocument {
  if (document.entities.length >= positioningEntityLimit) return document;
  return {
    ...document,
    entities: [...document.entities, placement.entity],
    frames: [{ ...document.frames[0], states: [...document.frames[0].states, placement.state] }],
  };
}

/** Inspector 和手柄都经过图元类型对应的 schema，避免写入其他类型的属性。 */
export function updateEntitySettings(entity: PositioningEntity, patch: Partial<PositioningEntity["settings"]>) {
  const parsed = positioningEntitySchema.safeParse({ ...entity, settings: { ...entity.settings, ...patch } });
  return parsed.success ? parsed.data : entity;
}
