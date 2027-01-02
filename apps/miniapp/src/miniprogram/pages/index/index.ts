import { LOCAL_DEV_AUTH_ENABLED } from "../../config";
import { MiniappApiError } from "../../lib/api";
import {
  type CurrentUser,
  campPath,
  confirmWechatLogin,
  loginWithLocalDevAccount,
  loginWithWechat,
  logout,
  restoreUser,
  showError,
} from "../../lib/auth";
import { scanLogin } from "../../lib/scan";

const closedProfile = { profileOpen: false, needsNickname: false, needsAvatar: false, avatarPath: "" };

Page({
  data: {
    ...closedProfile,
    loading: true,
    busy: false,
    user: null as CurrentUser | null,
    error: "",
    localDev: LOCAL_DEV_AUTH_ENABLED,
  },
  onShow() {
    void this.reload();
  },
  async onPullDownRefresh() {
    try {
      await this.reload();
    } finally {
      wx.stopPullDownRefresh();
    }
  },
  async reload() {
    if (this.data.busy || this.data.profileOpen) return;
    await this.resolveUser(restoreUser);
  },
  login() {
    if (this.data.profileOpen) return;
    void this.resolveUser(loginWithWechat);
  },
  chooseAvatar(event: WechatMiniprogram.CustomEvent<{ avatarUrl: string }>) {
    if (!this.data.profileOpen || this.data.busy) return;
    this.setData({ avatarPath: event.detail.avatarUrl, error: "" });
  },
  cancelLogin() {
    if (!this.data.busy) this.setData({ ...closedProfile, error: "", user: null });
  },
  confirmProfile(event: WechatMiniprogram.CustomEvent<{ value: { wxNickname?: string } }>) {
    const { profileOpen, busy, needsNickname, needsAvatar, avatarPath } = this.data;
    if (!profileOpen || busy) return;
    const nickname = event.detail.value.wxNickname?.trim() || "";
    if (needsAvatar && !avatarPath) {
      this.setData({ error: "请先选择头像" });
      return;
    }
    if (needsNickname && !nickname) {
      this.setData({ error: "请填写微信昵称" });
      return;
    }
    void this.resolveUser(() => confirmWechatLogin(nickname, avatarPath));
  },
  localLogin() {
    void this.resolveUser(loginWithLocalDevAccount);
  },
  async resolveUser(load: () => Promise<CurrentUser | null>) {
    if (this.data.busy) return;
    this.setData({ busy: true, error: "" });
    try {
      const user = await load();
      this.setData({ user, ...closedProfile });
      if (user?.isApproved) {
        wx.switchTab({ url: campPath });
        return;
      }
    } catch (error) {
      if (error instanceof MiniappApiError && error.code === "WECHAT_PROFILE_REQUIRED") {
        this.setData({
          profileOpen: true,
          needsNickname: error.details?.needsNickname !== false,
          needsAvatar: error.details?.needsAvatar !== false,
          avatarPath: "",
          user: null,
        });
        return;
      }
      this.setData({ error: showError(error, "暂时无法获取身份信息") });
    } finally {
      this.setData({ busy: false, loading: false });
    }
  },
  apply() {
    wx.navigateTo({ url: "/pages/apply/index" });
  },
  scanLogin,
  logout() {
    void logout().catch(() => wx.showToast({ title: "已退出本机登录", icon: "none" }));
  },
});
