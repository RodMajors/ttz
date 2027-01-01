import { apiRequest } from "../../lib/api";
import { type CurrentUser, logout, requireMember, uploadAvatar } from "../../lib/auth";

Page({
  data: { loading: true, saving: false, uploadingAvatar: false, user: null as CurrentUser | null, error: "" },
  onLoad() {
    void this.load();
  },
  async load() {
    if (this.data.saving || this.data.uploadingAvatar) return;
    this.setData({ loading: true, user: null });
    try {
      const user = await requireMember();
      this.setData({ user, loading: false, error: "" });
    } catch (error) {
      this.setData({ loading: false, error: error instanceof Error ? error.message : "加载失败" });
    }
  },
  async save(event: WechatMiniprogram.CustomEvent) {
    if (this.data.saving || !this.data.user) return;
    this.setData({ saving: true });
    const value = event.detail.value as { name?: string; guildNickname?: string; wxNickname?: string };
    try {
      if (!this.data.user?.wxNickname && value.wxNickname?.trim()) {
        const updated = await apiRequest<CurrentUser>("/auth/wechat-profile", {
          method: "PUT",
          data: { wxNickname: value.wxNickname.trim() },
        });
        this.setData({ user: updated });
      }
      const user = await apiRequest<CurrentUser>("/auth/profile", {
        method: "PUT",
        data: { name: value.name || null, guildNickname: value.guildNickname },
      });
      this.setData({ user, error: "" });
      wx.showToast({ title: "资料已保存", icon: "success" });
    } catch (error) {
      this.setData({ error: error instanceof Error ? error.message : "保存失败" });
    } finally {
      this.setData({ saving: false });
    }
  },
  async onChooseAvatar(event: WechatMiniprogram.CustomEvent<{ avatarUrl: string }>) {
    if (this.data.uploadingAvatar || this.data.saving) return;
    this.setData({ uploadingAvatar: true, error: "" });
    try {
      const user = await uploadAvatar(event.detail.avatarUrl);
      this.setData({ user, error: "" });
      wx.showToast({ title: "头像已更新", icon: "success" });
    } catch (error) {
      this.setData({ error: error instanceof Error ? error.message : "头像上传失败" });
    } finally {
      this.setData({ uploadingAvatar: false });
    }
  },
  logout() {
    void logout().catch(() => wx.showToast({ title: "已退出本机登录", icon: "none" }));
  },
});
