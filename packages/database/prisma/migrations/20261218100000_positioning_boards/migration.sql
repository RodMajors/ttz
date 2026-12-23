-- CreateTable
CREATE TABLE `positioning_boards` (
    `id` CHAR(36) NOT NULL COMMENT '主键',
    `scope_key` VARCHAR(48) NOT NULL COMMENT '唯一预案或活动内容项作用域',
    `strategy_item_id` BIGINT UNSIGNED NOT NULL COMMENT '关联站位预案内容项',
    `activity_target_id` BIGINT UNSIGNED NULL COMMENT '活动 Boss 目标，预案板为空',
    `owner_user_id` BIGINT UNSIGNED NOT NULL COMMENT '创建者',
    `updated_by` BIGINT UNSIGNED NULL COMMENT '最后保存人',
    `source_board_id` CHAR(36) NULL COMMENT '创建本场图时的预案图标识',
    `source_board_revision` INTEGER UNSIGNED NULL COMMENT '复制的预案图修订号',
    `title` VARCHAR(128) NOT NULL COMMENT '站位图标题',
    `document_json` JSON NOT NULL COMMENT '含结构版本的站位文档',
    `character_snapshots` JSON NOT NULL COMMENT '服务端生成的已放置角色展示备份',
    `revision` INTEGER UNSIGNED NOT NULL DEFAULT 0 COMMENT '乐观锁修订号',
    `created_at` DATETIME(0) NOT NULL DEFAULT CURRENT_TIMESTAMP(0) COMMENT '创建时间',
    `updated_at` DATETIME(0) NOT NULL DEFAULT CURRENT_TIMESTAMP(0) COMMENT '最近保存时间',

    UNIQUE INDEX `uk_positioning_scope_key`(`scope_key`),
    INDEX `idx_positioning_board_item`(`strategy_item_id`),
    INDEX `idx_positioning_board_target`(`activity_target_id`),
    INDEX `idx_positioning_board_owner`(`owner_user_id`),
    INDEX `idx_positioning_board_updater`(`updated_by`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci COMMENT '站位工作台数据';

-- CreateTable
CREATE TABLE `positioning_map_versions` (
    `id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT COMMENT '主键',
    `boss_id` BIGINT UNSIGNED NOT NULL COMMENT '底图所属 Boss',
    `name` VARCHAR(128) NOT NULL COMMENT '底图名称',
    `object_key` VARCHAR(512) NOT NULL COMMENT '受管 COS 对象键，区分大小写',
    `width` INTEGER UNSIGNED NOT NULL COMMENT '原图像素宽度',
    `height` INTEGER UNSIGNED NOT NULL COMMENT '原图像素高度',
    `created_at` DATETIME(0) NOT NULL DEFAULT CURRENT_TIMESTAMP(0) COMMENT '创建时间',

    INDEX `idx_positioning_map_boss`(`boss_id`, `id`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci COMMENT '站位工作台数据';

-- AddForeignKey
ALTER TABLE `positioning_boards` ADD CONSTRAINT `fk_positioning_board_item` FOREIGN KEY (`strategy_item_id`) REFERENCES `boss_strategy_items`(`id`) ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE `positioning_boards` ADD CONSTRAINT `fk_positioning_board_target` FOREIGN KEY (`activity_target_id`) REFERENCES `activity_raid_targets`(`id`) ON DELETE CASCADE ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE `positioning_boards` ADD CONSTRAINT `fk_positioning_board_owner` FOREIGN KEY (`owner_user_id`) REFERENCES `users`(`id`) ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE `positioning_boards` ADD CONSTRAINT `fk_positioning_board_updater` FOREIGN KEY (`updated_by`) REFERENCES `users`(`id`) ON DELETE SET NULL ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE `positioning_map_versions` ADD CONSTRAINT `fk_positioning_map_boss` FOREIGN KEY (`boss_id`) REFERENCES `bosses`(`id`) ON DELETE RESTRICT ON UPDATE RESTRICT;

