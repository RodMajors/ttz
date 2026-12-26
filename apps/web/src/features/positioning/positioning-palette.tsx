"use client";

import { useQuery } from "@tanstack/react-query";
import { bossMechanicTreeSchema } from "@ttz/contracts";
import { type MechanicDifficulty, mechanicDifficultyOptions } from "@ttz/contracts/mechanic-difficulty";
import {
  buildMechanicTree,
  filterMechanicTreeByDifficulty,
  filterMechanicTreeBySearch,
  type MechanicTreeNode,
  mechanicLabel,
} from "@ttz/contracts/mechanic-tree";
import type {
  PositioningBoard,
  PositioningCharacterView,
  PositioningClass,
  PositioningCreature,
  PositioningRole,
  PositioningWorldMarkerView,
} from "@ttz/contracts/positioning";
import {
  ArrowRight,
  BookOpen,
  ChevronDown,
  ChevronRight,
  Circle,
  Highlighter,
  LayoutGrid,
  Minus,
  MousePointer2,
  PawPrint,
  PenLine,
  PieChart,
  Ruler,
  Settings2,
  Square,
  Triangle,
  Type,
} from "lucide-react";
import { Fragment, type RefObject, useId, useState } from "react";
import { Select, SelectContent, SelectGroup, SelectItem, SelectTrigger, SelectValue } from "@/components/app-select";
import { EncounterDescription } from "@/components/encounter-description";
import { Button } from "@/components/ui/button";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";
import { Input } from "@/components/ui/input";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Separator } from "@/components/ui/separator";
import { Switch } from "@/components/ui/switch";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip";
import { apiRequest } from "@/lib/api-client";
import type { Placement } from "./board-store";
import { PositioningIcon } from "./positioning-icon";
import { roleAssets } from "./scene";

const tools = [
  { kind: "CIRCLE", label: "圆形 / 圆环", Icon: Circle },
  { kind: "CONE", label: "扇形", Icon: PieChart },
  { kind: "TRIANGLE", label: "三角形", Icon: Triangle },
  { kind: "RECTANGLE", label: "矩形", Icon: Square },
  { kind: "LINE", label: "线段", Icon: Minus },
  { kind: "ARROW", label: "箭头", Icon: ArrowRight },
  { kind: "PEN", label: "画笔", Icon: PenLine },
  { kind: "FADE_PEN", label: "激光笔", Icon: Highlighter },
  { kind: "TEXT", label: "文字", Icon: Type },
  { kind: "MEASURE", label: "测距", Icon: Ruler },
] as const;

/** 中央画布顶部的绘制工具条；选择工具对应空 tool。 */
export function PositioningToolbar({
  selected,
  onTool,
}: {
  selected: Placement | null;
  onTool: (tool: Placement | null) => void;
}) {
  return (
    <TooltipProvider delayDuration={0} disableHoverableContent>
      <div
        role="toolbar"
        aria-label="绘制工具"
        className="flex h-10 shrink-0 items-center justify-center gap-1 border-b bg-card px-2"
      >
        <ToolButton label="选择" active={selected === null} onClick={() => onTool(null)}>
          <MousePointer2 className="size-4" />
        </ToolButton>
        <Separator orientation="vertical" className="mx-1 h-5" />
        {tools.map(({ kind, label, Icon }) => {
          const placement = { kind } as Placement;
          const active = selected?.kind === kind;
          return (
            <Fragment key={kind}>
              {kind === "PEN" || kind === "MEASURE" ? <Separator orientation="vertical" className="mx-1 h-5" /> : null}
              <ToolButton label={label} active={active} onClick={() => onTool(active ? null : placement)}>
                <Icon className="size-4" />
              </ToolButton>
            </Fragment>
          );
        })}
      </div>
    </TooltipProvider>
  );
}

function ToolButton({
  label,
  active,
  onClick,
  children,
}: {
  label: string;
  active: boolean;
  onClick: () => void;
  children: React.ReactNode;
}) {
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <button
          type="button"
          aria-label={label}
          aria-pressed={active}
          onClick={onClick}
          className={`grid size-8 place-items-center rounded-lg transition-colors hover:bg-accent hover:text-accent-foreground ${active ? "bg-primary/15 text-primary" : "text-muted-foreground"}`}
        >
          {children}
        </button>
      </TooltipTrigger>
      <TooltipContent>{label}</TooltipContent>
    </Tooltip>
  );
}

/** 左侧仅提供可拖入画布的图标素材，不响应点击放置。 */
export function PositioningPalette({
  dragged,
  roster,
  isActivity,
  worldMarkers,
  classes,
  creatures,
  bossId,
}: {
  dragged: RefObject<Placement | null>;
  roster: PositioningCharacterView[];
  isActivity: boolean;
  worldMarkers: PositioningWorldMarkerView[];
  classes: PositioningClass[];
  creatures: PositioningCreature[];
  bossId: PositioningBoard["bossId"];
}) {
  const [search, setSearch] = useState("");
  const [spellSearch, setSpellSearch] = useState("");
  const [spellView, setSpellView] = useState<"GRID" | "TREE">("GRID");
  const [difficulty, setDifficulty] = useState<MechanicDifficulty>("MYTHIC");
  const [showSkillTooltip, setShowSkillTooltip] = useState(true);
  const [treeDefaultExpanded, setTreeDefaultExpanded] = useState(true);
  const settingsId = useId();
  const [rosterPage, setRosterPage] = useState(0);
  const mechanics = useQuery({
    queryKey: ["tactics", "mechanic-tree", bossId],
    enabled: !!bossId,
    queryFn: () => apiRequest(`/tactics/bosses/${bossId}/mechanic-tree`, bossMechanicTreeSchema),
  });
  const sourceTree = buildMechanicTree(mechanics.data?.nodes ?? []);
  const difficultyTree = filterMechanicTreeByDifficulty(sourceTree, difficulty);
  const filteredTree = filterMechanicTreeBySearch(difficultyTree, spellSearch.trim().toLocaleLowerCase());
  const spellNames = new Map([
    ...(mechanics.data?.spellReferences.map((spell) => [spell.spellId, spell.name] as const) ?? []),
    ...(mechanics.data?.nodes.flatMap((node) =>
      node.spellId ? [[node.spellId, node.spellName ?? ""] as const] : [],
    ) ?? []),
  ]);
  const spellDescriptions = new Map(
    mechanics.data?.spellReferences.map((spell) => [spell.spellId, spell.description] as const) ?? [],
  );
  const textures = new Map(
    [
      ...(mechanics.data?.nodes.flatMap((node) => node.inlineTextures) ?? []),
      ...(mechanics.data?.spellReferences.flatMap((spell) => spell.inlineTextures) ?? []),
    ].flatMap((texture) => (texture.url ? [[texture.path, texture.url] as const] : [])),
  );
  const skills = new Map<number, MechanicTreeNode>();
  const collectSkills = (nodes: MechanicTreeNode[]) => {
    for (const node of nodes) {
      if (node.sourceType === 2 && node.spellId && node.icon && !skills.has(node.spellId))
        skills.set(node.spellId, node);
      collectSkills(node.children);
    }
  };
  collectSkills(filteredTree);
  const filtered = roster.filter(({ name, realm, spec }) =>
    [name, realm, spec].some((value) => value?.toLocaleLowerCase().includes(search.trim().toLocaleLowerCase())),
  );

  function asset(label: string, placement: Placement, src: string | null, key = label) {
    return (
      <Tooltip key={key}>
        <TooltipTrigger asChild>
          <button
            type="button"
            draggable
            aria-label={`拖动${label}到画布`}
            onClick={(event) => event.preventDefault()}
            onDragStart={(event) => {
              dragged.current = placement;
              event.dataTransfer.effectAllowed = "copy";
              event.dataTransfer.setData("text/plain", label);
              setEntityDragImage(event.dataTransfer, placement, src, event.currentTarget);
            }}
            onDragEnd={() => {
              dragged.current = null;
            }}
            className="grid aspect-square min-w-0 cursor-grabbing place-items-center rounded-lg p-0.5 text-muted-foreground transition-colors hover:bg-accent hover:text-accent-foreground active:scale-95"
          >
            {src ? (
              <PositioningIcon
                src={src}
                crop={placement.kind !== "CREATURE" && placement.kind !== "WORLD_MARKER"}
                className="size-full"
              />
            ) : placement.kind === "CREATURE" ? (
              <PawPrint aria-hidden="true" className="size-2/3" />
            ) : (
              <span aria-hidden="true" className="text-xs">
                {label.slice(0, 2)}
              </span>
            )}
          </button>
        </TooltipTrigger>
        <TooltipContent>{label}</TooltipContent>
      </Tooltip>
    );
  }

  const rosterPageCount = Math.max(1, Math.ceil(filtered.length / 10));
  const pageIndex = Math.min(rosterPage, rosterPageCount - 1);

  function spellAsset(node: MechanicTreeNode, row = false) {
    if (!node.icon || !node.spellId || node.sourceType !== 2) return null;
    const label = mechanicLabel(node);
    const placement: Placement = { kind: "SPELL", spellId: node.spellId, name: label, iconUrl: node.icon };
    return (
      <Tooltip key={node.spellId}>
        <TooltipTrigger asChild>
          <button
            type="button"
            draggable
            aria-label={`拖动技能${label}到画布`}
            onClick={(event) => event.preventDefault()}
            onDragStart={(event) => {
              dragged.current = placement;
              event.dataTransfer.effectAllowed = "copy";
              event.dataTransfer.setData("text/plain", label);
              setEntityDragImage(event.dataTransfer, placement, node.icon, event.currentTarget);
            }}
            onDragEnd={() => {
              dragged.current = null;
            }}
            className={
              row
                ? "flex min-w-0 flex-1 cursor-grabbing items-center gap-1 rounded p-0.5 text-left hover:bg-accent"
                : "grid aspect-square min-w-0 cursor-grabbing place-items-center rounded-lg p-0.5 hover:bg-accent"
            }
          >
            <PositioningIcon src={node.icon} className={row ? "size-6" : "size-full"} />
            {row ? <span className="truncate text-xs">{label}</span> : null}
          </button>
        </TooltipTrigger>
        {showSkillTooltip ? (
          <TooltipContent side="right" className="pointer-events-none w-72 p-3">
            <div className="flex items-start gap-3">
              <PositioningIcon src={node.icon} className="size-12 rounded" />
              <div className="min-w-0">
                <p className="truncate font-medium">{label}</p>
                <div className="mt-2 line-clamp-6 text-xs text-background/80">
                  <EncounterDescription
                    value={spellDescriptions.get(node.spellId) ?? null}
                    spellsById={spellNames}
                    spellDescriptionsById={spellDescriptions}
                    texturesByPath={textures}
                    difficulty={difficulty}
                    rootSpellId={node.spellId}
                  />
                </div>
              </div>
            </div>
          </TooltipContent>
        ) : null}
      </Tooltip>
    );
  }

  return (
    <TooltipProvider delayDuration={0} disableHoverableContent>
      <aside
        className="flex min-h-0 flex-1 flex-col overflow-hidden border-b bg-card lg:border-r lg:border-b-0"
        aria-label="站位素材"
      >
        <div className="flex shrink-0 flex-col gap-1 border-b p-2">
          <h2 className="text-sm font-semibold">素材面板</h2>
          <section className="flex flex-col gap-0.5" aria-label="职责素材">
            <h3 className="text-xs font-medium text-muted-foreground">职责</h3>
            <div className="grid grid-cols-5 gap-0.5">
              {(Object.keys(roleAssets) as PositioningRole[]).map((role) =>
                asset(roleAssets[role].label, { kind: "ROLE", role }, roleAssets[role].icon),
              )}
            </div>
          </section>
          {!isActivity && classes.length ? (
            <section className="flex flex-col gap-0.5" aria-label="职业素材">
              <h3 className="text-xs text-muted-foreground">职业</h3>
              <div className="grid grid-cols-5 gap-0.5">
                {classes
                  .filter(({ iconUrl }) => iconUrl)
                  .map((entry) =>
                    asset(
                      entry.name,
                      {
                        kind: "CLASS",
                        classId: entry.id,
                        name: entry.name,
                        iconUrl: entry.iconUrl,
                        color: entry.color,
                      },
                      entry.iconUrl,
                    ),
                  )}
              </div>
            </section>
          ) : null}
          <section className="flex flex-col gap-0.5" aria-label="团队光柱素材">
            <h3 className="text-xs font-medium text-muted-foreground">团队光柱</h3>
            <div className="grid grid-cols-5 gap-0.5">
              {worldMarkers.map((marker) =>
                asset(marker.label, { kind: "WORLD_MARKER", number: marker.number }, marker.iconUrl),
              )}
            </div>
          </section>
          {isActivity ? (
            <section className="mt-2 flex flex-col gap-2" aria-label="本场出战角色素材">
              <h3 className="text-xs font-medium text-muted-foreground">本场出战 · {roster.length}</h3>
              <Input
                value={search}
                onChange={(event) => {
                  setSearch(event.target.value);
                  setRosterPage(0);
                }}
                aria-label="搜索出战角色"
                placeholder="名称、服务器或专精"
              />
              <div className="grid grid-cols-5 gap-0.5">
                {filtered
                  .slice(pageIndex * 10, pageIndex * 10 + 10)
                  .map((player) =>
                    asset(
                      `${player.name} · ${player.realm}${player.spec ? ` · ${player.spec}` : ""}`,
                      { kind: "PLAYER", signupId: player.signupId, name: player.name, color: player.color },
                      player.iconUrl,
                      player.signupId,
                    ),
                  )}
              </div>
              {rosterPageCount > 1 ? (
                <div className="flex items-center justify-between gap-1 text-xs">
                  <Button
                    type="button"
                    size="xs"
                    variant="ghost"
                    disabled={pageIndex === 0}
                    onClick={() => setRosterPage(pageIndex - 1)}
                  >
                    上一页
                  </Button>
                  <span>
                    {pageIndex + 1} / {rosterPageCount}
                  </span>
                  <Button
                    type="button"
                    size="xs"
                    variant="ghost"
                    disabled={pageIndex + 1 === rosterPageCount}
                    onClick={() => setRosterPage(pageIndex + 1)}
                  >
                    下一页
                  </Button>
                </div>
              ) : null}
              {filtered.length === 0 ? (
                <p className="py-1 text-xs text-muted-foreground">
                  {roster.length ? "没有符合条件的角色" : "最终名单暂无已确认的出战角色"}
                </p>
              ) : null}
            </section>
          ) : null}
        </div>
        <section
          className="positioning-scrollbar flex min-h-0 flex-1 flex-col gap-2 overflow-y-auto p-2"
          aria-label="资产面板"
        >
          <h2 className="text-sm font-semibold">资产面板</h2>
          {creatures.length ? (
            <section aria-label="生物素材" className="flex flex-col gap-0.5">
              <h3 className="text-xs text-muted-foreground">生物</h3>
              <div className="grid grid-cols-5 gap-0.5">
                {creatures.map((creature) =>
                  asset(
                    creature.name,
                    {
                      kind: "CREATURE",
                      creatureId: creature.id,
                      creatureSource: creature.source,
                      name: creature.name,
                      gifUrl: creature.gifUrl,
                    },
                    creature.gifUrl,
                    `${creature.source}:${creature.id}`,
                  ),
                )}
              </div>
            </section>
          ) : null}
          <h3 className="text-xs font-medium text-muted-foreground">技能</h3>
          <Input
            value={spellSearch}
            onChange={(event) => setSpellSearch(event.target.value)}
            aria-label="搜索技能素材"
            placeholder="搜索技能名称"
          />
          <div className="flex items-center justify-end gap-1">
            <div className="flex items-center justify-end gap-1">
              <Tooltip>
                <TooltipTrigger asChild>
                  <button
                    type="button"
                    aria-label="图标视图"
                    aria-pressed={spellView === "GRID"}
                    onClick={() => setSpellView("GRID")}
                    className={`grid size-7 place-items-center rounded-md ${spellView === "GRID" ? "bg-background text-foreground shadow-xs" : "text-muted-foreground"}`}
                  >
                    <LayoutGrid className="size-4" />
                  </button>
                </TooltipTrigger>
                <TooltipContent>图标视图</TooltipContent>
              </Tooltip>
              <Tooltip>
                <TooltipTrigger asChild>
                  <button
                    type="button"
                    aria-label="手册树"
                    aria-pressed={spellView === "TREE"}
                    onClick={() => setSpellView("TREE")}
                    className={`grid size-7 place-items-center rounded-md ${spellView === "TREE" ? "bg-background text-foreground shadow-xs" : "text-muted-foreground"}`}
                  >
                    <BookOpen className="size-4" />
                  </button>
                </TooltipTrigger>
                <TooltipContent>手册树</TooltipContent>
              </Tooltip>
              <Select
                className="ml-auto w-28"
                aria-label="技能难度"
                value={difficulty}
                onValueChange={(value) => setDifficulty(value as MechanicDifficulty)}
              >
                <SelectTrigger aria-label="技能难度" size="sm" className="w-28 min-w-0 text-xs">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent className="w-32 min-w-32">
                  <SelectGroup>
                    {mechanicDifficultyOptions.map((option) => (
                      <SelectItem key={option.value} value={option.value} textValue={option.label}>
                        {option.label}
                      </SelectItem>
                    ))}
                  </SelectGroup>
                </SelectContent>
              </Select>
              <Popover>
                <PopoverTrigger asChild>
                  <button
                    type="button"
                    aria-label="技能展示设置"
                    className="grid size-7 place-items-center rounded-md text-muted-foreground hover:bg-accent hover:text-accent-foreground"
                  >
                    <Settings2 className="size-4" />
                  </button>
                </PopoverTrigger>
                <PopoverContent align="end" aria-label="技能展示设置" className="w-48">
                  <label
                    htmlFor={`${settingsId}-tooltip`}
                    className="flex items-center justify-between gap-4 px-2 py-1.5 text-xs"
                  >
                    展示技能提示
                    <Switch
                      id={`${settingsId}-tooltip`}
                      size="sm"
                      checked={showSkillTooltip}
                      onCheckedChange={setShowSkillTooltip}
                    />
                  </label>
                  <label
                    htmlFor={`${settingsId}-expand`}
                    className="flex items-center justify-between gap-4 px-2 py-1.5 text-xs"
                  >
                    {treeDefaultExpanded ? "折叠手册树" : "展开手册树"}
                    <Switch
                      id={`${settingsId}-expand`}
                      size="sm"
                      checked={treeDefaultExpanded}
                      onCheckedChange={setTreeDefaultExpanded}
                    />
                  </label>
                </PopoverContent>
              </Popover>
            </div>
          </div>
          {!bossId ? (
            <p className="text-xs text-muted-foreground">选择 Boss 后显示专属资产</p>
          ) : mechanics.isPending ? (
            <p className="py-2 text-xs text-muted-foreground">正在加载技能目录…</p>
          ) : mechanics.isError ? (
            <p role="status" className="py-2 text-xs text-destructive">
              技能手册加载失败：{mechanics.error.message}
            </p>
          ) : spellView === "GRID" ? (
            <div className="grid grid-cols-5 gap-0.5">{[...skills.values()].map((node) => spellAsset(node))}</div>
          ) : (
            <div className="flex flex-col gap-1.5">
              {filteredTree.map((node) => (
                <MechanicAssetNode
                  key={`${node.id}-${treeDefaultExpanded}`}
                  node={node}
                  depth={0}
                  defaultExpanded={treeDefaultExpanded}
                  renderSkill={(node) => spellAsset(node, true)}
                />
              ))}
            </div>
          )}
          {!mechanics.isPending && !mechanics.isError && !skills.size ? (
            <p className="py-2 text-xs text-muted-foreground">没有找到可用技能图标</p>
          ) : null}
        </section>
      </aside>
    </TooltipProvider>
  );
}

/** 为原生拖放构造和画布实体一致的图标预览，而不是只拖动素材按钮里的小图标。 */
function setEntityDragImage(transfer: DataTransfer, placement: Placement, src: string | null, source: HTMLElement) {
  const size = placement.kind === "CREATURE" ? 88 : placement.kind === "WORLD_MARKER" ? 44 : 48;
  const round = ["CREATURE", "PLAYER", "SPEC", "CLASS"].includes(placement.kind);
  const color =
    placement.kind === "CREATURE"
      ? "#000000"
      : placement.kind === "PLAYER"
        ? placement.color
        : placement.kind === "SPEC"
          ? (placement.classColor ?? undefined)
          : placement.kind === "CLASS"
            ? (placement.color ?? undefined)
            : undefined;
  const ghost = document.createElement("div");
  Object.assign(ghost.style, {
    position: "fixed",
    left: "-10000px",
    top: "0",
    width: `${size}px`,
    height: `${size}px`,
    display: "grid",
    placeItems: "center",
    overflow: "hidden",
    borderRadius: round ? "50%" : "4px",
    background: placement.kind === "CREATURE" ? "#000000" : "transparent",
    border: placement.kind === "CREATURE" ? "1px solid #000000" : color ? `2px solid ${color}` : "none",
    boxSizing: "border-box",
  });

  const original = source.querySelector<HTMLImageElement>("[data-positioning-icon] img");
  if (src) {
    const image = (original?.cloneNode(false) as HTMLImageElement | undefined) ?? document.createElement("img");
    image.src = src;
    image.alt = "";
    image.draggable = false;
    Object.assign(image.style, {
      width: "100%",
      height: "100%",
      objectFit: placement.kind === "CREATURE" ? "fill" : "contain",
      transform: placement.kind === "CREATURE" || placement.kind === "WORLD_MARKER" ? "none" : "scale(1.14)",
      borderRadius: round ? "50%" : "0",
    });
    ghost.append(image);
  } else {
    const fallback = document.createElement("span");
    fallback.textContent = placement.kind === "CREATURE" ? placement.name.slice(0, 2) : "";
    fallback.style.color = "white";
    fallback.style.fontSize = "12px";
    ghost.append(fallback);
  }

  document.body.append(ghost);
  transfer.setDragImage(ghost, size / 2, size / 2);
  window.setTimeout(() => ghost.remove(), 0);
}

function MechanicAssetNode({
  node,
  depth,
  defaultExpanded,
  renderSkill,
}: {
  node: MechanicTreeNode;
  depth: number;
  defaultExpanded: boolean;
  renderSkill: (node: MechanicTreeNode) => React.ReactNode;
}) {
  const [expanded, setExpanded] = useState(defaultExpanded);
  const label = mechanicLabel(node);
  const hasChildren = node.children.length > 0;
  return (
    <Collapsible open={expanded} onOpenChange={setExpanded}>
      <div className="flex min-w-0 items-center gap-1" style={{ paddingInlineStart: `${Math.min(depth, 5) * 0.6}rem` }}>
        {hasChildren ? (
          <CollapsibleTrigger asChild>
            <button
              type="button"
              className="grid size-6 shrink-0 place-items-center rounded hover:bg-accent"
              aria-label={`${expanded ? "折叠" : "展开"}${label}`}
            >
              {expanded ? <ChevronDown className="size-3.5" /> : <ChevronRight className="size-3.5" />}
            </button>
          </CollapsibleTrigger>
        ) : (
          <span className="size-6 shrink-0" />
        )}
        {renderSkill(node) ?? (
          <span className="min-w-0 flex-1 truncate text-xs" title={label}>
            {label}
          </span>
        )}
      </div>
      {hasChildren ? (
        <CollapsibleContent>
          <div className="flex flex-col gap-0.5">
            {node.children.map((child) => (
              <MechanicAssetNode
                key={child.id}
                node={child}
                depth={depth + 1}
                defaultExpanded={defaultExpanded}
                renderSkill={renderSkill}
              />
            ))}
          </div>
        </CollapsibleContent>
      ) : null}
    </Collapsible>
  );
}
