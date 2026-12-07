ALTER TABLE `wcl_guild_attendance_reports`
    DROP CHECK `chk_wcl_guild_attendance_report_status`;

ALTER TABLE `wcl_guild_attendance_reports`
    MODIFY COLUMN `status` TINYINT NOT NULL DEFAULT 0 COMMENT '0待处理 1已同步 2同步失败 3无匹配难度Boss',
    ADD CONSTRAINT `chk_wcl_guild_attendance_report_status` CHECK (`status` IN (0, 1, 2, 3));

UPDATE `raid_progress_plans`
SET `wcl_attendance_last_synced_at` = NULL;

UPDATE `wcl_guild_attendance_reports`
SET `status` = 0;
