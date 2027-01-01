import { HR_GROUP } from "@ttz/contracts";

export const activeMemberships = {
  groupMemberships: { where: { group: { isActive: 1 } }, select: { groupId: true, group: { select: { code: true } } } },
} as const;
export type Memberships = { groupMemberships?: { groupId: bigint; group: { code: string } }[] };
export function activeGroupIds(user: Memberships) {
  return (user.groupMemberships ?? [])
    .filter(({ groupId, group }) => String(groupId) !== HR_GROUP.id || group.code === HR_GROUP.code)
    .map(({ groupId }) => String(groupId));
}
