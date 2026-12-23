"use client";

import { useQuery } from "@tanstack/react-query";
import { bossMechanicTreeSchema } from "@ttz/contracts";
import { type MechanicDifficulty, mechanicDifficultyOptions } from "@ttz/contracts/mechanic-difficulty";
import {
  buildMechanicTree,
  filterMechanicTreeByDifficulty,
  filterMechanicTreeBySearch,
  type Mechanic,
  type MechanicTreeNode,
  mechanicLabel,
} from "@ttz/contracts/mechanic-tree";
import { Check, ChevronDown, ChevronRight, CircleAlert, ListTree, Search, X } from "lucide-react";
import { useMemo, useState } from "react";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/app-dialog";
import { Select, SelectContent, SelectGroup, SelectItem, SelectTrigger, SelectValue } from "@/components/app-select";
import { EncounterDescription } from "@/components/encounter-description";
import { GameIcon } from "@/components/game-icon";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";
import { Input } from "@/components/ui/input";
import { ScrollArea } from "@/components/ui/scroll-area";
import { Skeleton } from "@/components/ui/skeleton";
import { apiRequest } from "@/lib/api-client";

export type EncounterMechanicSelection = Pick<Mechanic, "id" | "title" | "spellId" | "spellName" | "icon">;

/** 以树形手册选择一个 Boss 阶段、实体或具体技能机制。 */
export function EncounterMechanicPicker({
  bossId,
  value,
  selected,
  onChange,
}: {
  bossId: string;
  value: number | null;
  selected: EncounterMechanicSelection | null;
  onChange: (mechanic: EncounterMechanicSelection | null) => void;
}) {
  const [open, setOpen] = useState(false);
  const [search, setSearch] = useState("");
  const [difficulty, setDifficulty] = useState<MechanicDifficulty>("MYTHIC");
  const mechanics = useQuery({
    queryKey: ["tactics", "mechanic-tree", bossId],
    queryFn: () => apiRequest(`/tactics/bosses/${bossId}/mechanic-tree`, bossMechanicTreeSchema),
    enabled: open,
  });
  const tree = useMemo(() => buildMechanicTree(mechanics.data?.nodes ?? []), [mechanics.data]);
  const difficultyTree = useMemo(() => filterMechanicTreeByDifficulty(tree, difficulty), [tree, difficulty]);
  const filteredTree = useMemo(
    () => filterMechanicTreeBySearch(difficultyTree, search.trim().toLocaleLowerCase()),
    [difficultyTree, search],
  );
  const spellsById = useMemo(
    () =>
      new Map([
        ...(mechanics.data?.spellReferences.map((spell) => [spell.spellId, spell.name] as const) ?? []),
        ...(mechanics.data?.nodes.flatMap((mechanic) =>
          mechanic.spellId ? [[mechanic.spellId, mechanic.spellName ?? ""] as const] : [],
        ) ?? []),
      ]),
    [mechanics.data],
  );
  const spellDescriptionsById = useMemo(
    () => new Map(mechanics.data?.spellReferences.map((spell) => [spell.spellId, spell.description] as const) ?? []),
    [mechanics.data],
  );
  const texturesByPath = useMemo(
    () =>
      new Map(
        [
          ...(mechanics.data?.nodes.flatMap((mechanic) => mechanic.inlineTextures) ?? []),
          ...(mechanics.data?.spellReferences.flatMap((spell) => spell.inlineTextures) ?? []),
        ].flatMap((texture) => (texture.url ? [[texture.path, texture.url] as const] : [])),
      ),
    [mechanics.data],
  );

  const selectedLabel = selected ? mechanicLabel(selected) : null;

  return (
    <>
      <Button
        type="button"
        variant="outline"
        className="h-auto min-h-9 w-full justify-start gap-2 py-2 text-left font-normal"
        onClick={() => {
          setSearch("");
          setOpen(true);
        }}
      >
        {selected?.icon ? (
          <GameIcon src={selected.icon} alt="" className="size-5 rounded-sm object-cover" />
        ) : (
          <ListTree />
        )}
        <span className="min-w-0 flex-1 truncate">{selectedLabel ?? "选择 Boss 阶段或技能机制"}</span>
        <ChevronDown className="text-muted-foreground" />
      </Button>

      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="grid h-[88dvh] max-h-[88dvh] grid-rows-[auto_auto_minmax(0,1fr)] gap-3 sm:max-w-3xl">
          <DialogHeader>
            <DialogTitle>战斗阶段与技能手册</DialogTitle>
            <DialogDescription>
              展开章节查看技能说明；点选右侧按钮将章节关联到预案。动态数值公式会以参数提示呈现。
            </DialogDescription>
          </DialogHeader>

          <div className="flex min-w-0 items-center gap-2">
            <Search className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
            <Input
              aria-label="搜索阶段和技能"
              value={search}
              onChange={(event) => setSearch(event.target.value)}
              placeholder={`搜索${mechanicDifficultyOptions.find((option) => option.value === difficulty)?.label ?? ""}阶段、技能名称或说明`}
              className="min-w-0 flex-1"
            />
            {value !== null ? (
              <Button
                type="button"
                variant="ghost"
                size="icon-sm"
                aria-label="清除机制关联"
                onClick={() => {
                  onChange(null);
                  setOpen(false);
                }}
              >
                <X />
              </Button>
            ) : null}
            <span id="mechanic-difficulty-label" className="sr-only">
              技能手册难度筛选
            </span>
            <Select
              aria-label="技能手册难度筛选"
              className="w-28 shrink-0 sm:w-32"
              value={difficulty}
              onValueChange={(value) => setDifficulty(value as MechanicDifficulty)}
            >
              <SelectTrigger aria-labelledby="mechanic-difficulty-label" className="w-full">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectGroup>
                  {mechanicDifficultyOptions.map((option) => (
                    <SelectItem key={option.value} value={option.value}>
                      {option.label}
                    </SelectItem>
                  ))}
                </SelectGroup>
              </SelectContent>
            </Select>
          </div>

          {mechanics.isPending ? (
            <div className="flex flex-col gap-2 py-2">
              <Skeleton className="h-12 w-full" />
              <Skeleton className="h-12 w-full" />
              <Skeleton className="h-12 w-full" />
            </div>
          ) : mechanics.error ? (
            <Alert variant="destructive">
              <CircleAlert />
              <AlertTitle>技能手册加载失败</AlertTitle>
              <AlertDescription>{mechanics.error.message}</AlertDescription>
            </Alert>
          ) : mechanics.data?.nodes.length ? (
            <ScrollArea className="h-full min-h-0 w-full overflow-hidden rounded-md border">
              <div className="flex flex-col gap-1 p-2">
                {filteredTree.length ? (
                  filteredTree.map((node) => (
                    <MechanicTreeRow
                      key={node.id}
                      node={node}
                      depth={0}
                      expandAll={Boolean(search.trim())}
                      difficulty={difficulty}
                      selectedId={value}
                      spellsById={spellsById}
                      spellDescriptionsById={spellDescriptionsById}
                      texturesByPath={texturesByPath}
                      onSelect={(mechanic) => {
                        onChange(mechanic);
                        setOpen(false);
                      }}
                    />
                  ))
                ) : (
                  <p className="p-6 text-center text-sm text-muted-foreground">
                    {search.trim() ? "当前难度下没有匹配的阶段或技能。" : "当前难度下没有适用的阶段或技能。"}
                  </p>
                )}
              </div>
            </ScrollArea>
          ) : (
            <div className="rounded-md border p-6 text-center text-sm text-muted-foreground">
              当前 Boss 没有已映射的技能手册资料。
            </div>
          )}
        </DialogContent>
      </Dialog>
    </>
  );
}

function MechanicTreeRow({
  node,
  depth,
  expandAll,
  difficulty,
  selectedId,
  spellsById,
  spellDescriptionsById,
  texturesByPath,
  onSelect,
}: {
  node: MechanicTreeNode;
  depth: number;
  expandAll: boolean;
  difficulty: MechanicDifficulty;
  selectedId: number | null;
  spellsById: ReadonlyMap<number, string>;
  spellDescriptionsById: ReadonlyMap<number, string | null>;
  texturesByPath: ReadonlyMap<string, string>;
  onSelect: (mechanic: EncounterMechanicSelection) => void;
}) {
  const [expanded, setExpanded] = useState(depth === 0);
  const hasDetails = Boolean(node.bodyText?.trim());
  const canExpand = node.children.length > 0 || hasDetails;
  const label = mechanicLabel(node);
  const icon = node.sourceType === 2 ? node.icon : null;
  const isSelected = selectedId === node.id;

  return (
    <Collapsible open={expandAll || expanded} onOpenChange={setExpanded}>
      <div
        className="group flex min-w-0 items-center gap-2 rounded-md px-2 py-1.5 hover:bg-muted/60 data-[selected=true]:bg-primary/5"
        data-selected={isSelected}
        style={{ marginInlineStart: `min(${depth * 1.1}rem, 5rem)` }}
      >
        {canExpand ? (
          <CollapsibleTrigger asChild>
            <Button
              type="button"
              size="icon-sm"
              variant="ghost"
              aria-label={`${expandAll || expanded ? "折叠" : "展开"}${label}`}
              className="size-7 shrink-0"
            >
              {expandAll || expanded ? <ChevronDown /> : <ChevronRight />}
            </Button>
          </CollapsibleTrigger>
        ) : (
          <span className="size-7 shrink-0" aria-hidden="true" />
        )}

        {icon ? <GameIcon src={icon} alt="" className="size-7 shrink-0 rounded-sm object-cover" /> : null}
        <button
          type="button"
          className="min-w-0 flex-1 truncate text-left text-sm font-medium outline-none focus-visible:rounded-sm focus-visible:ring-2 focus-visible:ring-ring"
          onClick={() => canExpand && setExpanded((current) => !current)}
          title={label}
        >
          {label}
        </button>
        <Button
          type="button"
          size="sm"
          variant={isSelected ? "secondary" : "ghost"}
          className="shrink-0"
          onClick={() => onSelect(node)}
        >
          {isSelected ? <Check data-icon="inline-start" /> : null}
          {isSelected ? "已关联" : "关联"}
        </Button>
      </div>

      {canExpand ? (
        <CollapsibleContent>
          {hasDetails ? (
            <div className="pb-2 pl-12 pr-2 pt-1" style={{ marginInlineStart: `min(${depth * 1.1}rem, 5rem)` }}>
              <EncounterDescription
                value={node.bodyText}
                spellsById={spellsById}
                spellDescriptionsById={spellDescriptionsById}
                texturesByPath={texturesByPath}
                difficulty={difficulty}
                rootSpellId={node.spellId}
              />
            </div>
          ) : null}
          {node.children.length ? (
            <div className="flex flex-col gap-1">
              {node.children.map((child) => (
                <MechanicTreeRow
                  key={child.id}
                  node={child}
                  depth={depth + 1}
                  expandAll={expandAll}
                  difficulty={difficulty}
                  selectedId={selectedId}
                  spellsById={spellsById}
                  spellDescriptionsById={spellDescriptionsById}
                  texturesByPath={texturesByPath}
                  onSelect={onSelect}
                />
              ))}
            </div>
          ) : null}
        </CollapsibleContent>
      ) : null}
    </Collapsible>
  );
}
