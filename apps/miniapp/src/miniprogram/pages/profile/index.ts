import { apiRequest } from "../../lib/api";
import { requireMember, showError } from "../../lib/auth";
import type { CharacterSummary, GuildGroupList } from "../../lib/contracts";
import { characters, fetchPlans, fetchSummary, openGuildPage, personalStats } from "../../lib/guild";

Page({
  lastRefresh: 0,
  refreshing: false,
  data: {
    loading: true,
    error: "",
    user: null as { name: string; avatar: string | null; initial: string } | null,
    groups: "",
    heroes: [] as ReturnType<typeof characters>,
    stats: null as ReturnType<typeof personalStats> | null,
    statsError: false,
  },
  onShow() {
    void this.load();
  },
  async onPullDownRefresh() {
    this.lastRefresh = 0;
    try {
      await this.load();
    } finally {
      wx.stopPullDownRefresh();
    }
  },
  async load() {
    if (this.refreshing) return;
    this.refreshing = true;
    this.setData({ loading: !this.data.user, error: "" });
    try {
      const user = await requireMember();
      if (!user) return;
      this.setData({
        user: {
          name: user.guildNickname || user.name,
          avatar: user.avatar,
          initial: (user.guildNickname || user.name).slice(0, 1),
        },
      });
      if (Date.now() - this.lastRefresh < 30000 && !this.data.statsError) return;
      const [groups, heroes] = await Promise.allSettled([
        apiRequest<GuildGroupList>("/guild-groups"),
        apiRequest<CharacterSummary[]>("/characters"),
      ]);
      this.setData({
        loading: false,
        groups:
          groups.status === "fulfilled"
            ? groups.value
                .filter((group) => group.isActive && user.guildGroupIds.includes(group.id))
                .map((group) => group.name)
                .join("　·　") || "暂无身份组"
            : "身份组暂不可用",
        heroes: heroes.status === "fulfilled" ? characters(heroes.value) : [],
        error: heroes.status === "rejected" ? "角色列表暂不可用" : "",
      });
      try {
        const plans = await fetchPlans();
        const summaries = [];
        for (let index = 0; index < plans.length; index += 3) {
          summaries.push(...(await Promise.all(plans.slice(index, index + 3).map((plan) => fetchSummary(plan.id)))));
        }
        this.setData({ stats: personalStats(summaries, user.id), statsError: false });
        if (heroes.status === "fulfilled" && groups.status === "fulfilled") this.lastRefresh = Date.now();
      } catch {
        this.setData({ statsError: true });
      }
    } catch (error) {
      this.setData({ error: showError(error, "无法读取资料"), loading: false });
    } finally {
      this.refreshing = false;
    }
  },
  openGuildPage,
});
