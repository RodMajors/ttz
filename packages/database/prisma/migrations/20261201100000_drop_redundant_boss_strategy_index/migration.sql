-- The composite index covers the boss_id foreign key, so remove the redundant
-- single-column index left behind by MySQL when the strategy ownership changed.
SET @boss_strategy_fk_index_exists = (SELECT COUNT(*)
                                      FROM information_schema.statistics
                                      WHERE table_schema = DATABASE()
                                        AND table_name = 'boss_strategies'
                                        AND index_name = 'fk_boss_strategy_boss');
SET @boss_strategy_fk_index_ddl = IF(
        @boss_strategy_fk_index_exists > 0,
        'ALTER TABLE `boss_strategies` DROP INDEX `fk_boss_strategy_boss`',
        'SELECT 1'
                                  );
PREPARE boss_strategy_fk_index_stmt FROM @boss_strategy_fk_index_ddl;
EXECUTE boss_strategy_fk_index_stmt;
DEALLOCATE PREPARE boss_strategy_fk_index_stmt;
