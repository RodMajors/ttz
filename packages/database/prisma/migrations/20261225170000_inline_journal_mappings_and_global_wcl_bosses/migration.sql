-- Move the one-to-one Journal references onto their owning Raid and Boss rows.
ALTER TABLE `raids`
    ADD COLUMN `journal_instance_id` INT UNSIGNED NULL COMMENT '关联的 Blizzard JournalInstance ID' AFTER `wcl_zone_id`;

UPDATE `raids` AS raid
INNER JOIN `raid_game_instance_mappings` AS mapping ON mapping.`raid_id` = raid.`id`
SET raid.`journal_instance_id` = mapping.`journal_instance_id`;

ALTER TABLE `bosses`
    ADD COLUMN `journal_encounter_id` INT UNSIGNED NULL COMMENT '关联的 Blizzard JournalEncounter ID' AFTER `wcl_id`;

UPDATE `bosses` AS boss
INNER JOIN `boss_game_data_mappings` AS mapping ON mapping.`boss_id` = boss.`id`
SET boss.`journal_encounter_id` = mapping.`journal_encounter_id`;

DROP TABLE `boss_game_data_mappings`;
DROP TABLE `raid_game_instance_mappings`;

ALTER TABLE `raids`
    ADD UNIQUE INDEX `uk_raid_journal_instance` (`journal_instance_id`),
    ADD CONSTRAINT `fk_raid_journal_instance`
        FOREIGN KEY (`journal_instance_id`) REFERENCES `game_journal_instances` (`journal_instance_id`)
        ON DELETE RESTRICT ON UPDATE RESTRICT;

ALTER TABLE `bosses`
    DROP INDEX `uk_raid_boss_wcl_id`,
    ADD UNIQUE INDEX `uk_boss_wcl_id` (`wcl_id`),
    ADD UNIQUE INDEX `uk_boss_journal_encounter` (`journal_encounter_id`),
    ADD CONSTRAINT `fk_boss_journal_encounter`
        FOREIGN KEY (`journal_encounter_id`) REFERENCES `game_encounters` (`journal_encounter_id`)
        ON DELETE RESTRICT ON UPDATE RESTRICT;
