CREATE TABLE `game_expansions` (
    `id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
    `code` VARCHAR(32) NOT NULL,
    `name` VARCHAR(64) NOT NULL,
    `name_en` VARCHAR(64) NULL,
    `version_major` SMALLINT UNSIGNED NOT NULL,
    `sort_order` INTEGER NOT NULL DEFAULT 0,
    UNIQUE INDEX `uk_game_expansion_code` (`code`),
    UNIQUE INDEX `uk_game_expansion_major` (`version_major`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_0900_ai_ci;

CREATE TABLE `game_seasons` (
    `id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
    `expansion_id` BIGINT UNSIGNED NOT NULL,
    `code` VARCHAR(48) NOT NULL,
    `name` VARCHAR(96) NOT NULL,
    `name_en` VARCHAR(96) NULL,
    `ordinal` SMALLINT UNSIGNED NOT NULL,
    `wcl_season_key` VARCHAR(64) NULL,
    `starts_at` DATETIME(0) NULL,
    `ends_at` DATETIME(0) NULL,
    `sort_order` INTEGER NOT NULL DEFAULT 0,
    UNIQUE INDEX `uk_game_season_code` (`code`),
    UNIQUE INDEX `uk_game_season_expansion_ordinal` (`expansion_id`, `ordinal`),
    INDEX `idx_game_season_expansion_order` (`expansion_id`, `sort_order`),
    PRIMARY KEY (`id`),
    CONSTRAINT `fk_game_season_expansion` FOREIGN KEY (`expansion_id`) REFERENCES `game_expansions` (`id`) ON DELETE RESTRICT ON UPDATE RESTRICT
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_0900_ai_ci;

CREATE TABLE `game_patches` (
    `id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
    `expansion_id` BIGINT UNSIGNED NOT NULL,
    `season_id` BIGINT UNSIGNED NULL,
    `version` VARCHAR(24) NOT NULL,
    `released_at` DATETIME(0) NULL,
    `notes` VARCHAR(255) NULL,
    UNIQUE INDEX `uk_game_patch_expansion_version` (`expansion_id`, `version`),
    INDEX `idx_game_patch_season_release` (`season_id`, `released_at`),
    PRIMARY KEY (`id`),
    CONSTRAINT `fk_game_patch_expansion` FOREIGN KEY (`expansion_id`) REFERENCES `game_expansions` (`id`) ON DELETE RESTRICT ON UPDATE RESTRICT,
    CONSTRAINT `fk_game_patch_season` FOREIGN KEY (`season_id`) REFERENCES `game_seasons` (`id`) ON DELETE SET NULL ON UPDATE RESTRICT
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_0900_ai_ci;

CREATE TABLE `game_version_state` (
    `id` TINYINT NOT NULL DEFAULT 1,
    `current_season_id` BIGINT UNSIGNED NOT NULL,
    `current_patch_id` BIGINT UNSIGNED NULL,
    `updated_by` BIGINT UNSIGNED NULL,
    `updated_at` DATETIME(0) NOT NULL DEFAULT CURRENT_TIMESTAMP(0),
    `note` VARCHAR(255) NULL,
    UNIQUE INDEX `uk_game_version_current_season` (`current_season_id`),
    UNIQUE INDEX `uk_game_version_current_patch` (`current_patch_id`),
    INDEX `idx_game_version_updated_by` (`updated_by`),
    PRIMARY KEY (`id`),
    CONSTRAINT `fk_game_version_current_season` FOREIGN KEY (`current_season_id`) REFERENCES `game_seasons` (`id`) ON DELETE RESTRICT ON UPDATE RESTRICT,
    CONSTRAINT `fk_game_version_current_patch` FOREIGN KEY (`current_patch_id`) REFERENCES `game_patches` (`id`) ON DELETE RESTRICT ON UPDATE RESTRICT,
    CONSTRAINT `fk_game_version_updated_by` FOREIGN KEY (`updated_by`) REFERENCES `users` (`id`) ON DELETE SET NULL ON UPDATE RESTRICT
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_0900_ai_ci;

CREATE TABLE `game_season_raids` (
    `season_id` BIGINT UNSIGNED NOT NULL,
    `raid_id` BIGINT UNSIGNED NOT NULL,
    `wcl_zone_id` INTEGER UNSIGNED NULL,
    `sort_order` INTEGER NOT NULL DEFAULT 0,
    `available_from_patch_id` BIGINT UNSIGNED NULL,
    `available_until_patch_id` BIGINT UNSIGNED NULL,
    INDEX `idx_game_season_raid_wcl_zone` (`season_id`, `wcl_zone_id`),
    INDEX `idx_game_season_raid_raid` (`raid_id`, `season_id`),
    INDEX `idx_game_season_raid_from_patch` (`available_from_patch_id`),
    INDEX `idx_game_season_raid_until_patch` (`available_until_patch_id`),
    PRIMARY KEY (`season_id`, `raid_id`),
    CONSTRAINT `fk_game_season_raid_season` FOREIGN KEY (`season_id`) REFERENCES `game_seasons` (`id`) ON DELETE CASCADE ON UPDATE RESTRICT,
    CONSTRAINT `fk_game_season_raid_raid` FOREIGN KEY (`raid_id`) REFERENCES `raids` (`id`) ON DELETE CASCADE ON UPDATE RESTRICT,
    CONSTRAINT `fk_game_season_raid_from_patch` FOREIGN KEY (`available_from_patch_id`) REFERENCES `game_patches` (`id`) ON DELETE SET NULL ON UPDATE RESTRICT,
    CONSTRAINT `fk_game_season_raid_until_patch` FOREIGN KEY (`available_until_patch_id`) REFERENCES `game_patches` (`id`) ON DELETE SET NULL ON UPDATE RESTRICT
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_0900_ai_ci;

CREATE TABLE `game_season_dungeons` (
    `season_id` BIGINT UNSIGNED NOT NULL,
    `dungeon_id` BIGINT UNSIGNED NOT NULL,
    `sort_order` INTEGER NOT NULL DEFAULT 0,
    `available_from_patch_id` BIGINT UNSIGNED NULL,
    `available_until_patch_id` BIGINT UNSIGNED NULL,
    INDEX `idx_game_season_dungeon_order` (`season_id`, `sort_order`),
    INDEX `idx_game_season_dungeon_from_patch` (`available_from_patch_id`),
    INDEX `idx_game_season_dungeon_until_patch` (`available_until_patch_id`),
    PRIMARY KEY (`season_id`, `dungeon_id`),
    CONSTRAINT `fk_game_season_dungeon_season` FOREIGN KEY (`season_id`) REFERENCES `game_seasons` (`id`) ON DELETE CASCADE ON UPDATE RESTRICT,
    CONSTRAINT `fk_game_season_dungeon_dungeon` FOREIGN KEY (`dungeon_id`) REFERENCES `dungeons` (`id`) ON DELETE CASCADE ON UPDATE RESTRICT,
    CONSTRAINT `fk_game_season_dungeon_from_patch` FOREIGN KEY (`available_from_patch_id`) REFERENCES `game_patches` (`id`) ON DELETE SET NULL ON UPDATE RESTRICT,
    CONSTRAINT `fk_game_season_dungeon_until_patch` FOREIGN KEY (`available_until_patch_id`) REFERENCES `game_patches` (`id`) ON DELETE SET NULL ON UPDATE RESTRICT
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_0900_ai_ci;

INSERT INTO `game_expansions` (`code`, `name`, `name_en`, `version_major`, `sort_order`)
VALUES ('midnight', '至暗之夜', 'Midnight', 12, 12);

SET @midnight_expansion_id = (SELECT `id` FROM `game_expansions` WHERE `code` = 'midnight');
INSERT INTO `game_seasons` (`expansion_id`, `code`, `name`, `name_en`, `ordinal`, `sort_order`)
VALUES
    (@midnight_expansion_id, 'midnight-s1', '第一赛季', 'Season 1', 1, 1),
    (@midnight_expansion_id, 'midnight-s2', '乌拉特克的诅咒', 'Season 2', 2, 2);

SET @midnight_s1_id = (SELECT `id` FROM `game_seasons` WHERE `code` = 'midnight-s1');
SET @midnight_s2_id = (SELECT `id` FROM `game_seasons` WHERE `code` = 'midnight-s2');
INSERT INTO `game_patches` (`expansion_id`, `season_id`, `version`)
VALUES
    (@midnight_expansion_id, @midnight_s1_id, '12.0.0'),
    (@midnight_expansion_id, @midnight_s2_id, '12.1.0'),
    (@midnight_expansion_id, @midnight_s2_id, '12.1.5'),
    (@midnight_expansion_id, @midnight_s2_id, '12.1.7');

SET @midnight_current_patch_id = (
    SELECT `id` FROM `game_patches`
    WHERE `expansion_id` = @midnight_expansion_id AND `version` = '12.1.7'
);

INSERT INTO `game_version_state` (`id`, `current_season_id`, `current_patch_id`, `note`)
VALUES (1, @midnight_s2_id, @midnight_current_patch_id, '当前配置由集中版本目录管理');

INSERT INTO `game_season_raids` (`season_id`, `raid_id`, `wcl_zone_id`, `sort_order`)
SELECT @midnight_s2_id, raid.`id`, 53,
       CASE raid.`name`
           WHEN '烈毒之渊' THEN 1
           WHEN '潮缚石窟' THEN 2
           WHEN '基希克斯破封' THEN 3
           ELSE COALESCE(raid.`sort`, 0)
       END
FROM `raids` AS raid
WHERE raid.`name` IN ('烈毒之渊', '潮缚石窟', '基希克斯破封');

ALTER TABLE `raid_progress_plans`
    ADD COLUMN `season_id` BIGINT UNSIGNED NULL AFTER `raid_id`,
    ADD COLUMN `season_name_snapshot` VARCHAR(96) NULL AFTER `difficulty`;

UPDATE `raid_progress_plans`
SET `season_id` = @midnight_s2_id,
    `season_name_snapshot` = `season`;

ALTER TABLE `raid_progress_plans`
    MODIFY COLUMN `season_id` BIGINT UNSIGNED NOT NULL,
    MODIFY COLUMN `season_name_snapshot` VARCHAR(96) NOT NULL,
    DROP INDEX `uk_raid_progress_plan_raid_difficulty`,
    DROP INDEX `idx_raid_progress_plan_raid_season`,
    ADD UNIQUE INDEX `uk_raid_progress_plan_raid_difficulty_season` (`raid_id`, `difficulty`, `season_id`),
    ADD INDEX `idx_raid_progress_plan_raid_season` (`raid_id`, `season_id`),
    ADD CONSTRAINT `fk_raid_progress_plan_season` FOREIGN KEY (`season_id`) REFERENCES `game_seasons` (`id`) ON DELETE RESTRICT ON UPDATE RESTRICT,
    DROP COLUMN `season`;

ALTER TABLE `game_data_sync_runs`
    ADD COLUMN `game_patch_id` BIGINT UNSIGNED NULL AFTER `source_build`,
    ADD INDEX `idx_game_data_sync_patch` (`game_patch_id`),
    ADD CONSTRAINT `fk_game_data_sync_patch` FOREIGN KEY (`game_patch_id`) REFERENCES `game_patches` (`id`) ON DELETE SET NULL ON UPDATE RESTRICT;

ALTER TABLE `wcl_guild_progress_settings`
    DROP COLUMN `zone_id`,
    DROP COLUMN `season`;

ALTER TABLE `raids`
    DROP INDEX `uk_raid_wcl_zone_id`,
    DROP COLUMN `wcl_zone_id`,
    DROP COLUMN `expansion`,
    DROP COLUMN `season`;

ALTER TABLE `dungeons`
    DROP COLUMN `expansion`,
    DROP COLUMN `season`;
