"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { authUserSchema, raidCatalogSchema } from "@ttz/contracts";
import {
  positioningMapApplyInputSchema,
  positioningMapRunDetailSchema,
  positioningMapSourcesSchema,
  positioningMapSyncEnqueueSchema,
  raidPlanSourceInputSchema,
} from "@ttz/contracts/positioning-map-sync";
import { CircleAlert, RefreshCw, Save, UploadCloud } from "lucide-react";
import { useEffect, useState } from "react";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectGroup, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import { apiRequest } from "@/lib/api-client";

/** 管理 RaidPlan 目录绑定、预览候选并显式上传已匹配底图。 */
export function PositioningMapManagementScreen() {
  const queryClient = useQueryClient();
  const me = useQuery({ queryKey: ["auth", "me"], queryFn: () => apiRequest("/auth/me", authUserSchema) });
  const catalog = useQuery({
    queryKey: ["raid-progress", "catalog"],
    queryFn: () => apiRequest("/raid-progress/catalog", raidCatalogSchema),
  });
  const sources = useQuery({
    queryKey: ["positioning", "map-sources"],
    queryFn: () => apiRequest("/positioning/map-sync/sources", positioningMapSourcesSchema),
  });
  const [raidId, setRaidId] = useState("");
  const [sourcePath, setSourcePath] = useState("");
  const [runId, setRunId] = useState("");
  const [selected, setSelected] = useState<string[]>([]);
  const configured = sources.data?.find((source) => source.raidId === raidId);

  useEffect(() => {
    if (!raidId) {
      const first = catalog.data?.[0];
      if (first) setRaidId(first.id);
    }
  }, [catalog.data, raidId]);
  useEffect(() => {
    setSourcePath(configured?.sourcePath ?? "");
    setRunId(configured?.latestRunId ?? "");
    setSelected([]);
  }, [configured?.sourcePath, configured?.latestRunId]);

  const configure = useMutation({
    mutationFn: () =>
      apiRequest(`/positioning/map-sync/sources/${encodeURIComponent(raidId)}`, positioningMapSourcesSchema.element, {
        method: "PUT",
        body: JSON.stringify(raidPlanSourceInputSchema.parse({ sourcePath, enabled: true })),
      }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["positioning", "map-sources"] }),
  });
  const preview = useMutation({
    mutationFn: () =>
      apiRequest(
        `/positioning/map-sync/sources/${encodeURIComponent(raidId)}/preview`,
        positioningMapSyncEnqueueSchema,
        { method: "POST" },
      ),
    onSuccess: (result) => {
      setRunId(result.runId);
      setSelected([]);
      queryClient.invalidateQueries({ queryKey: ["positioning", "map-sources"] });
    },
  });
  const run = useQuery({
    queryKey: ["positioning", "map-sync-run", runId],
    queryFn: () => apiRequest(`/positioning/map-sync/runs/${encodeURIComponent(runId)}`, positioningMapRunDetailSchema),
    enabled: Boolean(runId),
    refetchInterval: (query) =>
      query.state.data?.run.status === "QUEUED" || query.state.data?.run.status === "RUNNING" ? 1500 : false,
  });
  const apply = useMutation({
    mutationFn: () =>
      apiRequest(`/positioning/map-sync/runs/${encodeURIComponent(runId)}/apply`, positioningMapSyncEnqueueSchema, {
        method: "POST",
        body: JSON.stringify(positioningMapApplyInputSchema.parse({ assetIds: selected })),
      }),
    onSuccess: (result) => {
      setRunId(result.runId);
      setSelected([]);
    },
  });

  if (me.isPending || catalog.isPending || sources.isPending) return <Skeleton className="h-96 w-full" />;
  if (me.error || catalog.error || sources.error)
    return (
      <Alert variant="destructive">
        <CircleAlert />
        <AlertTitle>底图管理加载失败</AlertTitle>
        <AlertDescription>{(me.error ?? catalog.error ?? sources.error)?.message}</AlertDescription>
      </Alert>
    );
  if ((me.data?.privilege ?? 0) < 1)
    return (
      <Alert variant="destructive">
        <CircleAlert />
        <AlertTitle>仅管理员可管理站位底图</AlertTitle>
        <AlertDescription>底图来源和 COS 上传会影响所有站位工作台。</AlertDescription>
      </Alert>
    );

  const assets = run.data?.assets ?? [];
  const selectable = assets.filter((asset) => asset.status === "MATCHED");
  const toggle = (id: string) =>
    setSelected((current) => (current.includes(id) ? current.filter((item) => item !== id) : [...current, id]));
  return (
    <div className="flex flex-col gap-5">
      <header>
        <p className="text-sm text-muted-foreground">RaidPlan → COS</p>
        <h1 className="text-3xl font-semibold tracking-tight">站位底图管理</h1>
        <p className="mt-1 text-sm text-muted-foreground">
          先刷新目录生成候选，再审核已匹配的 Boss，最后显式上传到 positioning/maps/。
        </p>
      </header>
      <Card>
        <CardHeader>
          <CardTitle>来源配置</CardTitle>
          <CardDescription>
            不会按名称猜测 Boss；同步会使用 JournalInstance 与 DungeonEncounter 的显式映射。
          </CardDescription>
        </CardHeader>
        <CardContent className="grid gap-4 md:grid-cols-[15rem_1fr_auto_auto] md:items-end">
          <div className="grid gap-2">
            <Label htmlFor="raid">团本</Label>
            <Select value={raidId} onValueChange={setRaidId}>
              <SelectTrigger id="raid" className="h-9">
                <SelectValue placeholder="选择团本" />
              </SelectTrigger>
              <SelectContent>
                <SelectGroup>
                  {catalog.data?.map((raid) => (
                    <SelectItem key={raid.id} value={raid.id} textValue={raid.name}>
                      {raid.name}
                    </SelectItem>
                  ))}
                </SelectGroup>
              </SelectContent>
            </Select>
          </div>
          <div className="grid gap-2">
            <Label htmlFor="source-path">RaidPlan path</Label>
            <Input
              id="source-path"
              value={sourcePath}
              onChange={(event) => setSourcePath(event.target.value)}
              placeholder="wow.midnight.venomabyss"
            />
          </div>
          <Button
            variant="outline"
            disabled={!raidId || !sourcePath || configure.isPending}
            onClick={() => configure.mutate()}
          >
            <Save />
            保存来源
          </Button>
          <Button disabled={!configured || preview.isPending} onClick={() => preview.mutate()}>
            <RefreshCw data-icon="inline-start" className={preview.isPending ? "animate-spin" : ""} />
            刷新目录
          </Button>
        </CardContent>
        {configure.error || preview.error ? (
          <CardContent className="pt-0">
            <Alert variant="destructive">
              <CircleAlert />
              <AlertDescription>{(configure.error ?? preview.error)?.message}</AlertDescription>
            </Alert>
          </CardContent>
        ) : null}
      </Card>
      {run.data ? (
        <Card>
          <CardHeader>
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <CardTitle>同步候选</CardTitle>
                <CardDescription>
                  {run.data.run.raidName} · {run.data.run.status} · {run.data.run.mode}
                </CardDescription>
              </div>
              <div className="flex flex-wrap items-center justify-end gap-2">
                {selectable.length ? (
                  <>
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={() => setSelected(selectable.map((asset) => asset.id))}
                    >
                      全选已匹配
                    </Button>
                    <Button size="sm" variant="ghost" onClick={() => setSelected([])}>
                      清空
                    </Button>
                  </>
                ) : null}
                <Button
                  size="sm"
                  disabled={
                    !selected.length ||
                    apply.isPending ||
                    run.data.run.status === "QUEUED" ||
                    run.data.run.status === "RUNNING"
                  }
                  onClick={() => apply.mutate()}
                >
                  <UploadCloud data-icon="inline-start" />
                  应用选中并上传 COS（{selected.length}）
                </Button>
              </div>
            </div>
          </CardHeader>
          <CardContent className="space-y-3">
            {run.data.run.errorMessage ? (
              <Alert variant="destructive">
                <CircleAlert />
                <AlertDescription>{run.data.run.errorMessage}</AlertDescription>
              </Alert>
            ) : null}
            {run.data.run.status === "QUEUED" || run.data.run.status === "RUNNING" ? (
              <p className="text-sm text-muted-foreground">Worker 正在处理，页面会自动刷新状态。</p>
            ) : null}
            <div className="grid gap-2">
              {assets.map((asset) => (
                <label
                  key={asset.id}
                  className="grid grid-cols-[auto_1fr_auto] items-center gap-3 rounded-lg border p-3 has-[:checked]:border-primary has-[:checked]:bg-primary/5"
                >
                  <input
                    type="checkbox"
                    checked={selected.includes(asset.id)}
                    disabled={asset.status !== "MATCHED" || run.data.run.mode === "APPLY"}
                    onChange={() => toggle(asset.id)}
                  />
                  <span className="min-w-0">
                    <span className="block truncate font-medium">
                      {asset.bossName ?? "未匹配 Boss"} · {asset.name}
                    </span>
                    <span className="block truncate text-xs text-muted-foreground">
                      {asset.sourceMapSlug} · {asset.yards ? `${asset.yards} 码` : "无校准数据"}
                      {asset.versionId ? " · 已上传" : ""}
                    </span>
                  </span>
                  <span className={asset.status === "MATCHED" ? "text-xs text-emerald-600" : "text-xs text-amber-600"}>
                    {asset.status === "MATCHED" ? "已匹配" : "待人工处理"}
                  </span>
                </label>
              ))}
              {!assets.length ? <p className="text-sm text-muted-foreground">暂无候选，请先刷新目录。</p> : null}
            </div>
          </CardContent>
        </Card>
      ) : null}
    </div>
  );
}
