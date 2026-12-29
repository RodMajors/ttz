"use client";

import { LaserPointer } from "@excalidraw/laser-pointer";
import type {
  PositioningBoard,
  PositioningCharacterView,
  PositioningClass,
  PositioningDocument,
  PositioningEntity,
  PositioningState,
} from "@ttz/contracts/positioning";
import type Konva from "konva";
import { getStroke } from "perfect-freehand";
import { createElement, type ImgHTMLAttributes, type RefObject, useEffect, useRef, useState } from "react";
import {
  Circle as CanvasCircle,
  Image as CanvasImage,
  Ellipse,
  Group,
  Layer,
  Line,
  Path,
  Rect,
  Stage,
  Text,
  Transformer,
} from "react-konva";
import { toast } from "sonner";
import { Spinner } from "@/components/ui/spinner";
import type { BrushSettings, Placement } from "./board-store";
import { type Camera, clamp, fitCamera, logicalHeight, normalizePoint, type Point, screenToCanvas } from "./geometry";
import { canPickTarget, type TargetMode, targetGuide } from "./positioning-target";
import {
  attachedMarkerSize,
  creatureFacing,
  dashArray,
  entityIcon,
  entityName,
  iconCrop,
  isIcon,
  isRoundIcon,
  labelLayout,
  linePath,
  markerOf,
  regionPath,
  resolveScene,
  sceneConnections,
  withAlpha,
} from "./scene";
import { WorkspaceMessage } from "./workspace-message";

type TextEditSelection = { kind: "ALL" } | { kind: "POINT"; clientX: number; clientY: number };
type TextEditState = { id: string; value: string; selection: TextEditSelection };
type TransformSettings = Partial<PositioningEntity["settings"]>;
const imageCache = new Map<string, Promise<HTMLImageElement | null>>();
const laserTrailDuration = 720;
type LaserSample = { point: [number, number, number]; at: number };
type LaserStroke = { id: number; start: Point; samples: LaserSample[]; color: string; width: number };
type LaserVisualSegment = {
  glow: [number, number][];
  outline: [number, number][];
  opacity: number;
};

function appendLaserSample(previous: LaserSample[], point: [number, number, number], at: number) {
  const last = previous.at(-1);
  if (!last) return [{ point, at }];
  const distance = Math.hypot(point[0] - last.point[0], point[1] - last.point[1]);
  const steps = Math.max(1, Math.ceil(distance / 2.5));
  const additions = Array.from({ length: steps }, (_, index) => {
    const t = (index + 1) / steps;
    return {
      point: [
        last.point[0] + (point[0] - last.point[0]) * t,
        last.point[1] + (point[1] - last.point[1]) * t,
        last.point[2] + (point[2] - last.point[2]) * t,
      ] as [number, number, number],
      at: last.at + (at - last.at) * t,
    };
  });
  return [...previous, ...additions].filter((sample) => at - sample.at < laserTrailDuration);
}

function laserVisual(stroke: LaserStroke, now: number, cameraScale: number) {
  const samples = stroke.samples.filter(({ at }) => now - at < laserTrailDuration);
  if (!samples.length) return null;

  // 不能给整条轨迹使用同一个 opacity，否则鼠标按住时会“整条一起淡出”。
  // 将尾部切成带少量重叠的平滑片段，最早的片段先消失，形成类似贪吃蛇的效果。
  const logicalSize = Math.max(0.2, (stroke.width / Math.max(cameraScale, 0.001)) * 0.48);
  const segments: LaserVisualSegment[] = [];
  const chunkSize = 14;
  const overlap = 3;
  for (let start = 0; start < samples.length - 1; start += chunkSize - overlap) {
    const chunk = samples.slice(start, Math.min(samples.length, start + chunkSize));
    if (chunk.length < 2) continue;
    const pressurePoints = chunk.map(
      ({ point, at }) =>
        [point[0], point[1], clamp(1 - (now - at) / laserTrailDuration, 0.04, 1)] as [number, number, number],
    );
    const outline = getStroke(pressurePoints, {
      size: logicalSize,
      thinning: 0.08,
      smoothing: 0.9,
      streamline: 0.72,
      simulatePressure: false,
      last: start + chunk.length >= samples.length,
      start: { cap: true },
      end: { cap: true },
    });
    const laser = new LaserPointer({
      size: logicalSize * 0.32,
      streamline: 0.72,
      simplify: 0.04,
      simplifyPhase: "output",
      keepHead: true,
      sizeMapping: ({ runningLength, totalLength }) => clamp(runningLength / Math.max(totalLength, 1), 0.12, 1),
    });
    for (const point of pressurePoints) laser.addPoint(point);
    const newest = chunk.at(-1);
    segments.push({
      glow: laser.getStrokeOutline().map(([x, y]) => [x, y]),
      outline: outline.map(([x, y]) => [x, y]),
      opacity: newest ? clamp(1 - (now - newest.at) / laserTrailDuration, 0, 1) : 0,
    });
  }
  return { segments, shadowBlur: 1.5 / Math.max(cameraScale, 0.001) };
}

function loadImage(url: string) {
  const cached = imageCache.get(url);
  if (cached) return cached;
  const promise = new Promise<HTMLImageElement | null>((resolve) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => {
      imageCache.delete(url);
      resolve(null);
    };
    img.src = url;
  });
  if (imageCache.size >= 100) {
    const oldest = imageCache.keys().next().value;
    if (oldest) imageCache.delete(oldest);
  }
  imageCache.set(url, promise);
  return promise;
}

/** 导出时才以匿名 CORS 模式加载远端图片；普通显示不受 COS 跨域配置影响。 */
async function exportCanvasPng(board: Konva.Stage, camera: Camera, width: number): Promise<Blob> {
  const images = new Map<string, Promise<HTMLImageElement>>();
  const cleanImage = (src: string) => {
    const existing = images.get(src);
    if (existing) return existing;
    const pending = new Promise<HTMLImageElement>((resolve, reject) => {
      const image = new Image();
      image.crossOrigin = "anonymous";
      image.onload = () => resolve(image);
      image.onerror = () => reject(new DOMException("跨域素材无法读取", "SecurityError"));
      image.src = src;
    });
    images.set(src, pending);
    return pending;
  };
  const replaced = await Promise.all(
    board.find<Konva.Image>("Image").flatMap((node) => {
      const original = node.image();
      if (!node.isVisible() || !(original instanceof HTMLImageElement)) return [];
      const url = new URL(original.src, window.location.href);
      if (!["http:", "https:"].includes(url.protocol) || url.origin === window.location.origin) return [];
      return [cleanImage(original.src).then((safe) => ({ node, original, safe }))];
    }),
  );
  const overlays = board.find(".editor-overlay").filter((node) => node.visible());
  let canvas: HTMLCanvasElement;
  for (const { node, safe } of replaced) node.image(safe);
  for (const node of overlays) node.hide();
  try {
    canvas = board.toCanvas({
      x: camera.x,
      y: camera.y,
      width: width * camera.scale,
      height: logicalHeight * camera.scale,
      pixelRatio: Math.min(2, 4096 / Math.max(width, logicalHeight)) / camera.scale,
    });
  } finally {
    for (const { node, original } of replaced) node.image(original);
    for (const node of overlays) node.show();
    board.batchDraw();
  }
  return new Promise<Blob>((resolve, reject) => {
    canvas.toBlob((value) => (value ? resolve(value) : reject(new Error("PNG 编码失败"))), "image/png");
  });
}

function useImage(url?: string | null) {
  const [result, setResult] = useState<{ url: string; image: HTMLImageElement | null }>();
  useEffect(() => {
    if (!url) return;
    let active = true;
    void loadImage(url).then((image) => {
      if (active) setResult({ url, image });
    });
    return () => {
      active = false;
    };
  }, [url]);
  return result && result.url === url ? result.image : undefined;
}

type Props = {
  document: PositioningDocument;
  mapUrl?: string | null;
  mapAspect?: number | null;
  mapYards?: number | null;
  mapLoading?: boolean;
  characters: Record<string, PositioningCharacterView>;
  classes: PositioningClass[];
  canEdit: boolean;
  tool: Placement | null;
  brushSettings: BrushSettings;
  draggedTool: RefObject<Placement | null>;
  worldMarkers: PositioningBoard["worldMarkers"];
  selected: string | null;
  selectedIds: string[];
  hovered: string | null;
  onSelect: (id: string | null) => void;
  onBoxSelect: (ids: string[]) => void;
  onHover: (id: string | null) => void;
  onPlace: (
    tool: Placement,
    point: Point,
    path?: [number, number][],
    size?: { width: number; height: number; rotationDeg: number },
    brush?: BrushSettings,
  ) => void;
  onTransformPreview: (state: PositioningState, size?: TransformSettings) => void;
  onTransformSelectionPreview: (changes: Array<{ state: PositioningState; size?: TransformSettings }>) => void;
  onShapeSettings: (id: string, patch: Partial<PositioningEntity["settings"]>) => void;
  onGestureStart: () => void;
  onGestureCommit: () => void;
  onLabelChange: (id: string, label: string) => void;
  targetMode: TargetMode | null;
  onTargetPick: (id: string) => void;
  onContextMenu: (id: string | null) => void;
  exportImageRef?: RefObject<((copy: boolean) => void) | null>;
};

/** 客户端画布：拖动预览只写 Konva 节点，手势完成后才提交文档。 */
export default function PositioningCanvas({
  document,
  mapUrl,
  mapAspect,
  mapYards,
  mapLoading = false,
  characters,
  classes,
  canEdit,
  tool,
  brushSettings,
  draggedTool,
  worldMarkers,
  selected,
  selectedIds,
  hovered,
  onSelect,
  onBoxSelect,
  onHover,
  onPlace,
  onTransformPreview,
  onTransformSelectionPreview,
  onShapeSettings,
  onGestureStart,
  onGestureCommit,
  onLabelChange,
  targetMode,
  onTargetPick,
  onContextMenu,
  exportImageRef,
}: Props) {
  const host = useRef<HTMLElement>(null);
  const transformer = useRef<Konva.Transformer>(null);
  const stage = useRef<Konva.Stage>(null);
  const [move, setMove] = useState<(Point & { id: string }) | null>(null);
  const [transformingIds, setTransformingIds] = useState<Set<string>>(new Set());
  const transformBase = useRef(new Map<string, PositioningEntity["settings"]>());
  const traceOutline = useRef<Konva.Line>(null);
  const trace = useRef<Konva.Line>(null);
  const brush = useRef<{
    start: Point;
    points: [number, number][];
    placement: Placement;
    laserSamples?: LaserSample[];
    laserId?: number;
    laserColor?: string;
    laserWidth?: number;
  } | null>(null);
  const [drawing, setDrawing] = useState<{ placement: Placement; start: Point; end: Point } | null>(null);
  const [measurement, setMeasurement] = useState<{ start: Point; end: Point } | null>(null);
  const [laserStrokes, setLaserStrokes] = useState<LaserStroke[]>([]);
  const [activeLaser, setActiveLaser] = useState<LaserStroke | null>(null);
  const [laserNow, setLaserNow] = useState(0);
  const [selectionRect, setSelectionRect] = useState<{ start: Point; end: Point } | null>(null);
  const [editingText, setEditingText] = useState<TextEditState | null>(null);
  const textEditor = useRef<HTMLTextAreaElement>(null);
  const cancelTextEditing = useRef(false);
  const selectionStart = useRef<Point | null>(null);
  const [view, setView] = useState({ width: 1, height: 1 });
  const map = useImage(mapUrl);
  // 旧草稿可能保留了切换底图前的 aspect。渲染时以实际底图比例为准，避免底图在
  // 固定坐标画布中被 contain 成上下/左右大片空白；保存时后端仍会把 aspect 固化到文档。
  const canvasAspect = map
    ? map.naturalWidth / Math.max(1, map.naturalHeight)
    : (mapAspect ?? document.frames[0].aspect);
  const renderDocument =
    Math.abs(canvasAspect - document.frames[0].aspect) < 0.0001
      ? document
      : { ...document, frames: [{ ...document.frames[0], aspect: canvasAspect }] as PositioningDocument["frames"] };
  const width = canvasAspect * logicalHeight;
  const logical = { width, height: logicalHeight };
  // 底图不能裁切：战术坐标必须对应完整地图，比例不一致时保留背景空白区域。
  const mapRect = map ? containImageRect(width, logicalHeight, map.naturalWidth, map.naturalHeight) : null;
  const baseCamera = fitCamera(view, logical);
  const [camera, setCamera] = useState<Camera>(baseCamera);
  const pan = useRef<{ pointer: Point; camera: Camera } | null>(null);
  const spaceHeld = useRef(false);
  const selectedState = document.frames[0].states.find(({ entityId }) => entityId === selected);
  const selectedEntity = document.entities.find(({ id }) => id === selected);
  const scene = resolveScene(renderDocument, move);
  const lines = sceneConnections(scene, width);
  const resolvedStates = new Map(scene.map(({ state }) => [state.entityId, state]));
  const targetStates = new Map(document.frames[0].states.map((state) => [state.entityId, state]));
  const eligible = (id: string) => !targetMode || canPickTarget(targetMode, id, targetStates);
  const classColors = new Map(classes.map(({ id, color }) => [id, color]));
  const hoveredState = document.frames[0].states.find(({ entityId }) => entityId === hovered);
  const highlightedIds = new Set([...selectedIds, ...(hovered ? [hovered] : [])]);
  const handleHover = (id: string | null) => {
    onHover(id && eligible(id) ? id : null);
  };

  useEffect(() => {
    setCamera(baseCamera);
  }, [baseCamera.scale, baseCamera.x, baseCamera.y]);

  useEffect(() => {
    if (!editingText) return;
    const frame = requestAnimationFrame(() => {
      const editor = textEditor.current;
      if (!editor) return;
      editor.focus();
      if (editingText.selection.kind === "ALL") editor.select();
      else setTextCaretAtPoint(editor, editingText.selection.clientX, editingText.selection.clientY);
    });
    return () => cancelAnimationFrame(frame);
  }, [editingText?.id, editingText?.selection]);

  useEffect(() => {
    const down = (event: KeyboardEvent) => {
      const target = event.target;
      const inField =
        target instanceof HTMLElement &&
        (target.isContentEditable || target.closest("input, textarea, select, [role=dialog], [role=listbox]"));
      if (event.code === "Space" && !inField) {
        event.preventDefault();
        spaceHeld.current = true;
      }
    };
    const up = (event: KeyboardEvent) => {
      if (event.code === "Space") spaceHeld.current = false;
    };
    window.addEventListener("keydown", down);
    window.addEventListener("keyup", up);
    return () => {
      window.removeEventListener("keydown", down);
      window.removeEventListener("keyup", up);
    };
  }, []);

  const clampCamera = (next: Camera): Camera => {
    const clampAxis = (position: number, viewSize: number, logicalSize: number) => {
      const contentSize = logicalSize * next.scale;
      return contentSize <= viewSize ? (viewSize - contentSize) / 2 : clamp(position, viewSize - contentSize, 0);
    };
    return {
      ...next,
      x: next.scale <= baseCamera.scale + 0.0001 ? baseCamera.x : clampAxis(next.x, view.width, logical.width),
      y: next.scale <= baseCamera.scale + 0.0001 ? baseCamera.y : clampAxis(next.y, view.height, logical.height),
    };
  };

  const zoomAt = (screen: Point, direction: number) => {
    setCamera((current) => {
      const scale = clamp(current.scale * (direction > 0 ? 1.12 : 1 / 1.12), baseCamera.scale, baseCamera.scale * 4);
      const logicalPoint = screenToCanvas(screen, current);
      return clampCamera({
        scale,
        x: screen.x - logicalPoint.x * scale,
        y: screen.y - logicalPoint.y * scale,
      });
    });
  };

  function readSelectionTransformChanges(operation: "move" | "resize" | "rotate" = "resize") {
    return selectedIds.flatMap((id) => {
      const node = stage.current?.findOne(`#${id}`);
      const source = document.frames[0].states.find((state) => state.entityId === id);
      const entity = document.entities.find((entry) => entry.id === id);
      const original = transformBase.current.get(id) ?? entity?.settings;
      if (!node || !source || !entity || !original) return [];
      const point = normalizePoint(node.position(), logical);
      const size = transformedSettings(entity, original, node, operation);
      return [
        {
          state: {
            ...source,
            x: point.x,
            y: point.y,
            rotationDeg: source.facingId ? source.rotationDeg : node.rotation() % 360,
            pin: source.pin
              ? {
                  ...source.pin,
                  x: resolvedStates.get(source.pin.targetId)?.x ?? source.pin.x,
                  y: resolvedStates.get(source.pin.targetId)?.y ?? source.pin.y,
                }
              : undefined,
          },
          size,
        },
      ];
    });
  }

  useEffect(() => {
    if (!exportImageRef) return;
    exportImageRef.current = (copy) => {
      const board = stage.current;
      if (!board) return;
      if (mapUrl && !map) {
        toast.error("底图尚未加载完成，暂时无法导出");
        return;
      }
      if (copy && (!navigator.clipboard?.write || typeof ClipboardItem === "undefined")) {
        toast.error("当前浏览器不支持复制图片，请使用下载");
        return;
      }
      const blob = exportCanvasPng(board, camera, width);
      const fail = (error: unknown) =>
        toast.error(
          error instanceof DOMException && error.name === "SecurityError"
            ? "底图或图标未允许跨域导出，请在 COS 上配置网站来源的 CORS 规则"
            : "站位图导出失败",
        );
      if (copy) {
        // 在右键操作的用户手势内调用 Clipboard API，图片编码可异步完成。
        void navigator.clipboard
          .write([new ClipboardItem({ "image/png": blob })])
          .then(() => toast.success("已复制整张站位图"))
          .catch(async () => {
            try {
              await blob;
              toast.error("复制图片失败，请检查剪贴板权限或使用下载");
            } catch (error) {
              fail(error);
            }
          });
        return;
      }
      void blob
        .then((value) => {
          const url = URL.createObjectURL(value);
          const link = window.document.createElement("a");
          link.href = url;
          link.download = "站位图.png";
          link.click();
          window.setTimeout(() => URL.revokeObjectURL(url), 1000);
        })
        .catch(fail);
    };
    return () => {
      exportImageRef.current = null;
    };
  }, [exportImageRef, width, camera.x, camera.y, camera.scale, map, mapUrl]);

  useEffect(() => {
    const cursor = targetMode
      ? hoveredState
        ? "pointer"
        : "crosshair"
      : hoveredState && !hoveredState.locked && !hoveredState.hidden && !tool
        ? "move"
        : "";
    host.current?.style.setProperty("cursor", cursor);
    stage.current?.container().style.setProperty("cursor", cursor);
  }, [hoveredState, selectedIds.join("|"), tool, targetMode]);

  useEffect(() => {
    if (selectedIds.length <= 1 || !canEdit || tool || targetMode) {
      stage.current?.container().style.removeProperty("cursor");
    }
  }, [selectedIds.length, canEdit, tool, targetMode]);

  useEffect(() => {
    if (!host.current) return;
    const observer = new ResizeObserver(([entry]) => {
      if (entry) setView({ width: entry.contentRect.width, height: entry.contentRect.height });
    });
    observer.observe(host.current);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    const tr = transformer.current;
    if (!tr) return;
    if (transformingIds.size > 0) return;
    const nodes =
      canEdit && !tool && !targetMode && !editingText
        ? selectedIds.flatMap((id) => {
            const state = document.frames[0].states.find((entry) => entry.entityId === id);
            const entity = document.entities.find((entry) => entry.id === id);
            if (
              !state ||
              state.locked ||
              entity?.kind === "CONE" ||
              (selectedIds.length === 1 && entity?.kind === "PATH")
            )
              return [];
            const node = stage.current?.findOne(`#${id}`);
            return node ? [node] : [];
          })
        : [];
    tr.nodes(nodes);
    tr.forceUpdate();
    tr.getLayer()?.batchDraw();
  }, [
    document,
    transformingIds.size,
    selectedIds.join("|"),
    canEdit,
    tool,
    targetMode,
    selected,
    selectedState?.locked,
    selectedEntity?.id,
    editingText?.id,
  ]);

  useEffect(() => {
    if (!activeLaser && !laserStrokes.length) return;
    let frame = 0;
    const tick = (now: number) => {
      setLaserNow(now);
      if (!activeLaser) {
        setLaserStrokes((strokes) => {
          const live = strokes.filter((stroke) => {
            const newest = stroke.samples.at(-1);
            return newest !== undefined && now - newest.at < laserTrailDuration;
          });
          return live.length === strokes.length ? strokes : live;
        });
      }
      frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [activeLaser?.id, laserStrokes.length]);

  const inside = (p: Point) => p.x >= 0 && p.y >= 0 && p.x <= width && p.y <= logicalHeight;
  const pointer = () => stage.current?.getPointerPosition();
  const endGesture = () => {
    const stroke = brush.current;
    brush.current = null;
    setDrawing(null);
    traceOutline.current?.visible(false);
    trace.current?.visible(false);
    if (!canEdit || !stroke) return;
    const endpoint = stroke.points.at(-1) ?? [0, 0];
    const dx = endpoint[0];
    const dy = endpoint[1];
    const distance = Math.hypot(dx, dy);
    if (stroke.placement.kind === "MEASURE") {
      if (distance >= 8) {
        setMeasurement({
          start: stroke.start,
          end: { x: stroke.start.x + dx, y: stroke.start.y + dy },
        });
      }
      return;
    }
    if (stroke.placement.kind === "FADE_PEN") {
      setActiveLaser(null);
      const samples = stroke.laserSamples ?? [];
      if (samples.length >= 2) {
        setLaserStrokes((strokes) => [
          ...strokes.slice(-7),
          {
            id: performance.now(),
            start: stroke.start,
            samples,
            color: stroke.laserColor ?? brushSettings.color,
            width: stroke.laserWidth ?? brushSettings.strokeWidth,
          },
        ]);
      }
      return;
    }
    if (stroke.placement.kind === "PEN") {
      if (stroke.points.length > 1)
        onPlace(stroke.placement, normalizePoint(stroke.start, logical), stroke.points, undefined, brushSettings);
      return;
    }
    if (stroke.placement.kind === "TEXT") {
      onPlace(stroke.placement, normalizePoint(stroke.start, logical));
      return;
    }
    if (distance < 8) return;
    if (
      stroke.placement.kind === "CIRCLE" ||
      stroke.placement.kind === "RECTANGLE" ||
      stroke.placement.kind === "TRIANGLE"
    ) {
      const width = clamp(Math.abs(dx), 20, 4000);
      const height = clamp(Math.abs(dy), 20, 4000);
      const center = { x: stroke.start.x + dx / 2, y: stroke.start.y + dy / 2 };
      onPlace(stroke.placement, normalizePoint(center, logical), undefined, { width, height, rotationDeg: 0 });
      return;
    }
    if (stroke.placement.kind === "CONE") {
      const rotationDeg = (Math.atan2(dy, dx) * 180) / Math.PI + 90;
      onPlace(stroke.placement, normalizePoint(stroke.start, logical), undefined, {
        width: clamp(distance, 20, 4000),
        height: clamp(distance, 20, 4000),
        rotationDeg,
      });
      return;
    }
    if (stroke.points.length >= 2) onPlace(stroke.placement, normalizePoint(stroke.start, logical), stroke.points);
  };

  return (
    <div className="relative min-h-0 min-w-0 flex-1 bg-slate-950">
      {targetMode && <WorkspaceMessage>{targetGuide[targetMode.kind]} · 按 Esc 取消</WorkspaceMessage>}
      <section
        ref={host}
        role="application"
        aria-label="站位画布"
        className={
          tool
            ? "absolute inset-0 cursor-crosshair touch-none outline-none"
            : "absolute inset-0 touch-none outline-none"
        }
        onMouseLeave={() => handleHover(null)}
        onContextMenuCapture={(event) => {
          const rect = event.currentTarget.getBoundingClientRect();
          const hit = stage.current?.getIntersection({ x: event.clientX - rect.left, y: event.clientY - rect.top });
          let node: Konva.Node | null | undefined = hit;
          let id: string | null = null;
          const ids = new Set(document.entities.map(({ id }) => id));
          while (node && node !== stage.current) {
            if (node.id() && ids.has(node.id())) {
              id = node.id();
              break;
            }
            node = node.getParent();
          }
          onContextMenu(id);
        }}
        onDragOver={(event) => {
          if (canEdit && draggedTool.current) event.preventDefault();
        }}
        onDrop={(event) => {
          const asset = draggedTool.current;
          if (!canEdit || targetMode || !asset) return;
          event.preventDefault();
          const box = event.currentTarget.getBoundingClientRect();
          const point = screenToCanvas({ x: event.clientX - box.left, y: event.clientY - box.top }, camera);
          if (inside(point)) onPlace(asset, normalizePoint(point, logical));
        }}
        onWheel={(event) => {
          if (!event.ctrlKey) return;
          event.preventDefault();
          const box = event.currentTarget.getBoundingClientRect();
          zoomAt({ x: event.clientX - box.left, y: event.clientY - box.top }, event.deltaY < 0 ? 1 : -1);
        }}
      >
        <Stage
          ref={stage}
          width={view.width}
          height={view.height}
          onPointerDown={(event) => {
            const p = pointer();
            if (!p) return;
            if (event.evt.button === 1 || spaceHeld.current) {
              pan.current = { pointer: p, camera };
              return;
            }
            if (event.evt.button !== 0) return;
            if (targetMode) return;
            const logicalPoint = screenToCanvas(p, camera);
            setMeasurement(null);
            if (tool && canEdit && inside(logicalPoint)) {
              const now = performance.now();
              setLaserNow(now);
              const pressure = Math.max(event.evt.pressure, 0.25);
              const laserSamples =
                tool.kind === "FADE_PEN"
                  ? [{ point: [0, 0, pressure] as [number, number, number], at: now }]
                  : undefined;
              brush.current = {
                start: logicalPoint,
                points: [[0, 0]],
                placement: tool,
                laserSamples,
                laserId: tool.kind === "FADE_PEN" ? now : undefined,
                laserColor: tool.kind === "FADE_PEN" ? brushSettings.color : undefined,
                laserWidth: tool.kind === "FADE_PEN" ? brushSettings.strokeWidth : undefined,
              };
              if (tool.kind === "FADE_PEN") {
                setActiveLaser({
                  id: now,
                  start: logicalPoint,
                  samples: laserSamples ?? [],
                  color: brushSettings.color,
                  width: brushSettings.strokeWidth,
                });
                setDrawing(null);
              } else {
                setDrawing({ placement: tool, start: logicalPoint, end: logicalPoint });
              }
              if (tool.kind === "TEXT") endGesture();
            } else if (event.target === stage.current && !tool) {
              selectionStart.current = logicalPoint;
              setSelectionRect({ start: logicalPoint, end: logicalPoint });
            }
          }}
          onPointerMove={(event) => {
            const p = pointer();
            if (!p) return;
            if (pan.current) {
              const dx = p.x - pan.current.pointer.x;
              const dy = p.y - pan.current.pointer.y;
              setCamera(
                clampCamera({
                  ...pan.current.camera,
                  x: pan.current.camera.x + dx,
                  y: pan.current.camera.y + dy,
                }),
              );
              return;
            }
            const active = brush.current;
            const point = screenToCanvas(p, camera);
            if (!active && selectionStart.current) {
              setSelectionRect({ start: selectionStart.current, end: point });
              return;
            }
            if (!active) return;
            const last = active.points.at(-1);
            const next: [number, number] = [
              clamp(clamp(point.x, 0, width) - active.start.x, -4000, 4000),
              clamp(clamp(point.y, 0, logicalHeight) - active.start.y, -4000, 4000),
            ];
            if (active.placement.kind === "FADE_PEN") {
              const now = performance.now();
              setLaserNow(now);
              const samples = appendLaserSample(
                active.laserSamples ?? [],
                [next[0], next[1], Math.max(event.evt.pressure, 0.25)],
                now,
              );
              active.laserSamples = samples;
              setActiveLaser({
                id: active.laserId ?? now,
                start: active.start,
                samples,
                color: active.laserColor ?? brushSettings.color,
                width: active.laserWidth ?? brushSettings.strokeWidth,
              });
              return;
            }
            setDrawing({ placement: active.placement, start: active.start, end: point });
            if (active.placement.kind !== "PEN") active.points[1] = next;
            else if (!last || Math.hypot(next[0] - last[0], next[1] - last[1]) >= 5) {
              if (active.points.length < 360) active.points.push(next);
              else active.points[359] = next;
            }
            trace.current?.position(active.start);
            trace.current?.points(active.points.flat());
            trace.current?.visible(["PEN", "ARROW", "LINE"].includes(active.placement.kind));
            traceOutline.current?.position(active.start);
            traceOutline.current?.points(active.points.flat());
            traceOutline.current?.visible(active.placement.kind === "ARROW" || active.placement.kind === "LINE");
          }}
          onPointerUp={() => {
            if (pan.current) {
              pan.current = null;
              return;
            }
            if (brush.current) {
              endGesture();
              return;
            }
            const start = selectionStart.current;
            const p = pointer();
            const end = p ? screenToCanvas(p, camera) : selectionRect?.end;
            selectionStart.current = null;
            setSelectionRect(null);
            if (!start || !end) return;
            const minX = Math.min(start.x, end.x);
            const maxX = Math.max(start.x, end.x);
            const minY = Math.min(start.y, end.y);
            const maxY = Math.max(start.y, end.y);
            if (Math.hypot(maxX - minX, maxY - minY) * camera.scale < 4) {
              onSelect(null);
              return;
            }
            const ids = document.frames[0].states.flatMap((state) => {
              if (state.hidden || state.locked) return [];
              const node = stage.current?.findOne(`#${state.entityId}`);
              if (!node) return [];
              const box = node.getClientRect({ skipShadow: true });
              const a = screenToCanvas(box, camera);
              const b = screenToCanvas({ x: box.x + box.width, y: box.y + box.height }, camera);
              return a.x <= maxX && b.x >= minX && a.y <= maxY && b.y >= minY ? [state.entityId] : [];
            });
            onBoxSelect(ids);
          }}
          onPointerLeave={() => {
            endGesture();
            selectionStart.current = null;
            setSelectionRect(null);
          }}
          onPointerCancel={() => {
            pan.current = null;
            brush.current = null;
            selectionStart.current = null;
            setSelectionRect(null);
            setDrawing(null);
            setActiveLaser(null);
            traceOutline.current?.visible(false);
            trace.current?.visible(false);
          }}
        >
          <Layer listening={false}>
            <Group {...cameraProps(camera)} clipX={0} clipY={0} clipWidth={width} clipHeight={logicalHeight}>
              <Rect width={width} height={logicalHeight} fill="#111827" />
              {map && mapRect ? (
                <CanvasImage
                  image={map}
                  x={mapRect.x}
                  y={mapRect.y}
                  width={mapRect.width}
                  height={mapRect.height}
                  listening={false}
                />
              ) : null}
              {!map ? (
                <>
                  {Array.from({ length: Math.floor(width / 50) }, (_, index) => (
                    <Line
                      key={`x${index}`}
                      points={[index * 50, 0, index * 50, logicalHeight]}
                      stroke="#273448"
                      strokeWidth={1}
                    />
                  ))}
                  {Array.from({ length: 20 }, (_, index) => (
                    <Line
                      key={`y${index}`}
                      points={[0, index * 50, width, index * 50]}
                      stroke="#273448"
                      strokeWidth={1}
                    />
                  ))}
                </>
              ) : null}
            </Group>
          </Layer>
          <Layer listening={!tool}>
            <Group {...cameraProps(camera)}>
              {lines.map(({ key, from, to, dash, color, opacity, width }) => (
                <Line
                  key={key}
                  points={[from.x, from.y, to.x, to.y]}
                  stroke={color ?? "#7dd3fc"}
                  opacity={opacity ?? 1}
                  strokeWidth={width ?? 3}
                  dash={dashArray(dash)}
                  lineCap="round"
                  listening={false}
                />
              ))}
              {scene
                .filter(({ state }) => !state.hidden)
                .map(({ entity, state, source }) =>
                  (() => {
                    const baseSettings = transformingIds.has(entity.id)
                      ? transformBase.current.get(entity.id)
                      : undefined;
                    const renderEntity = baseSettings
                      ? ({ ...entity, settings: baseSettings } as PositioningEntity)
                      : entity;
                    return (
                      <EntityNode
                        key={entity.id}
                        entity={renderEntity}
                        state={state}
                        editingText={editingText?.id === entity.id}
                        character={characters[entity.id]}
                        classColor={entity.kind === "CLASS" ? classColors.get(entity.classId) : undefined}
                        worldMarkers={worldMarkers}
                        x={state.x * width}
                        y={state.y * logicalHeight}
                        hovered={hovered === entity.id}
                        selected={selectedIds.includes(entity.id)}
                        multiSelected={selectedIds.length > 1}
                        highlighted={
                          highlightedIds.has(entity.id) &&
                          !tool &&
                          !state.locked &&
                          (selectedIds.includes(entity.id) || eligible(entity.id))
                        }
                        draggable={canEdit && !state.locked && !tool && !targetMode}
                        onSelect={onSelect}
                        targetMode={targetMode}
                        onTargetPick={onTargetPick}
                        onHover={handleHover}
                        onEditLabel={
                          canEdit
                            ? (id, selection) => {
                                const textState = document.frames[0].states.find((entry) => entry.entityId === id);
                                if (textState) setEditingText({ id, value: textState.label, selection });
                              }
                            : () => undefined
                        }
                        onMove={(node) => {
                          const p = normalizePoint(node.position(), logical);
                          setMove({ ...p, id: entity.id });
                        }}
                        multiTransform={selectedIds.length > 1}
                        onTransformStart={() => {
                          if (selectedIds.length > 1) return;
                          transformBase.current.set(entity.id, entity.settings);
                          setTransformingIds(new Set([entity.id]));
                          onGestureStart();
                        }}
                        onCommit={(node, operation) => {
                          if (selectedIds.length > 1) return;
                          const p = normalizePoint(node.position(), logical);
                          const original = transformBase.current.get(entity.id) ?? entity.settings;
                          const size = transformedSettings(entity, original, node, operation);
                          node.scale({ x: 1, y: 1 });
                          node.position(
                            operation === "rotate"
                              ? { x: state.x * width, y: state.y * logicalHeight }
                              : { x: p.x * width, y: p.y * logicalHeight },
                          );
                          setMove(null);
                          onTransformPreview(
                            {
                              ...source,
                              x: operation === "rotate" ? source.x : p.x,
                              y: operation === "rotate" ? source.y : p.y,
                              pin:
                                source.pin && operation !== "rotate"
                                  ? {
                                      ...source.pin,
                                      x: resolvedStates.get(source.pin.targetId)?.x ?? source.pin.x,
                                      y: resolvedStates.get(source.pin.targetId)?.y ?? source.pin.y,
                                    }
                                  : source.pin,
                              rotationDeg: source.facingId ? source.rotationDeg : node.rotation() % 360,
                            },
                            size,
                          );
                          transformBase.current.delete(entity.id);
                          setTransformingIds(new Set());
                          onGestureCommit();
                        }}
                        onPreview={(node, operation) => {
                          if (selectedIds.length > 1) return;
                          const p = normalizePoint(node.position(), logical);
                          if (!transformBase.current.has(entity.id))
                            transformBase.current.set(entity.id, entity.settings);
                          const original = transformBase.current.get(entity.id) ?? entity.settings;
                          const size = transformedSettings(entity, original, node, operation);
                          onTransformPreview(
                            {
                              ...source,
                              x: operation === "rotate" ? source.x : p.x,
                              y: operation === "rotate" ? source.y : p.y,
                              rotationDeg: source.facingId ? source.rotationDeg : node.rotation() % 360,
                            },
                            size,
                          );
                        }}
                      />
                    );
                  })(),
                )}
            </Group>
          </Layer>
          <Layer name="editor-overlay" listening={!tool && canEdit && !targetMode}>
            <Group {...cameraProps(camera)}>
              <Line
                ref={traceOutline}
                visible={false}
                listening={false}
                stroke="#000000"
                strokeWidth={5}
                lineCap="round"
                lineJoin="round"
              />
              <Line
                ref={trace}
                visible={false}
                listening={false}
                stroke={tool?.kind === "PEN" ? brushSettings.color : "#ffffff"}
                strokeWidth={tool?.kind === "PEN" ? brushSettings.strokeWidth : 3}
                dash={tool?.kind === "PEN" ? dashArray(brushSettings.dash) : undefined}
                lineCap="round"
              />
              {[...laserStrokes, ...(activeLaser ? [activeLaser] : [])].map((stroke) => {
                const visual = laserVisual(stroke, laserNow, camera.scale);
                if (!visual) return null;
                return (
                  <Group key={stroke.id} x={stroke.start.x} y={stroke.start.y}>
                    {visual.segments.map((segment, index) => (
                      <Group key={`${stroke.id}-${index}`} listening={false} opacity={segment.opacity}>
                        {segment.glow.length >= 3 ? (
                          <Line
                            points={segment.glow.flat()}
                            closed
                            listening={false}
                            fill={stroke.color}
                            opacity={0.16}
                            shadowColor={stroke.color}
                            shadowBlur={visual.shadowBlur}
                          />
                        ) : null}
                        {segment.outline.length >= 3 ? (
                          <Line
                            points={segment.outline.flat()}
                            closed
                            listening={false}
                            fill={stroke.color}
                            lineJoin="round"
                          />
                        ) : null}
                      </Group>
                    ))}
                  </Group>
                );
              })}
            </Group>
            <Transformer
              ref={transformer}
              visible={!(selectedIds.length === 1 && selectedEntity?.kind === "PATH")}
              padding={selectedIds.length === 1 && selectedEntity?.kind === "TEXT" ? 6 : 0}
              resizeEnabled={
                selectedIds.length > 0 &&
                selectedIds.every((id) => {
                  const entity = document.entities.find((entry) => entry.id === id);
                  return !!entity && (("width" in entity.settings && entity.kind !== "CONE") || entity.kind === "TEXT");
                })
              }
              rotateEnabled={
                selectedIds.length > 1 ||
                (selectedIds.length === 1 &&
                  selectedIds.every((id) => {
                    const state = document.frames[0].states.find((entry) => entry.entityId === id);
                    const entity = document.entities.find((entry) => entry.id === id);
                    return (
                      !state?.facingId &&
                      entity?.kind !== "CIRCLE" &&
                      entity?.kind !== "CONE" &&
                      entity?.kind !== "PATH"
                    );
                  }))
              }
              keepRatio={
                selectedIds.length > 1
                  ? false
                  : selectedIds.some(
                      (id) => document.entities.find((entity) => entity.id === id)?.kind === "CREATURE",
                    ) ||
                    selectedIds.every(
                      (id) => document.frames[0].states.find((state) => state.entityId === id)?.keepAspect ?? true,
                    )
              }
              borderStroke="#6E6DD9"
              borderStrokeWidth={1}
              anchorStroke="#6E6DD9"
              anchorFill="#ffffff"
              anchorSize={14}
              enabledAnchors={
                selectedIds.length > 1 ||
                (selectedIds.length === 1 &&
                  selectedEntity &&
                  ["CIRCLE", "RECTANGLE", "TRIANGLE", "CONE"].includes(selectedEntity.kind))
                  ? [
                      "top-left",
                      "top-center",
                      "top-right",
                      "middle-left",
                      "middle-right",
                      "bottom-left",
                      "bottom-center",
                      "bottom-right",
                    ]
                  : ["top-left", "top-right", "bottom-left", "bottom-right"]
              }
              flipEnabled={false}
              useSingleNodeRotation={selectedIds.length === 1}
              draggable={canEdit && selectedIds.length > 1}
              shouldOverdrawWholeArea={selectedIds.length > 1}
              onMouseEnter={() => {
                if (selectedIds.length > 1) stage.current?.container().style.setProperty("cursor", "move");
              }}
              onMouseLeave={() => {
                stage.current?.container().style.removeProperty("cursor");
                host.current?.style.removeProperty("cursor");
              }}
              onTransformStart={() => {
                if (selectedIds.length <= 1) return;
                transformBase.current = new Map(
                  selectedIds.flatMap((id) => {
                    const entity = document.entities.find((entry) => entry.id === id);
                    return entity ? [[id, entity.settings] as const] : [];
                  }),
                );
                setTransformingIds(new Set(selectedIds));
                onGestureStart();
              }}
              onTransform={() => {
                if (selectedIds.length <= 1) return;
                const operation = transformer.current?.getActiveAnchor() === "rotater" ? "rotate" : "resize";
                onTransformSelectionPreview(readSelectionTransformChanges(operation));
              }}
              onDragStart={() => {
                if (selectedIds.length <= 1) return;
                transformBase.current = new Map(
                  selectedIds.flatMap((id) => {
                    const entity = document.entities.find((entry) => entry.id === id);
                    return entity ? [[id, entity.settings] as const] : [];
                  }),
                );
                setTransformingIds(new Set(selectedIds));
                onGestureStart();
              }}
              onDragMove={() => {
                if (selectedIds.length <= 1) return;
                onTransformSelectionPreview(readSelectionTransformChanges("move"));
              }}
              onDragEnd={() => {
                if (selectedIds.length <= 1) return;
                onTransformSelectionPreview(readSelectionTransformChanges("move"));
                transformBase.current.clear();
                setTransformingIds(new Set());
                onGestureCommit();
              }}
              onTransformEnd={() => {
                if (selectedIds.length <= 1) return;
                const operation = transformer.current?.getActiveAnchor() === "rotater" ? "rotate" : "resize";
                const changes = readSelectionTransformChanges(operation);
                for (const id of selectedIds) {
                  const node = stage.current?.findOne(`#${id}`);
                  node?.scale({ x: 1, y: 1 });
                }
                onTransformSelectionPreview(changes);
                transformBase.current.clear();
                setTransformingIds(new Set());
                onGestureCommit();
              }}
            />
            {selectedEntity && selectedState && (selectedEntity.kind === "CIRCLE" || selectedEntity.kind === "CONE") ? (
              <Group {...cameraProps(camera)} listening={!targetMode}>
                <ShapeHandles
                  entity={selectedEntity}
                  state={selectedState}
                  x={selectedState.x * width}
                  y={selectedState.y * logicalHeight}
                  onChange={(patch) => onShapeSettings(selectedEntity.id, patch)}
                  onStateChange={(patch) => onTransformPreview({ ...selectedState, ...patch })}
                  onGestureStart={onGestureStart}
                  onGestureCommit={onGestureCommit}
                />
              </Group>
            ) : null}
            {selectedEntity?.kind === "PATH" && selectedState && selectedIds.length === 1 ? (
              <Group {...cameraProps(camera)} listening={!targetMode}>
                <PathEndpointHandles
                  points={selectedEntity.settings.points}
                  x={selectedState.x * width}
                  y={selectedState.y * logicalHeight}
                  rotation={selectedState.rotationDeg}
                  onChange={(points) => onShapeSettings(selectedEntity.id, { points })}
                  onGestureStart={onGestureStart}
                  onGestureCommit={onGestureCommit}
                />
              </Group>
            ) : null}
          </Layer>
          {drawing &&
          (drawing.placement.kind === "CIRCLE" ||
            drawing.placement.kind === "RECTANGLE" ||
            drawing.placement.kind === "TRIANGLE") ? (
            <Layer name="editor-overlay" listening={false}>
              <Group {...cameraProps(camera)}>
                {drawing.placement.kind === "CIRCLE" ? (
                  <Ellipse
                    x={(drawing.start.x + drawing.end.x) / 2}
                    y={(drawing.start.y + drawing.end.y) / 2}
                    radiusX={Math.max(1, Math.abs(drawing.end.x - drawing.start.x) / 2)}
                    radiusY={Math.max(1, Math.abs(drawing.end.y - drawing.start.y) / 2)}
                    fill="#ffffff"
                    opacity={0.75}
                  />
                ) : (
                  <>
                    <Path
                      data={
                        drawing.placement.kind === "TRIANGLE"
                          ? [
                              "M",
                              (drawing.start.x + drawing.end.x) / 2,
                              Math.min(drawing.start.y, drawing.end.y),
                              "L",
                              Math.max(drawing.start.x, drawing.end.x),
                              Math.max(drawing.start.y, drawing.end.y),
                              "L",
                              Math.min(drawing.start.x, drawing.end.x),
                              Math.max(drawing.start.y, drawing.end.y),
                              "Z",
                            ].join(" ")
                          : undefined
                      }
                      visible={drawing.placement.kind === "TRIANGLE"}
                      fill="#ffffff"
                      opacity={0.75}
                    />
                    <Rect
                      visible={drawing.placement.kind !== "TRIANGLE"}
                      x={Math.min(drawing.start.x, drawing.end.x)}
                      y={Math.min(drawing.start.y, drawing.end.y)}
                      width={Math.max(1, Math.abs(drawing.end.x - drawing.start.x))}
                      height={Math.max(1, Math.abs(drawing.end.y - drawing.start.y))}
                      fill="#ffffff"
                      opacity={0.75}
                    />
                  </>
                )}
              </Group>
            </Layer>
          ) : null}
          {drawing && drawing.placement.kind === "CONE" ? (
            <Layer name="editor-overlay" listening={false}>
              <Group {...cameraProps(camera)}>
                <Group
                  x={drawing.start.x}
                  y={drawing.start.y}
                  rotation={
                    (Math.atan2(drawing.end.y - drawing.start.y, drawing.end.x - drawing.start.x) * 180) / Math.PI + 90
                  }
                >
                  <Path
                    data={conePreviewPath(
                      Math.max(1, Math.hypot(drawing.end.x - drawing.start.x, drawing.end.y - drawing.start.y)),
                    )}
                    fill="#ffffff"
                    opacity={0.75}
                  />
                </Group>
              </Group>
            </Layer>
          ) : null}
          {drawing?.placement.kind === "MEASURE" || measurement ? (
            <Layer name="editor-overlay" listening={false}>
              <Group {...cameraProps(camera)}>
                {(() => {
                  const start = drawing?.placement.kind === "MEASURE" ? drawing.start : measurement?.start;
                  const end = drawing?.placement.kind === "MEASURE" ? drawing.end : measurement?.end;
                  if (!start || !end) return null;
                  const dx = end.x - start.x;
                  const dy = end.y - start.y;
                  const logicalDistance = Math.hypot(dx, dy);
                  const verticalYards = mapYards ?? null;
                  const horizontalYards = verticalYards === null ? null : verticalYards * document.frames[0].aspect;
                  const distance =
                    verticalYards === null || horizontalYards === null
                      ? null
                      : Math.hypot((dx / width) * horizontalYards, (dy / logicalHeight) * verticalYards);
                  const label = distance === null ? "未校准" : `${distance.toFixed(1)} 码`;
                  const centerX = (start.x + end.x) / 2;
                  const centerY = (start.y + end.y) / 2;
                  return (
                    <>
                      <Line
                        points={[start.x, start.y, end.x, end.y]}
                        stroke="#fbbf24"
                        strokeWidth={4}
                        dash={[12, 8]}
                        lineCap="round"
                      />
                      {logicalDistance >= 8 ? (
                        <Text
                          x={centerX - 70}
                          y={centerY - 28}
                          width={140}
                          text={label}
                          align="center"
                          fill="#fef3c7"
                          fontSize={24}
                          fontStyle="bold"
                          shadowColor="#111827"
                          shadowBlur={4}
                          shadowOpacity={0.9}
                        />
                      ) : null}
                    </>
                  );
                })()}
              </Group>
            </Layer>
          ) : null}
          {selectionRect ? (
            <Layer name="editor-overlay" listening={false}>
              <Group {...cameraProps(camera)}>
                <Rect
                  x={Math.min(selectionRect.start.x, selectionRect.end.x)}
                  y={Math.min(selectionRect.start.y, selectionRect.end.y)}
                  width={Math.abs(selectionRect.end.x - selectionRect.start.x)}
                  height={Math.abs(selectionRect.end.y - selectionRect.start.y)}
                  fill="rgba(56,189,248,0.08)"
                  stroke="#7dd3fc"
                  strokeWidth={1}
                  strokeScaleEnabled={false}
                  dash={[6, 4]}
                />
              </Group>
            </Layer>
          ) : null}
        </Stage>
        <CreatureAnimationOverlay scene={scene} camera={camera} width={width} />
        {editingText &&
          (() => {
            const textState = document.frames[0].states.find(({ entityId }) => entityId === editingText.id);
            const textEntity = document.entities.find(({ id }) => id === editingText.id);
            if (!textState || !textEntity || textEntity.kind !== "TEXT") return null;
            const textStyle = labelLayout(textEntity, textState);
            const metrics = measureTextLayout(editingText.value, textStyle.fontFamily, textStyle.size);
            const paddingX = 8;
            const paddingY = 6;
            const editorWidth = Math.max(textStyle.size * 2, metrics.width + paddingX * 2) * camera.scale;
            const editorHeight = (metrics.height + paddingY * 2) * camera.scale;
            const angle = (textState.rotationDeg * Math.PI) / 180;
            const anchorX = textStyle.x * Math.cos(angle) - textStyle.y * Math.sin(angle);
            const anchorY = textStyle.x * Math.sin(angle) + textStyle.y * Math.cos(angle);
            const pivotX = textState.x * width * camera.scale + camera.x;
            const pivotY = textState.y * logicalHeight * camera.scale + camera.y;
            const left =
              pivotX +
              anchorX * camera.scale -
              (textStyle.align === "CENTER" ? editorWidth / 2 : textStyle.align === "RIGHT" ? editorWidth : 0);
            const top =
              pivotY +
              anchorY * camera.scale -
              (textStyle.vertical === "MIDDLE" ? editorHeight / 2 : textStyle.vertical === "BOTTOM" ? editorHeight : 0);
            return (
              <textarea
                ref={textEditor}
                value={editingText.value}
                aria-label="编辑文字"
                wrap="off"
                spellCheck={false}
                onChange={(event) =>
                  setEditingText((current) => (current ? { ...current, value: event.target.value } : current))
                }
                onBlur={() => {
                  if (!cancelTextEditing.current) onLabelChange(editingText.id, editingText.value);
                  cancelTextEditing.current = false;
                  setEditingText(null);
                }}
                onKeyDown={(event) => {
                  if (event.key === "Escape") {
                    cancelTextEditing.current = true;
                    setEditingText(null);
                  }
                  if (event.key === "Enter" && (event.ctrlKey || event.metaKey)) event.currentTarget.blur();
                }}
                className="absolute z-20 resize-none overflow-hidden border-0 bg-transparent outline-none selection:bg-sky-400/30"
                style={{
                  left,
                  top,
                  width: editorWidth,
                  height: editorHeight,
                  fontFamily: textStyle.fontFamily,
                  fontSize: textStyle.size * camera.scale,
                  lineHeight: 1.25,
                  color: textStyle.color,
                  textAlign: textStyle.align.toLowerCase() as "left" | "center" | "right",
                  transform: `rotate(${textState.rotationDeg}deg)`,
                  transformOrigin: `${pivotX - left}px ${pivotY - top}px`,
                  whiteSpace: "pre",
                  padding: `${paddingY * camera.scale}px ${paddingX * camera.scale}px`,
                  boxSizing: "border-box",
                  border: "1px solid rgba(110, 109, 217, 0.75)",
                  caretColor: textStyle.color,
                }}
              />
            );
          })()}
      </section>
      {mapUrl && map === null ? (
        <p role="status" className="absolute top-3 left-3 rounded bg-slate-900 px-2 py-1 text-xs text-white">
          底图加载失败，仍可使用网格
        </p>
      ) : null}
      {mapLoading || (mapUrl && map === undefined) ? (
        <div
          className="absolute inset-0 z-30 grid place-items-center bg-slate-950"
          role="status"
          aria-label="加载站位底图"
        >
          <Spinner className="text-white" />
        </div>
      ) : null}
    </div>
  );
}

function cameraProps({ x, y, scale }: Camera) {
  return { x, y, scaleX: scale, scaleY: scale };
}

function transformedSettings(
  entity: PositioningEntity,
  original: PositioningEntity["settings"],
  node: Konva.Node,
  operation: "move" | "resize" | "rotate",
): TransformSettings | undefined {
  if (operation !== "resize") return undefined;
  if (entity.kind === "TEXT") {
    const fontSize = "fontSize" in original ? original.fontSize : entity.settings.fontSize;
    return { fontSize: clamp(fontSize * ((Math.abs(node.scaleX()) + Math.abs(node.scaleY())) / 2), 8, 200) };
  }
  if (!("width" in original)) return undefined;
  const size = {
    width: clamp(original.width * Math.abs(node.scaleX()), 4, 4000),
    height: clamp(original.height * Math.abs(node.scaleY()), 4, 4000),
  };
  if (entity.kind === "CREATURE") size.height = size.width;
  return size;
}

function measureTextLayout(text: string, fontFamily: string, fontSize: number) {
  const lines = text.split("\n");
  const context = typeof document === "undefined" ? null : document.createElement("canvas").getContext("2d");
  if (context) context.font = `${fontSize}px ${fontFamily}`;
  const widths = lines.map((line) =>
    context ? context.measureText(line || " ").width : Math.max(1, line.length) * fontSize,
  );
  return {
    width: Math.max(1, ...widths),
    height: Math.max(1, lines.length) * fontSize * 1.25,
    lineWidths: widths,
    lines,
  };
}

function setTextCaretAtPoint(editor: HTMLTextAreaElement, clientX: number, clientY: number) {
  const position = document.caretPositionFromPoint?.(clientX, clientY);
  if (position && (position.offsetNode === editor || editor.contains(position.offsetNode))) {
    const index = Math.min(editor.value.length, position.offset);
    editor.setSelectionRange(index, index);
    return;
  }
  const range = document.caretRangeFromPoint?.(clientX, clientY);
  if (range && (range.startContainer === editor || editor.contains(range.startContainer))) {
    const index = Math.min(editor.value.length, range.startOffset);
    editor.setSelectionRange(index, index);
    return;
  }

  const metrics = measureTextLayout(
    editor.value,
    getComputedStyle(editor).fontFamily,
    Number.parseFloat(getComputedStyle(editor).fontSize),
  );
  const bounds = editor.getBoundingClientRect();
  const lineHeight =
    Number.parseFloat(getComputedStyle(editor).lineHeight) ||
    Number.parseFloat(getComputedStyle(editor).fontSize) * 1.25;
  const lineIndex = clamp(Math.floor((clientY - bounds.top) / lineHeight), 0, metrics.lines.length - 1);
  const line = metrics.lines[lineIndex] ?? "";
  const prefix = editor.value
    .split("\n")
    .slice(0, lineIndex)
    .reduce((length, value) => length + value.length + 1, 0);
  const localX = clamp(clientX - bounds.left, 0, metrics.lineWidths[lineIndex] ?? 0);
  const context = document.createElement("canvas").getContext("2d");
  if (context) context.font = getComputedStyle(editor).font;
  let charIndex = 0;
  if (context) {
    let nearest = Number.POSITIVE_INFINITY;
    for (let index = 0; index <= line.length; index += 1) {
      const distance = Math.abs(context.measureText(line.slice(0, index)).width - localX);
      if (distance < nearest) {
        nearest = distance;
        charIndex = index;
      }
    }
  }
  const caret = Math.min(editor.value.length, prefix + charIndex);
  editor.setSelectionRange(caret, caret);
}

function containImageRect(width: number, height: number, imageWidth: number, imageHeight: number) {
  if (!imageWidth || !imageHeight) return { x: 0, y: 0, width, height };
  const scale = Math.min(width / imageWidth, height / imageHeight);
  const fittedWidth = imageWidth * scale;
  const fittedHeight = imageHeight * scale;
  return {
    x: (width - fittedWidth) / 2,
    y: (height - fittedHeight) / 2,
    width: fittedWidth,
    height: fittedHeight,
  };
}

function conePreviewPath(radius: number) {
  const edgeX = Math.sin(Math.PI / 6) * radius;
  const edgeY = -Math.cos(Math.PI / 6) * radius;
  return `M 0 0 L ${-edgeX} ${edgeY} A ${radius} ${radius} 0 0 1 ${edgeX} ${edgeY} Z`;
}

function PathEndpointHandles({
  points,
  x,
  y,
  rotation,
  onChange,
  onGestureStart,
  onGestureCommit,
}: {
  points: Array<[number, number]>;
  x: number;
  y: number;
  rotation: number;
  onChange: (points: Array<[number, number]>) => void;
  onGestureStart: () => void;
  onGestureCommit: () => void;
}) {
  const updateEndpoint = (index: number, point: Point) =>
    onChange(points.map((current, currentIndex) => (currentIndex === index ? [point.x, point.y] : current)));

  return (
    <Group x={x} y={y} rotation={rotation}>
      {[0, points.length - 1].map((index) => {
        const point = points[index];
        if (!point) return null;
        return (
          <CanvasCircle
            key={index === 0 ? "start" : "end"}
            x={point[0]}
            y={point[1]}
            radius={8}
            fill="#ffffff"
            stroke="#6E6DD9"
            strokeWidth={2}
            draggable
            onMouseDown={(event) => {
              event.cancelBubble = true;
            }}
            onTouchStart={(event) => {
              event.cancelBubble = true;
            }}
            onMouseEnter={(event) => event.target.getStage()?.container().style.setProperty("cursor", "pointer")}
            onMouseLeave={(event) => event.target.getStage()?.container().style.removeProperty("cursor")}
            onDragStart={(event) => {
              event.cancelBubble = true;
              onGestureStart();
            }}
            onDragMove={(event) => {
              event.cancelBubble = true;
              const position = event.currentTarget.position();
              updateEndpoint(index, position);
            }}
            onDragEnd={(event) => {
              event.cancelBubble = true;
              updateEndpoint(index, event.currentTarget.position());
              onGestureCommit();
            }}
          />
        );
      })}
    </Group>
  );
}

function ShapeHandles({
  entity,
  state,
  x,
  y,
  onChange,
  onStateChange,
  onGestureStart,
  onGestureCommit,
}: {
  entity: Extract<PositioningEntity, { kind: "CIRCLE" | "CONE" }>;
  state: PositioningState;
  x: number;
  y: number;
  onChange: (patch: Partial<PositioningEntity["settings"]>) => void;
  onStateChange: (patch: Partial<PositioningState>) => void;
  onGestureStart: () => void;
  onGestureCommit: () => void;
}) {
  const group = useRef<Konva.Group>(null);
  const arcDrag = useRef<{
    previousAngle: number;
    totalDelta: number;
    startSweep: number;
    startedFull: boolean;
  } | null>(null);
  const coneDrag = useRef<{ startAngle: number; startRotation: number } | null>(null);
  const handle = (
    cx: number,
    cy: number,
    onStart: () => void,
    onDrag: (point: Point) => Point | undefined,
    onEnd?: () => void,
  ) => (
    <CanvasCircle
      x={cx}
      y={cy}
      radius={8}
      fill="#ffffff"
      stroke="#6E6DD9"
      strokeWidth={2}
      draggable
      onMouseDown={(event) => {
        event.cancelBubble = true;
      }}
      onTouchStart={(event) => {
        event.cancelBubble = true;
      }}
      onDragStart={(event) => {
        event.cancelBubble = true;
        onStart();
      }}
      onMouseEnter={(event) => {
        event.target.getStage()?.container().style.setProperty("cursor", "pointer");
      }}
      onMouseLeave={(event) => {
        event.target.getStage()?.container().style.removeProperty("cursor");
      }}
      onDragMove={(event) => {
        event.cancelBubble = true;
        const pointer = event.target.getStage()?.getPointerPosition();
        const transform = group.current?.getAbsoluteTransform().copy().invert();
        if (pointer && transform) {
          const next = onDrag(transform.point(pointer));
          if (next) event.target.position(next);
        }
      }}
      onDragEnd={(event) => {
        event.cancelBubble = true;
        onEnd?.();
        onGestureCommit();
      }}
    />
  );
  const angleOf = ({ x: px, y: py }: Point) => ((Math.atan2(px, -py) * 180) / Math.PI + 360) % 360;
  if (entity.kind === "CIRCLE") {
    const size = entity.settings;
    const radiusX = size.width / 2;
    const radiusY = size.height / 2;
    const start = size.arcStartDeg ?? 0;
    const sweep = size.arcSweepDeg ?? size.sweep ?? 360;
    const innerRatio = size.innerRatio;
    const handleRatio = (1 + innerRatio) / 2;
    const pointAt = (angle: number, ratio = handleRatio) => {
      const radians = (angle * Math.PI) / 180;
      return { x: Math.sin(radians) * radiusX * ratio, y: -Math.cos(radians) * radiusY * ratio };
    };
    const ellipseAngleOf = ({ x: px, y: py }: Point) =>
      ((Math.atan2(px / Math.max(1, radiusX), -py / Math.max(1, radiusY)) * 180) / Math.PI + 360) % 360;
    const innerAngle = size.innerAngleDeg ?? 0;
    const innerRadians = (innerAngle * Math.PI) / 180;
    const innerPoint = {
      x: Math.sin(innerRadians) * radiusX * innerRatio,
      y: -Math.cos(innerRadians) * radiusY * innerRatio,
    };
    const startPoint = pointAt(start);
    const endPoint = pointAt(start + sweep);
    const startHandle =
      Math.abs(sweep) < 359.999
        ? handle(startPoint.x, startPoint.y, onGestureStart, (point) => {
            const angle = ellipseAngleOf(point);
            onChange({ arcStartDeg: angle });
            return pointAt(angle);
          })
        : null;
    const arcHandle = handle(
      endPoint.x,
      endPoint.y,
      () => {
        onGestureStart();
        const pointer = group.current?.getStage()?.getPointerPosition();
        const transform = group.current?.getAbsoluteTransform().copy().invert();
        const point = pointer && transform ? transform.point(pointer) : { x: 0, y: -radiusY * handleRatio };
        arcDrag.current = {
          previousAngle: ellipseAngleOf(point),
          totalDelta: 0,
          startSweep: sweep,
          startedFull: Math.abs(sweep) >= 359.999,
        };
      },
      (point) => {
        const angle = ellipseAngleOf(point);
        const drag = arcDrag.current;
        if (!drag) return;
        let delta = angle - drag.previousAngle;
        if (delta > 180) delta -= 360;
        if (delta < -180) delta += 360;
        drag.previousAngle = angle;
        drag.totalDelta += delta;
        const minimum = 18;
        let arcSweep = drag.startedFull
          ? drag.totalDelta >= 0
            ? -360 + drag.totalDelta
            : 360 + drag.totalDelta
          : drag.startSweep + drag.totalDelta;
        if (arcSweep > 360) arcSweep = -360 + (arcSweep - 360);
        if (arcSweep < -360) arcSweep = 360 + (arcSweep + 360);
        if (Math.abs(arcSweep) < minimum) {
          arcSweep = drag.startSweep < 0 && drag.totalDelta > 0 ? minimum : -minimum;
        }
        if (Math.abs(arcSweep) > 357) arcSweep = arcSweep < 0 ? -360 : 360;
        onChange({ arcSweepDeg: arcSweep });
        return pointAt(start + arcSweep);
      },
      () => {
        arcDrag.current = null;
      },
    );
    return (
      <Group ref={group} x={x} y={y} rotation={state.rotationDeg}>
        {handle(innerPoint.x, innerPoint.y, onGestureStart, (point) => {
          const normalizedDistance = Math.hypot(point.x / Math.max(1, radiusX), point.y / Math.max(1, radiusY));
          const nextRatio = normalizedDistance <= 0.1 ? 0 : clamp(normalizedDistance, 0, 0.95);
          const angle = ellipseAngleOf(point);
          onChange({ innerRatio: nextRatio, innerAngleDeg: angle });
          return {
            x: Math.sin((angle * Math.PI) / 180) * radiusX * nextRatio,
            y: -Math.cos((angle * Math.PI) / 180) * radiusY * nextRatio,
          };
        })}
        {startHandle}
        {arcHandle}
      </Group>
    );
  }
  const size = entity.settings;
  const half = ((size.angle / 2) * Math.PI) / 180;
  const edgeX = Math.sin(half) * size.width;
  const edgeY = -Math.cos(half) * size.height;
  return (
    <Group ref={group} x={x} y={y} rotation={state.rotationDeg}>
      {handle(-edgeX, edgeY, onGestureStart, (point) => {
        const halfAngle = clamp(Math.abs(((angleOf(point) + 180) % 360) - 180), 2.5, 175);
        const angle = halfAngle * 2;
        onChange({ angle });
        return {
          x: -Math.sin((halfAngle * Math.PI) / 180) * size.width,
          y: -Math.cos((halfAngle * Math.PI) / 180) * size.height,
        };
      })}
      {handle(edgeX, edgeY, onGestureStart, (point) => {
        const halfAngle = clamp(Math.abs(((angleOf(point) + 180) % 360) - 180), 2.5, 175);
        const angle = halfAngle * 2;
        onChange({ angle });
        return {
          x: Math.sin((halfAngle * Math.PI) / 180) * size.width,
          y: -Math.cos((halfAngle * Math.PI) / 180) * size.height,
        };
      })}
      {handle(
        0,
        -size.height,
        () => {
          onGestureStart();
          const pointer = group.current?.getStage()?.getPointerPosition();
          const transform = group.current?.getAbsoluteTransform().copy().invert();
          const point = pointer && transform ? transform.point(pointer) : { x: 0, y: -size.height };
          coneDrag.current = { startAngle: angleOf(point) + state.rotationDeg, startRotation: state.rotationDeg };
        },
        (point) => {
          const radius = clamp(Math.hypot(point.x, point.y), 4, 4000);
          const drag = coneDrag.current;
          if (!drag) return;
          let delta = angleOf(point) + state.rotationDeg - drag.startAngle;
          if (delta > 180) delta -= 360;
          if (delta < -180) delta += 360;
          onChange({ width: radius, height: radius });
          onStateChange({ rotationDeg: clamp(drag.startRotation + delta, -360, 360) });
          return { x: 0, y: -radius };
        },
        () => {
          coneDrag.current = null;
        },
      )}
    </Group>
  );
}

/** Canvas 不直接解码动画图片，使用与画布同步定位的 DOM 图片层保持 GIF、WebP 和 APNG 播放。 */
function CreatureAnimationOverlay({
  scene,
  camera,
  width,
}: {
  scene: ReturnType<typeof resolveScene>;
  camera: Camera;
  width: number;
}) {
  return (
    <div className="pointer-events-none absolute inset-0 z-[1] overflow-hidden">
      {scene.map(({ entity, state }) => {
        if (entity.kind !== "CREATURE" || !entity.gifUrl || state.hidden) return null;
        const size = entity.settings;
        return (
          <AnimatedCreatureImage
            key={entity.id}
            src={entity.gifUrl}
            alt=""
            aria-hidden="true"
            draggable={false}
            width={Math.max(1, Math.round(size.width * camera.scale))}
            height={Math.max(1, Math.round(size.height * camera.scale))}
            style={{
              position: "absolute",
              left: camera.x + state.x * width * camera.scale,
              top: camera.y + state.y * logicalHeight * camera.scale,
              width: size.width * camera.scale,
              height: size.height * camera.scale,
              opacity: state.opacity,
              transform: "translate(-50%, -50%)",
              borderRadius: "50%",
              background: entity.settings.transparentBackground
                ? "transparent"
                : (entity.settings.backgroundColor ?? "#000000"),
              border: "1px solid #000000",
              boxSizing: "border-box",
              objectFit: "fill",
              display: "block",
            }}
          />
        );
      })}
    </div>
  );
}

/** 保持浏览器原生动画播放，不经过 Next 图片优化。 */
function AnimatedCreatureImage(props: ImgHTMLAttributes<HTMLImageElement>) {
  return createElement("img", props);
}

function EntityNode({
  entity,
  state,
  editingText,
  character,
  classColor,
  worldMarkers,
  x,
  y,
  hovered,
  selected,
  multiSelected,
  highlighted,
  draggable,
  onSelect,
  targetMode,
  onTargetPick,
  onHover,
  onEditLabel,
  onCommit,
  onPreview,
  onTransformStart: onEntityTransformStart,
  onMove,
  multiTransform,
}: {
  entity: PositioningEntity;
  state: PositioningState;
  editingText: boolean;
  character?: PositioningCharacterView;
  classColor?: string | null;
  worldMarkers: PositioningBoard["worldMarkers"];
  x: number;
  y: number;
  hovered: boolean;
  selected: boolean;
  multiSelected: boolean;
  highlighted: boolean;
  draggable: boolean;
  onSelect: (id: string) => void;
  targetMode: TargetMode | null;
  onTargetPick: (id: string) => void;
  onHover: (id: string | null) => void;
  onEditLabel: (id: string, selection: TextEditSelection) => void;
  onCommit: (node: Konva.Node, operation: "move" | "resize" | "rotate") => void;
  onPreview: (node: Konva.Node, operation: "move" | "resize" | "rotate") => void;
  onTransformStart: () => void;
  onMove: (node: Konva.Node) => void;
  multiTransform: boolean;
}) {
  const iconUrl = entity.kind === "CREATURE" ? null : entityIcon(entity, character, worldMarkers);
  const staticIcon = useImage(iconUrl);
  const icon = staticIcon;
  const token = isIcon(entity);
  const area =
    entity.kind === "CIRCLE" || entity.kind === "CONE" || entity.kind === "RECTANGLE" || entity.kind === "TRIANGLE";
  const size = "width" in entity.settings ? entity.settings : { width: 0, height: 0 };
  const attachedMarker = entity.kind !== "WORLD_MARKER";
  const markerNumber = attachedMarker ? markerOf(entity, state) : null;
  const marker = worldMarkers.find(({ number }) => number === markerNumber);
  const markerImage = useImage(marker?.iconUrl);
  const label = state.label;
  const crop = entity.kind === "CREATURE" || entity.kind === "WORLD_MARKER" ? 0 : iconCrop;
  const tokenBounds = useRef<Konva.Rect>(null);
  const rotating = useRef(false);
  const round = isRoundIcon(entity, state);
  const facing = entity.kind === "CREATURE" ? creatureFacing(entity) : null;
  const iconDimensions = icon ? { width: icon.naturalWidth, height: icon.naturalHeight } : null;
  const classRing =
    entity.kind === "CLASS"
      ? classColor
      : entity.kind === "SPEC"
        ? entity.classColor
        : entity.kind === "PLAYER"
          ? character?.color
          : null;
  const upright = useRef<Konva.Group>(null);
  const pulse = useRef<Konva.Path>(null);
  const animate = entity.kind === "CIRCLE" && !!entity.settings.pulse && entity.settings.fillEnabled !== false;
  const localBounds = () => {
    if (entity.kind === "PATH") {
      const points = entity.settings.points;
      const stroke = entity.settings.strokeWidth + 2 * (entity.settings.outlineWidth ?? 0);
      const xs = points.map(([pointX]) => pointX);
      const ys = points.map(([, pointY]) => pointY);
      return {
        x: Math.min(...xs) - stroke / 2,
        y: Math.min(...ys) - stroke / 2,
        width: Math.max(...xs) - Math.min(...xs) + stroke,
        height: Math.max(...ys) - Math.min(...ys) + stroke,
      };
    }
    if ("width" in entity.settings) {
      return {
        x: -entity.settings.width / 2,
        y: -entity.settings.height / 2,
        width: entity.settings.width,
        height: entity.settings.height,
      };
    }
    const text = labelLayout(entity, state, classColor ?? character?.color);
    const metrics = measureTextLayout(state.label, text.fontFamily, text.size);
    const paddingX = 6;
    const paddingY = 4;
    return {
      x: text.x - (text.align === "CENTER" ? metrics.width / 2 : text.align === "RIGHT" ? metrics.width : 0) - paddingX,
      y:
        text.y -
        (text.vertical === "MIDDLE" ? metrics.height / 2 : text.vertical === "BOTTOM" ? metrics.height : 0) -
        paddingY,
      width: metrics.width + paddingX * 2,
      height: metrics.height + paddingY * 2,
    };
  };
  useEffect(() => {
    const node = pulse.current;
    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)");
    if (!animate || !node || reduced.matches) return;
    let frame = 0;
    const base = node.opacity();
    // 此动画是渲染效果，不改写 JSON 或历史记录。
    const render = (time: number) => {
      node.opacity(base * (0.75 + 0.25 * Math.cos(time / 270)));
      frame = requestAnimationFrame(render);
    };
    frame = requestAnimationFrame(render);
    return () => {
      cancelAnimationFrame(frame);
      node.opacity(base);
    };
  }, [animate, entity.settings]);
  return (
    <Group
      id={entity.id}
      ref={(group) => {
        if (!group) return;
        const original = group.getClientRect;
        // Transformer 默认会把标签、职业环和方向标记一起算入包围盒。
        // 这里明确只返回实体本体（文字实体则返回文字编辑区域）的边界。
        group.getClientRect = (options) => {
          const bounds = localBounds();
          if (options?.skipTransform) return bounds;
          const absolute = group.getAbsoluteTransform();
          const relative = options?.relativeTo?.getAbsoluteTransform().copy().invert();
          const points = [
            { x: bounds.x, y: bounds.y },
            { x: bounds.x + bounds.width, y: bounds.y },
            { x: bounds.x + bounds.width, y: bounds.y + bounds.height },
            { x: bounds.x, y: bounds.y + bounds.height },
          ].map((point) => {
            const transformed = absolute.point(point);
            return relative ? relative.point(transformed) : transformed;
          });
          const xs = points.map((point) => point.x);
          const ys = points.map((point) => point.y);
          return {
            x: Math.min(...xs),
            y: Math.min(...ys),
            width: Math.max(...xs) - Math.min(...xs),
            height: Math.max(...ys) - Math.min(...ys),
          };
        };
        return () => {
          group.getClientRect = original;
        };
      }}
      x={x}
      y={y}
      rotation={state.rotationDeg}
      listening={!state.locked}
      draggable={draggable}
      onClick={(event) => {
        if (event.evt.button !== 0) return;
        if (targetMode) {
          onTargetPick(entity.id);
          return;
        }
        if (entity.kind === "TEXT" && selected && !multiTransform) {
          onEditLabel(entity.id, { kind: "POINT", clientX: event.evt.clientX, clientY: event.evt.clientY });
          return;
        }
        onSelect(entity.id);
      }}
      onTap={(event) => {
        if (targetMode) {
          onTargetPick(entity.id);
          return;
        }
        if (entity.kind === "TEXT" && selected && !multiTransform) {
          const touch = event.evt.changedTouches[0];
          if (touch) onEditLabel(entity.id, { kind: "POINT", clientX: touch.clientX, clientY: touch.clientY });
          return;
        }
        onSelect(entity.id);
      }}
      onDblClick={() => {
        if (entity.kind === "TEXT" && !targetMode) onEditLabel(entity.id, { kind: "ALL" });
      }}
      onDblTap={() => {
        if (entity.kind === "TEXT" && !targetMode) onEditLabel(entity.id, { kind: "ALL" });
      }}
      onMouseEnter={() => onHover(entity.id)}
      onMouseLeave={() => onHover(null)}
      onDragStart={() => {
        if (!multiTransform) {
          onSelect(entity.id);
          onEntityTransformStart();
        }
      }}
      onDragMove={(event) => {
        onMove(event.currentTarget);
        onPreview(event.currentTarget, "move");
      }}
      onDragEnd={(event) => {
        onCommit(event.currentTarget, "move");
        onHover(entity.id);
      }}
      onTransformStart={(event) => {
        if (multiTransform) return;
        onEntityTransformStart();
        const tr = event.currentTarget.getStage()?.findOne("Transformer") as Konva.Transformer | undefined;
        rotating.current = tr?.getActiveAnchor() === "rotater";
      }}
      onTransform={(event) => {
        if (multiTransform) return;
        if (entity.kind === "CREATURE") upright.current?.rotation(-event.currentTarget.rotation());
        const transformer = event.currentTarget.getStage()?.findOne("Transformer") as Konva.Transformer | undefined;
        const anchor = transformer?.getActiveAnchor();
        const operation = anchor === "rotater" ? "rotate" : "resize";
        onPreview(event.currentTarget, operation);
      }}
      onTransformEnd={(event) => onCommit(event.currentTarget, rotating.current ? "rotate" : "resize")}
    >
      <Group opacity={state.opacity}>
        {area ? (
          <>
            <Path
              ref={pulse}
              data={regionPath(entity)}
              fill={entity.settings.fillEnabled === false ? undefined : (entity.settings.fillColor ?? state.color)}
              opacity={entity.settings.fillOpacity}
            />
            <Path
              data={regionPath(entity)}
              stroke={
                entity.settings.strokeEnabled === false ? undefined : (entity.settings.strokeColor ?? state.color)
              }
              opacity={entity.settings.strokeOpacity ?? 1}
              strokeWidth={entity.settings.strokeEnabled === false ? 0 : entity.settings.strokeWidth}
              dash={dashArray(entity.settings.dash)}
              hitStrokeWidth={12}
            />
            {entity.kind === "CIRCLE" && entity.settings.center ? (
              <Ellipse
                radiusX={entity.settings.center.size / 2}
                radiusY={entity.settings.center.size / 2}
                fill={entity.settings.center.color}
                listening={false}
              />
            ) : null}
          </>
        ) : null}
        {entity.kind === "PATH" ? (
          <>
            {entity.settings.outlineWidth ? (
              <Path
                data={linePath(entity)}
                stroke={entity.settings.outlineColor ?? "#111827"}
                strokeWidth={entity.settings.strokeWidth + 2 * entity.settings.outlineWidth}
                dash={dashArray(entity.settings.dash)}
                lineCap="round"
                lineJoin="round"
                listening={false}
              />
            ) : null}
            <Path
              data={linePath(entity)}
              stroke={state.color}
              strokeWidth={entity.settings.strokeWidth}
              dash={dashArray(entity.settings.dash)}
              hitStrokeWidth={16}
              lineCap="round"
              lineJoin="round"
            />
          </>
        ) : null}
        {"width" in entity.settings && (
          <Rect
            ref={tokenBounds}
            x={-size.width / 2}
            y={-size.height / 2}
            width={size.width}
            height={size.height}
            listening={false}
          />
        )}
        {token ? (
          round ? (
            <Ellipse
              radiusX={size.width / 2}
              radiusY={size.height / 2}
              fill="transparent"
              rotation={entity.kind === "CREATURE" ? -state.rotationDeg : 0}
            />
          ) : (
            <Rect x={-size.width / 2} y={-size.height / 2} width={size.width} height={size.height} fill="transparent" />
          )
        ) : null}
        {facing ? (
          <Group opacity={facing.opacity} listening={false}>
            {!facing.hidden && <Path data={facing.ring} stroke={facing.color} strokeWidth={5} lineCap="round" />}
            {!facing.hidePointer && <Path data={facing.pointer} fill={facing.color} />}
          </Group>
        ) : null}
        {token ? (
          <Group
            ref={upright}
            rotation={entity.kind === "CREATURE" ? -state.rotationDeg : 0}
            clipFunc={
              round
                ? (context) => {
                    context.beginPath();
                    context.ellipse(0, 0, size.width / 2, size.height / 2, 0, 0, Math.PI * 2);
                  }
                : undefined
            }
          >
            {entity.kind === "CREATURE" && !entity.settings.transparentBackground && (
              <Ellipse
                radiusX={size.width / 2}
                radiusY={size.height / 2}
                fill={entity.settings.backgroundColor ?? "#000000"}
                listening={false}
              />
            )}
            {icon ? (
              <CanvasImage
                image={icon}
                x={-size.width / 2}
                y={-size.height / 2}
                width={size.width}
                height={size.height}
                crop={
                  iconDimensions
                    ? {
                        x: iconDimensions.width * crop,
                        y: iconDimensions.height * crop,
                        width: iconDimensions.width * (1 - 2 * crop),
                        height: iconDimensions.height * (1 - 2 * crop),
                      }
                    : undefined
                }
                listening={false}
              />
            ) : entity.kind === "CREATURE" && entity.gifUrl ? null : (
              <Text
                x={-size.width / 2}
                y={-10}
                width={size.width}
                text={entityName(entity, character, worldMarkers).slice(0, 4)}
                fill="#ffffff"
                align="center"
                fontSize={20}
              />
            )}
          </Group>
        ) : null}
        {markerImage ? (
          <CanvasImage
            image={markerImage}
            x={-size.width / 2}
            y={-size.height / 2}
            width={attachedMarkerSize(size.width)}
            height={attachedMarkerSize(size.width)}
            crop={
              markerImage.naturalWidth && markerImage.naturalHeight
                ? {
                    x: markerImage.naturalWidth * 0,
                    y: markerImage.naturalHeight * 0,
                    width: markerImage.naturalWidth,
                    height: markerImage.naturalHeight,
                  }
                : undefined
            }
            listening={false}
          />
        ) : null}
        {classRing && (entity.kind === "CLASS" || entity.kind === "SPEC" || entity.kind === "PLAYER") ? (
          <Ellipse
            radiusX={size.width / 2 - 1}
            radiusY={size.height / 2 - 1}
            stroke={classRing}
            strokeWidth={2}
            listening={false}
          />
        ) : null}
        {label && !editingText ? (
          <EntityLabel text={label} style={labelLayout(entity, state, classColor ?? character?.color)} />
        ) : null}
      </Group>
      {highlighted && (!selected || multiSelected) && (
        <Group name="editor-overlay">
          <EntityOutline entity={entity} state={state} hovered={hovered} />
        </Group>
      )}
    </Group>
  );
}

function EntityOutline({
  entity,
  state,
  hovered,
}: {
  entity: PositioningEntity;
  state: PositioningState;
  hovered: boolean;
}) {
  if (entity.kind === "CONE") return null;
  const stroke = "#6E6DD9";
  const strokeWidth = hovered ? 2 : 1;
  const props = { stroke, strokeWidth, strokeScaleEnabled: false, listening: false };
  if (entity.kind === "PATH") return <Path data={linePath(entity)} {...props} strokeWidth={2} />;
  if (entity.kind === "TEXT") {
    const text = labelLayout(entity, state);
    const metrics = measureTextLayout(state.label, text.fontFamily, text.size);
    const paddingX = 6;
    const paddingY = 4;
    const x = text.x - (text.align === "CENTER" ? metrics.width / 2 : text.align === "RIGHT" ? metrics.width : 0);
    const y =
      text.y - (text.vertical === "MIDDLE" ? metrics.height / 2 : text.vertical === "BOTTOM" ? metrics.height : 0);
    return (
      <Rect
        x={x - paddingX}
        y={y - paddingY}
        width={metrics.width + paddingX * 2}
        height={metrics.height + paddingY * 2}
        {...props}
      />
    );
  }
  const { width, height } = entity.settings;
  return <Rect x={-width / 2} y={-height / 2} width={width} height={height} {...props} />;
}

function EntityLabel({ text, style }: { text: string; style: ReturnType<typeof labelLayout> }) {
  const label = useRef<Konva.Text>(null);
  useEffect(() => {
    const node = label.current;
    if (!node) return;
    node.offsetX(style.align === "RIGHT" ? node.width() : style.align === "CENTER" ? node.width() / 2 : 0);
    node.offsetY(style.vertical === "BOTTOM" ? node.height() : style.vertical === "MIDDLE" ? node.height() / 2 : 0);
  }, [text, style.align, style.vertical, style.fontFamily, style.size]);
  return (
    <Text
      ref={label}
      x={style.x}
      y={style.y}
      text={text}
      fontFamily={style.fontFamily}
      fontSize={style.size}
      fill={style.color}
      opacity={style.opacity}
      stroke={withAlpha(style.strokeColor, style.strokeOpacity)}
      strokeWidth={style.strokeWidth}
      shadowColor={style.shadowColor}
      shadowBlur={style.shadowBlur}
      shadowOpacity={style.shadowOpacity}
      shadowEnabled={style.shadowBlur > 0}
      fillAfterStrokeEnabled
    />
  );
}
