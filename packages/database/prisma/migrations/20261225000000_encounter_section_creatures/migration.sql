-- Extend JournalEncounterSection rows so Type=1 sections can own creature model assets.
ALTER TABLE `game_encounter_sections`
    ADD COLUMN `icon_creature_display_info_id` INTEGER UNSIGNED NULL COMMENT 'CreatureDisplayInfo.ID，用于 Type=1 生物章节追溯外观变体' AFTER `body_text`,
    ADD COLUMN `model_id` INTEGER UNSIGNED NULL COMMENT 'IconCreatureDisplayInfo.ModelID，并校验 CreatureModelData.ID' AFTER `icon_creature_display_info_id`,
    ADD COLUMN `ui_model_scene_id` INTEGER UNSIGNED NULL COMMENT 'JournalEncounterSection 的 UI 模型场景 ID' AFTER `model_id`,
    ADD COLUMN `gif_asset_key` VARCHAR(512) NULL COMMENT 'Type=1 生物章节的模型渲染 GIF COS object key' AFTER `icon_asset_key`,
    ADD INDEX `idx_game_encounter_section_model`(`model_id`),
    ADD CONSTRAINT `fk_game_encounter_section_model` FOREIGN KEY (`model_id`) REFERENCES `game_creature_models`(`model_id`) ON DELETE SET NULL ON UPDATE RESTRICT;

-- Carry forward legacy GIFs only where the encounter/model relationship identifies one section and one legacy row.
CREATE TEMPORARY TABLE `_ttz_section_creature_gif_backfill` AS
SELECT unique_section.`journal_encounter_id`, unique_section.`model_id`, unique_creature.`gif_asset_key`
FROM (
    SELECT `journal_encounter_id`, `model_id`
    FROM `game_encounter_sections`
    WHERE `source_type` = 1
      AND `model_id` IS NOT NULL
    GROUP BY `journal_encounter_id`, `model_id`
    HAVING COUNT(*) = 1
) AS unique_section
INNER JOIN (
    SELECT `journal_encounter_id`, `model_id`, MAX(`gif_asset_key`) AS `gif_asset_key`
    FROM `game_encounter_creatures`
    WHERE `gif_asset_key` IS NOT NULL
      AND `model_id` IS NOT NULL
    GROUP BY `journal_encounter_id`, `model_id`
    HAVING COUNT(*) = 1
 ) AS unique_creature
    ON unique_creature.`journal_encounter_id` = unique_section.`journal_encounter_id`
   AND unique_creature.`model_id` = unique_section.`model_id`;

UPDATE `game_encounter_sections` AS section
INNER JOIN `_ttz_section_creature_gif_backfill` AS backfill
    ON backfill.`journal_encounter_id` = section.`journal_encounter_id`
   AND backfill.`model_id` = section.`model_id`
SET section.`gif_asset_key` = backfill.`gif_asset_key`
WHERE section.`source_type` = 1
  AND section.`gif_asset_key` IS NULL
  AND section.`model_id` IS NOT NULL;

DROP TEMPORARY TABLE `_ttz_section_creature_gif_backfill`;
