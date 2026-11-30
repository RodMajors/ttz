import type { AnnouncementInput } from "@ttz/contracts";

/** 公告领域状态与数据库整数值之间的映射。 */
export const ANNOUNCEMENT_STATUS_CODE = {
  DRAFT: 0,
  ACTIVE: 1,
  ARCHIVED: 2,
} as const satisfies Record<AnnouncementInput["status"], number>;

/** 数据库公告状态码到 API 状态名称的映射。 */
export const ANNOUNCEMENT_STATUS_NAME = ["DRAFT", "ACTIVE", "ARCHIVED"] as const;

/** 数据库存储的公告受众类型。 */
export const ANNOUNCEMENT_AUDIENCE_CODE = {
  ALL: 0,
  GROUPS: 1,
} as const;

/** 公告管理权限的最低等级。 */
export const ANNOUNCEMENT_MANAGE_PRIVILEGE = 1;
