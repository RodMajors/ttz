"use client";

import type {
  PositioningCharacterView,
  PositioningClass,
  PositioningDocument,
  PositioningEntity,
  PositioningState,
  PositioningWorldMarkerView,
} from "@ttz/contracts/positioning";
import { cn } from "cn";
import {
  ChevronDown,
  ChevronRight,
  Circle,
  Eye,
  EyeOff,
  ImageIcon,
  Layers,
  LockKeyhole,
  LockKeyholeOpen,
  MoveUpRight,
  Square,
  Triangle,
  Type,
} from "lucide-react";
import { type DragEvent, Fragment, type ReactNode, useRef, useState } from "react";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/app-select";
import { Button } from "@/components/ui/button";
import type { BrushSettings, Placement } from "./board-store";
import { updateEntitySettings } from "./board-store";
import { clamp } from "./geometry";
import { PositioningIcon } from "./positioning-icon";
import { Color, NumberField, PositioningProperties, Row } from "./positioning-properties";
import type { TargetKind, TargetMode } from "./positioning-target";
import { entityIcon, entityName, isRoundIcon, markerOf, resolveScene } from "./scene";

type Props = {
  document: PositioningDocument;
  selected: string | null;
  selectedIds: string[];
  editable: boolean;
  characters: Record<string, PositioningCharacterView>;
  classes: PositioningClass[];
  worldMarkers: PositioningWorldMarkerView[];
  rosterIds: Set<string>;
  onSelect: (id: string) => void;
  onHover: (id: string | null) => void;
  onState: (id: string, change: Partial<PositioningState>) => void;
  onSelectionState: (
    change: Pick<
      Partial<PositioningState>,
      "opacity" | "locked" | "color" | "rotationDeg" | "iconShape" | "targetMarker"
    >,
  ) => void;
  onSelectionFill: (color: string, opacity?: number) => void;
  onSetting: (entity: PositioningEntity) => void;
  targetMode: TargetMode | null;
  onTarget: (mode: TargetKind) => void;
  onContextEntity: (id: string) => void;
  onReorder: (id: string, targetId: string, above: boolean) => void;
  tool: Placement | null;
  brushSettings: BrushSettings;
  onBrushSettings: (settings: BrushSettings) => void;
};

/** 紧凑属性面板与独立的全局图层列表；底图始终在所有可编辑图层下方。 */
export function PositioningInspector({
  document,
  selected,
  selectedIds,
  editable,
  characters,
  classes,
  worldMarkers,
  rosterIds,
  onSelect,
  onHover,
  onState,
  onSelectionState,
  onSelectionFill,
  onSetting,
  targetMode,
  onTarget,
  onContextEntity,
  onReorder,
  tool,
  brushSettings,
  onBrushSettings,
}: Props) {
  const scene = resolveScene(document);
  const layers = [...scene].reverse();
  const entity = document.entities.find(({ id }) => id === selected);
  const entry = scene.find(({ state }) => state.entityId === selected);
  const character = selected ? characters[selected] : undefined;
  const panelRef = useRef<HTMLElement>(null);
  const [layersRatio, setLayersRatio] = useState(0.28);
  const [expandedGroups, setExpandedGroups] = useState<Set<string>>(new Set());
  const dragId = useRef<string | null>(null);
  const actionPointer = useRef(false);
  const [drop, setDrop] = useState<{ id: string; above: boolean } | null>(null);
  const label = (entity: PositioningEntity, state: PositioningState) =>
    state.label || entityName(entity, characters[entity.id], worldMarkers);
  const targets = scene
    .filter(({ entity }) => entity.id !== selected)
    .map(({ entity, state }) => ({ id: entity.id, name: label(entity, state), state }));
  const classColor =
    character?.color ?? (entity?.kind === "CLASS" ? classes.find(({ id }) => id === entity.classId)?.color : null);
  const selectedStates = scene.filter(({ state }) => selectedIds.includes(state.entityId));
  const fillColors = selectedStates.map(({ entity, state }) =>
    "fillOpacity" in entity.settings ? (entity.settings.fillColor ?? state.color) : null,
  );
  const commonFill = fillColors[0] && fillColors.every((color) => color === fillColors[0]) ? fillColors[0] : null;
  const sharedOpacity = selectedStates.every(({ state }) => state.opacity === selectedStates[0]?.state.opacity)
    ? (selectedStates[0]?.state.opacity ?? null)
    : null;

  function edge(event: DragEvent<HTMLLIElement>) {
    const box = event.currentTarget.getBoundingClientRect();
    return event.clientY < box.top + box.height / 2;
  }
  function finishDrag() {
    dragId.current = null;
    setDrop(null);
  }

  return (
    <aside
      ref={panelRef}
      className="flex min-h-0 flex-1 flex-col border-t bg-card lg:border-t-0 lg:border-l"
      aria-label="图元属性和图层"
    >
      <section
        className="positioning-scrollbar min-h-0 overflow-y-auto p-2.5"
        style={{ flex: `${1 - layersRatio} 1 0%` }}
      >
        <h2 className="mb-2 text-xs font-medium text-muted-foreground">
          图元属性{selectedIds.length > 1 ? ` · 已选 ${selectedIds.length} 个` : ""}
        </h2>
        {editable && (tool?.kind === "PEN" || tool?.kind === "FADE_PEN") ? (
          <section className="mb-2 flex flex-col gap-1.5" aria-label="画笔属性">
            <h3 className="text-xs font-medium text-muted-foreground">
              {tool.kind === "FADE_PEN" ? "激光笔" : "画笔"}
            </h3>
            <div className="grid grid-cols-[3.45rem_minmax(0,1fr)] items-center gap-1 text-xs">
              <span className="text-muted-foreground">线条</span>
              <Color
                label="画笔颜色"
                value={brushSettings.color}
                onChange={(color) => onBrushSettings({ ...brushSettings, color })}
              />
            </div>
            <div className="grid grid-cols-[3.45rem_minmax(0,1fr)] items-center gap-1 text-xs">
              <span className="text-muted-foreground">大小</span>
              <NumberField
                label="画笔大小"
                value={brushSettings.strokeWidth}
                min={1}
                max={40}
                onCommit={(strokeWidth) => onBrushSettings({ ...brushSettings, strokeWidth })}
              />
            </div>
            <div className="grid grid-cols-[3.45rem_minmax(0,1fr)] items-center gap-1 text-xs">
              <span className="text-muted-foreground">线型</span>
              <Select
                aria-label="画笔线型"
                value={brushSettings.dash}
                onValueChange={(dash) => onBrushSettings({ ...brushSettings, dash: dash as BrushSettings["dash"] })}
              >
                <SelectTrigger size="sm" className="h-6 rounded-sm text-xs">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="SOLID" textValue="实线">
                    实线
                  </SelectItem>
                  <SelectItem value="DASH" textValue="虚线">
                    虚线
                  </SelectItem>
                  <SelectItem value="DOT" textValue="点线">
                    点线
                  </SelectItem>
                </SelectContent>
              </Select>
            </div>
          </section>
        ) : null}
        {!(editable && (tool?.kind === "PEN" || tool?.kind === "FADE_PEN")) && selectedStates.length > 1 ? (
          editable ? (
            <SharedSelectionProperties
              entries={selectedStates}
              classes={classes}
              markers={worldMarkers}
              opacity={sharedOpacity}
              commonFill={commonFill}
              fillColors={fillColors}
              onState={onSelectionState}
              onSetting={onSetting}
              onFill={onSelectionFill}
            />
          ) : null
        ) : !(editable && (tool?.kind === "PEN" || tool?.kind === "FADE_PEN")) && entity && entry ? (
          <>
            {character && (
              <p className="mb-2 text-xs text-muted-foreground">
                {character.realm} · {character.spec ?? "未指定专精"}
                {editable && !rosterIds.has(character.signupId) ? " · 已不在出战名单" : ""}
              </p>
            )}
            {editable ? (
              <PositioningProperties
                key={entity.id}
                entity={entity}
                renderedEntity={entry.entity}
                state={entry.source}
                resolved={entry.state}
                targets={targets}
                classes={classes}
                markers={worldMarkers}
                classColor={classColor ?? undefined}
                activeTarget={targetMode?.sourceId === entity.id ? targetMode : undefined}
                onTarget={onTarget}
                onState={(patch) => onState(entity.id, patch)}
                onSetting={onSetting}
              />
            ) : (
              <dl className="grid grid-cols-2 gap-1 text-xs text-muted-foreground">
                <dt>位置</dt>
                <dd>
                  {Math.round(entry.state.x * 100)}% / {Math.round(entry.state.y * 100)}%
                </dd>
                <dt>旋转</dt>
                <dd>{Math.round(entry.state.rotationDeg)}°</dd>
                <dt>不透明度</dt>
                <dd>{Math.round(entry.state.opacity * 100)}%</dd>
                {"width" in entity.settings && (
                  <>
                    <dt>大小</dt>
                    <dd>
                      {Math.round(entity.settings.width)} × {Math.round(entity.settings.height)}
                    </dd>
                  </>
                )}
              </dl>
            )}
          </>
        ) : editable && (tool?.kind === "PEN" || tool?.kind === "FADE_PEN") ? null : (
          <p className="text-xs text-muted-foreground">选择画布或图层中可编辑的图元。</p>
        )}
      </section>
      {/* biome-ignore lint/a11y/useSemanticElements: 这是可操作的分隔把手，而非静态分隔线 */}
      <div
        role="separator"
        aria-label="调整图元属性和图层高度"
        aria-orientation="horizontal"
        aria-valuemin={18}
        aria-valuemax={58}
        aria-valuenow={Math.round(layersRatio * 100)}
        tabIndex={0}
        className="group relative h-2 shrink-0 cursor-row-resize touch-none border-y bg-muted/40 hover:bg-primary/20 focus-visible:bg-primary/30"
        onPointerDown={(event) => {
          event.preventDefault();
          event.currentTarget.setPointerCapture(event.pointerId);
        }}
        onPointerMove={(event) => {
          if (!event.currentTarget.hasPointerCapture(event.pointerId)) return;
          const bounds = panelRef.current?.getBoundingClientRect();
          if (bounds?.height) setLayersRatio(clamp((bounds.bottom - event.clientY) / bounds.height, 0.18, 0.58));
        }}
        onKeyDown={(event) => {
          if (event.key !== "ArrowUp" && event.key !== "ArrowDown") return;
          event.preventDefault();
          setLayersRatio((ratio) => clamp(ratio + (event.key === "ArrowUp" ? 0.02 : -0.02), 0.18, 0.58));
        }}
      >
        <span className="absolute inset-x-1/3 top-1/2 h-0.5 -translate-y-1/2 rounded-full bg-muted-foreground/30 group-hover:bg-primary/60" />
      </div>
      <section
        aria-label="图层"
        className="positioning-scrollbar min-h-0 overflow-y-auto p-2"
        style={{ flex: `${layersRatio} 1 0%` }}
      >
        <h2 className="mb-1 text-xs font-medium text-muted-foreground">图层</h2>
        <ul className="flex flex-col gap-0.5">
          {layers.map(({ entity, state }, index) => {
            const name = label(entity, state);
            const blocked = state.hidden || state.locked;
            const group = document.groups?.find(({ entityIds }) => entityIds.includes(entity.id));
            const groupStart = group
              ? layers.find(({ entity: layerEntity }) => group.entityIds.includes(layerEntity.id))?.entity.id ===
                entity.id
              : false;
            const groupExpanded = group ? expandedGroups.has(group.id) : true;
            return (
              <Fragment key={entity.id}>
                {groupStart && group ? (
                  <li>
                    <button
                      type="button"
                      className="flex w-full items-center gap-1 rounded-sm px-1 py-1 text-left text-xs font-medium text-muted-foreground hover:bg-accent/60"
                      aria-expanded={groupExpanded}
                      onClick={() =>
                        setExpandedGroups((current) => {
                          const next = new Set(current);
                          if (next.has(group.id)) next.delete(group.id);
                          else next.add(group.id);
                          return next;
                        })
                      }
                    >
                      {groupExpanded ? <ChevronDown className="size-3" /> : <ChevronRight className="size-3" />}
                      <Layers className="size-3" />
                      <span className="truncate">{group.name}</span>
                    </button>
                  </li>
                ) : null}
                {!group || groupExpanded ? (
                  <li
                    className={cn(
                      "group relative flex min-w-0 items-center gap-0.5 rounded-md border-y border-transparent",
                      group && "ml-3",
                      selectedIds.includes(entity.id) && "bg-accent",
                      editable && "cursor-grab active:cursor-grabbing",
                      drop?.id === entity.id && (drop.above ? "border-t-primary" : "border-b-primary"),
                    )}
                    draggable={editable}
                    onPointerDownCapture={() => {
                      actionPointer.current = false;
                    }}
                    onContextMenuCapture={() => onContextEntity(entity.id)}
                    onDragStart={(event) => {
                      if (!editable || actionPointer.current) {
                        event.preventDefault();
                        return;
                      }
                      dragId.current = entity.id;
                      event.dataTransfer.setData("text/plain", entity.id);
                      event.dataTransfer.effectAllowed = "move";
                      onHover(null);
                    }}
                    onDragEnd={finishDrag}
                    onMouseEnter={() => {
                      if (!blocked) onHover(entity.id);
                    }}
                    onMouseLeave={() => onHover(null)}
                    onDragOver={(event) => {
                      if (!editable || !dragId.current || dragId.current === entity.id) return;
                      event.preventDefault();
                      event.dataTransfer.dropEffect = "move";
                      const above = edge(event);
                      setDrop((current) =>
                        current?.id === entity.id && current.above === above ? current : { id: entity.id, above },
                      );
                    }}
                    onDrop={(event) => {
                      if (!editable || !dragId.current) return;
                      event.preventDefault();
                      onReorder(dragId.current, entity.id, edge(event));
                      finishDrag();
                    }}
                  >
                    <Button
                      type="button"
                      variant="ghost"
                      size="xs"
                      aria-disabled={!!blocked}
                      onClick={() => {
                        if (!blocked) onSelect(entity.id);
                      }}
                      title={editable ? "拖动排序，或按 Alt + ↑ / ↓" : undefined}
                      onKeyDown={(event) => {
                        if (!editable || !event.altKey || (event.key !== "ArrowUp" && event.key !== "ArrowDown"))
                          return;
                        const above = event.key === "ArrowUp";
                        const target = layers[index + (above ? -1 : 1)];
                        if (!target) return;
                        event.preventDefault();
                        onReorder(entity.id, target.entity.id, above);
                      }}
                      aria-pressed={selectedIds.includes(entity.id)}
                      className={cn("min-w-0 flex-1 cursor-inherit justify-start px-1", state.hidden && "line-through")}
                    >
                      <LayerIcon
                        entity={entity}
                        state={state}
                        src={entityIcon(entity, characters[entity.id], worldMarkers)}
                      />
                      <span title={name} className="truncate">
                        {name}
                      </span>
                    </Button>
                    {editable ? (
                      <fieldset
                        aria-label={`图层操作：${name}`}
                        onPointerDown={() => {
                          actionPointer.current = true;
                        }}
                        onDragStart={(event) => event.preventDefault()}
                        className={cn(
                          "flex shrink-0 items-center gap-0.5 transition-opacity",
                          !blocked &&
                            "[@media(hover:hover)]:opacity-0 group-focus-within:opacity-100 group-hover:opacity-100",
                        )}
                      >
                        <Button
                          type="button"
                          variant="ghost"
                          size="icon-xs"
                          aria-label={`${state.hidden ? "显示" : "隐藏"}：${name}`}
                          aria-pressed={!!state.hidden}
                          onClick={() => onState(entity.id, { hidden: !state.hidden })}
                        >
                          {state.hidden ? <EyeOff /> : <Eye />}
                        </Button>
                        <Button
                          type="button"
                          variant="ghost"
                          size="icon-xs"
                          aria-label={`${state.locked ? "解锁" : "锁定"}：${name}`}
                          aria-pressed={state.locked}
                          onClick={() => onState(entity.id, { locked: !state.locked })}
                        >
                          {state.locked ? <LockKeyhole /> : <LockKeyholeOpen />}
                        </Button>
                      </fieldset>
                    ) : (
                      blocked &&
                      (state.hidden ? (
                        <EyeOff className="size-3" aria-label="已隐藏" />
                      ) : (
                        <LockKeyhole className="size-3" aria-label="已锁定" />
                      ))
                    )}
                  </li>
                ) : null}
              </Fragment>
            );
          })}
        </ul>
      </section>
    </aside>
  );
}

function SharedSelectionProperties({
  entries,
  classes,
  markers,
  opacity,
  commonFill,
  fillColors,
  onState,
  onSetting,
  onFill,
}: {
  entries: Array<ReturnType<typeof resolveScene>[number]>;
  classes: PositioningClass[];
  markers: PositioningWorldMarkerView[];
  opacity: number | null;
  commonFill: string | null;
  fillColors: Array<string | null>;
  onState: (
    change: Pick<
      Partial<PositioningState>,
      "opacity" | "locked" | "color" | "rotationDeg" | "iconShape" | "targetMarker"
    >,
  ) => void;
  onSetting: (entity: PositioningEntity) => void;
  onFill: (color: string, opacity?: number) => void;
}) {
  const common = <T,>(values: T[]) =>
    values.length && values.every((value) => value === values[0]) ? values[0] : null;
  const sized = entries.every(({ entity }) => "width" in entity.settings);
  const icons = entries.every(({ entity }) =>
    ["ROLE", "PLAYER", "CLASS", "SPEC", "SPELL", "WORLD_MARKER"].includes(entity.kind),
  );
  const regions = entries.every(({ entity }) => "fillOpacity" in entity.settings);
  const width = sized
    ? common(entries.map(({ entity }) => ("width" in entity.settings ? entity.settings.width : null)))
    : null;
  const height = sized
    ? common(entries.map(({ entity }) => ("height" in entity.settings ? entity.settings.height : null)))
    : null;
  const rotation = common(entries.map(({ state }) => state.rotationDeg));
  const color = common(entries.map(({ state }) => state.color));
  const marker = icons ? common(entries.map(({ entity, state }) => markerOf(entity, state))) : null;
  const patchSettings = (patch: Partial<PositioningEntity["settings"]>) => {
    for (const { entity } of entries) onSetting(updateEntitySettings(entity, patch));
  };
  const patchPosition = (axis: "x" | "y", value: number) => onState({ [axis]: value / 100 });

  return (
    <div className="flex flex-col gap-2">
      <PropertyGroup title="共有属性">
        <Row label="不透明度">
          <NumberField
            label="不透明度 %"
            value={opacity === null ? null : Math.round(opacity * 100)}
            max={100}
            onCommit={(value) => onState({ opacity: value / 100 })}
          />
        </Row>
        <Row label="颜色">
          <Color
            label="所选图元颜色"
            value={color}
            colors={classes.map(({ name, color }) => ({ name, color }))}
            onChange={(nextColor, nextOpacity) => onState({ color: nextColor, opacity: nextOpacity })}
          />
        </Row>
        {icons ? (
          <Row label="目标标记">
            <Select
              value={marker === null ? "__none__" : String(marker)}
              onValueChange={(value) => onState({ targetMarker: value === "__none__" ? null : Number(value) })}
            >
              <SelectTrigger size="sm" className="h-6 rounded-sm text-xs">
                <SelectValue placeholder="混合" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="__none__" textValue="无标记">
                  无标记
                </SelectItem>
                {markers.map((entry) => (
                  <SelectItem key={entry.number} value={String(entry.number)} textValue={entry.label}>
                    <span className="flex items-center gap-1">
                      {entry.iconUrl ? <PositioningIcon src={entry.iconUrl} className="size-4" /> : null}
                      {entry.label}
                    </span>
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </Row>
        ) : null}
      </PropertyGroup>
      {sized ? (
        <PropertyGroup title="位置大小">
          <Row label="位置" columns>
            <NumberField
              prefix="X"
              label="横向 %"
              value={
                common(entries.map(({ state }) => state.x)) === null
                  ? null
                  : Math.round((common(entries.map(({ state }) => state.x)) ?? 0) * 1000) / 10
              }
              max={100}
              onCommit={(value) => patchPosition("x", value)}
            />
            <NumberField
              prefix="Y"
              label="纵向 %"
              value={
                common(entries.map(({ state }) => state.y)) === null
                  ? null
                  : Math.round((common(entries.map(({ state }) => state.y)) ?? 0) * 1000) / 10
              }
              max={100}
              onCommit={(value) => patchPosition("y", value)}
            />
          </Row>
          <Row label="大小" columns>
            <NumberField
              label="宽度"
              prefix="W"
              value={width}
              min={4}
              max={4000}
              onCommit={(value) => patchSettings({ width: value })}
            />
            <NumberField
              label="高度"
              prefix="H"
              value={height}
              min={4}
              max={4000}
              onCommit={(value) => patchSettings({ height: value })}
            />
          </Row>
          <Row label="旋转">
            <NumberField
              label="旋转角度"
              suffix="°"
              value={rotation}
              min={-360}
              max={360}
              onCommit={(value) => onState({ rotationDeg: value })}
            />
          </Row>
        </PropertyGroup>
      ) : null}
      {regions ? (
        <PropertyGroup title="形状">
          <Row label="填充">
            <Color
              label="所选图元填充颜色"
              value={commonFill}
              opacity={
                common(
                  entries.map(({ entity }) => ("fillOpacity" in entity.settings ? entity.settings.fillOpacity : null)),
                ) ?? undefined
              }
              colors={classes.map(({ name, color }) => ({ name, color }))}
              onChange={onFill}
            />
            {fillColors.some((value) => value === null) ? <span className="text-muted-foreground">混合</span> : null}
          </Row>
          <Row label="描边">
            <span className="text-xs text-muted-foreground">可在单个图元中继续调整描边</span>
          </Row>
        </PropertyGroup>
      ) : null}
      <Button size="xs" variant="outline" onClick={() => onState({ locked: true })}>
        锁定所选图元
      </Button>
    </div>
  );
}

function PropertyGroup({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="flex flex-col gap-1.5">
      <h3 className="text-[11px] font-medium text-muted-foreground">{title}</h3>
      {children}
    </section>
  );
}

function LayerIcon({
  entity,
  state,
  src,
}: {
  entity: PositioningEntity;
  state: PositioningState;
  src?: string | null;
}) {
  if (src)
    return (
      <PositioningIcon
        src={src}
        crop={entity.kind !== "CREATURE" && entity.kind !== "WORLD_MARKER"}
        className={cn("size-4", isRoundIcon(entity, state) && "rounded-full")}
      />
    );
  const Icon =
    entity.kind === "CIRCLE"
      ? Circle
      : entity.kind === "CONE"
        ? Triangle
        : entity.kind === "RECTANGLE"
          ? Square
          : entity.kind === "PATH"
            ? MoveUpRight
            : entity.kind === "TEXT"
              ? Type
              : ImageIcon;
  return <Icon aria-hidden="true" />;
}
