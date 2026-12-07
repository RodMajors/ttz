"use client";

import { useQueries, useQuery } from "@tanstack/react-query";
import {
  authUserSchema,
  type ProgressPlanAttendanceSummary,
  progressPlanAttendanceSummarySchema,
  raidProgressPlanListSchema,
} from "@ttz/contracts";
import { formatTtzDateTime } from "@ttz/time";
import { AlertCircle } from "lucide-react";
import Link from "next/link";
import { useEffect, useRef } from "react";
import { MotionReveal } from "@/components/motion-reveal";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { UserIdentity } from "@/components/user-identity";
import { apiRequest } from "@/lib/api-client";

export function AttendanceScreen() {
  const me = useQuery({
    queryKey: ["auth", "me"],
    queryFn: () => apiRequest("/auth/me", authUserSchema),
  });
  const plans = useQuery({
    queryKey: ["raid-progress", "plans"],
    queryFn: () => apiRequest("/raid-progress/plans", raidProgressPlanListSchema),
    enabled: me.isSuccess,
  });
  const planQueries = useQueries({
    queries: (plans.data ?? []).map((plan) => ({
      queryKey: ["attendance", "progress-plan", plan.id, me.data?.id, me.data?.privilege],
      queryFn: () =>
        apiRequest(`/raid-progress/plans/${plan.id}/attendance-summary`, progressPlanAttendanceSummarySchema),
      enabled: me.isSuccess,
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

  if (me.isPending) {
    return (
      <div className="flex flex-col gap-5">
        <Skeleton className="h-28 w-full" />
        <Skeleton className="h-80 w-full" />
      </div>
    );
  }

  if (me.isError || plans.isError) {
    return (
      <Alert variant="destructive">
        <AlertCircle />
        <AlertTitle>报名与出勤数据暂时不可用</AlertTitle>
        <AlertDescription>{me.error?.message ?? plans.error?.message}</AlertDescription>
      </Alert>
    );
  }

  if (plans.isPending || planQueries.some((query) => query.isPending)) {
    return (
      <div className="flex flex-col gap-5">
        <Skeleton className="h-28 w-full" />
        <Skeleton className="h-80 w-full" />
      </div>
    );
  }

  const queryError = planQueries.find((query) => query.isError)?.error;
  if (queryError) {
    return (
      <Alert variant="destructive">
        <AlertCircle />
        <AlertTitle>进度计划报名与出勤数据暂时不可用</AlertTitle>
        <AlertDescription>{queryError.message}</AlertDescription>
      </Alert>
    );
  }

  const summaries = planQueries.flatMap((query) => (query.data ? [query.data] : []));

  return (
    <MotionReveal className="flex flex-col gap-5">
      {summaries.length ? (
        summaries.map((summary) => (
          <PlanAttendanceSection key={summary.planId} summary={summary} personal={me.data.privilege === 0} />
        ))
      ) : (
        <Card>
          <CardContent className="py-10 text-center text-sm text-muted-foreground">
            暂无可查看的团本进度计划报名率与 WCL 出勤数据。
          </CardContent>
        </Card>
      )}
    </MotionReveal>
  );
}

function PlanAttendanceSection({ summary, personal }: { summary: ProgressPlanAttendanceSummary; personal: boolean }) {
  return (
    <Card id={`attendance-plan-${summary.planId}`} className="scroll-mt-24">
      <CardHeader>
        <CardTitle>{summary.planName}</CardTitle>
        <CardDescription>
          {summary.activityCount} 场活动 · {summary.wclReportCount} 份符合难度的 WCL 报告去重为{" "}
          {summary.wclSessionCount} 场
        </CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-6">
        <div className="grid gap-3 sm:grid-cols-2">
          <SummaryMetric
            title={personal ? "本人报名率" : "总体报名率"}
            value={formatRate(summary.signupRate)}
            detail={
              personal
                ? `报名 ${summary.signupCount}/${summary.eligibleCount} 场 · 请假 ${summary.leaveCount} · 未报名 ${summary.notSignedUpCount}`
                : `${summary.signupCount} / ${summary.eligibleCount} 人次报名 · 请假 ${summary.leaveCount} · 未报名 ${summary.notSignedUpCount}`
            }
          />
          <SummaryMetric
            title={personal ? "本人 WCL 出勤率" : "WCL 总体出勤率"}
            value={formatRate(summary.wclAttendanceRate)}
            detail={
              personal
                ? `出席 ${summary.wclEffectiveAttendanceCount}/${summary.wclExpectedMemberCount} 场 · 替补 ${summary.wclBenchCount} · 缺席 ${summary.wclAbsentCount}`
                : `${summary.wclEffectiveAttendanceCount} / ${summary.wclExpectedMemberCount} 个应到人次 · 替补 ${summary.wclBenchCount} · 缺席 ${summary.wclAbsentCount}`
            }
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
          title="出勤率 · 成员 × 场次"
          description="仅统计与进度计划难度一致的 WCL Boss 战斗；同一场战斗的多份报告合并为一列。"
          memberColumnTitle="成员"
          rateColumn={{
            title: "出勤率",
            render: (member) => (
              <Tooltip>
                <TooltipTrigger asChild>
                  <button
                    type="button"
                    aria-label={`出勤率 ${formatRate(member.attendanceRate)}，${member.attendedCount}/${member.expectedCount} 场出席`}
                    className="cursor-help border-0 bg-transparent p-0 text-base font-semibold leading-tight tabular-nums"
                  >
                    {formatRate(member.attendanceRate)}
                  </button>
                </TooltipTrigger>
                <TooltipContent>
                  出席 {member.attendedCount}/{member.expectedCount} 场 · 替补 {member.benchCount} · 缺席{" "}
                  {member.absentCount}
                </TooltipContent>
              </Tooltip>
            ),
          }}
          members={summary.wclMatrix.members}
          columns={summary.wclMatrix.sessions.map((session, index) => ({
            key: `${session.startedAt}-${index}`,
            title: formatDate(session.startedAt),
            subtitle: `${formatTtzDateTime(session.startedAt, "HH:mm")} · ${session.reportCodes.length} 份`,
            href: session.reportCodes[0]
              ? `https://cn.warcraftlogs.com/reports/${encodeURIComponent(session.reportCodes[0])}`
              : undefined,
            external: true,
          }))}
          getCell={(member, index) => <WclEvidence status={member.sessions[index]} />}
          emptyMessage="尚未同步到符合该进度计划难度的 WCL 报告场次。"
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
  rateColumn,
  members,
  columns,
  getMemberSummary,
  getCell,
  emptyMessage,
}: {
  title: string;
  description: string;
  memberColumnTitle: string;
  rateColumn?: { title: string; render: (member: TMember) => React.ReactNode };
  members: TMember[];
  columns: { key: string; title: string; subtitle: string; href?: string; external?: boolean }[];
  getMemberSummary?: (member: TMember) => string;
  getCell: (member: TMember, index: number) => React.ReactNode;
  emptyMessage: string;
}) {
  return (
    <section className="flex min-w-0 flex-col gap-3">
      <div>
        <h3 className="font-medium">{title}</h3>
        <p className="text-xs text-muted-foreground">{description}</p>
      </div>
      {members.length === 0 || columns.length === 0 ? (
        <p className="rounded-md border p-4 text-sm text-muted-foreground">{emptyMessage}</p>
      ) : (
        <div className="max-w-full overflow-x-auto rounded-md border">
          <table
            className={
              rateColumn
                ? "w-max border-separate border-spacing-0 text-xs"
                : "w-max min-w-full border-separate border-spacing-0 text-sm"
            }
          >
            <thead>
              <tr>
                <th
                  scope="col"
                  className={
                    rateColumn
                      ? "sticky left-0 z-30 w-32 min-w-32 border-b bg-background px-2 py-2 text-center font-medium"
                      : "sticky left-0 z-20 min-w-24 border-b bg-background p-3 text-left font-medium"
                  }
                >
                  {memberColumnTitle}
                </th>
                {rateColumn && (
                  <th
                    scope="col"
                    className="sticky left-32 z-30 w-18 min-w-18 border-b bg-background px-1.5 py-2 text-center font-medium"
                  >
                    {rateColumn.title}
                  </th>
                )}
                {columns.map((column) => (
                  <th
                    scope="col"
                    key={column.key}
                    className={
                      rateColumn
                        ? "w-16 min-w-16 border-b bg-background px-1 py-2 text-center font-medium"
                        : "min-w-20 border-b bg-background p-3 text-center font-medium"
                    }
                  >
                    <div
                      className={
                        rateColumn
                          ? "flex flex-col items-center gap-0.5"
                          : "flex max-w-48 flex-col items-center gap-0.5"
                      }
                    >
                      {column.href ? (
                        <Link
                          href={column.href}
                          target={column.external ? "_blank" : undefined}
                          rel={column.external ? "noreferrer" : undefined}
                          title={`${column.title} · ${column.subtitle}`}
                          className={rateColumn ? "whitespace-nowrap hover:underline" : "line-clamp-2 hover:underline"}
                        >
                          {column.title}
                        </Link>
                      ) : (
                        <span className="line-clamp-2" title={`${column.title} · ${column.subtitle}`}>
                          {column.title}
                        </span>
                      )}
                      <span className="whitespace-nowrap text-[10px] font-normal text-muted-foreground">
                        {column.subtitle}
                      </span>
                    </div>
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {members.map((member) => (
                <tr key={member.member.id} className="hover:bg-muted/40">
                  <th
                    scope="row"
                    className={
                      rateColumn
                        ? "sticky left-0 z-20 w-32 min-w-32 border-b bg-background px-2 py-1.5 text-left font-normal"
                        : "sticky left-0 z-10 min-w-24 border-b bg-background p-3 text-left font-normal"
                    }
                  >
                    {rateColumn ? (
                      <div className="w-28">
                        <UserIdentity user={member.member} className="max-w-full" />
                      </div>
                    ) : (
                      <div className="flex min-w-24 flex-col gap-1">
                        <UserIdentity user={member.member} />
                        <span className="text-xs tabular-nums text-muted-foreground">{getMemberSummary?.(member)}</span>
                      </div>
                    )}
                  </th>
                  {rateColumn && (
                    <td className="sticky left-32 z-20 w-18 min-w-18 border-b bg-background px-1.5 py-1 text-center">
                      {rateColumn.render(member)}
                    </td>
                  )}
                  {columns.map((column, index) => (
                    <td
                      key={column.key}
                      className={
                        rateColumn
                          ? "w-16 min-w-16 border-b px-1 py-1 text-center"
                          : "whitespace-nowrap border-b p-3 text-center"
                      }
                    >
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

function WclEvidence({ status }: { status: "PRESENT" | "BENCH" | "ABSENT" | "UNKNOWN" }) {
  if (status === "BENCH")
    return (
      <Badge variant="secondary" className="px-1.5 py-0 text-[10px]">
        替补
      </Badge>
    );
  if (status === "UNKNOWN")
    return (
      <span className="text-muted-foreground" title="未识别">
        —
      </span>
    );
  const present = status === "PRESENT";
  return (
    <svg
      viewBox="0 0 1024 1024"
      role="img"
      aria-label={present ? "出席" : "缺席"}
      className={`mx-auto size-6 ${present ? "text-green-700 dark:text-green-400" : "text-red-600 dark:text-red-400"}`}
    >
      <path
        fill="currentColor"
        d={
          present
            ? "M864 128 384 608 160 384 0 544 384 928 1024 288z"
            : "m232 80 280 280L792 80l152 152-280 280 280 280-152 152-280-280-280 280L80 792l280-280L80 232z"
        }
      />
    </svg>
  );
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

function formatDate(value: string) {
  return formatTtzDateTime(value, "M/d EEE");
}

function formatRate(value: number | null) {
  return value === null ? "—" : `${(value * 100).toFixed(1)}%`;
}
