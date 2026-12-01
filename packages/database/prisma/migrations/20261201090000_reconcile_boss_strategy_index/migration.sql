-- Reconcile the Boss strategy index with the Prisma schema.
-- Some databases retained the earlier single-column index during the monorepo migration.
ALTER TABLE `boss_strategies`
    DROP INDEX `idx_boss_strategy_boss`,
    ADD INDEX `idx_boss_strategy_boss` (`boss_id`, `status`);
