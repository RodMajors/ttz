import { requireMember, showError } from "../../lib/auth";
import { fetchPlans, raidPlan } from "../../lib/guild";

Page({
  data: { plans: [] as ReturnType<typeof raidPlan>[], index: 0, loading: true, error: "" },
  onShow() {
    void this.load();
  },
  async load() {
    const previousId = this.data.plans[this.data.index]?.id;
    this.setData({ loading: !previousId, error: "" });
    try {
      if (!(await requireMember())) return;
      const plans = (await fetchPlans()).map(raidPlan);
      const index = Math.max(
        0,
        plans.findIndex((plan) => (previousId ? plan.id === previousId : plan.active && plan.difficulty === "史诗")),
      );
      this.setData({ plans, index });
    } catch (error) {
      this.setData({ error: showError(error, "进度暂不可用") });
    } finally {
      this.setData({ loading: false });
    }
  },
  coverError() {
    this.setData({ [`plans[${this.data.index}].art`]: null });
  },
  choose(event: WechatMiniprogram.PickerChange) {
    this.setData({ index: Number(event.detail.value) });
  },
  attendance() {
    const plan = this.data.plans[this.data.index];
    if (plan) wx.navigateTo({ url: `/pages/attendance/index?id=${plan.id}` });
  },
});
