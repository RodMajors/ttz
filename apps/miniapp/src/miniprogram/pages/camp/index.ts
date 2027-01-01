import { activityRow, openActivity, type Schedule, scheduleRevision } from "../../lib/activities";
import { apiRequest } from "../../lib/api";
import { type CurrentUser, requireMember, showError } from "../../lib/auth";
import { openGuildPage } from "../../lib/guild";
import { scanLogin } from "../../lib/scan";

Page({
  lastRefresh: 0,
  revision: -1,
  refreshing: false,
  data: {
    user: null as CurrentUser | null,
    next: null as ReturnType<typeof activityRow> | null,
    loading: true,
    error: "",
  },
  onShow() {
    if (this.refreshing) return;
    if (this.revision !== scheduleRevision() || Date.now() - this.lastRefresh > 30000) void this.load();
    else
      void requireMember()
        .then((user) => {
          if (user) this.setData({ user });
        })
        .catch(() => this.setData({ error: "无法验证成员状态，请重试" }));
  },
  async onPullDownRefresh() {
    try {
      await this.load();
    } finally {
      wx.stopPullDownRefresh();
    }
  },
  async load() {
    if (this.refreshing) return;
    this.refreshing = true;
    const revision = scheduleRevision();
    this.setData({ loading: !this.data.user, error: "" });
    try {
      const user = await requireMember();
      if (!user) return;
      this.setData({ user });
      const result = await apiRequest<Schedule>("/activities?status=PUBLISHED&page=1&pageSize=100");
      const next = result.items
        .filter((item) => !["COMPLETED", "CANCELLED", "DRAFT"].includes(item.lifecycleStatus))
        .sort((first, second) => Date.parse(first.beginAt) - Date.parse(second.beginAt))[0];
      this.revision = revision;
      this.lastRefresh = Date.now();
      this.setData({ next: next ? activityRow(next) : null });
    } catch (error) {
      this.setData({ error: showError(error, "无法刷新营地") });
    } finally {
      this.refreshing = false;
      this.setData({ loading: false });
    }
  },
  all() {
    wx.switchTab({ url: "/pages/activities/index" });
  },
  profile() {
    wx.switchTab({ url: "/pages/profile/index" });
  },
  openActivity,
  openGuildPage,
  scanLogin,
});
