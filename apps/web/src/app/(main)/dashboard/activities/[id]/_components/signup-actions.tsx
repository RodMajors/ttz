"use client";

import { useMutation, useQuery } from "@tanstack/react-query";
import {
  type ActivitySignup,
  activityIdResultSchema,
  activitySignupHistorySchema,
  signupDecisionSchema,
} from "@ttz/contracts";
import { formatTtzDateTime } from "@ttz/time";
import { Check, History, RotateCcw, UsersRound } from "lucide-react";
import { type FormEvent, useState } from "react";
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
import { Button } from "@/components/ui/button";
import { Empty, EmptyDescription, EmptyHeader, EmptyTitle } from "@/components/ui/empty";
import { Field, FieldDescription, FieldLabel } from "@/components/ui/field";
import { Spinner } from "@/components/ui/spinner";
import { Textarea } from "@/components/ui/textarea";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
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
  const [reasonAction, setReasonAction] = useState<"SET_SUBSTITUTE" | "REOPEN" | null>(null);
  const [historyOpen, setHistoryOpen] = useState(false);
  const mutation = useMutation({
    mutationFn: (body: z.infer<typeof signupDecisionSchema>) =>
      apiRequest(`/activities/${activityId}/signups/${signup.id}/decision`, activityIdResultSchema, {
        method: "POST",
        body: JSON.stringify(body),
      }),
    onSuccess: async (_result, body) => {
      setReasonAction(null);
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
              onClick={() => setReasonAction("SET_SUBSTITUTE")}
            >
              <UsersRound />
            </Button>
          </TooltipTrigger>
          <TooltipContent>调整为替补（需填写原因）</TooltipContent>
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
              onClick={() => setReasonAction("REOPEN")}
            >
              <RotateCcw />
            </Button>
          </TooltipTrigger>
          <TooltipContent>撤销确认并恢复原意图（需填写原因）</TooltipContent>
        </Tooltip>
      ) : null}
      <SignupHistoryDialog activityId={activityId} signup={signup} open={historyOpen} onOpenChange={setHistoryOpen} />
      {reasonAction ? (
        <DecisionReasonDialog
          signup={signup}
          action={reasonAction}
          pending={mutation.isPending}
          open
          onOpenChange={(open) => {
            if (!open) setReasonAction(null);
          }}
          onSubmit={(reason) => mutation.mutate({ action: reasonAction, reason, orderIndex: signup.orderIndex })}
        />
      ) : null}
    </div>
  );
}

function DecisionReasonDialog({
  signup,
  action,
  open,
  pending,
  onOpenChange,
  onSubmit,
}: {
  signup: ActivitySignup;
  action: "SET_SUBSTITUTE" | "REOPEN";
  open: boolean;
  pending: boolean;
  onOpenChange: (open: boolean) => void;
  onSubmit: (reason: string) => void;
}) {
  const [error, setError] = useState<string>();

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const reason = String(form.get("reason") ?? "").trim();
    const parsed = signupDecisionSchema.safeParse({ action, reason, orderIndex: signup.orderIndex });
    if (!parsed.success) {
      setError(parsed.error.issues[0]?.message ?? "请填写有效的操作原因");
      return;
    }
    setError(undefined);
    onSubmit(reason);
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{action === "SET_SUBSTITUTE" ? "调整为替补" : "撤销确认"}</DialogTitle>
          <DialogDescription>
            {action === "SET_SUBSTITUTE"
              ? `填写将 ${signup.memberName} 调整为替补的原因。`
              : `撤销确认后，将恢复 ${signupIntentLabels[signup.signupIntent]} 对应的报名状态。请填写原因。`}
          </DialogDescription>
        </DialogHeader>
        <form onSubmit={submit}>
          <Field>
            <FieldLabel htmlFor={`decision-reason-${signup.id}`}>操作原因</FieldLabel>
            <Textarea id={`decision-reason-${signup.id}`} name="reason" maxLength={255} required />
            {error ? <FieldDescription className="text-destructive">{error}</FieldDescription> : null}
          </Field>
          <DialogFooter className="mt-4">
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
              返回
            </Button>
            <Button type="submit" disabled={pending}>
              {pending ? <Spinner data-icon="inline-start" /> : null}
              确认操作
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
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

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[85dvh] overflow-y-auto sm:max-w-xl">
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
          <ol className="flex flex-col gap-3">
            {history.data.map((event) => (
              <li key={event.id} className="relative flex gap-3 rounded-lg border bg-muted/20 p-3">
                <div className="mt-1 size-2 shrink-0 rounded-full bg-primary" aria-hidden="true" />
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-start justify-between gap-x-3 gap-y-1">
                    <p className="font-medium">{eventActionLabels[event.action]}</p>
                    <time className="font-mono text-xs text-muted-foreground">
                      {formatTtzDateTime(event.createdAt, "yyyy/MM/dd - HH:mm:ss")}
                    </time>
                  </div>
                  <p className="mt-1 text-xs text-muted-foreground">
                    {event.fromStatus
                      ? `${signupIntentLabels[event.fromIntent ?? "SIGNUP"]} · ${signupStatusLabels[event.fromStatus]}`
                      : "无历史状态"}
                    {" → "}
                    {signupIntentLabels[event.toIntent]} · {signupStatusLabels[event.toStatus]}
                    {` · ${event.actor.name}`}
                  </p>
                  {event.reason ? <p className="mt-2 whitespace-pre-wrap text-sm">{event.reason}</p> : null}
                </div>
              </li>
            ))}
          </ol>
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
