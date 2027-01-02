import { HR_GROUP } from "@ttz/contracts";
import { LOCAL_DEV_OPENID_PREFIX } from "./local-dev-auth.constants";

export function hasLoginProfile(user: { openid: string; wxNickname: string | null; avatar: string | null }) {
  return (
    Boolean(user.wxNickname?.trim() && user.avatar) ||
    (process.env.NODE_ENV === "development" &&
      process.env.ALLOW_LOCAL_DEV_LOGIN === "true" &&
      user.openid.startsWith(LOCAL_DEV_OPENID_PREFIX))
  );
}

export const activeMemberships = {
  groupMemberships: { where: { group: { isActive: 1 } }, select: { groupId: true, group: { select: { code: true } } } },
} as const;
export type Memberships = { groupMemberships?: { groupId: bigint; group: { code: string } }[] };
export function activeGroupIds(user: Memberships) {
  return (user.groupMemberships ?? [])
    .filter(({ groupId, group }) => String(groupId) !== HR_GROUP.id || group.code === HR_GROUP.code)
    .map(({ groupId }) => String(groupId));
}
