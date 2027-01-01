import { activityRow, openActivity, type Schedule, scheduleRevision } from "../../lib/activities";
import { apiRequest } from "../../lib/api";
import { requireMember, showError } from "../../lib/auth";
import { openMember } from "../../lib/guild";

Page({
  lastRefresh: 0,
  revision: -1,
  refreshing: false,
  failedAppend: false,
  data: {
    menuRow: null as ReturnType<typeof activityRow> | null,
    choices: [] as string[],
    rows: [] as ReturnType<typeof activityRow>[],
    loading: true,
    allowed: false,
    items: [] as ReturnType<typeof activityRow>[],
    error: "",
    more: false,
    page: 0,
    filter: 0,
    filters: ["全部", "可报名", "我的报名"],
  },
  onShow() {
    if (this.refreshing) return;
    if (this.revision !== scheduleRevision() || (this.data.page <= 1 && Date.now() - this.lastRefresh > 30000))
      void this.load();
    else void requireMember().catch(() => this.setData({ error: "无法验证成员状态，请重试" }));
  },
  async onPullDownRefresh() {
    try {
      await this.load();
    } finally {
      wx.stopPullDownRefresh();
    }
  },
  onReachBottom() {
    if (this.data.more && !this.data.loading) void this.load(true);
  },
  async load(append = false) {
    if (this.refreshing) return;
    this.refreshing = true;
    this.failedAppend = append;
    const revision = scheduleRevision();
    this.setData({ loading: append || !this.data.allowed, error: "" });
    try {
      if (!(await requireMember())) return;
      this.setData({ allowed: true });
      const page = append ? this.data.page + 1 : 1;
      const result = await apiRequest<Schedule>(`/activities?page=${page}&pageSize=30`);
      const items = [...(append ? this.data.items : []), ...result.items.map(activityRow)];
      this.failedAppend = false;
      this.lastRefresh = Date.now();
      this.revision = revision;
      this.setData({ items, page, more: items.length < result.pagination.total && result.items.length > 0 });
      this.filterRows();
    } catch (error) {
      this.setData({ error: showError(error, "无法加载活动") });
    } finally {
      this.refreshing = false;
      this.setData({ loading: false });
    }
  },
  filterRows() {
    const { filter, items } = this.data;
    this.setData({
      rows: items.filter(
        (item) =>
          filter === 0 ||
          (filter === 1 ? item.isSignupOpen : !!item.mySignupStatus && item.mySignupStatus !== "CANCELLED"),
      ),
    });
  },
  select(event: WechatMiniprogram.TouchEvent) {
    this.setData({ filter: Number(event.currentTarget.dataset.index) });
    this.filterRows();
  },
  retry() {
    void this.load(this.data.error ? this.failedAppend : this.data.page > 0);
  },
  openActivity,
  moreActions(event: WechatMiniprogram.TouchEvent) {
    const row = this.data.rows.find((item) => item.id === String(event.currentTarget.dataset.id));
    if (!row) return;
    const choices = ["查看创建人", "复制活动信息"];
    if (row.hasRaid) choices.push("查看本场打法");
    this.setData({ menuRow: row, choices }, () => this.selectComponent("#activity-actions")?.open());
  },
  runAction(event: WechatMiniprogram.PickerChange) {
    const row = this.data.menuRow;
    if (!row) return;
    const index = Number(event.detail.value);
    if (index === 0) openMember(row.creator.id);
    if (index === 1)
      wx.setClipboardData({
        data: [row.name, row.location, row.label, `集合 ${row.teamUp} · ${row.creator.name} 发起`].join("\n"),
      });
    if (index === 2) wx.navigateTo({ url: `/pages/tactics/index?id=${row.id}` });
  },
  create() {
    wx.navigateTo({ url: "/pages/activity-create/index" });
  },
});
