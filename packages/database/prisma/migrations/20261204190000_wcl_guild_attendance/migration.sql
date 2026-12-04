ALTER TABLE `raid_progress_plans`
    ADD COLUMN `wcl_attendance_last_synced_at` DATETIME(0) NULL;

CREATE TABLE `wcl_guild_attendance_reports` (
    `id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
    `progress_plan_id` BIGINT UNSIGNED NOT NULL,
    `report_code` VARCHAR(32) NOT NULL,
    `guild_tag_id` INT UNSIGNED NOT NULL,
    `zone_id` INT NOT NULL,
    `started_at` DATETIME(3) NOT NULL,
    `status` TINYINT NOT NULL DEFAULT 0 COMMENT '0待处理 1已同步 2同步失败',
    `imported_at` DATETIME(0) NULL,
    `error_message` VARCHAR(1000) NULL,
    `last_seen_at` DATETIME(0) NOT NULL DEFAULT CURRENT_TIMESTAMP(0),
    `created_at` DATETIME(0) NOT NULL DEFAULT CURRENT_TIMESTAMP(0),
    `updated_at` DATETIME(0) NOT NULL DEFAULT CURRENT_TIMESTAMP(0) ON UPDATE CURRENT_TIMESTAMP(0),
    PRIMARY KEY (`id`),
    UNIQUE INDEX `uk_wcl_guild_attendance_plan_report` (`progress_plan_id`, `report_code`),
    INDEX `idx_wcl_guild_attendance_plan_time` (`progress_plan_id`, `status`, `started_at`),
    INDEX `idx_wcl_guild_attendance_tag_zone_time` (`guild_tag_id`, `zone_id`, `started_at`),
    CONSTRAINT `fk_wcl_guild_attendance_report_plan` FOREIGN KEY (`progress_plan_id`) REFERENCES `raid_progress_plans` (`id`) ON DELETE CASCADE ON UPDATE RESTRICT,
    CONSTRAINT `chk_wcl_guild_attendance_report_status` CHECK (`status` IN (0, 1, 2))
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci COMMENT='独立于活动的公会、副本和 Guild Tag 级 WCL 出勤报告索引。';

CREATE TABLE `wcl_guild_attendance_members` (
    `report_id` BIGINT UNSIGNED NOT NULL,
    `actor_id` INT UNSIGNED NOT NULL,
    `user_id` BIGINT UNSIGNED NOT NULL,
    `character_id` BIGINT UNSIGNED NULL,
    `character_name_snapshot` VARCHAR(64) NULL,
    `realm_snapshot` VARCHAR(64) NULL,
    `status` TINYINT NOT NULL COMMENT '1正常出席 5替补',
    `created_at` DATETIME(0) NOT NULL DEFAULT CURRENT_TIMESTAMP(0),
    `updated_at` DATETIME(0) NOT NULL DEFAULT CURRENT_TIMESTAMP(0) ON UPDATE CURRENT_TIMESTAMP(0),
    PRIMARY KEY (`report_id`, `actor_id`),
    INDEX `idx_wcl_guild_attendance_member_user` (`user_id`, `report_id`),
    INDEX `idx_wcl_guild_attendance_member_report_user` (`report_id`, `user_id`),
    INDEX `idx_wcl_guild_attendance_member_character` (`character_id`),
    CONSTRAINT `fk_wcl_guild_attendance_member_report` FOREIGN KEY (`report_id`) REFERENCES `wcl_guild_attendance_reports` (`id`) ON DELETE CASCADE ON UPDATE RESTRICT,
    CONSTRAINT `fk_wcl_guild_attendance_member_user` FOREIGN KEY (`user_id`) REFERENCES `users` (`id`) ON DELETE RESTRICT ON UPDATE RESTRICT,
    CONSTRAINT `fk_wcl_guild_attendance_member_character` FOREIGN KEY (`character_id`) REFERENCES `characters` (`id`) ON DELETE SET NULL ON UPDATE RESTRICT,
    CONSTRAINT `chk_wcl_guild_attendance_member_status` CHECK (`status` IN (1, 5))
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci COMMENT='公会 WCL 报告中已通过角色验证匹配的成员出席或替补观测。';
