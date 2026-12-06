"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  guildGroupListSchema,
  guildGroupMembershipResultSchema,
  guildGroupRemoveResultSchema,
  memberApprovalResultSchema,
  memberApprovalSchema,
  memberManagementHistorySchema,
  memberManagementProfileSchema,
  memberPrivilegeResultSchema,
  memberPrivilegeSchema,
} from "@ttz/contracts";
import { formatTtzDateTime } from "@ttz/time";
import { Check, CircleAlert, History, Settings2, UserRoundCheck, X } from "lucide-react";
import { type FormEvent, useState } from "react";
import { toast } from "sonner";
import type { z } from "zod";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/app-dialog";
import { Select, SelectContent, SelectGroup, SelectItem, SelectTrigger, SelectValue } from "@/components/app-select";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Field, FieldGroup, FieldLabel } from "@/components/ui/field";
import { Skeleton } from "@/components/ui/skeleton";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { UserIdentity } from "@/components/user-identity";
import { apiRequest } from "@/lib/api-client";
import { getInitials } from "@/lib/utils";

type DialogSection = "verification" | "permissions" | "history";
type AdminAction =
  | { type: "approve" }
  | { type: "reject"; reason: string }
  | { type: "group"; groupId: string; included: boolean }
  | { type: "privilege"; privilege: number };

export function MemberManagementDialogs({
  memberId,
  memberName,
  currentUserId,
  currentPrivilege,
  compact = false,
}: {
  memberId: string;
  memberName: string;
  currentUserId: string;
  currentPrivilege: number;
  compact?: boolean;
}) {
  const client = useQueryClient();
  const [section, setSection] = useState<DialogSection | null>(null);
  const isOpen = section !== null;
  const profile = useQuery({
    queryKey: ["member-management-profile", memberId],
    queryFn: () =>
      apiRequest(`/members/${encodeURIComponent(memberId)}/management-profile`, memberManagementProfileSchema),
    enabled: isOpen,
  });
  const groups = useQuery({
    queryKey: ["guild-groups"],
    queryFn: () => apiRequest("/guild-groups", guildGroupListSchema),
    enabled: section === "permissions",
  });
  const history = useQuery({
    queryKey: ["member-management-history", memberId],
    queryFn: () =>
      apiRequest(`/members/${encodeURIComponent(memberId)}/management-history`, memberManagementHistorySchema),
    enabled: section === "history",
  });
  const mutation = useMutation({
    mutationFn: async (action: AdminAction) => {
      const memberPath = `/members/${encodeURIComponent(memberId)}`;
      if (action.type === "approve") {
        return apiRequest(`${memberPath}/approval`, memberApprovalResultSchema, {
          method: "POST",
          body: JSON.stringify(memberApprovalSchema.parse({ approved: true })),
        });
      }
      if (action.type === "reject") {
        return apiRequest(`${memberPath}/approval`, memberApprovalResultSchema, {
          method: "POST",
          body: JSON.stringify(memberApprovalSchema.parse({ approved: false, reason: action.reason })),
        });
      }
      if (action.type === "privilege") {
        const privilege = memberPrivilegeSchema.parse({ privilege: action.privilege }).privilege;
        return apiRequest(`${memberPath}/privilege`, memberPrivilegeResultSchema, {
          method: "PATCH",
          body: JSON.stringify({ privilege }),
        });
      }
      if (action.included) {
        return apiRequest(
          `/guild-groups/${encodeURIComponent(action.groupId)}/members`,
          guildGroupMembershipResultSchema,
          {
            method: "POST",
            body: JSON.stringify({ userId: memberId }),
          },
        );
      }
      return apiRequest(
        `/guild-groups/${encodeURIComponent(action.groupId)}/members/${encodeURIComponent(memberId)}`,
        guildGroupRemoveResultSchema,
        { method: "DELETE" },
      );
    },
    onSuccess: async (_result, action) => {
      await Promise.all([
        client.invalidateQueries({ queryKey: ["member-management-profile", memberId] }),
        client.invalidateQueries({ queryKey: ["public-member-profile", memberId] }),
        client.invalidateQueries({ queryKey: ["member-management-history", memberId] }),
        client.invalidateQueries({ queryKey: ["members"] }),
        client.invalidateQueries({ queryKey: ["members", "pending"] }),
        client.invalidateQueries({ queryKey: ["guild-groups"] }),
        client.invalidateQueries({ queryKey: ["characters"] }),
      ]);
      const messages: Record<AdminAction["type"], string> = {
        approve: "成员审核已通过",
        reject: "成员申请已拒绝",
        group: action.type === "group" && action.included ? "成员已加入身份组" : "成员已移出身份组",
        privilege: "成员权限已更新",
      };
      toast.success(
        action.type === "reject" && profile.data?.approvalStatus === "APPROVED"
          ? "TTZ 公会成员资格已撤销"
          : messages[action.type],
      );
    },
  });
  const isOwnMember = memberId === currentUserId;

  function openDialog(nextSection: DialogSection) {
    mutation.reset();
    setSection(nextSection);
  }

  function submitRejection(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const reason = String(new FormData(event.currentTarget).get("reason") ?? "");
    const parsed = memberApprovalSchema.safeParse({ approved: false, reason });
    if (parsed.success) mutation.mutate({ type: "reject", reason: parsed.data.reason ?? "" });
  }

  const actions = [
    { section: "verification" as const, label: "成员验证", Icon: UserRoundCheck },
    { section: "permissions" as const, label: "权限管理", Icon: Settings2 },
    { section: "history" as const, label: "管理记录", Icon: History },
  ];
  const activeTitle = actions.find((action) => action.section === section)?.label ?? "成员管理";

  return (
    <>
      <div className="flex flex-wrap items-center gap-2">
        {actions.map(({ section: actionSection, label, Icon }) => {
          const trigger = (
            <Button
              key={actionSection}
              type="button"
              size={compact ? "icon" : "default"}
              variant={compact ? "ghost" : "outline"}
              aria-label={label}
              onClick={(event) => {
                event.stopPropagation();
                openDialog(actionSection);
              }}
            >
              <Icon data-icon={compact ? undefined : "inline-start"} />
              {compact ? <span className="sr-only">{label}</span> : label}
            </Button>
          );
          return compact ? (
            <Tooltip key={actionSection}>
              <TooltipTrigger asChild>{trigger}</TooltipTrigger>
              <TooltipContent>{label}</TooltipContent>
            </Tooltip>
          ) : (
            trigger
          );
        })}
      </div>
      <Dialog open={isOpen} onOpenChange={(nextOpen) => !nextOpen && setSection(null)}>
        <DialogContent
          className="max-h-[85vh] overflow-visible sm:max-w-2xl"
          onClick={(event) => event.stopPropagation()}
        >
          <div className="flex min-h-0 max-h-[calc(85vh-2rem)] flex-col gap-4 overflow-y-auto">
            <DialogHeader>
              <DialogTitle>
                {memberName} · {activeTitle}
              </DialogTitle>
              <DialogDescription>在此查看并管理成员验证、权限和操作历史。</DialogDescription>
              {profile.data ? (
                <div className="flex items-center gap-3 rounded-lg border p-3">
                  <Avatar size="lg">
                    <AvatarImage src={profile.data.avatar ?? undefined} alt="" />
                    <AvatarFallback>{getInitials(profile.data.name)}</AvatarFallback>
                  </Avatar>
                  <div className="min-w-0">
                    <p className="truncate font-medium">{profile.data.name || memberName}</p>
                    <p className="truncate text-sm text-muted-foreground">
                      TTZ 群昵称：{profile.data.guildNickname ?? "未设置"}
                    </p>
                    <p className="truncate text-sm text-muted-foreground">
                      微信名：{profile.data.wxNickname ?? "未设置"}
                    </p>
                  </div>
                </div>
              ) : null}
            </DialogHeader>
            {section === "verification" ? (
              <div className="flex flex-col gap-4">
                {profile.isPending ? (
                  <Skeleton className="h-32 w-full" />
                ) : profile.error ? (
                  <Alert variant="destructive">
                    <CircleAlert />
                    <AlertTitle>无法加载成员验证信息</AlertTitle>
                    <AlertDescription>{profile.error.message}</AlertDescription>
                  </Alert>
                ) : profile.data ? (
                  <>
                    <div className="flex flex-wrap items-center gap-2">
                      <Badge variant={profile.data.approvalStatus === "APPROVED" ? "default" : "secondary"}>
                        {profile.data.approvalStatus === "APPROVED"
                          ? "TTZ 公会成员"
                          : profile.data.approvalStatus === "PENDING"
                            ? "待审核"
                            : "未获成员资格"}
                      </Badge>
                    </div>
                    {profile.data.rejectReason ? (
                      <p className="text-sm text-muted-foreground">审核原因：{profile.data.rejectReason}</p>
                    ) : null}
                    {profile.data.approvalStatus !== "APPROVED" ? (
                      <Button
                        type="button"
                        className="self-start"
                        disabled={mutation.isPending}
                        onClick={() => mutation.mutate({ type: "approve" })}
                      >
                        <Check data-icon="inline-start" />
                        批准为 TTZ 公会成员
                      </Button>
                    ) : null}
                    {profile.data.approvalStatus !== "REJECTED" ? (
                      <form onSubmit={submitRejection} className="flex flex-col gap-2">
                        <FieldGroup>
                          <Field>
                            <FieldLabel htmlFor={`member-rejection-${memberId}`}>成员资格变更原因</FieldLabel>
                            <Textarea
                              id={`member-rejection-${memberId}`}
                              name="reason"
                              required
                              minLength={2}
                              maxLength={255}
                              placeholder={"填写拒绝或撤销成员资格的原因"}
                            />
                          </Field>
                        </FieldGroup>
                        <Button
                          type="submit"
                          variant="destructive"
                          className="self-start"
                          disabled={mutation.isPending}
                        >
                          <X data-icon="inline-start" />
                          {profile.data.approvalStatus === "APPROVED" ? "撤销成员资格" : "拒绝成员资格"}
                        </Button>
                      </form>
                    ) : null}
                  </>
                ) : null}
              </div>
            ) : null}
            {section === "permissions" ? (
              <div className="flex flex-col gap-4">
                {profile.isPending || groups.isPending ? (
                  <Skeleton className="h-32 w-full" />
                ) : profile.error || groups.error ? (
                  <Alert variant="destructive">
                    <CircleAlert />
                    <AlertTitle>无法加载权限配置</AlertTitle>
                    <AlertDescription>{profile.error?.message ?? groups.error?.message}</AlertDescription>
                  </Alert>
                ) : profile.data ? (
                  <>
                    {currentPrivilege >= 2 ? (
                      <FieldGroup>
                        <Field>
                          <FieldLabel htmlFor={`member-privilege-${memberId}`}>成员权限</FieldLabel>
                          <Select
                            value={String(profile.data.privilege)}
                            isDisabled={mutation.isPending || isOwnMember}
                            onValueChange={(value) => mutation.mutate({ type: "privilege", privilege: Number(value) })}
                          >
                            <SelectTrigger id={`member-privilege-${memberId}`} className="cursor-pointer">
                              <SelectValue placeholder="选择成员权限" />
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
                      </FieldGroup>
                    ) : (
                      <p className="text-sm text-muted-foreground">
                        当前权限：{privilegeLabel(profile.data.privilege)}
                      </p>
                    )}
                    <div className="flex flex-col gap-2">
                      <p className="font-medium">身份组</p>
                      <p className="text-xs text-muted-foreground">
                        身份组用于成员展示和进度统计范围，不授予接口权限。
                      </p>
                      {groups.data?.map((group) => {
                        const included = profile.data.groups.some((memberGroup) => memberGroup.id === group.id);
                        return (
                          <div
                            key={group.id}
                            className="flex items-center justify-between gap-3 rounded-lg border p-3 text-sm"
                          >
                            <span>{group.name}</span>
                            <Switch
                              aria-label={(included ? "移出" : "加入") + group.name}
                              disabled={mutation.isPending}
                              checked={included}
                              onCheckedChange={(next) =>
                                mutation.mutate({ type: "group", groupId: group.id, included: next })
                              }
                            />
                          </div>
                        );
                      })}
                      {!groups.data?.length ? (
                        <p className="text-sm text-muted-foreground">暂无可管理的启用身份组。</p>
                      ) : null}
                    </div>
                  </>
                ) : null}
              </div>
            ) : null}
            {section === "history" ? (
              history.isPending ? (
                <Skeleton className="h-32 w-full" />
              ) : history.error ? (
                <Alert variant="destructive">
                  <CircleAlert />
                  <AlertTitle>无法加载管理记录</AlertTitle>
                  <AlertDescription>{history.error.message}</AlertDescription>
                </Alert>
              ) : history.data?.length ? (
                <div className="flex flex-col divide-y rounded-md border">
                  {history.data.map((event) => (
                    <div key={event.id} className="flex flex-wrap items-center justify-between gap-3 p-3 text-sm">
                      <div className="flex min-w-0 flex-col gap-1">
                        <UserIdentity user={event.actor} />
                        <span>{event.details ?? historyActionLabel(event.action)}</span>
                      </div>
                      <time className="shrink-0 text-xs tabular-nums text-muted-foreground">
                        {formatTtzDateTime(event.createdAt, "yyyy年M月d日 HH:mm:ss")}
                      </time>
                    </div>
                  ))}
                </div>
              ) : (
                <p className="rounded-md border p-4 text-sm text-muted-foreground">暂无管理记录。</p>
              )
            ) : null}
            {mutation.error ? (
              <Alert variant="destructive">
                <CircleAlert />
                <AlertTitle>成员管理操作失败</AlertTitle>
                <AlertDescription>{mutation.error.message}</AlertDescription>
              </Alert>
            ) : null}
            {mutation.isPending ? <p className="text-sm text-muted-foreground">正在保存成员管理变更…</p> : null}
          </div>
        </DialogContent>
      </Dialog>
    </>
  );
}

export function CharacterVerificationActions({
  characterId,
  verificationStatus,
  onDecision,
}: {
  characterId: string;
  verificationStatus: "UNVERIFIED" | "PENDING" | "VERIFIED" | "REJECTED";
  onDecision: (characterId: string, approved: boolean) => void;
}) {
  const canApprove = verificationStatus !== "VERIFIED";
  const canReject = verificationStatus !== "REJECTED";
  if (!canApprove && !canReject) return <span className="text-xs text-muted-foreground">—</span>;
  return (
    <div className="flex items-center justify-start gap-1">
      {canApprove ? (
        <Tooltip>
          <TooltipTrigger asChild>
            <Button
              type="button"
              size="icon-sm"
              variant="ghost"
              aria-label="通过角色验证"
              onClick={(event) => {
                event.stopPropagation();
                onDecision(characterId, true);
              }}
            >
              <Check />
            </Button>
          </TooltipTrigger>
          <TooltipContent>{verificationStatus === "REJECTED" ? "重新通过角色验证" : "通过角色验证"}</TooltipContent>
        </Tooltip>
      ) : null}
      {canReject ? (
        <Tooltip>
          <TooltipTrigger asChild>
            <Button
              type="button"
              size="icon-sm"
              variant="destructive"
              aria-label="拒绝角色验证"
              onClick={(event) => {
                event.stopPropagation();
                onDecision(characterId, false);
              }}
            >
              <X />
            </Button>
          </TooltipTrigger>
          <TooltipContent>{verificationStatus === "VERIFIED" ? "撤销角色验证" : "拒绝角色验证"}</TooltipContent>
        </Tooltip>
      ) : null}
    </div>
  );
}

function privilegeLabel(privilege: number) {
  return ["普通成员", "管理员", "超级管理员"][privilege] ?? "未知权限";
}

function historyActionLabel(action: z.infer<typeof memberManagementHistorySchema>[number]["action"]) {
  const labels = {
    MEMBER_APPROVED: "通过成员审核",
    MEMBER_REJECTED: "拒绝成员申请",
    MEMBERSHIP_REVOKED: "撤销 TTZ 公会成员资格",
    MEMBER_STATUS_CHANGED: "修改成员启用状态",
    MEMBER_PRIVILEGE_CHANGED: "调整成员权限",
    GROUP_JOINED: "加入身份组",
    GROUP_LEFT: "移出身份组",
    CHARACTER_VERIFICATION_APPROVED: "通过角色验证",
    CHARACTER_VERIFICATION_REJECTED: "拒绝角色验证",
  } as const;
  return labels[action];
}
