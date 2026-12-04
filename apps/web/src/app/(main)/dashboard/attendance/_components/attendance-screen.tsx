"use client";

import { useQueries, useQuery } from "@tanstack/react-query";
import {
  type AttendanceStatus,
  attendanceSummarySchema,
  authUserSchema,
  type ProgressPlanAttendanceSummary,
  progressPlanAttendanceSummarySchema,
  raidProgressPlanListSchema,
} from "@ttz/contracts";
import { formatTtzDateTime } from "@ttz/time";
import { AlertCircle, ChartNoAxesColumnIncreasing, CheckCircle2 } from "lucide-react";
import Link from "next/link";
import { useEffect, useRef } from "react";
import { MotionReveal } from "@/components/motion-reveal";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Empty, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from "@/components/ui/empty";
import { Skeleton } from "@/components/ui/skeleton";
import { UserIdentity } from "@/components/user-identity";
import { apiRequest } from "@/lib/api-client";
import { AttendanceStatusBadge } from "../../_components/attendance-status";

const statuses: AttendanceStatus[] = [
  "PRESENT",
  "LATE",
  "EXCUSED_ABSENCE",
  "UNEXCUSED_ABSENCE",
  "BENCH",
  "UNKNOWN",
  "NOT_SIGNED_UP",
];

export function AttendanceScreen() {
  const query = useQuery({
    queryKey: ["attendance-summary"],
    queryFn: () => apiRequest("/attendance/summary", attendanceSummarySchema),
  });
  const me = useQuery({
    queryKey: ["auth", "me"],
    queryFn: () => apiRequest("/auth/me", authUserSchema),
  });
  const canViewPlanReports = (me.data?.privilege ?? 0) >= 1;
  const plans = useQuery({
    queryKey: ["raid-progress", "plans"],
    queryFn: () => apiRequest("/raid-progress/plans", raidProgressPlanListSchema),
    enabled: canViewPlanReports,
  });
  const planQueries = useQueries({
    queries: (plans.data ?? []).map((plan) => ({
      queryKey: ["attendance", "progress-plan", plan.id],
      queryFn: () =>
        apiRequest(`/raid-progress/plans/${plan.id}/attendance-summary`, progressPlanAttendanceSummarySchema),
      enabled: canViewPlanReports,
      staleTime: 60_000,
    })),
  });
  const planDataSignature = planQueries.map((planQuery) => planQuery.dataUpdatedAt).join(":");
  const didScrollToPlan = useRef(false);

  useEffect(() => {
    const targetId = window.location.hash.slice(1);
    if (didScrollToPlan.current || !targetId.startsWith("attendance-plan-") || !planDataSignature) return;
    window.requestAnimationFrame(() => {
      const target = document.getElementById(targetId);
      if (!target) return;
      target.scrollIntoView({ behavior: "smooth" });
      didScrollToPlan.current = true;
    });
  }, [planDataSignature]);

  if (query.isPending)
    return (
      <div className="grid gap-4 sm:grid-cols-3">
        <Skeleton className="h-28" />
        <Skeleton className="h-28" />
        <Skeleton className="h-28" />
      </div>
    );
  if (query.isError)
    return (
      <Alert variant="destructive">
        <AlertCircle />
        <AlertTitle>出勤数据暂时不可用</AlertTitle>
        <AlertDescription>{query.error.message}</AlertDescription>
      </Alert>
    );

  return (
    <MotionReveal className="flex flex-col gap-6">
      {query.data.activityCount === 0 ? (
        <Empty className="min-h-56 border">
          <EmptyHeader>
            <EmptyMedia variant="icon">
              <ChartNoAxesColumnIncreasing />
            </EmptyMedia>
            <EmptyTitle>暂无可统计活动</EmptyTitle>
            <EmptyDescription>完成计入出勤的团本开荒活动并登记出勤后，这里会显示真实统计。</EmptyDescription>
          </EmptyHeader>
        </Empty>
      ) : (
        <>
          <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
            <MotionReveal delay={0.04}>
              <Metric
                title="有效出勤率"
                value={formatRate(query.data.rate)}
                description="有效出勤 / 已确认结果；未知结果不计入分母"
              />
            </MotionReveal>
            <MotionReveal delay={0.1}>
              <Metric
                title="有效出勤"
                value={String(query.data.effectiveCount)}
                description={`共 ${query.data.attendanceKnownCount} 场已有明确结果`}
              />
            </MotionReveal>
            <MotionReveal delay={0.16}>
              <Metric
                title="已确认但未计入"
                value={String(query.data.attendanceKnownCount - query.data.effectiveCount)}
                description="请假、缺席或替补"
              />
            </MotionReveal>
            <MotionReveal delay={0.22}>
              <Metric
                title="等待出勤结果"
                value={String(query.data.activityCount - query.data.attendanceKnownCount)}
                description="未匹配到报告或仍待人工确认"
              />
            </MotionReveal>
          </div>
          <Card>
            <CardHeader>
              <CardTitle>状态明细</CardTitle>
              <CardDescription>系统不设置早退状态；报名统计身份组按活动报名截止时的成员快照判定。</CardDescription>
            </CardHeader>
            <CardContent className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
              {statuses.map((status) => (
                <div className="flex items-center justify-between rounded-lg border p-3" key={status}>
                  <AttendanceStatusBadge status={status} />
                  <span className="font-medium tabular-nums">{query.data.counts[status]}</span>
                </div>
              ))}
            </CardContent>
          </Card>
          <Card>
            <CardHeader>
              <CardTitle>我的活动出勤</CardTitle>
              <CardDescription>进入单场活动可查看自己的记录；活动负责人可人工确认并关联 WCL。</CardDescription>
            </CardHeader>
            <CardContent className="flex flex-col gap-2">
              {query.data.activities.map((activity) => (
                <Link
                  key={activity.id}
                  href={`/dashboard/attendance/${activity.id}`}
                  className="flex items-center justify-between gap-3 rounded-lg border p-3 transition-colors hover:bg-muted"
                >
                  <div>
                    <p className="font-medium">{activity.name}</p>
                    <p className="text-xs text-muted-foreground">{formatDate(activity.beginAt)}</p>
                  </div>
                  <AttendanceStatusBadge status={activity.status} />
                </Link>
              ))}
            </CardContent>
          </Card>
        </>
      )}

      {canViewPlanReports ? (
        <section className="flex flex-col gap-4" aria-labelledby="plan-attendance-heading">
          <div>
            <h2 id="plan-attendance-heading" className="text-xl font-semibold">
              团本进度报名率与 WCL 出勤
            </h2>
            <p className="text-sm text-muted-foreground">
              报名明细按每场活动截止时的身份组成员快照计算；WCL 明细按去重后的报告场次与当前身份组成员回算。
            </p>
          </div>
          {plans.isPending ? (
            <Skeleton className="h-48 w-full" />
          ) : plans.isError ? (
            <Alert variant="destructive">
              <AlertCircle />
              <AlertTitle>团本进度统计暂时不可用</AlertTitle>
              <AlertDescription>{plans.error.message}</AlertDescription>
            </Alert>
          ) : plans.data.length === 0 ? (
            <p className="text-sm text-muted-foreground">暂无可查看的团本进度计划。</p>
          ) : (
            plans.data.map((plan, index) => {
              const result = planQueries[index];
              if (!result || result.isPending) return <Skeleton key={plan.id} className="h-64 w-full" />;
              if (result.isError) {
                return (
                  <Alert key={plan.id} variant="destructive">
                    <AlertCircle />
                    <AlertTitle>{plan.name}统计暂时不可用</AlertTitle>
                    <AlertDescription>{result.error.message}</AlertDescription>
                  </Alert>
                );
              }
              return <PlanAttendanceSection key={plan.id} summary={result.data} />;
            })
          )}
        </section>
      ) : null}
    </MotionReveal>
  );
}

function PlanAttendanceSection({ summary }: { summary: ProgressPlanAttendanceSummary }) {
  return (
    <Card id={`attendance-plan-${summary.planId}`} className="scroll-mt-24">
      <CardHeader>
        <CardTitle>{summary.planName}</CardTitle>
        <CardDescription>
          {summary.activityCount} 场活动 · {summary.wclReportCount} 份 WCL 报告去重为 {summary.wclSessionCount} 场
        </CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-6">
        <div className="grid gap-3 sm:grid-cols-2">
          <SummaryMetric
            title="总体报名率"
            value={formatRate(summary.signupRate)}
            detail={`${summary.signupCount} / ${summary.eligibleCount} 人次报名 · 请假 ${summary.leaveCount} · 未报名 ${summary.notSignedUpCount}`}
          />
          <SummaryMetric
            title="WCL 总体出勤率"
            value={formatRate(summary.wclAttendanceRate)}
            detail={`${summary.wclEffectiveAttendanceCount} / ${summary.wclExpectedMemberCount} 个应到人次 · 替补 ${summary.wclBenchCount} · 缺席 ${summary.wclAbsentCount}`}
          />
        </div>
        <MatrixTable
          title="报名率 · 成员 × 活动"
          description="每列是一场关联该进度的活动；未进入该活动截止成员快照的成员显示为“不在范围”。"
          memberColumnTitle="成员 / 报名率"
          members={summary.signupMatrix.members}
          columns={summary.signupMatrix.activities.map((activity) => ({
            key: activity.activityId,
            title: activity.activityName,
            subtitle: formatDate(activity.beginAt),
            href: `/dashboard/attendance/${activity.activityId}`,
          }))}
          getMemberSummary={(member) =>
            `${formatRate(member.signupRate)} · ${member.signupCount}/${member.eligibleCount}`
          }
          getCell={(member, index) => {
            const status = member.activities[index];
            return status ? <SignupBadge status={status} /> : <span className="text-muted-foreground">不在范围</span>;
          }}
          emptyMessage="该进度计划还没有生成报名截止成员快照。"
        />
        <MatrixTable
          title="WCL 出勤率 · 成员 × 去重场次"
          description="同一场战斗的多份报告合并显示；缺少该成员全部已验证角色的场次按缺席标记。"
          memberColumnTitle="成员 / 出勤率"
          members={summary.wclMatrix.members}
          columns={summary.wclMatrix.sessions.map((session, index) => ({
            key: `${session.startedAt}-${index}`,
            title: formatDate(session.startedAt),
            subtitle: `${session.reportCodes.length} 份报告`,
            href: session.reportCodes[0]
              ? `https://cn.warcraftlogs.com/reports/${encodeURIComponent(session.reportCodes[0])}`
              : undefined,
            external: true,
          }))}
          getMemberSummary={(member) =>
            `${formatRate(member.attendanceRate)} · ${member.attendedCount}/${member.expectedCount} · 替补 ${member.benchCount}`
          }
          getCell={(member, index) => <WclBadge status={member.sessions[index]} />}
          emptyMessage="尚未同步到该进度计划的有效 WCL 报告场次。"
        />
      </CardContent>
    </Card>
  );
}

type MatrixMember = {
  member: ProgressPlanAttendanceSummary["signupMatrix"]["members"][number]["member"];
};

function MatrixTable<TMember extends MatrixMember>({
  title,
  description,
  memberColumnTitle,
  members,
  columns,
  getMemberSummary,
  getCell,
  emptyMessage,
}: {
  title: string;
  description: string;
  memberColumnTitle: string;
  members: TMember[];
  columns: { key: string; title: string; subtitle: string; href?: string; external?: boolean }[];
  getMemberSummary: (member: TMember) => string;
  getCell: (member: TMember, index: number) => React.ReactNode;
  emptyMessage: string;
}) {
  return (
    <section className="flex flex-col gap-3">
      <div>
        <h3 className="font-medium">{title}</h3>
        <p className="text-xs text-muted-foreground">{description}</p>
      </div>
      {members.length === 0 || columns.length === 0 ? (
        <p className="rounded-md border p-4 text-sm text-muted-foreground">{emptyMessage}</p>
      ) : (
        <div className="overflow-x-auto rounded-md border">
          <table className="w-max min-w-full border-separate border-spacing-0 text-sm">
            <thead>
              <tr>
                <th className="sticky left-0 z-20 min-w-64 border-b bg-background p-3 text-left font-medium">
                  {memberColumnTitle}
                </th>
                {columns.map((column) => (
                  <th key={column.key} className="min-w-40 border-b bg-background p-3 text-left font-medium">
                    <div className="max-w-48">
                      {column.href ? (
                        <Link
                          href={column.href}
                          target={column.external ? "_blank" : undefined}
                          rel={column.external ? "noreferrer" : undefined}
                          className="line-clamp-2 hover:underline"
                        >
                          {column.title}
                        </Link>
                      ) : (
                        <span className="line-clamp-2">{column.title}</span>
                      )}
                      <span className="mt-1 block text-xs font-normal text-muted-foreground">{column.subtitle}</span>
                    </div>
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {members.map((member) => (
                <tr key={member.member.id} className="hover:bg-muted/40">
                  <th className="sticky left-0 z-10 min-w-64 border-b bg-background p-3 text-left font-normal">
                    <div className="flex min-w-60 flex-col gap-1">
                      <UserIdentity user={member.member} />
                      <span className="pl-10 text-xs tabular-nums text-muted-foreground">
                        {getMemberSummary(member)}
                      </span>
                    </div>
                  </th>
                  {columns.map((column, index) => (
                    <td key={column.key} className="whitespace-nowrap border-b p-3 text-center">
                      {getCell(member, index)}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}

function SignupBadge({ status }: { status: "SIGNUP" | "SUBSTITUTE" | "LEAVE" | "NOT_SIGNED_UP" }) {
  const labels = { SIGNUP: "报名", SUBSTITUTE: "替补", LEAVE: "请假", NOT_SIGNED_UP: "未报名" } as const;
  const variants = { SIGNUP: "default", SUBSTITUTE: "secondary", LEAVE: "outline", NOT_SIGNED_UP: "outline" } as const;
  return <Badge variant={variants[status]}>{labels[status]}</Badge>;
}

function WclBadge({ status }: { status: "PRESENT" | "BENCH" | "ABSENT" }) {
  const labels = { PRESENT: "出席", BENCH: "替补", ABSENT: "缺席" } as const;
  const variants = { PRESENT: "default", BENCH: "secondary", ABSENT: "destructive" } as const;
  return <Badge variant={variants[status]}>{labels[status]}</Badge>;
}

function SummaryMetric({ title, value, detail }: { title: string; value: string; detail: string }) {
  return (
    <div className="rounded-lg bg-muted/50 p-3">
      <p className="text-xs text-muted-foreground">{title}</p>
      <p className="text-2xl font-semibold tabular-nums">{value}</p>
      <p className="text-xs text-muted-foreground">{detail}</p>
    </div>
  );
}

function Metric({ title, value, description }: { title: string; value: string; description: string }) {
  return (
    <Card>
      <CardHeader>
        <CardDescription>{title}</CardDescription>
        <CardTitle className="text-3xl tabular-nums">{value}</CardTitle>
      </CardHeader>
      <CardContent className="flex items-center gap-2 text-xs text-muted-foreground">
        <CheckCircle2 />
        {description}
      </CardContent>
    </Card>
  );
}

function formatDate(value: string) {
  return formatTtzDateTime(value, "yyyy年M月d日 HH:mm");
}

function formatRate(value: number | null) {
  return value === null ? "—" : `${(value * 100).toFixed(1)}%`;
}
