import { isSameOrAfter } from "@ttz/time";
import { z } from "zod";

export const idSchema = z.string().regex(/^\d+$/, "ID 必须为正整数");
export const isoDateTimeSchema = z.iso.datetime({ offset: true });
export const pageQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(20),
});

export const privilegeSchema = z.union([z.literal(0), z.literal(1), z.literal(2)]);
export type Privilege = z.infer<typeof privilegeSchema>;

export const wechatCodeLoginSchema = z.object({
  code: z.string().trim().min(6).max(128),
  wxNickname: z.string().trim().min(1).max(255).optional(),
  guildNickname: z.string().trim().min(1).max(255).optional(),
});
export type WechatCodeLoginInput = z.infer<typeof wechatCodeLoginSchema>;

export const memberProfileSchema = z.object({
  name: z.string().trim().min(1).max(255).nullable().optional(),
  guildNickname: z.string().trim().min(1).max(255),
});
export type MemberProfileInput = z.infer<typeof memberProfileSchema>;
export const wechatProfileSchema = z.object({ wxNickname: z.string().trim().min(1).max(255) });
export type WechatProfileInput = z.infer<typeof wechatProfileSchema>;

export const refreshTokenSchema = z.object({ refreshToken: z.string().trim().min(32).max(256) });
export const qrSessionProofSchema = z.object({ nonce: z.string().trim().min(32).max(256) });
export const authUserSchema = z.object({
  id: idSchema,
  name: z.string(),
  wxNickname: z.string().nullable(),
  guildNickname: z.string().nullable(),
  avatar: z.string().nullable(),
  privilege: privilegeSchema,
  guildGroupIds: z.array(idSchema).default([]),
  isApproved: z.boolean(),
  approvalStatus: z.enum(["PENDING", "APPROVED", "REJECTED"]),
  rejectReason: z.string().nullable(),
  profileComplete: z.boolean(),
  status: z.number().int(),
});
export type AuthUserDto = z.infer<typeof authUserSchema>;
export const HR_GROUP = { id: "2", code: "hr" } as const;
export const HR_ACCESS = { minPrivilege: 1, groupId: HR_GROUP.id } as const;
export interface AccessRule {
  minPrivilege?: 1 | 2;
  groupId?: string;
}
export function hasAccess(
  user: { privilege: number; guildGroupIds?: readonly string[] } | null | undefined,
  rule: AccessRule,
) {
  if (!rule.minPrivilege && !rule.groupId) return true;
  return Boolean(
    user &&
      ((rule.minPrivilege && user.privilege >= rule.minPrivilege) ||
        (rule.groupId && user.guildGroupIds?.includes(rule.groupId))),
  );
}
export const publicGuildRosterSchema = z.array(
  z.object({
    name: z.string(),
    className: z.string(),
    classColor: z.string().nullable(),
    activeSpecName: z.string().nullable(),
    role: z.enum(["TANK", "HEALER", "DPS"]).nullable(),
  }),
);
export type PublicRosterMember = z.infer<typeof publicGuildRosterSchema>[number];
export const hrContactOwnerSchema = z.object({ id: idSchema, displayName: z.string() });
export const hrContactConfigSchema = z.object({
  id: z.literal("1"),
  assetKey: z.string(),
  qrUrl: z.url(),
  ownerUserId: idSchema,
  owner: hrContactOwnerSchema,
  updatedAt: isoDateTimeSchema,
  updatedBy: hrContactOwnerSchema,
});
export const hrContactHistorySchema = z.array(
  z.object({
    id: idSchema,
    assetKey: z.string(),
    qrUrl: z.url(),
    owner: hrContactOwnerSchema,
    changedBy: hrContactOwnerSchema,
    changedAt: isoDateTimeSchema,
  }),
);
export const publicHrContactSchema = z.object({ qrUrl: z.url(), ownerName: z.string() }).nullable();
export const hrContactUpsertSchema = z.object({ ownerUserId: idSchema }).strict();
const videoLink = z
  .url({ protocol: /^https$/ })
  .max(2048)
  .refine((value) => {
    if (!URL.canParse(value)) return false;
    const url = new URL(value);
    return !url.username && !url.password;
  }, "视频链接不能包含账号或密码");
export const raidHighlightSchema = z.object({
  id: idSchema,
  progressPlanId: idSchema,
  bossId: idSchema,
  raidName: z.string(),
  season: z.string(),
  bossName: z.string(),
  assetKey: z.string(),
  imageUrl: z.url(),
  videoUrl: videoLink.nullable(),
  isDefault: z.boolean(),
});
export const raidHighlightListSchema = z.array(raidHighlightSchema);
export const publicRaidHighlightsSchema = z.array(raidHighlightSchema.omit({ assetKey: true, isDefault: true }));
export type PublicHighlight = z.infer<typeof publicRaidHighlightsSchema>[number];
export const raidHighlightInputSchema = z
  .object({
    progressPlanId: idSchema,
    bossId: idSchema,
    videoUrl: videoLink.nullable().optional(),
    isDefault: z.union([z.boolean(), z.enum(["true", "false"]).transform((value) => value === "true")]).default(false),
  })
  .strict();
export const raidHighlightUpdateSchema = z
  .object({ videoUrl: videoLink.nullable().optional(), isDefault: z.boolean().optional() })
  .strict()
  .refine((v) => v.videoUrl !== undefined || v.isDefault !== undefined, "未指定要更新的内容");
export const raidHighlightDeleteResultSchema = z.object({ deleted: z.literal(true) });
export type RaidHighlightInputDto = z.infer<typeof raidHighlightInputSchema>;
export type RaidHighlightUpdateDto = z.infer<typeof raidHighlightUpdateSchema>;
export const localDevAccountListSchema = z.array(authUserSchema);
export const authSessionResultSchema = z.object({
  sessionId: idSchema,
  accessToken: z.string(),
  refreshToken: z.string().optional(),
  accessExpiresAt: isoDateTimeSchema,
  refreshExpiresAt: isoDateTimeSchema.optional(),
  user: authUserSchema,
});
export const authLogoutResultSchema = z.object({ loggedOut: z.literal(true) });

export const qrSessionSchema = z.object({
  loginNo: z.string(),
  nonce: z.string(),
  browserSecret: z.string(),
  expiresAt: isoDateTimeSchema,
  miniappPath: z.string(),
});
export const qrSessionStatusSchema = z.object({
  status: z.enum(["PENDING", "SCANNED", "CONFIRMED", "EXPIRED", "CANCELLED"]),
});

export const attendanceStatusSchema = z.enum([
  "UNKNOWN",
  "PRESENT",
  "LATE",
  "EXCUSED_ABSENCE",
  "UNEXCUSED_ABSENCE",
  "BENCH",
  "NOT_SIGNED_UP",
]);
export type AttendanceStatus = z.infer<typeof attendanceStatusSchema>;
export const effectiveAttendanceStatuses = ["PRESENT", "LATE"] as const satisfies readonly AttendanceStatus[];

export const activityStatusSchema = z.enum(["DRAFT", "PUBLISHED", "FINISHED", "CANCELLED"]);
export type ActivityStatus = z.infer<typeof activityStatusSchema>;
export const activityLifecycleStatusSchema = z.enum([
  "DRAFT",
  "SIGNUP_OPEN",
  "PREPARATION",
  "GATHERING",
  "IN_PROGRESS",
  "COMPLETED",
  "CANCELLED",
]);
export type ActivityLifecycleStatus = z.infer<typeof activityLifecycleStatusSchema>;
const dateOnlySchema = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/)
  .refine((value) => {
    const parsed = new Date(`${value}T00:00:00.000Z`);
    return !Number.isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value;
  }, "日期格式无效");
export const activityListQuerySchema = pageQuerySchema
  .extend({
    status: activityStatusSchema.optional(),
    search: z.string().trim().max(100).optional(),
    startDate: dateOnlySchema.optional(),
    endDate: dateOnlySchema.optional(),
    raidId: idSchema.optional(),
    bossId: idSchema.optional(),
  })
  .superRefine((value, context) => {
    if (value.startDate && value.endDate && value.startDate > value.endDate) {
      context.addIssue({ code: "custom", path: ["endDate"], message: "结束日期不能早于开始日期" });
    }
  });
export type ActivityListQuery = z.infer<typeof activityListQuerySchema>;

export const roleSchema = z.enum(["TANK", "HEALER", "MELEE", "RANGED"]);
export type Role = z.infer<typeof roleSchema>;
export type GameRole = Role;

export const notificationPreferenceSchema = z.object({
  activityPublished: z.boolean(),
  signupResult: z.boolean(),
  beforeTeamUp: z.boolean(),
  activityCancelled: z.boolean(),
});
export type NotificationPreference = z.infer<typeof notificationPreferenceSchema>;

export const signupIntentSchema = z.enum(["SIGNUP", "SUBSTITUTE", "LEAVE"]);
export type SignupIntent = z.infer<typeof signupIntentSchema>;

export const signupStatusSchema = z.enum(["PENDING", "CONFIRMED", "BENCH", "CANCELLED", "REJECTED", "LEAVE"]);
export type SignupStatus = z.infer<typeof signupStatusSchema>;

export const activityTypeCodeSchema = z.enum([
  "raid_progress",
  "raid_farm",
  "mythic_plus_push",
  "mythic_plus_vault",
  "casual",
]);
export type ActivityTypeCode = z.infer<typeof activityTypeCodeSchema>;

const publicMemberMainCharacterSchema = z.object({
  id: idSchema,
  name: z.string(),
  realm: z.string(),
  className: z.string(),
  classIconUrl: z.string().url().nullable(),
  classColor: z.string().nullable(),
  raceName: z.string().nullable(),
  activeSpecName: z.string().nullable(),
  itemLevel: z.number().int().nullable(),
  averageItemLevel: z.number().int().nullable(),
  isMain: z.boolean(),
});
export const publicMemberSummarySchema = z.object({
  id: idSchema,
  name: z.string(),
  avatar: z.string().url().nullable(),
  mainCharacter: publicMemberMainCharacterSchema.nullable(),
});
export type PublicMemberSummary = z.infer<typeof publicMemberSummarySchema>;
export type UserSummary = PublicMemberSummary;

export const activitySummarySchema = z.object({
  id: idSchema,
  name: z.string(),
  type: activityTypeCodeSchema,
  typeName: z.string(),
  status: activityStatusSchema,
  lifecycleStatus: activityLifecycleStatusSchema,
  beginAt: isoDateTimeSchema,
  teamUpAt: isoDateTimeSchema,
  maxPlayers: z.number().int().positive().nullable(),
  signupDeadline: isoDateTimeSchema.nullable(),
  signupCount: z.number().int().nonnegative(),
  confirmedCount: z.number().int().nonnegative(),
  raidName: z.string().nullable(),
  raidIcon: z.string().url().nullable(),
  dungeonName: z.string().nullable(),
  dungeonIcon: z.string().url().nullable(),
  keyLevel: z.number().int().nullable(),
  creator: publicMemberSummarySchema,
  canManage: z.boolean(),
  mySignupStatus: signupStatusSchema.nullable(),
  isSignupOpen: z.boolean(),
});
export type ActivitySummary = z.infer<typeof activitySummarySchema>;
export type ActivityListItem = ActivitySummary;

export const activityListSchema = z.object({
  items: z.array(activitySummarySchema),
  pagination: z.object({ page: z.number(), pageSize: z.number(), total: z.number() }),
});
export type ActivityList = z.infer<typeof activityListSchema>;

export const characterSummarySchema = z.object({
  id: idSchema,
  userId: idSchema,
  name: z.string(),
  realm: z.string(),
  serverSlug: z.string(),
  serverRegion: z.string(),
  classId: z.number().int(),
  className: z.string(),
  classIconUrl: z.string().url().nullable(),
  classColor: z
    .string()
    .regex(/^#[0-9a-fA-F]{6}$/)
    .nullable(),
  raceId: z.number().int().nullable(),
  raceName: z.string().nullable(),
  gender: z.string().nullable(),
  faction: z.number().int().nullable(),
  guildName: z.string().nullable(),
  guildServerName: z.string().nullable(),
  guildServerSlug: z.string().nullable(),
  activeSpecName: z.string().nullable(),
  level: z.number().int().nullable(),
  activeTitle: z.string().nullable(),
  serverTypeName: z.string().nullable(),
  isMain: z.boolean(),
  isRetired: z.boolean(),
  itemLevel: z.number().int().nullable(),
  averageItemLevel: z.number().int().nullable(),
  lastLoginAt: isoDateTimeSchema.nullable(),
  achievementPoints: z.number().int().nullable(),
  verificationStatus: z.enum(["UNVERIFIED", "PENDING", "VERIFIED", "REJECTED"]),
  verificationEvidence: z.string().nullable(),
  wclId: idSchema,
  wclCanonicalId: idSchema,
  availableSpecs: z.array(
    z.object({
      id: z.number().int(),
      name: z.string(),
      iconUrl: z.string().url().nullable(),
      role: roleSchema.nullable(),
    }),
  ),
});
export type CharacterSummary = z.infer<typeof characterSummarySchema>;
export type CharacterClassSummary = Pick<CharacterSummary, "classId" | "className" | "classColor" | "classIconUrl">;
export type CharacterRaceSummary = Pick<CharacterSummary, "raceId" | "raceName" | "faction" | "gender">;
export type CharacterSpecialization = CharacterSummary["availableSpecs"][number];
export const characterListSchema = z.array(characterSummarySchema);
export const publicCharacterSchema = characterSummarySchema.omit({
  verificationEvidence: true,
  wclId: true,
  wclCanonicalId: true,
});
export const publicMemberProfileSchema = publicMemberSummarySchema.extend({
  guildNickname: z.string().nullable(),
  wxNickname: z.string().nullable(),
  characters: z.array(publicCharacterSchema),
});
export type PublicMemberProfile = z.infer<typeof publicMemberProfileSchema>;
export const memberManagementProfileSchema = publicMemberProfileSchema.extend({
  approvalStatus: z.enum(["PENDING", "APPROVED", "REJECTED"]),
  privilege: privilegeSchema,
  reviewedAt: isoDateTimeSchema.nullable(),
  rejectReason: z.string().nullable(),
  groups: z.array(z.object({ id: idSchema, name: z.string(), code: z.string() })),
});
export type MemberManagementProfile = z.infer<typeof memberManagementProfileSchema>;
export const memberManagementEventSchema = z.object({
  id: idSchema,
  actor: publicMemberSummarySchema,
  action: z.enum([
    "MEMBER_APPROVED",
    "MEMBER_REJECTED",
    "MEMBERSHIP_REVOKED",
    "MEMBER_STATUS_CHANGED",
    "MEMBER_PRIVILEGE_CHANGED",
    "GROUP_JOINED",
    "GROUP_LEFT",
    "CHARACTER_VERIFICATION_APPROVED",
    "CHARACTER_VERIFICATION_REJECTED",
  ]),
  details: z.string().nullable(),
  createdAt: isoDateTimeSchema,
});
export const memberManagementHistorySchema = z.array(memberManagementEventSchema);
export type MemberManagementEvent = z.infer<typeof memberManagementEventSchema>;
export const characterSearchQuerySchema = z.object({ search: z.string().trim().min(1).max(100) });
export const characterSearchResultsSchema = z.array(
  z.object({ memberName: z.string(), character: characterSummarySchema }),
);

export const activitySignupSchema = z.object({
  id: idSchema,
  userId: idSchema,
  memberName: z.string(),
  member: publicMemberSummarySchema,
  character: characterSummarySchema.nullable(),
  signupIntent: signupIntentSchema,
  leaveReason: z.string().nullable(),
  preferredRole: roleSchema.nullable(),
  preferredSpecId: z.number().int().nullable(),
  groupNo: z.number().int().nullable(),
  orderIndex: z.number().int(),
  status: signupStatusSchema,
  note: z.string().nullable(),
  officerNote: z.string().nullable().optional(),
  decisionReason: z.string().nullable().optional(),
  signedUpAt: isoDateTimeSchema,
  choices: z.array(
    z.object({
      character: characterSummarySchema,
      specId: z.number().int(),
      priority: z.number().int(),
    }),
  ),
});
export type ActivitySignup = z.infer<typeof activitySignupSchema>;

export const activityTeamSeatSchema = z.object({
  groupNo: z.number().int().min(1).max(8),
  positionNo: z.number().int().min(1).max(5),
  signupId: idSchema.nullable(),
  userName: z.string().nullable(),
  characterName: z.string().nullable(),
  realmName: z.string().nullable(),
  classId: z.number().int().nullable(),
  className: z.string().nullable(),
  specName: z.string().nullable(),
});
export const activityTeamLayoutSchema = z.object({
  id: idSchema,
  revision: z.number().int().min(1),
  groupCount: z.number().int().min(1).max(8),
  seatsPerGroup: z.number().int().min(1).max(5),
  status: z.enum(["EDITING", "LOCKED"]),
  needsReview: z.boolean(),
  lockedAt: isoDateTimeSchema.nullable(),
  seats: z.array(activityTeamSeatSchema),
});
export const activityTeamLayoutSaveSchema = z
  .strictObject({
    revision: z.number().int().min(1),
    assignments: z
      .array(
        z.strictObject({
          groupNo: z.number().int().min(1).max(8),
          positionNo: z.number().int().min(1).max(5),
          signupId: idSchema,
        }),
      )
      .max(40),
  })
  .superRefine((value, context) => {
    const positions = value.assignments.map(({ groupNo, positionNo }) => `${groupNo}:${positionNo}`);
    if (new Set(positions).size !== positions.length) {
      context.addIssue({ code: "custom", path: ["assignments"], message: "团队位置不能重复" });
    }
    const signupIds = value.assignments.map(({ signupId }) => signupId);
    if (new Set(signupIds).size !== signupIds.length) {
      context.addIssue({ code: "custom", path: ["assignments"], message: "同一报名不能重复占据多个团队位置" });
    }
  });
export type ActivityTeamLayoutSaveInput = z.infer<typeof activityTeamLayoutSaveSchema>;
export const activityTeamLayoutSaveResultSchema = z.object({
  layoutId: idSchema,
  revision: z.number().int().positive(),
  updated: z.boolean(),
});
export type ActivityTeamLayoutSaveResult = z.infer<typeof activityTeamLayoutSaveResultSchema>;

/** 写操作返回活动或报名资源主键的统一响应。 */
export const activityIdResultSchema = z.object({ id: idSchema });
export type ActivityIdResult = z.infer<typeof activityIdResultSchema>;

/** 当前用户取消报名后的确认结果。 */
export const activitySignupCancelledResultSchema = z.object({ cancelled: z.boolean() });
export type ActivitySignupCancelledResult = z.infer<typeof activitySignupCancelledResultSchema>;

/** 名单锁定/解锁接口返回的锁定时间。 */
export const activityRosterLockResultSchema = z.object({ rosterLockedAt: isoDateTimeSchema.nullable() });
export type ActivityRosterLockResult = z.infer<typeof activityRosterLockResultSchema>;

export const activityBulkConfirmResultSchema = z.object({ confirmedCount: z.number().int().nonnegative() });
export type ActivityBulkConfirmResult = z.infer<typeof activityBulkConfirmResultSchema>;

export const activityDetailSchema = z.object({
  id: idSchema,
  name: z.string(),
  type: activityTypeCodeSchema,
  typeName: z.string(),
  status: activityStatusSchema,
  lifecycleStatus: activityLifecycleStatusSchema,
  description: z.string().nullable(),
  passphrase: z.string().nullable(),
  beginAt: isoDateTimeSchema,
  endAt: isoDateTimeSchema,
  teamUpAt: isoDateTimeSchema,
  signupDeadline: isoDateTimeSchema.nullable(),
  maxPlayers: z.number().int().nullable(),
  tankSlots: z.number().int().nullable(),
  healerSlots: z.number().int().nullable(),
  meleeSlots: z.number().int().nullable(),
  rangedSlots: z.number().int().nullable(),
  rosterLockedAt: isoDateTimeSchema.nullable(),
  version: z.number().int(),
  creator: publicMemberSummarySchema,
  canManage: z.boolean(),
  canSignup: z.boolean(),
  canChangeMySignup: z.boolean(),
  mySignup: activitySignupSchema.nullable(),
  signups: z.array(activitySignupSchema),
  signupTargetMembers: z.array(publicMemberSummarySchema),
  teamLayout: activityTeamLayoutSchema.nullable(),
  inviter: characterSummarySchema.nullable(),
  raid: z.lazy(() => raidActivityDetailSchema).nullable(),
  mythicPlus: z
    .object({
      dungeonId: idSchema,
      dungeonName: z.string(),
      dungeonIcon: z.string().url().nullable(),
      dungeonBackground: z.string().url().nullable(),
      keyLevel: z.number().int(),
    })
    .nullable(),
});
export type ActivityDetail = z.infer<typeof activityDetailSchema>;

/** 确认/替补最终名单及其并发版本和锁定信息。 */
export const activityRosterSchema = z.object({
  entries: z.array(activitySignupSchema),
  canManage: z.boolean(),
  version: z.number().int(),
  lockedAt: isoDateTimeSchema.nullable(),
});
export type ActivityRoster = z.infer<typeof activityRosterSchema>;

const activityFieldsSchema = z.object({
  name: z.string().trim().min(2).max(64),
  type: activityTypeCodeSchema,
  description: z.string().trim().max(10_000).optional(),
  passphrase: z.string().trim().max(255).nullable().optional(),
  inviterId: idSchema.nullable().optional(),
  beginAt: isoDateTimeSchema,
  teamUpAt: isoDateTimeSchema.optional(),
  signupDeadline: isoDateTimeSchema,
  durationMinutes: z.number().int().min(30).max(1440).multipleOf(30).default(120),
  maxPlayers: z.number().int().min(1).max(100).nullable().optional(),
  tankSlots: z.number().int().min(0).max(100).nullable().optional(),
  healerSlots: z.number().int().min(0).max(100).nullable().optional(),
  meleeSlots: z.number().int().min(0).max(100).nullable().optional(),
  rangedSlots: z.number().int().min(0).max(100).nullable().optional(),
  raid: z
    .object({
      raidId: idSchema.optional(),
      progressPlanId: idSchema.nullable().optional(),
      difficulty: z.enum(["HEROIC", "MYTHIC", "UNSPECIFIED"]).optional(),
      targets: z
        .array(
          z.object({
            bossId: idSchema,
            orderIndex: z.number().int().min(0).max(100),
            targetCount: z.number().int().min(1).max(100).nullable().optional(),
            strategyId: idSchema.nullable().optional(),
          }),
        )
        .min(1)
        .max(20),
    })
    .optional(),
  mythicPlus: z
    .object({
      dungeonId: idSchema,
      keyLevel: z.number().int().min(1).max(100),
    })
    .optional(),
});

export const createActivitySchema = activityFieldsSchema.superRefine((value, context) => {
  const isRaid = value.type === "raid_progress" || value.type === "raid_farm";
  const isMythicPlus = value.type === "mythic_plus_push" || value.type === "mythic_plus_vault";
  if (isRaid && !value.raid)
    context.addIssue({ code: "custom", path: ["raid"], message: "团本活动必须选择指定团本或进度计划以及目标 Boss" });
  if (!isRaid && value.raid)
    context.addIssue({ code: "custom", path: ["raid"], message: "只有团本活动可以配置 Boss 目标" });
  if (isMythicPlus && !value.mythicPlus)
    context.addIssue({ code: "custom", path: ["mythicPlus"], message: "大秘境活动必须选择赛季地下城和层数" });
  if (!isMythicPlus && value.mythicPlus)
    context.addIssue({ code: "custom", path: ["mythicPlus"], message: "只有大秘境活动可以配置地下城和层数" });
  if (value.raid) {
    if (!value.raid.raidId && !value.raid.progressPlanId) {
      context.addIssue({ code: "custom", path: ["raid", "raidId"], message: "请选择进度计划或指定团本" });
    }
    const bossIds = value.raid.targets.map((target) => target.bossId);
    if (new Set(bossIds).size !== bossIds.length) {
      context.addIssue({ code: "custom", path: ["raid", "targets"], message: "同一活动不能重复选择 Boss" });
    }
  }
  const beginAt = new Date(value.beginAt);
  if (isSameOrAfter(value.signupDeadline, beginAt)) {
    context.addIssue({ code: "custom", path: ["signupDeadline"], message: "报名截止时间必须早于活动开始时间" });
  }
  if (value.teamUpAt && isSameOrAfter(value.teamUpAt, beginAt)) {
    context.addIssue({ code: "custom", path: ["teamUpAt"], message: "集合时间必须早于活动开始时间" });
  }
  const effectiveTeamUpAt = value.teamUpAt ? new Date(value.teamUpAt) : new Date(beginAt.getTime() - 20 * 60_000);
  if (isSameOrAfter(value.signupDeadline, effectiveTeamUpAt)) {
    context.addIssue({ code: "custom", path: ["signupDeadline"], message: "报名截止时间必须早于集合时间" });
  }
});
export type CreateActivityInput = z.infer<typeof createActivitySchema>;

export const mythicPlusDungeonCatalogSchema = z.array(
  z.object({
    id: idSchema,
    name: z.string(),
    shortName: z.string().nullable(),
    icon: z.string().url().nullable(),
    background: z.string().url().nullable(),
    sortOrder: z.number().int(),
  }),
);
export type MythicPlusDungeonCatalog = z.infer<typeof mythicPlusDungeonCatalogSchema>;

export const updateActivitySchema = activityFieldsSchema
  .partial()
  .extend({ version: z.number().int().positive() })
  .superRefine((value, context) => {
    if (value.beginAt && value.teamUpAt && isSameOrAfter(value.teamUpAt, value.beginAt)) {
      context.addIssue({ code: "custom", path: ["teamUpAt"], message: "集合时间必须早于活动开始时间" });
    }
    if (value.beginAt && value.signupDeadline && isSameOrAfter(value.signupDeadline, value.beginAt)) {
      context.addIssue({
        code: "custom",
        path: ["signupDeadline"],
        message: "报名截止时间必须早于活动开始时间",
      });
    }
    if (value.signupDeadline && value.teamUpAt && isSameOrAfter(value.signupDeadline, value.teamUpAt)) {
      context.addIssue({ code: "custom", path: ["signupDeadline"], message: "报名截止时间必须早于集合时间" });
    }
  });
export type UpdateActivityInput = z.infer<typeof updateActivitySchema>;

export const raidActivityDetailSchema = z.object({
  raidId: idSchema,
  progressPlanId: idSchema.nullable(),
  raidName: z.string(),
  raidIcon: z.string().url().nullable(),
  raidBackground: z.string().url().nullable(),
  difficulty: z.enum(["HEROIC", "MYTHIC", "UNSPECIFIED"]),
  mode: z.enum(["PROGRESSION", "FARM"]),
  targets: z.array(
    z.object({
      id: idSchema,
      bossId: idSchema,
      bossName: z.string(),
      bossIcon: z.string().nullable().optional(),
      wclId: z.number().int(),
      orderIndex: z.number().int(),
      strategyId: idSchema.nullable().optional(),
      strategyName: z.string(),
    }),
  ),
});
export type ActivityRaid = z.infer<typeof raidActivityDetailSchema>;

export const createCharacterSchema = z.object({
  name: z.string().trim().min(2).max(64),
  serverSlug: z.string().trim().min(2).max(64),
  serverRegion: z.string().trim().min(2).max(16).default("cn"),
  isMain: z.boolean().default(false),
});
export type CreateCharacterInput = z.infer<typeof createCharacterSchema>;
export const wclAuthorizeSchema = z.object({ authorizationUrl: z.string().url() });
export const wclLinkStatusSchema = z.object({
  linked: z.boolean(),
  wclUserId: z.number().int().nullable(),
  wclUsername: z.string().nullable(),
  linkedAt: isoDateTimeSchema.nullable(),
  lastVerifiedAt: isoDateTimeSchema.nullable(),
});
export const wclCharacterSearchSchema = z.object({
  name: z.string().trim().min(2).max(64),
  serverSlug: z.string().trim().min(2).max(64),
  serverRegion: z.string().trim().min(2).max(16).default("cn"),
});
export const wclCharacterCandidateSchema = z.object({
  name: z.string(),
  realm: z.string(),
  serverSlug: z.string(),
  serverRegion: z.string(),
  classId: z.number().int(),
  className: z.string(),
  classIconUrl: z.string().url().nullable(),
  classColor: z
    .string()
    .regex(/^#[0-9a-fA-F]{6}$/)
    .nullable(),
  faction: z.number().int().nullable(),
  guildNames: z.array(z.string()),
  level: z.number().int().nullable(),
  raceName: z.string().nullable(),
  gender: z.string().nullable(),
  guildName: z.string().nullable(),
  guildServerName: z.string().nullable(),
  activeSpecName: z.string().nullable(),
  activeTitle: z.string().nullable(),
  serverTypeName: z.string().nullable(),
  itemLevel: z.number().int().nullable(),
  averageItemLevel: z.number().int().nullable(),
  lastLoginAt: isoDateTimeSchema.nullable(),
  achievementPoints: z.number().int().nullable(),
  wclId: idSchema,
  wclCanonicalId: idSchema,
});
export const wclServerQuerySchema = z.object({ search: z.string().trim().max(64).optional() });
export const wclServerSchema = z.object({
  id: z.number().int(),
  name: z.string(),
  slug: z.string(),
  region: z.string(),
  blizzardId: z.number().int().nullable(),
  connectedRealmId: z.number().int().nullable(),
});
export const wclServerListSchema = z.array(wclServerSchema);
export const wclReferenceSyncResultSchema = z.object({
  serverCount: z.number().int(),
  classCount: z.number().int(),
  specCount: z.number().int(),
});
export const characterVerificationDecisionSchema = z.object({
  approved: z.boolean(),
  note: z.string().trim().max(255).nullable().optional(),
});
export const characterVerificationRequestSchema = z.object({ requested: z.boolean() });
export const pendingCharacterVerificationSchema = z.array(characterSummarySchema.extend({ memberName: z.string() }));
export const memberApprovalResultSchema = z.object({
  id: idSchema,
  isApproved: z.number().int(),
  reviewedBy: idSchema.nullable(),
  reviewedAt: isoDateTimeSchema.nullable(),
  rejectReason: z.string().nullable(),
});
export const memberStatusUpdateResultSchema = z.discriminatedUnion("updated", [
  z.object({ updated: z.literal(false) }),
  z.object({ updated: z.literal(true), status: z.enum(["ACTIVE", "DISABLED"]) }),
]);
export const memberPrivilegeResultSchema = z.object({ id: idSchema, privilege: privilegeSchema });
export const guildGroupMembershipResultSchema = z.object({
  id: idSchema,
  groupId: idSchema,
  userId: idSchema,
  addedBy: idSchema.nullable(),
  createdAt: isoDateTimeSchema,
});
export const guildGroupRemoveResultSchema = z.object({ removed: z.boolean() });
export const characterSetMainResultSchema = z.object({ updated: z.literal(true) });
export const characterRetireResultSchema = z.object({ retired: z.literal(true) });
export const characterActivateResultSchema = z.object({ activated: z.literal(true) });
export const characterVerificationRequestResultSchema = z.object({ requested: z.literal(true) });

export const memberApprovalSchema = z
  .object({
    approved: z.boolean(),
    reason: z.string().trim().min(2).max(255).optional(),
  })
  .superRefine((value, context) => {
    if (!value.approved && !value.reason) {
      context.addIssue({ code: "custom", path: ["reason"], message: "拒绝成员申请时必须填写原因" });
    }
  });

export const memberStatusSchema = z.object({ status: z.enum(["ACTIVE", "DISABLED"]) });
export const memberPrivilegeSchema = z.object({ privilege: privilegeSchema });
export const memberListQuerySchema = pageQuerySchema.extend({
  search: z.string().trim().max(100).optional(),
  groupId: idSchema.optional(),
  includeUnapproved: z
    .enum(["true", "false"])
    .transform((value) => value === "true")
    .optional(),
});
export type MemberListQuery = z.infer<typeof memberListQuerySchema>;
export const guildGroupSchema = z.object({
  id: idSchema,
  name: z.string(),
  code: z.string(),
  description: z.string().nullable(),
  isActive: z.boolean(),
  sort: z.number().int(),
  wclGuildTagId: z.number().int().positive().nullable(),
  progressPlanIds: z.array(idSchema),
});
export const guildGroupListSchema = z.array(guildGroupSchema);
export const memberListSchema = z.object({
  items: z.array(
    z.object({
      id: idSchema,
      name: z.string().nullable(),
      wxNickname: z.string().nullable(),
      guildNickname: z.string().nullable(),
      avatar: z.string().nullable(),
      privilege: privilegeSchema,
      approvalStatus: z.enum(["PENDING", "APPROVED", "REJECTED"]),
      characters: z.array(characterSummarySchema),
      groups: z.array(guildGroupSchema.pick({ id: true, name: true, code: true })),
    }),
  ),
  pagination: z.object({ page: z.number(), pageSize: z.number(), total: z.number() }),
});
export const pendingMemberListSchema = z.object({
  items: z.array(
    z.object({
      id: idSchema,
      name: z.string().nullable(),
      wxNickname: z.string().nullable(),
      guildNickname: z.string().nullable(),
      avatar: z.string().nullable(),
      createdAt: isoDateTimeSchema,
    }),
  ),
  pagination: z.object({ page: z.number(), pageSize: z.number(), total: z.number() }),
});

export const guildGroupInputSchema = z.object({
  name: z.string().trim().min(1).max(64),
  code: z
    .string()
    .trim()
    .regex(/^[a-z0-9_-]{2,32}$/),
  description: z.string().trim().max(255).nullable().optional(),
  isActive: z.boolean().default(true),
  sort: z.number().int().min(-1000).max(1000).default(0),
  wclGuildTagId: z.number().int().positive().nullable().optional(),
  progressPlanIds: z.array(idSchema).default([]),
});
export type GuildGroupInput = z.infer<typeof guildGroupInputSchema>;
export const guildGroupUpdateSchema = guildGroupInputSchema.partial();
export type GuildGroupUpdateInput = z.infer<typeof guildGroupUpdateSchema>;
export const guildGroupMemberSchema = z.object({ userId: idSchema });

export const signupSchema = z
  .object({
    intent: signupIntentSchema.default("SIGNUP"),
    characterId: idSchema.nullable().optional(),
    preferredSpecId: z.number().int().positive().nullable().optional(),
    note: z.string().trim().max(255).nullable().optional(),
    leaveReason: z.string().trim().max(255).nullable().optional(),
  })
  .superRefine((value, context) => {
    if (value.intent === "LEAVE") {
      if (!value.leaveReason?.trim()) {
        context.addIssue({ code: "custom", path: ["leaveReason"], message: "请填写请假原因" });
      }
      if (value.characterId || value.preferredSpecId) {
        context.addIssue({ code: "custom", path: ["characterId"], message: "请假无需选择出战角色或专精" });
      }
      return;
    }
    if (!value.characterId) {
      context.addIssue({ code: "custom", path: ["characterId"], message: "请选择本次出战角色" });
    }
    if (!value.preferredSpecId) {
      context.addIssue({ code: "custom", path: ["preferredSpecId"], message: "请选择本次出战专精" });
    }
    if (value.leaveReason?.trim()) {
      context.addIssue({ code: "custom", path: ["leaveReason"], message: "只有请假意图可以填写请假原因" });
    }
  });
export type SignupInput = z.infer<typeof signupSchema>;

export const signupDecisionSchema = z.object({
  action: z.enum(["CONFIRM", "SET_SUBSTITUTE", "REOPEN"]),
  reason: z.string().trim().max(255).nullable().optional(),
  groupNo: z.number().int().min(1).max(8).nullable().optional(),
  orderIndex: z.number().int().min(0).max(100).default(0),
});

export const activitySignupEventSchema = z.object({
  id: idSchema,
  actor: publicMemberSummarySchema,
  action: z.enum(["MIGRATED", "SUBMITTED", "UPDATED", "CONFIRMED", "SET_SUBSTITUTE", "REOPENED", "WITHDRAWN"]),
  fromIntent: signupIntentSchema.nullable(),
  toIntent: signupIntentSchema,
  fromStatus: signupStatusSchema.nullable(),
  toStatus: signupStatusSchema,
  reason: z.string().nullable(),
  createdAt: isoDateTimeSchema,
});
export type ActivitySignupEvent = z.infer<typeof activitySignupEventSchema>;
export const activitySignupHistorySchema = z.array(activitySignupEventSchema);
export type ActivitySignupHistory = z.infer<typeof activitySignupHistorySchema>;

export const rosterEntrySchema = z.object({
  signupId: idSchema,
  status: z.enum(["CONFIRMED", "BENCH"]),
  characterId: idSchema,
  preferredSpecId: z.number().int().positive(),
  groupNo: z.number().int().min(1).max(8).nullable().optional(),
  orderIndex: z.number().int().min(0).max(100),
  reason: z.string().trim().max(255).nullable().optional(),
});
export const rosterUpdateSchema = z
  .object({
    version: z.number().int().positive(),
    entries: z.array(rosterEntrySchema).max(100),
    reopenReason: z.string().trim().max(255).nullable().optional(),
  })
  .superRefine((value, context) => {
    const signupIds = value.entries.map((entry) => entry.signupId);
    if (new Set(signupIds).size !== signupIds.length) {
      context.addIssue({ code: "custom", path: ["entries"], message: "同一报名不能在名单中重复出现" });
    }
  });
export const activityRosterUpdateResultSchema = z.object({
  version: z.number().int().positive(),
  updated: z.number().int().nonnegative(),
});
export type ActivityRosterUpdateResult = z.infer<typeof activityRosterUpdateResultSchema>;

export const attendanceRecordInputSchema = z.object({
  userId: idSchema,
  characterId: idSchema.nullable().optional(),
  status: attendanceStatusSchema,
  note: z.string().trim().max(255).nullable().optional(),
});
export const attendanceBatchSchema = z.object({ records: z.array(attendanceRecordInputSchema).min(1).max(100) });
export type AttendanceBatchInput = z.infer<typeof attendanceBatchSchema>;

export const progressPlanAttendanceSummarySchema = z.object({
  planId: idSchema,
  planName: z.string(),
  raidIcon: z.string().nullable(),
  activityCount: z.number().int().nonnegative(),
  eligibleCount: z.number().int().nonnegative(),
  signupCount: z.number().int().nonnegative(),
  leaveCount: z.number().int().nonnegative(),
  notSignedUpCount: z.number().int().nonnegative(),
  signupRate: z.number().min(0).max(1).nullable(),
  wclReportCount: z.number().int().nonnegative(),
  wclSessionCount: z.number().int().nonnegative(),
  wclExpectedMemberCount: z.number().int().nonnegative(),
  wclObservedMemberCount: z.number().int().nonnegative(),
  wclEffectiveAttendanceCount: z.number().int().nonnegative(),
  wclBenchCount: z.number().int().nonnegative(),
  wclAbsentCount: z.number().int().nonnegative(),
  wclAttendanceRate: z.number().min(0).max(1).nullable(),
  signupMatrix: z.object({
    activities: z.array(
      z.object({
        activityId: idSchema,
        activityName: z.string(),
        beginAt: isoDateTimeSchema,
      }),
    ),
    members: z.array(
      z.object({
        member: publicMemberSummarySchema,
        eligibleCount: z.number().int().nonnegative(),
        signupCount: z.number().int().nonnegative(),
        signupRate: z.number().min(0).max(1).nullable(),
        activities: z.array(z.enum(["SIGNUP", "SUBSTITUTE", "LEAVE", "NOT_SIGNED_UP"]).nullable()),
      }),
    ),
  }),
  wclMatrix: z.object({
    sessions: z.array(
      z.object({
        startedAt: isoDateTimeSchema,
        reportCodes: z.array(z.string()),
      }),
    ),
    members: z.array(
      z.object({
        member: publicMemberSummarySchema,
        expectedCount: z.number().int().nonnegative(),
        attendedCount: z.number().int().nonnegative(),
        benchCount: z.number().int().nonnegative(),
        absentCount: z.number().int().nonnegative(),
        attendanceRate: z.number().min(0).max(1).nullable(),
        sessions: z.array(z.enum(["PRESENT", "BENCH", "ABSENT", "UNKNOWN"])),
      }),
    ),
  }),
});
export type ProgressPlanAttendanceSummary = z.infer<typeof progressPlanAttendanceSummarySchema>;

export const attendanceRecordListSchema = z.object({
  activityId: idSchema,
  activityName: z.string(),
  beginAt: isoDateTimeSchema,
  canManage: z.boolean(),
  records: z.array(
    z.object({
      id: idSchema,
      userId: idSchema,
      memberName: z.string(),
      guildNickname: z.string().nullable(),
      characterId: idSchema.nullable(),
      characterName: z.string().nullable(),
      realm: z.string().nullable(),
      status: attendanceStatusSchema,
      note: z.string().nullable(),
    }),
  ),
});
export type AttendanceRecordList = z.infer<typeof attendanceRecordListSchema>;
export const attendanceBatchUpdateResultSchema = z.array(
  z.object({
    id: idSchema,
    activityId: idSchema,
    signupId: idSchema.nullable(),
    userId: idSchema,
    characterId: idSchema.nullable(),
    specId: z.number().int().nullable(),
    wclReportId: idSchema.nullable(),
    characterNameSnapshot: z.string().nullable(),
    realmSnapshot: z.string().nullable(),
    specNameSnapshot: z.string().nullable(),
    roleSnapshot: z.number().int().nullable(),
    status: z.number().int(),
    source: z.number().int(),
    note: z.string().nullable(),
    recordedBy: idSchema,
    recordedAt: isoDateTimeSchema,
    createdAt: isoDateTimeSchema,
    updatedAt: isoDateTimeSchema,
    manuallyConfirmed: z.boolean(),
  }),
);

export const registerWclReportSchema = z.object({
  reportCode: z
    .string()
    .trim()
    .regex(/^[A-Za-z0-9]{8,32}$/),
});
export type RegisterWclReportInput = z.infer<typeof registerWclReportSchema>;

export const wclActorMappingSchema = z.object({
  mappings: z
    .array(
      z.object({
        actorId: idSchema,
        characterId: idSchema.nullable(),
        ignored: z.boolean().default(false),
      }),
    )
    .min(1)
    .max(100),
});
export type WclActorMappingInput = z.infer<typeof wclActorMappingSchema>;
export const wclActorMappingResultSchema = z.object({ updated: z.number().int().nonnegative() });

export const applyWclSuggestionsSchema = z.object({
  statuses: z
    .array(
      z.object({
        userId: idSchema,
        status: z.enum(["PRESENT", "LATE", "EXCUSED_ABSENCE", "UNEXCUSED_ABSENCE", "BENCH", "NOT_SIGNED_UP"]),
      }),
    )
    .min(1)
    .max(100),
});
export type ApplyWclSuggestionsInput = z.infer<typeof applyWclSuggestionsSchema>;
export const applyWclSuggestionsResultSchema = z.object({ applied: z.number().int().nonnegative() });

export const wclReportSummarySchema = z.object({
  id: idSchema,
  reportCode: z.string(),
  status: z.number().int().min(0).max(3),
  importedAt: isoDateTimeSchema.nullable(),
  errorMessage: z.string().nullable(),
  createdAt: isoDateTimeSchema,
});
export const wclReportListSchema = z.array(wclReportSummarySchema);
export const wclReportRegistrationResultSchema = z.object({ reportId: idSchema, jobId: z.string() });
export const wclReportDetailSchema = wclReportSummarySchema.extend({
  activityId: idSchema,
  region: z.literal("CN"),
  serverId: z.literal(569),
  summary: z.record(z.string(), z.unknown()).nullable(),
  actors: z.array(
    z.object({
      actorId: idSchema,
      actorName: z.string(),
      realmName: z.string().nullable(),
      characterId: idSchema.nullable(),
      matchStatus: z.number().int().min(0).max(2),
      character: z.object({ id: idSchema, name: z.string(), realm: z.string() }).nullable(),
    }),
  ),
  suggestions: z.array(
    z.object({
      userId: idSchema,
      memberName: z.string(),
      characterId: idSchema.nullable(),
      status: attendanceStatusSchema,
      appliedAt: isoDateTimeSchema.nullable(),
    }),
  ),
});
export type WclReportDetail = z.infer<typeof wclReportDetailSchema>;

export const wclActivityAttendancePreviewSchema = z.object({
  activityId: idSchema,
  activityName: z.string(),
  zoneId: z.number().int(),
  scannedPages: z.number().int().nonnegative(),
  scanLimitReached: z.boolean(),
  reports: z.array(
    z.object({
      reportCode: z.string(),
      imported: z.boolean(),
      attendanceFound: z.boolean(),
      matchedPlayerCount: z.number().int().nonnegative(),
    }),
  ),
  duplicateReportGroups: z.array(z.array(z.string()).min(2)),
  suggestions: z.array(
    z.object({
      userId: idSchema,
      memberName: z.string(),
      characterId: idSchema,
      characterName: z.string(),
      realm: z.string(),
      status: z.enum(["PRESENT", "BENCH"]),
      reportCodes: z.array(z.string()),
      sourceReportCode: z.string(),
      manuallyConfirmed: z.boolean(),
      existingStatus: attendanceStatusSchema.nullable(),
    }),
  ),
  unmatchedPlayers: z.array(
    z.object({
      reportCode: z.string(),
      name: z.string(),
      className: z.string(),
      presence: z.union([z.literal(1), z.literal(2)]),
      reason: z.enum(["UNMAPPED", "AMBIGUOUS", "CLASS_MISMATCH"]),
    }),
  ),
});
export type WclActivityAttendancePreview = z.infer<typeof wclActivityAttendancePreviewSchema>;
export const applyWclActivityAttendanceSchema = z.object({
  statuses: z
    .array(
      z.object({
        userId: idSchema,
        status: z.enum(["PRESENT", "BENCH"]),
      }),
    )
    .min(1)
    .max(100),
});
export type ApplyWclActivityAttendanceInput = z.infer<typeof applyWclActivityAttendanceSchema>;
export const applyWclActivityAttendanceResultSchema = z.object({ applied: z.number().int().nonnegative() });

export const siteSettingKeySchema = z.enum(["guild_profile", "recruitment"]);
export const siteSettingSchema = z.object({ key: siteSettingKeySchema, value: z.record(z.string(), z.unknown()) });
export const siteSettingValueSchema = z.record(z.string(), z.unknown());

export const guildProfileSchema = z
  .object({
    name: z.string().default("The Twilight Zone"),
    tagline: z.string().default("用有限的时间，打出值得记住的开荒。"),
    description: z.string().default("伊森利恩部落公会，重视效率、体验与长期稳定。"),
    realm: z.string().default("伊森利恩"),
    faction: z.string().default("部落"),
    schedule: z.array(z.string()).default([]),
    highlights: z.array(z.string()).default([]),
  })
  .passthrough();
export const recruitmentSettingSchema = z
  .object({
    title: z.string().default("加入 TTZ"),
    description: z.string().default("欢迎稳定、友善并愿意共同进步的玩家。"),
    needs: z
      .array(z.object({ role: z.string(), priority: z.string().optional(), description: z.string().optional() }))
      .default([]),
    requirements: z.array(z.string()).default([]),
    ngaUrl: z.string().url().nullable().optional(),
  })
  .passthrough();
export const toolLinkSchema = z.object({ name: z.string(), url: z.string().url(), description: z.string().optional() });
export const toolLinksSettingSchema = z.object({ links: z.array(toolLinkSchema).default([]) }).passthrough();
export const toolDirectoryLinkSchema = z.object({
  id: idSchema,
  categoryId: idSchema,
  categoryName: z.string(),
  name: z.string(),
  url: z.string().url(),
  description: z.string().nullable(),
  iconUrl: z.string().url().nullable(),
  sortOrder: z.number().int(),
  isActive: z.boolean(),
});
export const toolDirectoryCategorySchema = z.object({
  id: idSchema,
  name: z.string(),
  description: z.string().nullable(),
  sortOrder: z.number().int(),
  links: z.array(toolDirectoryLinkSchema.omit({ categoryName: true, isActive: true })),
});
export const publicToolDirectorySchema = z.object({ categories: z.array(toolDirectoryCategorySchema) });
export const toolDirectoryAdminSchema = z.object({
  categories: z.array(toolDirectoryCategorySchema.extend({ links: z.array(toolDirectoryLinkSchema) })),
});
export const toolCategoryInputSchema = z.object({
  name: z.string().trim().min(1).max(64),
  description: z.string().trim().max(255).nullable().optional(),
  sortOrder: z.number().int().default(0),
});
export const toolLinkInputSchema = z.object({
  categoryId: idSchema,
  name: z.string().trim().min(1).max(128),
  url: z.string().url().max(2048),
  description: z.string().trim().max(512).nullable().optional(),
  sortOrder: z.number().int().default(0),
  iconUrl: z.string().url().nullable().optional(),
  isActive: z.boolean().default(true),
});
export const toolLinkIconUploadSchema = z.object({
  iconUrl: z.string().url().nullable(),
  iconAssetKey: z.string().min(1).nullable(),
});
export const toolIconSourceSchema = z.object({ url: z.string().url().max(2048) });
export const toolDirectoryIdResultSchema = z.object({ id: idSchema });
export const toolDirectoryDeleteResultSchema = z.object({ deleted: z.literal(true) });
export const publicSiteSettingSchema = z.union([guildProfileSchema, recruitmentSettingSchema]);
export const wclGuildProgressSettingSchema = z.object({
  guildId: z.number().int().positive(),
  guildName: z.string().trim().min(1).max(128),
  serverId: z.number().int().positive(),
  serverName: z.string().trim().min(1).max(64),
  serverSlug: z.string().trim().min(1).max(64),
  serverRegion: z.string().trim().min(1).max(16),
});
export const raidGuildSettingsSchema = wclGuildProgressSettingSchema.extend({
  source: z.enum(["DATABASE", "ENVIRONMENT"]).optional(),
  updatedAt: isoDateTimeSchema.nullable().optional(),
});
export const raidCatalogSchema = z.array(
  z.object({
    id: idSchema,
    name: z.string(),
    wclZoneId: z.number().int().nullable(),
    icon: z.string().nullable(),
    background: z.string().nullable(),
    bosses: z.array(
      z.object({
        id: idSchema,
        raidId: idSchema,
        wclId: z.number().int(),
        name: z.string(),
        icon: z.string().nullable(),
        orderIndex: z.number().int(),
        excludeFromProgress: z.boolean(),
      }),
    ),
  }),
);
export type RaidCatalog = z.infer<typeof raidCatalogSchema>;
export type RaidSummary = RaidCatalog[number];
export type BossSummary = RaidSummary["bosses"][number];
export const gameVersionSchema = z.object({
  expansion: z.object({
    code: z.string(),
    name: z.string(),
    nameEn: z.string().nullable(),
    versionMajor: z.number().int(),
  }),
  season: z.object({
    id: idSchema,
    code: z.string(),
    name: z.string(),
    nameEn: z.string().nullable(),
    ordinal: z.number().int(),
  }),
  patch: z.object({ id: idSchema, version: z.string() }).nullable(),
  clientBuild: z.string().nullable(),
});
export type GameVersion = z.infer<typeof gameVersionSchema>;
const raidBossPhaseDataSchema = z.object({
  phases: z.array(z.object({ id: z.number().int(), name: z.string(), isIntermission: z.boolean() })),
  transitions: z.array(z.object({ phaseId: z.number().int(), offsetMs: z.number().int().nonnegative() })),
});

export const raidBossAttemptListSchema = z.array(
  z.object({
    pull: z.number().int().positive(),
    startedAt: isoDateTimeSchema,
    durationMs: z.number().int().nonnegative(),
    kill: z.boolean(),
    bossPercent: z.number().min(0).max(100).nullable(),
    fightPercent: z.number().min(0).max(100).nullable(),
    phaseData: raidBossPhaseDataSchema.nullable(),
    reportCode: z.string().nullable(),
    fightId: z.number().int().positive().nullable(),
  }),
);

export const raidBossPullPhaseSchema = z.object({
  phaseId: z.number().int().nullable(),
  phaseNumber: z.number().int().positive().nullable(),
  phaseName: z.string().nullable(),
  isIntermission: z.boolean().nullable(),
});
export const raidBossBestPullGraphSchema = z.object({
  pull: z.number().int().positive(),
  selection: z.enum(["FIRST_KILL", "LOWEST_HEALTH"]),
  kill: z.boolean(),
  bossPercent: z.number().min(0).max(100).nullable(),
  fightPercent: z.number().min(0).max(100).nullable(),
  durationMs: z.number().int().positive(),
  reportCode: z.string(),
  fightId: z.number().int().positive(),
  phaseData: raidBossPhaseDataSchema.nullable(),
  points: z.array(
    z.object({
      timeMs: z.number().int().nonnegative(),
      dps: z.number().nonnegative(),
      hps: z.number().nonnegative(),
      dtps: z.number().nonnegative(),
    }),
  ),
});
export const strategyTaskCatalogSchema = z.object({
  taskTypes: z.array(z.object({ id: z.number().int(), code: z.string(), label: z.string(), isBuiltIn: z.boolean() })),
  spells: z.array(
    z.object({
      id: z.number().int(),
      spellId: z.number().int().nullable(),
      name: z.string(),
      sourceType: z.enum(["ENCOUNTER", "PLAYER"]),
      classId: z.number().int().nullable(),
      specId: z.number().int().nullable(),
      icon: z.string().nullable(),
      dataSource: z.string().nullable(),
      isActive: z.boolean(),
    }),
  ),
});
/** 新版 Boss 预案内容项类型，与旧版本化任务契约并行兼容。 */
export const bossStrategyItemKindSchema = z.enum(["POSITIONING", "ASSIGNMENT", "SEQUENCE", "TIMELINE"]);
export const bossStrategyItemDtoSchema = z.object({
  id: idSchema,
  strategyId: idSchema,
  kind: bossStrategyItemKindSchema,
  orderIndex: z.number().int().min(0),
  label: z.string(),
  description: z.string().nullable(),
  config: z.record(z.string(), z.unknown()).nullable(),
  taskType: z.object({ id: z.number().int(), code: z.string(), label: z.string() }).nullable(),
  encounterSection: z
    .object({
      id: z.number().int(),
      title: z.string().nullable(),
      icon: z.string().nullable(),
      spellId: z.number().int().nullable(),
      spellName: z.string().nullable(),
    })
    .nullable(),
  playerSpell: z
    .object({
      spellId: z.number().int(),
      name: z.string(),
      icon: z.string().nullable(),
    })
    .nullable(),
  archivedAt: isoDateTimeSchema.nullable(),
});
export const bossStrategyForBossSchema = z.array(
  z.object({
    id: idSchema,
    bossId: idSchema,
    name: z.string(),
    description: z.string().nullable(),
    isDefault: z.boolean(),
    items: z.array(bossStrategyItemDtoSchema),
  }),
);
export const bossStrategiesByRaidSchema = z.array(
  z.object({ bossId: idSchema, strategies: bossStrategyForBossSchema }),
);
export const bossStrategyManagementSchema = z.array(
  z.object({
    id: idSchema,
    bossId: idSchema,
    bossName: z.string(),
    bossIcon: z.string().nullable(),
    raidId: idSchema,
    raidName: z.string(),
    raidIcon: z.string().nullable(),
    name: z.string(),
    description: z.string().nullable(),
    status: z.enum(["ACTIVE", "ARCHIVED"]),
    isDefault: z.boolean(),
    items: z.array(bossStrategyItemDtoSchema),
  }),
);
const strategyItemInputFields = {
  orderIndex: z.number().int().min(0).max(1000),
  label: z.string().trim().min(1).max(128),
  description: z.string().trim().max(20_000).nullable().optional(),
  encounterSectionId: z.number().int().positive().nullable().optional(),
  playerSpellId: z.number().int().positive().nullable().optional(),
};
export const bossStrategyItemInputSchema = z.discriminatedUnion("kind", [
  z.strictObject({
    ...strategyItemInputFields,
    kind: z.literal("POSITIONING"),
    taskTypeId: z.number().int().positive().nullable().optional(),
    config: z.record(z.string(), z.unknown()).nullable().optional(),
  }),
  z.strictObject({
    ...strategyItemInputFields,
    kind: z.enum(["ASSIGNMENT", "SEQUENCE", "TIMELINE"]),
    taskTypeId: z.number().int().positive(),
  }),
]);
export type BossStrategyItemInput = z.infer<typeof bossStrategyItemInputSchema>;
export const bossStrategyCreateInputSchema = z.object({
  name: z.string().trim().min(1).max(128),
  description: z.string().trim().max(20_000).nullable().optional(),
});
export type BossStrategyCreateInput = z.infer<typeof bossStrategyCreateInputSchema>;
export const bossStrategyDtoSchema = z.object({
  id: idSchema,
  bossId: idSchema,
  name: z.string(),
  description: z.string().nullable(),
  status: z.enum(["ACTIVE", "ARCHIVED"]),
  createdAt: isoDateTimeSchema,
});
export const bossStrategyUpdateInputSchema = bossStrategyCreateInputSchema
  .partial()
  .refine((value) => Object.keys(value).length > 0, "至少提供一个需要更新的字段");
export type BossStrategyUpdateInput = z.infer<typeof bossStrategyUpdateInputSchema>;
export const bossStrategyStatusInputSchema = z.object({ status: z.enum(["ACTIVE", "ARCHIVED"]) });
export type BossStrategyStatusInput = z.infer<typeof bossStrategyStatusInputSchema>;
export const bossStrategyStatusDtoSchema = z.object({ id: idSchema, status: z.enum(["ACTIVE", "ARCHIVED"]) });
export const bossStrategyDefaultInputSchema = z.object({ strategyId: idSchema.nullable() });
export type BossStrategyDefaultInput = z.infer<typeof bossStrategyDefaultInputSchema>;
export const bossStrategyDefaultDtoSchema = z.object({ bossId: idSchema, strategyId: idSchema.nullable() });
export const bossStrategyItemArchivedDtoSchema = z.object({ id: idSchema, archivedAt: isoDateTimeSchema });
const tiptapNoteMarkSchema = z.discriminatedUnion("type", [
  z.strictObject({ type: z.literal("bold") }),
  z.strictObject({ type: z.literal("italic") }),
  z.strictObject({ type: z.literal("strike") }),
  z.strictObject({ type: z.literal("underline") }),
  z.strictObject({ type: z.literal("code") }),
  z.strictObject({ type: z.literal("superscript") }),
  z.strictObject({ type: z.literal("subscript") }),
  z.strictObject({
    type: z.literal("highlight"),
    attrs: z.strictObject({ color: z.string().max(64).nullable().optional() }).optional(),
  }),
  z.strictObject({
    type: z.literal("link"),
    attrs: z.strictObject({
      href: z.url().refine((value) => value.startsWith("https://"), "笔记链接必须使用 HTTPS"),
      target: z.enum(["_blank", "_self"]).nullable().optional(),
      rel: z.string().max(128).nullable().optional(),
      class: z.string().max(128).nullable().optional(),
      title: z.string().max(255).nullable().optional(),
    }),
  }),
]);
const tiptapInlineTextSchema = z.strictObject({
  type: z.literal("text"),
  text: z.string().max(20_000),
  marks: z.array(tiptapNoteMarkSchema).max(10).optional(),
});
const tiptapHardBreakSchema = z.strictObject({
  type: z.literal("hardBreak"),
  marks: z.array(tiptapNoteMarkSchema).max(10).optional(),
});
const tiptapInlineSchema = z.union([tiptapInlineTextSchema, tiptapHardBreakSchema]);
const tiptapParagraphSchema = z.strictObject({
  type: z.literal("paragraph"),
  attrs: z.strictObject({ textAlign: z.enum(["left", "center", "right", "justify"]).nullable().optional() }).optional(),
  content: z.array(tiptapInlineSchema).optional(),
});
const tiptapHeadingSchema = z.strictObject({
  type: z.literal("heading"),
  attrs: z.strictObject({
    level: z.number().int().min(1).max(3),
    textAlign: z.enum(["left", "center", "right", "justify"]).nullable().optional(),
  }),
  content: z.array(tiptapInlineSchema).optional(),
});
const tiptapCodeBlockSchema = z.strictObject({
  type: z.literal("codeBlock"),
  attrs: z.strictObject({ language: z.string().nullable().optional() }).optional(),
  content: z
    .array(z.strictObject({ type: z.literal("text"), text: z.string().max(20_000) }))
    .max(500)
    .optional(),
});
let tiptapBlockSchema: z.ZodTypeAny;
const tiptapListItemSchema = z.strictObject({
  type: z.literal("listItem"),
  content: z
    .array(z.lazy(() => tiptapBlockSchema))
    .min(1)
    .max(20),
});
const tiptapBulletListSchema = z.strictObject({
  type: z.literal("bulletList"),
  content: z.array(tiptapListItemSchema).min(1).max(200),
});
const tiptapOrderedListSchema = z.strictObject({
  type: z.literal("orderedList"),
  attrs: z
    .strictObject({
      start: z.number().int().positive().optional(),
      type: z.enum(["1", "a", "A", "i", "I"]).nullable().optional(),
    })
    .optional(),
  content: z.array(tiptapListItemSchema).min(1).max(200),
});
const tiptapBlockquoteSchema = z.strictObject({
  type: z.literal("blockquote"),
  content: z
    .array(z.lazy(() => tiptapBlockSchema))
    .min(1)
    .max(50),
});
const tiptapTaskItemSchema = z.strictObject({
  type: z.literal("taskItem"),
  attrs: z.strictObject({ checked: z.boolean() }),
  content: z
    .array(z.lazy(() => tiptapBlockSchema))
    .min(1)
    .max(20),
});
const tiptapTaskListSchema = z.strictObject({
  type: z.literal("taskList"),
  content: z.array(tiptapTaskItemSchema).min(1).max(200),
});
const tiptapHorizontalRuleSchema = z.strictObject({ type: z.literal("horizontalRule") });
const tiptapImageSchema = z.strictObject({
  type: z.literal("image"),
  attrs: z.strictObject({
    src: z.url().refine((value) => value.startsWith("https://"), "笔记图片必须使用 HTTPS"),
    alt: z.string().max(500).nullable().optional(),
    title: z.string().max(500).nullable().optional(),
    width: z.number().positive().nullable().optional(),
    height: z.number().positive().nullable().optional(),
  }),
});
tiptapBlockSchema = z.lazy(() =>
  z.union([
    tiptapParagraphSchema,
    tiptapHeadingSchema,
    tiptapCodeBlockSchema,
    tiptapListItemSchema,
    tiptapBulletListSchema,
    tiptapOrderedListSchema,
    tiptapTaskListSchema,
    tiptapTaskItemSchema,
    tiptapBlockquoteSchema,
    tiptapHorizontalRuleSchema,
    tiptapImageSchema,
  ]),
);
const tiptapNoteDocumentObjectSchema = z
  .strictObject({
    type: z.literal("doc"),
    content: z.array(tiptapBlockSchema).max(500),
  })
  .superRefine((document, context) => {
    if (JSON.stringify(document).length > 200_000) {
      context.addIssue({ code: "custom", path: [], message: "笔记内容不能超过 200 KB" });
    }
  });
export const tiptapNoteDocumentSchema = z.preprocess((value, context) => {
  if (typeof value !== "object" || value === null) return value;
  const stack: Array<{ value: unknown; depth: number }> = [{ value, depth: 0 }];
  let visited = 0;
  while (stack.length) {
    const current = stack.pop();
    if (!current) continue;
    visited += 1;
    if (visited > 5_000) {
      context.addIssue({ code: "custom", message: "笔记节点数量超出限制" });
      return z.NEVER;
    }
    if (current.depth > 32) {
      context.addIssue({ code: "custom", message: "笔记结构嵌套过深" });
      return z.NEVER;
    }
    if (typeof current.value === "object" && current.value !== null) {
      for (const child of Object.values(current.value)) stack.push({ value: child, depth: current.depth + 1 });
    }
  }
  if (JSON.stringify(value).length > 200_000) {
    context.addIssue({ code: "custom", message: "笔记内容不能超过 200 KB" });
    return z.NEVER;
  }
  return value;
}, tiptapNoteDocumentObjectSchema);
export type TiptapNoteDocument = z.infer<typeof tiptapNoteDocumentSchema>;
export const emptyTiptapNoteDocument = { type: "doc", content: [{ type: "paragraph" }] } as const;
export const activityTacticEntryInputSchema = z.strictObject({
  signupId: idSchema,
  orderIndex: z.number().int().min(0).max(500),
  offsetMs: z.number().int().min(0).max(86_400_000).default(0),
  windowMs: z.number().int().min(0).max(86_400_000).nullable().optional(),
  phaseLabel: z.string().trim().max(64).nullable().optional(),
  occurrence: z.number().int().min(0).max(65535).default(0),
  reminderMs: z.number().int().min(0).max(86_400_000).nullable().optional(),
});
export const activityTacticExecutionSaveSchema = z.strictObject({
  revision: z.number().int().min(0),
  notes: z.string().max(20_000).nullable(),
  entries: z.array(activityTacticEntryInputSchema).max(200),
});
export type ActivityTacticExecutionSaveInput = z.infer<typeof activityTacticExecutionSaveSchema>;
export const activityTacticEntrySchema = activityTacticEntryInputSchema.extend({
  id: idSchema,
  member: z.object({
    id: idSchema,
    name: z.string(),
    guildNickname: z.string().nullable(),
    avatar: z.string().nullable(),
  }),
  character: z.object({
    id: idSchema,
    name: z.string(),
    serverName: z.string(),
    classId: z.number().int(),
    specId: z.number().int().nullable(),
    specName: z.string().nullable(),
  }),
});
export const activityTacticExecutionSchema = z.object({
  id: idSchema.nullable(),
  strategyItemId: idSchema,
  revision: z.number().int().min(0),
  notes: z.string().nullable(),
  updatedAt: isoDateTimeSchema.nullable(),
  entries: z.array(activityTacticEntrySchema),
});
export const activityBossNoteSchema = z.object({
  canEdit: z.boolean(),
  id: idSchema.nullable(),
  content: tiptapNoteDocumentSchema,
  revision: z.number().int().min(0),
  updatedAt: isoDateTimeSchema.nullable(),
  updatedBy: z.object({ id: idSchema, name: z.string(), guildNickname: z.string().nullable() }).nullable(),
  draft: z
    .object({
      content: tiptapNoteDocumentSchema,
      draftRevision: z.number().int().positive(),
      baseNoteRevision: z.number().int().min(0),
      updatedAt: isoDateTimeSchema,
    })
    .nullable(),
});
export const activityBossNoteDraftSaveSchema = z.object({
  baseNoteRevision: z.number().int().min(0),
  draftRevision: z.number().int().min(0),
  content: tiptapNoteDocumentSchema,
});
export type ActivityBossNoteDraftSaveInput = z.infer<typeof activityBossNoteDraftSaveSchema>;
export const activityBossNoteDraftSaveResultSchema = z.object({
  draftRevision: z.number().int().positive(),
  updatedAt: isoDateTimeSchema,
});
export const activityBossNoteImageUploadResultSchema = z.object({
  url: z.url().refine((value) => value.startsWith("https://"), "图片地址必须使用 HTTPS"),
});
export const activityBossNoteCommitSchema = z.object({
  baseNoteRevision: z.number().int().min(0),
  draftRevision: z.number().int().positive(),
});
export type ActivityBossNoteCommitInput = z.infer<typeof activityBossNoteCommitSchema>;
export const activityBossNoteCommitResultSchema = z.object({
  revision: z.number().int().positive(),
  updatedAt: isoDateTimeSchema,
});
export const activityTacticTargetSchema = z.object({
  targetId: idSchema,
  bossId: idSchema,
  bossName: z.string(),
  strategyId: idSchema.nullable(),
  strategyName: z.string().nullable(),
  strategyStatus: z.enum(["ACTIVE", "ARCHIVED"]).nullable(),
  items: z.array(bossStrategyItemDtoSchema.extend({ execution: activityTacticExecutionSchema.nullable() })),
  note: activityBossNoteSchema,
});
export const activityTacticTargetListSchema = z.array(activityTacticTargetSchema);
export const activityBossNoteDraftDeleteResultSchema = z.object({ deleted: z.boolean() });
export const activityBossNoteDraftDeleteSchema = z.object({ draftRevision: z.number().int().positive() });
export type ActivityBossNoteDraftDeleteInput = z.infer<typeof activityBossNoteDraftDeleteSchema>;
export const bossMechanicSearchQuerySchema = z.object({
  search: z.string().trim().max(100).optional(),
  limit: z.coerce.number().int().min(1).max(100).default(50),
});
export type BossMechanicSearchQuery = z.infer<typeof bossMechanicSearchQuerySchema>;
export const bossMechanicSearchResultSchema = z.array(
  z.object({
    id: z.number().int(),
    title: z.string().nullable(),
    bodyText: z.string().nullable(),
    icon: z.string().nullable(),
    spellId: z.number().int().nullable(),
    spellName: z.string().nullable(),
    parentSectionId: z.number().int(),
    orderIndex: z.number().int(),
  }),
);
/** 团本技能手册树节点；只包含阶段、实体和技能，不包含职责提示。 */
export const bossMechanicTreeNodeSchema = z.object({
  id: z.number().int().positive(),
  parentSectionId: z.number().int().nonnegative(),
  firstChildSectionId: z.number().int().nonnegative(),
  nextSiblingSectionId: z.number().int().nonnegative(),
  orderIndex: z.number().int().nonnegative(),
  sourceType: z.number().int().nonnegative(),
  title: z.string().nullable(),
  bodyText: z.string().nullable(),
  spellId: z.number().int().nullable(),
  spellName: z.string().nullable(),
  spellDescription: z.string().nullable(),
  icon: z.string().nullable(),
  inlineTextures: z.array(z.object({ path: z.string(), url: z.string().nullable() })),
});
export type BossMechanicTreeNode = z.infer<typeof bossMechanicTreeNodeSchema>;
/** Boss 技能手册数据及解析 `$@spellname` / `$@spelldesc` 宏所需的技能字典。 */
export const bossMechanicTreeSchema = z.object({
  nodes: z.array(bossMechanicTreeNodeSchema),
  spellReferences: z.array(
    z.object({
      spellId: z.number().int().positive(),
      name: z.string(),
      description: z.string().nullable(),
      inlineTextures: z.array(z.object({ path: z.string(), url: z.string().nullable() })),
    }),
  ),
});
export type BossMechanicTree = z.infer<typeof bossMechanicTreeSchema>;
export type { MechanicDifficulty, MechanicDifficultyMarker } from "@ttz/contracts/mechanic-difficulty";
export type { Mechanic, MechanicTreeNode } from "@ttz/contracts/mechanic-tree";
export const gameSpellSearchQuerySchema = z.object({
  search: z.string().trim().max(100).optional(),
  sourceType: z.enum(["ENCOUNTER", "PLAYER", "UNCLASSIFIED"]).optional(),
  limit: z.coerce.number().int().min(1).max(100).default(50),
});
export type GameSpellSearchQuery = z.infer<typeof gameSpellSearchQuerySchema>;
export const gameSpellSearchResultSchema = z.array(
  z.object({
    id: z.number().int(),
    spellId: z.number().int().nullable(),
    name: z.string(),
    nameSubtext: z.string().nullable(),
    description: z.string().nullable(),
    sourceType: z.enum(["ENCOUNTER", "PLAYER", "UNCLASSIFIED"]),
    icon: z.string().nullable(),
  }),
);

export const positioningColorSchema = z.enum(["red", "orange", "yellow", "green", "blue", "purple", "white", "black"]);
export const positioningShapeSchema = z.discriminatedUnion("type", [
  z.object({
    id: z.string().min(1).max(64),
    type: z.literal("circle"),
    x: z.number().min(0).max(2000),
    y: z.number().min(0).max(2000),
    radius: z.number().min(4).max(200),
    color: positioningColorSchema,
    fill: z.boolean(),
  }),
  z.object({
    id: z.string().min(1).max(64),
    type: z.literal("rect"),
    x: z.number().min(0).max(2000),
    y: z.number().min(0).max(2000),
    width: z.number().min(8).max(1000),
    height: z.number().min(8).max(1000),
    color: positioningColorSchema,
    fill: z.boolean(),
  }),
  z.object({
    id: z.string().min(1).max(64),
    type: z.literal("line"),
    points: z
      .array(z.number().min(0).max(2000))
      .min(4)
      .max(20)
      .refine((points) => points.length % 2 === 0, "连线坐标必须成对"),
    color: positioningColorSchema,
    strokeWidth: z.number().min(1).max(16),
  }),
  z.object({
    id: z.string().min(1).max(64),
    type: z.literal("arrow"),
    points: z
      .array(z.number().min(0).max(2000))
      .min(4)
      .max(20)
      .refine((points) => points.length % 2 === 0, "箭头坐标必须成对"),
    color: positioningColorSchema,
    strokeWidth: z.number().min(1).max(16),
  }),
  z.object({
    id: z.string().min(1).max(64),
    type: z.literal("text"),
    x: z.number().min(0).max(2000),
    y: z.number().min(0).max(2000),
    text: z.string().trim().min(1).max(120),
    color: positioningColorSchema,
    fontSize: z.number().int().min(10).max(64),
  }),
  z.object({
    id: z.string().min(1).max(64),
    type: z.literal("slot"),
    x: z.number().min(0).max(2000),
    y: z.number().min(0).max(2000),
    slotKey: z.string().min(1).max(64),
    color: positioningColorSchema,
  }),
]);
export const positioningCanvasSchema = z.object({
  schemaVersion: z.literal(1),
  width: z.number().int().min(320).max(2000),
  height: z.number().int().min(320).max(2000),
  background: z.enum(["CIRCLE_ARENA", "SQUARE_ARENA", "HEX_ARENA", "PLAIN", "CUSTOM_IMAGE"]),
  imageUrl: z.string().url().max(1024).nullable(),
  shapes: z.array(positioningShapeSchema).max(200),
});
export const raidDifficultySchema = z.enum(["HEROIC", "MYTHIC"]);
export const raidProgressPlanListSchema = z.array(
  z.object({
    id: idSchema,
    raidId: idSchema,
    raidName: z.string(),
    raidIcon: z.string().nullable(),
    raidBackground: z.string().nullable(),
    zoneId: z.number().int().nullable(),
    difficulty: raidDifficultySchema,
    season: z.string(),
    name: z.string(),
    status: z.string(),
    startedAt: isoDateTimeSchema,
    completedAt: isoDateTimeSchema.nullable(),
    lastSyncedAt: isoDateTimeSchema.nullable(),
    bosses: z.array(
      z.object({
        progressId: idSchema,
        id: idSchema,
        wclId: z.number().int(),
        name: z.string(),
        icon: z.string().nullable(),
        orderIndex: z.number().int(),
        attemptCount: z.number().int().nonnegative(),
        pullPhases: z.array(raidBossPullPhaseSchema),
        status: z.enum(["NOT_STARTED", "PROGRESSING", "DEFEATED"]),
        bestPercent: z.number().nullable(),
        bestPhaseNumber: z.number().int().positive().nullable(),
        bestPhaseIsIntermission: z.boolean().nullable(),
        firstKillAt: isoDateTimeSchema.nullable(),
        lastKillAt: isoDateTimeSchema.nullable(),
        manuallyOverridden: z.boolean(),
        defaultStrategy: z.object({ id: idSchema, name: z.string() }).nullable(),
      }),
    ),
  }),
);
export const raidEpicTimelineSchema = raidProgressPlanListSchema.element.nullable();
// Backend API contracts not yet consumed by the web client are kept in this
// shared package so both applications continue to use a single schema source.
export const createRaidActivitySchema = createActivitySchema;
export type SignupDecisionInput = z.infer<typeof signupDecisionSchema>;
export type RosterUpdateInput = z.infer<typeof rosterUpdateSchema>;
export type WclGuildProgressSetting = z.infer<typeof wclGuildProgressSettingSchema>;
export type RaidProgressPlanList = z.infer<typeof raidProgressPlanListSchema>;
export type RaidProgressPlan = RaidProgressPlanList[number];
export const raidProgressSyncEnqueueResultSchema = z.object({ jobId: z.string(), followUpJobIds: z.array(z.string()) });
export const raidProgressSyncStatusSchema = z.object({
  jobId: z.string(),
  state: z.string(),
  progress: z.unknown().nullable(),
  result: z.unknown().nullable(),
  failedReason: z.string().nullable(),
});
export const publicProgressSchema = z.object({
  source: z.literal("WCL"),
  region: z.literal("CN"),
  serverId: z.literal(569),
  reports: z.array(
    z.object({
      reportCode: z.string(),
      activityName: z.string(),
      beginAt: isoDateTimeSchema,
      summary: z.record(z.string(), z.unknown()).nullable(),
    }),
  ),
});

export const announcementStatusSchema = z.enum(["DRAFT", "ACTIVE", "ARCHIVED"]);
export const announcementInputSchema = z
  .object({
    title: z.string().trim().min(2).max(128),
    content: z.string().trim().min(1).max(50_000),
    status: announcementStatusSchema,
    audienceType: z.enum(["ALL", "GROUPS"]),
    groupIds: z.array(idSchema).max(50).default([]),
    isPinned: z.boolean().default(false),
    publishAt: isoDateTimeSchema,
    expireAt: isoDateTimeSchema.nullable().optional(),
  })
  .superRefine((value, context) => {
    if (new Set(value.groupIds).size !== value.groupIds.length) {
      context.addIssue({ code: "custom", path: ["groupIds"], message: "公告身份组不能重复" });
    }
    if (value.audienceType === "GROUPS" && !value.groupIds.length) {
      context.addIssue({ code: "custom", path: ["groupIds"], message: "按身份组投放时至少选择一个身份组" });
    }
    if (value.expireAt && new Date(value.expireAt) <= new Date(value.publishAt)) {
      context.addIssue({ code: "custom", path: ["expireAt"], message: "公告到期时间必须晚于发布时间" });
    }
  });
export type AnnouncementInput = z.infer<typeof announcementInputSchema>;
export const announcementSchema = z.object({
  id: idSchema,
  title: z.string(),
  content: z.string(),
  status: announcementStatusSchema,
  audienceType: z.enum(["ALL", "GROUPS"]),
  isPinned: z.boolean(),
  publishAt: isoDateTimeSchema,
  expireAt: isoDateTimeSchema.nullable(),
  createdAt: isoDateTimeSchema,
  updatedAt: isoDateTimeSchema,
  groupIds: z.array(idSchema),
  canManage: z.boolean(),
});
export const announcementListSchema = z.array(announcementSchema);

export const healthResponseSchema = z.object({
  status: z.literal("ok"),
  service: z.literal("ttz-api"),
  timestamp: z.string().datetime(),
});
export const healthReadyResponseSchema = healthResponseSchema.extend({
  dependencies: z.object({ database: z.literal("ok") }),
});
export type HealthResponse = z.infer<typeof healthResponseSchema>;
