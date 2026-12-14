-- 收缩旧战术结构：须有完整归档回执，或证明所有旧来源行/引用均为空。
-- 无 Boss 映射问题、无旧活动快照及无旧版本引用是退役硬门槛。
CREATE TEMPORARY TABLE `_ttz_tactics_archive_guard` (
    `guard_value` TINYINT NOT NULL CHECK (`guard_value` = 0)
);

INSERT INTO `_ttz_tactics_archive_guard` (`guard_value`)
SELECT IF(
    EXISTS (
        SELECT 1
        FROM `tactics_history_archive_receipts` AS receipt
        WHERE receipt.`source_strategy_count` = (SELECT COUNT(*) FROM `boss_strategies`)
          AND receipt.`source_strategy_item_count` = (SELECT COUNT(*) FROM `boss_strategy_items`)
          AND receipt.`source_version_count` = (SELECT COUNT(*) FROM `boss_strategy_versions`)
          AND receipt.`source_snapshot_count` = (SELECT COUNT(*) FROM `activity_strategy_snapshots`)
          AND receipt.`source_snapshot_block_count` = (SELECT COUNT(*) FROM `activity_strategy_snapshot_blocks`)
          AND receipt.`source_snapshot_task_count` = (SELECT COUNT(*) FROM `activity_strategy_snapshot_tasks`)
          AND receipt.`source_snapshot_slot_count` = (SELECT COUNT(*) FROM `activity_strategy_snapshot_slots`)
          AND receipt.`source_target_count` = (SELECT COUNT(*) FROM `activity_raid_targets`)
          AND receipt.`source_review_item_count` = (SELECT COUNT(*) FROM `legacy_strategy_content_review_items`)
          AND receipt.`source_mapping_issue_count` = 0
          AND (SELECT COUNT(*) FROM `legacy_activity_strategy_mapping_issues`) = 0
    ) OR (
        (SELECT COUNT(*) FROM `boss_strategy_versions`) = 0
        AND (SELECT COUNT(*) FROM `boss_strategy_blocks`) = 0
        AND (SELECT COUNT(*) FROM `boss_strategy_tasks`) = 0
        AND (SELECT COUNT(*) FROM `boss_strategy_slots`) = 0
        AND (SELECT COUNT(*) FROM `activity_strategy_snapshots`) = 0
        AND (SELECT COUNT(*) FROM `activity_strategy_snapshot_blocks`) = 0
        AND (SELECT COUNT(*) FROM `activity_strategy_snapshot_tasks`) = 0
        AND (SELECT COUNT(*) FROM `activity_strategy_snapshot_slots`) = 0
        AND (SELECT COUNT(*) FROM `legacy_strategy_content_review_items`) = 0
        AND (SELECT COUNT(*) FROM `legacy_activity_strategy_mapping_issues`) = 0
        AND (SELECT COUNT(*) FROM `activity_raid_targets` WHERE `strategy_version_id` IS NOT NULL) = 0
        AND (SELECT COUNT(*) FROM `boss_strategy_items` WHERE `legacy_source_version_id` IS NOT NULL OR `legacy_source_block_id` IS NOT NULL OR `legacy_source_task_id` IS NOT NULL) = 0
    ),
    0,
    1
);

DROP TEMPORARY TABLE `_ttz_tactics_archive_guard`;

-- 子表先删，之后才能删除版本主表。
DROP TABLE `activity_strategy_snapshot_slots`;
DROP TABLE `activity_strategy_snapshot_tasks`;
DROP TABLE `activity_strategy_snapshot_blocks`;
DROP TABLE `activity_strategy_snapshots`;
DROP TABLE `boss_strategy_tasks`;
DROP TABLE `boss_strategy_slots`;
DROP TABLE `boss_strategy_blocks`;
DROP TABLE `legacy_strategy_content_review_items`;
DROP TABLE `legacy_activity_strategy_mapping_issues`;

-- 移除引用版本表的目标外键后，才能删除被引用的版本表。
ALTER TABLE `activity_raid_targets`
    DROP FOREIGN KEY `fk_activity_raid_target_strategy_version`;

DROP TABLE `boss_strategy_versions`;

ALTER TABLE `activity_raid_targets`
    DROP COLUMN `strategy_version_id`;

ALTER TABLE `boss_strategy_items`
    DROP INDEX `idx_boss_strategy_item_legacy_version`,
    DROP INDEX `uk_boss_strategy_item_legacy_block`,
    DROP INDEX `uk_boss_strategy_item_legacy_task`,
    DROP COLUMN `legacy_source_version_id`,
    DROP COLUMN `legacy_source_block_id`,
    DROP COLUMN `legacy_source_task_id`;
