-- CreateTable
CREATE TABLE `positioning_map_sources` (
    `raid_id` BIGINT UNSIGNED NOT NULL COMMENT '关联 TTZ 团本',
    `provider` VARCHAR(24) NOT NULL DEFAULT 'RAIDPLAN' COMMENT '地图目录提供方',
    `source_path` VARCHAR(128) NOT NULL COMMENT 'RaidPlan catalog raid path',
    `enabled` BOOLEAN NOT NULL DEFAULT true COMMENT '是否允许新同步',
    `created_at` DATETIME(0) NOT NULL DEFAULT CURRENT_TIMESTAMP(0) COMMENT '创建时间',
    `updated_at` DATETIME(0) NOT NULL DEFAULT CURRENT_TIMESTAMP(0) COMMENT '最后修改时间',
    UNIQUE INDEX `uk_positioning_map_source_provider_path` (`provider`, `source_path`),
    PRIMARY KEY (`raid_id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci COMMENT '站位底图来源配置';

-- CreateTable
CREATE TABLE `positioning_map_assets` (
    `id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT COMMENT '地图资产主键',
    `source_id` BIGINT UNSIGNED NOT NULL COMMENT '来源团本主键',
    `boss_id` BIGINT UNSIGNED NULL COMMENT '已匹配的 TTZ Boss',
    `source_boss_key` VARCHAR(128) NOT NULL COMMENT 'RaidPlan Boss key',
    `source_map_slug` VARCHAR(128) NOT NULL COMMENT 'RaidPlan map slug',
    `name` VARCHAR(128) NOT NULL COMMENT '地图名称',
    `source_url` VARCHAR(1024) NOT NULL COMMENT 'RaidPlan 原图地址',
    `yards` DOUBLE NULL COMMENT '地图视野高度/码数',
    `world_map_id` INT UNSIGNED NULL COMMENT '世界地图 ID',
    `world_x` DOUBLE NULL COMMENT '世界坐标 X',
    `world_y` DOUBLE NULL COMMENT '世界坐标 Y',
    `world_yaw` DOUBLE NULL COMMENT '世界朝向',
    `world_height` DOUBLE NULL COMMENT '世界视野高度',
    `hidden` BOOLEAN NOT NULL DEFAULT false COMMENT '上游是否标记为隐藏旧图',
    `status` VARCHAR(16) NOT NULL DEFAULT 'PENDING' COMMENT 'PENDING/MATCHED/UNMATCHED/RETIRED',
    `first_seen_at` DATETIME(0) NOT NULL DEFAULT CURRENT_TIMESTAMP(0) COMMENT '首次发现时间',
    `last_seen_at` DATETIME(0) NOT NULL DEFAULT CURRENT_TIMESTAMP(0) COMMENT '最近发现时间',
    `created_at` DATETIME(0) NOT NULL DEFAULT CURRENT_TIMESTAMP(0) COMMENT '创建时间',
    `updated_at` DATETIME(0) NOT NULL DEFAULT CURRENT_TIMESTAMP(0) COMMENT '最后修改时间',
    UNIQUE INDEX `uk_positioning_map_asset_source_key` (`source_id`, `source_boss_key`, `source_map_slug`),
    INDEX `idx_positioning_map_asset_boss_status` (`boss_id`, `status`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci COMMENT '站位底图目录资产';

-- CreateTable
CREATE TABLE `positioning_map_sync_runs` (
    `id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT COMMENT '同步运行主键',
    `source_id` BIGINT UNSIGNED NOT NULL COMMENT '来源团本主键',
    `requested_by` BIGINT UNSIGNED NULL COMMENT '发起同步的用户',
    `job_id` VARCHAR(128) NULL COMMENT 'BullMQ 任务 ID',
    `mode` VARCHAR(16) NOT NULL COMMENT 'PREVIEW/APPLY',
    `status` VARCHAR(16) NOT NULL COMMENT 'QUEUED/RUNNING/SUCCEEDED/FAILED',
    `summary` JSON NULL COMMENT '同步统计及候选摘要',
    `error_message` MEDIUMTEXT NULL COMMENT '失败信息',
    `started_at` DATETIME(0) NULL COMMENT '开始时间',
    `completed_at` DATETIME(0) NULL COMMENT '结束时间',
    `created_at` DATETIME(0) NOT NULL DEFAULT CURRENT_TIMESTAMP(0) COMMENT '创建时间',
    INDEX `idx_positioning_map_sync_source_time` (`source_id`, `created_at`),
    INDEX `idx_positioning_map_sync_job` (`job_id`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci COMMENT '站位底图同步运行审计';

-- AlterTable
ALTER TABLE `positioning_map_versions`
    ADD COLUMN `asset_id` BIGINT UNSIGNED NULL COMMENT '来源目录资产；手工登记地图为空',
    ADD COLUMN `source_sha256` CHAR(64) NULL COMMENT '原图内容 SHA-256',
    ADD COLUMN `source_url` VARCHAR(1024) NULL COMMENT '原图来源地址',
    ADD INDEX `idx_positioning_map_asset` (`asset_id`);

-- AddForeignKey
ALTER TABLE `positioning_map_sources` ADD CONSTRAINT `fk_positioning_map_source_raid` FOREIGN KEY (`raid_id`) REFERENCES `raids`(`id`) ON DELETE CASCADE ON UPDATE RESTRICT;
ALTER TABLE `positioning_map_assets` ADD CONSTRAINT `fk_positioning_map_asset_source` FOREIGN KEY (`source_id`) REFERENCES `positioning_map_sources`(`raid_id`) ON DELETE CASCADE ON UPDATE RESTRICT;
ALTER TABLE `positioning_map_assets` ADD CONSTRAINT `fk_positioning_map_asset_boss` FOREIGN KEY (`boss_id`) REFERENCES `bosses`(`id`) ON DELETE SET NULL ON UPDATE RESTRICT;
ALTER TABLE `positioning_map_sync_runs` ADD CONSTRAINT `fk_positioning_map_sync_source` FOREIGN KEY (`source_id`) REFERENCES `positioning_map_sources`(`raid_id`) ON DELETE CASCADE ON UPDATE RESTRICT;
ALTER TABLE `positioning_map_sync_runs` ADD CONSTRAINT `fk_positioning_map_sync_requester` FOREIGN KEY (`requested_by`) REFERENCES `users`(`id`) ON DELETE SET NULL ON UPDATE RESTRICT;
ALTER TABLE `positioning_map_versions` ADD CONSTRAINT `fk_positioning_map_asset` FOREIGN KEY (`asset_id`) REFERENCES `positioning_map_assets`(`id`) ON DELETE SET NULL ON UPDATE RESTRICT;
