ALTER TABLE `activities`
    DROP CHECK `chk_activities_attendance_enabled`;

ALTER TABLE `activities`
    DROP INDEX `idx_activity_wcl_attendance_sync`,
    DROP COLUMN `attendance_enabled`,
    DROP COLUMN `wcl_attendance_last_synced_at`;
