import { apiRequest } from "../../lib/api";
import { requireMember, showError } from "../../lib/auth";
import type { MemberDirectory } from "../../lib/contracts";
import { memberTap } from "../../lib/guild";

function memberRow(member: MemberDirectory["items"][number]) {
  const main = member.characters.find((character) => character.isMain);
  const name = member.guildNickname || member.name || main?.name || "TTZ 成员";
  return {
    id: member.id,
    name,
    initial: name.slice(0, 1),
    avatar: member.avatar,
    groups: member.groups.map((group) => group.name).join(" · "),
    main: main ? [main.name, main.activeSpecName, main.className].filter(Boolean).join(" · ") : "未设置主角色",
    color: main?.classColor || "#a9acb7",
  };
}
Page({
  data: { items: [] as ReturnType<typeof memberRow>[], page: 0, total: 0, search: "", loading: false, error: "" },
  onShow() {
    if (!this.data.page) void this.load();
    else void requireMember().catch(() => this.setData({ error: "无法验证成员状态，请重试" }));
  },
  onReachBottom() {
    if (!this.data.loading && this.data.items.length < this.data.total) void this.load(true);
  },
  search(event: WechatMiniprogram.Input) {
    this.setData({ search: event.detail.value.trim() });
    void this.load();
  },
  reset() {
    this.setData({ search: "" });
    void this.load();
  },
  retry() {
    void this.load(this.data.page > 0);
  },
  memberTap,
  async load(append = false) {
    const { search } = this.data;
    this.setData({ loading: true, error: "", ...(!append ? { page: 0, items: [], total: 0 } : {}) });
    try {
      if (!(await requireMember())) return;
      const page = this.data.page + 1;
      const result = await apiRequest<MemberDirectory>(
        `/members?page=${page}&pageSize=25&search=${encodeURIComponent(search)}`,
      );
      if (search === this.data.search)
        this.setData({
          page,
          total: result.pagination.total,
          items: [...this.data.items, ...result.items.map(memberRow)],
        });
    } catch (error) {
      if (search === this.data.search) this.setData({ error: showError(error, "成员列表加载失败") });
    } finally {
      if (search === this.data.search) this.setData({ loading: false });
    }
  },
});
