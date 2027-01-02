import { apiRequest, clearSession, hasSession, MiniappApiError, saveSession } from "./api";
import type { AuthUserDto } from "./contracts";

export type CurrentUser = AuthUserDto;

interface LoginResult {
  accessToken: string;
  refreshToken: string;
  accessExpiresAt: string;
  refreshExpiresAt: string;
  user: CurrentUser;
}

function wechatCode() {
  return new Promise<string>((resolve, reject) => {
    wx.login({
      success(result) {
        if (result.code) resolve(result.code);
        else reject(new Error("微信未返回登录凭证"));
      },
      fail: () => reject(new Error("微信登录失败，请重试")),
    });
  });
}

export async function loginWithWechat() {
  await new Promise<void>((resolve, reject) => {
    if (!wx.requirePrivacyAuthorize) {
      reject(new Error("请更新微信后再登录"));
      return;
    }
    wx.requirePrivacyAuthorize({
      success: () => resolve(),
      fail: () => reject(new Error("未同意隐私保护指引，已取消登录")),
    });
  });
  const result = await apiRequest<LoginResult>("/auth/wechat/sign-in", {
    method: "POST",
    data: { code: await wechatCode() },
  });
  saveSession(result);
  return result.user;
}

export async function confirmWechatLogin(wxNickname: string, avatarPath: string) {
  const formData = { code: await wechatCode(), consent: "yes", ...(wxNickname ? { wxNickname } : {}) };
  const path = "/auth/wechat/complete-login";
  const result = avatarPath
    ? await submitWithAvatar(path, formData, avatarPath)
    : await apiRequest<LoginResult>(path, { method: "POST", data: formData });
  saveSession(result);
  return result.user;
}

function submitWithAvatar(path: string, formData: Record<string, string>, filePath: string) {
  const app = getApp<{ globalData: { apiBaseUrl: string } }>();
  return new Promise<LoginResult>((resolve, reject) => {
    wx.uploadFile({
      url: `${app.globalData.apiBaseUrl}${path}`,
      filePath,
      name: "avatar",
      formData,
      success(response) {
        let envelope: { data?: LoginResult; error?: { message?: string } };
        try {
          envelope = JSON.parse(response.data);
        } catch {
          reject(new Error("头像上传结果异常，请刷新资料"));
          return;
        }
        if (response.statusCode < 200 || response.statusCode >= 300 || !envelope?.data?.accessToken) {
          reject(new Error(envelope?.error?.message ?? "身份确认失败，请重新选择头像并重试"));
          return;
        }
        resolve(envelope.data);
      },
      fail: () => reject(new Error("头像上传失败，请重新选择头像并重试")),
    });
  });
}

export async function uploadAvatar(filePath: string) {
  const app = getApp<{ globalData: { apiBaseUrl: string } }>();
  const accessToken = wx.getStorageSync<string>("ttz.accessToken");
  return new Promise<CurrentUser>((resolve, reject) => {
    wx.uploadFile({
      url: `${app.globalData.apiBaseUrl}/auth/avatar`,
      filePath,
      name: "avatar",
      header: accessToken ? { authorization: `Bearer ${accessToken}` } : {},
      success(response) {
        let envelope: { data?: CurrentUser; error?: { message?: string } };
        try {
          envelope = JSON.parse(response.data);
        } catch {
          reject(new Error("头像上传结果异常，请刷新资料"));
          return;
        }
        if (response.statusCode < 200 || response.statusCode >= 300 || !envelope?.data) {
          reject(new Error(envelope?.error?.message ?? "头像上传失败，请稍后重试"));
          return;
        }
        resolve(envelope.data);
      },
      fail: () => reject(new Error("头像上传失败，请稍后重试")),
    });
  });
}

export async function loginWithLocalDevAccount() {
  const app = getApp<{ globalData: { localDevAuthEnabled: boolean } }>();
  if (!app.globalData.localDevAuthEnabled) throw new Error("请使用本地开发构建启用测试登录");
  const result = await apiRequest<LoginResult>("/auth/local-dev-token", { method: "POST" });
  saveSession(result);
  return result.user;
}

export function getCurrentUser() {
  return apiRequest<CurrentUser>("/auth/me");
}

export const entryPath = "/pages/index/index";
export const campPath = "/pages/camp/index";

export async function restoreUser() {
  if (!hasSession()) return null;
  try {
    return await getCurrentUser();
  } catch (error) {
    if (error instanceof MiniappApiError && error.statusCode === 401 && !hasSession()) return null;
    throw error;
  }
}

export async function requireMember() {
  const user = await restoreUser();
  if (user?.isApproved) return user;
  wx.reLaunch({ url: entryPath });
  return null;
}

export async function logout() {
  try {
    await apiRequest("/auth/logout", { method: "POST" });
  } finally {
    clearSession();
    wx.reLaunch({ url: entryPath });
  }
}

export function showError(error: unknown, fallback: string) {
  return error instanceof Error ? error.message : fallback;
}
