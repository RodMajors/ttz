import type { ExecutionContext } from "@nestjs/common";
import { Reflector } from "@nestjs/core";
import { HR_ACCESS, hasAccess } from "@ttz/contracts";
import { describe, expect, it, vi } from "vitest";
import { PRIVILEGE_OR_GUILD_GROUP_KEY } from "./auth.decorators";
import { activeGroupIds } from "./membership";
import { PrivilegeGuard } from "./privilege.guard";

describe("PrivilegeGuard guild-group grants", () => {
  it("mirrors the HR grant for client navigation without granting broader admin access", () => {
    const member = {
      privilege: 0,
      guildGroupIds: activeGroupIds({ groupMemberships: [{ groupId: 2n, group: { code: "hr" } }] }),
    };
    expect(hasAccess(member, HR_ACCESS)).toBe(true);
    expect(hasAccess(member, { minPrivilege: 1 })).toBe(false);
    expect(hasAccess({ privilege: 1 }, HR_ACCESS)).toBe(true);
    const other = activeGroupIds({
      groupMemberships: [
        { groupId: 2n, group: { code: "other" } },
        { groupId: 1n, group: { code: "hr" } },
      ],
    });
    expect(hasAccess({ privilege: 0, guildGroupIds: other }, HR_ACCESS)).toBe(false);
    expect(hasAccess(undefined, HR_ACCESS)).toBe(false);
  });
  function guard(user: { id: bigint; privilege: number } | undefined, group: { id: bigint } | null) {
    const handler = () => undefined;
    const context = {
      getHandler: () => handler,
      getClass: () => class TestController {},
      switchToHttp: () => ({ getRequest: () => ({ user, query: {}, authorizedGuildGroups: [] }) }),
    } as unknown as ExecutionContext;
    const reflector = new Reflector();
    reflector.getAllAndOverride = vi.fn((key: string | object) =>
      key === PRIVILEGE_OR_GUILD_GROUP_KEY ? { level: 1 as const, groupCode: "hr", groupId: "2" } : undefined,
    ) as typeof reflector.getAllAndOverride;
    const findFirst = vi.fn().mockResolvedValue(group);
    return {
      instance: new PrivilegeGuard(reflector, { guildGroup: { findFirst } } as never),
      context,
      findFirst,
      handler,
    };
  }

  it("requires the exact active HR group membership for a member", async () => {
    const value = guard({ id: 41n, privilege: 0 }, { id: 2n });
    await expect(value.instance.canActivate(value.context)).resolves.toBe(true);
    expect(value.findFirst).toHaveBeenCalledWith({
      where: { id: 2n, code: "hr", isActive: 1, members: { some: { userId: 41n } } },
      select: { id: true },
    });
  });

  it("does not grant access for a non-HR group or an absent membership", async () => {
    const value = guard({ id: 41n, privilege: 0 }, null);
    await expect(value.instance.canActivate(value.context)).rejects.toMatchObject({
      response: { code: "GUILD_GROUP_REQUIRED" },
    });
  });

  it("does not query the HR group for an administrator", async () => {
    const value = guard({ id: 41n, privilege: 1 }, null);
    await expect(value.instance.canActivate(value.context)).resolves.toBe(true);
    expect(value.findFirst).not.toHaveBeenCalled();
  });

  it("keeps ordinary member listing separate from privileged pending listing", async () => {
    const handler = () => undefined;
    const reflector = new Reflector();
    reflector.getAllAndOverride = vi.fn((key: string | object) =>
      key === PRIVILEGE_OR_GUILD_GROUP_KEY
        ? ({ level: 1, groupCode: "hr", groupId: "2", whenQuery: "includeUnapproved" } as never)
        : undefined,
    ) as typeof reflector.getAllAndOverride;
    const findFirst = vi.fn().mockResolvedValue(null);
    const context = {
      getHandler: () => handler,
      getClass: () => class TestController {},
      switchToHttp: () => ({
        getRequest: () => ({ user: { id: 42n, privilege: 0 }, query: { includeUnapproved: "false" } }),
      }),
    } as unknown as ExecutionContext;
    const instance = new PrivilegeGuard(reflector, { guildGroup: { findFirst } } as never);
    await expect(instance.canActivate(context)).resolves.toBe(true);
    expect(findFirst).not.toHaveBeenCalled();
  });
});
