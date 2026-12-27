"use client";

import { useQueries, useQuery } from "@tanstack/react-query";
import type { ColumnDef } from "@tanstack/react-table";
import {
  type ActivityListItem,
  activityListSchema,
  announcementListSchema,
  authUserSchema,
  guildGroupListSchema,
  memberListSchema,
  progressPlanAttendanceSummarySchema,
  raidProgressPlanListSchema,
} from "@ttz/contracts";
import { formatTtzDateTime } from "@ttz/time";
import { Bell, CalendarDays, CheckCircle2, CircleAlert, Clock3, Users } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { DataTable } from "@/components/data-table";
import { EpicProgressTimeline } from "@/components/epic-progress-timeline";
import { GameIcon } from "@/components/game-icon";
import { MotionReveal } from "@/components/motion-reveal";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import {
  Card,
  CardAction,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { apiRequest } from "@/lib/api-client";
import { MemberDirectory } from "../_components/member-table";

export function DashboardOverview() {
  const router = useRouter();
  const me = useQuery({
    queryKey: ["auth", "me"],
    queryFn: () => apiRequest("/auth/me", authUserSchema),
  });
  const activities = useQuery({
    queryKey: ["activities", "dashboard"],
    queryFn: () => apiRequest("/activities?page=1&pageSize=10", activityListSchema),
  });
  const plans = useQuery({
    queryKey: ["raid-progress", "plans"],
    queryFn: () => apiRequest("/raid-progress/plans", raidProgressPlanListSchema),
  });
  const planAttendance = useQueries({
    queries: (plans.data ?? []).map((plan) => ({
      queryKey: ["attendance", "progress-plan", plan.id, me.data?.id, me.data?.privilege],
      queryFn: () =>
        apiRequest(`/raid-progress/plans/${plan.id}/attendance-summary`, progressPlanAttendanceSummarySchema),
      enabled: me.isSuccess,
      staleTime: 60_000,
    })),
  });
  const members = useQuery({
    queryKey: ["members", "dashboard"],
    queryFn: () => apiRequest("/members?page=1&pageSize=100", memberListSchema),
  });
  const groups = useQuery({
    queryKey: ["guild-groups"],
    queryFn: () => apiRequest("/guild-groups", guildGroupListSchema),
  });
  const announcements = useQuery({
    queryKey: ["announcements"],
    queryFn: () => apiRequest("/announcements", announcementListSchema),
  });
  const queries = [activities, members, announcements, groups, me, plans];
  if (queries.some((query) => query.isPending))
    return (
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <Skeleton className="h-32" />
        <Skeleton className="h-32" />
        <Skeleton className="h-32" />
        <Skeleton className="h-32" />
      </div>
    );
  if (me.isError)
    return (
      <Alert variant="destructive">
        <CircleAlert />
        <AlertTitle>工作台数据暂时不可用</AlertTitle>
        <AlertDescription>{me.error.message}</AlertDescription>
      </Alert>
    );
  const error = queries.find((query) => query.isError)?.error;
  if (error || !activities.data || !members.data || !announcements.data || !groups.data || !me.data || !plans.data)
    return (
      <Alert variant="destructive">
        <CircleAlert />
        <AlertTitle>工作台数据暂时不可用</AlertTitle>
        <AlertDescription>{error?.message ?? "请稍后重试"}</AlertDescription>
      </Alert>
    );
  const upcoming = activities.data.items
    .filter((activity) => activity.status === "PUBLISHED" && new Date(activity.beginAt) > new Date())
    .sort((a, b) => new Date(a.beginAt).getTime() - new Date(b.beginAt).getTime())
    .slice(0, 5);
  const upcomingColumns: ColumnDef<ActivityListItem>[] = [
    {
      accessorKey: "name",
      header: "活动",
      cell: ({ row }) => (
        <div className="min-w-36">
          <p className="font-medium">{row.original.name}</p>
          <p className="text-xs text-muted-foreground">{row.original.typeName}</p>
        </div>
      ),
    },
    {
      id: "raid",
      accessorFn: (activity) => activity.raidName ?? activity.dungeonName ?? "",
      header: "副本",
      cell: ({ row }) => {
        const activity = row.original;
        const name = activity.raidName ?? activity.dungeonName;
        return name ? (
          <span className="flex items-center gap-2 whitespace-nowrap">
            <GameIcon
              src={activity.raidIcon ?? activity.dungeonIcon}
              alt=""
              className="size-6 shrink-0 object-contain"
            />
            {name}
            {activity.keyLevel === null ? "" : ` · +${activity.keyLevel}`}
          </span>
        ) : (
          "—"
        );
      },
    },
    {
      accessorKey: "beginAt",
      header: "开始时间",
      cell: ({ row }) => formatDate(row.original.beginAt),
    },
    {
      id: "signup",
      accessorFn: (activity) => activity.confirmedCount,
      header: "报名情况",
      cell: ({ row }) => (
        <div className="flex flex-wrap items-center gap-2">
          <Badge variant="secondary">
            {row.original.confirmedCount}/{row.original.maxPlayers ?? "不限"}
          </Badge>
          <Badge variant={row.original.mySignupStatus === "CONFIRMED" ? "default" : "outline"}>
            {row.original.mySignupStatus
              ? signupLabel(row.original.mySignupStatus)
              : row.original.isSignupOpen
                ? "未报名"
                : "已截止"}
          </Badge>
        </div>
      ),
    },
  ];
  const pendingSignups = activities.data.items.filter((activity) => activity.mySignupStatus === "PENDING").length;
  const needsSignup = upcoming.filter((activity) => activity.isSignupOpen && !activity.mySignupStatus).length;
  const planSummaries = planAttendance.flatMap((query) => (query.data ? [query.data] : []));
  const mySignupStats = planSummaries.reduce(
    (total, plan) => {
      const member = plan.signupMatrix.members.find((row) => row.member.id === me.data.id);
      return {
        signed: total.signed + (member?.signupCount ?? 0),
        eligible: total.eligible + (member?.eligibleCount ?? 0),
      };
    },
    { signed: 0, eligible: 0 },
  );
  const myWclStats = planSummaries.reduce(
    (total, plan) => {
      const member = plan.wclMatrix.members.find((row) => row.member.id === me.data.id);
      return {
        attended: total.attended + (member?.attendedCount ?? 0),
        expected: total.expected + (member?.expectedCount ?? 0),
        bench: total.bench + (member?.benchCount ?? 0),
      };
    },
    { attended: 0, expected: 0, bench: 0 },
  );
  return (
    <div className="@container/main flex flex-col gap-5 md:gap-6">
      <MotionReveal>
        <p className="text-xs font-bold tracking-[0.18em] text-muted-foreground">{"TTZ // THE TWILIGHT ZONE"}</p>
        <h1 className="mt-1 text-3xl font-semibold tracking-tight">TTZ 公会工作台</h1>
        <p className="text-sm text-muted-foreground">活动、报名、名单和出勤的实时概览。</p>
      </MotionReveal>
      <MotionReveal delay={0.05}>
        <EpicProgressTimeline />
      </MotionReveal>
      <MotionReveal
        delay={0.1}
        className="grid grid-cols-1 gap-4 *:data-[slot=card]:bg-linear-to-t *:data-[slot=card]:from-primary/5 *:data-[slot=card]:to-card *:data-[slot=card]:shadow-xs @xl/main:grid-cols-2 @5xl/main:grid-cols-4 dark:*:data-[slot=card]:bg-card"
      >
        <Metric icon={CalendarDays} label="近期活动" value={String(upcoming.length)} note="未来已发布活动" />
        <Metric
          icon={Clock3}
          label="待确认报名"
          value={String(pendingSignups)}
          note={`另有 ${needsSignup} 场尚未报名`}
        />
        <Metric
          icon={CheckCircle2}
          label="我的 WCL 出勤率"
          value={myWclStats.expected ? `${((myWclStats.attended / myWclStats.expected) * 100).toFixed(1)}%` : "—"}
          note={`${myWclStats.attended}/${myWclStats.expected} 场出席 · 替补 ${myWclStats.bench}`}
        />
        <Metric icon={Users} label="当前成员" value={String(members.data.pagination.total)} note="已审核且启用" />
      </MotionReveal>
      <MotionReveal delay={0.14} className="grid gap-5 @5xl/main:grid-cols-[1.2fr_0.8fr]">
        <Card>
          <CardHeader>
            <CardTitle>近期活动</CardTitle>
          </CardHeader>
          <CardContent>
            {upcoming.length ? (
              <DataTable
                columns={upcomingColumns}
                data={upcoming}
                getRowId={(activity) => activity.id}
                getRowClassName={() => "cursor-pointer"}
                onRowClick={(activity) => router.push(`/dashboard/activities/${activity.id}`)}
                bordered={false}
              />
            ) : (
              <p className="text-sm text-muted-foreground">暂无近期活动。</p>
            )}
          </CardContent>
        </Card>
        <Card>
          <CardHeader>
            <CardTitle>本人报名与 WCL 出勤</CardTitle>
            <CardDescription>
              {planAttendance.some((query) => query.isError)
                ? "报名率与 WCL 出勤统计暂时不可用。"
                : `报名 ${mySignupStats.signed}/${mySignupStats.eligible} 场 · WCL 出席 ${myWclStats.attended}/${myWclStats.expected} 场（替补 ${myWclStats.bench}）`}
            </CardDescription>
          </CardHeader>
          <CardContent className="flex flex-col gap-2">
            {plans.data.map((plan, index) => {
              const summary = planAttendance[index]?.data;
              const signup = summary?.signupMatrix.members.find((row) => row.member.id === me.data.id);
              const wcl = summary?.wclMatrix.members.find((row) => row.member.id === me.data.id);
              return (
                <Link
                  key={plan.id}
                  href={`/dashboard/attendance#attendance-plan-${plan.id}`}
                  className="flex flex-wrap items-center justify-between gap-2 rounded-lg border p-3 transition-colors hover:bg-muted"
                >
                  <span className="flex min-w-0 items-center gap-2 text-sm font-medium">
                    <GameIcon
                      src={summary?.raidIcon ?? plan.raidIcon}
                      alt=""
                      className="size-6 shrink-0 object-contain"
                    />
                    <span className="truncate">{plan.name}</span>
                  </span>
                  <span className="flex flex-wrap gap-x-3 text-xs tabular-nums text-muted-foreground">
                    <span>
                      报名 {signup ? formatPercent(signup.signupRate) : "—"} ({signup?.signupCount ?? 0}/
                      {signup?.eligibleCount ?? 0})
                    </span>
                    <span>
                      WCL {wcl ? formatPercent(wcl.attendanceRate) : "—"} ({wcl?.attendedCount ?? 0}/
                      {wcl?.expectedCount ?? 0})
                    </span>
                  </span>
                </Link>
              );
            })}
            {plans.data.length === 0 ? <p className="text-sm text-muted-foreground">暂无关联团本进度的统计。</p> : null}
          </CardContent>
        </Card>
      </MotionReveal>
      {announcements.data.length > 0 && (
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <Bell />
              公告
            </CardTitle>
          </CardHeader>
          <CardContent className="grid gap-3 md:grid-cols-2">
            {announcements.data.slice(0, 4).map((announcement) => (
              <div key={announcement.id} className="rounded-lg border p-4">
                <div className="flex items-center gap-2">
                  {announcement.isPinned ? <Badge>置顶</Badge> : null}
                  <p className="font-medium">{announcement.title}</p>
                </div>
                <p className="mt-2 line-clamp-3 whitespace-pre-wrap text-sm text-muted-foreground">
                  {announcement.content}
                </p>
              </div>
            ))}
          </CardContent>
        </Card>
      )}
      <MotionReveal delay={0.18}>
        <MemberDirectory
          members={members.data.items}
          groups={groups.data}
          title="公会成员"
          description={`已审核认证的成员 · 共 ${members.data.pagination.total} 人`}
          emptyDescription="暂无已审核成员。"
          currentUserId={me.data.id}
          showPrivilegeFilter={me.data.privilege >= 1}
        />
      </MotionReveal>
    </div>
  );
}
function formatPercent(value: number | null) {
  return value === null ? "—" : `${(value * 100).toFixed(1)}%`;
}
function Metric({
  icon: Icon,
  label,
  value,
  note,
}: {
  icon: typeof CalendarDays;
  label: string;
  value: string;
  note: string;
}) {
  return (
    <Card className="@container/card">
      <CardHeader>
        <CardDescription>{label}</CardDescription>
        <CardTitle className="text-2xl font-semibold tabular-nums @[250px]/card:text-3xl">{value}</CardTitle>
        <CardAction>
          <Badge variant="outline">
            <Icon />
          </Badge>
        </CardAction>
      </CardHeader>
      <CardFooter className="flex-col items-start gap-1.5 text-sm">
        <div className="font-medium">{note}</div>
        <div className="text-muted-foreground">数据来自当前工作台</div>
      </CardFooter>
    </Card>
  );
}
function formatDate(value: string) {
  return formatTtzDateTime(value, "M月d日 EEEE HH:mm");
}
function signupLabel(status: string) {
  return (
    {
      PENDING: "待确认",
      CONFIRMED: "已确认",
      BENCH: "替补",
      CANCELLED: "已取消",
      REJECTED: "已拒绝",
    }[status] ?? status
  );
}
