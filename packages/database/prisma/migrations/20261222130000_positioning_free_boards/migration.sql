ALTER TABLE `positioning_boards`
  ADD COLUMN `raid_id` BIGINT UNSIGNED NULL COMMENT '工作台所属团本',
  ADD COLUMN `boss_id` BIGINT UNSIGNED NULL COMMENT '工作台所属 Boss';

UPDATE `positioning_boards` pb
JOIN `boss_strategy_items` item ON item.`id` = pb.`strategy_item_id`
JOIN `boss_strategies` strategy ON strategy.`id` = item.`strategy_id`
JOIN `bosses` boss ON boss.`id` = strategy.`boss_id`
SET pb.`boss_id` = boss.`id`, pb.`raid_id` = boss.`raid_id`;

ALTER TABLE `positioning_boards`
  MODIFY COLUMN `strategy_item_id` BIGINT UNSIGNED NULL COMMENT '关联站位预案内容项；自由模式为空',
  MODIFY COLUMN `raid_id` BIGINT UNSIGNED NOT NULL COMMENT '工作台所属团本',
  MODIFY COLUMN `boss_id` BIGINT UNSIGNED NOT NULL COMMENT '工作台所属 Boss',
  ADD INDEX `idx_positioning_board_raid` (`raid_id`),
  ADD INDEX `idx_positioning_board_boss` (`boss_id`);

ALTER TABLE `positioning_boards`
  ADD CONSTRAINT `fk_positioning_board_raid` FOREIGN KEY (`raid_id`) REFERENCES `raids`(`id`) ON DELETE RESTRICT ON UPDATE RESTRICT,
  ADD CONSTRAINT `fk_positioning_board_boss` FOREIGN KEY (`boss_id`) REFERENCES `bosses`(`id`) ON DELETE RESTRICT ON UPDATE RESTRICT;
