CREATE TABLE `tactics_history_archive_receipts` (
    `id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT COMMENT '旧战术历史归档回执主键',
    `archive_sha256` CHAR(64) NOT NULL COMMENT '仓库外只读归档文件 SHA-256',
    `review_sha256` CHAR(64) NOT NULL COMMENT '审阅计划与归档指纹 SHA-256',
    `source_strategy_count` INT UNSIGNED NOT NULL COMMENT '归档中的旧预案数量',
    `source_strategy_item_count` INT UNSIGNED NOT NULL COMMENT '归档中的新版 Boss 预案内容项数量及旧来源映射数量',
    `source_version_count` INT UNSIGNED NOT NULL COMMENT '归档中的旧版本数量',
    `source_snapshot_count` INT UNSIGNED NOT NULL COMMENT '归档中的活动快照数量',
    `source_snapshot_block_count` INT UNSIGNED NOT NULL COMMENT '归档中的活动快照区块/笔记数量',
    `source_snapshot_task_count` INT UNSIGNED NOT NULL COMMENT '归档中的活动快照任务数量',
    `source_snapshot_slot_count` INT UNSIGNED NOT NULL COMMENT '归档中的活动快照抽象槽位数量',
    `source_target_count` INT UNSIGNED NOT NULL COMMENT '归档时团本 Boss 目标总数',
    `source_review_item_count` INT UNSIGNED NOT NULL COMMENT '归档的旧内容审阅项数量',
    `source_mapping_issue_count` INT UNSIGNED NOT NULL COMMENT '归档的旧活动版本映射问题数量',
    `created_at` DATETIME(0) NOT NULL DEFAULT CURRENT_TIMESTAMP(0) COMMENT '归档回执记录时间',
    UNIQUE INDEX `uk_tactics_archive_sha256`(`archive_sha256`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci COMMENT='旧战术历史已归档的不可变回执；由最终收缩迁移检查';
