import { apiRequest } from "../../lib/api";
import { requireMember, showError } from "../../lib/auth";
import type { PublicMemberProfile } from "../../lib/contracts";
import { characters } from "../../lib/guild";

Page({
  data: {
    id: "",
    loading: true,
    error: "",
    member: null as { name: string; initial: string; avatar: string | null; main: string } | null,
    heroes: [] as ReturnType<typeof characters>,
  },
  onLoad(options: Record<string, string | undefined>) {
    this.setData({ id: options.id || "" });
  },
  onShow() {
    void this.load();
  },
  async load() {
    this.setData({ loading: !this.data.member, error: "" });
    try {
      if (!(await requireMember())) return;
      if (!/^\d+$/.test(this.data.id)) throw new Error("找不到该成员");
      const profile = await apiRequest<PublicMemberProfile>(`/members/${this.data.id}/profile`);
      const name = profile.guildNickname || profile.name;
      this.setData({
        member: {
          name,
          initial: name.slice(0, 1),
          avatar: profile.avatar,
          main: profile.mainCharacter?.name || "未设置主角色",
        },
        heroes: characters(profile.characters),
      });
    } catch (error) {
      this.setData({ error: showError(error, "成员资料加载失败") });
    } finally {
      this.setData({ loading: false });
    }
  },
});
