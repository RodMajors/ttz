import { apiRequest, hasSession } from "./api";

export function scanLogin() {
  if (!hasSession()) {
    wx.showToast({ title: "请先登录微信", icon: "none" });
    return;
  }
  wx.scanCode({
    scanType: ["qrCode"],
    success: (result) => void handleQr(result.result),
    fail: (reason) => {
      if (!reason.errMsg.includes("cancel")) wx.showToast({ title: "二维码识别失败", icon: "none" });
    },
  });
}

async function handleQr(value: string) {
  const match = /^ttz-miniapp:\/\/login\?loginNo=([\w-]+)&nonce=([\w-]+)$/.exec(value);
  if (!match) {
    wx.showToast({ title: "请扫描 TTZ 网站登录页的二维码", icon: "none" });
    return;
  }
  const [, loginNo, nonce] = match;
  wx.showLoading({ title: "正在验证", mask: true });
  try {
    await apiRequest(`/auth/qr-sessions/${loginNo}/scan`, { method: "POST", data: { nonce } });
    wx.hideLoading();
    wx.navigateTo({ url: `/pages/login-confirm/index?loginNo=${loginNo}` });
  } catch (error) {
    wx.hideLoading();
    wx.showToast({ title: error instanceof Error ? error.message : "二维码已失效，请刷新网页", icon: "none" });
  }
}
