ALTER TABLE `raids`
    ADD COLUMN `season_id` BIGINT UNSIGNED NULL AFTER `sort`,
    ADD COLUMN `wcl_zone_id` INT UNSIGNED NULL AFTER `season_id`,
    ADD COLUMN `introduced_patch_id` BIGINT UNSIGNED NULL AFTER `wcl_zone_id`,
    ADD INDEX `idx_raid_season_wcl_zone` (`season_id`, `wcl_zone_id`),
    ADD INDEX `idx_raid_introduced_patch` (`introduced_patch_id`);

UPDATE `raids` AS raid
INNER JOIN `game_season_raids` AS season_raid ON season_raid.`raid_id` = raid.`id`
SET raid.`season_id` = season_raid.`season_id`,
    raid.`wcl_zone_id` = season_raid.`wcl_zone_id`;

ALTER TABLE `raids`
    ADD CONSTRAINT `fk_raid_season` FOREIGN KEY (`season_id`) REFERENCES `game_seasons` (`id`) ON DELETE SET NULL ON UPDATE RESTRICT,
    ADD CONSTRAINT `fk_raid_introduced_patch` FOREIGN KEY (`introduced_patch_id`) REFERENCES `game_patches` (`id`) ON DELETE SET NULL ON UPDATE RESTRICT;

ALTER TABLE `game_season_raids`
    DROP FOREIGN KEY `fk_game_season_raid_from_patch`,
    DROP FOREIGN KEY `fk_game_season_raid_until_patch`,
    DROP FOREIGN KEY `fk_game_season_raid_raid`,
    DROP FOREIGN KEY `fk_game_season_raid_season`;

DROP TABLE `game_season_raids`;

ALTER TABLE `game_season_dungeons`
    DROP FOREIGN KEY `fk_game_season_dungeon_from_patch`,
    DROP FOREIGN KEY `fk_game_season_dungeon_until_patch`,
    DROP INDEX `idx_game_season_dungeon_from_patch`,
    DROP INDEX `idx_game_season_dungeon_until_patch`,
    DROP COLUMN `available_from_patch_id`,
    DROP COLUMN `available_until_patch_id`;
