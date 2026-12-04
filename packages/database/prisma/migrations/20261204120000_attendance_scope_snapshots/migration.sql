ALTER TABLE `activities`
    ADD COLUMN `wcl_attendance_last_synced_at` DATETIME(0) NULL,
    ADD COLUMN `signup_snapshot_completed_at` DATETIME(0) NULL,
    ADD INDEX `idx_activity_signup_snapshot_due` (`status`, `signup_deadline`, `signup_snapshot_completed_at`),
    ADD INDEX `idx_activity_wcl_attendance_sync` (`status`, `attendance_enabled`, `wcl_attendance_last_synced_at`, `end_at`);

ALTER TABLE `guild_groups`
    ADD COLUMN `wcl_guild_tag_id` INT UNSIGNED NULL COMMENT '用于将该身份组的 WCL 小队标签与出勤报告匹配。';

CREATE TABLE `guild_group_membership_history` (
    `id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
    `group_id` BIGINT UNSIGNED NOT NULL,
    `user_id` BIGINT UNSIGNED NOT NULL,
    `joined_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `left_at` DATETIME(3) NULL,
    `added_by` BIGINT UNSIGNED NULL,
    `removed_by` BIGINT UNSIGNED NULL,
    PRIMARY KEY (`id`),
    INDEX `idx_group_membership_history_effective` (`group_id`, `user_id`, `joined_at`, `left_at`),
    INDEX `idx_group_membership_history_user_effective` (`user_id`, `joined_at`, `left_at`),
    INDEX `idx_group_membership_history_added_by` (`added_by`),
    INDEX `idx_group_membership_history_removed_by` (`removed_by`),
    CONSTRAINT `fk_group_membership_history_group` FOREIGN KEY (`group_id`) REFERENCES `guild_groups` (`id`) ON DELETE CASCADE ON UPDATE RESTRICT,
    CONSTRAINT `fk_group_membership_history_user` FOREIGN KEY (`user_id`) REFERENCES `users` (`id`) ON DELETE RESTRICT ON UPDATE RESTRICT,
    CONSTRAINT `fk_group_membership_history_added_by` FOREIGN KEY (`added_by`) REFERENCES `users` (`id`) ON DELETE SET NULL ON UPDATE RESTRICT,
    CONSTRAINT `fk_group_membership_history_removed_by` FOREIGN KEY (`removed_by`) REFERENCES `users` (`id`) ON DELETE SET NULL ON UPDATE RESTRICT
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci COMMENT='身份组成员有效期历史；移出当前组时结束时间区间，不删除该条记录。';

INSERT INTO `guild_group_membership_history` (`group_id`, `user_id`, `joined_at`, `added_by`)
SELECT `group_id`, `user_id`, `created_at`, `added_by`
FROM `guild_group_members`;

CREATE TABLE `guild_group_progress_plans` (
    `id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
    `group_id` BIGINT UNSIGNED NOT NULL,
    `progress_plan_id` BIGINT UNSIGNED NOT NULL,
    `active_from` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `inactive_at` DATETIME(3) NULL,
    PRIMARY KEY (`id`),
    UNIQUE INDEX `uk_guild_group_plan_active_period` (`group_id`, `progress_plan_id`, `active_from`),
    INDEX `idx_guild_group_plan_plan` (`progress_plan_id`, `inactive_at`, `group_id`),
    INDEX `idx_guild_group_plan_group` (`group_id`, `inactive_at`),
    CONSTRAINT `fk_guild_group_plan_group` FOREIGN KEY (`group_id`) REFERENCES `guild_groups` (`id`) ON DELETE CASCADE ON UPDATE RESTRICT,
    CONSTRAINT `fk_guild_group_plan_plan` FOREIGN KEY (`progress_plan_id`) REFERENCES `raid_progress_plans` (`id`) ON DELETE CASCADE ON UPDATE RESTRICT
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci COMMENT='进度计划与身份组多对多关系。';

CREATE TABLE `activity_signup_snapshots` (
    `id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
    `activity_id` BIGINT UNSIGNED NOT NULL,
    `progress_plan_id` BIGINT UNSIGNED NOT NULL,
    `user_id` BIGINT UNSIGNED NOT NULL,
    `signup_intent` TINYINT NOT NULL COMMENT '0=正常报名，1=主动替补，2=请假，3=未报名。',
    `snapshot_at` DATETIME(0) NOT NULL DEFAULT CURRENT_TIMESTAMP(0),
    PRIMARY KEY (`id`),
    UNIQUE INDEX `uk_activity_signup_snapshot_user` (`activity_id`, `user_id`),
    INDEX `idx_signup_snapshot_plan_time` (`progress_plan_id`, `snapshot_at`),
    INDEX `idx_signup_snapshot_user_time` (`user_id`, `snapshot_at`),
    CONSTRAINT `fk_signup_snapshot_activity` FOREIGN KEY (`activity_id`) REFERENCES `activities` (`id`) ON DELETE CASCADE ON UPDATE RESTRICT,
    CONSTRAINT `fk_signup_snapshot_plan` FOREIGN KEY (`progress_plan_id`) REFERENCES `raid_progress_plans` (`id`) ON DELETE RESTRICT ON UPDATE RESTRICT,
    CONSTRAINT `fk_signup_snapshot_user` FOREIGN KEY (`user_id`) REFERENCES `users` (`id`) ON DELETE RESTRICT ON UPDATE RESTRICT
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci COMMENT='活动报名截止时的身份组成员与报名意图快照；每位成员每场活动仅保留一条统计记录。';

CREATE TABLE `activity_signup_snapshot_groups` (
    `snapshot_id` BIGINT UNSIGNED NOT NULL,
    `group_id` BIGINT UNSIGNED NOT NULL,
    PRIMARY KEY (`snapshot_id`, `group_id`),
    INDEX `idx_signup_snapshot_group_group` (`group_id`, `snapshot_id`),
    CONSTRAINT `fk_signup_snapshot_group_snapshot` FOREIGN KEY (`snapshot_id`) REFERENCES `activity_signup_snapshots` (`id`) ON DELETE CASCADE ON UPDATE RESTRICT,
    CONSTRAINT `fk_signup_snapshot_group_group` FOREIGN KEY (`group_id`) REFERENCES `guild_groups` (`id`) ON DELETE RESTRICT ON UPDATE RESTRICT
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci COMMENT='保存该用户在报名截止时属于的一个身份组，避免多组成员重复扩大分母。';
