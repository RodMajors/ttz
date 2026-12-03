"use client";

import { useMutation, useQuery } from "@tanstack/react-query";
import type { ColumnDef } from "@tanstack/react-table";
import {
  type ActivitySignup,
  type ActivitySignupEvent,
  activityIdResultSchema,
  activitySignupHistorySchema,
} from "@ttz/contracts";
import { formatTtzDateTime } from "@ttz/time";
import { Check, History, RotateCcw, UsersRound } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/app-dialog";
import { DataTable } from "@/components/data-table";
import { Button } from "@/components/ui/button";
import { Empty, EmptyDescription, EmptyHeader, EmptyTitle } from "@/components/ui/empty";
import { Spinner } from "@/components/ui/spinner";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { UserIdentity } from "@/components/user-identity";
import { apiRequest } from "@/lib/api-client";

const signupStatusLabels: Record<ActivitySignup["status"], string> = {
  PENDING: "待确认",
  CONFIRMED: "已确认",
  BENCH: "替补",
  CANCELLED: "已撤回",
  REJECTED: "已拒绝",
  LEAVE: "请假",
};

const signupIntentLabels: Record<ActivitySignup["signupIntent"], string> = {
  SIGNUP: "正常报名",
  SUBSTITUTE: "主动替补",
  LEAVE: "请假",
};

const eventActionLabels = {
  MIGRATED: "迁移时记录既有状态",
  SUBMITTED: "提交报名意图",
  UPDATED: "更新报名意图或名单信息",
  CONFIRMED: "确认出战",
  SET_SUBSTITUTE: "调整为替补",
  REOPENED: "撤销确认并恢复原意图",
  WITHDRAWN: "撤回报名",
} as const;

export function SignupActions({
  activityId,
  signup,
  canManage,
  onChanged,
}: {
  activityId: string;
  signup: ActivitySignup;
  canManage: boolean;
  onChanged: () => Promise<void>;
}) {
  const [historyOpen, setHistoryOpen] = useState(false);
  const mutation = useMutation({
    mutationFn: (body: { action: "CONFIRM" | "SET_SUBSTITUTE" | "REOPEN"; orderIndex: number }) =>
      apiRequest(`/activities/${activityId}/signups/${signup.id}/decision`, activityIdResultSchema, {
        method: "POST",
        body: JSON.stringify(body),
      }),
    onSuccess: async (_result, body) => {
      toast.success(
        body.action === "CONFIRM" ? "已确认出战" : body.action === "SET_SUBSTITUTE" ? "已调整为替补" : "已恢复报名意图",
      );
      await onChanged();
    },
    onError: (error) => toast.error(error.message),
  });

  const isLeave = signup.signupIntent === "LEAVE" || signup.status === "LEAVE";
  const canConfirm = canManage && !isLeave && (signup.status === "PENDING" || signup.status === "BENCH");
  const canSetSubstitute = canManage && !isLeave && (signup.status === "PENDING" || signup.status === "CONFIRMED");
  const canReopen =
    canManage &&
    !isLeave &&
    (signup.status === "CONFIRMED" || (signup.status === "BENCH" && signup.signupIntent === "SIGNUP"));

  return (
    <div className="flex items-center gap-1">
      <Tooltip>
        <TooltipTrigger asChild>
          <Button
            type="button"
            variant="ghost"
            size="icon-sm"
            aria-label="查看报名操作历史"
            onClick={() => setHistoryOpen(true)}
          >
            <History />
          </Button>
        </TooltipTrigger>
        <TooltipContent>查看操作历史</TooltipContent>
      </Tooltip>
      {isLeave ? <span className="px-1 text-xs text-muted-foreground">请假，无需处理</span> : null}
      {canConfirm ? (
        <Tooltip>
          <TooltipTrigger asChild>
            <Button
              type="button"
              variant="ghost"
              size="icon-sm"
              aria-label="确认出战"
              disabled={mutation.isPending}
              onClick={() => mutation.mutate({ action: "CONFIRM", orderIndex: signup.orderIndex })}
            >
              {mutation.isPending && mutation.variables?.action === "CONFIRM" ? <Spinner /> : <Check />}
            </Button>
          </TooltipTrigger>
          <TooltipContent>确认出战</TooltipContent>
        </Tooltip>
      ) : null}
      {canSetSubstitute ? (
        <Tooltip>
          <TooltipTrigger asChild>
            <Button
              type="button"
              variant="ghost"
              size="icon-sm"
              aria-label="调整为替补"
              disabled={mutation.isPending}
              onClick={() => mutation.mutate({ action: "SET_SUBSTITUTE", orderIndex: signup.orderIndex })}
            >
              <UsersRound />
            </Button>
          </TooltipTrigger>
          <TooltipContent>调整为替补</TooltipContent>
        </Tooltip>
      ) : null}
      {canReopen ? (
        <Tooltip>
          <TooltipTrigger asChild>
            <Button
              type="button"
              variant="ghost"
              size="icon-sm"
              aria-label="撤销确认"
              disabled={mutation.isPending}
              onClick={() => mutation.mutate({ action: "REOPEN", orderIndex: signup.orderIndex })}
            >
              <RotateCcw />
            </Button>
          </TooltipTrigger>
          <TooltipContent>撤销确认并恢复原意图</TooltipContent>
        </Tooltip>
      ) : null}
      <SignupHistoryDialog activityId={activityId} signup={signup} open={historyOpen} onOpenChange={setHistoryOpen} />
    </div>
  );
}

function SignupHistoryDialog({
  activityId,
  signup,
  open,
  onOpenChange,
}: {
  activityId: string;
  signup: ActivitySignup;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const history = useQuery({
    queryKey: ["activity", activityId, "signup-history", signup.id],
    queryFn: () => apiRequest(`/activities/${activityId}/signups/${signup.id}/history`, activitySignupHistorySchema),
    enabled: open,
  });
  const columns: ColumnDef<ActivitySignupEvent>[] = [
    {
      accessorKey: "createdAt",
      header: "时间",
      cell: ({ row }) => (
        <time className="whitespace-nowrap font-mono text-xs tabular-nums">
          {formatTtzDateTime(row.original.createdAt, "yyyy/MM/dd - HH:mm:ss")}
        </time>
      ),
    },
    {
      id: "action",
      accessorFn: (event) => eventActionLabels[event.action],
      header: "操作",
      cell: ({ row }) => (
        <span className="whitespace-nowrap font-medium">{eventActionLabels[row.original.action]}</span>
      ),
    },
    {
      id: "state",
      accessorFn: (event) => `${event.fromStatus ?? ""} ${event.toStatus}`,
      header: "状态变化",
      enableSorting: false,
      cell: ({ row }) => {
        const event = row.original;
        return (
          <span className="whitespace-nowrap text-xs">
            {event.fromStatus
              ? `${signupIntentLabels[event.fromIntent ?? "SIGNUP"]} · ${signupStatusLabels[event.fromStatus]}`
              : "初始状态"}
            {" → "}
            {signupIntentLabels[event.toIntent]} · {signupStatusLabels[event.toStatus]}
          </span>
        );
      },
    },
    {
      id: "actor",
      accessorFn: (event) => event.actor.name,
      header: "操作者",
      cell: ({ row }) => <UserIdentity user={row.original.actor} />,
    },
    {
      id: "reason",
      accessorFn: (event) => event.reason ?? "",
      header: "原因 / 备注",
      enableSorting: false,
      cell: ({ row }) =>
        row.original.reason ? (
          <span className="block max-w-64 whitespace-pre-wrap break-words text-sm">{row.original.reason}</span>
        ) : (
          <span className="text-muted-foreground">—</span>
        ),
    },
  ];

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[85dvh] overflow-y-auto sm:max-w-5xl">
        <DialogHeader>
          <DialogTitle>{signup.memberName} · 报名操作历史</DialogTitle>
          <DialogDescription>
            初始意图：{signupIntentLabels[signup.signupIntent]}。按发生时间从早到晚排列。
          </DialogDescription>
        </DialogHeader>
        {history.isPending ? (
          <div className="flex justify-center py-10">
            <Spinner />
          </div>
        ) : history.isError ? (
          <p role="alert" className="text-sm text-destructive">
            {history.error.message}
          </p>
        ) : history.data?.length ? (
          <DataTable columns={columns} data={history.data} getRowId={(event) => event.id} bordered={false} />
        ) : (
          <Empty className="min-h-40 border">
            <EmptyHeader>
              <EmptyTitle>暂无操作历史</EmptyTitle>
              <EmptyDescription>后续的报名和状态调整会记录在这里。</EmptyDescription>
            </EmptyHeader>
          </Empty>
        )}
      </DialogContent>
    </Dialog>
  );
}
