import { activityChanged } from "../../lib/activities";
import { apiRequest } from "../../lib/api";

import { requireMember } from "../../lib/auth";

const typeValues = ["raid_progress", "raid_farm", "mythic_plus_push", "mythic_plus_vault", "casual"];
type RaidBoss = {
  id: string;
  name: string;
  icon: string | null;
  wclId: number;
  orderIndex: number;
  excludeFromProgress?: boolean;
};
type Raid = { id: string; name: string; bosses: RaidBoss[] };
type ProgressPlan = {
  id: string;
  raidId: string;
  name: string;
  difficulty: string;
  bosses: RaidBoss[];
};
type BossStrategies = {
  bossId: string;
  strategies: { id: string; name: string; isDefault: boolean }[];
};
type SelectableBoss = RaidBoss & {
  selected?: boolean;
  strategyLabels: string[];
  strategyIds: string[];
  strategyIndex: number;
};

Page({
  data: {
    typeLabels: ["团本开荒", "团本 Farm", "大秘境冲层", "大秘境低保", "休闲活动"],
    selectedType: 0,
    allowed: false,
    ready: false,
    advanced: false,
    dungeons: [] as { id: string; name: string }[],
    dungeonIndex: 0,
    difficultyIndex: 0,
    difficulties: ["史诗", "英雄", "未指定"],
    raids: [] as Raid[],
    plans: [] as ProgressPlan[],
    raidOptions: ["请选择团本"],
    planOptions: ["不使用进度计划"],
    selectedRaidIndex: 0,
    selectedPlanIndex: 0,
    selectedRaidId: "",
    selectedPlanId: "",
    availableBosses: [] as SelectableBoss[],
    selectedBosses: [] as string[],
    strategyByBoss: {} as Record<string, string | null>,
    beginDate: dateOffset(1),
    beginTime: "21:00",
    deadlineDate: dateOffset(1),
    deadlineTime: "20:00",
    teamUpDate: dateOffset(1),
    teamUpTime: "20:40",
    followsBeginDeadline: true,
    followsBeginTeamUp: true,
    hasRosterGuidance: false,
    submitting: false,
    error: "",
  },
  async onShow() {
    try {
      if (!(await requireMember())) return;
      this.setData({ allowed: true });
      if (this.data.ready) return;
      this.setData({ error: "" });
      const [raids, plans, dungeons] = await Promise.all([
        apiRequest<Raid[]>("/raid-progress/catalog"),
        apiRequest<ProgressPlan[]>("/raid-progress/plans"),
        apiRequest<{ id: string; name: string }[]>("/activities/mythic-plus/dungeons"),
      ]);
      this.setData({
        raids,
        plans,
        dungeons,
        ready: true,
        error: "",
        raidOptions: ["请选择团本", ...raids.map((raid) => raid.name)],
        planOptions: ["不使用进度计划", ...plans.map((plan) => plan.name)],
      });
    } catch (error) {
      this.setData({
        allowed: false,
        ready: false,
        error: error instanceof Error ? error.message : "团本目录加载失败",
      });
    }
  },
  toggleAdvanced() {
    this.setData({ advanced: !this.data.advanced });
  },
  selectDungeon(event: WechatMiniprogram.PickerChange) {
    this.setData({ dungeonIndex: Number(event.detail.value) });
  },
  selectDifficulty(event: WechatMiniprogram.PickerChange) {
    this.setData({ difficultyIndex: Number(event.detail.value) });
  },
  selectType(event: WechatMiniprogram.PickerChange) {
    this.setData({
      selectedType: Number(event.detail.value),
      selectedRaidId: "",
      selectedPlanId: "",
      selectedBosses: [],
      strategyByBoss: {},
      availableBosses: [],
      selectedRaidIndex: 0,
      selectedPlanIndex: 0,
    });
  },
  async selectPlan(event: WechatMiniprogram.PickerChange) {
    const index = Number(event.detail.value);
    const plan = index > 0 ? this.data.plans[index - 1] : undefined;
    const raidIndex = plan ? this.data.raids.findIndex((raid) => raid.id === plan.raidId) : -1;
    const raid = raidIndex >= 0 ? this.data.raids[raidIndex] : undefined;
    this.setData({
      selectedPlanIndex: index,
      selectedPlanId: plan?.id ?? "",
      selectedRaidIndex: raid ? raidIndex + 1 : 0,
      selectedRaidId: raid?.id ?? "",
      availableBosses: [],
      selectedBosses: [],
      strategyByBoss: {},
    });
    if (raid) await this.loadBosses(raid, plan?.bosses);
  },
  async selectRaid(event: WechatMiniprogram.PickerChange) {
    const index = Number(event.detail.value);
    const raid = index > 0 ? this.data.raids[index - 1] : undefined;
    this.setData({
      selectedRaidIndex: index,
      selectedRaidId: raid?.id ?? "",
      availableBosses: [],
      selectedBosses: [],
      strategyByBoss: {},
    });
    if (raid) await this.loadBosses(raid);
  },
  async loadBosses(raid: Raid, includedBosses?: RaidBoss[]) {
    try {
      const strategies = await apiRequest<BossStrategies[]>(`/tactics/raids/${raid.id}/strategies`);
      if (this.data.selectedRaidId !== raid.id) return;
      const selectableBosses = (includedBosses ?? raid.bosses.filter((boss) => !boss.excludeFromProgress)).map(
        (boss) => {
          const options = strategies.find((entry) => entry.bossId === boss.id)?.strategies ?? [];
          return {
            ...boss,
            strategyLabels: ["无需战术", ...options.map((option) => option.name)],
            strategyIds: options.map((option) => option.id),
            strategyIndex: options.findIndex((option) => option.isDefault) + 1,
          };
        },
      );
      this.setData({
        availableBosses: selectableBosses,
        strategyByBoss: Object.fromEntries(
          selectableBosses.map((boss) => [boss.id, boss.strategyIds[boss.strategyIndex - 1] ?? null]),
        ),
        error: "",
      });
    } catch (error) {
      if (this.data.selectedRaidId !== raid.id) return;
      this.setData({
        availableBosses: (includedBosses ?? raid.bosses.filter((boss) => !boss.excludeFromProgress)).map((boss) => ({
          ...boss,
          strategyLabels: ["无需战术"],
          strategyIds: [],
          strategyIndex: 0,
        })),
        error: error instanceof Error ? `战术方案加载失败：${error.message}` : "战术方案加载失败",
      });
    }
  },
  selectStrategy(event: WechatMiniprogram.CustomEvent) {
    const bossId = String(event.currentTarget.dataset.bossId);
    const strategyIndex = Number(event.detail.value);
    const boss = this.data.availableBosses.find((item) => item.id === bossId);
    if (!boss) return;
    const strategyByBoss = {
      ...this.data.strategyByBoss,
      [bossId]: strategyIndex > 0 ? (boss.strategyIds[strategyIndex - 1] ?? null) : null,
    };
    this.setData({
      strategyByBoss,
      availableBosses: this.data.availableBosses.map((item) =>
        item.id === bossId ? { ...item, strategyIndex } : item,
      ),
    });
  },
  toggleBoss(event: WechatMiniprogram.TouchEvent) {
    const id = String(event.currentTarget.dataset.id);
    const selectedBosses = this.data.availableBosses
      .filter((boss) => (boss.id === id ? !boss.selected : boss.selected))
      .map((boss) => boss.id);
    this.setData({
      selectedBosses,
      availableBosses: this.data.availableBosses.map((boss) => ({
        ...boss,
        selected: selectedBosses.includes(boss.id),
      })),
    });
  },
  selectBeginDate(event: WechatMiniprogram.PickerChange) {
    const beginDate = String(event.detail.value);
    const changes: Record<string, string> = { beginDate };
    if (this.data.followsBeginDeadline) {
      const deadline = shiftLocalDateTime(beginDate, this.data.beginTime, -60);
      changes.deadlineDate = deadline.date;
      changes.deadlineTime = deadline.time;
    }
    if (this.data.followsBeginTeamUp) {
      const teamUp = shiftLocalDateTime(beginDate, this.data.beginTime, -20);
      changes.teamUpDate = teamUp.date;
      changes.teamUpTime = teamUp.time;
    }
    this.setData(changes);
  },
  selectBeginTime(event: WechatMiniprogram.PickerChange) {
    const beginTime = String(event.detail.value);
    const changes: Record<string, string> = { beginTime };
    if (this.data.followsBeginDeadline) {
      const deadline = shiftLocalDateTime(this.data.beginDate, beginTime, -60);
      changes.deadlineDate = deadline.date;
      changes.deadlineTime = deadline.time;
    }
    if (this.data.followsBeginTeamUp) {
      const teamUp = shiftLocalDateTime(this.data.beginDate, beginTime, -20);
      changes.teamUpDate = teamUp.date;
      changes.teamUpTime = teamUp.time;
    }
    this.setData(changes);
  },
  selectDeadlineDate(event: WechatMiniprogram.PickerChange) {
    this.setData({
      deadlineDate: String(event.detail.value),
      followsBeginDeadline: false,
    });
  },
  selectDeadlineTime(event: WechatMiniprogram.PickerChange) {
    this.setData({
      deadlineTime: String(event.detail.value),
      followsBeginDeadline: false,
    });
  },
  selectTeamUpDate(event: WechatMiniprogram.PickerChange) {
    this.setData({
      teamUpDate: String(event.detail.value),
      followsBeginTeamUp: false,
    });
  },
  selectTeamUpTime(event: WechatMiniprogram.PickerChange) {
    this.setData({
      teamUpTime: String(event.detail.value),
      followsBeginTeamUp: false,
    });
  },
  toggleRosterGuidance() {
    this.setData({ hasRosterGuidance: !this.data.hasRosterGuidance });
  },
  async submit(event: WechatMiniprogram.CustomEvent) {
    const value = event.detail.value as {
      name: string;
      keyLevel: string;
      maxPlayers: string;
      tankSlots: string;
      healerSlots: string;
      meleeSlots: string;
      rangedSlots: string;
      durationMinutes: string;
      description: string;
      passphrase: string;
    };
    if (this.data.submitting) return;
    const dungeon = this.data.dungeons[this.data.dungeonIndex];
    const mythic = this.data.selectedType === 2 || this.data.selectedType === 3;
    if (!value.name || value.name.trim().length < 2) {
      this.setData({ error: "活动名称至少需要两个字" });
      return;
    }
    if (this.data.selectedType < 2 && !this.data.selectedBosses.length) {
      this.setData({ error: "请选择团本或计划，再勾选目标首领" });
      return;
    }
    if (mythic && (!dungeon || !Number(value.keyLevel))) {
      this.setData({ error: "请选择地下城和层数" });
      return;
    }
    this.setData({ submitting: true, error: "" });
    try {
      const activity = await apiRequest<{ id: string }>("/activities", {
        method: "POST",
        data: {
          name: value.name,
          type: typeValues[this.data.selectedType],
          description: value.description || undefined,
          passphrase: value.passphrase || null,
          beginAt: localDateTime(this.data.beginDate, this.data.beginTime),
          signupDeadline: localDateTime(this.data.deadlineDate, this.data.deadlineTime),
          teamUpAt: localDateTime(this.data.teamUpDate, this.data.teamUpTime),
          durationMinutes: Number(value.durationMinutes),
          maxPlayers: this.data.hasRosterGuidance && value.maxPlayers !== "" ? Number(value.maxPlayers) : null,
          tankSlots: this.data.hasRosterGuidance ? optionalNumber(value.tankSlots) : null,
          healerSlots: this.data.hasRosterGuidance ? optionalNumber(value.healerSlots) : null,
          meleeSlots: this.data.hasRosterGuidance ? optionalNumber(value.meleeSlots) : null,
          rangedSlots: this.data.hasRosterGuidance ? optionalNumber(value.rangedSlots) : null,
          ...(mythic ? { mythicPlus: { dungeonId: dungeon.id, keyLevel: Number(value.keyLevel) } } : {}),
          ...(this.data.selectedType < 2
            ? {
                raid: {
                  difficulty: this.data.selectedPlanId
                    ? undefined
                    : ["MYTHIC", "HEROIC", "UNSPECIFIED"][this.data.difficultyIndex],
                  raidId: this.data.selectedRaidId || undefined,
                  progressPlanId: this.data.selectedPlanId || undefined,
                  targets: this.data.selectedBosses.map((bossId, orderIndex) => ({
                    bossId,
                    orderIndex,
                    strategyId: this.data.strategyByBoss[bossId] ?? null,
                  })),
                },
              }
            : {}),
        },
      });
      activityChanged();
      wx.showToast({ title: "草稿已创建", icon: "success" });
      setTimeout(
        () =>
          wx.redirectTo({
            url: `/pages/activity-detail/index?id=${activity.id}`,
          }),
        600,
      );
    } catch (error) {
      this.setData({
        error: error instanceof Error ? error.message : "创建活动失败",
      });
    } finally {
      this.setData({ submitting: false });
    }
  },
});

function dateOffset(days: number) {
  return new Date(Date.now() + days * 86400000 + 8 * 3600000).toISOString().slice(0, 10);
}
function localDateTime(date: string, time: string) {
  const parsed = new Date(`${date}T${time}:00+08:00`);
  if (Number.isNaN(parsed.getTime())) throw new Error("请选择有效的活动时间");
  return parsed.toISOString();
}
function shiftLocalDateTime(date: string, time: string, minutes: number) {
  const parsed = new Date(`${date}T${time}:00+08:00`);
  if (Number.isNaN(parsed.getTime())) return { date, time };
  parsed.setTime(parsed.getTime() + minutes * 60_000);
  const local = new Date(parsed.getTime() + 8 * 3600000).toISOString();
  return { date: local.slice(0, 10), time: local.slice(11, 16) };
}
function optionalNumber(value: string | undefined) {
  return value == null || value === "" ? null : Number(value);
}
