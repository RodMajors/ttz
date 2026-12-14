-- 补齐已有业务列的 COMMENT。完整保留原列类型、默认值、可空性和更新时间属性。

ALTER TABLE `activities`
    MODIFY COLUMN `signup_snapshot_completed_at` datetime DEFAULT NULL COMMENT '报名截止时应报名成员快照的生成完成时间，空值表示尚未生成';

ALTER TABLE `activity_signup_events`
    MODIFY COLUMN `id` bigint unsigned NOT NULL AUTO_INCREMENT COMMENT '报名操作历史主键',
    MODIFY COLUMN `created_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP COMMENT '报名操作发生时间';

ALTER TABLE `activity_signup_snapshot_groups`
    MODIFY COLUMN `snapshot_id` bigint unsigned NOT NULL COMMENT '报名截止时应报名成员快照 ID',
    MODIFY COLUMN `group_id` bigint unsigned NOT NULL COMMENT '让该成员纳入应报名名单的身份组 ID';

ALTER TABLE `activity_signup_snapshots`
    MODIFY COLUMN `id` bigint unsigned NOT NULL AUTO_INCREMENT COMMENT '报名截止应报名成员快照主键',
    MODIFY COLUMN `activity_id` bigint unsigned NOT NULL COMMENT '所属活动 ID',
    MODIFY COLUMN `progress_plan_id` bigint unsigned NOT NULL COMMENT '报名截止时关联的团本进度计划 ID',
    MODIFY COLUMN `user_id` bigint unsigned NOT NULL COMMENT '报名截止时纳入应报名名单的用户 ID',
    MODIFY COLUMN `snapshot_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP COMMENT '冻结应报名名单的统计基准时间';

ALTER TABLE `guild_group_membership_history`
    MODIFY COLUMN `id` bigint unsigned NOT NULL AUTO_INCREMENT COMMENT '身份组成员任期记录主键',
    MODIFY COLUMN `group_id` bigint unsigned NOT NULL COMMENT '所属身份组 ID',
    MODIFY COLUMN `user_id` bigint unsigned NOT NULL COMMENT '成员用户 ID',
    MODIFY COLUMN `joined_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) COMMENT '本段身份组成员关系的生效时间',
    MODIFY COLUMN `left_at` datetime(3) DEFAULT NULL COMMENT '本段成员关系的结束时间，空值表示仍有效',
    MODIFY COLUMN `added_by` bigint unsigned DEFAULT NULL COMMENT '将成员加入身份组的操作者 ID，空值表示未记录',
    MODIFY COLUMN `removed_by` bigint unsigned DEFAULT NULL COMMENT '将成员移出身份组的操作者 ID，空值表示未记录';

ALTER TABLE `guild_group_progress_plans`
    MODIFY COLUMN `id` bigint unsigned NOT NULL AUTO_INCREMENT COMMENT '身份组与进度计划关联主键',
    MODIFY COLUMN `group_id` bigint unsigned NOT NULL COMMENT '纳入进度统计的身份组 ID',
    MODIFY COLUMN `progress_plan_id` bigint unsigned NOT NULL COMMENT '关联的团本进度计划 ID',
    MODIFY COLUMN `active_from` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) COMMENT '此关联的生效时间',
    MODIFY COLUMN `inactive_at` datetime(3) DEFAULT NULL COMMENT '此关联的结束时间，空值表示仍有效';

ALTER TABLE `member_management_events`
    MODIFY COLUMN `id` bigint unsigned NOT NULL AUTO_INCREMENT COMMENT '成员管理操作记录主键',
    MODIFY COLUMN `user_id` bigint unsigned NOT NULL COMMENT '被操作的成员用户 ID',
    MODIFY COLUMN `actor_id` bigint unsigned NOT NULL COMMENT '执行操作的用户 ID',
    MODIFY COLUMN `action` varchar(48) NOT NULL COMMENT '成员管理操作类型代码',
    MODIFY COLUMN `details` varchar(255) DEFAULT NULL COMMENT '操作的可选补充说明',
    MODIFY COLUMN `created_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) COMMENT '操作记录创建时间';

ALTER TABLE `raid_progress_plans`
    MODIFY COLUMN `wcl_attendance_last_synced_at` datetime DEFAULT NULL COMMENT '此进度计划最近一次完成 WCL 出勤同步的时间';

ALTER TABLE `wcl_guild_attendance_members`
    MODIFY COLUMN `report_id` bigint unsigned NOT NULL COMMENT '所属 WCL 出勤报告的本地主键',
    MODIFY COLUMN `actor_id` int unsigned NOT NULL COMMENT 'WCL 报告内的 Actor ID，只在本报告内有效',
    MODIFY COLUMN `user_id` bigint unsigned NOT NULL COMMENT '该出勤证据关联的 TTZ 用户 ID',
    MODIFY COLUMN `character_id` bigint unsigned DEFAULT NULL COMMENT '匹配到的 TTZ 游戏角色 ID',
    MODIFY COLUMN `character_name_snapshot` varchar(64) DEFAULT NULL COMMENT '从 WCL 报告获取的角色名快照',
    MODIFY COLUMN `realm_snapshot` varchar(64) DEFAULT NULL COMMENT '从 WCL 报告获取的服务器名称快照',
    MODIFY COLUMN `created_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP COMMENT '成员出勤证据创建时间',
    MODIFY COLUMN `updated_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP COMMENT '成员出勤证据最近更新时间';

ALTER TABLE `wcl_guild_attendance_reports`
    MODIFY COLUMN `id` bigint unsigned NOT NULL AUTO_INCREMENT COMMENT 'WCL 公会出勤报告的本地主键',
    MODIFY COLUMN `progress_plan_id` bigint unsigned NOT NULL COMMENT '该场出勤归属的团本进度计划 ID',
    MODIFY COLUMN `report_code` varchar(32) NOT NULL COMMENT 'Warcraft Logs 的报告代码',
    MODIFY COLUMN `guild_tag_id` int unsigned NOT NULL COMMENT 'Warcraft Logs 公会报告标签 ID',
    MODIFY COLUMN `zone_id` int NOT NULL COMMENT 'Warcraft Logs 副本区域 ID',
    MODIFY COLUMN `started_at` datetime(3) NOT NULL COMMENT 'WCL 报告的绝对开始时间',
    MODIFY COLUMN `imported_at` datetime DEFAULT NULL COMMENT '此报告的出勤数据最近成功导入时间',
    MODIFY COLUMN `error_message` varchar(1000) DEFAULT NULL COMMENT '最近一次处理失败的原因，成功时为空',
    MODIFY COLUMN `last_seen_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP COMMENT '最近一次从 WCL 同步结果中发现本报告的时间',
    MODIFY COLUMN `created_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP COMMENT '本地报告记录创建时间',
    MODIFY COLUMN `updated_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP COMMENT '本地报告记录最近更新时间';
