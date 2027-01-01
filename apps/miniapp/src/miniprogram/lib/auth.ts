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

export async function loginWithWechat() {
  const code = await new Promise<string>((resolve, reject) => {
    wx.login({
      success(result) {
        if (result.code) resolve(result.code);
        else reject(new Error("微信未返回登录凭证"));
      },
      fail: () => reject(new Error("微信登录失败，请重试")),
    });
  });
  const result = await apiRequest<LoginResult>("/auth/wechat/code-login", {
    method: "POST",
    data: { code },
  });
  saveSession(result);
  return result.user;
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
        if (response.statusCode < 200 || response.statusCode >= 300) {
          reject(new Error("头像上传失败，请稍后重试"));
          return;
        }
        let envelope: { data?: CurrentUser; error?: { message?: string } };
        try {
          envelope = JSON.parse(response.data);
        } catch {
          reject(new Error("头像上传结果异常，请刷新资料"));
          return;
        }
        if (!envelope.data) {
          reject(new Error(envelope.error?.message ?? "头像上传失败"));
          return;
        }
        resolve(envelope.data);
      },
      fail: reject,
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
