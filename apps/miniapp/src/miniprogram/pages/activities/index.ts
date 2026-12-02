import { apiRequest, hasSession } from "../../lib/api";

interface ActivitySummary {
  id: string;
  name: string;
  type: string;
  status: "DRAFT" | "PUBLISHED" | "FINISHED" | "CANCELLED";
  beginAt: string;
  signupDeadline: string | null;
  signupCount: number;
  confirmedCount: number;
  creator: { name: string };
}

Page({
  data: {
    loading: true,
    activities: [] as Array<ActivitySummary & { beginAtLabel: string; statusLabel: string }>,
    error: "",
  },
  onShow() {
    void this.load();
  },
  async load() {
    if (!hasSession()) {
      this.setData({ loading: false, activities: [], error: "请先从首页完成微信登录" });
      return;
    }
    this.setData({ loading: true, error: "" });
    try {
      const result = await apiRequest<{ items: ActivitySummary[] }>("/activities?page=1&pageSize=30");
      this.setData({
        loading: false,
        activities: result.items.map((activity) => ({
          ...activity,
          beginAtLabel: formatDate(activity.beginAt),
          statusLabel: statusLabels[activity.status],
        })),
      });
    } catch (error) {
      this.setData({ loading: false, error: error instanceof Error ? error.message : "活动加载失败" });
    }
  },
  openActivity(event: WechatMiniprogram.TouchEvent) {
    const id = String(event.currentTarget.dataset.id ?? "");
    if (id) wx.navigateTo({ url: `/pages/activity-detail/index?id=${encodeURIComponent(id)}` });
  },
  createActivity() {
    wx.navigateTo({ url: "/pages/activity-create/index" });
  },
});

const statusLabels = { DRAFT: "草稿", PUBLISHED: "报名中", FINISHED: "已结束", CANCELLED: "已取消" } as const;

function formatDate(value: string) {
  return new Intl.DateTimeFormat("zh-CN", {
    timeZone: "Asia/Shanghai",
    month: "numeric",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).format(new Date(value));
}
