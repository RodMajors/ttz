"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { hrContactConfigSchema, hrContactHistorySchema } from "@ttz/contracts";
import { formatTtzDateTime } from "@ttz/time";
import { CircleAlert, Clock3, ExternalLink, History, QrCode, Save } from "lucide-react";
import Image from "next/image";
import { type FormEvent, useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from "@/components/ui/card";
import { Empty, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from "@/components/ui/empty";
import { Field, FieldDescription, FieldError, FieldGroup, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { Spinner } from "@/components/ui/spinner";
import { apiRequest } from "@/lib/api-client";
import { HrAccess } from "../_components/hr-access";
import { type DirectoryMember, GroupUserPicker } from "../_components/hr-user-picker";

const configSchema = hrContactConfigSchema.nullable();
const acceptedTypes = ["image/png", "image/jpeg", "image/webp"];

export function RecruitmentSettingsScreen() {
  return <HrAccess>{() => <RecruitmentEditor />}</HrAccess>;
}

function RecruitmentEditor() {
  const client = useQueryClient();
  const fileInput = useRef<HTMLInputElement>(null);
  const [owner, setOwner] = useState<DirectoryMember | null>(null);
  const [file, setFile] = useState<File>();
  const [preview, setPreview] = useState("");
  const [fileError, setFileError] = useState<string>();
  const current = useQuery({
    queryKey: ["hr-contact", "admin"],
    queryFn: () => apiRequest("/recruitment/hr-contact/admin", configSchema),
  });
  const history = useQuery({
    queryKey: ["hr-contact", "history"],
    queryFn: () => apiRequest("/recruitment/hr-contact/history", hrContactHistorySchema),
  });
  useEffect(() => {
    if (!file) {
      setPreview("");
      return;
    }
    const url = URL.createObjectURL(file);
    setPreview(url);
    return () => URL.revokeObjectURL(url);
  }, [file]);
  const save = useMutation({
    mutationFn: async () => {
      if (!owner || !file) throw new Error("请选择二维码所属 HR 和待上传图片。");
      const body = new FormData();
      body.set("ownerUserId", owner.id);
      body.set("image", file);
      return apiRequest("/recruitment/hr-contact/admin", hrContactConfigSchema, { method: "PUT", body });
    },
    onSuccess: async (saved) => {
      client.setQueryData(["hr-contact", "admin"], saved);
      setOwner(null);
      setFile(undefined);
      if (fileInput.current) fileInput.current.value = "";
      await Promise.all([
        client.invalidateQueries({ queryKey: ["hr-contact"] }),
        client.invalidateQueries({ queryKey: ["public", "hr-contact"] }),
      ]);
      toast.success("HR 联系二维码已更新，历史记录已保存。");
    },
    onError: (error) => toast.error(error.message),
  });
  function chooseFile(next: File | undefined) {
    setFileError(undefined);
    if (!next) {
      setFile(undefined);
      return;
    }
    if (!acceptedTypes.includes(next.type) || next.size === 0 || next.size > 5 * 1024 * 1024) {
      setFileError("请选择 5 MiB 以内的 PNG、JPEG 或 WebP 图片。");
      setFile(undefined);
      return;
    }
    setFile(next);
  }
  function submit(event: FormEvent) {
    event.preventDefault();
    if (!save.isPending && owner && file) save.mutate();
  }
  return (
    <div className="flex flex-col gap-5">
      {current.isError ? (
        <Alert variant="destructive">
          <CircleAlert />
          <AlertTitle>招募资料读取失败</AlertTitle>
          <AlertDescription>{current.error?.message}</AlertDescription>
        </Alert>
      ) : null}
      <div className="grid items-start gap-5 xl:grid-cols-[minmax(0,1fr)_minmax(20rem,.8fr)]">
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <QrCode />
              微信二维码
            </CardTitle>
            <CardDescription>只接受可识别的微信联系二维码。图片会由服务端验证后保存到 COS。</CardDescription>
          </CardHeader>
          <form onSubmit={submit}>
            <CardContent>
              <FieldGroup>
                <Field>
                  <FieldLabel htmlFor="hr-contact-owner">二维码所属 HR</FieldLabel>
                  <GroupUserPicker
                    id="hr-contact-owner"
                    value={owner?.id ?? ""}
                    onChange={setOwner}
                    disabled={save.isPending}
                  />
                  <FieldDescription>仅可选择当前已审核的 HR 成员。</FieldDescription>
                </Field>
                <Field data-invalid={Boolean(fileError)}>
                  <FieldLabel htmlFor="hr-qr-image">二维码图片</FieldLabel>
                  <Input
                    ref={fileInput}
                    id="hr-qr-image"
                    type="file"
                    accept={acceptedTypes.join(",")}
                    disabled={save.isPending}
                    aria-invalid={Boolean(fileError)}
                    onChange={(event) => chooseFile(event.target.files?.[0])}
                  />
                  <FieldDescription>
                    PNG、JPEG、WebP，最大 5 MiB。请保留二维码四周的完整留白，避免裁切或遮挡。
                  </FieldDescription>
                  <FieldError>{fileError}</FieldError>
                </Field>
                {preview ? (
                  <Field>
                    <FieldLabel>待上传预览</FieldLabel>
                    <div className="flex flex-wrap items-end gap-4">
                      <div className="relative size-48 overflow-hidden rounded-lg border bg-white p-3">
                        <Image
                          src={preview}
                          alt="待上传 HR 微信二维码"
                          fill
                          className="object-contain p-3"
                          unoptimized
                        />
                      </div>
                      <div className="flex flex-col gap-1 text-sm">
                        <Badge variant="secondary">尚未发布</Badge>
                        <span className="text-muted-foreground">{owner ? `所属 ${owner.name}` : "请选择所属 HR"}</span>
                        <span className="text-muted-foreground">{file?.name}</span>
                      </div>
                    </div>
                  </Field>
                ) : null}
              </FieldGroup>
            </CardContent>
            <CardFooter className="mt-5 justify-end">
              <Button
                type="submit"
                disabled={!owner || !file || save.isPending || current.isPending || current.isError}
              >
                {save.isPending ? <Spinner data-icon="inline-start" /> : <Save data-icon="inline-start" />}
                {save.isPending ? "验证并上传中…" : "验证并保存二维码"}
              </Button>
            </CardFooter>
          </form>
        </Card>
        <Card>
          <CardHeader>
            <CardTitle>当前对外展示</CardTitle>
            <CardDescription>公开招募页面会引导访客扫描此二维码。</CardDescription>
          </CardHeader>
          <CardContent>
            {current.isPending ? (
              <Skeleton className="aspect-square w-56" />
            ) : current.data ? (
              <div className="flex flex-col items-center gap-4">
                <a
                  className="relative block aspect-square w-full max-w-64 rounded-lg border bg-white"
                  href={current.data.qrUrl}
                  target="_blank"
                  rel="noreferrer"
                >
                  <Image
                    src={current.data.qrUrl}
                    alt={`${current.data.owner.displayName}的微信二维码`}
                    fill
                    className="object-contain p-3"
                    unoptimized
                  />
                </a>
                <div className="flex flex-col items-center gap-1">
                  <span className="font-medium">{current.data.owner.displayName}</span>
                  <span className="text-xs text-muted-foreground">
                    {current.data.updatedBy.displayName} 更新于{" "}
                    {formatTtzDateTime(current.data.updatedAt, "yyyy-MM-dd HH:mm")}
                  </span>
                </div>
                <Button asChild variant="link" size="sm">
                  <a href="/recruitment" target="_blank" rel="noreferrer">
                    查看公开招募页 <ExternalLink data-icon="inline-end" />
                  </a>
                </Button>
              </div>
            ) : (
              <Empty>
                <EmptyHeader>
                  <EmptyMedia variant="icon">
                    <QrCode />
                  </EmptyMedia>
                  <EmptyTitle>尚未配置 HR 二维码</EmptyTitle>
                  <EmptyDescription>上传并验证后，即可在公开站引导访客联系 HR。</EmptyDescription>
                </EmptyHeader>
              </Empty>
            )}
          </CardContent>
        </Card>
      </div>
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <History />
            变更历史
          </CardTitle>
          <CardDescription>每次变更都会保留当时的二维码、所属 HR、操作者和时间。</CardDescription>
        </CardHeader>
        <CardContent>
          {history.isPending ? (
            <Skeleton className="h-36 w-full" />
          ) : history.isError ? (
            <Alert variant="destructive">
              <CircleAlert />
              <AlertTitle>历史记录暂时不可用</AlertTitle>
              <AlertDescription>{history.error.message}</AlertDescription>
            </Alert>
          ) : history.data?.length ? (
            <div className="flex flex-col gap-3">
              {history.data.map((entry) => (
                <div className="flex flex-wrap items-center gap-4 rounded-lg border p-3" key={entry.id}>
                  <a
                    className="relative size-20 shrink-0 overflow-hidden rounded-md border bg-white"
                    href={entry.qrUrl}
                    target="_blank"
                    rel="noreferrer"
                  >
                    <Image
                      src={entry.qrUrl}
                      alt={`${entry.owner.displayName}的历史二维码`}
                      fill
                      unoptimized
                      className="object-contain p-1"
                    />
                  </a>
                  <div className="flex flex-col gap-1 text-sm">
                    <span className="font-medium">{entry.owner.displayName}</span>
                    <span className="text-muted-foreground">由 {entry.changedBy.displayName} 更新</span>
                    <span className="inline-flex items-center gap-1.5 text-xs text-muted-foreground">
                      <Clock3 size={12} />
                      {formatTtzDateTime(entry.changedAt, "yyyy-MM-dd HH:mm:ss")}
                    </span>
                  </div>
                </div>
              ))}
            </div>
          ) : (
            <p className="py-5 text-sm text-muted-foreground">还没有二维码变更记录。</p>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
