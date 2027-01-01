import { localTime } from "../../lib/activities";
import { requireMember, showError } from "../../lib/auth";
import type { ProgressPlanAttendanceSummary } from "../../lib/contracts";
import { fetchPlans, fetchSummary, memberTap, percent, personalStats } from "../../lib/guild";

function formatSummary(summary: ProgressPlanAttendanceSummary, userId: string, admin: boolean) {
  const stats = personalStats([summary], userId);
  const wcl = summary.wclMatrix.members.find((row) => row.member.id === userId);
  const signup = summary.signupMatrix.members.find((row) => row.member.id === userId);
  const history = summary.wclMatrix.sessions
    .flatMap((session, index) => {
      const status = wcl?.sessions[index];
      return status
        ? [
            {
              id: session.startedAt,
              label: localTime(session.startedAt).label,
              status: { PRESENT: "出席", BENCH: "替补", ABSENT: "缺席", UNKNOWN: "未记录" }[status],
            },
          ]
        : [];
    })
    .reverse();
  const activities = summary.signupMatrix.activities
    .flatMap((activity, index) => {
      const status = signup?.activities[index];
      return status
        ? [
            {
              id: activity.activityId,
              label: activity.activityName,
              date: localTime(activity.beginAt).label,
              status: { SIGNUP: "已报名", SUBSTITUTE: "替补", LEAVE: "请假", NOT_SIGNED_UP: "未报名" }[status],
            },
          ]
        : [];
    })
    .reverse();
  const members = admin
    ? summary.wclMatrix.members.map((row) => ({
        id: row.member.id,
        name: row.member.name,
        attended: row.attendedCount,
        expected: row.expectedCount,
        bench: row.benchCount,
        rate: percent(row.attendanceRate),
      }))
    : [];
  return { stats, history, activities, members };
}
Page({
  data: {
    plans: [] as { id: string; name: string }[],
    index: 0,
    tab: 0,
    tabs: ["我的出勤", "我的报名"],
    loading: true,
    error: "",
    summary: null as ReturnType<typeof formatSummary> | null,
  },
  onLoad(options: Record<string, string | undefined>) {
    void this.load(options.id);
  },
  async load(id?: string) {
    this.setData({ loading: true, error: "", summary: null });
    try {
      const user = await requireMember();
      if (!user) return;
      const plans = this.data.plans.length
        ? this.data.plans
        : (await fetchPlans()).map((plan) => ({ id: plan.id, name: plan.name }));
      const index = Math.max(
        0,
        plans.findIndex((plan) => plan.id === id),
      );
      this.setData({
        plans,
        index,
        tabs: user.privilege >= 1 ? ["我的出勤", "我的报名", "成员出勤"] : ["我的出勤", "我的报名"],
      });
      if (!plans.length) return;
      const summary = await fetchSummary(plans[index].id);
      this.setData({ summary: formatSummary(summary, user.id, user.privilege >= 1) });
    } catch (error) {
      this.setData({ error: showError(error, "出勤暂不可用") });
    } finally {
      this.setData({ loading: false });
    }
  },
  choose(event: WechatMiniprogram.PickerChange) {
    void this.load(this.data.plans[Number(event.detail.value)].id);
  },
  retry() {
    void this.load(this.data.plans[this.data.index]?.id);
  },
  select(event: WechatMiniprogram.TouchEvent) {
    this.setData({ tab: Number(event.currentTarget.dataset.index) });
  },
  memberTap,
});
