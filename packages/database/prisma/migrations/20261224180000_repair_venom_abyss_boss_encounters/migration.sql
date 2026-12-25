-- RaidPlan catalog 的 encounter 值是 WCL DungeonEncounterID。
-- 烈毒之渊两条人工 BossGameDataMapping 曾经交叉，按本团本 JournalInstance 精确重建。
CREATE TEMPORARY TABLE `_tmp_venom_abyss_boss_mapping_repair` AS
SELECT
    b.`id` AS `boss_id`,
    b.`wcl_id` AS `dungeon_encounter_id`,
    m.`mapping_source` AS `mapping_source`,
    m.`created_at` AS `created_at`
FROM `bosses` b
INNER JOIN `positioning_map_sources` source
    ON source.`raid_id` = b.`raid_id`
   AND source.`source_path` = 'wow.midnight.venomabyss'
LEFT JOIN `boss_game_data_mappings` m ON m.`boss_id` = b.`id`
WHERE b.`wcl_id` IN (3455, 3497);

DELETE mapping
FROM `boss_game_data_mappings` mapping
INNER JOIN `_tmp_venom_abyss_boss_mapping_repair` repair ON repair.`boss_id` = mapping.`boss_id`;

INSERT INTO `boss_game_data_mappings` (`boss_id`, `journal_encounter_id`, `mapping_source`, `created_at`)
SELECT
    repair.`boss_id`,
    encounter.`journal_encounter_id`,
    COALESCE(repair.`mapping_source`, 'MANUAL'),
    COALESCE(repair.`created_at`, CURRENT_TIMESTAMP(0))
FROM `_tmp_venom_abyss_boss_mapping_repair` repair
INNER JOIN `raid_game_instance_mappings` instance
    ON instance.`raid_id` = (
        SELECT source.`raid_id`
        FROM `positioning_map_sources` source
        WHERE source.`source_path` = 'wow.midnight.venomabyss'
        LIMIT 1
    )
INNER JOIN `game_encounters` encounter
    ON encounter.`dungeon_encounter_id` = repair.`dungeon_encounter_id`
   AND encounter.`journal_instance_id` = instance.`journal_instance_id`;

-- 已有 RaidPlan 候选/版本也按 stable source boss key 修复归属，不要求重新下载地图。
UPDATE `positioning_map_assets` asset
INNER JOIN `positioning_map_sources` source ON source.`raid_id` = asset.`source_id`
INNER JOIN `bosses` boss
    ON boss.`raid_id` = source.`raid_id`
   AND boss.`wcl_id` = CASE asset.`source_boss_key`
       WHEN '03.vashnik' THEN 3455
       WHEN '04.lostexplorers' THEN 3497
   END
SET asset.`boss_id` = boss.`id`
WHERE source.`source_path` = 'wow.midnight.venomabyss'
  AND asset.`source_boss_key` IN ('03.vashnik', '04.lostexplorers');

UPDATE `positioning_map_versions` version
INNER JOIN `positioning_map_assets` asset ON asset.`id` = version.`asset_id`
INNER JOIN `positioning_map_sources` source ON source.`raid_id` = asset.`source_id`
SET version.`boss_id` = asset.`boss_id`
WHERE source.`source_path` = 'wow.midnight.venomabyss'
  AND asset.`source_boss_key` IN ('03.vashnik', '04.lostexplorers');

DROP TEMPORARY TABLE `_tmp_venom_abyss_boss_mapping_repair`;
