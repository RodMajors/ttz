"use client";

import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  authUserSchema,
  publicToolDirectorySchema,
  toolCategoryInputSchema,
  toolDirectoryAdminSchema,
  toolDirectoryDeleteResultSchema,
  toolDirectoryIdResultSchema,
  toolLinkIconUploadSchema,
  toolLinkInputSchema,
} from "@ttz/contracts";
import { CircleAlert, Link2, Loader2, Pencil, Plus, Settings2, Trash2, Upload } from "lucide-react";
import { type FormEvent, useEffect, useRef, useState } from "react";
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
import { Accordion, AccordionContent, AccordionItem, AccordionTrigger } from "@/components/ui/accordion";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Empty, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from "@/components/ui/empty";
import { Field, FieldGroup, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { ApiError, apiRequest } from "@/lib/api-client";

export function ToolsScreen() {
  const queryClient = useQueryClient();
  const [manageOpen, setManageOpen] = useState(false);
  const me = useQuery({ queryKey: ["auth", "me"], queryFn: () => apiRequest("/auth/me", authUserSchema) });
  const directory = useQuery({
    queryKey: ["public", "tools"],
    queryFn: () => apiRequest("/public/tools", publicToolDirectorySchema),
  });
  const adminDirectory = useQuery({
    queryKey: ["tool-directory-admin"],
    queryFn: () => apiRequest("/tool-directory-admin", toolDirectoryAdminSchema),
    enabled: (me.data?.privilege ?? 0) >= 1 && manageOpen,
  });
  const refresh = async () =>
    Promise.all([
      queryClient.invalidateQueries({ queryKey: ["public", "tools"] }),
      queryClient.invalidateQueries({ queryKey: ["tool-directory-admin"] }),
    ]);
  return (
    <div className="flex flex-col gap-5">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <p className="text-sm text-muted-foreground">公会工具箱</p>
          <h1 className="text-3xl font-semibold tracking-tight">常用工具</h1>
          <p className="mt-2 text-sm text-muted-foreground">按分类整理公会常用的外部网站入口。</p>
        </div>
        {(me.data?.privilege ?? 0) >= 1 ? (
          <Button onClick={() => setManageOpen(true)}>
            <Settings2 data-icon="inline-start" />
            管理工具
          </Button>
        ) : null}
      </div>
      {directory.isPending ? <Skeleton className="h-64 w-full" /> : null}
      {directory.isError ? (
        <Alert variant="destructive">
          <CircleAlert />
          <AlertTitle>工具目录不可用</AlertTitle>
          <AlertDescription>{directory.error.message}</AlertDescription>
        </Alert>
      ) : null}
      {directory.data?.categories.length ? (
        <div className="flex flex-col gap-6">
          {directory.data.categories.map((category) => (
            <section key={category.id} className="flex flex-col gap-3">
              <div>
                <h2 className="text-xl font-semibold">{category.name}</h2>
                {category.description ? <p className="text-sm text-muted-foreground">{category.description}</p> : null}
              </div>
              <div className="grid grid-cols-3 gap-4 sm:grid-cols-4 md:grid-cols-6 lg:grid-cols-8">
                {category.links.map((item) => (
                  <a
                    key={item.id}
                    href={item.url}
                    target="_blank"
                    rel="noreferrer"
                    title={item.description ?? item.name}
                    className="flex min-w-0 flex-col items-center gap-2 rounded-xl p-3 text-center transition-colors hover:bg-muted"
                  >
                    <GameIcon src={item.iconUrl} alt="" className="size-12 rounded-xl object-contain" />
                    <span className="w-full truncate text-sm font-medium">{item.name}</span>
                  </a>
                ))}
              </div>
            </section>
          ))}
        </div>
      ) : directory.data ? (
        <Empty className="min-h-64 border">
          <EmptyHeader>
            <EmptyMedia variant="icon">
              <Link2 />
            </EmptyMedia>
            <EmptyTitle>暂无工具链接</EmptyTitle>
            <EmptyDescription>管理员可以在此页面添加网站和分类。</EmptyDescription>
          </EmptyHeader>
        </Empty>
      ) : null}
      <ToolDirectoryDialog
        open={manageOpen}
        onOpenChange={setManageOpen}
        value={adminDirectory.data}
        loading={adminDirectory.isPending}
        error={adminDirectory.error?.message}
        onChanged={refresh}
      />
    </div>
  );
}

function ToolDirectoryDialog({
  open,
  onOpenChange,
  value,
  loading,
  error,
  onChanged,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  value?: z.infer<typeof toolDirectoryAdminSchema>;
  loading: boolean;
  error?: string;
  onChanged: () => Promise<unknown>;
}) {
  const [categoryOpen, setCategoryOpen] = useState(false);
  const [linkOpen, setLinkOpen] = useState(false);
  const [linkCategoryId, setLinkCategoryId] = useState<string>();
  const [openCategories, setOpenCategories] = useState<string[]>([]);
  useEffect(() => {
    if (open) setOpenCategories([]);
  }, [open]);
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="flex max-h-[90vh] flex-col overflow-hidden sm:max-w-4xl">
        <DialogHeader className="shrink-0">
          <DialogTitle>管理常用工具</DialogTitle>
          <DialogDescription>维护工具分类和外部网站链接。添加网站时会自动获取并保存网站图标。</DialogDescription>
        </DialogHeader>
        {loading ? <Skeleton className="h-40 w-full" /> : null}
        {error ? (
          <Alert variant="destructive">
            <AlertDescription>{error}</AlertDescription>
          </Alert>
        ) : null}
        {value ? (
          <div className="min-h-0 flex-1 overflow-y-auto pr-1">
            <div className="mb-4 flex flex-wrap items-center justify-between gap-2 border-b pb-4">
              <p className="text-sm text-muted-foreground">
                {value.categories.length} 个分类，
                {value.categories.reduce((total, category) => total + category.links.length, 0)} 个网站
              </p>
              <div className="flex flex-wrap gap-2">
                <Button size="sm" onClick={() => setCategoryOpen(true)}>
                  <Plus data-icon="inline-start" />
                  新增分类
                </Button>
              </div>
            </div>
            <Accordion
              type="multiple"
              value={openCategories}
              onValueChange={setOpenCategories}
              className="flex flex-col gap-3"
            >
              {value.categories.map((category) => (
                <CategoryManagementCard
                  key={category.id}
                  category={category}
                  categories={value.categories}
                  onChanged={onChanged}
                  onAddLink={() => {
                    setLinkCategoryId(category.id);
                    setLinkOpen(true);
                  }}
                />
              ))}
            </Accordion>
          </div>
        ) : null}
        <DialogFooter className="shrink-0 border-t pt-4">
          <Button variant="outline" onClick={() => onOpenChange(false)}>
            关闭
          </Button>
        </DialogFooter>
      </DialogContent>
      <CategoryDialog open={categoryOpen} onOpenChange={setCategoryOpen} onChanged={onChanged} />
      <LinkDialog
        open={linkOpen}
        onOpenChange={setLinkOpen}
        categories={value?.categories ?? []}
        onChanged={onChanged}
        initialCategoryId={linkCategoryId}
      />
    </Dialog>
  );
}

function CategoryManagementCard({
  category,
  categories,
  onChanged,
  onAddLink,
}: {
  category: z.infer<typeof toolDirectoryAdminSchema>["categories"][number];
  categories: z.infer<typeof toolDirectoryAdminSchema>["categories"];
  onChanged: () => Promise<unknown>;
  onAddLink: () => void;
}) {
  const [busy, setBusy] = useState(false);
  const [editOpen, setEditOpen] = useState(false);
  const remove = async () => {
    if (category.links.length || !window.confirm(`删除分类“${category.name}”？`)) return;
    setBusy(true);
    try {
      await apiRequest(`/tool-directory-admin/categories/${category.id}`, toolDirectoryDeleteResultSchema, {
        method: "DELETE",
      });
      await onChanged();
    } finally {
      setBusy(false);
    }
  };
  return (
    <AccordionItem value={category.id} className="rounded-xl border px-4">
      <div className="flex items-center gap-3 justify-between">
        <AccordionTrigger className="min-w-0 flex-1 py-3 hover:no-underline">
          <div className="min-w-0 text-left">
            <p className="truncate font-semibold">{category.name}</p>
          </div>
        </AccordionTrigger>
        <div className="flex shrink-0 gap-1 justify-end">
          <Button size="icon-sm" variant="ghost" onClick={onAddLink} aria-label="新增网站">
            <Plus />
          </Button>
          <Button size="icon-sm" variant="ghost" onClick={() => setEditOpen(true)} aria-label="编辑分类">
            <Pencil />
          </Button>
          <Button
            size="icon-sm"
            variant="ghost"
            onClick={remove}
            disabled={busy || Boolean(category.links.length)}
            aria-label="删除分类"
          >
            <Trash2 />
          </Button>
        </div>
      </div>
      <AccordionContent key={`${category.id}:${category.links.length}`} className="pb-4">
        {category.links.length ? (
          <div className="grid gap-2 sm:grid-cols-2">
            {category.links.map((link) => (
              <LinkManagementRow key={link.id} link={link} categories={categories} onChanged={onChanged} />
            ))}
          </div>
        ) : (
          <p className="rounded-lg border border-dashed p-4 text-center text-sm text-muted-foreground">暂无网站</p>
        )}
      </AccordionContent>
      <CategoryDialog open={editOpen} onOpenChange={setEditOpen} onChanged={onChanged} category={category} />
    </AccordionItem>
  );
}

function LinkManagementRow({
  link,
  categories,
  onChanged,
}: {
  link: z.infer<typeof toolDirectoryAdminSchema>["categories"][number]["links"][number];
  categories: z.infer<typeof toolDirectoryAdminSchema>["categories"];
  onChanged: () => Promise<unknown>;
}) {
  const [editOpen, setEditOpen] = useState(false);
  const [uploading, setUploading] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const remove = async () => {
    if (!window.confirm(`删除网站“${link.name}”？`)) return;
    await apiRequest(`/tool-directory-admin/links/${link.id}`, toolDirectoryDeleteResultSchema, { method: "DELETE" });
    await onChanged();
  };
  const uploadIcon = async (file: File) => {
    setUploading(true);
    try {
      const body = new FormData();
      body.set("icon", file);
      await apiRequest(`/tool-directory-admin/links/${link.id}/icon`, toolLinkIconUploadSchema, {
        method: "POST",
        body,
      });
      await onChanged();
      toast.success("网站图标已替换");
    } catch (error) {
      toast.error("网站图标上传失败", { description: error instanceof Error ? error.message : "请重试" });
    } finally {
      setUploading(false);
      if (fileInputRef.current) fileInputRef.current.value = "";
    }
  };
  return (
    <>
      <div className="flex min-w-0 items-center justify-between gap-3 rounded-lg border bg-muted/20 p-2.5">
        <div className="flex min-w-0 items-center gap-3">
          <GameIcon src={link.iconUrl} alt="" className="size-8 rounded object-contain" />
          <div className="min-w-0">
            <p className="truncate font-medium mb-0!">{link.name}</p>
            <p className="truncate text-xs text-muted-foreground">{link.url}</p>
          </div>
        </div>
        <div className="flex gap-1">
          <input
            ref={fileInputRef}
            type="file"
            accept="image/png,image/jpeg,image/webp,image/gif,image/apng,image/x-icon,.ico"
            className="hidden"
            onChange={(event) => {
              const file = event.target.files?.[0];
              if (file) void uploadIcon(file);
            }}
          />
          <Button
            size="icon-sm"
            variant="ghost"
            onClick={() => fileInputRef.current?.click()}
            disabled={uploading}
            aria-label="替换网站图标"
          >
            {uploading ? <Loader2 className="animate-spin" /> : <Upload />}
          </Button>
          <Button size="icon-sm" variant="ghost" onClick={() => setEditOpen(true)} aria-label="编辑网站">
            <Pencil />
          </Button>
          <Button size="icon-sm" variant="ghost" onClick={remove} aria-label="删除网站">
            <Trash2 />
          </Button>
        </div>
      </div>
      <LinkDialog
        open={editOpen}
        onOpenChange={setEditOpen}
        categories={categories}
        onChanged={onChanged}
        link={link}
      />
    </>
  );
}

function CategoryDialog({
  open,
  onOpenChange,
  onChanged,
  category,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onChanged: () => Promise<unknown>;
  category?: z.infer<typeof toolDirectoryAdminSchema>["categories"][number];
}) {
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    const body = toolCategoryInputSchema.parse({
      name: data.get("name"),
      description: data.get("description") || null,
      sortOrder: Number(data.get("sortOrder") || 0),
    });
    await apiRequest(
      category ? `/tool-directory-admin/categories/${category.id}` : "/tool-directory-admin/categories",
      toolDirectoryIdResultSchema,
      {
        method: category ? "PATCH" : "POST",
        body: JSON.stringify(body),
      },
    );
    await onChanged();
    onOpenChange(false);
  }
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{category ? "编辑分类" : "新增分类"}</DialogTitle>
        </DialogHeader>
        <form onSubmit={submit}>
          <FieldGroup>
            <Field>
              <FieldLabel htmlFor="tool-category-name">分类名称</FieldLabel>
              <Input id="tool-category-name" name="name" defaultValue={category?.name} required />
            </Field>
            <Field>
              <FieldLabel htmlFor="tool-category-description">说明</FieldLabel>
              <Input id="tool-category-description" name="description" defaultValue={category?.description ?? ""} />
            </Field>
            <Field>
              <FieldLabel htmlFor="tool-category-sort">排序</FieldLabel>
              <Input id="tool-category-sort" name="sortOrder" type="number" defaultValue={category?.sortOrder ?? 0} />
            </Field>
          </FieldGroup>
          <DialogFooter>
            <Button type="submit">保存</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function LinkDialog({
  open,
  onOpenChange,
  categories,
  onChanged,
  link,
  initialCategoryId,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  categories: z.infer<typeof toolDirectoryAdminSchema>["categories"];
  onChanged: () => Promise<unknown>;
  link?: z.infer<typeof toolDirectoryAdminSchema>["categories"][number]["links"][number];
  initialCategoryId?: string;
}) {
  const [categoryId, setCategoryId] = useState(link?.categoryId ?? categories[0]?.id ?? "");
  const [isActive, setIsActive] = useState(link?.isActive ?? true);
  const [error, setError] = useState<string>();
  const [submitting, setSubmitting] = useState(false);
  useEffect(() => {
    if (!open) return;
    setCategoryId(link?.categoryId ?? initialCategoryId ?? categories[0]?.id ?? "");
    setIsActive(link?.isActive ?? true);
    setError(undefined);
  }, [open, link, initialCategoryId, categories]);
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (submitting) return;
    setError(undefined);
    setSubmitting(true);
    try {
      const data = new FormData(event.currentTarget);
      const url = String(data.get("url"));
      const selectedCategoryId = categoryId || categories[0]?.id;
      if (!selectedCategoryId) {
        setError("请先创建一个工具分类");
        return;
      }
      let iconUrl = link?.iconUrl ?? null;
      try {
        const icon = await apiRequest("/tool-directory-admin/icon", toolLinkIconUploadSchema, {
          method: "POST",
          body: JSON.stringify({ url }),
        });
        iconUrl = icon.iconUrl;
      } catch (iconError) {
        if (!(iconError instanceof ApiError) || !iconError.code.startsWith("TOOL_ICON_")) throw iconError;
      }
      const body = toolLinkInputSchema.parse({
        categoryId: selectedCategoryId,
        name: data.get("name"),
        url,
        description: data.get("description") || null,
        sortOrder: Number(data.get("sortOrder") || 0),
        iconUrl,
        isActive,
      });
      await apiRequest(
        link ? `/tool-directory-admin/links/${link.id}` : "/tool-directory-admin/links",
        toolDirectoryIdResultSchema,
        {
          method: link ? "PATCH" : "POST",
          body: JSON.stringify(body),
        },
      );
      await onChanged();
      onOpenChange(false);
    } catch (submitError) {
      setError(submitError instanceof Error ? submitError.message : "保存网站失败");
    } finally {
      setSubmitting(false);
    }
  }
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{link ? "编辑网站" : "新增网站"}</DialogTitle>
          <DialogDescription>保存时会尝试获取网站 favicon，获取不到时仍会保存网站链接。</DialogDescription>
        </DialogHeader>
        {error ? (
          <Alert variant="destructive">
            <AlertDescription>{error}</AlertDescription>
          </Alert>
        ) : null}
        <form onSubmit={submit}>
          <FieldGroup>
            <Field>
              <FieldLabel htmlFor="tool-link-name">网站名称</FieldLabel>
              <Input id="tool-link-name" name="name" defaultValue={link?.name} required />
            </Field>
            <Field>
              <FieldLabel htmlFor="tool-link-url">网站链接</FieldLabel>
              <Input
                id="tool-link-url"
                name="url"
                type="url"
                defaultValue={link?.url}
                required
                placeholder="https://example.com"
              />
            </Field>
            <Field>
              <FieldLabel htmlFor="tool-link-category">分类</FieldLabel>
              <Select value={categoryId || undefined} onValueChange={setCategoryId} isDisabled={submitting}>
                <SelectTrigger id="tool-link-category">
                  <SelectValue placeholder="选择分类" />
                </SelectTrigger>
                <SelectContent>
                  <SelectGroup>
                    {categories.map((category) => (
                      <SelectItem key={category.id} value={category.id}>
                        {category.name}
                      </SelectItem>
                    ))}
                  </SelectGroup>
                </SelectContent>
              </Select>
            </Field>
            <Field>
              <FieldLabel htmlFor="tool-link-description">说明</FieldLabel>
              <Input id="tool-link-description" name="description" defaultValue={link?.description ?? ""} />
            </Field>
            <Field>
              <FieldLabel htmlFor="tool-link-sort">排序</FieldLabel>
              <Input id="tool-link-sort" name="sortOrder" type="number" defaultValue={link?.sortOrder ?? 0} />
            </Field>
            <Field orientation="horizontal">
              <Checkbox
                id="tool-link-active"
                checked={isActive}
                onCheckedChange={(checked) => setIsActive(checked === true)}
              />
              <FieldLabel htmlFor="tool-link-active">在常用工具页公开显示</FieldLabel>
            </Field>
          </FieldGroup>
          <DialogFooter>
            <Button type="submit" disabled={submitting || !categories.length}>
              {submitting ? <Loader2 className="animate-spin" data-icon="inline-start" /> : null}
              {submitting ? "保存中…" : "保存"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
