import type { ActivityList, ActivitySummary } from "./contracts";

const stages = {
  DRAFT: "草稿",
  SIGNUP_OPEN: "报名中",
  PREPARATION: "待集合",
  GATHERING: "集合中",
  IN_PROGRESS: "进行中",
  COMPLETED: "已结束",
  CANCELLED: "已取消",
};
const decisions = {
  PENDING: "待确认",
  CONFIRMED: "已确认",
  BENCH: "替补",
  CANCELLED: "已取消",
  REJECTED: "已拒绝",
  LEAVE: "请假",
};
export function signupLabel(status: string | null) {
  return status ? decisions[status as keyof typeof decisions] || "" : "";
}
export function stageLabel(status: string) {
  return stages[status as keyof typeof stages] || "活动";
}
export type Activity = ActivitySummary;
export type Schedule = ActivityList;
export function localTime(value: string) {
  const date = new Date(Date.parse(value) + 8 * 3600000);
  const digits = (number: number) => String(number).padStart(2, "0");
  const month = digits(date.getUTCMonth() + 1);
  const day = digits(date.getUTCDate());
  const time = `${digits(date.getUTCHours())}:${digits(date.getUTCMinutes())}`;
  const weekday = `周${"日一二三四五六"[date.getUTCDay()]}`;
  return { month, day, time, weekday, label: `${month}月${day}日 ${weekday} ${time}` };
}
export function activityRow(activity: Activity) {
  return {
    id: activity.id,
    name: activity.name,
    typeName: activity.typeName,
    creator: { id: activity.creator.id, name: activity.creator.name },
    isSignupOpen: activity.isSignupOpen,
    mySignupStatus: activity.mySignupStatus,
    signupCount: activity.signupCount,
    hasRaid: !!activity.raidName,
    icon: activity.raidIcon || activity.dungeonIcon,
    location:
      activity.raidName || (activity.dungeonName ? `${activity.dungeonName} +${activity.keyLevel}` : activity.typeName),
    ...localTime(activity.beginAt),
    teamUp: localTime(activity.teamUpAt).time,
    stage: stageLabel(activity.lifecycleStatus),
    signup: signupLabel(activity.mySignupStatus),
  };
}

export function openActivity(event: WechatMiniprogram.TouchEvent) {
  const id = event.currentTarget.dataset.id;
  if (id) wx.navigateTo({ url: `/pages/activity-detail/index?id=${encodeURIComponent(id)}` });
}

let scheduleVersion = 0;
export function activityChanged() {
  scheduleVersion++;
}
export function scheduleRevision() {
  return scheduleVersion;
}
