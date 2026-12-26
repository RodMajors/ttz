"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { authUserSchema, raidCatalogSchema } from "@ttz/contracts";
import {
  type BossEncounterCreature,
  bossEncounterCreatureSchema,
  bossEncounterCreaturesSchema,
} from "@ttz/contracts/positioning";
import { ArrowLeft, CircleAlert, ImageUp, PawPrint, Trash2, X } from "lucide-react";
import Link from "next/link";
import { useRef, useState } from "react";
import { toast } from "sonner";
import { GameIcon } from "@/components/game-icon";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import {
  Attachment,
  AttachmentAction,
  AttachmentActions,
  AttachmentContent,
  AttachmentDescription,
  AttachmentMedia,
  AttachmentTitle,
} from "@/components/ui/attachment";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Empty, EmptyDescription, EmptyHeader, EmptyTitle } from "@/components/ui/empty";
import { Skeleton } from "@/components/ui/skeleton";
import { Spinner } from "@/components/ui/spinner";
import { apiRequest } from "@/lib/api-client";

/** 管理一个 Boss 的手册生物模型图片，并立即供站位工作台素材栏使用。 */
export function BossContentManagementScreen({ raidId, bossId }: { raidId: string; bossId: string }) {
  const me = useQuery({ queryKey: ["auth", "me"], queryFn: () => apiRequest("/auth/me", authUserSchema) });
  const catalog = useQuery({
    queryKey: ["raid-progress", "catalog"],
    queryFn: () => apiRequest("/raid-progress/catalog", raidCatalogSchema),
  });
  const raid = catalog.data?.find((entry) => entry.id === raidId);
  const boss = raid?.bosses.find((entry) => entry.id === bossId);
  const creatures = useQuery({
    queryKey: ["tactics", "boss-creatures", bossId],
    queryFn: () => apiRequest(`/tactics/bosses/${encodeURIComponent(bossId)}/creatures`, bossEncounterCreaturesSchema),
    enabled: (me.data?.privilege ?? 0) >= 1 && !!boss,
  });

  if (me.isPending || catalog.isPending || ((me.data?.privilege ?? 0) >= 1 && creatures.isPending)) {
    return (
      <div className="flex flex-col gap-4">
        <Skeleton className="h-12 w-72" />
        <Skeleton className="h-60 w-full" />
      </div>
    );
  }
  const error = me.error ?? catalog.error ?? creatures.error;
  if (error) {
    return (
      <Alert variant="destructive">
        <CircleAlert />
        <AlertTitle>Boss 内容加载失败</AlertTitle>
        <AlertDescription>{error.message}</AlertDescription>
      </Alert>
    );
  }
  if ((me.data?.privilege ?? 0) < 1) {
    return (
      <Alert variant="destructive">
        <CircleAlert />
        <AlertTitle>仅管理员可管理 Boss 内容</AlertTitle>
      </Alert>
    );
  }
  if (!raid || !boss) {
    return (
      <Alert variant="destructive">
        <CircleAlert />
        <AlertTitle>未找到 Boss</AlertTitle>
        <AlertDescription>该 Boss 不属于当前团本。</AlertDescription>
      </Alert>
    );
  }

  return (
    <div className="flex flex-col gap-5">
      <div className="flex flex-wrap items-center gap-3">
        <Button asChild variant="ghost" size="sm">
          <Link href={`/dashboard/raids/${encodeURIComponent(raidId)}/strategies`}>
            <ArrowLeft data-icon="inline-start" />
            返回战术预案
          </Link>
        </Button>
        <div className="flex min-w-0 items-center gap-3">
          <GameIcon src={boss.icon} alt="" className="w-16 object-contain" />
          <div className="min-w-0">
            <p className="text-sm text-muted-foreground">{raid.name} / Boss 管理</p>
            <h1 className="truncate text-2xl font-semibold tracking-tight">{boss.name}</h1>
          </div>
        </div>
      </div>

      <Card>
        <CardHeader>
          <CardTitle>战斗生物模型</CardTitle>
          <CardDescription>
            上传 GIF、PNG、JPEG 或 WebP 后会作为站位工作台左侧的生物资产，并可拖入画布。文件保存在 COS 的
            <code className="mx-1 rounded bg-muted px-1">wowdata/creatures/</code>
            目录下，作为站位工具等功能共用的游戏资源；单文件不超过 32 MiB。
          </CardDescription>
        </CardHeader>
        <CardContent className="flex flex-col gap-2">
          {creatures.data?.length ? (
            creatures.data.map((creature) => (
              <EncounterCreatureRow key={creature.id} bossId={bossId} creature={creature} />
            ))
          ) : (
            <Empty className="min-h-44 border">
              <EmptyHeader>
                <EmptyTitle>没有可管理的遭遇生物</EmptyTitle>
                <EmptyDescription>
                  请检查该 Boss 是否已经通过 Boss 游戏数据映射关联到正确的 JournalEncounter。
                </EmptyDescription>
              </EmptyHeader>
            </Empty>
          )}
        </CardContent>
      </Card>
    </div>
  );
}

function EncounterCreatureRow({ bossId, creature }: { bossId: string; creature: BossEncounterCreature }) {
  const client = useQueryClient();
  const [file, setFile] = useState<File | null>(null);
  const upload = useMutation({
    mutationFn: async () => {
      if (!file) throw new Error("请选择 GIF、PNG、JPEG 或 WebP 图片");
      const body = new FormData();
      body.set("gif", file);
      return apiRequest(
        `/tactics/bosses/${encodeURIComponent(bossId)}/creatures/${creature.source}/${creature.id}/gif`,
        bossEncounterCreatureSchema,
        { method: "POST", body },
      );
    },
    onSuccess: async () => {
      toast.success(`${creature.name} 模型图片已上传`);
      setFile(null);
      await Promise.all([
        client.invalidateQueries({ queryKey: ["tactics", "boss-creatures", bossId] }),
        client.invalidateQueries({ queryKey: ["positioning", "creatures", bossId] }),
      ]);
    },
    onError: (reason) => toast.error("生物模型上传失败", { description: reason.message }),
  });
  const remove = useMutation({
    mutationFn: () =>
      apiRequest(
        `/tactics/bosses/${encodeURIComponent(bossId)}/creatures/${creature.source}/${creature.id}/gif`,
        bossEncounterCreatureSchema,
        { method: "DELETE" },
      ),
    onSuccess: async () => {
      toast.success(`${creature.name} 的动画关联已清除`);
      await Promise.all([
        client.invalidateQueries({ queryKey: ["tactics", "boss-creatures", bossId] }),
        client.invalidateQueries({ queryKey: ["positioning", "creatures", bossId] }),
      ]);
    },
    onError: (reason) => toast.error("无法清除 GIF 关联", { description: reason.message }),
  });

  return (
    <div className="grid min-w-0 grid-cols-1 items-center gap-3 rounded-lg border p-3 sm:grid-cols-[5rem_minmax(0,1fr)_auto]">
      <div className="grid size-20 place-items-center overflow-hidden rounded-md bg-muted/50">
        {creature.gifUrl ? (
          <GameIcon src={creature.gifUrl} alt={`${creature.name} 模型预览`} className="size-full object-contain" />
        ) : (
          <PawPrint className="size-8 text-muted-foreground" aria-hidden="true" />
        )}
      </div>
      <div className="min-w-0">
        <div className="flex flex-wrap items-center gap-2">
          <h2 className="font-medium">{creature.name}</h2>
          {creature.modelId !== null ? <Badge variant="outline">Model {creature.modelId}</Badge> : null}
          {creature.gifUrl ? <Badge>已配置动画</Badge> : <Badge variant="secondary">尚未配置</Badge>}
        </div>
        {creature.description ? (
          <p className="mt-1 line-clamp-2 text-sm text-muted-foreground">{creature.description}</p>
        ) : null}
        <p className="mt-1 text-xs text-muted-foreground">
          生物 ID {creature.id}
          {` · ${creature.source === "CREATURE" ? "JournalEncounterCreature" : "JournalEncounterSection"}`}
          {creature.modelFileDataId !== null ? ` · 模型文件 ID ${creature.modelFileDataId}` : " · 未关联模型文件"}
        </p>
      </div>
      <div className="flex min-w-0 flex-col items-stretch gap-2 sm:w-72">
        <CreatureGifFilePicker
          creatureName={creature.name}
          file={file}
          onFileChange={setFile}
          disabled={upload.isPending || remove.isPending}
        />
        <div className="flex gap-2">
          {creature.gifUrl ? (
            <Button
              type="button"
              size="sm"
              variant="ghost"
              disabled={remove.isPending || upload.isPending}
              onClick={() => remove.mutate()}
            >
              {remove.isPending ? <Spinner data-icon="inline-start" /> : <Trash2 data-icon="inline-start" />}
              清除关联
            </Button>
          ) : null}
          <Button
            type="button"
            size="sm"
            disabled={!file || upload.isPending || remove.isPending}
            onClick={() => upload.mutate()}
          >
            {upload.isPending ? <Spinner data-icon="inline-start" /> : <ImageUp data-icon="inline-start" />}
            {upload.isPending ? "上传中" : "上传动画"}
          </Button>
        </div>
      </div>
    </div>
  );
}

/** 使用站内按钮与附件样式展示待上传文件；浏览器原生文件对话框仅在点击选择时打开。 */
function CreatureGifFilePicker({
  creatureName,
  file,
  onFileChange,
  disabled,
}: {
  creatureName: string;
  file: File | null;
  onFileChange: (file: File | null) => void;
  disabled: boolean;
}) {
  const inputRef = useRef<HTMLInputElement>(null);

  const acceptFile = (candidate: File | null) => {
    if (!candidate) return;
    const fileName = candidate.name.toLowerCase();
    const supportedType = ["image/gif", "image/webp", "image/apng", "image/png", "image/jpeg"].includes(candidate.type);
    const supportedExtension = /\.(?:gif|webp|apng|png|jpe?g)$/u.test(fileName);
    if (!supportedType && !supportedExtension) {
      toast.error("请选择 GIF、PNG、JPEG 或 WebP 图片");
      return;
    }
    if (candidate.size === 0 || candidate.size > 32 * 1024 * 1024) {
      toast.error("图片文件大小需要大于 0 且不超过 32 MiB");
      return;
    }
    onFileChange(candidate);
  };

  return (
    <div className="flex min-w-0 items-center gap-2">
      <input
        ref={inputRef}
        type="file"
        accept="image/gif,.gif,image/webp,.webp,image/apng,image/png,.apng,.png,image/jpeg,.jpg,.jpeg"
        aria-label={`选择 ${creatureName} 图片文件`}
        className="sr-only"
        disabled={disabled}
        onChange={(event) => {
          acceptFile(event.currentTarget.files?.item(0) ?? null);
          event.currentTarget.value = "";
        }}
      />
      <Button
        type="button"
        size="sm"
        variant="outline"
        className="h-9 shrink-0 border-dashed bg-muted/20 hover:bg-muted/40"
        disabled={disabled}
        onDragOver={(event) => {
          event.preventDefault();
          event.dataTransfer.dropEffect = "copy";
        }}
        onDrop={(event) => {
          event.preventDefault();
          if (!disabled) acceptFile(event.dataTransfer.files.item(0));
        }}
        onClick={() => inputRef.current?.click()}
      >
        <ImageUp data-icon="inline-start" />
        选择图片文件
      </Button>
      {file ? (
        <Attachment size="sm" state="done" className="min-w-0 flex-1">
          <AttachmentMedia>
            <ImageUp aria-hidden="true" />
          </AttachmentMedia>
          <AttachmentContent>
            <AttachmentTitle title={file.name}>{file.name}</AttachmentTitle>
            <AttachmentDescription>{formatFileSize(file.size)}</AttachmentDescription>
          </AttachmentContent>
          <AttachmentActions>
            <AttachmentAction
              aria-label={`移除 ${creatureName} 待上传图片`}
              disabled={disabled}
              onClick={() => onFileChange(null)}
            >
              <X />
            </AttachmentAction>
          </AttachmentActions>
        </Attachment>
      ) : (
        <span className="min-w-0 truncate text-xs text-muted-foreground">
          拖入 GIF、PNG、JPEG 或 WebP · 最大 32 MiB
        </span>
      )}
    </div>
  );
}

function formatFileSize(bytes: number) {
  return bytes < 1024 * 1024
    ? `${Math.max(1, Math.round(bytes / 1024))} KiB`
    : `${(bytes / (1024 * 1024)).toFixed(1)} MiB`;
}
