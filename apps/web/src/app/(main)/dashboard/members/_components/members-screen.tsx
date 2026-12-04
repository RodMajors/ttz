"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  authUserSchema,
  characterVerificationDecisionSchema,
  guildGroupInputSchema,
  guildGroupListSchema,
  guildGroupSchema,
  memberApprovalSchema,
  memberListSchema,
  pendingCharacterVerificationSchema,
  pendingMemberListSchema,
  raidProgressPlanListSchema,
} from "@ttz/contracts";
import { Check, CircleAlert, Plus, Settings2, ShieldCheck, UserCheck, X } from "lucide-react";
import Link from "next/link";
import { type FormEvent, useState } from "react";
import { z } from "zod";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/app-dialog";
import { Select, SelectContent, SelectGroup, SelectItem, SelectTrigger, SelectValue } from "@/components/app-select";
import { ClassAccent } from "@/components/class-accent";
import { GameIcon } from "@/components/game-icon";
import { MotionReveal } from "@/components/motion-reveal";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardAction, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Field, FieldGroup, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { Spinner } from "@/components/ui/spinner";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { apiRequest } from "@/lib/api-client";
import { MemberDirectory } from "../../_components/member-table";

const changedSchema = z.unknown();

export function MembersScreen() {
  const client = useQueryClient();
  const me = useQuery({
    queryKey: ["auth", "me"],
    queryFn: () => apiRequest("/auth/me", authUserSchema),
  });
  const members = useQuery({
    queryKey: ["members"],
    queryFn: () => apiRequest("/members?page=1&pageSize=100", memberListSchema),
  });
  const groups = useQuery({
    queryKey: ["guild-groups"],
    queryFn: () => apiRequest("/guild-groups", guildGroupListSchema),
  });
  const pending = useQuery({
    queryKey: ["members", "pending"],
    queryFn: () => apiRequest("/members/pending?page=1&pageSize=50", pendingMemberListSchema),
    enabled: (me.data?.privilege ?? 0) >= 1,
  });
  const pendingCharacters = useQuery({
    queryKey: ["characters", "pending-verification"],
    queryFn: () => apiRequest("/characters/pending-verification", pendingCharacterVerificationSchema),
    enabled: (me.data?.privilege ?? 0) >= 1,
  });
  const [error, setError] = useState<string>();
  const mutate = useMutation({
    mutationFn: ({ path, method, body }: { path: string; method: "POST" | "PATCH" | "DELETE"; body?: unknown }) =>
      apiRequest(path, changedSchema, {
        method,
        body: body ? JSON.stringify(body) : undefined,
      }),
    onSuccess: async () => {
      setError(undefined);
      await Promise.all([
        client.invalidateQueries({ queryKey: ["members"] }),
        client.invalidateQueries({ queryKey: ["guild-groups"] }),
        client.invalidateQueries({
          queryKey: ["characters", "pending-verification"],
        }),
        client.invalidateQueries({ queryKey: ["characters"] }),
      ]);
    },
    onError: (reason) => setError(reason.message),
  });
  if (me.isPending || members.isPending || groups.isPending) return <Skeleton className="h-96 w-full" />;
  if (me.isError || members.isError || groups.isError)
    return (
      <Alert variant="destructive">
        <CircleAlert />
        <AlertTitle>成员数据暂时不可用</AlertTitle>
        <AlertDescription>{me.error?.message ?? members.error?.message ?? groups.error?.message}</AlertDescription>
      </Alert>
    );
  return (
    <MotionReveal className="flex flex-col gap-5">
      {me.data.privilege >= 1 ? <PendingMembers query={pending} mutate={mutate} /> : null}
      {me.data.privilege >= 1 ? <PendingCharacters query={pendingCharacters} mutate={mutate} /> : null}
      <MemberDirectory
        members={members.data.items}
        groups={groups.data}
        title="成员列表"
        description="身份组只用于展示和统计，权限由审核状态与管理员决定。"
        emptyDescription="成员完成微信登录和管理员审核后会出现在这里。"
        currentUserId={me.data.id}
        showPrivilegeFilter={me.data.privilege >= 1}
        renderActions={
          me.data.privilege >= 1
            ? (member) => (
                <div className="flex items-center gap-1">
                  <Tooltip>
                    <TooltipTrigger asChild>
                      <Button asChild size="icon" variant="ghost" aria-label={`打开${member.name ?? "成员"}主页管理`}>
                        <Link href={`/dashboard/members/${member.id}`}>
                          <UserCheck />
                        </Link>
                      </Button>
                    </TooltipTrigger>
                    <TooltipContent>成员资料与角色验证</TooltipContent>
                  </Tooltip>
                  <MemberManagement
                    member={member}
                    groups={groups.data}
                    currentPrivilege={me.data.privilege}
                    currentUserId={me.data.id}
                    mutate={mutate}
                  />
                </div>
              )
            : undefined
        }
      />
      {error ? (
        <Alert variant="destructive">
          <AlertTitle>成员操作失败</AlertTitle>
          <AlertDescription>{error}</AlertDescription>
        </Alert>
      ) : null}
      {me.data.privilege >= 1 ? <GroupManagement groups={groups.data} /> : null}
    </MotionReveal>
  );
}

function PendingCharacters({
  query,
  mutate,
}: {
  query: ReturnType<typeof useQuery<z.infer<typeof pendingCharacterVerificationSchema>>>;
  mutate: ReturnType<
    typeof useMutation<
      unknown,
      Error,
      {
        path: string;
        method: "POST" | "PATCH" | "DELETE";
        body?: unknown;
      }
    >
  >;
}) {
  const characters = query.data ?? [];
  if (!characters.length && !query.isPending) return null;
  return (
    <Card>
      <CardHeader>
        <CardTitle>待审核角色</CardTitle>
        <CardDescription>WCL 搜索确认的角色需由管理员审核归属；WCL 认领结果会自动验证。</CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-3">
        {query.isPending ? <Skeleton className="h-20 w-full" /> : null}
        {characters.map((character) => (
          <div key={character.id} className="flex flex-wrap items-center justify-between gap-3 rounded-lg border p-3">
            <div>
              <p className="font-medium">
                <GameIcon
                  src={character.classIconUrl}
                  alt=""
                  className="mr-1 inline-block size-4 rounded align-[-3px]"
                />
                {character.name} · {character.realm} ·{" "}
                <ClassAccent color={character.classColor}>{character.className}</ClassAccent>
              </p>
              <p className="text-xs text-muted-foreground">申请人：{character.memberName}</p>
            </div>
            <div className="flex gap-2">
              <Button
                size="sm"
                onClick={() =>
                  mutate.mutate({
                    path: `/characters/${character.id}/verification-decision`,
                    method: "POST",
                    body: characterVerificationDecisionSchema.parse({ approved: true }),
                  })
                }
              >
                通过
              </Button>
              <Button
                size="sm"
                variant="destructive"
                onClick={() =>
                  mutate.mutate({
                    path: `/characters/${character.id}/verification-decision`,
                    method: "POST",
                    body: characterVerificationDecisionSchema.parse({
                      approved: false,
                      note: "请联系管理员确认角色归属",
                    }),
                  })
                }
              >
                拒绝
              </Button>
            </div>
          </div>
        ))}
      </CardContent>
    </Card>
  );
}

function PendingMembers({
  query,
  mutate,
}: {
  query: ReturnType<typeof useQuery<z.infer<typeof pendingMemberListSchema>>>;
  mutate: ReturnType<
    typeof useMutation<
      unknown,
      Error,
      {
        path: string;
        method: "POST" | "PATCH" | "DELETE";
        body?: unknown;
      }
    >
  >;
}) {
  const items = query.data?.items ?? [];
  if (!items.length && !query.isPending) return null;
  return (
    <Card>
      <CardHeader>
        <CardTitle>待审核成员</CardTitle>
        <CardDescription>所有首次微信登录用户都需要管理员审核。</CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-3">
        {query.isPending ? (
          <Skeleton className="h-24 w-full" />
        ) : (
          items.map((member) => (
            <div key={member.id} className="flex flex-wrap items-center justify-between gap-3 rounded-lg border p-3">
              <div>
                <p className="font-medium">{member.name ?? member.guildNickname ?? "待审核成员"}</p>
                <p className="text-xs text-muted-foreground">
                  微信：{member.wxNickname ?? "未填写"} · 群昵称：{member.guildNickname ?? "未填写"}
                </p>
              </div>
              <div className="flex gap-2">
                <Button
                  size="sm"
                  onClick={() =>
                    mutate.mutate({
                      path: `/members/${member.id}/approval`,
                      method: "POST",
                      body: memberApprovalSchema.parse({
                        approved: true,
                      }),
                    })
                  }
                >
                  <Check data-icon="inline-start" />
                  通过
                </Button>
                <RejectMember memberId={member.id} mutate={mutate} />
              </div>
            </div>
          ))
        )}
      </CardContent>
    </Card>
  );
}

function RejectMember({
  memberId,
  mutate,
}: {
  memberId: string;
  mutate: ReturnType<
    typeof useMutation<
      unknown,
      Error,
      {
        path: string;
        method: "POST" | "PATCH" | "DELETE";
        body?: unknown;
      }
    >
  >;
}) {
  const [open, setOpen] = useState(false);
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    const parsed = memberApprovalSchema.safeParse({
      approved: false,
      reason: data.get("reason"),
    });
    if (parsed.success) {
      mutate.mutate({
        path: `/members/${memberId}/approval`,
        method: "POST",
        body: parsed.data,
      });
      setOpen(false);
    }
  }
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button size="sm" variant="destructive">
          <X data-icon="inline-start" />
          拒绝
        </Button>
      </DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>拒绝成员申请</DialogTitle>
          <DialogDescription>拒绝时必须填写原因，成员可在状态页看到审核未通过。</DialogDescription>
        </DialogHeader>
        <form onSubmit={submit}>
          <FieldGroup>
            <Field>
              <FieldLabel htmlFor={`reason-${memberId}`}>拒绝原因</FieldLabel>
              <Textarea id={`reason-${memberId}`} name="reason" required minLength={2} maxLength={255} />
            </Field>
          </FieldGroup>
          <DialogFooter className="mt-4">
            <Button variant="destructive" type="submit">
              确认拒绝
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function MemberManagement({
  member,
  groups,
  currentPrivilege,
  currentUserId,
  mutate,
}: {
  member: z.infer<typeof memberListSchema>["items"][number];
  groups: z.infer<typeof guildGroupListSchema>;
  currentPrivilege: number;
  currentUserId: string;
  mutate: ReturnType<
    typeof useMutation<
      unknown,
      Error,
      {
        path: string;
        method: "POST" | "PATCH" | "DELETE";
        body?: unknown;
      }
    >
  >;
}) {
  return (
    <Dialog>
      <Tooltip>
        <TooltipTrigger asChild>
          <DialogTrigger asChild>
            <Button
              size="icon"
              variant="ghost"
              aria-label={`管理${member.name ?? member.guildNickname ?? "成员"}`}
              onClick={(event) => event.stopPropagation()}
            >
              <Settings2 />
            </Button>
          </DialogTrigger>
        </TooltipTrigger>
        <TooltipContent>身份组与账号管理</TooltipContent>
      </Tooltip>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>管理 {member.name ?? member.guildNickname ?? "成员"}</DialogTitle>
          <DialogDescription>
            身份组用于成员展示和进度计划统计范围，不授予接口权限；成员移入移出会保留有效期历史。
          </DialogDescription>
        </DialogHeader>
        <div className="flex flex-col gap-4">
          <FieldGroup>
            <Field>
              <FieldLabel>身份组</FieldLabel>
              <div className="flex flex-col gap-2">
                {groups.map((group) => {
                  const checked = member.groups.some((item) => item.id === group.id);
                  return (
                    <div key={group.id} className="flex items-center justify-between rounded-lg border p-3 text-sm">
                      <span>{group.name}</span>
                      <Switch
                        id={`group-${member.id}-${group.id}`}
                        aria-label={`${checked ? "移除" : "添加"}${group.name}身份组`}
                        checked={checked}
                        onCheckedChange={(next) =>
                          mutate.mutate({
                            path: `/guild-groups/${group.id}/members${next ? "" : `/${member.id}`}`,
                            method: next ? "POST" : "DELETE",
                            body: next
                              ? {
                                  userId: member.id,
                                }
                              : undefined,
                          })
                        }
                      />
                    </div>
                  );
                })}
              </div>
            </Field>
            {currentPrivilege >= 2 ? (
              <Field>
                <FieldLabel htmlFor={`privilege-${member.id}`}>Privilege</FieldLabel>
                <Select
                  value={String(member.privilege)}
                  onValueChange={(value) =>
                    mutate.mutate({
                      path: `/members/${member.id}/privilege`,
                      method: "PATCH",
                      body: { privilege: Number(value) },
                    })
                  }
                >
                  <SelectTrigger id={`privilege-${member.id}`}>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectGroup>
                      <SelectItem value="0">普通成员</SelectItem>
                      <SelectItem value="1">管理员</SelectItem>
                      <SelectItem value="2">超级管理员</SelectItem>
                    </SelectGroup>
                  </SelectContent>
                </Select>
              </Field>
            ) : null}
          </FieldGroup>
          <Button
            variant="destructive"
            disabled={member.id === currentUserId}
            title={member.id === currentUserId ? "不能停用当前账号" : undefined}
            onClick={() =>
              mutate.mutate({
                path: `/members/${member.id}/status`,
                method: "PATCH",
                body: { status: "DISABLED" },
              })
            }
          >
            <ShieldCheck data-icon="inline-start" />
            停用账号并撤销会话
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}

function GroupManagement({ groups }: { groups: z.infer<typeof guildGroupListSchema> }) {
  const client = useQueryClient();
  const [open, setOpen] = useState(false);
  const [editingGroup, setEditingGroup] = useState<z.infer<typeof guildGroupListSchema>[number]>();
  const [error, setError] = useState<string>();
  const plans = useQuery({
    queryKey: ["raid-progress", "plans"],
    queryFn: () => apiRequest("/raid-progress/plans", raidProgressPlanListSchema),
  });
  const save = useMutation({
    mutationFn: ({ id, body }: { id?: string; body: z.infer<typeof guildGroupInputSchema> }) =>
      apiRequest(id ? `/guild-groups/${id}` : "/guild-groups", guildGroupSchema, {
        method: id ? "PATCH" : "POST",
        body: JSON.stringify(body),
      }),
    onSuccess: async () => {
      setOpen(false);
      setEditingGroup(undefined);
      await client.invalidateQueries({ queryKey: ["guild-groups"] });
    },
    onError: (reason) => setError(reason.message),
  });
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    const tagValue = String(data.get("wclGuildTagId") ?? "").trim();
    const parsed = guildGroupInputSchema.safeParse({
      name: data.get("name"),
      code: data.get("code"),
      description: data.get("description") || null,
      isActive: true,
      sort: Number(data.get("sort") ?? 0),
      wclGuildTagId: tagValue ? Number(tagValue) : null,
      progressPlanIds: data.getAll("progressPlanIds").map(String),
    });
    if (!parsed.success) return setError(parsed.error.issues[0]?.message ?? "请检查身份组");
    setError(undefined);
    save.mutate({ id: editingGroup?.id, body: parsed.data });
  }

  function openEditor(group?: z.infer<typeof guildGroupListSchema>[number]) {
    setEditingGroup(group);
    setError(undefined);
    setOpen(true);
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle>身份组</CardTitle>
        <CardDescription>身份组可关联多个进度计划；成员和报名意图会在报名截止时固化为统计快照。</CardDescription>
        <CardAction>
          <Dialog open={open} onOpenChange={setOpen}>
            <DialogTrigger asChild>
              <Button onClick={() => openEditor()}>
                <Plus data-icon="inline-start" />
                新增身份组
              </Button>
            </DialogTrigger>
            <DialogContent>
              <DialogHeader>
                <DialogTitle>{editingGroup ? `配置 ${editingGroup.name}` : "新增身份组"}</DialogTitle>
                <DialogDescription>配置身份组对应的 WCL Guild Tag，并选择纳入该组统计的进度计划。</DialogDescription>
              </DialogHeader>
              <form key={editingGroup?.id ?? "new"} onSubmit={submit}>
                <FieldGroup>
                  <Field>
                    <FieldLabel htmlFor="group-name">名称</FieldLabel>
                    <Input id="group-name" name="name" required defaultValue={editingGroup?.name} />
                  </Field>
                  <Field>
                    <FieldLabel htmlFor="group-code">Code</FieldLabel>
                    <Input
                      id="group-code"
                      name="code"
                      required
                      pattern="[a-z0-9_-]{2,32}"
                      defaultValue={editingGroup?.code}
                    />
                  </Field>
                  <Field>
                    <FieldLabel htmlFor="group-description">说明</FieldLabel>
                    <Input id="group-description" name="description" defaultValue={editingGroup?.description ?? ""} />
                  </Field>
                  <Field>
                    <FieldLabel htmlFor="group-sort">排序</FieldLabel>
                    <Input
                      id="group-sort"
                      name="sort"
                      type="number"
                      defaultValue={editingGroup?.sort ?? groups.length}
                    />
                  </Field>
                  <Field>
                    <FieldLabel htmlFor="group-wcl-tag">WCL Guild Tag ID</FieldLabel>
                    <Input
                      id="group-wcl-tag"
                      name="wclGuildTagId"
                      type="number"
                      min={1}
                      placeholder="留空则不自动同步"
                      defaultValue={editingGroup?.wclGuildTagId ?? ""}
                    />
                  </Field>
                  <Field>
                    <FieldLabel>关联进度计划</FieldLabel>
                    <div className="max-h-48 space-y-2 overflow-y-auto rounded-lg border p-3">
                      {plans.data?.map((plan) => (
                        <label key={plan.id} className="flex cursor-pointer items-center gap-2 text-sm">
                          <input
                            className="size-4 cursor-pointer accent-primary"
                            type="checkbox"
                            name="progressPlanIds"
                            value={plan.id}
                            defaultChecked={editingGroup?.progressPlanIds.includes(plan.id)}
                          />
                          <span>{plan.name}</span>
                        </label>
                      ))}
                      {plans.isPending ? <p className="text-sm text-muted-foreground">正在加载进度计划…</p> : null}
                      {plans.isError ? <p className="text-sm text-destructive">{plans.error.message}</p> : null}
                      {!plans.isPending && plans.data?.length === 0 ? (
                        <p className="text-sm text-muted-foreground">尚无可关联的进度计划。</p>
                      ) : null}
                    </div>
                  </Field>
                  {error ? (
                    <Alert variant="destructive">
                      <AlertTitle>创建失败</AlertTitle>
                      <AlertDescription>{error}</AlertDescription>
                    </Alert>
                  ) : null}
                </FieldGroup>
                <DialogFooter className="mt-4">
                  <Button type="submit" disabled={save.isPending || plans.isPending}>
                    {save.isPending ? <Spinner data-icon="inline-start" /> : <UserCheck data-icon="inline-start" />}
                    {editingGroup ? "保存配置" : "创建"}
                  </Button>
                </DialogFooter>
              </form>
            </DialogContent>
          </Dialog>
        </CardAction>
      </CardHeader>
      <CardContent className="flex flex-col gap-2">
        {groups.map((group) => (
          <div key={group.id} className="flex flex-wrap items-center justify-between gap-2 rounded-lg border p-3">
            <div className="flex flex-wrap gap-2">
              <Badge variant="secondary">
                {group.name} · {group.code}
              </Badge>
              {group.wclGuildTagId ? <Badge variant="outline">WCL Tag {group.wclGuildTagId}</Badge> : null}
              {group.progressPlanIds.map((planId) => {
                const plan = plans.data?.find((item) => item.id === planId);
                return plan ? (
                  <Badge key={planId} variant="outline">
                    {plan.name}
                  </Badge>
                ) : null;
              })}
            </div>
            <Button size="sm" variant="outline" onClick={() => openEditor(group)}>
              配置
            </Button>
          </div>
        ))}
      </CardContent>
    </Card>
  );
}
