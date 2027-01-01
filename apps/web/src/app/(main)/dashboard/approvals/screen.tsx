"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type { ColumnDef } from "@tanstack/react-table";
import {
  memberApprovalResultSchema,
  memberApprovalSchema,
  memberListSchema,
  pendingMemberListSchema,
} from "@ttz/contracts";
import { formatTtzDateTime } from "@ttz/time";
import { CircleAlert, CircleCheck, CircleX, Undo2 } from "lucide-react";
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
import { DataTable } from "@/components/data-table";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Empty, EmptyDescription, EmptyHeader, EmptyTitle } from "@/components/ui/empty";
import { Field, FieldDescription, FieldGroup, FieldLabel } from "@/components/ui/field";
import { Skeleton } from "@/components/ui/skeleton";
import { Spinner } from "@/components/ui/spinner";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Textarea } from "@/components/ui/textarea";
import { apiRequest } from "@/lib/api-client";
import { HrAccess } from "../_components/hr-access";
import { invalidateMembership } from "../members/_components/invalidate-membership";

export function ApprovalsScreen() {
  return (
    <HrAccess>
      {(user) => (
        <Tabs defaultValue="pending" className="gap-4">
          <TabsList aria-label="审批状态">
            <TabsTrigger value="pending">待审核</TabsTrigger>
            <TabsTrigger value="approved">已通过</TabsTrigger>
          </TabsList>
          <TabsContent value="pending">
            <Directory currentId={user.id} isAdmin={user.privilege >= 1} pending />
          </TabsContent>
          <TabsContent value="approved">
            <Directory currentId={user.id} isAdmin={user.privilege >= 1} pending={false} />
          </TabsContent>
        </Tabs>
      )}
    </HrAccess>
  );
}

type Member =
  | z.infer<typeof pendingMemberListSchema>["items"][number]
  | z.infer<typeof memberListSchema>["items"][number];
type Decision = { member: Member; action: "通过申请" | "拒绝申请" | "撤销资格" };
function displayName(member: Member) {
  return member.name ?? member.guildNickname ?? member.wxNickname ?? "待审核成员";
}

function Directory({ currentId, isAdmin, pending }: { currentId: string; isAdmin: boolean; pending: boolean }) {
  const [pagination, setPagination] = useState({ pageIndex: 0, pageSize: 10 });
  const [decision, setDecision] = useState<Decision>();
  const query = useQuery<z.infer<typeof pendingMemberListSchema> | z.infer<typeof memberListSchema>>({
    queryKey: ["members", "approvals", currentId, isAdmin, pending, pagination],
    queryFn: ({ signal }) => {
      const params = new URLSearchParams({
        page: String(pagination.pageIndex + 1),
        pageSize: String(pagination.pageSize),
      });
      if (pending) return apiRequest(`/members/pending?${params}`, pendingMemberListSchema, { signal });
      return apiRequest(`/members?${params}`, memberListSchema, { signal });
    },
  });
  const columns: ColumnDef<Member>[] = [
    {
      id: "member",
      header: "成员",
      cell: ({ row }) => (
        <span className="flex min-w-32 items-center gap-2">
          <Avatar size="sm">
            <AvatarImage src={row.original.avatar ?? undefined} alt="" />
            <AvatarFallback>{displayName(row.original).slice(0, 1)}</AvatarFallback>
          </Avatar>
          {displayName(row.original)}
        </span>
      ),
    },
    { id: "nickname", header: "TTZ 群昵称", cell: ({ row }) => row.original.guildNickname ?? "—" },
    { id: "wechat", header: "微信名", cell: ({ row }) => row.original.wxNickname ?? "—" },
    {
      id: "info",
      header: pending ? "申请时间" : "主角色",
      cell: ({ row }) =>
        "createdAt" in row.original
          ? formatTtzDateTime(row.original.createdAt, "yyyy/MM/dd HH:mm")
          : (row.original.characters.find((c) => c.isMain)?.name ?? "—"),
    },
    {
      id: "actions",
      header: "操作",
      cell: ({ row }) => {
        const member = row.original;
        if (currentId === member.id) return <span className="text-sm text-muted-foreground">本人</span>;
        if (!isAdmin && "privilege" in member && member.privilege > 0)
          return <span className="text-sm text-muted-foreground">仅管理员可审核</span>;
        return pending ? (
          <div className="flex items-center gap-1">
            <Button size="sm" onClick={() => setDecision({ member, action: "通过申请" })}>
              <CircleCheck data-icon="inline-start" />
              通过
            </Button>
            <Button size="sm" variant="outline" onClick={() => setDecision({ member, action: "拒绝申请" })}>
              <CircleX data-icon="inline-start" />
              拒绝
            </Button>
          </div>
        ) : (
          <Button size="sm" variant="outline" onClick={() => setDecision({ member, action: "撤销资格" })}>
            <Undo2 data-icon="inline-start" />
            撤销资格
          </Button>
        );
      },
    },
  ];
  if (query.isPending) return <Skeleton className="h-72 w-full" />;
  if (query.isError)
    return (
      <Alert variant="destructive">
        <CircleAlert />
        <AlertTitle>成员列表加载失败</AlertTitle>
        <AlertDescription>{query.error.message}</AlertDescription>
      </Alert>
    );
  const {
    items,
    pagination: { total },
  } = query.data;
  return (
    <Card>
      <CardHeader>
        <CardTitle>
          {pending ? "待审核成员" : "已通过成员"} · {total}
        </CardTitle>
      </CardHeader>
      <CardContent>
        {total ? (
          <DataTable<Member, unknown>
            columns={columns}
            data={items}
            bordered={false}
            getRowId={(member) => member.id}
            manualPagination
            rowCount={total}
            pageCount={Math.ceil(total / pagination.pageSize)}
            pagination={pagination}
            onPaginationChange={setPagination}
          />
        ) : (
          <Empty>
            <EmptyHeader>
              <EmptyTitle>{pending ? "暂无待审核申请" : "暂无已通过成员"}</EmptyTitle>
              <EmptyDescription>
                {pending ? "未处理的申请会按提交时间显示。" : "通过审核的成员会显示在这里。"}
              </EmptyDescription>
            </EmptyHeader>
          </Empty>
        )}
        {decision && (
          <ReviewDialog
            decision={decision}
            close={() => setDecision(undefined)}
            onSuccess={() => {
              if (items.length === 1 && pagination.pageIndex > 0)
                setPagination({ ...pagination, pageIndex: pagination.pageIndex - 1 });
            }}
          />
        )}
      </CardContent>
    </Card>
  );
}

function ReviewDialog({
  decision,
  close,
  onSuccess,
}: {
  decision: Decision;
  close: () => void;
  onSuccess: () => void;
}) {
  const { member, action } = decision;
  const accept = action === "通过申请";
  const client = useQueryClient();
  const [reason, setReason] = useState("");
  const save = useMutation({
    mutationFn: () =>
      apiRequest(`/members/${encodeURIComponent(member.id)}/approval`, memberApprovalResultSchema, {
        method: "POST",
        body: JSON.stringify(
          memberApprovalSchema.parse(accept ? { approved: true } : { approved: false, reason: reason.trim() }),
        ),
      }),
    onSuccess: () => {
      toast.success(accept ? "已通过成员申请" : action === "撤销资格" ? "已撤销成员资格" : "已拒绝成员申请");
      close();
      onSuccess();
      void invalidateMembership(client, member.id);
    },
  });
  function submit(event: FormEvent) {
    event.preventDefault();
    if (!save.isPending && (accept || reason.trim().length >= 2)) save.mutate();
  }
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open && !save.isPending) close();
      }}
    >
      <DialogContent>
        <DialogHeader>
          <DialogTitle>
            {action} · {displayName(member)}
          </DialogTitle>
          <DialogDescription>
            {accept
              ? "确认后，该成员可以进入公会工作台。"
              : action === "撤销资格"
                ? "确认后，该成员将失去工作台访问权限，需重新申请。"
                : "申请人将看到原因，可修改资料后再次提交。"}
          </DialogDescription>
        </DialogHeader>
        <form onSubmit={submit} className="flex flex-col gap-4">
          {!accept && (
            <FieldGroup>
              <Field>
                <FieldLabel htmlFor="decision-reason">{action === "撤销资格" ? "撤销原因" : "拒绝原因"}</FieldLabel>
                <Textarea
                  id="decision-reason"
                  required
                  minLength={2}
                  maxLength={255}
                  value={reason}
                  readOnly={save.isPending}
                  onChange={(event) => setReason(event.target.value)}
                />
                <FieldDescription>请填写 2 至 255 个字符。</FieldDescription>
              </Field>
            </FieldGroup>
          )}
          {save.isError && (
            <Alert variant="destructive">
              <CircleAlert />
              <AlertTitle>提交失败</AlertTitle>
              <AlertDescription>{save.error.message}</AlertDescription>
            </Alert>
          )}
          <DialogFooter>
            <Button type="button" variant="outline" disabled={save.isPending} onClick={close}>
              取消
            </Button>
            <Button
              type="submit"
              variant={accept ? "default" : "destructive"}
              disabled={save.isPending || (!accept && reason.trim().length < 2)}
            >
              {save.isPending && <Spinner data-icon="inline-start" />}确认{action}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
