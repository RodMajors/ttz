"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { raidCatalogSchema } from "@ttz/contracts";
import {
  type PositioningBoard,
  type PositioningDocument,
  type PositioningEntity,
  type PositioningSaveInput,
  type PositioningState,
  positioningBoardSchema,
  positioningClassesSchema,
  positioningCreaturesSchema,
  positioningEntityLimit,
  positioningMapsSchema,
  positioningMarkersSchema,
  positioningOpenResultSchema,
  positioningSaveSchema,
  positioningWorldMarkerDefinitions,
} from "@ttz/contracts/positioning";
import { ArrowLeft, CircleAlert, Copy, Eraser, Keyboard, Link2, MoreHorizontal, Save } from "lucide-react";
import dynamic from "next/dynamic";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { useStore } from "zustand";
import { ThemeSwitcher } from "@/app/(main)/dashboard/_components/header/theme-switcher";
import { Select, SelectContent, SelectGroup, SelectItem, SelectTrigger, SelectValue } from "@/components/app-select";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Input } from "@/components/ui/input";
import { Spinner } from "@/components/ui/spinner";
import { ApiError, apiRequest } from "@/lib/api-client";
import {
  type BrushSettings,
  createBoardStore,
  makePlacement,
  type Placement,
  updateEntitySettings,
  withPlacement,
} from "./board-store";
import { readPositioningDraft, writePositioningDraft } from "./drafts";
import { clamp, type Point } from "./geometry";
import { PositioningContextMenu } from "./positioning-context-menu";
import { PositioningIcon } from "./positioning-icon";
import { PositioningInspector } from "./positioning-inspector";
import { PositioningPalette, PositioningToolbar } from "./positioning-palette";
import { canPickTarget, type TargetKind, type TargetMode } from "./positioning-target";
import { orderedStates, resolveScene } from "./scene";

const Canvas = dynamic(() => import("./positioning-canvas"), {
  ssr: false,
  loading: () => (
    <div className="grid flex-1 place-items-center bg-slate-950 text-white">
      <Spinner />
    </div>
  ),
});

/** 读写单帧 Board，并为每位用户独立保留可恢复草稿。 */
export function PositioningWorkspace({
  boardId,
  targetId,
  userId,
}: {
  boardId: string;
  targetId?: string;
  userId: string;
}) {
  const query = useQuery({
    queryKey: ["positioning", "board", userId, boardId, targetId],
    queryFn: () =>
      apiRequest(
        `/positioning/boards/${boardId}${targetId ? `?targetId=${encodeURIComponent(targetId)}` : ""}`,
        positioningBoardSchema,
      ),
    retry: false,
  });
  if (query.isPending)
    return (
      <div className="grid min-h-dvh place-items-center">
        <Spinner aria-label="加载站位图" />
      </div>
    );
  if (query.isError)
    return (
      <div className="mx-auto flex max-w-lg flex-col gap-3 p-6">
        <Alert variant="destructive">
          <CircleAlert />
          <AlertTitle>无法打开站位图</AlertTitle>
          <AlertDescription>{query.error.message}</AlertDescription>
        </Alert>
        <Button asChild variant="outline">
          <Link href="/dashboard/activities">返回活动</Link>
        </Button>
      </div>
    );
  return (
    <Editor
      key={`${userId}:${boardId}:${targetId ?? ""}`}
      initial={query.data}
      userId={userId}
      loadLatest={async () => {
        const result = await query.refetch();
        if (result.error) throw result.error;
        return result.data;
      }}
    />
  );
}

/** 空白自由画板在第一次正式保存前只存在于本地。 */
export function FreePositioningWorkspace({ userId }: { userId: string }) {
  const [initial] = useState<PositioningBoard>(() => ({
    id: "",
    scope: "FREE",
    raidId: "",
    raidName: "",
    raidIcon: null,
    bossId: "",
    bossName: "",
    bossIcon: null,
    strategyId: null,
    activityId: null,
    title: "未命名站位",
    revision: 0,
    canEdit: true,
    canRegisterMap: false,
    roster: [],
    placedCharacters: {},
    source: null,
    map: null,
    worldMarkers: positioningWorldMarkerDefinitions.map(({ number, label }) => ({ number, label, iconUrl: null })),
    document: {
      schemaVersion: 1,
      entities: [],
      frames: [
        {
          id: "1e806e44-7e17-4440-9207-881afecb0080",
          title: "站位",
          mapVersionId: null,
          aspect: 1.4,
          states: [],
        },
      ],
    },
  }));
  return <Editor initial={initial} userId={userId} loadLatest={async () => undefined} />;
}

function Editor({
  initial,
  userId,
  loadLatest,
}: {
  initial: PositioningBoard;
  userId: string;
  loadLatest: () => Promise<PositioningBoard | undefined>;
}) {
  const qc = useQueryClient();
  const router = useRouter();
  const [board, setBoard] = useState(initial);
  const isNew = !initial.id;
  const [context, setContext] = useState({ raidId: initial.raidId, bossId: initial.bossId });
  const [store] = useState(() => createBoardStore(initial.document));
  const document = useStore(store, (state) => state.document);
  const [title, setTitle] = useState(initial.title);
  const [baseline, setBaseline] = useState({ document: initial.document, title: initial.title });
  const [selection, setSelection] = useState<string[]>([]);
  const selectedIds = selection.filter((id) =>
    document.frames[0].states.some((state) => state.entityId === id && !state.locked && !state.hidden),
  );
  const selected = selectedIds.length === 1 ? selectedIds[0] : null;
  const setSelected = (id: string | null) => {
    setTargetMode((mode) => (mode?.sourceId === id ? mode : null));
    setSelection(id ? [id] : []);
  };
  const [hovered, setHovered] = useState<string | null>(null);
  const [tool, setTool] = useState<Placement | null>(null);
  const [penSettings, setPenSettings] = useState<BrushSettings>({
    color: "#ffffff",
    strokeWidth: 5,
    dash: "SOLID",
  });
  const [laserSettings, setLaserSettings] = useState<BrushSettings>({
    color: "#ff0000",
    strokeWidth: 2,
    dash: "SOLID",
  });
  const brushSettings = tool?.kind === "FADE_PEN" ? laserSettings : penSettings;
  const setBrushSettings = (settings: BrushSettings) => {
    if (tool?.kind === "FADE_PEN") setLaserSettings(settings);
    else setPenSettings(settings);
  };
  const [targetMode, setTargetMode] = useState<TargetMode | null>(null);
  const [contextIds, setContextIds] = useState<string[]>([]);
  const [clipboard, setClipboard] = useState<
    Array<{ entity: PositioningDocument["entities"][number]; state: PositioningState }>
  >([]);
  const exporter = useRef<((copy: boolean) => void) | null>(null);
  const grabbed = useRef<Placement | null>(null);
  const [local, setLocal] = useState<PositioningSaveInput | null>(null);
  const [draftReady, setDraftReady] = useState(!initial.canEdit);
  const [conflict, setConflict] = useState(false);
  const [reloading, setReloading] = useState(false);
  const [shortcutsOpen, setShortcutsOpen] = useState(false);
  const contextChanged = context.raidId !== board.raidId || context.bossId !== board.bossId;
  const dirty = document !== baseline.document || title !== baseline.title || contextChanged;
  const draftKey = `${userId}:${initial.id || "free-new"}`;
  const freeContext = board.scope === "FREE" && context.raidId && context.bossId ? context : undefined;
  const savedOrLocal = { expectedRevision: board.revision, title, document, freeContext };
  const packet = positioningSaveSchema.safeParse(savedOrLocal);
  const maps = useQuery({
    queryKey: ["positioning", "maps", context.bossId],
    queryFn: () => apiRequest(`/positioning/bosses/${context.bossId}/maps`, positioningMapsSchema),
    enabled: !!context.bossId,
  });
  const classes = useQuery({
    queryKey: ["positioning", "classes"],
    queryFn: () => apiRequest("/positioning/assets/classes", positioningClassesSchema),
    enabled: board.canEdit || board.scope !== "ACTIVITY",
  });
  const creatures = useQuery({
    queryKey: ["positioning", "creatures", context.bossId],
    queryFn: () => apiRequest(`/positioning/assets/creatures/${context.bossId}`, positioningCreaturesSchema),
    enabled: !!context.bossId && board.canEdit,
  });
  const markers = useQuery({
    queryKey: ["positioning", "markers"],
    queryFn: () => apiRequest("/positioning/assets/markers", positioningMarkersSchema),
    enabled: isNew,
  });
  const catalog = useQuery({
    queryKey: ["raid-progress", "catalog", "positioning-free"],
    queryFn: () => apiRequest("/raid-progress/catalog", raidCatalogSchema),
    enabled: board.scope === "FREE",
  });
  const freeRaid = catalog.data?.find((entry) => entry.id === context.raidId);
  const freeBoss = freeRaid?.bosses.find((entry) => entry.id === context.bossId);
  const worldMarkers = markers.data ?? board.worldMarkers;
  const frameMapId = document.frames[0].mapVersionId;
  const currentMap =
    maps.data?.find((map) => map.id === frameMapId) ??
    (board.map && board.map.id === frameMapId && board.bossId === context.bossId ? board.map : null) ??
    (!maps.isPending ? maps.data?.[0] : null);

  useEffect(() => {
    if (board.scope !== "FREE" || context.raidId || !catalog.data?.length || document.entities.length) return;
    const raid = catalog.data.at(-1);
    const boss = raid?.bosses[0];
    if (raid && boss) setContext({ raidId: raid.id, bossId: boss.id });
  }, [board.scope, catalog.data, context.raidId, document.entities.length]);

  useEffect(() => {
    const defaultMap = maps.data?.[0];
    if (board.scope !== "FREE" || !context.bossId || frameMapId || !defaultMap) return;
    chooseMap(defaultMap.id);
  }, [board.scope, context.bossId, frameMapId, maps.data]);

  const save = useMutation({
    mutationFn: (input: PositioningSaveInput) =>
      apiRequest(`/positioning/boards/${board.id}`, positioningBoardSchema, {
        method: "PUT",
        body: JSON.stringify(input),
      }),
    onSuccess: async (result) => {
      setBoard(result);
      setTitle(result.title);
      const saved = store.getState().document;
      const next = JSON.stringify(saved) === JSON.stringify(result.document) ? saved : result.document;
      if (next !== saved) store.getState().reset(next);
      setBaseline({ document: next, title: result.title });
      setLocal(null);
      setConflict(false);
      await writePositioningDraft(draftKey, null).catch(() => undefined);
      void qc.invalidateQueries({ queryKey: ["positioning", "preview"] });
      toast.success("站位图已保存");
    },
    onError: (error) => {
      if (error instanceof ApiError && error.code === "POSITIONING_REVISION_CONFLICT") setConflict(true);
      toast.error("站位图未保存", { description: error.message });
    },
  });
  const create = useMutation({
    mutationFn: (input: PositioningSaveInput) =>
      apiRequest("/positioning/free", positioningOpenResultSchema, {
        method: "POST",
        body: JSON.stringify({ ...input.freeContext, title: input.title, document: input.document }),
      }),
    onSuccess: async ({ id }) => {
      await writePositioningDraft(draftKey, null).catch(() => undefined);
      toast.success("站位图已保存");
      router.replace(`/positioning/${id}`);
    },
    onError: (error) => toast.error("站位图未保存", { description: error.message }),
  });
  const saving = save.isPending || create.isPending || create.isSuccess;
  const editable = initial.canEdit && board.canEdit && draftReady && !local && !saving && !reloading;

  useEffect(() => {
    if (!initial.canEdit) return;
    let active = true;
    void readPositioningDraft(draftKey)
      .then((draft) => {
        if (!active || !draft) return;
        if (isMeaningfulDraft(draft, initial)) setLocal(draft);
        else void writePositioningDraft(draftKey, null).catch(() => undefined);
      })
      .catch(() => {
        if (active) return;
      })
      .finally(() => {
        if (active) setDraftReady(true);
      });
    return () => {
      active = false;
    };
  }, [initial, draftKey]);

  useEffect(() => {
    if (!board.canEdit || !draftReady || local || !dirty || saving) return;
    const next = positioningSaveSchema.safeParse({
      expectedRevision: board.revision,
      title: title.trim() || baseline.title,
      document,
      freeContext,
    });
    if (!next.success) return;
    if (!isMeaningfulDraft(next.data, board)) {
      void writePositioningDraft(draftKey, null).catch(() => undefined);
      return;
    }
    const timer = window.setTimeout(() => {
      void writePositioningDraft(draftKey, next.data).catch(() => undefined);
    }, 350);
    return () => window.clearTimeout(timer);
  }, [
    baseline.title,
    board.canEdit,
    board.revision,
    board,
    document,
    draftKey,
    draftReady,
    dirty,
    local,
    saving,
    context.bossId,
    context.raidId,
    title,
  ]);

  useEffect(() => {
    if (!dirty) return;
    const warn = (event: BeforeUnloadEvent) => {
      event.preventDefault();
    };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty]);

  function apply(command: (value: PositioningDocument) => PositioningDocument) {
    if (editable) store.getState().change(command);
  }
  function preview(command: (value: PositioningDocument) => PositioningDocument) {
    if (editable) {
      store.getState().beginGesture();
      store.getState().preview(command);
    }
  }
  function commitGesture() {
    if (editable) store.getState().commitGesture();
  }
  function patchState(id: string, patch: Partial<PositioningState>) {
    if (patch.hidden || patch.locked) {
      setSelection((ids) => ids.filter((entry) => entry !== id));
      if (hovered === id) setHovered(null);
    }
    apply((value) => {
      const frame = value.frames[0];
      const previous = frame.states.find((state) => state.entityId === id);
      if (!previous || Object.entries(patch).every(([key, next]) => previous[key as keyof PositioningState] === next))
        return value;
      return {
        ...value,
        frames: [
          {
            ...frame,
            states: frame.states.map((state) => (state.entityId === id ? { ...state, ...patch } : state)),
          },
        ],
      };
    });
  }
  function patchSelection(
    patch: Pick<
      Partial<PositioningState>,
      "opacity" | "locked" | "color" | "rotationDeg" | "iconShape" | "targetMarker"
    >,
  ) {
    if (patch.locked) {
      setSelection([]);
      setHovered(null);
    }
    apply((value) => ({
      ...value,
      frames: [
        {
          ...value.frames[0],
          states: value.frames[0].states.map((state) =>
            selectedIds.includes(state.entityId) && (!state.locked || patch.locked !== undefined)
              ? { ...state, ...patch }
              : state,
          ),
        },
      ],
    }));
  }
  function chooseContext(raidId: string, bossId: string) {
    if (!bossId) bossId = catalog.data?.find((raid) => raid.id === raidId)?.bosses[0]?.id ?? "";
    if (!editable || board.scope !== "FREE" || (raidId === context.raidId && bossId === context.bossId)) return;
    if (context.bossId && document.entities.length && !window.confirm("更换 Boss 会清空当前画布。确定继续吗？")) return;
    setContext({ raidId, bossId });
    setSelected(null);
    setHovered(null);
    setTargetMode(null);
    setTool(null);
    const frame = document.frames[0];
    const keep = !context.bossId;
    store.getState().reset({
      ...document,
      entities: keep ? document.entities : [],
      frames: [
        {
          ...frame,
          mapVersionId: null,
          aspect: 1.4,
          states: keep ? frame.states : [],
        },
      ],
    });
  }
  function removeEntities(ids: string[]) {
    const remove = new Set(ids);
    if (!remove.size) return;
    if (document.frames[0].states.some(({ entityId, locked }) => remove.has(entityId) && locked)) return;
    apply((value) => {
      const scene = new Map(resolveScene(value).map((entry) => [entry.entity.id, entry]));
      return {
        ...value,
        entities: value.entities
          .filter((entity) => !remove.has(entity.id))
          .map((entity) => {
            if (entity.kind !== "PATH") return entity;
            const { startTargetId, endTargetId, points } = entity.settings;
            if (!remove.has(startTargetId ?? "") && !remove.has(endTargetId ?? "")) return entity;
            const resolved = scene.get(entity.id)?.entity;
            return updateEntitySettings(entity, {
              startTargetId: remove.has(startTargetId ?? "") ? undefined : startTargetId,
              endTargetId: remove.has(endTargetId ?? "") ? undefined : endTargetId,
              points: points.map((point, i) => {
                if (
                  resolved?.kind !== "PATH" ||
                  !(
                    (i === 0 && remove.has(startTargetId ?? "")) ||
                    (i === points.length - 1 && remove.has(endTargetId ?? ""))
                  )
                )
                  return point;
                return [
                  clamp(resolved.settings.points[i][0], -4000, 4000),
                  clamp(resolved.settings.points[i][1], -4000, 4000),
                ];
              }),
            });
          }),
        frames: [
          {
            ...value.frames[0],
            states: value.frames[0].states
              .filter((state) => !remove.has(state.entityId))
              .map((state) => {
                const resolved = scene.get(state.entityId)?.state;
                return {
                  ...state,
                  ...(state.pin && remove.has(state.pin.targetId)
                    ? { pin: undefined, x: resolved?.x ?? state.x, y: resolved?.y ?? state.y }
                    : {}),
                  ...(state.facingId && remove.has(state.facingId)
                    ? { facingId: undefined, rotationDeg: resolved?.rotationDeg ?? state.rotationDeg }
                    : {}),
                  connections: state.connections?.filter(({ targetId }) => !remove.has(targetId)),
                };
              }),
            groups: value.groups
              ?.map((group) => ({ ...group, entityIds: group.entityIds.filter((entityId) => !remove.has(entityId)) }))
              .filter((group) => group.entityIds.length > 0),
          },
        ],
      };
    });
    setSelection((current) => current.filter((id) => !remove.has(id)));
    setContextIds([]);
  }
  function copyEntities(ids: string[], cut = false) {
    const selected = new Set(ids);
    const entries = resolveScene(document)
      .filter(({ entity }) => selected.has(entity.id))
      .map(({ entity, state }) => ({ entity, state }));
    if (!entries.length) return;
    setClipboard(entries);
    if (cut && editable) removeEntities(ids);
  }
  function pasteEntity() {
    if (!editable || !clipboard.length || document.entities.length >= positioningEntityLimit) return;
    const pasted = clipboard
      .slice(0, positioningEntityLimit - document.entities.length)
      .map(({ entity: source, state: previous }) => {
        const id = crypto.randomUUID();
        const entity = structuredClone(source);
        entity.id = id;
        if (entity.kind === "PATH") {
          entity.settings.startTargetId = undefined;
          entity.settings.endTargetId = undefined;
        }
        return {
          entity,
          state: {
            ...structuredClone(previous),
            entityId: id,
            x: clamp(previous.x + 0.02, 0, 1),
            y: clamp(previous.y + 0.02, 0, 1),
            locked: false,
            hidden: false,
            pin: undefined,
            facingId: undefined,
            connections: undefined,
          },
        };
      });
    apply((current) => ({
      ...current,
      entities: [...current.entities, ...pasted.map(({ entity }) => entity)],
      frames: [{ ...current.frames[0], states: [...current.frames[0].states, ...pasted.map(({ state }) => state)] }],
    }));
    setSelection(pasted.map(({ state }) => state.entityId));
  }
  function moveLayerTo(id: string, where: "TOP" | "UP" | "DOWN" | "BOTTOM") {
    apply((current) => {
      const states = [...orderedStates(current)];
      const index = states.findIndex((state) => state.entityId === id);
      if (index < 0) return current;
      const [entry] = states.splice(index, 1);
      const next =
        where === "TOP"
          ? states.length
          : where === "BOTTOM"
            ? 0
            : where === "UP"
              ? Math.min(states.length, index + 1)
              : Math.max(0, index - 1);
      states.splice(next, 0, entry);
      return { ...current, frames: [{ ...current.frames[0], manualOrder: true, states }] };
    });
  }
  function moveLayerPosition(id: string, targetId: string, above: boolean) {
    apply((value) => {
      if (id === targetId) return value;
      const states = [...orderedStates(value)];
      const from = states.findIndex((entry) => entry.entityId === id);
      if (from < 0) return value;
      const [entry] = states.splice(from, 1);
      const index = states.findIndex(({ entityId }) => entityId === targetId);
      if (index < 0) return value;
      states.splice(index + (above ? 1 : 0), 0, entry);
      return { ...value, frames: [{ ...value.frames[0], manualOrder: true, states }] };
    });
  }
  function groupEntities(ids: string[]) {
    const unique = [...new Set(ids)].filter((id) => document.entities.some((entity) => entity.id === id));
    if (!editable || unique.length < 2) return;
    apply((value) => ({
      ...value,
      groups: [
        ...(value.groups ?? []).filter((group) => !group.entityIds.some((entityId) => unique.includes(entityId))),
        { id: crypto.randomUUID(), name: `组合 ${((value.groups?.length ?? 0) + 1).toString()}`, entityIds: unique },
      ],
    }));
  }
  function ungroupEntity(id: string) {
    if (!editable) return;
    apply((value) => ({
      ...value,
      groups: value.groups?.filter((group) => !group.entityIds.includes(id)),
    }));
  }
  function place(
    asset: Placement,
    point: Point,
    path?: [number, number][],
    size?: { width: number; height: number; rotationDeg: number },
    brush?: BrushSettings,
  ) {
    if (!editable) return;
    if (document.entities.length >= positioningEntityLimit) {
      toast.warning("站位图元已达上限");
      return;
    }
    const entry = makePlacement(asset, point, path, size);
    if (brush && entry.entity.kind === "PATH") {
      entry.entity = {
        ...entry.entity,
        settings: { ...entry.entity.settings, strokeWidth: brush.strokeWidth, dash: brush.dash },
      };
      entry.state = { ...entry.state, color: brush.color };
    }
    apply((value) => withPlacement(value, entry));
    setSelected(entry.entity.id);
    if (asset.kind !== "PEN" && asset.kind !== "FADE_PEN") setTool(null);
  }
  function transformPreview(state: PositioningState, size?: Partial<PositioningEntity["settings"]>) {
    preview((value) => {
      const existing = value.frames[0].states.find(({ entityId }) => entityId === state.entityId);
      if (!existing || existing.locked) return value;
      return {
        ...value,
        entities: size
          ? value.entities.map((entity) => (entity.id === state.entityId ? updateEntitySettings(entity, size) : entity))
          : value.entities,
        frames: [
          {
            ...value.frames[0],
            states: value.frames[0].states.map((current) => (current.entityId === state.entityId ? state : current)),
          },
        ],
      };
    });
  }
  function transformSelectionPreview(
    changes: Array<{ state: PositioningState; size?: Partial<PositioningEntity["settings"]> }>,
  ) {
    preview((value) => {
      let next = value;
      for (const change of changes) {
        const existing = next.frames[0].states.find(({ entityId }) => entityId === change.state.entityId);
        if (!existing || existing.locked) continue;
        const changeSize = change.size;
        next = {
          ...next,
          entities: changeSize
            ? next.entities.map((entity) =>
                entity.id === change.state.entityId ? updateEntitySettings(entity, changeSize) : entity,
              )
            : next.entities,
          frames: [
            {
              ...next.frames[0],
              states: next.frames[0].states.map((state) =>
                state.entityId === change.state.entityId ? change.state : state,
              ),
            },
          ],
        };
      }
      return next;
    });
  }
  function beginTarget(kind: TargetKind, sourceId = selected) {
    if (!editable || !sourceId) return;
    const source = document.frames[0].states.find(({ entityId }) => entityId === sourceId);
    if (!source || source.locked || source.hidden) return;
    if (kind === "connect" && (source.connections?.length ?? 0) >= 24) {
      toast.warning("此实体的连线已达上限");
      return;
    }
    setTool(null);
    setSelected(sourceId);
    setTargetMode((mode) => (mode?.sourceId === sourceId && mode.kind === kind ? null : { kind, sourceId }));
  }
  function pickTarget(id: string) {
    const mode = targetMode;
    if (!mode || !editable) return;
    const states = new Map(document.frames[0].states.map((state) => [state.entityId, state]));
    if (!canPickTarget(mode, id, states)) return;
    const scene = new Map(resolveScene(document).map((entry) => [entry.entity.id, entry]));
    const chosen = scene.get(id)?.state;
    const source = scene.get(mode.sourceId)?.state;
    if (!chosen || chosen.hidden || chosen.locked || !source) return;
    if (mode.kind === "pin") {
      patchState(mode.sourceId, { x: source.x, y: source.y, pin: { targetId: id, x: chosen.x, y: chosen.y } });
    } else if (mode.kind === "facing") {
      patchState(mode.sourceId, { facingId: id });
    } else if (mode.kind === "connect") {
      patchState(mode.sourceId, { connections: [...(source.connections ?? []), { targetId: id, width: 3 }] });
    } else {
      apply((value) => ({
        ...value,
        entities: value.entities.map((entity) =>
          entity.id === mode.sourceId && entity.kind === "PATH"
            ? updateEntitySettings(entity, {
                [mode.kind === "path-start" ? "startTargetId" : "endTargetId"]: id,
              })
            : entity,
        ),
      }));
    }
    setTargetMode(null);
  }
  function chooseMap(id: string) {
    const map = maps.data?.find((entry) => entry.id === id);
    if (id && !map) return;
    apply((value) => ({
      ...value,
      frames: [
        {
          ...value.frames[0],
          mapVersionId: map?.id ?? null,
          aspect: map ? map.width / map.height : value.frames[0].aspect,
        },
      ],
    }));
  }
  function submit() {
    if (!editable || !dirty || conflict || !packet.success || (board.scope === "FREE" && !freeContext)) return;
    if (isNew) create.mutate(packet.data);
    else save.mutate(packet.data);
  }
  function clearBoard() {
    if (!editable || !document.entities.length) return;
    if (!window.confirm("确定清空当前画板吗？此操作可以通过撤销恢复。")) return;
    apply((value) => ({
      ...value,
      entities: [],
      groups: [],
      frames: [{ ...value.frames[0], states: [], manualOrder: false }],
    }));
    setSelection([]);
  }
  async function copyBoard() {
    // 复制是“创建自己的新站位”，不应要求当前页面对源站位拥有保存权限。
    // 服务端仍会按当前用户对源站位的可见性进行鉴权。
    if (!board.id) return;
    try {
      const result = await apiRequest(`/positioning/boards/${board.id}/copy`, positioningOpenResultSchema, {
        method: "POST",
      });
      toast.success("已复制站位图");
      router.push(`/positioning/${result.id}`);
    } catch (error) {
      toast.error("复制站位图失败", { description: error instanceof Error ? error.message : String(error) });
    }
  }
  async function reload() {
    setReloading(true);
    try {
      if (packet.success && isMeaningfulDraft(packet.data, board)) {
        setLocal(packet.data);
        await writePositioningDraft(draftKey, packet.data).catch(() => undefined);
      } else if (packet.success) {
        await writePositioningDraft(draftKey, null).catch(() => undefined);
      }
      const latest = await loadLatest();
      if (!latest) return;
      setBoard(latest);
      setContext({ raidId: latest.raidId, bossId: latest.bossId });
      setTitle(latest.title);
      store.getState().reset(latest.document);
      setBaseline({ document: latest.document, title: latest.title });
      setConflict(false);
    } catch (reason) {
      toast.error("读取最新版本失败", { description: reason instanceof Error ? reason.message : String(reason) });
    } finally {
      setReloading(false);
    }
  }
  async function discardLocal() {
    await writePositioningDraft(draftKey, null).catch(() => undefined);
    setLocal(null);
  }

  useEffect(() => {
    const handler = (event: KeyboardEvent) => {
      if (!editable || event.defaultPrevented) return;
      const isField =
        event.target instanceof HTMLElement &&
        (event.target.isContentEditable ||
          event.target.closest(
            "input, textarea, select, button, [data-slot=select], [role=button], [role=listbox], [role=menu], [role=dialog]",
          ));
      if (isField) return;
      const mod = event.ctrlKey || event.metaKey;
      const key = event.key.toLowerCase();
      const visibleIds = orderedStates(document)
        .map(({ entityId }) => entityId)
        .filter((id) => {
          const state = document.frames[0].states.find((entry) => entry.entityId === id);
          return state && !state.hidden && !state.locked;
        });

      if (event.key === "Escape") {
        event.preventDefault();
        setTargetMode(null);
        setTool(null);
        setSelected(null);
      } else if (mod && key === "s") {
        event.preventDefault();
        submit();
      } else if (mod && key === "z") {
        event.preventDefault();
        if (event.shiftKey) store.getState().redo();
        else store.getState().undo();
      } else if (mod && key === "y") {
        event.preventDefault();
        store.getState().redo();
      } else if (mod && key === "a") {
        event.preventDefault();
        setSelection(visibleIds);
        setContextIds([]);
      } else if (event.key === "Tab" && visibleIds.length) {
        event.preventDefault();
        const current = selectedIds[0];
        const index = current ? visibleIds.indexOf(current) : event.shiftKey ? 0 : -1;
        const next = visibleIds[(index + (event.shiftKey ? -1 : 1) + visibleIds.length) % visibleIds.length];
        setSelection([next]);
        setContextIds([]);
      } else if (event.key === "Delete" || event.key === "Backspace") {
        event.preventDefault();
        if (selectedIds.length) removeEntities(selectedIds);
      } else if (mod && key === "x" && selectedIds.length) {
        event.preventDefault();
        copyEntities(selectedIds, true);
      } else if (mod && key === "c" && selectedIds.length) {
        event.preventDefault();
        copyEntities(selectedIds);
      } else if (mod && key === "v") {
        event.preventDefault();
        pasteEntity();
      } else if (mod && event.shiftKey && key === "g" && selectedIds.length === 1) {
        event.preventDefault();
        ungroupEntity(selectedIds[0]);
      } else if (mod && key === "g" && selectedIds.length > 1) {
        event.preventDefault();
        groupEntities(selectedIds);
      } else if (mod && event.shiftKey && key === "l" && selectedIds.length) {
        event.preventDefault();
        patchSelection({ locked: true });
      } else if (mod && event.shiftKey && key === "h" && selectedIds.length) {
        event.preventDefault();
        apply((value) => ({
          ...value,
          frames: [
            {
              ...value.frames[0],
              states: value.frames[0].states.map((state) =>
                selectedIds.includes(state.entityId) ? { ...state, hidden: true } : state,
              ),
            },
          ],
        }));
        setSelection([]);
      } else if (mod && (event.key === "ArrowUp" || event.key === "ArrowDown") && selectedIds.length) {
        event.preventDefault();
        moveLayerTo(selectedIds[0], event.key === "ArrowUp" ? "UP" : "DOWN");
      } else if (
        event.key === "ArrowUp" ||
        event.key === "ArrowDown" ||
        event.key === "ArrowLeft" ||
        event.key === "ArrowRight"
      ) {
        if (!selectedIds.length) return;
        event.preventDefault();
        const step = event.shiftKey ? 0.01 : 0.005;
        const dx = event.key === "ArrowLeft" ? -step : event.key === "ArrowRight" ? step : 0;
        const dy = event.key === "ArrowUp" ? -step : event.key === "ArrowDown" ? step : 0;
        apply((value) => ({
          ...value,
          frames: [
            {
              ...value.frames[0],
              states: value.frames[0].states.map((state) =>
                selectedIds.includes(state.entityId)
                  ? { ...state, x: clamp(state.x + dx, 0, 1), y: clamp(state.y + dy, 0, 1) }
                  : state,
              ),
            },
          ],
        }));
      } else if (!mod && !event.altKey && !event.shiftKey) {
        const tools: Record<string, Placement["kind"]> = {
          l: "LINE",
          r: "RECTANGLE",
          o: "CIRCLE",
          c: "CONE",
          p: "PEN",
          t: "TEXT",
        };
        const kind = tools[key];
        if (kind) {
          event.preventDefault();
          setTargetMode(null);
          setTool({ kind } as Placement);
        }
      } else if (!mod && event.shiftKey && key === "l") {
        event.preventDefault();
        setTargetMode(null);
        setTool({ kind: "ARROW" });
      } else if (!mod && event.shiftKey && key === "t") {
        event.preventDefault();
        beginTarget("pin");
      } else if (!mod && event.shiftKey && key === "f") {
        event.preventDefault();
        beginTarget("facing");
      }
    };
    window.addEventListener("keydown", handler);
    return () => window.removeEventListener("keydown", handler);
  });

  const currentRoster = new Map(board.roster.map((character) => [character.signupId, character]));
  const characters = { ...board.placedCharacters };
  for (const entity of document.entities) {
    if (entity.kind !== "PLAYER" || characters[entity.id]?.signupId === entity.signupId) continue;
    const current = currentRoster.get(entity.signupId);
    if (current) characters[entity.id] = current;
  }
  const contextStates = document.frames[0].states.filter(({ entityId }) => contextIds.includes(entityId));
  const contextState = contextStates.length === 1 ? contextStates[0] : undefined;
  const contextEntityId = contextIds.length === 1 ? contextIds[0] : null;
  const activeMode = editable && targetMode?.sourceId === selected ? targetMode : null;
  const back = board.activityId
    ? `/dashboard/activities/${board.activityId}`
    : board.scope === "FREE"
      ? "/dashboard/default"
      : `/dashboard/raids/${board.raidId}/strategies/${board.strategyId}`;
  return (
    <main
      onContextMenu={(event) => event.preventDefault()}
      className="flex min-h-dvh flex-col bg-background lg:h-dvh lg:min-h-[38rem] lg:overflow-hidden"
    >
      <header className="flex h-12 shrink-0 items-center justify-between gap-3 overflow-x-auto border-b bg-card px-3">
        <div className="flex shrink-0 items-center gap-2">
          <Button asChild variant="ghost" size="icon-sm">
            <Link
              href={back}
              aria-label="返回出处"
              onNavigate={(event) => {
                if (!dirty || create.isSuccess) return;
                event.preventDefault();
                if (!window.confirm("有尚未提交的更改。确定返回吗？")) return;
                const draft = positioningSaveSchema.safeParse({
                  ...savedOrLocal,
                  title: title.trim() || baseline.title,
                });
                if (draft.success && !local && isMeaningfulDraft(draft.data, board)) {
                  void writePositioningDraft(draftKey, draft.data).then(
                    () => router.push(back),
                    () => toast.error("无法保存本地草稿，请先保存站位再返回"),
                  );
                } else {
                  if (draft.success && !local) void writePositioningDraft(draftKey, null).catch(() => undefined);
                  router.push(back);
                }
              }}
            >
              <ArrowLeft />
            </Link>
          </Button>
          <Select
            value={context.raidId}
            aria-label="团本"
            isDisabled={board.scope !== "FREE" || !editable}
            onValueChange={(value) => chooseContext(value, "")}
          >
            <SelectTrigger aria-label="团本" className="w-40 border-transparent bg-transparent shadow-none">
              <PositioningIcon src={board.scope === "FREE" ? freeRaid?.icon : board.raidIcon} className="size-5" />
              <SelectValue>
                {() => (board.scope === "FREE" ? (freeRaid?.name ?? "选择团本") : board.raidName)}
              </SelectValue>
            </SelectTrigger>
            <SelectContent>
              <SelectGroup>
                {catalog.data?.length ? (
                  catalog.data.map((entry) => (
                    <SelectItem key={entry.id} value={entry.id} textValue={entry.name}>
                      <span className="flex items-center gap-2">
                        <PositioningIcon src={entry.icon} className="w-10" />
                        {entry.name}
                      </span>
                    </SelectItem>
                  ))
                ) : board.raidId ? (
                  <SelectItem value={board.raidId} textValue={board.raidName}>
                    {board.raidName}
                  </SelectItem>
                ) : null}
              </SelectGroup>
            </SelectContent>
          </Select>
          <Select
            value={context.bossId}
            aria-label="Boss"
            isDisabled={board.scope !== "FREE" || !editable || !freeRaid}
            onValueChange={(value) => chooseContext(context.raidId, value)}
          >
            <SelectTrigger aria-label="Boss" className="w-50 border-transparent bg-transparent shadow-none">
              <PositioningIcon src={board.scope === "FREE" ? freeBoss?.icon : board.bossIcon} className="w-10" />
              <SelectValue>
                {() => (board.scope === "FREE" ? (freeBoss?.name ?? "选择 Boss") : board.bossName)}
              </SelectValue>
            </SelectTrigger>
            <SelectContent>
              <SelectGroup>
                {freeRaid?.bosses.length ? (
                  freeRaid.bosses.map((entry) => (
                    <SelectItem key={entry.id} value={entry.id} textValue={entry.name}>
                      <span className="flex items-center gap-2">
                        <PositioningIcon src={entry.icon} className="w-10" />
                        {entry.name}
                      </span>
                    </SelectItem>
                  ))
                ) : board.scope !== "FREE" ? (
                  <SelectItem value={board.bossId} textValue={board.bossName}>
                    {board.bossName}
                  </SelectItem>
                ) : null}
              </SelectGroup>
            </SelectContent>
          </Select>
          <Select
            value={document.frames[0].mapVersionId ?? currentMap?.id ?? "__blank__"}
            onValueChange={chooseMap}
            isDisabled={!editable || !context.bossId}
            aria-label="站位底图"
          >
            <SelectTrigger aria-label="站位底图" className="w-44 border-transparent bg-transparent shadow-none">
              <SelectValue placeholder={maps.isFetching ? "加载底图…" : "暂无底图"} />
            </SelectTrigger>
            <SelectContent>
              <SelectGroup>
                {currentMap && !maps.data?.some(({ id }) => id === currentMap.id) ? (
                  <SelectItem value={currentMap.id} textValue={currentMap.name}>
                    {currentMap.name}
                  </SelectItem>
                ) : null}
                {maps.data?.map(({ id, name }) => (
                  <SelectItem key={id} value={id} textValue={name}>
                    {name}
                  </SelectItem>
                ))}
              </SelectGroup>
            </SelectContent>
          </Select>
        </div>
        <div className="flex shrink-0 items-center gap-1.5">
          {board.canEdit ? (
            <Input
              aria-label="站位图标题"
              value={title}
              disabled={!editable}
              onChange={(event) => setTitle(event.target.value)}
              maxLength={128}
              className="h-7 w-44"
            />
          ) : (
            <span className="max-w-44 truncate text-sm font-semibold">{title}</span>
          )}
          <ThemeSwitcher />
          <Button
            size="sm"
            type="button"
            variant="outline"
            aria-label="复制站内链接"
            disabled={isNew}
            onClick={() => {
              void navigator.clipboard
                .writeText(window.location.href)
                .then(() => toast.success("站内链接已复制"))
                .catch(() => toast.error("无法访问剪贴板"));
            }}
          >
            <Link2 data-icon="inline-start" />
            复制链接
          </Button>
          {board.canEdit ? (
            <Button
              type="button"
              size="sm"
              disabled={!editable || !dirty || conflict || !packet.success || (board.scope === "FREE" && !freeContext)}
              onClick={submit}
            >
              {saving ? <Spinner data-icon="inline-start" /> : <Save data-icon="inline-start" />}保存站位
            </Button>
          ) : (
            <Badge variant="secondary">只读</Badge>
          )}
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button type="button" size="icon-sm" variant="ghost" aria-label="更多站位操作">
                <MoreHorizontal />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-44">
              <DropdownMenuItem disabled={!editable || !document.entities.length} onSelect={clearBoard}>
                <Eraser />
                清空画板
              </DropdownMenuItem>
              <DropdownMenuItem disabled={!board.id} onSelect={() => void copyBoard()}>
                <Copy />
                复制站位
              </DropdownMenuItem>
              <DropdownMenuSeparator />
              <DropdownMenuItem onSelect={() => setShortcutsOpen(true)}>
                <Keyboard />
                快捷键
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
      </header>
      <Dialog open={shortcutsOpen} onOpenChange={setShortcutsOpen}>
        <DialogContent
          className="max-h-[min(82dvh,48rem)] w-[min(92vw,60rem)] max-w-5xl! overflow-y-auto"
          style={{ width: "min(92vw, 60rem)", maxWidth: "60rem" }}
        >
          <DialogHeader>
            <DialogTitle>站位工作台快捷键</DialogTitle>
            <DialogDescription>快捷键只在画布工作台获得焦点时生效。</DialogDescription>
          </DialogHeader>
          <ShortcutGuide />
        </DialogContent>
      </Dialog>
      {local ? (
        <Alert className="rounded-none border-x-0">
          <CircleAlert />
          <AlertTitle>
            {local.expectedRevision === board.revision ? "有可恢复的本地草稿" : "本地草稿基于其他修订"}
          </AlertTitle>
          <AlertDescription className="flex flex-wrap gap-2">
            {local.expectedRevision === board.revision ? (
              <Button
                size="sm"
                onClick={() => {
                  store.getState().reset(local.document);
                  if (local.freeContext) setContext(local.freeContext);
                  setTitle(local.title);
                  setLocal(null);
                }}
              >
                恢复草稿
              </Button>
            ) : (
              <Button size="sm" variant="outline" onClick={() => downloadDraft(local)}>
                下载旧草稿
              </Button>
            )}
            <Button size="sm" variant="outline" onClick={() => void discardLocal()}>
              丢弃草稿
            </Button>
          </AlertDescription>
        </Alert>
      ) : null}
      {conflict ? (
        <Alert className="rounded-none border-x-0">
          <CircleAlert />
          <AlertTitle>站位图已被其他页面保存</AlertTitle>
          <AlertDescription className="flex gap-2">
            <Button size="sm" variant="outline" disabled={reloading} onClick={() => void reload()}>
              保留草稿并查看最新
            </Button>
            {packet.success ? (
              <Button size="sm" variant="outline" onClick={() => downloadDraft(packet.data)}>
                下载本地改动
              </Button>
            ) : null}
          </AlertDescription>
        </Alert>
      ) : null}
      <PositioningContextMenu
        state={contextState}
        states={contextStates}
        editable={editable}
        canPaste={clipboard.length > 0 && document.entities.length < positioningEntityLimit}
        onReset={() => setContextIds([])}
        onCopy={(cut) => contextIds.length && copyEntities(contextIds, cut)}
        onPaste={pasteEntity}
        onDelete={() => contextIds.length && removeEntities(contextIds)}
        onGroup={() => groupEntities(contextIds)}
        onUngroup={() => contextEntityId && ungroupEntity(contextEntityId)}
        onLayer={(where) => contextEntityId && moveLayerTo(contextEntityId, where)}
        onState={(patch) => contextEntityId && patchState(contextEntityId, patch)}
        onTarget={(kind) => beginTarget(kind, contextEntityId)}
        onImage={(copy) => exporter.current?.(copy)}
      >
        <div
          onContextMenuCapture={() => setContextIds([])}
          className={
            board.canEdit
              ? "grid min-h-0 flex-1 grid-cols-1 lg:grid-cols-[16rem_minmax(0,1fr)_16rem] lg:grid-rows-[minmax(0,1fr)]"
              : "grid min-h-0 flex-1 grid-cols-1 lg:grid-cols-[minmax(0,1fr)_16rem] lg:grid-rows-[minmax(0,1fr)]"
          }
        >
          {board.canEdit ? (
            <div className="order-2 flex h-[38rem] min-h-0 flex-col lg:order-0 lg:h-auto" inert={!editable}>
              <PositioningPalette
                dragged={grabbed}
                roster={board.roster}
                isActivity={board.activityId !== null}
                classes={classes.data ?? []}
                creatures={creatures.data ?? []}
                worldMarkers={worldMarkers}
                bossId={context.bossId}
              />
            </div>
          ) : null}
          <div className="flex min-h-[50dvh] flex-col lg:min-h-0">
            {board.canEdit ? (
              <div inert={!editable}>
                <PositioningToolbar
                  selected={tool}
                  onTool={(next) => {
                    setTargetMode(null);
                    setTool(next);
                  }}
                />
              </div>
            ) : null}
            <Canvas
              document={document}
              mapUrl={currentMap?.url}
              mapAspect={currentMap ? currentMap.width / currentMap.height : null}
              mapYards={currentMap?.yards ?? null}
              mapLoading={!!context.bossId && maps.isPending && !currentMap?.url}
              characters={characters}
              classes={classes.data ?? []}
              canEdit={editable}
              tool={editable ? tool : null}
              brushSettings={brushSettings}
              draggedTool={grabbed}
              worldMarkers={worldMarkers}
              selected={selected}
              selectedIds={selectedIds}
              hovered={hovered}
              onSelect={setSelected}
              onBoxSelect={setSelection}
              onHover={setHovered}
              onPlace={place}
              onTransformPreview={transformPreview}
              onTransformSelectionPreview={transformSelectionPreview}
              onShapeSettings={(id, patch) =>
                preview((value) => ({
                  ...value,
                  entities: value.entities.map((entity) =>
                    entity.id === id ? updateEntitySettings(entity, patch) : entity,
                  ),
                }))
              }
              onGestureStart={() => store.getState().beginGesture()}
              onGestureCommit={commitGesture}
              onLabelChange={(id, label) => patchState(id, { label })}
              targetMode={activeMode}
              onTargetPick={pickTarget}
              exportImageRef={exporter}
              onContextMenu={(id) => {
                if (!id) {
                  setContextIds([]);
                  return;
                }
                const next = selectedIds.includes(id) ? selectedIds : [id];
                setSelection(next);
                setContextIds(next);
              }}
            />
          </div>
          <div className="order-3 flex h-80 min-h-0 flex-col overflow-hidden lg:order-0 lg:h-auto">
            <PositioningInspector
              document={document}
              selected={selected}
              selectedIds={selectedIds}
              characters={characters}
              classes={classes.data ?? []}
              worldMarkers={worldMarkers}
              rosterIds={new Set(currentRoster.keys())}
              editable={editable}
              onSelect={setSelected}
              onHover={setHovered}
              onState={patchState}
              onSelectionState={patchSelection}
              onSelectionFill={(fillColor, fillOpacity) => {
                const ids = new Set(selectedIds);
                apply((value) => ({
                  ...value,
                  entities: value.entities.map((entity) =>
                    ids.has(entity.id) && "fillOpacity" in entity.settings
                      ? updateEntitySettings(entity, {
                          fillColor,
                          ...(fillOpacity === undefined ? {} : { fillOpacity }),
                        })
                      : entity,
                  ),
                }));
              }}
              targetMode={activeMode}
              onTarget={beginTarget}
              onContextEntity={(id) => {
                const next = selectedIds.includes(id) ? selectedIds : [id];
                setSelection(next);
                setContextIds(next);
              }}
              onReorder={moveLayerPosition}
              tool={tool}
              brushSettings={brushSettings}
              onBrushSettings={setBrushSettings}
              onSetting={(next) =>
                apply((value) => ({
                  ...value,
                  entities: value.entities.map((entity) => (entity.id === next.id ? next : entity)),
                }))
              }
            />
          </div>
        </div>
      </PositioningContextMenu>
    </main>
  );
}

function downloadDraft(draft: PositioningSaveInput) {
  const url = URL.createObjectURL(new Blob([JSON.stringify(draft, null, 2)], { type: "application/json" }));
  const link = window.document.createElement("a");
  link.href = url;
  link.download = "ttz-positioning-draft.json";
  link.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function isMeaningfulDraft(draft: PositioningSaveInput, board: PositioningBoard) {
  const frame = draft.document.frames[0];
  const hasPlacedContent =
    draft.document.entities.length > 0 || frame.states.length > 0 || (draft.document.groups?.length ?? 0) > 0;
  const boardFrame = board.document.frames[0];
  const boardHasPlacedContent =
    board.document.entities.length > 0 || boardFrame.states.length > 0 || (board.document.groups?.length ?? 0) > 0;
  if (!hasPlacedContent && !boardHasPlacedContent && draft.title === board.title) return false;

  return (
    draft.title !== board.title ||
    JSON.stringify(draft.document) !== JSON.stringify(board.document) ||
    draft.freeContext?.raidId !== (board.scope === "FREE" ? board.raidId : undefined) ||
    draft.freeContext?.bossId !== (board.scope === "FREE" ? board.bossId : undefined)
  );
}

const shortcutGroups = [
  {
    title: "工具",
    items: [
      ["Esc", "返回选择工具"],
      ["Shift + L", "箭头"],
      ["L", "直线"],
      ["R", "矩形"],
      ["O", "圆形"],
      ["C", "扇形"],
      ["P", "自由绘制"],
      ["T", "文字"],
      ["E", "表情符号（暂未支持）"],
      ["S", "位置槽（暂未支持）"],
    ],
  },
  {
    title: "画布",
    items: [
      ["Ctrl + 滚轮", "缩放画布"],
      ["Space / 鼠标中键", "拖动平移画布"],
    ],
  },
  {
    title: "编辑",
    items: [
      ["Ctrl + A", "全选当前步骤对象"],
      ["Tab / Shift + Tab", "选择下一个 / 上一个对象"],
      ["Esc", "清除当前选择"],
      ["Ctrl + X", "剪切"],
      ["Ctrl + C", "复制"],
      ["Ctrl + V", "粘贴"],
      ["Ctrl + Z / Ctrl + Shift + Z", "撤销 / 重做"],
      ["Ctrl + Y", "重做"],
      ["Delete / Backspace", "删除"],
    ],
  },
  {
    title: "排列",
    items: [
      ["方向键", "微调位置"],
      ["Ctrl + ↑ / ↓", "移动图层"],
      ["Shift", "忽略宽高比"],
      ["Ctrl + G / Ctrl + Shift + G", "组合 / 取消组合"],
      ["Ctrl + Shift + L", "锁定 / 解锁"],
      ["Ctrl + Shift + H", "隐藏"],
    ],
  },
  {
    title: "关联",
    items: [
      ["Shift + T", "链接到对象"],
      ["Shift + F", "面向对象"],
      ["Esc", "停止选择目标"],
    ],
  },
] as const;

function ShortcutGuide() {
  return (
    <div className="grid min-w-0 grid-cols-1 gap-4 md:grid-cols-2">
      {shortcutGroups.map((group) => (
        <section key={group.title} className="rounded-lg border bg-muted/20 p-3">
          <h3 className="mb-2 text-xs font-semibold tracking-wide text-muted-foreground">{group.title}</h3>
          <div className="space-y-1.5">
            {group.items.map(([key, label]) => (
              <div
                key={`${key}-${label}`}
                className="grid min-w-0 grid-cols-[minmax(0,1fr)_auto] items-center gap-3 text-sm"
              >
                <span className="min-w-0 truncate whitespace-nowrap text-muted-foreground">{label}</span>
                <kbd className="shrink-0 rounded-md border bg-background px-1.5 py-0.5 font-mono text-[11px] shadow-sm">
                  {key}
                </kbd>
              </div>
            ))}
          </div>
        </section>
      ))}
    </div>
  );
}
