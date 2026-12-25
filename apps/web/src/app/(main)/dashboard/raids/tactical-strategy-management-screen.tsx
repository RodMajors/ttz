"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  authUserSchema,
  bossStrategyCreateInputSchema,
  bossStrategyDefaultDtoSchema,
  bossStrategyDtoSchema,
  bossStrategyItemArchivedDtoSchema,
  bossStrategyItemDtoSchema,
  bossStrategyItemInputSchema,
  bossStrategyManagementSchema,
  bossStrategyStatusDtoSchema,
  bossStrategyUpdateInputSchema,
  gameSpellSearchResultSchema,
  raidCatalogSchema,
  strategyTaskCatalogSchema,
} from "@ttz/contracts";
import {
  Archive,
  ArrowLeft,
  Check,
  ChevronDown,
  ChevronRight,
  CircleAlert,
  Pencil,
  Plus,
  RotateCcw,
  ShieldCheck,
  Trash2,
} from "lucide-react";
import Link from "next/link";
import { type FormEvent, useDeferredValue, useState } from "react";
import { toast } from "sonner";
import type { z } from "zod";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/app-dialog";
import { Select, SelectContent, SelectGroup, SelectItem, SelectTrigger, SelectValue } from "@/components/app-select";
import { GameIcon } from "@/components/game-icon";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader } from "@/components/ui/card";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";
import { Empty, EmptyDescription, EmptyHeader, EmptyTitle } from "@/components/ui/empty";
import { Field, FieldGroup, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { Spinner } from "@/components/ui/spinner";
import { Textarea } from "@/components/ui/textarea";
import { OpenPositioningTemplate } from "@/features/positioning/positioning-entry";
import { apiRequest } from "@/lib/api-client";
import { EncounterMechanicPicker, type EncounterMechanicSelection } from "./_components/encounter-mechanic-picker";

type ManagedStrategy = z.infer<typeof bossStrategyManagementSchema>[number];
type StrategyItem = ManagedStrategy["items"][number];
type Raid = z.infer<typeof raidCatalogSchema>[number];
type StrategyItemInput = z.infer<typeof bossStrategyItemInputSchema>;
const strategyItemKindLabels = {
  POSITIONING: "站位预设",
  ASSIGNMENT: "普通分配",
  SEQUENCE: "顺序任务",
  TIMELINE: "时序任务",
} as const;

/** 管理直接绑定 Boss 的战术预案与内容项。 */
export function TacticalStrategyManagementScreen({ raidId, strategyId }: { raidId: string; strategyId?: string }) {
  const client = useQueryClient();
  const me = useQuery({ queryKey: ["auth", "me"], queryFn: () => apiRequest("/auth/me", authUserSchema) });
  const catalog = useQuery({
    queryKey: ["raid-progress", "catalog"],
    queryFn: () => apiRequest("/raid-progress/catalog", raidCatalogSchema),
  });
  const raid = catalog.data?.find((entry) => entry.id === raidId);
  const strategies = useQuery({
    queryKey: ["tactics", "management", raidId],
    queryFn: () => apiRequest("/tactics/strategies/manage", bossStrategyManagementSchema),
    enabled: (me.data?.privilege ?? 0) >= 1,
  });
  const refresh = async () => {
    await Promise.all([
      client.invalidateQueries({ queryKey: ["tactics"] }),
      client.invalidateQueries({ queryKey: ["raid-progress", "catalog"] }),
    ]);
  };

  if (me.isPending || catalog.isPending || ((me.data?.privilege ?? 0) >= 1 && strategies.isPending)) {
    return (
      <div className="flex flex-col gap-4">
        <Skeleton className="h-12 w-72" />
        <Skeleton className="h-72 w-full" />
      </div>
    );
  }
  const error = me.error ?? catalog.error ?? strategies.error;
  if (error) {
    return (
      <Alert variant="destructive">
        <CircleAlert />
        <AlertTitle>新版战术方案加载失败</AlertTitle>
        <AlertDescription>{error.message}。请确认 expand 数据库迁移已经由管理员执行。</AlertDescription>
      </Alert>
    );
  }
  if ((me.data?.privilege ?? 0) < 1) {
    return (
      <Alert variant="destructive">
        <ShieldCheck />
        <AlertTitle>仅管理员可管理战术方案</AlertTitle>
        <AlertDescription>活动中引用的战术内容仍可按当前权限查看。</AlertDescription>
      </Alert>
    );
  }

  if (!raid) {
    return (
      <Alert variant="destructive">
        <CircleAlert />
        <AlertTitle>未找到团本</AlertTitle>
        <AlertDescription>
          <Link className="underline underline-offset-4" href="/dashboard/raids">
            返回团本目录
          </Link>
        </AlertDescription>
      </Alert>
    );
  }

  const list = (strategies.data ?? []).filter((strategy) => strategy.raidId === raidId);
  const selectedStrategy = strategyId ? list.find((strategy) => strategy.id === strategyId) : undefined;
  const selectedBoss = selectedStrategy ? raid?.bosses.find((boss) => boss.id === selectedStrategy.bossId) : undefined;
  const grouped = new Map<string, ManagedStrategy[]>();
  for (const strategy of list) grouped.set(strategy.bossId, [...(grouped.get(strategy.bossId) ?? []), strategy]);

  if (strategyId) {
    if (!raid || !selectedStrategy || !selectedBoss) {
      return (
        <Alert variant="destructive">
          <CircleAlert />
          <AlertTitle>未找到战术预案</AlertTitle>
          <AlertDescription>该预案不存在，或不属于当前团本。</AlertDescription>
        </Alert>
      );
    }

    return <StrategyDetail raid={raid} boss={selectedBoss} strategy={selectedStrategy} onChanged={refresh} />;
  }

  return (
    <div className="flex flex-col gap-5">
      <div className="flex flex-wrap items-center gap-3">
        <Button asChild variant="ghost" size="sm">
          <Link href="/dashboard/raids">
            <ArrowLeft data-icon="inline-start" />
            返回团本目录
          </Link>
        </Button>
        <div>
          <p className="text-sm text-muted-foreground">{raid?.name ?? "团本"}</p>
          <h1 className="text-3xl font-semibold tracking-tight">战术预案管理</h1>
        </div>
      </div>
      <Alert>
        <ShieldCheck />
        <AlertTitle>Boss 级战术预案</AlertTitle>
        <AlertDescription>
          预案直接归属于 Boss；内容项使用稳定 ID。本场人员安排与笔记由活动独立保存。归档预案不会破坏既有活动执行记录。
        </AlertDescription>
      </Alert>
      {list.length === 0 ? (
        <Empty className="min-h-48 border">
          <EmptyHeader>
            <EmptyTitle>还没有新版战术预案</EmptyTitle>
            <EmptyDescription>在对应 Boss 下创建预案，之后可添加站位、分配、顺序与时序内容项。</EmptyDescription>
          </EmptyHeader>
        </Empty>
      ) : null}
      {raid ? <RaidSection raid={raid} strategies={grouped} onChanged={refresh} /> : null}
    </div>
  );
}

function RaidSection({
  raid,
  strategies,
  onChanged,
}: {
  raid: Raid;
  strategies: Map<string, ManagedStrategy[]>;
  onChanged: () => Promise<void>;
}) {
  return (
    <Card>
      <CardHeader className="flex items-center justify-center gap-4">
        <GameIcon src={raid.icon} className="size-16 object-contain" />
        <div className="text-center">
          <h2 className="text-2xl font-bold">{raid.name}</h2>
          <CardDescription>每个 Boss 可维护多套可复用战术预案</CardDescription>
        </div>
      </CardHeader>
      <CardContent className="flex flex-col gap-5">
        {raid.bosses.map((boss) => (
          <BossStrategyGroup
            key={boss.id}
            raidId={raid.id}
            boss={boss}
            strategies={strategies.get(boss.id) ?? []}
            onChanged={onChanged}
          />
        ))}
      </CardContent>
    </Card>
  );
}

function BossStrategyGroup({
  raidId,
  boss,
  strategies,
  onChanged,
}: {
  raidId: string;
  boss: Raid["bosses"][number];
  strategies: ManagedStrategy[];
  onChanged: () => Promise<void>;
}) {
  const [open, setOpen] = useState(false);
  return (
    <Collapsible open={open} onOpenChange={setOpen} className="border-t pt-3">
      <div className="flex min-w-0 flex-wrap items-center justify-between gap-3">
        <CollapsibleTrigger asChild>
          <Button
            type="button"
            variant="ghost"
            size="lg"
            aria-expanded={open}
            className="h-auto min-w-0 flex-1 justify-start gap-3 rounded-md py-2 text-left"
          >
            {open ? (
              <ChevronDown className="size-4 shrink-0 text-muted-foreground" />
            ) : (
              <ChevronRight className="size-4 shrink-0 text-muted-foreground" />
            )}
            <GameIcon src={boss.icon} className="w-16 shrink-0 object-contain" />
            <span className="min-w-0">
              <span className="block truncate text-base font-semibold">{boss.name}</span>
              <span className="block text-sm text-muted-foreground">{strategies.length} 套预案 · 点击展开</span>
            </span>
          </Button>
        </CollapsibleTrigger>
        <div className="flex shrink-0 flex-wrap items-center gap-2">
          <Button asChild size="sm" variant="outline">
            <Link href={`/dashboard/raids/${encodeURIComponent(raidId)}/bosses/${encodeURIComponent(boss.id)}`}>
              Boss 管理
            </Link>
          </Button>
          <CreateStrategyDialog bossId={boss.id} onChanged={onChanged} />
        </div>
      </div>
      <CollapsibleContent>
        <div className="mt-3 flex flex-col gap-1.5 pl-7">
          {strategies.length ? (
            strategies.map((strategy) => (
              <StrategyCard key={strategy.id} raidId={raidId} strategy={strategy} onChanged={onChanged} />
            ))
          ) : (
            <p className="rounded-md border border-dashed px-3 py-2 text-sm text-muted-foreground">
              该 Boss 尚无战术预案
            </p>
          )}
        </div>
      </CollapsibleContent>
    </Collapsible>
  );
}

function StrategyCard({
  raidId,
  strategy,
  onChanged,
}: {
  raidId: string;
  strategy: ManagedStrategy;
  onChanged: () => Promise<void>;
}) {
  const changeStatus = useMutation({
    mutationFn: (status: "ACTIVE" | "ARCHIVED") =>
      apiRequest(`/tactics/strategies/${strategy.id}/status`, bossStrategyStatusDtoSchema, {
        method: "PATCH",
        body: JSON.stringify({ status }),
      }),
    onSuccess: async () => {
      toast.success(strategy.status === "ACTIVE" ? "预案已归档" : "预案已恢复");
      await onChanged();
    },
    onError: (reason) => toast.error("预案状态更新失败", { description: reason.message }),
  });
  const setDefault = useMutation({
    mutationFn: (strategyId: string | null) =>
      apiRequest(`/tactics/bosses/${strategy.bossId}/default-strategy`, bossStrategyDefaultDtoSchema, {
        method: "PUT",
        body: JSON.stringify({ strategyId }),
      }),
    onSuccess: async () => {
      toast.success("默认预案已更新");
      await onChanged();
    },
    onError: (reason) => toast.error("默认预案更新失败", { description: reason.message }),
  });

  return (
    <div className="flex min-w-[42rem] items-center justify-between gap-3 rounded-md border bg-card px-3 py-2">
      <div className="flex min-w-0 items-center gap-2">
        <Link
          className="truncate font-medium underline-offset-4 hover:underline"
          href={`/dashboard/raids/${encodeURIComponent(raidId)}/strategies/${encodeURIComponent(strategy.id)}`}
        >
          {strategy.name}
        </Link>
        <Badge variant={strategy.status === "ACTIVE" ? "outline" : "secondary"}>
          {strategy.status === "ACTIVE" ? "启用" : "已归档"}
        </Badge>
        {strategy.isDefault ? (
          <Badge>
            <Check data-icon="inline-start" />
            默认
          </Badge>
        ) : null}
        <span className="shrink-0 text-xs text-muted-foreground">
          {strategy.items.filter((item) => !item.archivedAt).length} 项
        </span>
      </div>
      <div className="flex shrink-0 items-center gap-1.5">
        <StrategyInfoDialog strategy={strategy} onChanged={onChanged} />
        {strategy.status === "ACTIVE" && !strategy.isDefault ? (
          <Button
            size="sm"
            variant="outline"
            disabled={setDefault.isPending}
            onClick={() => setDefault.mutate(strategy.id)}
          >
            <Check data-icon="inline-start" />
            设为默认
          </Button>
        ) : null}
        {strategy.status === "ACTIVE" ? (
          <Button
            size="sm"
            variant="outline"
            disabled={changeStatus.isPending}
            onClick={() => changeStatus.mutate("ARCHIVED")}
          >
            {changeStatus.isPending ? <Spinner data-icon="inline-start" /> : <Archive data-icon="inline-start" />}
            归档
          </Button>
        ) : (
          <Button
            size="sm"
            variant="outline"
            disabled={changeStatus.isPending}
            onClick={() => changeStatus.mutate("ACTIVE")}
          >
            {changeStatus.isPending ? <Spinner data-icon="inline-start" /> : <RotateCcw data-icon="inline-start" />}
            恢复
          </Button>
        )}
      </div>
    </div>
  );
}

function StrategyDetail({
  raid,
  boss,
  strategy,
  onChanged,
}: {
  raid: Raid;
  boss: Raid["bosses"][number];
  strategy: ManagedStrategy;
  onChanged: () => Promise<void>;
}) {
  const activeItems = strategy.items.filter((item) => !item.archivedAt);
  const archivedItems = strategy.items.length - activeItems.length;

  return (
    <div className="flex flex-col gap-5">
      <div className="flex flex-wrap items-center gap-3">
        <Button asChild size="sm" variant="ghost">
          <Link href="/dashboard/raids">
            <ArrowLeft data-icon="inline-start" />
            团本目录
          </Link>
        </Button>
        <Button asChild size="sm" variant="ghost">
          <Link href={`/dashboard/raids/${encodeURIComponent(raid.id)}/strategies`}>返回 {raid.name} 预案列表</Link>
        </Button>
      </div>

      <Card>
        <CardHeader className="flex flex-wrap items-center justify-between gap-4">
          <div className="flex min-w-0 items-center gap-4">
            <GameIcon src={boss.icon} alt="" className="w-24 object-contain" />
            <div className="min-w-0">
              <p className="text-sm text-muted-foreground">
                {raid.name} <span aria-hidden="true">/</span> {boss.name}
              </p>
              <div className="mt-1 flex flex-wrap items-center gap-2">
                <h1 className="text-2xl font-semibold tracking-tight">{strategy.name}</h1>
                <Badge variant={strategy.status === "ACTIVE" ? "outline" : "secondary"}>
                  {strategy.status === "ACTIVE" ? "启用" : "已归档"}
                </Badge>
                {strategy.isDefault ? <Badge>默认预案</Badge> : null}
              </div>
              {strategy.description ? (
                <p className="mt-1 text-sm text-muted-foreground">{strategy.description}</p>
              ) : null}
            </div>
          </div>
          {strategy.status === "ACTIVE" ? <StrategyItemDialog strategy={strategy} onChanged={onChanged} /> : null}
        </CardHeader>
        <CardContent className="flex flex-wrap items-center gap-2">
          <Badge variant="outline">{activeItems.length} 个有效内容项</Badge>
          {archivedItems ? <Badge variant="secondary">{archivedItems} 个已归档</Badge> : null}
        </CardContent>
      </Card>

      {strategy.status === "ARCHIVED" ? (
        <Alert>
          <Archive />
          <AlertTitle>此预案已归档</AlertTitle>
          <AlertDescription>内容仅供查看。需要修改时，请返回预案列表并先恢复该预案。</AlertDescription>
        </Alert>
      ) : null}

      <Card>
        <CardHeader>
          <h2 className="text-lg font-semibold">预案内容项</h2>
          <CardDescription>内容项按排序值排列；站位、分配与任务配置在此维护，活动会使用独立快照。</CardDescription>
        </CardHeader>
        <CardContent>
          {strategy.items.length ? (
            <div className="flex flex-col gap-2">
              {strategy.items.map((item) => (
                <StrategyItemRow key={item.id} strategy={strategy} item={item} onChanged={onChanged} />
              ))}
            </div>
          ) : (
            <Empty className="min-h-40 border">
              <EmptyHeader>
                <EmptyTitle>尚无预案内容项</EmptyTitle>
                <EmptyDescription>添加站位预设、普通分配、顺序任务或时序任务。</EmptyDescription>
              </EmptyHeader>
            </Empty>
          )}
        </CardContent>
      </Card>
    </div>
  );
}

function StrategyItemRow({
  strategy,
  item,
  onChanged,
}: {
  strategy: ManagedStrategy;
  item: StrategyItem;
  onChanged: () => Promise<void>;
}) {
  const archive = useMutation({
    mutationFn: () =>
      apiRequest(`/tactics/strategies/${strategy.id}/items/${item.id}`, bossStrategyItemArchivedDtoSchema, {
        method: "DELETE",
      }),
    onSuccess: async () => {
      toast.success("内容项已归档");
      await onChanged();
    },
    onError: (reason) => toast.error("内容项归档失败", { description: reason.message }),
  });
  const restore = useMutation({
    mutationFn: () =>
      apiRequest(`/tactics/strategies/${strategy.id}/items/${item.id}/restore`, bossStrategyItemDtoSchema, {
        method: "PATCH",
      }),
    onSuccess: async () => {
      toast.success("内容项已恢复");
      await onChanged();
    },
    onError: (reason) => toast.error("内容项恢复失败", { description: reason.message }),
  });
  return (
    <div
      className={`flex flex-wrap items-center justify-between gap-2 rounded-md border px-3 py-2 ${item.archivedAt ? "opacity-60" : ""}`}
    >
      <div className="flex min-w-0 flex-wrap items-center gap-2">
        <Badge variant="secondary">{strategyItemKindLabels[item.kind]}</Badge>
        <span className="font-medium">{item.label}</span>
        {item.taskType ? <Badge variant="outline">{item.taskType.label}</Badge> : null}
        {item.encounterSection ? (
          <span className="text-xs text-muted-foreground">机制：{item.encounterSection.title}</span>
        ) : null}
        {item.playerSpell ? <span className="text-xs text-muted-foreground">技能：{item.playerSpell.name}</span> : null}
        {item.archivedAt ? <Badge variant="outline">已归档</Badge> : null}
      </div>
      {!item.archivedAt && strategy.status === "ACTIVE" ? (
        <div className="flex gap-2">
          {item.kind === "POSITIONING" ? (
            <OpenPositioningTemplate itemId={item.id} hasLegacyConfig={!!item.config} />
          ) : null}
          <StrategyItemDialog strategy={strategy} item={item} onChanged={onChanged} />
          <Button
            size="icon-sm"
            variant="ghost"
            aria-label="归档内容项"
            disabled={archive.isPending}
            onClick={() => archive.mutate()}
          >
            {archive.isPending ? <Spinner /> : <Trash2 />}
          </Button>
        </div>
      ) : item.archivedAt && strategy.status === "ACTIVE" ? (
        <Button size="sm" variant="outline" disabled={restore.isPending} onClick={() => restore.mutate()}>
          {restore.isPending ? <Spinner data-icon="inline-start" /> : <RotateCcw data-icon="inline-start" />}
          恢复
        </Button>
      ) : null}
    </div>
  );
}

function CreateStrategyDialog({ bossId, onChanged }: { bossId: string; onChanged: () => Promise<void> }) {
  const [open, setOpen] = useState(false);
  const [error, setError] = useState<string>();
  const create = useMutation({
    mutationFn: (body: z.infer<typeof bossStrategyCreateInputSchema>) =>
      apiRequest(`/tactics/bosses/${bossId}/strategies`, bossStrategyDtoSchema, {
        method: "POST",
        body: JSON.stringify(body),
      }),
    onSuccess: async () => {
      setOpen(false);
      toast.success("预案已创建");
      await onChanged();
    },
    onError: (reason) => setError(reason.message),
  });
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    const parsed = bossStrategyCreateInputSchema.safeParse({
      name: data.get("name"),
      description: data.get("description") || null,
    });
    if (!parsed.success) return setError(parsed.error.issues[0]?.message ?? "请检查输入");
    setError(undefined);
    create.mutate(parsed.data);
  }
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <Button variant="outline" onClick={() => setOpen(true)}>
        <Plus data-icon="inline-start" />
        新建预案
      </Button>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>创建 Boss 战术预案</DialogTitle>
          <DialogDescription>预案创建后即可用于新活动，不需要发布版本。</DialogDescription>
        </DialogHeader>
        <form onSubmit={submit}>
          <FieldGroup>
            <Field>
              <FieldLabel htmlFor={`strategy-name-${bossId}`}>预案名称</FieldLabel>
              <Input id={`strategy-name-${bossId}`} name="name" required maxLength={128} />
            </Field>
            <Field>
              <FieldLabel htmlFor={`strategy-description-${bossId}`}>说明</FieldLabel>
              <Textarea id={`strategy-description-${bossId}`} name="description" maxLength={20_000} />
            </Field>
            {error ? (
              <p role="alert" className="text-sm text-destructive">
                {error}
              </p>
            ) : null}
          </FieldGroup>
          <DialogFooter className="mt-4">
            <Button type="submit" disabled={create.isPending}>
              {create.isPending ? <Spinner data-icon="inline-start" /> : <Plus data-icon="inline-start" />}创建预案
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function StrategyInfoDialog({ strategy, onChanged }: { strategy: ManagedStrategy; onChanged: () => Promise<void> }) {
  const [open, setOpen] = useState(false);
  const [error, setError] = useState<string>();
  const update = useMutation({
    mutationFn: (body: z.infer<typeof bossStrategyUpdateInputSchema>) =>
      apiRequest(
        `/tactics/strategies/${strategy.id}`,
        bossStrategyDtoSchema.pick({ id: true, name: true, description: true }),
        {
          method: "PATCH",
          body: JSON.stringify(body),
        },
      ),
    onSuccess: async () => {
      setOpen(false);
      toast.success("预案信息已更新");
      await onChanged();
    },
    onError: (reason) => setError(reason.message),
  });
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    const parsed = bossStrategyUpdateInputSchema.safeParse({
      name: data.get("name"),
      description: data.get("description") || null,
    });
    if (!parsed.success) return setError(parsed.error.issues[0]?.message ?? "请检查输入");
    update.mutate(parsed.data);
  }
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <Button size="sm" variant="outline" onClick={() => setOpen(true)}>
        <Pencil data-icon="inline-start" />
        编辑信息
      </Button>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>编辑预案信息</DialogTitle>
          <DialogDescription>修改会立即反映到引用此预案的活动。</DialogDescription>
        </DialogHeader>
        <form onSubmit={submit}>
          <FieldGroup>
            <Field>
              <FieldLabel htmlFor={`strategy-name-edit-${strategy.id}`}>名称</FieldLabel>
              <Input
                id={`strategy-name-edit-${strategy.id}`}
                name="name"
                required
                maxLength={128}
                defaultValue={strategy.name}
              />
            </Field>
            <Field>
              <FieldLabel htmlFor={`strategy-description-edit-${strategy.id}`}>说明</FieldLabel>
              <Textarea
                id={`strategy-description-edit-${strategy.id}`}
                name="description"
                maxLength={20_000}
                defaultValue={strategy.description ?? ""}
              />
            </Field>
            {error ? (
              <p role="alert" className="text-sm text-destructive">
                {error}
              </p>
            ) : null}
          </FieldGroup>
          <DialogFooter className="mt-4">
            <Button type="submit" disabled={update.isPending}>
              {update.isPending ? <Spinner data-icon="inline-start" /> : <Pencil data-icon="inline-start" />}保存
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function StrategyItemDialog({
  strategy,
  item,
  onChanged,
}: {
  strategy: ManagedStrategy;
  item?: StrategyItem;
  onChanged: () => Promise<void>;
}) {
  const client = useQueryClient();
  const [open, setOpen] = useState(false);
  const [kind, setKind] = useState<StrategyItem["kind"]>(item?.kind ?? "ASSIGNMENT");
  const [mechanic, setMechanic] = useState<EncounterMechanicSelection | null>(
    item?.encounterSection
      ? {
          id: item.encounterSection.id,
          title: item.encounterSection.title,
          spellId: item.encounterSection.spellId,
          spellName: item.encounterSection.spellName,
          icon: item.encounterSection.icon,
        }
      : null,
  );
  const [spellSearch, setSpellSearch] = useState("");
  const [error, setError] = useState<string>();
  const deferredSpellSearch = useDeferredValue(spellSearch);
  const types = useQuery({
    queryKey: ["raid-progress", "task-catalog"],
    queryFn: () => apiRequest("/tactics/task-catalog", strategyTaskCatalogSchema),
    enabled: open,
  });
  const spells = useQuery({
    queryKey: ["tactics", "spells", deferredSpellSearch],
    queryFn: () => {
      const params = new URLSearchParams({ sourceType: "PLAYER", limit: "100" });
      if (deferredSpellSearch.trim()) params.set("search", deferredSpellSearch.trim());
      return apiRequest(`/tactics/spells?${params}`, gameSpellSearchResultSchema);
    },
    enabled: open,
  });
  const save = useMutation({
    mutationFn: (body: StrategyItemInput) =>
      apiRequest(
        item ? `/tactics/strategies/${strategy.id}/items/${item.id}` : `/tactics/strategies/${strategy.id}/items`,
        bossStrategyItemDtoSchema,
        { method: item ? "PUT" : "POST", body: JSON.stringify(body) },
      ),
    onSuccess: async () => {
      setOpen(false);
      toast.success(item ? "预案内容已更新" : "预案内容已添加");
      await Promise.all([onChanged(), client.invalidateQueries({ queryKey: ["tactics", "mechanics"] })]);
    },
    onError: (reason) => setError(reason.message),
  });
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(undefined);
    const data = new FormData(event.currentTarget);
    let config: Record<string, unknown> | null | undefined;
    if (kind === "POSITIONING") {
      const source = String(data.get("config") ?? "").trim();
      if (source) {
        try {
          const parsedConfig: unknown = JSON.parse(source);
          if (typeof parsedConfig !== "object" || parsedConfig === null || Array.isArray(parsedConfig)) {
            throw new Error("站位配置必须是 JSON 对象");
          }
          config = parsedConfig as Record<string, unknown>;
        } catch (reason) {
          return setError(reason instanceof Error ? reason.message : "站位配置 JSON 无效");
        }
      } else config = null;
    }
    const taskTypeRaw = String(data.get("taskTypeId") ?? "");
    const spellRaw = String(data.get("playerSpellId") ?? "");
    const taskTypeId = taskTypeRaw ? Number(taskTypeRaw) : null;
    if (kind !== "POSITIONING" && (!taskTypeId || !Number.isInteger(taskTypeId) || taskTypeId < 1)) {
      return setError("请选择任务分类；分配、顺序任务和时序任务都需要指定分类。");
    }
    const base = {
      kind,
      orderIndex: Number(data.get("orderIndex")),
      label: String(data.get("label") ?? ""),
      description: String(data.get("description") ?? "").trim() || null,
      encounterSectionId: mechanic?.id ?? null,
      playerSpellId: spellRaw && spellRaw !== "__none__" ? Number(spellRaw) : null,
    };
    const candidate = kind === "POSITIONING" ? { ...base, kind, taskTypeId, config } : { ...base, kind, taskTypeId };
    const parsed = bossStrategyItemInputSchema.safeParse(candidate);
    if (!parsed.success) {
      const issue = parsed.error.issues[0];
      const fieldLabels: Record<string, string> = {
        orderIndex: "排序",
        label: "标题",
        taskTypeId: "任务分类",
        encounterSectionId: "关联 Boss 机制",
        playerSpellId: "关联玩家技能",
      };
      const field = typeof issue?.path[0] === "string" ? fieldLabels[issue.path[0]] : undefined;
      return setError(field ? `${field}：${issue.message}` : (issue?.message ?? "请检查内容项"));
    }
    save.mutate(parsed.data);
  }

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <Button
        size="sm"
        variant={item ? "outline" : "default"}
        onClick={() => {
          setKind(item?.kind ?? "ASSIGNMENT");
          setError(undefined);
          setOpen(true);
        }}
      >
        {item ? (
          <>
            <Pencil data-icon="inline-start" />
            编辑
          </>
        ) : (
          <>
            <Plus data-icon="inline-start" />
            添加内容项
          </>
        )}
      </Button>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>{item ? "编辑预案内容项" : "添加预案内容项"}</DialogTitle>
          <DialogDescription>这里只定义 Boss 通用预案；真实成员与本场时间安排在活动中设置。</DialogDescription>
        </DialogHeader>
        <form onSubmit={submit}>
          <FieldGroup>
            <Field>
              <FieldLabel>内容类型</FieldLabel>
              <Select value={kind} onValueChange={(value) => setKind(value as StrategyItem["kind"])}>
                <SelectTrigger>
                  <SelectValue placeholder="选择类型" />
                </SelectTrigger>
                <SelectContent>
                  <SelectGroup>
                    {Object.entries(strategyItemKindLabels).map(([value, label]) => (
                      <SelectItem key={value} value={value}>
                        {label}
                      </SelectItem>
                    ))}
                  </SelectGroup>
                </SelectContent>
              </Select>
            </Field>
            <div className="grid gap-3 sm:grid-cols-[1fr_140px]">
              <Field>
                <FieldLabel htmlFor={`item-label-${strategy.id}-${item?.id ?? "new"}`}>标题</FieldLabel>
                <Input
                  id={`item-label-${strategy.id}-${item?.id ?? "new"}`}
                  name="label"
                  required
                  maxLength={128}
                  defaultValue={item?.label}
                />
              </Field>
              <Field>
                <FieldLabel htmlFor={`item-order-${strategy.id}-${item?.id ?? "new"}`}>排序</FieldLabel>
                <Input
                  id={`item-order-${strategy.id}-${item?.id ?? "new"}`}
                  name="orderIndex"
                  type="number"
                  min={0}
                  max={1000}
                  defaultValue={item?.orderIndex ?? strategy.items.length}
                />
              </Field>
            </div>
            {kind !== "POSITIONING" ? (
              <Field>
                <FieldLabel>任务分类</FieldLabel>
                <Select name="taskTypeId" defaultValue={item?.taskType?.id.toString()} aria-label="任务分类">
                  <SelectTrigger>
                    <SelectValue placeholder="选择分类" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectGroup>
                      {(types.data?.taskTypes ?? []).map((type) => (
                        <SelectItem key={type.id} value={String(type.id)}>
                          {type.label}
                        </SelectItem>
                      ))}
                    </SelectGroup>
                  </SelectContent>
                </Select>
              </Field>
            ) : null}
            <Field>
              <FieldLabel>关联 Boss 机制（可选）</FieldLabel>
              <EncounterMechanicPicker
                bossId={strategy.bossId}
                value={mechanic?.id ?? null}
                selected={mechanic}
                onChange={setMechanic}
              />
            </Field>
            <Field>
              <FieldLabel>关联玩家技能（可选）</FieldLabel>
              <Input
                value={spellSearch}
                onChange={(event) => setSpellSearch(event.target.value)}
                placeholder="搜索玩家技能"
              />
              <Select name="playerSpellId" defaultValue={item?.playerSpell?.spellId.toString()}>
                <SelectTrigger>
                  <SelectValue placeholder="不关联技能" />
                </SelectTrigger>
                <SelectContent>
                  <SelectGroup>
                    <SelectItem value="__none__">不关联技能</SelectItem>
                    {(spells.data ?? []).map((spell) => (
                      <SelectItem key={spell.id} value={String(spell.spellId)}>
                        {spell.name}
                      </SelectItem>
                    ))}
                  </SelectGroup>
                </SelectContent>
              </Select>
            </Field>
            <Field>
              <FieldLabel htmlFor={`item-description-${strategy.id}-${item?.id ?? "new"}`}>说明</FieldLabel>
              <Textarea
                id={`item-description-${strategy.id}-${item?.id ?? "new"}`}
                name="description"
                maxLength={20_000}
                defaultValue={item?.description ?? ""}
              />
            </Field>
            {kind === "POSITIONING" ? (
              <Field>
                <FieldLabel htmlFor={`item-config-${strategy.id}-${item?.id ?? "new"}`}>
                  画布配置 JSON（可选）
                </FieldLabel>
                <Textarea
                  id={`item-config-${strategy.id}-${item?.id ?? "new"}`}
                  name="config"
                  className="min-h-28 font-mono text-xs"
                  defaultValue={item?.config ? JSON.stringify(item.config, null, 2) : ""}
                />
              </Field>
            ) : null}
            {error ? (
              <p role="alert" className="text-sm text-destructive">
                {error}
              </p>
            ) : null}
          </FieldGroup>
          <DialogFooter className="mt-4">
            <Button type="submit" disabled={save.isPending}>
              {save.isPending ? (
                <Spinner data-icon="inline-start" />
              ) : item ? (
                <Pencil data-icon="inline-start" />
              ) : (
                <Plus data-icon="inline-start" />
              )}
              {item ? "保存内容项" : "添加内容项"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
