import { useMutation, useQueryClient } from "@tanstack/react-query";
import {
  type RaidProgressPlan,
  raidHighlightInputSchema,
  raidHighlightSchema,
  raidHighlightUpdateSchema,
} from "@ttz/contracts";
import { Pencil, Upload } from "lucide-react";
import Image from "next/image";
import { type FormEvent, useEffect, useId, useState } from "react";
import { toast } from "sonner";
import type { z } from "zod";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/app-dialog";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Field, FieldContent, FieldDescription, FieldError, FieldGroup, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Spinner } from "@/components/ui/spinner";
import { apiRequest } from "@/lib/api-client";
import { RaidFilters } from "./raid-filters";

export type Highlight = z.infer<typeof raidHighlightSchema>;
type EditorProps =
  | { item: Highlight }
  | {
      item?: never;
      plans: RaidProgressPlan[];
      plan: RaidProgressPlan;
      bossId: string;
      onSaved: (planId: string, bossId: string) => void;
    };

export function HighlightEditor(props: EditorProps) {
  const [open, setOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const { item } = props;
  return (
    <Dialog
      open={open}
      onOpenChange={(value) => {
        if (!saving) setOpen(value);
      }}
    >
      <DialogTrigger asChild>
        {item ? (
          <Button type="button" size="sm" variant="outline">
            <Pencil data-icon="inline-start" />
            编辑
          </Button>
        ) : (
          <Button type="button">
            <Upload data-icon="inline-start" />
            上传合影
          </Button>
        )}
      </DialogTrigger>
      <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-xl" showCloseButton={!saving}>
        <DialogHeader>
          <DialogTitle>{item ? "编辑高光" : "上传首杀合影"}</DialogTitle>
          <DialogDescription>
            {item ? `${item.raidName} · ${item.bossName}` : "同一首领可以上传多张合影。请先确认画面适合分享。"}
          </DialogDescription>
        </DialogHeader>
        <EditorForm {...props} close={() => setOpen(false)} setSaving={setSaving} />
      </DialogContent>
    </Dialog>
  );
}

function EditorForm(props: EditorProps & { close: () => void; setSaving: (saving: boolean) => void }) {
  const id = useId();
  const client = useQueryClient();
  const { item, close, setSaving } = props;
  const [planId, setPlanId] = useState(item ? item.progressPlanId : props.plan.id);
  const [bossId, setBossId] = useState(item ? item.bossId : props.bossId);
  const plan = item ? null : props.plans.find((p) => p.id === planId);
  const [file, setFile] = useState<File>();
  const [fileError, setFileError] = useState<string>();
  const [videoError, setVideoError] = useState<string>();
  const [isDefault, setDefault] = useState(item?.isDefault ?? false);
  const [preview, setPreview] = useState(item?.imageUrl);
  useEffect(() => {
    if (!file) return;
    const url = URL.createObjectURL(file);
    setPreview(url);
    return () => URL.revokeObjectURL(url);
  }, [file]);
  const mutation = useMutation({
    mutationFn: (videoUrl: string | null) => {
      if (item) {
        const body = raidHighlightUpdateSchema.parse({ videoUrl, isDefault });
        return apiRequest(`/raid-progress/highlights/${item.id}`, raidHighlightSchema, {
          method: "PATCH",
          body: JSON.stringify(body),
        });
      }
      if (!file || !plan?.bosses.some((boss) => boss.id === bossId)) throw new Error("请选择团本计划、首领和合影。");
      const input = raidHighlightInputSchema.parse({ progressPlanId: planId, bossId, videoUrl, isDefault });
      const body = new FormData();
      body.set("progressPlanId", input.progressPlanId);
      body.set("bossId", input.bossId);
      body.set("isDefault", String(input.isDefault));
      if (input.videoUrl) body.set("videoUrl", input.videoUrl);
      body.set("image", file);
      return apiRequest("/raid-progress/highlights/upload", raidHighlightSchema, { method: "POST", body });
    },
    onMutate: () => setSaving(true),
    onSettled: () => setSaving(false),
    onSuccess: (saved) => {
      close();
      if (!props.item) props.onSaved(saved.progressPlanId, saved.bossId);
      void client.invalidateQueries({ queryKey: ["raid-highlights"] });
      toast.success(item ? "高光设置已保存" : "首杀合影已上传");
    },
  });
  function selectFile(next?: File) {
    const error =
      next &&
      (!["image/png", "image/jpeg", "image/webp"].includes(next.type)
        ? "请选择 PNG、JPEG 或 WebP 图片。"
        : !next.size || next.size > 8 * 1024 * 1024
          ? "图片不能为空，也不能超过 8 MiB。"
          : undefined);
    setFileError(error);
    setFile(error ? undefined : next);
    setPreview(undefined);
  }
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (mutation.isPending) return;
    const videoUrl = String(new FormData(event.currentTarget).get("videoUrl") ?? "").trim() || null;
    if (videoUrl) {
      let url: URL;
      try {
        url = new URL(videoUrl);
      } catch {
        return setVideoError("请输入完整的视频链接。");
      }
      if (url.protocol !== "https:" || url.username || url.password)
        return setVideoError("请使用不含账号或密码的 HTTPS 视频链接。");
    }
    mutation.mutate(videoUrl);
  }
  return (
    <form className="flex min-w-0 flex-col gap-5" onSubmit={submit}>
      <FieldGroup>
        {!item && plan && (
          <RaidFilters
            plans={props.plans}
            plan={plan}
            bossId={bossId}
            onChange={(nextPlan, nextBoss) => {
              setPlanId(nextPlan);
              setBossId(nextBoss);
            }}
          />
        )}
        {!item && (
          <Field data-invalid={!!fileError}>
            <FieldLabel htmlFor={`image-${id}`}>首杀图片</FieldLabel>
            <Input
              id={`image-${id}`}
              type="file"
              accept="image/png,image/jpeg,image/webp"
              required
              disabled={mutation.isPending}
              aria-invalid={!!fileError}
              onChange={(event) => selectFile(event.target.files?.[0])}
            />
            <FieldDescription>支持 PNG、JPEG 和 WebP，单张不超过 8 MiB。</FieldDescription>
            <FieldError>{fileError}</FieldError>
          </Field>
        )}
        {preview && (
          <div className="relative h-40 overflow-hidden rounded-lg bg-muted">
            <Image alt="合影预览" fill unoptimized className="object-contain" src={preview} />
          </div>
        )}
        <Field data-invalid={!!videoError}>
          <FieldLabel htmlFor={`video-${id}`}>视频链接（可选）</FieldLabel>
          <Input
            id={`video-${id}`}
            name="videoUrl"
            type="url"
            maxLength={2048}
            placeholder="https://"
            defaultValue={item?.videoUrl ?? ""}
            aria-invalid={!!videoError}
            onChange={() => setVideoError(undefined)}
            disabled={mutation.isPending}
          />
          <FieldDescription>仅支持 HTTPS 链接。{item?.videoUrl ? "清空后保存即可移除链接。" : ""}</FieldDescription>
          <FieldError>{videoError}</FieldError>
        </Field>
        <Field orientation="horizontal">
          <Checkbox
            id={`default-${id}`}
            checked={isDefault}
            disabled={mutation.isPending}
            onCheckedChange={(checked) => setDefault(checked === true)}
          />
          <FieldContent>
            <FieldLabel htmlFor={`default-${id}`}>设为首页默认图</FieldLabel>
            <FieldDescription>勾选后会替换该计划中这位首领的默认图，原图仍保留在相册中。</FieldDescription>
          </FieldContent>
        </Field>
        <FieldError>{mutation.error?.message}</FieldError>
      </FieldGroup>
      <DialogFooter>
        <Button type="button" variant="outline" disabled={mutation.isPending} onClick={close}>
          取消
        </Button>
        <Button type="submit" disabled={mutation.isPending || (!item && (!file || !bossId || !plan))}>
          {mutation.isPending && <Spinner data-icon="inline-start" />}
          {item ? "保存更改" : "确认上传"}
        </Button>
      </DialogFooter>
    </form>
  );
}
