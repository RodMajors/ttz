import { describe, expect, it, vi } from "vitest";
import type { PrismaService } from "../database/prisma.service";
import { AuthService, hash } from "./auth.service";
import { activeMemberships } from "./membership";

describe("AuthService QR session state machine", () => {
  it("lists only approved, active local test accounts in a stable order", async () => {
    vi.stubEnv("NODE_ENV", "development");
    vi.stubEnv("ALLOW_LOCAL_DEV_LOGIN", "true");
    const users = [
      {
        id: 7n,
        name: "Local Admin",
        wxNickname: "TTZ Local Dev",
        guildNickname: "Local Admin",
        privilege: 2,
        isApproved: 1,
        status: 1,
      },
      {
        id: 8n,
        name: "Test Member",
        wxNickname: "TTZ Local Test 01",
        guildNickname: "Test Member",
        privilege: 0,
        isApproved: 1,
        status: 1,
      },
    ];
    const findMany = vi.fn().mockResolvedValue(users);
    const service = createService({ user: { findMany } });

    await expect(service.listLocalDevAccounts()).resolves.toMatchObject([
      { id: "7", privilege: 2, isApproved: true },
      { id: "8", privilege: 0, isApproved: true },
    ]);
    expect(findMany).toHaveBeenCalledWith({
      include: activeMemberships,
      where: { openid: { startsWith: "local-dev-" }, status: 1, isApproved: 1 },
      orderBy: [{ privilege: "desc" }, { id: "asc" }],
    });
    vi.unstubAllEnvs();
  });

  it("allows a selected local account only when its ID belongs to the reserved local namespace", async () => {
    vi.stubEnv("NODE_ENV", "development");
    vi.stubEnv("ALLOW_LOCAL_DEV_LOGIN", "true");
    const user = {
      id: 8n,
      name: "Test Member",
      wxNickname: "TTZ Local Test 01",
      guildNickname: "Test Member",
      privilege: 0,
      isApproved: 1,
      status: 1,
    };
    const findFirst = vi.fn().mockResolvedValue(user);
    const create = vi.fn().mockImplementation(({ data }) => ({ id: 12n, ...data }));
    const service = createService({ user: { findFirst }, authSession: { create } });

    const result = await service.loginWithLocalDevAccount(0, "8");

    expect(findFirst).toHaveBeenCalledWith({
      include: activeMemberships,
      where: { id: 8n, openid: { startsWith: "local-dev-" } },
    });
    expect(create).toHaveBeenCalledWith({
      data: expect.objectContaining({ userId: 8n, kind: 0, refreshTokenHash: null }),
    });
    expect(result.user.id).toBe("8");
    vi.unstubAllEnvs();
  });

  it("issues a normal TTZ session only for the fixed local development account", async () => {
    vi.stubEnv("NODE_ENV", "development");
    vi.stubEnv("ALLOW_LOCAL_DEV_LOGIN", "true");
    const user = {
      id: 7n,
      name: "Local Admin",
      wxNickname: "TTZ Local Dev",
      guildNickname: "Local Admin",
      privilege: 2,
      isApproved: 1,
      status: 1,
    };
    const create = vi.fn().mockImplementation(({ data }) => ({ id: 12n, ...data }));
    const findUnique = vi.fn().mockResolvedValue(user);
    const service = createService({ user: { findUnique }, authSession: { create } });

    const result = await service.loginWithLocalDevAccount();

    expect(findUnique).toHaveBeenCalledWith({ include: activeMemberships, where: { openid: "local-dev-admin" } });
    expect(create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ userId: 7n, kind: 1, refreshTokenHash: expect.any(String) }),
      }),
    );
    expect(result.user.privilege).toBe(2);
    vi.unstubAllEnvs();
  });

  it("issues a long-lived cookie session for local web development", async () => {
    vi.stubEnv("NODE_ENV", "development");
    vi.stubEnv("ALLOW_LOCAL_DEV_LOGIN", "true");
    const user = {
      id: 7n,
      name: "Local Admin",
      wxNickname: "TTZ Local Dev",
      guildNickname: "Local Admin",
      privilege: 2,
      isApproved: 1,
      status: 1,
    };
    const create = vi.fn().mockImplementation(({ data }) => ({ id: 12n, ...data }));
    const service = createService({ user: { findUnique: vi.fn().mockResolvedValue(user) }, authSession: { create } });

    const result = await service.loginWithLocalDevAccount(0);

    expect(create).toHaveBeenCalledWith({
      data: expect.objectContaining({ userId: 7n, kind: 0, refreshTokenHash: null }),
    });
    expect(new Date(result.accessExpiresAt).getTime()).toBeGreaterThan(Date.now() + 6 * 24 * 60 * 60_000);
    vi.unstubAllEnvs();
  });

  it.each([3, 2])("keeps the membership state %i on profile edits", async (state) => {
    const update = vi
      .fn()
      .mockResolvedValue({ ...member(), isApproved: state, rejectReason: state === 2 ? "请核对" : null });
    const service = createService({ user: { update } });
    const profile = { name: "Updated", guildNickname: "TTZ Updated" };
    const result = await service.updateProfile(
      { ...member(), approvalStatus: state === 2 ? "REJECTED" : "GUEST" },
      profile,
    );
    expect(update).toHaveBeenCalledWith({ include: activeMemberships, where: { id: 7n }, data: profile });
    expect(result.approvalStatus).toBe(state === 2 ? "REJECTED" : "GUEST");
  });

  it("submits only an active guest or rejected account for review", async () => {
    const update = vi.fn().mockResolvedValue({ ...member(), isApproved: 0 });
    const service = createService({ user: { update } });
    const input = { name: null, guildNickname: "暮色" };
    const result = await service.applyForMembership({ ...member(), approvalStatus: "GUEST", isApproved: false }, input);
    expect(update).toHaveBeenCalledWith({
      include: activeMemberships,
      where: { id: 7n, status: 1, isApproved: { in: [2, 3] } },
      data: {
        ...input,
        isApproved: 0,
        appliedAt: expect.any(Date),
        rejectReason: null,
        reviewedBy: null,
        reviewedAt: null,
      },
    });
    expect(result).toMatchObject({ approvalStatus: "PENDING", isApproved: false });
    update.mockRejectedValueOnce({ code: "P2025" });
    await expect(service.applyForMembership(member(), input)).rejects.toMatchObject({
      response: { code: "APPLICATION_UNAVAILABLE" },
    });
  });

  it("creates a guest on first WeChat login and leaves existing approval untouched", async () => {
    const upsert = vi.fn().mockResolvedValue({ ...member(), isApproved: 3, guildNickname: null });
    const service = createService({ user: { upsert }, authSession: { create: vi.fn().mockResolvedValue({ id: 1n }) } });
    vi.stubEnv("WECHAT_APP_ID", "test");
    vi.stubEnv("WECHAT_APP_SECRET", "test");
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(Response.json({ openid: "sample" })));
    try {
      const result = await service.loginWithWechat({ code: "sample" });
      expect(result.user).toMatchObject({ approvalStatus: "GUEST", isApproved: false });
      expect(upsert.mock.calls[0][0].create.isApproved).toBe(3);
      expect(upsert.mock.calls[0][0].update).not.toHaveProperty("isApproved");
    } finally {
      vi.unstubAllGlobals();
      vi.unstubAllEnvs();
    }
  });

  it("fills a missing WeChat name once", async () => {
    const updateMany = vi.fn().mockResolvedValue({ count: 1 });
    const findUnique = vi.fn().mockResolvedValue({
      id: 7n,
      name: null,
      guildNickname: null,
      wxNickname: "微信成员",
      avatar: null,
      privilege: 0,
      isApproved: 0,
      rejectReason: null,
      status: 1,
    });
    const service = createService({ user: { updateMany, findUnique } });

    const result = await service.updateWechatProfile(7n, { wxNickname: "微信成员" });

    expect(updateMany).toHaveBeenCalledWith({
      where: { id: 7n, wxNickname: null },
      data: { wxNickname: "微信成员" },
    });
    expect(result.wxNickname).toBe("微信成员");
  });

  it("does not overwrite an authorized avatar", async () => {
    const service = createService({ user: { updateMany: vi.fn().mockResolvedValue({ count: 0 }) } });

    await expect(service.updateAvatar(7n, "https://cdn.example.com/avatar.jpg")).rejects.toMatchObject({
      response: { message: "微信头像已经授权，不能再次修改" },
    });
  });

  it("rejects a refresh token already rotated by another request", async () => {
    const updateMany = vi.fn().mockResolvedValue({ count: 0 });
    const service = createService({
      authSession: {
        findUnique: vi.fn().mockResolvedValue({
          id: 1n,
          revokedAt: null,
          refreshExpiresAt: new Date(Date.now() + 60000),
          user: {
            id: 7n,
            name: "Member",
            guildNickname: null,
            wxNickname: null,
            privilege: 0,
            isApproved: 1,
            status: 1,
          },
        }),
        updateMany,
      },
    });
    await expect(service.refresh("refresh-token")).rejects.toMatchObject({
      response: { code: "REFRESH_TOKEN_INVALID" },
    });
    expect(updateMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({ refreshTokenHash: hash("refresh-token"), revokedAt: null }),
      }),
    );
  });
  it("scans only a pending, unexpired session with the correct nonce", async () => {
    const updateMany = vi.fn().mockResolvedValue({ count: 1 });
    const service = createService({ loginSession: { updateMany } });

    await expect(service.scanQr("login-no", "nonce", member())).resolves.toEqual({ status: "SCANNED" });
    expect(updateMany).toHaveBeenCalledWith({
      where: {
        loginNo: "login-no",
        nonceHash: hash("nonce"),
        status: 0,
        expireAt: { gt: expect.any(Date) },
      },
      data: { status: 1, userId: 7n, scannedAt: expect.any(Date) },
    });
  });

  it("rejects a QR session after the atomic state transition loses the race", async () => {
    const service = createService({ loginSession: { updateMany: vi.fn().mockResolvedValue({ count: 0 }) } });

    await expect(service.scanQr("login-no", "nonce", member())).rejects.toMatchObject({
      response: { code: "QR_SESSION_INVALID" },
    });
  });

  it("consumes a confirmed browser session once and creates a web session", async () => {
    const updateMany = vi.fn().mockResolvedValue({ count: 1 });
    const authSessionCreate = vi.fn().mockImplementation(({ data }) => ({ id: 33n, ...data }));
    const transaction = { loginSession: { updateMany }, authSession: { create: authSessionCreate } };
    const service = createService({
      loginSession: {
        findFirst: vi.fn().mockResolvedValue({
          id: 11n,
          userId: 7n,
          status: 2,
          expireAt: new Date(Date.now() + 60_000),
          consumedAt: null,
        }),
      },
      $transaction: vi.fn(async (fn: (tx: typeof transaction) => unknown) => fn(transaction)),
    });

    const result = await service.pollQr("login-no", "a".repeat(43));

    expect(result.status).toBe("CONFIRMED");
    expect(updateMany).toHaveBeenCalledWith({
      where: { id: 11n, status: 2, consumedAt: null, expireAt: { gt: expect.any(Date) }, user: { status: 1 } },
      data: { consumedAt: expect.any(Date) },
    });
    expect(authSessionCreate).toHaveBeenCalledOnce();
  });

  it("rejects a missing browser secret before querying the database", async () => {
    const findFirst = vi.fn();
    const service = createService({ loginSession: { findFirst } });
    await expect(service.pollQr("login-no", "")).rejects.toMatchObject({
      response: { code: "QR_SESSION_INVALID" },
    });
    expect(findFirst).not.toHaveBeenCalled();
  });

  it("does not issue a session when the QR code expires during consumption", async () => {
    const authSessionCreate = vi.fn();
    const transaction = {
      loginSession: { updateMany: vi.fn().mockResolvedValue({ count: 0 }) },
      authSession: { create: authSessionCreate },
    };
    const service = createService({
      loginSession: {
        findFirst: vi.fn().mockResolvedValue({
          id: 11n,
          userId: 7n,
          status: 2,
          expireAt: new Date(Date.now() + 1000),
          consumedAt: null,
        }),
      },
      $transaction: vi.fn(async (fn: (tx: typeof transaction) => unknown) => fn(transaction)),
    });
    await expect(service.pollQr("login-no", "a".repeat(43))).rejects.toMatchObject({
      response: { code: "QR_SESSION_INVALID" },
    });
    expect(authSessionCreate).not.toHaveBeenCalled();
  });
});

function member() {
  return {
    id: 7n,
    name: "Member",
    wxNickname: "微信成员",
    guildNickname: "公会成员",
    privilege: 0 as const,
    isApproved: true,
    profileComplete: true,
    status: 1,
  };
}

function createService(prisma: Record<string, unknown>) {
  return new AuthService(prisma as unknown as PrismaService);
}
