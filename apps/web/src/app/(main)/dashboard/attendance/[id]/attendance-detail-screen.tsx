"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type { ColumnDef } from "@tanstack/react-table";
import {
  type AttendanceRecordList,
  type AttendanceStatus,
  applyWclActivityAttendanceResultSchema,
  applyWclActivityAttendanceSchema,
  attendanceBatchSchema,
  attendanceRecordListSchema,
  registerWclReportSchema,
  type WclActivityAttendancePreview,
  wclActivityAttendancePreviewSchema,
  wclActorMappingSchema,
  wclReportDetailSchema,
  wclReportListSchema,
} from "@ttz/contracts";
import { formatTtzDateTime } from "@ttz/time";
import { ArrowLeft, Check, CircleAlert, Download, FileSearch, RefreshCw, Save, Upload } from "lucide-react";
import Link from "next/link";
import { type FormEvent, useEffect, useMemo, useState } from "react";
import { z } from "zod";
import { Select, SelectContent, SelectGroup, SelectItem, SelectTrigger, SelectValue } from "@/components/app-select";
import { DataTable } from "@/components/data-table";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardAction, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Field, FieldGroup, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { Spinner } from "@/components/ui/spinner";
import { apiRequest } from "@/lib/api-client";
import { AttendanceStatusBadge } from "../../_components/attendance-status";

const savedSchema = z.array(z.object({ id: z.string() }).passthrough());
const registeredSchema = z.object({ reportId: z.string(), jobId: z.string() });
const updateResultSchema = z.object({ updated: z.number() });
const activityApplyResultSchema = applyWclActivityAttendanceResultSchema;
const statuses: AttendanceStatus[] = [
  "UNKNOWN",
  "PRESENT",
  "LATE",
  "EXCUSED_ABSENCE",
  "UNEXCUSED_ABSENCE",
  "BENCH",
  "NOT_SIGNED_UP",
];
const statusLabels: Record<AttendanceStatus, string> = {
  UNKNOWN: "待记录",
  PRESENT: "正常出勤",
  LATE: "迟到",
  EXCUSED_ABSENCE: "请假",
  UNEXCUSED_ABSENCE: "缺席",
  BENCH: "替补",
  NOT_SIGNED_UP: "未报名",
};

export function AttendanceDetailScreen({ activityId }: { activityId: string }) {
  const client = useQueryClient();
  const key = ["attendance", activityId];
  const query = useQuery({
    queryKey: key,
    queryFn: () => apiRequest(`/activities/${activityId}/attendance`, attendanceRecordListSchema),
  });
  const canManage = query.data?.canManage ?? false;
  const [drafts, setDrafts] = useState<Record<string, { status: AttendanceStatus; note: string }>>({});
  useEffect(() => {
    if (query.data) {
      setDrafts(
        Object.fromEntries(
          query.data.records.map((record) => [record.userId, { status: record.status, note: record.note ?? "" }]),
        ),
      );
    }
  }, [query.data]);
  const save = useMutation({
    mutationFn: () => {
      const records =
        query.data?.records.map((record) => ({
          userId: record.userId,
          characterId: record.characterId,
          status: drafts[record.userId]?.status ?? record.status,
          note: drafts[record.userId]?.note || null,
        })) ?? [];
      const parsed = attendanceBatchSchema.parse({ records });
      return apiRequest(`/activities/${activityId}/attendance`, savedSchema, {
        method: "PUT",
        body: JSON.stringify(parsed),
      });
    },
    onSuccess: async () => {
      await Promise.all([
        client.invalidateQueries({ queryKey: key }),
        client.invalidateQueries({ queryKey: ["attendance-summary"] }),
      ]);
    },
  });
  const attendanceColumns: ColumnDef<AttendanceRecordList["records"][number]>[] = [
    {
      accessorKey: "memberName",
      header: "成员",
      cell: ({ row }) => <span className="font-medium">{row.original.memberName}</span>,
    },
    {
      id: "character",
      accessorFn: (record) => record.characterName ?? "",
      header: "出战角色",
      cell: ({ row }) =>
        row.original.characterName
          ? `${row.original.characterName}${row.original.realm ? ` · ${row.original.realm}` : ""}`
          : "未记录",
    },
    {
      accessorKey: "status",
      header: "状态",
      cell: ({ row }) => {
        const record = row.original;
        return canManage ? (
          <Select
            value={drafts[record.userId]?.status ?? record.status}
            onValueChange={(value) =>
              setDrafts((current) => ({
                ...current,
                [record.userId]: {
                  status: value as AttendanceStatus,
                  note: current[record.userId]?.note ?? "",
                },
              }))
            }
          >
            <SelectTrigger aria-label={`${record.memberName} 出勤状态`}>
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectGroup>
                {statuses.map((status) => (
                  <SelectItem key={status} value={status}>
                    {statusLabels[status]}
                  </SelectItem>
                ))}
              </SelectGroup>
            </SelectContent>
          </Select>
        ) : (
          <AttendanceStatusBadge status={record.status} />
        );
      },
    },
  ];
  if (canManage) {
    attendanceColumns.push({
      id: "note",
      accessorFn: (record) => record.note ?? "",
      header: "备注",
      enableSorting: false,
      cell: ({ row }) => {
        const record = row.original;
        return (
          <Input
            value={drafts[record.userId]?.note ?? ""}
            maxLength={255}
            onChange={(event) =>
              setDrafts((current) => ({
                ...current,
                [record.userId]: {
                  status: current[record.userId]?.status ?? record.status,
                  note: event.target.value,
                },
              }))
            }
            aria-label={`${record.memberName} 出勤备注`}
          />
        );
      },
    });
  }
  if (query.isPending)
    return (
      <div className="flex flex-col gap-4">
        <Skeleton className="h-9 w-36" />
        <Skeleton className="h-80 w-full" />
      </div>
    );
  if (query.isError)
    return (
      <Alert variant="destructive">
        <CircleAlert />
        <AlertTitle>无法加载出勤</AlertTitle>
        <AlertDescription>{query.error.message}</AlertDescription>
      </Alert>
    );
  const data = query.data;
  return (
    <div className="flex flex-col gap-5">
      <Button asChild variant="ghost" className="w-fit">
        <Link href="/dashboard/attendance">
          <ArrowLeft data-icon="inline-start" />
          返回出勤统计
        </Link>
      </Button>
      <Card>
        <CardHeader>
          <CardTitle>{data.activityName}</CardTitle>
          <CardDescription>{formatDate(data.beginAt)} · 正常出勤和迟到计入有效出勤，不设置早退状态。</CardDescription>
          <CardAction className="flex flex-wrap gap-2">
            <Button variant="outline" onClick={() => exportCsv(data)}>
              <Download data-icon="inline-start" />
              CSV
            </Button>
            <Button variant="outline" onClick={() => void exportXlsx(data)}>
              <Download data-icon="inline-start" />
              XLSX
            </Button>
            {data.canManage ? (
              <Button onClick={() => save.mutate()} disabled={save.isPending || !data.records.length}>
                {save.isPending ? <Spinner data-icon="inline-start" /> : <Save data-icon="inline-start" />}保存人工确认
              </Button>
            ) : null}
          </CardAction>
        </CardHeader>
        <CardContent>
          <DataTable
            columns={attendanceColumns}
            data={data.records}
            getRowId={(record) => record.userId}
            searchPlaceholder="搜索出勤成员…"
          />
          {save.isError ? (
            <Alert variant="destructive" className="mt-4">
              <AlertTitle>保存失败</AlertTitle>
              <AlertDescription>{save.error.message}</AlertDescription>
            </Alert>
          ) : null}
        </CardContent>
      </Card>
      {data.canManage ? <WclPanel activityId={activityId} /> : null}
    </div>
  );
}

function WclPanel({ activityId }: { activityId: string }) {
  const client = useQueryClient();
  const [attendanceDrafts, setAttendanceDrafts] = useState<Record<string, "PRESENT" | "BENCH">>({});
  const reports = useQuery({
    queryKey: ["wcl-reports", activityId],
    queryFn: () => apiRequest(`/activities/${activityId}/wcl-reports`, wclReportListSchema),
    refetchInterval: (query) => (query.state.data?.some((report) => report.status < 2) ? 3_000 : false),
  });
  const attendancePreview = useQuery({
    queryKey: ["wcl-activity-attendance-preview", activityId],
    queryFn: () =>
      apiRequest(`/activities/${activityId}/attendance/wcl-suggestions`, wclActivityAttendancePreviewSchema),
    enabled: false,
  });
  useEffect(() => {
    if (!attendancePreview.data) return;
    setAttendanceDrafts(
      Object.fromEntries(
        attendancePreview.data.suggestions.map((suggestion) => [suggestion.userId, suggestion.status]),
      ),
    );
  }, [attendancePreview.data]);
  const applyActivitySuggestions = useMutation({
    mutationFn: () => {
      const body = applyWclActivityAttendanceSchema.parse({
        statuses:
          attendancePreview.data?.suggestions
            .filter((suggestion) => !suggestion.manuallyConfirmed)
            .map((suggestion) => ({
              userId: suggestion.userId,
              status: attendanceDrafts[suggestion.userId] ?? suggestion.status,
            })) ?? [],
      });
      return apiRequest(`/activities/${activityId}/attendance/apply-wcl-suggestions`, activityApplyResultSchema, {
        method: "POST",
        body: JSON.stringify(body),
      });
    },
    onSuccess: async () => {
      await Promise.all([
        client.invalidateQueries({ queryKey: ["attendance", activityId] }),
        client.invalidateQueries({ queryKey: ["attendance-summary"] }),
        client.invalidateQueries({ queryKey: ["wcl-activity-attendance-preview", activityId] }),
        client.invalidateQueries({ queryKey: ["wcl-reports", activityId] }),
      ]);
      await attendancePreview.refetch();
    },
  });
  const [selectedReportId, setSelectedReportId] = useState<string>();
  useEffect(() => {
    if (!selectedReportId && reports.data?.[0]) setSelectedReportId(reports.data[0].id);
  }, [reports.data, selectedReportId]);
  const register = useMutation({
    mutationFn: (reportCode: string) =>
      apiRequest(`/activities/${activityId}/wcl-reports`, registeredSchema, {
        method: "POST",
        body: JSON.stringify(registerWclReportSchema.parse({ reportCode })),
      }),
    onSuccess: async (result) => {
      setSelectedReportId(result.reportId);
      await Promise.all([
        client.invalidateQueries({ queryKey: ["wcl-reports", activityId] }),
        client.invalidateQueries({ queryKey: ["wcl-activity-attendance-preview", activityId] }),
      ]);
    },
  });
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    register.mutate(String(data.get("reportCode")));
  }
  return (
    <Card>
      <CardHeader>
        <CardTitle>Warcraft Logs 辅助核对</CardTitle>
        <CardDescription>仅支持 CN 区公开报告；WCL 结果是建议，人工确认的出勤不会被覆盖。</CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-5">
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border bg-muted/20 p-3">
          <div className="min-w-0">
            <p className="font-medium">活动级去重出勤建议</p>
            <p className="text-xs text-muted-foreground">
              合并活动关联报告中的同一 TTZ 成员；重复 Pull 关系参考团本进度同步证据。人工确认记录受保护。
            </p>
          </div>
          <Button
            variant="outline"
            onClick={() => void attendancePreview.refetch()}
            disabled={attendancePreview.isFetching || !reports.data?.some((report) => report.status === 2)}
          >
            {attendancePreview.isFetching ? (
              <Spinner data-icon="inline-start" />
            ) : (
              <FileSearch data-icon="inline-start" />
            )}
            {attendancePreview.data ? "刷新去重预览" : "生成去重预览"}
          </Button>
        </div>
        {attendancePreview.isError ? (
          <Alert variant="destructive">
            <AlertTitle>无法生成活动级 WCL 出勤预览</AlertTitle>
            <AlertDescription>{attendancePreview.error.message}</AlertDescription>
          </Alert>
        ) : null}
        {attendancePreview.data ? (
          <WclActivityAttendancePreviewPanel
            preview={attendancePreview.data}
            statuses={attendanceDrafts}
            onStatusChange={(userId, status) => setAttendanceDrafts((current) => ({ ...current, [userId]: status }))}
            onApply={() => applyActivitySuggestions.mutate()}
            isApplying={applyActivitySuggestions.isPending}
            applyError={applyActivitySuggestions.error}
          />
        ) : null}
        <form onSubmit={submit}>
          <FieldGroup>
            <Field orientation="horizontal">
              <div className="flex-1">
                <FieldLabel htmlFor="reportCode">报告代码</FieldLabel>
                <Input
                  id="reportCode"
                  name="reportCode"
                  required
                  minLength={8}
                  maxLength={32}
                  placeholder="Warcraft Logs report code"
                />
              </div>
              <Button type="submit" disabled={register.isPending}>
                {register.isPending ? <Spinner data-icon="inline-start" /> : <Upload data-icon="inline-start" />}
                登记并导入
              </Button>
            </Field>
            {register.isError ? (
              <Alert variant="destructive">
                <AlertTitle>无法登记报告</AlertTitle>
                <AlertDescription>{register.error.message}</AlertDescription>
              </Alert>
            ) : null}
          </FieldGroup>
        </form>
        {reports.data?.length ? (
          <div className="flex flex-wrap gap-2">
            {reports.data.map((report) => (
              <Button
                key={report.id}
                size="sm"
                variant={selectedReportId === report.id ? "default" : "outline"}
                onClick={() => setSelectedReportId(report.id)}
              >
                <ReportStatus status={report.status} />
                {report.reportCode}
              </Button>
            ))}
          </div>
        ) : null}
        {selectedReportId ? (
          <WclReport reportId={selectedReportId} activityId={activityId} />
        ) : (
          <p className="text-sm text-muted-foreground">还没有登记 WCL 报告。</p>
        )}
      </CardContent>
    </Card>
  );
}

function WclActivityAttendancePreviewPanel({
  preview,
  statuses,
  onStatusChange,
  onApply,
  isApplying,
  applyError,
}: {
  preview: WclActivityAttendancePreview;
  statuses: Record<string, "PRESENT" | "BENCH">;
  onStatusChange: (userId: string, status: "PRESENT" | "BENCH") => void;
  onApply: () => void;
  isApplying: boolean;
  applyError: Error | null;
}) {
  const applicable = preview.suggestions.filter((suggestion) => !suggestion.manuallyConfirmed);
  return (
    <div className="flex flex-col gap-3 rounded-lg border p-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <p className="font-medium">去重结果：{preview.suggestions.length} 名成员</p>
          <p className="text-xs text-muted-foreground">
            扫描 {preview.scannedPages} 页 · {preview.reports.filter((report) => report.attendanceFound).length}/
            {preview.reports.length} 份报告找到 WCL 出勤记录 · 未匹配 {preview.unmatchedPlayers.length} 名角色
          </p>
        </div>
        <Button onClick={onApply} disabled={isApplying || applicable.length === 0}>
          {isApplying ? <Spinner data-icon="inline-start" /> : <Check data-icon="inline-start" />}
          应用 {applicable.length} 条去重建议
        </Button>
      </div>
      {preview.duplicateReportGroups.length ? (
        <div className="flex flex-wrap items-center gap-2 text-xs">
          <span className="text-muted-foreground">进度 Pull 证据判定为重复来源：</span>
          {preview.duplicateReportGroups.map((group) => (
            <Badge key={group.join(":")} variant="secondary">
              {group.join(" · ")}
            </Badge>
          ))}
        </div>
      ) : null}
      {preview.reports.some((report) => !report.attendanceFound) ? (
        <p className="text-xs text-muted-foreground">
          未找到出勤数据的报告：
          {preview.reports
            .filter((report) => !report.attendanceFound)
            .map((report) => report.reportCode)
            .join("、")}
        </p>
      ) : null}
      {preview.scanLimitReached ? (
        <Alert>
          <AlertTitle>WCL 报告扫描达到安全上限</AlertTitle>
          <AlertDescription>
            已扫描前 100 页但仍有报告未匹配；可以刷新重试，未找到的数据不会被推断为缺席。
          </AlertDescription>
        </Alert>
      ) : null}
      {preview.suggestions.length ? (
        <div className="max-h-96 overflow-y-auto rounded-md border">
          {preview.suggestions.map((suggestion) => (
            <div
              key={suggestion.userId}
              className="grid min-w-0 gap-2 border-b p-3 last:border-b-0 sm:grid-cols-[minmax(0,1fr)_auto_auto] sm:items-center"
            >
              <div className="min-w-0">
                <p className="truncate font-medium">{suggestion.memberName}</p>
                <p className="truncate text-xs text-muted-foreground">
                  {suggestion.characterName} · {suggestion.realm}
                </p>
                <p className="truncate text-xs text-muted-foreground">报告：{suggestion.reportCodes.join("、")}</p>
              </div>
              {suggestion.manuallyConfirmed ? (
                <div className="flex items-center gap-2 text-xs text-muted-foreground">
                  <Badge variant="outline">人工确认</Badge>
                  {suggestion.existingStatus ? <AttendanceStatusBadge status={suggestion.existingStatus} /> : null}
                </div>
              ) : (
                <Select
                  value={statuses[suggestion.userId] ?? suggestion.status}
                  onValueChange={(value) => onStatusChange(suggestion.userId, value as "PRESENT" | "BENCH")}
                >
                  <SelectTrigger aria-label={`${suggestion.memberName} 去重后的 WCL 状态`} className="w-36">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectGroup>
                      <SelectItem value="PRESENT">正常出勤</SelectItem>
                      <SelectItem value="BENCH">替补</SelectItem>
                    </SelectGroup>
                  </SelectContent>
                </Select>
              )}
              <Badge variant="outline">{suggestion.status === "PRESENT" ? "WCL 出席" : "WCL 替补"}</Badge>
            </div>
          ))}
        </div>
      ) : (
        <p className="py-5 text-center text-sm text-muted-foreground">没有找到可匹配到本站成员的 WCL 玩家。</p>
      )}
      {preview.unmatchedPlayers.length ? (
        <details className="rounded-md bg-muted/30 p-3 text-sm">
          <summary className="cursor-pointer font-medium">查看未匹配角色（{preview.unmatchedPlayers.length}）</summary>
          <div className="mt-2 flex flex-col gap-1">
            {preview.unmatchedPlayers.map((player) => (
              <p
                key={`${player.reportCode}:${player.name}:${player.className}:${player.presence}:${player.reason}`}
                className="text-xs text-muted-foreground"
              >
                {player.name} · {player.className} · {player.reportCode} · {unmatchedReasonLabels[player.reason]}
              </p>
            ))}
          </div>
        </details>
      ) : null}
      {applyError ? (
        <Alert variant="destructive">
          <AlertTitle>应用去重建议失败</AlertTitle>
          <AlertDescription>{applyError.message}</AlertDescription>
        </Alert>
      ) : null}
    </div>
  );
}

const unmatchedReasonLabels = {
  UNMAPPED: "未关联本站角色",
  AMBIGUOUS: "角色名称对应多个成员",
  CLASS_MISMATCH: "职业与已关联角色不一致",
} as const;

function WclReport({ reportId, activityId }: { reportId: string; activityId: string }) {
  const client = useQueryClient();
  const report = useQuery({
    queryKey: ["wcl-report", reportId],
    queryFn: () => apiRequest(`/wcl-reports/${reportId}`, wclReportDetailSchema),
    refetchInterval: (query) => ((query.state.data?.status ?? 0) < 2 ? 3_000 : false),
  });
  const members = useQuery({
    queryKey: ["members", "wcl-map"],
    queryFn: () => apiRequest("/members?page=1&pageSize=100", membersForMappingSchema),
    enabled: report.data?.status === 2,
  });
  const characters = useMemo(
    () =>
      members.data?.items.flatMap((member) =>
        member.characters.map((character) => ({
          ...character,
          label: `${member.name ?? member.guildNickname ?? "成员"} · ${character.name} · ${character.realm}`,
        })),
      ) ?? [],
    [members.data],
  );
  const mapActor = useMutation({
    mutationFn: ({ actorId, value }: { actorId: string; value: string }) =>
      apiRequest(`/wcl-reports/${reportId}/actor-mappings`, updateResultSchema, {
        method: "PUT",
        body: JSON.stringify(
          wclActorMappingSchema.parse({
            mappings: [
              { actorId, characterId: value === "ignore" ? null : value || null, ignored: value === "ignore" },
            ],
          }),
        ),
      }),
    onSuccess: async () => {
      await client.invalidateQueries({ queryKey: ["wcl-report", reportId] });
      await client.invalidateQueries({ queryKey: ["wcl-activity-attendance-preview", activityId] });
    },
  });
  if (report.isPending) return <Skeleton className="h-40 w-full" />;
  if (report.isError)
    return (
      <Alert variant="destructive">
        <AlertTitle>报告加载失败</AlertTitle>
        <AlertDescription>{report.error.message}</AlertDescription>
      </Alert>
    );
  if (report.data.status === 0 || report.data.status === 1)
    return (
      <Alert>
        <RefreshCw />
        <AlertTitle>报告正在导入</AlertTitle>
        <AlertDescription>Worker 正在读取公开报告和匹配本站角色，页面会自动刷新。</AlertDescription>
      </Alert>
    );
  if (report.data.status === 3)
    return (
      <Alert variant="destructive">
        <CircleAlert />
        <AlertTitle>WCL 导入失败</AlertTitle>
        <AlertDescription>{report.data.errorMessage ?? "请检查报告公开状态和 WCL 配置。"}</AlertDescription>
      </Alert>
    );
  const pendingActors = report.data.actors.filter((actor) => actor.matchStatus === 0);
  const pendingSuggestions = report.data.suggestions.filter((item) => !item.appliedAt);
  return (
    <div className="flex flex-col gap-4">
      {pendingActors.length ? (
        <div className="flex flex-col gap-2">
          <h3 className="font-medium">待匹配角色</h3>
          {pendingActors.map((actor) => (
            <div key={actor.actorId} className="grid items-center gap-2 rounded-lg border p-3 sm:grid-cols-[1fr_2fr]">
              <div>
                <p className="font-medium">{actor.actorName}</p>
                <p className="text-xs text-muted-foreground">{actor.realmName ?? "未知服务器"}</p>
              </div>
              <Select onValueChange={(value) => mapActor.mutate({ actorId: actor.actorId, value })}>
                <SelectTrigger aria-label={`匹配 ${actor.actorName}`}>
                  <SelectValue placeholder="选择本站角色" />
                </SelectTrigger>
                <SelectContent>
                  <SelectGroup>
                    <SelectItem value="ignore">忽略外部角色</SelectItem>
                    {characters.map((character) => (
                      <SelectItem key={character.id} value={character.id}>
                        {character.label}
                      </SelectItem>
                    ))}
                  </SelectGroup>
                </SelectContent>
              </Select>
            </div>
          ))}
        </div>
      ) : (
        <Alert>
          <Check />
          <AlertTitle>角色匹配已处理</AlertTitle>
          <AlertDescription>没有待处理的 WCL 角色。</AlertDescription>
        </Alert>
      )}
      {pendingSuggestions.length ? (
        <p className="text-xs text-muted-foreground">
          此报告有 {pendingSuggestions.length}{" "}
          条成员匹配建议。请使用上方的活动级去重预览统一核对并应用，避免跨报告重复处理。
        </p>
      ) : null}
      {mapActor.isError ? (
        <Alert variant="destructive">
          <AlertTitle>WCL 操作失败</AlertTitle>
          <AlertDescription>{mapActor.error?.message}</AlertDescription>
        </Alert>
      ) : null}
    </div>
  );
}

const membersForMappingSchema = z.object({
  items: z.array(
    z.object({
      name: z.string().nullable(),
      guildNickname: z.string().nullable(),
      characters: z.array(z.object({ id: z.string(), name: z.string(), realm: z.string() })),
    }),
  ),
});
function ReportStatus({ status }: { status: number }) {
  return (
    <Badge variant={status === 2 ? "default" : status === 3 ? "destructive" : "secondary"}>
      {["待导入", "导入中", "已完成", "失败"][status]}
    </Badge>
  );
}
function formatDate(value: string) {
  return formatTtzDateTime(value, "yyyy年M月d日 HH:mm");
}

function exportRows(data: z.infer<typeof attendanceRecordListSchema>) {
  return data.records.map((record) => ({
    活动: data.activityName,
    活动时间: formatTtzDateTime(data.beginAt, "yyyy-MM-dd HH:mm"),
    成员: record.memberName,
    角色: record.characterName ?? "",
    服务器: record.realm ?? "",
    状态: statusLabels[record.status],
    备注: record.note ?? "",
  }));
}

function exportCsv(data: z.infer<typeof attendanceRecordListSchema>) {
  const columns = ["活动", "活动时间", "成员", "角色", "服务器", "状态", "备注"] as const;
  const rows = exportRows(data);
  const csv = [
    columns.join(","),
    ...rows.map((row) => columns.map((column) => csvCell(String(row[column]))).join(",")),
  ].join("\r\n");
  download(new Blob(["\uFEFF", csv], { type: "text/csv;charset=utf-8" }), `${safeName(data.activityName)}-出勤.csv`);
}

async function exportXlsx(data: z.infer<typeof attendanceRecordListSchema>) {
  const xlsx = await import("xlsx");
  const worksheet = xlsx.utils.json_to_sheet(exportRows(data));
  worksheet["!cols"] = [{ wch: 24 }, { wch: 19 }, { wch: 16 }, { wch: 16 }, { wch: 14 }, { wch: 14 }, { wch: 32 }];
  const workbook = xlsx.utils.book_new();
  xlsx.utils.book_append_sheet(workbook, worksheet, "出勤记录");
  xlsx.writeFile(workbook, `${safeName(data.activityName)}-出勤.xlsx`, { compression: true, cellDates: true });
}

function csvCell(value: string) {
  return /[",\r\n]/.test(value) ? `"${value.replaceAll('"', '""')}"` : value;
}
function safeName(value: string) {
  return value.replace(/[<>:"/\\|?*]/g, "_").slice(0, 80) || "TTZ";
}
function download(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  link.click();
  URL.revokeObjectURL(url);
}
