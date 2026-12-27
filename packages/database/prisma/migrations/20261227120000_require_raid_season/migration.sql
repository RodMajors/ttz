UPDATE `raids` AS raid
INNER JOIN `game_version_state` AS version_state ON version_state.`id` = 1
SET raid.`season_id` = version_state.`current_season_id`
WHERE raid.`season_id` IS NULL;

ALTER TABLE `raids`
    DROP FOREIGN KEY `fk_raid_season`;

ALTER TABLE `raids`
    MODIFY COLUMN `season_id` BIGINT UNSIGNED NOT NULL,
    ADD CONSTRAINT `fk_raid_season` FOREIGN KEY (`season_id`) REFERENCES `game_seasons` (`id`) ON DELETE RESTRICT ON UPDATE RESTRICT;
