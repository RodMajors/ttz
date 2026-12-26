ALTER TABLE `raids`
    DROP COLUMN `wcl_id`,
    RENAME COLUMN `instance_id` TO `map_id`;
