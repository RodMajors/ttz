ALTER TABLE `activity_signups`
    DROP CHECK `chk_signup_status`,
    MODIFY COLUMN `character_id` bigint unsigned NULL COMMENT '报名角色；请假记录可为空',
    ADD COLUMN `signup_intent` tinyint NOT NULL DEFAULT 0 COMMENT '0正常报名 1主动替补 2请假' AFTER `character_id`,
    ADD COLUMN `leave_reason` varchar(255) NULL COMMENT '请假原因' AFTER `note`,
    MODIFY COLUMN `status` tinyint NOT NULL DEFAULT 0 COMMENT '0待确认 1已确认 2替补 3已取消 4已拒绝 5请假',
    ADD CONSTRAINT `chk_signup_status` CHECK (`status` IN (0, 1, 2, 3, 4, 5)),
    ADD CONSTRAINT `chk_signup_intent` CHECK (`signup_intent` IN (0, 1, 2)),
    ADD CONSTRAINT `chk_signup_intent_state` CHECK (
        (`signup_intent` = 2 AND `status` IN (3, 5) AND `character_id` IS NULL AND
         `leave_reason` IS NOT NULL AND LENGTH(TRIM(`leave_reason`)) > 0) OR
        (`signup_intent` IN (0, 1) AND `status` <> 5 AND `character_id` IS NOT NULL AND `leave_reason` IS NULL)
    );

CREATE TABLE `activity_signup_events`
(
    `id`          bigint unsigned NOT NULL AUTO_INCREMENT,
    `signup_id`   bigint unsigned NOT NULL COMMENT '报名记录 ID',
    `actor_id`    bigint unsigned NOT NULL COMMENT '操作用户 ID',
    `action`      varchar(32)     NOT NULL COMMENT '报名状态操作类型',
    `from_intent` tinyint         NULL COMMENT '变更前报名意图',
    `to_intent`   tinyint         NOT NULL COMMENT '变更后报名意图',
    `from_status` tinyint         NULL COMMENT '变更前处理状态',
    `to_status`   tinyint         NOT NULL COMMENT '变更后处理状态',
    `reason`      varchar(255)    NULL COMMENT '请假或团长处理原因',
    `created_at`  datetime        NOT NULL DEFAULT CURRENT_TIMESTAMP,
    PRIMARY KEY (`id`),
    KEY `idx_signup_event_history` (`signup_id`, `created_at`),
    KEY `idx_signup_event_actor` (`actor_id`, `created_at`),
    CONSTRAINT `fk_signup_event_signup` FOREIGN KEY (`signup_id`) REFERENCES `activity_signups` (`id`) ON DELETE CASCADE ON UPDATE RESTRICT,
    CONSTRAINT `fk_signup_event_actor` FOREIGN KEY (`actor_id`) REFERENCES `users` (`id`) ON DELETE RESTRICT ON UPDATE RESTRICT,
    CONSTRAINT `chk_signup_event_action` CHECK (`action` IN ('MIGRATED', 'SUBMITTED', 'UPDATED', 'CONFIRMED', 'SET_SUBSTITUTE', 'REOPENED', 'WITHDRAWN'))
) ENGINE = InnoDB
  DEFAULT CHARSET = utf8mb4
  COLLATE = utf8mb4_0900_ai_ci COMMENT ='活动报名操作历史';

INSERT INTO `activity_signup_events`
    (`signup_id`, `actor_id`, `action`, `from_intent`, `to_intent`, `from_status`, `to_status`, `reason`, `created_at`)
SELECT `id`, `user_id`, 'MIGRATED', NULL, `signup_intent`, NULL, `status`, `leave_reason`, `signed_up_at`
FROM `activity_signups`;
