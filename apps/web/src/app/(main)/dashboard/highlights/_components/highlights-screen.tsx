"use client";

import { useQuery } from "@tanstack/react-query";
import { authUserSchema, hasAccess, raidHighlightListSchema, raidProgressPlanListSchema } from "@ttz/contracts";
import { CircleAlert, Images, RefreshCw } from "lucide-react";
import { useState } from "react";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Empty, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from "@/components/ui/empty";
import { Skeleton } from "@/components/ui/skeleton";
import { apiRequest } from "@/lib/api-client";
import { HighlightCard } from "./highlight-card";
import { HighlightEditor } from "./highlight-editor";
import { RaidFilters } from "./raid-filters";

export function HighlightsScreen() {
  const me = useQuery({ queryKey: ["auth", "me"], queryFn: () => apiRequest("/auth/me", authUserSchema) });
  const plans = useQuery({
    queryKey: ["raid-progress", "plans"],
    queryFn: () => apiRequest("/raid-progress/plans", raidProgressPlanListSchema),
  });
  const [{ planId, bossId }, setFilters] = useState({ planId: "", bossId: "" });
  const plan =
    plans.data?.find((item) => item.id === planId) ??
    plans.data?.find((item) => item.status === "ACTIVE") ??
    plans.data?.[0];
  const library = useQuery({
    queryKey: ["raid-highlights", "library", plan?.id],
    queryFn: ({ signal }) =>
      apiRequest(`/raid-progress/highlights/library?progressPlanId=${plan?.id}`, raidHighlightListSchema, { signal }),
    enabled: Boolean(plan),
  });
  const canManage = hasAccess(me.data, { minPrivilege: 1 });
  const selectedBoss = plan?.bosses.find((boss) => boss.id === bossId);
  const entries = library.data?.filter((item) => !selectedBoss || item.bossId === selectedBoss.id) ?? [];
  const error = me.error ?? plans.error ?? library.error;
  function choose(planId: string, bossId: string) {
    setFilters({ planId, bossId });
  }
  const loading = me.isPending || plans.isPending || (plan && library.isPending);
  return (
    <div className="flex flex-col gap-5">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <p className="text-muted-foreground text-sm">公会相册</p>
          <h1 className="font-semibold text-3xl tracking-tight">首杀高光</h1>
          <p className="mt-2 text-muted-foreground text-sm">
            成员可以浏览所有合影。首页仅展示最新启用计划中每位首领的默认图。
          </p>
        </div>
        {canManage && plan && plans.data && (
          <HighlightEditor plans={plans.data} plan={plan} bossId={selectedBoss?.id ?? ""} onSaved={choose} />
        )}
      </div>
      {plan && plans.data && (
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div className="w-full min-w-0 max-w-2xl">
            <RaidFilters plans={plans.data} plan={plan} bossId={selectedBoss?.id ?? ""} allowAll onChange={choose} />
          </div>
          {library.data && (
            <p className="pb-1 text-muted-foreground text-sm" aria-live="polite">
              {entries.length} 张合影 · {entries.filter((row) => row.isDefault).length} 张默认图
            </p>
          )}
        </div>
      )}
      {error ? (
        <Alert variant="destructive">
          <CircleAlert />
          <AlertTitle>无法加载首杀高光</AlertTitle>
          <AlertDescription className="flex flex-wrap items-center gap-3">
            {error.message}
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => {
                if (me.error) void me.refetch();
                if (plans.error) void plans.refetch();
                if (library.error) void library.refetch();
              }}
            >
              <RefreshCw data-icon="inline-start" />
              重试
            </Button>
          </AlertDescription>
        </Alert>
      ) : loading ? (
        <Skeleton className="h-64 w-full" />
      ) : entries.length && plan && plans.data ? (
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3 2xl:grid-cols-4">
          {entries.map((item) => (
            <HighlightCard key={item.id} item={item} canManage={canManage} />
          ))}
        </div>
      ) : (
        <Empty className="min-h-64 border">
          <EmptyHeader>
            <EmptyMedia variant="icon">
              <Images />
            </EmptyMedia>
            <EmptyTitle>{!plan ? "暂无团本计划" : `${selectedBoss?.name ?? plan.raidName} 暂无合影`}</EmptyTitle>
            <EmptyDescription>
              {!plan
                ? "同步团本进度后即可查看计划。"
                : !plan.bosses.length
                  ? "这个计划还没有首领，请选择其他团本计划。"
                  : canManage
                    ? "点击「上传合影」添加第一张首杀截图。"
                    : "管理员上传首杀合影后，将显示在这里。"}
            </EmptyDescription>
          </EmptyHeader>
        </Empty>
      )}
    </div>
  );
}
