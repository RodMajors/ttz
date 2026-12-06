"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  authUserSchema,
  characterVerificationDecisionSchema,
  guildGroupInputSchema,
  guildGroupListSchema,
  guildGroupSchema,
  memberListSchema,
  pendingCharacterVerificationSchema,
  pendingMemberListSchema,
  raidProgressPlanListSchema,
} from "@ttz/contracts";
import { CircleAlert, Plus, UserCheck } from "lucide-react";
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
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { apiRequest } from "@/lib/api-client";
import { MemberDirectory } from "../../_components/member-table";
import { CharacterVerificationActions, MemberManagementDialogs } from "./member-management-dialogs";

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
      {me.data.privilege >= 1 ? (
        <PendingMembers query={pending} currentUserId={me.data.id} currentPrivilege={me.data.privilege} />
      ) : null}
      {me.data.privilege >= 1 ? <PendingCharacters query={pendingCharacters} mutate={mutate} /> : null}
      <MemberDirectory
        members={members.data.items}
        groups={groups.data}
        title="成员列表"
        description="身份组只用于展示和统计，权限由审核状态与管理员决定。"
        emptyDescription="成员完成微信登录和管理员审核后会出现在这里。"
        currentUserId={me.data.id}
        showPrivilegeFilter={me.data.privilege >= 1}
        renderCharacterActions={
          me.data.privilege >= 1
            ? (character) => (
                <CharacterVerificationActions
                  characterId={character.id}
                  verificationStatus={character.verificationStatus}
                  onDecision={(characterId, approved) =>
                    mutate.mutate({
                      path: `/characters/${encodeURIComponent(characterId)}/verification-decision`,
                      method: "POST",
                      body: characterVerificationDecisionSchema.parse({
                        approved,
                        note: approved ? null : "请联系管理员确认角色归属",
                      }),
                    })
                  }
                />
              )
            : undefined
        }
        renderActions={
          me.data.privilege >= 1
            ? (member) => (
                <div className="flex items-center gap-1">
                  <Tooltip>
                    <TooltipTrigger asChild>
                      <Button asChild size="icon" variant="ghost" aria-label={`打开${member.name ?? "成员"}主页管理`}>
                        <Link href={`/dashboard/members/${member.id}`} onClick={(event) => event.stopPropagation()}>
                          <UserCheck />
                        </Link>
                      </Button>
                    </TooltipTrigger>
                    <TooltipContent>成员资料</TooltipContent>
                  </Tooltip>
                  <MemberManagementDialogs
                    memberId={member.id}
                    memberName={member.name ?? member.guildNickname ?? "成员"}
                    currentPrivilege={me.data.privilege}
                    currentUserId={me.data.id}
                    compact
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
  currentUserId,
  currentPrivilege,
}: {
  query: ReturnType<typeof useQuery<z.infer<typeof pendingMemberListSchema>>>;
  currentUserId: string;
  currentPrivilege: number;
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
              <MemberManagementDialogs
                memberId={member.id}
                memberName={member.name ?? member.guildNickname ?? "成员"}
                currentUserId={currentUserId}
                currentPrivilege={currentPrivilege}
                compact
              />
            </div>
          ))
        )}
      </CardContent>
    </Card>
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
