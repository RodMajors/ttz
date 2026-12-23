"use client";

import { useQuery } from "@tanstack/react-query";
import { authUserSchema, raidCatalogSchema } from "@ttz/contracts";
import { ArrowRight, CircleAlert, Map as MapIcon, ScrollText } from "lucide-react";
import Link from "next/link";
import { GameIcon } from "@/components/game-icon";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Empty, EmptyDescription, EmptyHeader, EmptyTitle } from "@/components/ui/empty";
import { Skeleton } from "@/components/ui/skeleton";
import { apiRequest } from "@/lib/api-client";

/** 团本目录只负责选择要维护的团本；预案和内容项在团本专属页面管理。 */
export function RaidDirectoryScreen() {
  const me = useQuery({ queryKey: ["auth", "me"], queryFn: () => apiRequest("/auth/me", authUserSchema) });
  const raids = useQuery({
    queryKey: ["raid-progress", "catalog"],
    queryFn: () => apiRequest("/raid-progress/catalog", raidCatalogSchema),
  });

  if (me.isPending || raids.isPending) {
    return (
      <div className="grid gap-4 md:grid-cols-2">
        <Skeleton className="h-56 w-full" />
        <Skeleton className="h-56 w-full" />
      </div>
    );
  }

  const error = me.error ?? raids.error;
  if (error) {
    return (
      <Alert variant="destructive">
        <CircleAlert />
        <AlertTitle>团本目录加载失败</AlertTitle>
        <AlertDescription>{error.message}</AlertDescription>
      </Alert>
    );
  }

  if ((me.data?.privilege ?? 0) < 1) {
    return (
      <Alert variant="destructive">
        <ScrollText />
        <AlertTitle>仅管理员可管理战术预案</AlertTitle>
        <AlertDescription>活动中关联的战术内容仍可按当前权限查看。</AlertDescription>
      </Alert>
    );
  }

  const catalog = raids.data ?? [];
  return (
    <div className="flex flex-col gap-5">
      <header>
        <p className="text-sm text-muted-foreground">Boss playbooks</p>
        <h1 className="text-3xl font-semibold tracking-tight">团本目录</h1>
        <div className="mt-1 flex flex-wrap items-center justify-between gap-3">
          <p className="text-sm text-muted-foreground">选择团本后，在独立页面维护各 Boss 的战术预案与内容项。</p>
          <Button asChild variant="outline" size="sm">
            <Link href="/dashboard/raids/maps">
              <MapIcon />
              站位底图管理
            </Link>
          </Button>
        </div>
      </header>
      {catalog.length ? (
        <div className="grid gap-4 xl:grid-cols-2">
          {catalog.map((raid) => (
            <Card key={raid.id} className="relative isolate overflow-hidden">
              {raid.background ? (
                <div
                  aria-hidden="true"
                  className="pointer-events-none absolute inset-0 -z-10 bg-cover bg-center opacity-15"
                  style={{ backgroundImage: `url("${raid.background}")` }}
                />
              ) : null}
              <CardHeader>
                <div className="flex items-center gap-4">
                  {raid.icon ? <GameIcon src={raid.icon} alt="" className="size-16 object-contain" /> : null}
                  <div className="min-w-0">
                    <CardTitle className="text-xl">{raid.name}</CardTitle>
                    <CardDescription>{raid.bosses.length} 个 Boss</CardDescription>
                  </div>
                </div>
              </CardHeader>
              <CardContent className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex flex-wrap gap-2">
                  {raid.bosses.slice(0, 5).map((boss) => (
                    <span key={boss.id} className="inline-flex items-center gap-1.5 text-sm text-muted-foreground">
                      {boss.icon ? <GameIcon src={boss.icon} alt="" className="size-5 object-contain" /> : null}
                      {boss.name}
                    </span>
                  ))}
                  {raid.bosses.length > 5 ? (
                    <span className="text-sm text-muted-foreground">等 {raid.bosses.length} 个 Boss</span>
                  ) : null}
                </div>
                <Button asChild>
                  <Link href={`/dashboard/raids/${encodeURIComponent(raid.id)}/strategies`}>
                    管理战术预案
                    <ArrowRight data-icon="inline-end" />
                  </Link>
                </Button>
              </CardContent>
            </Card>
          ))}
        </div>
      ) : (
        <Empty className="border">
          <EmptyHeader>
            <EmptyTitle>暂无团本</EmptyTitle>
            <EmptyDescription>请先完成 WCL 团本目录同步。</EmptyDescription>
          </EmptyHeader>
        </Empty>
      )}
    </div>
  );
}
