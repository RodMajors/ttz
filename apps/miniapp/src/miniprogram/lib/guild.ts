import { localTime } from "./activities";
import { apiRequest } from "./api";
import type {
  CharacterSummary,
  ProgressPlanAttendanceSummary,
  PublicMemberProfile,
  RaidProgressPlan,
} from "./contracts";

export function openMember(id: string) {
  if (/^\d+$/.test(id)) wx.navigateTo({ url: `/pages/member/index?id=${id}` });
}
export function memberTap(event: WechatMiniprogram.TouchEvent) {
  openMember(String(event.currentTarget.dataset.id));
}
export function openGuildPage(event: WechatMiniprogram.TouchEvent) {
  const page = event.currentTarget.dataset.page;
  if (["members", "attendance", "progress", "settings"].includes(page)) wx.navigateTo({ url: `/pages/${page}/index` });
}
export function characterRow(character: PublicMemberProfile["characters"][number]) {
  const spec = character.availableSpecs.find((option) => option.name === character.activeSpecName);
  return {
    id: character.id,
    name: character.name,
    realm: character.realm,
    icon: spec?.iconUrl || character.classIconUrl,
    color: character.classColor || "#d2dbe8",
    initial: character.className.slice(0, 1),
    specialty: [character.activeSpecName, character.className].filter(Boolean).join(" · "),
    itemLevel: character.itemLevel ?? character.averageItemLevel ?? "—",
    isMain: character.isMain,
    isRetired: character.isRetired,
    verified: character.verificationStatus === "VERIFIED",
  };
}
export function characters(rows: (CharacterSummary | PublicMemberProfile["characters"][number])[]) {
  return rows
    .map(characterRow)
    .sort(
      (first, second) =>
        Number(first.isRetired) - Number(second.isRetired) || Number(second.isMain) - Number(first.isMain),
    );
}

export function percent(rate: number | null) {
  return rate === null ? "—" : `${Math.round(rate * 1000) / 10}%`;
}
export function fetchPlans() {
  return apiRequest<RaidProgressPlan[]>("/raid-progress/plans");
}
export function fetchSummary(id: string) {
  return apiRequest<ProgressPlanAttendanceSummary>(`/raid-progress/plans/${id}/attendance-summary`);
}
export function personalStats(summaries: ProgressPlanAttendanceSummary[], userId: string) {
  let signed = 0,
    eligible = 0,
    attended = 0,
    expected = 0,
    bench = 0;
  for (const summary of summaries) {
    const signup = summary.signupMatrix.members.find((row) => row.member.id === userId);
    const reports = summary.wclMatrix.members.find((row) => row.member.id === userId);
    signed += signup?.signupCount ?? 0;
    eligible += signup?.eligibleCount ?? 0;
    attended += reports?.attendedCount ?? 0;
    expected += reports?.expectedCount ?? 0;
    bench += reports?.benchCount ?? 0;
  }
  return {
    signed,
    eligible,
    attended,
    expected,
    bench,
    signupRate: percent(eligible ? signed / eligible : null),
    attendanceRate: percent(expected ? attended / expected : null),
  };
}

export function raidPlan(plan: RaidProgressPlan) {
  const defeated = plan.bosses.filter((boss) => boss.status === "DEFEATED").length;
  const difficulty = plan.difficulty === "MYTHIC" ? "史诗" : plan.difficulty === "HEROIC" ? "英雄" : plan.difficulty;
  return {
    id: plan.id,
    name: plan.name,
    difficulty,
    season: plan.season,
    raid: plan.raidName,
    art: plan.raidBackground,
    active: plan.status === "ACTIVE",
    defeated,
    total: plan.bosses.length,
    percent: plan.bosses.length ? (defeated / plan.bosses.length) * 100 : 0,
    bosses: plan.bosses.map((boss) => ({
      id: boss.id,
      name: boss.name,
      icon: boss.icon,
      label: boss.status === "DEFEATED" ? "已击杀" : boss.status === "PROGRESSING" ? "开荒中" : "未开始",
      attempts: boss.attemptCount,
      done: boss.status === "DEFEATED",
      detail: boss.firstKillAt
        ? `首杀 · ${localTime(boss.firstKillAt).label}`
        : boss.bestPercent != null
          ? `最佳剩余 ${boss.bestPercent.toFixed(2)}%`
          : "",
    })),
  };
}
