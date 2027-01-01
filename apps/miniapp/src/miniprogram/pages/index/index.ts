import { LOCAL_DEV_AUTH_ENABLED } from "../../config";
import {
  type CurrentUser,
  campPath,
  loginWithLocalDevAccount,
  loginWithWechat,
  logout,
  restoreUser,
  showError,
} from "../../lib/auth";
import { scanLogin } from "../../lib/scan";

Page({
  data: {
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
    if (this.data.busy) return;
    await this.resolveUser(restoreUser);
  },
  login() {
    void this.resolveUser(loginWithWechat);
  },
  localLogin() {
    void this.resolveUser(loginWithLocalDevAccount);
  },
  async resolveUser(load: () => Promise<CurrentUser | null>) {
    if (this.data.busy) return;
    this.setData({ busy: true, error: "" });
    try {
      const user = await load();
      if (user?.isApproved) {
        wx.switchTab({ url: campPath });
        return;
      }
      this.setData({ user });
    } catch (error) {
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
