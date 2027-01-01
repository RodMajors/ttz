import { apiRequest } from "../../lib/api";
import { type CurrentUser, campPath, entryPath, restoreUser, showError, uploadAvatar } from "../../lib/auth";

Page({
  data: {
    user: null as CurrentUser | null,
    loading: true,
    busy: false,
    error: "",
    displayName: "",
    guildNickname: "",
    wxNickname: "",
    avatarPath: "",
  },
  async onLoad() {
    try {
      const user = await restoreUser();
      if (!user || user.isApproved) {
        wx.reLaunch({ url: user ? campPath : entryPath });
        return;
      }
      this.setData({
        user,
        guildNickname: user.guildNickname || "",
        displayName: user.name === "TTZ 成员" ? "" : user.name,
      });
    } catch (error) {
      this.setData({ error: showError(error, "无法加载资料") });
    } finally {
      this.setData({ loading: false });
    }
  },
  nicknameChanged(event: WechatMiniprogram.Input) {
    this.setData({ guildNickname: event.detail.value });
  },
  nameChanged(event: WechatMiniprogram.Input) {
    this.setData({ displayName: event.detail.value });
  },
  wechatNameChanged(event: WechatMiniprogram.Input) {
    this.setData({ wxNickname: event.detail.value });
  },
  chooseAvatar(event: WechatMiniprogram.CustomEvent<{ avatarUrl: string }>) {
    this.setData({ avatarPath: event.detail.avatarUrl });
  },
  async save(event: WechatMiniprogram.TouchEvent) {
    const { user, busy } = this.data;
    if (!user || busy) return;
    const { guildNickname, displayName: name } = this.data;
    if (!guildNickname.trim()) {
      this.setData({ error: "请填写 TTZ 微信群昵称" });
      return;
    }
    const apply = event.currentTarget.dataset.action === "apply" && user.approvalStatus !== "PENDING";
    this.setData({ busy: true, error: "" });
    try {
      if (!user.wxNickname && this.data.wxNickname.trim()) {
        const updated = await apiRequest<CurrentUser>("/auth/wechat-profile", {
          method: "PUT",
          data: { wxNickname: this.data.wxNickname.trim() },
        });
        this.setData({ user: updated });
      }
      if (!user.avatar && this.data.avatarPath) {
        const updated = await uploadAvatar(this.data.avatarPath);
        this.setData({ user: updated, avatarPath: "" });
      }
      await apiRequest<CurrentUser>(apply ? "/auth/membership-application" : "/auth/profile", {
        method: apply ? "POST" : "PUT",
        data: { guildNickname: guildNickname.trim(), name: name.trim() || null },
      });
      wx.reLaunch({
        url: entryPath,
        success: () => wx.showToast({ title: apply ? "申请已提交" : "资料已保存", icon: "success" }),
      });
    } catch (error) {
      this.setData({ error: showError(error, "提交失败，请稍后重试"), busy: false });
    }
  },
});
