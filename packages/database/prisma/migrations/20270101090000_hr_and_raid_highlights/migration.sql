-- CreateTable
CREATE TABLE `hr_contact_config` (
    `id` TINYINT NOT NULL,
    `asset_key` VARCHAR(512) NOT NULL,
    `owner_user_id` BIGINT UNSIGNED NOT NULL,
    `updated_by` BIGINT UNSIGNED NOT NULL,
    `updated_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    INDEX `idx_hr_contact_owner`(`owner_user_id`),
    INDEX `idx_hr_contact_updater`(`updated_by`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `hr_contact_history` (
    `id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
    `asset_key` VARCHAR(512) NOT NULL,
    `owner_user_id` BIGINT UNSIGNED NOT NULL,
    `changed_by` BIGINT UNSIGNED NOT NULL,
    `changed_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    INDEX `idx_hr_contact_history_owner`(`owner_user_id`),
    INDEX `idx_hr_contact_history_actor`(`changed_by`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `raid_highlights` (
    `id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
    `progress_plan_id` BIGINT UNSIGNED NOT NULL,
    `boss_id` BIGINT UNSIGNED NOT NULL,
    `asset_key` VARCHAR(512) NOT NULL,
    `video_url` VARCHAR(2048) NULL,
    `is_default` BOOLEAN NOT NULL DEFAULT false,
    `default_slot` TINYINT GENERATED ALWAYS AS (IF(`is_default`, 1, NULL)) STORED,
    `uploaded_by` BIGINT UNSIGNED NOT NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    INDEX `idx_raid_highlight_boss`(`boss_id`),
    INDEX `idx_raid_highlight_uploader`(`uploaded_by`),
    UNIQUE INDEX `uk_raid_highlight_default`(`progress_plan_id`, `boss_id`, `default_slot`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- AddForeignKey
ALTER TABLE `hr_contact_config` ADD CONSTRAINT `fk_hr_contact_owner` FOREIGN KEY (`owner_user_id`) REFERENCES `users`(`id`) ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE `hr_contact_config` ADD CONSTRAINT `fk_hr_contact_updater` FOREIGN KEY (`updated_by`) REFERENCES `users`(`id`) ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE `hr_contact_history` ADD CONSTRAINT `fk_hr_contact_history_owner` FOREIGN KEY (`owner_user_id`) REFERENCES `users`(`id`) ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE `hr_contact_history` ADD CONSTRAINT `fk_hr_contact_history_actor` FOREIGN KEY (`changed_by`) REFERENCES `users`(`id`) ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE `raid_highlights` ADD CONSTRAINT `fk_raid_highlight_plan` FOREIGN KEY (`progress_plan_id`) REFERENCES `raid_progress_plans`(`id`) ON DELETE CASCADE ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE `raid_highlights` ADD CONSTRAINT `fk_raid_highlight_boss` FOREIGN KEY (`boss_id`) REFERENCES `bosses`(`id`) ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE `raid_highlights` ADD CONSTRAINT `fk_raid_highlight_uploader` FOREIGN KEY (`uploaded_by`) REFERENCES `users`(`id`) ON DELETE RESTRICT ON UPDATE RESTRICT;


INSERT INTO guild_groups (id, name, code, is_active, sort)
SELECT 2, 'HR', 'hr', 1, 2 WHERE NOT EXISTS (SELECT 1 FROM guild_groups WHERE id = 2 OR code = 'hr');
