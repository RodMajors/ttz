-- A member may appear multiple times in an ASSIGNMENT task. The execution row
-- ID already identifies each assignment occurrence, so this composite unique
-- index incorrectly prohibited repeated members.
ALTER TABLE `activity_strategy_task_entries`
    DROP INDEX `uk_activity_strategy_entry_member_occurrence`;
