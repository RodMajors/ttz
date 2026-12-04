"use client";

import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  authUserSchema,
  characterSummarySchema,
  characterVerificationDecisionSchema,
  guildGroupListSchema,
  guildGroupMembershipResultSchema,
  guildGroupRemoveResultSchema,
  memberApprovalResultSchema,
  memberApprovalSchema,
  memberManagementHistorySchema,
  memberManagementProfileSchema,
  memberPrivilegeResultSchema,
  memberPrivilegeSchema,
  memberStatusSchema,
  memberStatusUpdateResultSchema,
  publicMemberProfileSchema,
} from "@ttz/contracts";
import { formatTtzDateTime } from "@ttz/time";
import { ArrowLeft, BadgeCheck, CircleAlert, Crown, History, UserRound, UserRoundCog, X } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import { toast } from "sonner";
import type { z } from "zod";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/app-dialog";
import { Select, SelectContent, SelectGroup, SelectItem, SelectTrigger, SelectValue } from "@/components/app-select";
import { CharacterVerificationBadge } from "@/components/character-identity";
import { ClassAccent } from "@/components/class-accent";
import { GameIcon } from "@/components/game-icon";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Empty, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from "@/components/ui/empty";
import { Skeleton } from "@/components/ui/skeleton";
import { Switch } from "@/components/ui/switch";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { UserIdentity } from "@/components/user-identity";
import { apiRequest } from "@/lib/api-client";
import { getInitials } from "@/lib/utils";

type PublicMemberProfile = z.infer<typeof publicMemberProfileSchema>;

export function PublicMemberProfileScreen({ memberId }: { memberId: string }) {
  const client = useQueryClient();
  const me = useQuery({ queryKey: ["auth", "me"], queryFn: () => apiRequest("/auth/me", authUserSchema) });
  const canManageMembers = (me.data?.privilege ?? 0) >= 1;
  const publicProfile = useQuery({
    queryKey: ["public-member-profile", memberId],
    queryFn: () => apiRequest(`/members/${encodeURIComponent(memberId)}/profile`, publicMemberProfileSchema),
    enabled: me.isSuccess && !canManageMembers,
  });
  const managementProfile = useQuery({
    queryKey: ["member-management-profile", memberId],
    queryFn: () =>
      apiRequest(`/members/${encodeURIComponent(memberId)}/management-profile`, memberManagementProfileSchema),
    enabled: me.isSuccess && canManageMembers,
  });
  const groups = useQuery({
    queryKey: ["guild-groups"],
    queryFn: () => apiRequest("/guild-groups", guildGroupListSchema),
    enabled: canManageMembers,
  });
  const [historyOpen, setHistoryOpen] = useState(false);
  const history = useQuery({
    queryKey: ["member-management-history", memberId],
    queryFn: () =>
      apiRequest(`/members/${encodeURIComponent(memberId)}/management-history`, memberManagementHistorySchema),
    enabled: canManageMembers && historyOpen,
  });
  const profile = canManageMembers ? managementProfile : publicProfile;

  async function refreshMemberData() {
    await Promise.all([
      client.invalidateQueries({ queryKey: ["member-management-profile", memberId] }),
      client.invalidateQueries({ queryKey: ["public-member-profile", memberId] }),
      client.invalidateQueries({ queryKey: ["member-management-history", memberId] }),
      client.invalidateQueries({ queryKey: ["members"] }),
      client.invalidateQueries({ queryKey: ["members", "pending"] }),
      client.invalidateQueries({ queryKey: ["characters", "pending-verification"] }),
    ]);
  }

  async function approveMember() {
    await apiRequest(`/members/${encodeURIComponent(memberId)}/approval`, memberApprovalResultSchema, {
      method: "POST",
      body: JSON.stringify(memberApprovalSchema.parse({ approved: true })),
    });
    await refreshMemberData();
    toast.success("成员审核已通过");
  }

  async function setMemberStatus(status: "ACTIVE" | "DISABLED") {
    const result = await apiRequest(`/members/${encodeURIComponent(memberId)}/status`, memberStatusUpdateResultSchema, {
      method: "PATCH",
      body: JSON.stringify(memberStatusSchema.parse({ status })),
    });
    if (result.updated) {
      await refreshMemberData();
      toast.success(status === "ACTIVE" ? "成员账号已启用" : "成员账号已停用");
    }
  }

  async function decideCharacter(characterId: string, approved: boolean) {
    await apiRequest(`/characters/${encodeURIComponent(characterId)}/verification-decision`, characterSummarySchema, {
      method: "POST",
      body: JSON.stringify(
        characterVerificationDecisionSchema.parse({
          approved,
          note: approved ? null : "请联系管理员确认角色归属",
        }),
      ),
    });
    await refreshMemberData();
    toast.success(approved ? "角色验证已通过" : "角色验证已拒绝");
  }

  async function setGroup(groupId: string, included: boolean) {
    if (included) {
      await apiRequest(`/guild-groups/${encodeURIComponent(groupId)}/members`, guildGroupMembershipResultSchema, {
        method: "POST",
        body: JSON.stringify({ userId: memberId }),
      });
    } else {
      await apiRequest(
        `/guild-groups/${encodeURIComponent(groupId)}/members/${encodeURIComponent(memberId)}`,
        guildGroupRemoveResultSchema,
        { method: "DELETE" },
      );
    }
    await refreshMemberData();
    toast.success(included ? "成员已加入身份组" : "成员已移出身份组");
  }

  async function setPrivilege(value: string) {
    const privilege = memberPrivilegeSchema.parse({ privilege: Number(value) }).privilege;
    await apiRequest(`/members/${encodeURIComponent(memberId)}/privilege`, memberPrivilegeResultSchema, {
      method: "PATCH",
      body: JSON.stringify({ privilege }),
    });
    await refreshMemberData();
    toast.success("成员权限已更新");
  }

  if (me.isPending || profile.isPending) {
    return (
      <div className="flex flex-col gap-4">
        <Skeleton className="h-36 w-full" />
        <Skeleton className="h-64 w-full" />
      </div>
    );
  }
  if (me.isError || profile.isError) {
    return (
      <Alert variant="destructive">
        <CircleAlert />
        <AlertTitle>无法加载成员主页</AlertTitle>
        <AlertDescription>{me.error?.message ?? profile.error?.message}</AlertDescription>
      </Alert>
    );
  }

  return (
    <ProfileContent
      profile={profile.data}
      isOwnProfile={me.data?.id === memberId}
      canManageMembers={canManageMembers}
      historyOpen={historyOpen}
      history={history.data ?? []}
      historyLoading={history.isPending}
      historyError={history.error?.message}
      setHistoryOpen={setHistoryOpen}
      groups={groups.data ?? []}
      groupsLoading={groups.isPending}
      groupsError={groups.error?.message}
      currentPrivilege={me.data.privilege}
      onApprove={approveMember}
      onSetStatus={setMemberStatus}
      onDecideCharacter={decideCharacter}
      onSetGroup={setGroup}
      onSetPrivilege={setPrivilege}
    />
  );
}

function ProfileContent({
  profile,
  isOwnProfile,
  canManageMembers,
  historyOpen,
  history,
  historyLoading,
  historyError,
  setHistoryOpen,
  groups,
  groupsLoading,
  groupsError,
  currentPrivilege,
  onApprove,
  onSetStatus,
  onDecideCharacter,
  onSetGroup,
  onSetPrivilege,
}: {
  profile: PublicMemberProfile | z.infer<typeof memberManagementProfileSchema>;
  isOwnProfile: boolean;
  canManageMembers: boolean;
  historyOpen: boolean;
  history: z.infer<typeof memberManagementHistorySchema>;
  historyLoading: boolean;
  historyError?: string;
  setHistoryOpen: (open: boolean) => void;
  groups: z.infer<typeof guildGroupListSchema>;
  groupsLoading: boolean;
  groupsError?: string;
  currentPrivilege: number;
  onApprove: () => Promise<void>;
  onSetStatus: (status: "ACTIVE" | "DISABLED") => Promise<void>;
  onDecideCharacter: (characterId: string, approved: boolean) => Promise<void>;
  onSetGroup: (groupId: string, included: boolean) => Promise<void>;
  onSetPrivilege: (privilege: string) => Promise<void>;
}) {
  const isManagementProfile = "approvalStatus" in profile;
  return (
    <div className="mx-auto flex w-full max-w-4xl flex-col gap-5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <Button asChild variant="ghost" className="w-fit">
          <Link href="/dashboard/members">
            <ArrowLeft data-icon="inline-start" />
            返回成员列表
          </Link>
        </Button>
        {isOwnProfile ? (
          <Button asChild variant="outline">
            <Link href="/dashboard/profile">编辑个人资料与角色</Link>
          </Button>
        ) : null}
        {canManageMembers ? (
          <>
            <Button asChild variant="outline">
              <Link href="/dashboard/members">
                <UserRoundCog data-icon="inline-start" />
                成员管理
              </Link>
            </Button>
            <Dialog open={historyOpen} onOpenChange={setHistoryOpen}>
              <DialogTrigger asChild>
                <Button variant="outline">
                  <History data-icon="inline-start" />
                  管理记录
                </Button>
              </DialogTrigger>
              <DialogContent className="max-h-[80vh] overflow-y-auto sm:max-w-2xl">
                <DialogHeader>
                  <DialogTitle>{profile.name} · 管理记录</DialogTitle>
                  <DialogDescription>最近 100 条成员账号、身份组、权限及角色验证操作。</DialogDescription>
                </DialogHeader>
                {historyLoading ? (
                  <Skeleton className="h-32 w-full" />
                ) : historyError ? (
                  <Alert variant="destructive">
                    <CircleAlert />
                    <AlertTitle>无法加载管理记录</AlertTitle>
                    <AlertDescription>{historyError}</AlertDescription>
                  </Alert>
                ) : history.length ? (
                  <div className="flex flex-col divide-y rounded-md border">
                    {history.map((event) => (
                      <div key={event.id} className="flex flex-wrap items-center justify-between gap-3 p-3 text-sm">
                        <div className="flex min-w-0 flex-col gap-1">
                          <UserIdentity user={event.actor} />
                          <span>{event.details ?? managementActionLabel(event.action)}</span>
                        </div>
                        <time className="shrink-0 text-xs tabular-nums text-muted-foreground">
                          {formatDate(event.createdAt)}
                        </time>
                      </div>
                    ))}
                  </div>
                ) : (
                  <p className="rounded-md border p-4 text-sm text-muted-foreground">暂无管理记录。</p>
                )}
              </DialogContent>
            </Dialog>
          </>
        ) : null}
      </div>
      <Card>
        <CardContent className="flex flex-wrap items-center gap-4">
          <Avatar size="lg" className="size-16!">
            <AvatarImage src={profile.avatar ?? undefined} alt="" />
            <AvatarFallback>{getInitials(profile.name)}</AvatarFallback>
          </Avatar>
          <div className="min-w-0">
            <h1 className="truncate text-2xl font-semibold tracking-tight">{profile.name}</h1>
            <p className="text-sm text-muted-foreground">TTZ 群昵称：{profile.guildNickname ?? "未设置"}</p>
            <p className="text-sm text-muted-foreground">微信名：{profile.wxNickname ?? "未设置"}</p>
            {isManagementProfile ? (
              <div className="mt-2 flex flex-wrap items-center gap-2">
                <Badge variant={profile.approvalStatus === "APPROVED" ? "default" : "secondary"}>
                  {profile.approvalStatus === "APPROVED"
                    ? "已审核"
                    : profile.approvalStatus === "PENDING"
                      ? "待审核"
                      : "审核未通过"}
                </Badge>
                <Badge variant={profile.accountStatus === "ACTIVE" ? "outline" : "destructive"}>
                  {profile.accountStatus === "ACTIVE" ? "账号启用" : "账号停用"}
                </Badge>
                {profile.approvalStatus !== "APPROVED" ? (
                  <Button size="sm" onClick={() => void onApprove()}>
                    通过成员审核
                  </Button>
                ) : null}
                {profile.accountStatus === "ACTIVE" ? (
                  <Button
                    size="sm"
                    variant="destructive"
                    disabled={isOwnProfile}
                    title={isOwnProfile ? "不能停用当前账号" : undefined}
                    onClick={() => void onSetStatus("DISABLED")}
                  >
                    停用账号
                  </Button>
                ) : (
                  <Button size="sm" variant="outline" onClick={() => void onSetStatus("ACTIVE")}>
                    启用账号
                  </Button>
                )}
                {profile.rejectReason ? (
                  <span className="text-xs text-muted-foreground">审核原因：{profile.rejectReason}</span>
                ) : null}
              </div>
            ) : null}
          </div>
        </CardContent>
      </Card>
      {canManageMembers && isManagementProfile ? (
        <Card>
          <CardHeader>
            <CardTitle>成员管理</CardTitle>
            <CardDescription>身份组用于进度计划统计范围；权限变更只允许超级管理员执行。</CardDescription>
          </CardHeader>
          <CardContent className="flex flex-col gap-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <p className="font-medium">管理权限</p>
                <p className="text-xs text-muted-foreground">当前：{privilegeLabel(profile.privilege)}</p>
              </div>
              {currentPrivilege >= 2 ? (
                <Select
                  value={String(profile.privilege)}
                  isDisabled={isOwnProfile}
                  onValueChange={(value) => void onSetPrivilege(value)}
                >
                  <SelectTrigger className="w-44" aria-label="调整成员权限">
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
              ) : null}
            </div>
            <div className="flex flex-col gap-2">
              <p className="font-medium">身份组</p>
              {groupsLoading ? <Skeleton className="h-16 w-full" /> : null}
              {groupsError ? <p className="text-sm text-destructive">{groupsError}</p> : null}
              {groups.map((group) => {
                const included = profile.groups.some((memberGroup) => memberGroup.id === group.id);
                return (
                  <div key={group.id} className="flex items-center justify-between rounded-lg border p-3 text-sm">
                    <span>{group.name}</span>
                    <Switch
                      aria-label={`${included ? "移出" : "加入"}${group.name}`}
                      checked={included}
                      onCheckedChange={(next) => void onSetGroup(group.id, next)}
                    />
                  </div>
                );
              })}
              {!groupsLoading && !groups.length ? (
                <p className="text-sm text-muted-foreground">暂无可管理的启用身份组。</p>
              ) : null}
            </div>
          </CardContent>
        </Card>
      ) : null}
      <Card className="ring-0">
        <CardHeader>
          <div className="flex items-center gap-2">
            <UserRound />
            <CardTitle>角色列表</CardTitle>
          </div>
          <CardDescription>该成员当前启用的角色资料。</CardDescription>
        </CardHeader>
        <CardContent className="flex flex-col gap-3">
          {profile.characters.length ? (
            profile.characters.map((character) => (
              <div key={character.id} className="flex flex-wrap items-center gap-3 border-b p-3">
                <GameIcon src={character.classIconUrl} alt="" className="size-10 rounded" />
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <ClassAccent color={character.classColor}>
                      <span className="font-medium">{character.name}</span>
                    </ClassAccent>
                    {character.isMain ? (
                      <Badge variant="secondary">
                        <Crown data-icon="inline-start" />
                        主角色
                      </Badge>
                    ) : null}
                    {character.isRetired ? <Badge variant="destructive">已退役</Badge> : null}
                    <CharacterVerificationBadge character={character} />
                  </div>
                  <p className="text-sm text-muted-foreground">
                    {character.realm} · {character.className}
                    {character.raceName ? ` · ${character.raceName}` : ""}
                    {character.activeSpecName ? ` · ${character.activeSpecName}` : ""}
                    {character.itemLevel ? ` · ${character.itemLevel} 装等` : ""}
                  </p>
                </div>
                {canManageMembers && character.verificationStatus === "PENDING" ? (
                  <div className="ml-auto flex items-center gap-1">
                    <Tooltip>
                      <TooltipTrigger asChild>
                        <Button
                          size="icon-sm"
                          variant="ghost"
                          aria-label={`通过${character.name}的角色验证`}
                          onClick={() => void onDecideCharacter(character.id, true)}
                        >
                          <BadgeCheck />
                        </Button>
                      </TooltipTrigger>
                      <TooltipContent>通过角色验证</TooltipContent>
                    </Tooltip>
                    <Tooltip>
                      <TooltipTrigger asChild>
                        <Button
                          size="icon-sm"
                          variant="ghost"
                          aria-label={`拒绝${character.name}的角色验证`}
                          onClick={() => void onDecideCharacter(character.id, false)}
                        >
                          <X />
                        </Button>
                      </TooltipTrigger>
                      <TooltipContent>拒绝角色验证</TooltipContent>
                    </Tooltip>
                  </div>
                ) : null}
              </div>
            ))
          ) : (
            <Empty className="border">
              <EmptyHeader>
                <EmptyMedia variant="icon">
                  <UserRound />
                </EmptyMedia>
                <EmptyTitle>暂无启用角色</EmptyTitle>
                <EmptyDescription>该成员尚未公开启用的游戏角色。</EmptyDescription>
              </EmptyHeader>
            </Empty>
          )}
        </CardContent>
      </Card>
    </div>
  );
}

function formatDate(value: string) {
  return formatTtzDateTime(value, "yyyy年M月d日 HH:mm:ss");
}

function privilegeLabel(privilege: number) {
  return ["普通成员", "管理员", "超级管理员"][privilege] ?? "未知权限";
}

function managementActionLabel(action: z.infer<typeof memberManagementHistorySchema>[number]["action"]) {
  const labels = {
    MEMBER_APPROVED: "通过成员审核",
    MEMBER_REJECTED: "拒绝成员申请",
    MEMBER_STATUS_CHANGED: "修改成员启用状态",
    MEMBER_PRIVILEGE_CHANGED: "调整成员权限",
    GROUP_JOINED: "加入身份组",
    GROUP_LEFT: "移出身份组",
    CHARACTER_VERIFICATION_APPROVED: "通过角色验证",
    CHARACTER_VERIFICATION_REJECTED: "拒绝角色验证",
  } as const;
  return labels[action];
}
