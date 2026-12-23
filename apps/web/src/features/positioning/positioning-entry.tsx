"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { positioningOpenResultSchema, positioningPreviewSchema } from "@ttz/contracts/positioning";
import { ArrowUpRight, Map as MapIcon } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import type { ReactNode } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Spinner } from "@/components/ui/spinner";
import { apiRequest } from "@/lib/api-client";
import { PositioningPreview } from "./positioning-preview";

/** 打开或幂等创建管理员可维护的预案级单帧 Board。 */
export function OpenPositioningTemplate({ itemId, hasLegacyConfig }: { itemId: string; hasLegacyConfig: boolean }) {
  const router = useRouter();
  const open = useMutation({
    mutationFn: () => apiRequest(`/positioning/templates/${itemId}`, positioningOpenResultSchema, { method: "POST" }),
    onSuccess: ({ id }) => router.push(`/positioning/${id}`),
    onError: (reason) => toast.error("打开站位工作台失败", { description: reason.message }),
  });
  return (
    <Button
      size="sm"
      type="button"
      variant="outline"
      disabled={open.isPending}
      onClick={() => {
        if (hasLegacyConfig) toast.info("旧图元可转换；旧底图保留在原配置中，新板请另选网格或受管底图。");
        open.mutate();
      }}
    >
      {open.isPending ? <Spinner data-icon="inline-start" /> : <MapIcon data-icon="inline-start" />}站位工作台
    </Button>
  );
}

/** 展示已保存活动/预案图，并按 API 返回的状态提供显式本场创建入口。 */
export function ActivityPositioningPreview({
  activityId,
  targetId,
  itemId,
  label,
  description,
  fallback,
}: {
  activityId: string;
  targetId: string;
  itemId: string;
  label: string;
  description?: string | null;
  fallback: ReactNode;
}) {
  const qc = useQueryClient();
  const router = useRouter();
  const path = `/positioning/activities/${activityId}/targets/${targetId}/items/${itemId}`;
  const query = useQuery({
    queryKey: ["positioning", "preview", activityId, targetId, itemId],
    queryFn: () => apiRequest(path, positioningPreviewSchema),
    retry: false,
  });
  const open = useMutation({
    mutationFn: () => apiRequest(path, positioningOpenResultSchema, { method: "POST" }),
    onSuccess: async ({ id }) => {
      void qc.invalidateQueries({ queryKey: ["positioning", "preview", activityId, targetId, itemId] });
      void qc.invalidateQueries({ queryKey: ["tactics", "activity-execution", activityId] });
      router.push(`/positioning/${id}`);
    },
    onError: (reason) => toast.error("创建本场站位失败", { description: reason.message }),
  });
  const board = query.data?.board;
  return (
    <div className="flex flex-col gap-3">
      {board ? (
        <Card className="mx-auto w-full max-w-5xl">
          <CardHeader>
            <CardTitle>{label}</CardTitle>
            <CardDescription>
              {description ? `${description} · ` : ""}
              {board.scope === "ACTIVITY" ? "本场站位" : "来自 Boss 预案 · 只读预览"}
            </CardDescription>
          </CardHeader>
          <CardContent>
            <PositioningPreview board={board} />
          </CardContent>
        </Card>
      ) : (
        fallback
      )}
      {query.isError ? (
        <p role="status" className="text-center text-xs text-muted-foreground">
          站位工作台暂不可用：{query.error.message}
        </p>
      ) : null}
      {query.isPending || board || query.data?.canCreate ? (
        <div className="flex justify-center gap-2">
          {query.isPending ? <Spinner aria-label="加载站位图" /> : null}
          {board ? (
            <Button asChild size="sm" variant="outline">
              <Link href={`/positioning/${board.id}${board.scope === "TEMPLATE" ? `?targetId=${targetId}` : ""}`}>
                查看工作台
                <ArrowUpRight data-icon="inline-end" />
              </Link>
            </Button>
          ) : null}
          {query.data?.canCreate ? (
            <Button type="button" size="sm" disabled={open.isPending} onClick={() => open.mutate()}>
              {open.isPending ? <Spinner data-icon="inline-start" /> : <MapIcon data-icon="inline-start" />}创建本场站位
            </Button>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}
