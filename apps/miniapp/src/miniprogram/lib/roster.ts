import { localTime, signupLabel, stageLabel } from "./activities";
import type { ActivityDetail, ActivitySignup, PublicMemberSummary, SignupDecisionInput } from "./contracts";

const roleNames = {
  MELEE: "近战输出",
  RANGED: "远程输出",
  HEALER: "治疗",
  TANK: "坦克",
  UNKNOWN: "职责未定",
  LEAVE: "请假",
  MISSING: "未报名",
};
const statusNames = {
  PENDING: "待确认",
  MISSING: "未报名",
  CONFIRMED: "已确认",
  BENCH: "替补",
  LEAVE: "请假",
  REJECTED: "已拒绝",
};
type RowStatus = keyof typeof statusNames;
type Role = keyof typeof roleNames;
type Decision = SignupDecisionInput["action"];
const decisions: Record<Decision, string> = {
  CONFIRM: "确认出战",
  SET_SUBSTITUTE: "调整为替补",
  REOPEN: "撤销安排",
  REJECT: "拒绝报名",
};

function actions(signup: ActivitySignup | undefined, canDecide: boolean) {
  const result: Decision[] = [];
  if (signup && canDecide && signup.signupIntent !== "LEAVE") {
    if (signup.status === "PENDING" || signup.status === "BENCH") result.push("CONFIRM");
    if (signup.status === "PENDING" || signup.status === "CONFIRMED") result.push("SET_SUBSTITUTE");
    if (signup.status === "CONFIRMED" || (signup.status === "BENCH" && signup.signupIntent === "SIGNUP"))
      result.push("REOPEN");
    if (signup.status === "PENDING" || signup.status === "BENCH") result.push("REJECT");
  }
  return result.map((action) => ({ action, label: decisions[action] }));
}

function tile(member: PublicMemberSummary, signup: ActivitySignup | undefined, me: string, canDecide: boolean) {
  const status: RowStatus = signup && signup.status !== "CANCELLED" ? signup.status : "MISSING";
  const character = signup?.character;
  const hero = character ?? member.mainCharacter;
  const spec = character?.availableSpecs.find((option) => option.id === signup?.preferredSpecId);
  const role: Role =
    status === "MISSING" || status === "LEAVE" ? status : (spec?.role ?? signup?.preferredRole ?? "UNKNOWN");
  const name = hero?.name || member.name;
  const specName = spec?.name || hero?.activeSpecName || hero?.className || "";
  const color = hero?.classColor || "#9bb4d0";
  return {
    userId: member.id,
    memberName: member.name,
    me: member.id === me,
    name,
    initial: name.slice(0, 1),
    role,
    status,
    roleLabel: roleNames[role],
    label: statusNames[status],
    signupId: signup?.id || "",
    orderIndex: signup?.orderIndex ?? 0,
    image: spec?.iconUrl || hero?.classIconUrl || member.avatar,
    color,
    specName,
    className: hero?.className || "",
    realm: hero?.realm || "",
    level: hero?.itemLevel ?? hero?.averageItemLevel ?? "—",
    note: signup?.leaveReason || signup?.note || "",
    reason: signup?.decisionReason || "",
    time: signup ? localTime(signup.signedUpAt).label : "",
    actions: actions(signup, canDecide),
  };
}
export type Tile = ReturnType<typeof tile>;

export function roster(activity: ActivityDetail, me: string) {
  const canDecide =
    activity.canManage &&
    !activity.rosterLockedAt &&
    activity.status === "PUBLISHED" &&
    activity.lifecycleStatus !== "COMPLETED" &&
    Date.parse(activity.endAt) > Date.now();
  const signed = new Map(
    activity.signups.filter((signup) => signup.status !== "CANCELLED").map((signup) => [signup.userId, signup]),
  );
  const members = new Map(activity.signupTargetMembers.map((member) => [member.id, member]));
  for (const signup of signed.values()) if (!members.has(signup.userId)) members.set(signup.userId, signup.member);
  const entries = [...members.values()].map((member) => tile(member, signed.get(member.id), me, canDecide));
  const filters = (Object.keys(statusNames) as RowStatus[]).map((status) => ({
    key: status,
    label: statusNames[status],
    count: entries.filter((row) => row.status === status).length,
  }));
  return { entries, filters, canDecide };
}

export function sections(entries: Tile[], filter: string) {
  return (Object.keys(roleNames) as Role[])
    .map((role) => ({
      key: role,
      title: roleNames[role],
      rows: entries.filter((entry) => entry.role === role && (!filter || entry.status === filter)),
    }))
    .filter((section) => section.rows.length);
}

export function detailHeader(activity: ActivityDetail) {
  const { raid, mythicPlus, mySignup } = activity;
  const status = mySignup?.status === "CANCELLED" ? null : mySignup?.status;
  const start = localTime(activity.beginAt);
  const editable = activity.canChangeMySignup || activity.canSignup;
  const location =
    raid?.raidName || (mythicPlus ? `${mythicPlus.dungeonName} +${mythicPlus.keyLevel}` : activity.typeName);
  return {
    name: activity.name,
    description: activity.description,
    stage: stageLabel(activity.lifecycleStatus),
    date: `${start.weekday}　${start.month}月${start.day}日　${start.time}`,
    teamUp: localTime(activity.teamUpAt).label,
    deadline: activity.signupDeadline ? localTime(activity.signupDeadline).label : "未设置",
    creatorId: activity.creator.id,
    creatorName: activity.creator.name,
    location,
    cover: raid?.raidBackground || mythicPlus?.dungeonBackground,
    expansion: raid ? [raid.expansionName, raid.expansionNameEn].filter(Boolean).join(" ") : activity.typeName,
    line: raid
      ? [
          raid.seasonName,
          raid.difficulty === "MYTHIC" ? "史诗" : raid.difficulty === "HEROIC" ? "英雄" : "",
          activity.typeName,
        ]
          .filter(Boolean)
          .join(" · ")
      : "",
    targetCount: raid?.targets.length ?? 0,
    hasRaid: !!raid,
    locked: !!activity.rosterLockedAt,
    mine: signupLabel(status ?? null) || "未报名",
    reason: status === "REJECTED" ? mySignup?.decisionReason : null,
    editable,
    canCancel: editable && !!status && status !== "REJECTED",
    button: editable
      ? activity.canSignup
        ? status === "REJECTED"
          ? "重新报名"
          : "我要报名"
        : "修改报名"
      : activity.rosterLockedAt
        ? "名单已锁定"
        : activity.status === "DRAFT"
          ? "尚未发布"
          : activity.status === "CANCELLED"
            ? "活动已取消"
            : activity.lifecycleStatus === "COMPLETED"
              ? "活动已结束"
              : status === "CONFIRMED"
                ? "已确认出战"
                : "报名已截止",
  };
}
