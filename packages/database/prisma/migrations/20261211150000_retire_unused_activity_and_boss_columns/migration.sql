-- 仅删除无读写方、且没有业务数据的占位列。非本地数据库也必须通过数据检查。
CREATE TEMPORARY TABLE `_ttz_unused_column_guard` (
    `stored_values` BIGINT NOT NULL CHECK (`stored_values` = 0)
);

INSERT INTO `_ttz_unused_column_guard` (`stored_values`)
SELECT (SELECT COUNT(*) FROM `activities` WHERE `template` IS NOT NULL AND `template` <> 0)
     + (SELECT COUNT(*) FROM `bosses` WHERE `progress` <> 0);

DROP TEMPORARY TABLE `_ttz_unused_column_guard`;

ALTER TABLE `activities` DROP COLUMN `template`;
ALTER TABLE `bosses` DROP COLUMN `progress`;
