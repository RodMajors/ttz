import { createParamDecorator, type ExecutionContext, SetMetadata } from "@nestjs/common";
import type { AuthRequest, AuthUser } from "./auth.types";

export const IS_PUBLIC_KEY = "ttz:is-public";
export const Public = () => SetMetadata(IS_PUBLIC_KEY, true);

export const ALLOW_UNAPPROVED_KEY = "ttz:allow-unapproved";
export const AllowUnapproved = () => SetMetadata(ALLOW_UNAPPROVED_KEY, true);

export const MIN_PRIVILEGE_KEY = "ttz:min-privilege";
export const MinPrivilege = (level: 1 | 2) => SetMetadata(MIN_PRIVILEGE_KEY, level);

export const PRIVILEGE_OR_GUILD_GROUP_KEY = "ttz:privilege-or-guild-group";
export type PrivilegeOrGuildGroupRequirement = {
  level: 1 | 2;
  groupCode: string;
  groupId?: string;
  whenQuery?: string;
};
export const RequirePrivilegeOrGuildGroup = (
  level: 1 | 2,
  groupCode: string,
  options: Pick<PrivilegeOrGuildGroupRequirement, "groupId" | "whenQuery"> = {},
) =>
  SetMetadata(PRIVILEGE_OR_GUILD_GROUP_KEY, {
    level,
    groupCode,
    ...options,
  } satisfies PrivilegeOrGuildGroupRequirement);

export const CurrentUser = createParamDecorator((_data: unknown, context: ExecutionContext): AuthUser => {
  const user = context.switchToHttp().getRequest<AuthRequest>().user;
  if (!user) throw new Error("Authenticated user is missing from the request");
  return user;
});
