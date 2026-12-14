-- AlterTable
ALTER TABLE `boss_strategies` MODIFY `description` MEDIUMTEXT NULL COMMENT 'Boss 战术预案级 Markdown 说明';

-- AlterTable
ALTER TABLE `game_spells` ADD COLUMN `aura_description` MEDIUMTEXT NULL COMMENT 'Spell.AuraDescription 原始说明文本',
    ADD COLUMN `description` MEDIUMTEXT NULL COMMENT 'Spell.Description 原始说明文本',
    ADD COLUMN `icon_asset_key` VARCHAR(512) NULL COMMENT '经 ListFile 与 COS manifest 验证的技能图标 object key',
    ADD COLUMN `is_searchable` BOOLEAN NOT NULL DEFAULT true COMMENT '是否进入普通技能搜索结果；无名称技能应设为否',
    ADD COLUMN `locale` VARCHAR(16) NULL COMMENT '技能名称与说明使用的资料语言',
    ADD COLUMN `name_subtext` VARCHAR(255) NULL COMMENT 'Spell.NameSubtext 原始副标题',
    ADD COLUMN `source_build` VARCHAR(32) NULL COMMENT '导出该技能资料的客户端 build',
    ADD COLUMN `spell_icon_file_data_id` INTEGER UNSIGNED NULL COMMENT 'SpellMisc.SpellIconFileDataID，仅用于 ListFile 查询';

-- AlterTable
ALTER TABLE `activity_raid_targets` ADD COLUMN `strategy_id` BIGINT UNSIGNED NULL COMMENT '新版直接关联的 Boss 战术预案 ID；兼容迁移期可为空';

-- Preserve conversion mismatches for explicit audit; do not silently relink across Boss boundaries.
CREATE TABLE `legacy_activity_strategy_mapping_issues` (
    `target_id` BIGINT UNSIGNED NOT NULL COMMENT '存在旧版本映射问题的活动 Boss 目标主键',
    `strategy_version_id` BIGINT UNSIGNED NULL COMMENT '活动目标原引用的旧战术版本主键',
    `target_boss_id` BIGINT UNSIGNED NOT NULL COMMENT '活动目标所属 TTZ Boss 主键',
    `strategy_id` BIGINT UNSIGNED NULL COMMENT '旧版本所属 TTZ 战术预案主键',
    `strategy_boss_id` BIGINT UNSIGNED NULL COMMENT '旧战术预案所属 TTZ Boss 主键',
    `reason` VARCHAR(32) NOT NULL COMMENT '问题类别：VERSION_MISSING、STRATEGY_MISSING 或 BOSS_MISMATCH',
    `recorded_at` DATETIME(0) NOT NULL DEFAULT CURRENT_TIMESTAMP(0) COMMENT '写入迁移审计记录的时间',
    INDEX `idx_legacy_activity_strategy_issue_reason`(`reason`),
    PRIMARY KEY (`target_id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci COMMENT='活动旧版本引用不能安全迁移为新版 Boss 预案时的审计清单';

INSERT INTO `legacy_activity_strategy_mapping_issues`
    (`target_id`, `strategy_version_id`, `target_boss_id`, `strategy_id`, `strategy_boss_id`, `reason`)
SELECT target.`id`, target.`strategy_version_id`, target.`boss_id`, version.`strategy_id`, strategy.`boss_id`,
       CASE
           WHEN version.`id` IS NULL THEN 'VERSION_MISSING'
           WHEN strategy.`id` IS NULL THEN 'STRATEGY_MISSING'
           ELSE 'BOSS_MISMATCH'
       END
FROM `activity_raid_targets` AS target
LEFT JOIN `boss_strategy_versions` AS version ON version.`id` = target.`strategy_version_id`
LEFT JOIN `boss_strategies` AS strategy ON strategy.`id` = version.`strategy_id`
WHERE target.`strategy_version_id` IS NOT NULL
  AND (version.`id` IS NULL OR strategy.`id` IS NULL OR strategy.`boss_id` <> target.`boss_id`);

-- Expand migration: keep strategy_version_id intact; copy only the direct strategy reference when Boss identity agrees.
UPDATE `activity_raid_targets` AS target
INNER JOIN `boss_strategy_versions` AS version ON version.`id` = target.`strategy_version_id`
INNER JOIN `boss_strategies` AS strategy ON strategy.`id` = version.`strategy_id` AND strategy.`boss_id` = target.`boss_id`
SET target.`strategy_id` = version.`strategy_id`
WHERE target.`strategy_id` IS NULL AND target.`strategy_version_id` IS NOT NULL;

-- CreateTable
CREATE TABLE `game_journal_instances` (
    `journal_instance_id` INTEGER UNSIGNED NOT NULL COMMENT 'Blizzard JournalInstance.ID，副本稳定外部主键',
    `map_id` INTEGER UNSIGNED NULL COMMENT 'Blizzard 地图 ID，用于生成团本映射候选',
    `name` VARCHAR(128) NOT NULL COMMENT '当前资料语言下的副本名称',
    `description` MEDIUMTEXT NULL COMMENT '当前资料语言下的副本说明',
    `background_file_id` INTEGER UNSIGNED NULL COMMENT '副本背景 FileDataID，仅用于 ListFile 查询',
    `background_asset_key` VARCHAR(512) NULL COMMENT '经清单核实存在的 COS 背景图 object key',
    `source_build` VARCHAR(32) NOT NULL COMMENT '导出该资料的客户端 build',
    `locale` VARCHAR(16) NOT NULL COMMENT '名称与说明使用的资料语言',

    INDEX `idx_game_journal_instance_map`(`map_id`),
    PRIMARY KEY (`journal_instance_id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci COMMENT='Blizzard JournalInstance 副本资料，按客户端 build 与语言版本保存';

-- CreateTable
CREATE TABLE `game_encounters` (
    `journal_encounter_id` INTEGER UNSIGNED NOT NULL COMMENT 'Blizzard JournalEncounter.ID，遭遇战外部主键',
    `journal_instance_id` INTEGER UNSIGNED NULL COMMENT '所属 JournalInstance.ID；来源值 0 表示全局/未归属 encounter，导入时映射为 NULL',
    `dungeon_encounter_id` INTEGER UNSIGNED NULL COMMENT 'WCL DungeonEncounterID 候选值，不与 JournalEncounter.ID 混用',
    `name` VARCHAR(128) NOT NULL COMMENT '当前资料语言下的遭遇战名称',
    `description` MEDIUMTEXT NULL COMMENT '当前资料语言下的遭遇战说明',
    `order_index` SMALLINT UNSIGNED NOT NULL DEFAULT 0 COMMENT '副本内遭遇战展示顺序',
    `first_section_id` INTEGER UNSIGNED NULL COMMENT '首个章节 ID，0 或空值表示无章节入口',
    `difficulty_mask` BIGINT NULL COMMENT '客户端原始难度位掩码；保留 -1 等来源哨兵值',
    `source_build` VARCHAR(32) NOT NULL COMMENT '导出该资料的客户端 build',
    `locale` VARCHAR(16) NOT NULL COMMENT '名称与说明使用的资料语言',

    INDEX `idx_game_encounter_instance_order`(`journal_instance_id`, `order_index`),
    INDEX `idx_game_encounter_dungeon_id`(`dungeon_encounter_id`),
    PRIMARY KEY (`journal_encounter_id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci COMMENT='Blizzard JournalEncounter 遭遇战资料，外部主键保留原始 ID';

-- CreateTable
CREATE TABLE `game_creature_models` (
    `model_id` INTEGER UNSIGNED NOT NULL COMMENT 'CreatureModelData.ID，模型稳定外部主键',
    `model_file_data_id` INTEGER UNSIGNED NULL COMMENT '模型文件 FileDataID，仅用于离线追踪',
    `model_scale` DOUBLE NULL COMMENT 'CreatureModelData.ModelScale 原始比例值',
    `collision_width` DOUBLE NULL COMMENT 'CreatureModelData.CollisionWidth 原始值',
    `collision_height` DOUBLE NULL COMMENT 'CreatureModelData.CollisionHeight 原始值',
    `source_build` VARCHAR(32) NOT NULL COMMENT '导出该模型资料的客户端 build',

    PRIMARY KEY (`model_id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci COMMENT='Blizzard CreatureModelData 中本项目引用的模型校验资料';

-- CreateTable
CREATE TABLE `raid_game_instance_mappings` (
    `raid_id` BIGINT UNSIGNED NOT NULL COMMENT 'TTZ raids 主键',
    `journal_instance_id` INTEGER UNSIGNED NOT NULL COMMENT 'Blizzard JournalInstance.ID',
    `mapping_source` VARCHAR(16) NOT NULL DEFAULT 'MANUAL' COMMENT '映射来源：MANUAL 表示人工审定',
    `created_at` DATETIME(0) NOT NULL DEFAULT CURRENT_TIMESTAMP(0) COMMENT '映射记录创建时间',

    UNIQUE INDEX `uk_raid_game_instance_journal`(`journal_instance_id`),
    PRIMARY KEY (`raid_id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci COMMENT='TTZ 团本与 Blizzard JournalInstance 的人工审定映射';

-- CreateTable
CREATE TABLE `boss_game_data_mappings` (
    `boss_id` BIGINT UNSIGNED NOT NULL COMMENT 'TTZ bosses 主键',
    `journal_encounter_id` INTEGER UNSIGNED NOT NULL COMMENT 'Blizzard JournalEncounter.ID',
    `mapping_source` VARCHAR(16) NOT NULL DEFAULT 'MANUAL' COMMENT '映射来源：MANUAL 表示人工审定',
    `created_at` DATETIME(0) NOT NULL DEFAULT CURRENT_TIMESTAMP(0) COMMENT '映射记录创建时间',

    UNIQUE INDEX `uk_boss_game_encounter`(`journal_encounter_id`),
    PRIMARY KEY (`boss_id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci COMMENT='TTZ Boss 与 Blizzard JournalEncounter 的人工审定映射';

-- CreateTable
CREATE TABLE `game_encounter_creatures` (
    `journal_encounter_creature_id` INTEGER UNSIGNED NOT NULL COMMENT 'Blizzard JournalEncounterCreature.ID 外部主键',
    `journal_encounter_id` INTEGER UNSIGNED NOT NULL COMMENT '所属 JournalEncounter.ID',
    `name` VARCHAR(128) NOT NULL COMMENT '当前资料语言下的生物名称',
    `description` MEDIUMTEXT NULL COMMENT '当前资料语言下的生物说明',
    `order_index` SMALLINT UNSIGNED NOT NULL DEFAULT 0 COMMENT '遭遇战内生物展示顺序',
    `creature_display_info_id` INTEGER UNSIGNED NULL COMMENT 'CreatureDisplayInfo.ID，用于追溯外观变体',
    `model_id` INTEGER UNSIGNED NULL COMMENT 'CreatureDisplayInfo.ModelID，并校验 CreatureModelData.ID',
    `ui_model_scene_id` INTEGER UNSIGNED NULL COMMENT 'Blizzard Journal UI 模型场景 ID',
    `gif_asset_key` VARCHAR(512) NULL COMMENT '后续模型渲染 GIF 的 COS object key，未补录时为空',
    `source_build` VARCHAR(32) NOT NULL COMMENT '导出该资料的客户端 build',
    `locale` VARCHAR(16) NOT NULL COMMENT '名称与说明使用的资料语言',

    INDEX `idx_game_encounter_creature_order`(`journal_encounter_id`, `order_index`),
    INDEX `idx_game_encounter_creature_model`(`model_id`),
    PRIMARY KEY (`journal_encounter_creature_id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci COMMENT='JournalEncounter 中的生物条目及模型 GIF 展示资源';

-- CreateTable
CREATE TABLE `game_encounter_sections` (
    `journal_encounter_section_id` INTEGER UNSIGNED NOT NULL COMMENT 'Blizzard JournalEncounterSection.ID 外部主键',
    `journal_encounter_id` INTEGER UNSIGNED NOT NULL COMMENT '所属 JournalEncounter.ID',
    `parent_section_id` INTEGER UNSIGNED NOT NULL DEFAULT 0 COMMENT '父章节 ID，0 表示根章节',
    `first_child_section_id` INTEGER UNSIGNED NOT NULL DEFAULT 0 COMMENT '首个子章节 ID，0 表示无子项',
    `next_sibling_section_id` INTEGER UNSIGNED NOT NULL DEFAULT 0 COMMENT '下一个同级章节 ID，0 表示无后续兄弟',
    `order_index` SMALLINT UNSIGNED NOT NULL DEFAULT 0 COMMENT '同级章节展示顺序',
    `source_type` TINYINT UNSIGNED NOT NULL COMMENT 'Blizzard 原始章节类型码，不在导入时重解释',
    `title` VARCHAR(255) NULL COMMENT '当前资料语言下的章节标题',
    `body_text` MEDIUMTEXT NULL COMMENT '当前资料语言下的机制说明原文',
    `spell_id` INTEGER UNSIGNED NULL COMMENT '关联 Spell.ID，无关联时为空',
    `icon_file_data_id` INTEGER UNSIGNED NULL COMMENT '机制图标 FileDataID，仅用于 ListFile 查询',
    `icon_asset_key` VARCHAR(512) NULL COMMENT '经清单核实存在的 COS 图标 object key',
    `difficulty_mask` BIGINT NULL COMMENT '客户端原始难度位掩码；保留 -1 等来源哨兵值',
    `source_build` VARCHAR(32) NOT NULL COMMENT '导出该资料的客户端 build',
    `locale` VARCHAR(16) NOT NULL COMMENT '标题与说明使用的资料语言',

    INDEX `idx_game_encounter_section_tree`(`journal_encounter_id`, `parent_section_id`, `order_index`),
    INDEX `idx_game_encounter_section_spell`(`spell_id`),
    PRIMARY KEY (`journal_encounter_section_id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci COMMENT='JournalEncounterSection 机制章节树与来源资料';

-- CreateTable
CREATE TABLE `game_file_assets` (
    `file_data_id` INTEGER UNSIGNED NOT NULL COMMENT 'verified-listfile 中的 FileDataID',
    `source_build` VARCHAR(32) NOT NULL COMMENT '对应资源清单的客户端 build',
    `source_path` VARCHAR(1024) NOT NULL COMMENT 'verified-listfile 解析出的规范化源路径',
    `cos_object_key` VARCHAR(1024) NOT NULL COMMENT '已确认存在的 COS 对象键，区分大小写',

    INDEX `idx_game_file_asset_path`(`source_path`(191)),
    PRIMARY KEY (`file_data_id`, `source_build`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci COMMENT='verified-listfile 路径与已确认 COS object key 的对应表';

-- CreateTable
CREATE TABLE `game_data_sync_runs` (
    `id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT COMMENT '游戏资料同步运行主键',
    `source_build` VARCHAR(32) NOT NULL COMMENT '本次输入资料的客户端 build',
    `locale` VARCHAR(16) NOT NULL COMMENT '本次输入资料的语言',
    `manifest_sha256` CHAR(64) NOT NULL COMMENT '输入 manifest 的 SHA-256 十六进制摘要',
    `status` VARCHAR(16) NOT NULL COMMENT '运行状态：DRY_RUN、APPLIED 或 FAILED',
    `summary` JSON NULL COMMENT '文件行数、校验与应用统计 JSON',
    `error_message` MEDIUMTEXT NULL COMMENT '失败原因摘要，不得存放凭据',
    `is_current` BOOLEAN NOT NULL DEFAULT false COMMENT '是否为当前生效资料版本',
    `current_dataset_slot` TINYINT UNSIGNED NULL COMMENT '唯一 current 槽位：当前行填 1，历史行留空',
    `started_at` DATETIME(0) NOT NULL DEFAULT CURRENT_TIMESTAMP(0) COMMENT '本次运行开始时间',
    `finished_at` DATETIME(0) NULL COMMENT '本次运行结束时间，未结束时为空',

    UNIQUE INDEX `uk_game_data_current_slot`(`current_dataset_slot`),
    INDEX `idx_game_data_sync_build`(`source_build`, `locale`, `status`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci COMMENT='游戏资料预检与导入运行审计记录';

-- CreateTable
CREATE TABLE `game_data_import_staging_rows` (
    `id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT COMMENT '单次事务导入暂存行主键',
    `run_key` CHAR(64) NOT NULL COMMENT '导入计划行摘要 SHA-256，用于隔离和幂等校验',
    `entity_type` VARCHAR(32) NOT NULL COMMENT '规范化资料实体类别',
    `entity_key` VARCHAR(512) NOT NULL COMMENT '该实体在导入计划中的稳定复合键',
    `payload` JSON NOT NULL COMMENT '规范化待校验行；成功事务结束前清理',
    `payload_sha256` CHAR(64) NOT NULL COMMENT 'payload 规范 JSON 的 SHA-256',
    `created_at` DATETIME(0) NOT NULL DEFAULT CURRENT_TIMESTAMP(0) COMMENT '暂存创建时间',

    UNIQUE INDEX `uk_game_data_import_stage_key`(`run_key`, `entity_type`, `entity_key`),
    INDEX `idx_game_data_import_stage_run`(`run_key`, `entity_type`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci COMMENT='WoW 完整资料包事务内 staging；提交前校验并清理，不保留第二份资料副本';

-- CreateTable
CREATE TABLE `game_spell_variants` (
    `spell_id` INTEGER UNSIGNED NOT NULL COMMENT 'Spell.ID，关联 game_spells.spell_id',
    `difficulty_id` INTEGER UNSIGNED NOT NULL COMMENT 'SpellMisc.DifficultyID，0 表示通用默认变体',
    `spell_icon_file_data_id` INTEGER UNSIGNED NULL COMMENT 'SpellIconFileDataID，仅用于 ListFile 查询',
    `icon_asset_key` VARCHAR(512) NULL COMMENT '经清单核实存在的 COS 图标 object key',
    `source_build` VARCHAR(32) NOT NULL COMMENT '导出该技能变体的客户端 build',

    PRIMARY KEY (`spell_id`, `difficulty_id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci COMMENT='SpellMisc 技能难度变体及图标资源映射';

-- CreateTable
CREATE TABLE `boss_strategy_items` (
    `id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT COMMENT '新版预案内容项主键',
    `strategy_id` BIGINT UNSIGNED NOT NULL COMMENT '所属 Boss 战术预案 ID',
    `legacy_source_version_id` BIGINT UNSIGNED NULL COMMENT '初始化内容项的旧版来源版本；兼容对账完成后可退役',
    `legacy_source_block_id` BIGINT UNSIGNED NULL COMMENT '初始化内容项的旧版来源区块 ID',
    `legacy_source_task_id` BIGINT UNSIGNED NULL COMMENT '初始化内容项的旧版来源任务 ID',
    `kind` VARCHAR(16) NOT NULL COMMENT '内容类型：POSITIONING、ASSIGNMENT、SEQUENCE 或 TIMELINE',
    `order_index` SMALLINT UNSIGNED NOT NULL DEFAULT 0 COMMENT '同一预案内的展示顺序',
    `label` VARCHAR(128) NOT NULL COMMENT '内容项或任务显示名称',
    `task_type_id` INTEGER NULL COMMENT '分配任务分类 ID，站位项允许为空',
    `encounter_section_id` INTEGER UNSIGNED NULL COMMENT '关联的游戏机制章节 ID，可为空',
    `player_spell_id` INTEGER UNSIGNED NULL COMMENT '关联的玩家技能 Spell.ID，可为空',
    `description` MEDIUMTEXT NULL COMMENT '预案内容项的说明',
    `config` JSON NULL COMMENT '站位画布配置或其他版本化结构数据；不存人员分配',
    `schema_version` SMALLINT UNSIGNED NOT NULL DEFAULT 1 COMMENT 'config JSON 结构版本号',
    `archived_at` DATETIME(0) NULL COMMENT '软归档时间，空值表示可用于新活动',
    `created_at` DATETIME(0) NOT NULL DEFAULT CURRENT_TIMESTAMP(0) COMMENT '内容项创建时间',
    `updated_at` DATETIME(0) NOT NULL DEFAULT CURRENT_TIMESTAMP(0) COMMENT '内容项最近修改时间',

    INDEX `idx_boss_strategy_item_order`(`strategy_id`, `archived_at`, `order_index`),
    INDEX `idx_boss_strategy_item_type`(`task_type_id`),
    INDEX `idx_boss_strategy_item_section`(`encounter_section_id`),
    INDEX `idx_boss_strategy_item_spell`(`player_spell_id`),
    INDEX `idx_boss_strategy_item_legacy_version`(`legacy_source_version_id`),
    UNIQUE INDEX `uk_boss_strategy_item_legacy_block`(`legacy_source_block_id`),
    UNIQUE INDEX `uk_boss_strategy_item_legacy_task`(`legacy_source_task_id`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci COMMENT='新版 Boss 战术预案内容项；兼容迁移期与旧版本表并存';

-- Starting definition: latest published version per strategy; if none is published, use its latest draft.
-- All source versions remain intact. Only POSITIONING blocks and supported task kinds are normalized.
INSERT INTO `boss_strategy_items`
    (`strategy_id`, `legacy_source_version_id`, `legacy_source_block_id`, `kind`, `order_index`, `label`, `description`, `config`, `schema_version`, `created_at`, `updated_at`)
SELECT strategy.`id`, version.`id`, block.`id`, 'POSITIONING', block.`order_index`, block.`title`, block.`markdown`, block.`config`, block.`schema_version`, block.`created_at`, CURRENT_TIMESTAMP(0)
FROM `boss_strategies` AS strategy
INNER JOIN `boss_strategy_versions` AS version
    ON version.`id` = COALESCE(
        (SELECT published.`id` FROM `boss_strategy_versions` AS published WHERE published.`strategy_id` = strategy.`id` AND published.`status` = 'PUBLISHED' ORDER BY published.`version_no` DESC, published.`id` DESC LIMIT 1),
        (SELECT draft.`id` FROM `boss_strategy_versions` AS draft WHERE draft.`strategy_id` = strategy.`id` AND draft.`status` = 'DRAFT' ORDER BY draft.`version_no` DESC, draft.`id` DESC LIMIT 1)
    )
INNER JOIN `boss_strategy_blocks` AS block ON block.`version_id` = version.`id` AND block.`type` = 'POSITIONING';

INSERT INTO `boss_strategy_items`
    (`strategy_id`, `legacy_source_version_id`, `legacy_source_task_id`, `kind`, `order_index`, `label`, `task_type_id`, `player_spell_id`, `description`, `created_at`, `updated_at`)
SELECT strategy.`id`, version.`id`, task.`id`, task.`kind`, task.`order_index`, task.`label`, task.`task_type_id`, player_spell.`spell_id`, NULLIF(task.`notes`, ''), version.`created_at`, CURRENT_TIMESTAMP(0)
FROM `boss_strategies` AS strategy
INNER JOIN `boss_strategy_versions` AS version
    ON version.`id` = COALESCE(
        (SELECT published.`id` FROM `boss_strategy_versions` AS published WHERE published.`strategy_id` = strategy.`id` AND published.`status` = 'PUBLISHED' ORDER BY published.`version_no` DESC, published.`id` DESC LIMIT 1),
        (SELECT draft.`id` FROM `boss_strategy_versions` AS draft WHERE draft.`strategy_id` = strategy.`id` AND draft.`status` = 'DRAFT' ORDER BY draft.`version_no` DESC, draft.`id` DESC LIMIT 1)
    )
INNER JOIN `boss_strategy_tasks` AS task ON task.`version_id` = version.`id` AND task.`kind` IN ('ASSIGNMENT', 'SEQUENCE', 'TIMELINE')
LEFT JOIN `game_spells` AS player_spell ON player_spell.`id` = task.`player_spell_id`;

CREATE TABLE `legacy_strategy_content_review_items` (
    `id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT COMMENT '旧版预案内容审阅记录主键',
    `strategy_id` BIGINT UNSIGNED NOT NULL COMMENT 'Boss 战术预案主键',
    `version_id` BIGINT UNSIGNED NOT NULL COMMENT '旧内容所属版本主键',
    `source_type` VARCHAR(16) NOT NULL COMMENT '旧内容来源：BLOCK 或 TASK',
    `source_record_id` BIGINT UNSIGNED NOT NULL COMMENT '旧区块或任务主键',
    `reason` VARCHAR(48) NOT NULL COMMENT '未直接转换的原因',
    `payload` JSON NOT NULL COMMENT '需要人工审阅的来源字段；原始表仍保留',
    `created_at` DATETIME(0) NOT NULL DEFAULT CURRENT_TIMESTAMP(0) COMMENT '审阅记录建立时间',
    UNIQUE INDEX `uk_legacy_strategy_review_source`(`version_id`, `source_type`, `source_record_id`),
    INDEX `idx_legacy_strategy_review_strategy`(`strategy_id`, `version_id`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci COMMENT='无法安全规范化的旧版预案内容人工审阅队列';

-- Preserve every non-baseline version's content as a review payload before any later legacy retirement.
INSERT INTO `legacy_strategy_content_review_items`
    (`strategy_id`, `version_id`, `source_type`, `source_record_id`, `reason`, `payload`)
SELECT version.`strategy_id`, version.`id`, 'BLOCK', block.`id`, 'NON_BASELINE_VERSION',
       JSON_OBJECT('versionNo', version.`version_no`, 'versionStatus', version.`status`, 'type', block.`type`, 'title', block.`title`, 'orderIndex', block.`order_index`, 'schemaVersion', block.`schema_version`, 'config', block.`config`, 'markdown', block.`markdown`)
FROM `boss_strategy_versions` AS version
INNER JOIN `boss_strategy_blocks` AS block ON block.`version_id` = version.`id`
WHERE NOT EXISTS (
    SELECT 1 FROM `boss_strategy_versions` AS selected
    WHERE selected.`id` = COALESCE(
      (SELECT published.`id` FROM `boss_strategy_versions` AS published WHERE published.`strategy_id` = version.`strategy_id` AND published.`status` = 'PUBLISHED' ORDER BY published.`version_no` DESC, published.`id` DESC LIMIT 1),
      (SELECT draft.`id` FROM `boss_strategy_versions` AS draft WHERE draft.`strategy_id` = version.`strategy_id` AND draft.`status` = 'DRAFT' ORDER BY draft.`version_no` DESC, draft.`id` DESC LIMIT 1)
    )
      AND selected.`id` = version.`id`
)
ON DUPLICATE KEY UPDATE `payload` = VALUES(`payload`);

INSERT INTO `legacy_strategy_content_review_items`
    (`strategy_id`, `version_id`, `source_type`, `source_record_id`, `reason`, `payload`)
SELECT version.`strategy_id`, version.`id`, 'TASK', task.`id`, 'NON_BASELINE_VERSION',
       JSON_OBJECT('versionNo', version.`version_no`, 'versionStatus', version.`status`, 'kind', task.`kind`, 'label', task.`label`, 'taskTypeId', task.`task_type_id`, 'encounterSpellId', task.`encounter_spell_id`, 'playerSpellId', task.`player_spell_id`, 'executorSlotKey', task.`executor_slot_key`, 'targetSlotKey', task.`target_slot_key`, 'fallbackSlotKey', task.`fallback_slot_key`, 'offsetMs', task.`offset_ms`, 'windowMs', task.`window_ms`, 'phaseLabel', task.`phase_label`, 'occurrence', task.`occurrence`, 'reminderMs', task.`reminder_ms`, 'notes', task.`notes`)
FROM `boss_strategy_versions` AS version
INNER JOIN `boss_strategy_tasks` AS task ON task.`version_id` = version.`id`
WHERE NOT EXISTS (
    SELECT 1 FROM `boss_strategy_versions` AS selected
    WHERE selected.`id` = COALESCE(
      (SELECT published.`id` FROM `boss_strategy_versions` AS published WHERE published.`strategy_id` = version.`strategy_id` AND published.`status` = 'PUBLISHED' ORDER BY published.`version_no` DESC, published.`id` DESC LIMIT 1),
      (SELECT draft.`id` FROM `boss_strategy_versions` AS draft WHERE draft.`strategy_id` = version.`strategy_id` AND draft.`status` = 'DRAFT' ORDER BY draft.`version_no` DESC, draft.`id` DESC LIMIT 1)
    )
      AND selected.`id` = version.`id`
)
ON DUPLICATE KEY UPDATE `payload` = VALUES(`payload`);

INSERT INTO `legacy_strategy_content_review_items`
    (`strategy_id`, `version_id`, `source_type`, `source_record_id`, `reason`, `payload`)
SELECT version.`strategy_id`, version.`id`, 'BLOCK', block.`id`, 'UNSUPPORTED_BLOCK_TYPE',
       JSON_OBJECT('type', block.`type`, 'title', block.`title`, 'orderIndex', block.`order_index`, 'schemaVersion', block.`schema_version`, 'config', block.`config`, 'markdown', block.`markdown`)
FROM `boss_strategies` AS strategy
INNER JOIN `boss_strategy_versions` AS version
    ON version.`id` = COALESCE(
        (SELECT published.`id` FROM `boss_strategy_versions` AS published WHERE published.`strategy_id` = strategy.`id` AND published.`status` = 'PUBLISHED' ORDER BY published.`version_no` DESC, published.`id` DESC LIMIT 1),
        (SELECT draft.`id` FROM `boss_strategy_versions` AS draft WHERE draft.`strategy_id` = strategy.`id` AND draft.`status` = 'DRAFT' ORDER BY draft.`version_no` DESC, draft.`id` DESC LIMIT 1)
    )
INNER JOIN `boss_strategy_blocks` AS block ON block.`version_id` = version.`id`
WHERE block.`type` <> 'POSITIONING'
ON DUPLICATE KEY UPDATE `payload` = VALUES(`payload`);

INSERT INTO `legacy_strategy_content_review_items`
    (`strategy_id`, `version_id`, `source_type`, `source_record_id`, `reason`, `payload`)
SELECT version.`strategy_id`, version.`id`, 'TASK', task.`id`,
       CASE WHEN task.`kind` NOT IN ('ASSIGNMENT', 'SEQUENCE', 'TIMELINE') THEN 'UNSUPPORTED_TASK_KIND' ELSE 'LEGACY_SPELL_REFERENCE' END,
       JSON_OBJECT('kind', task.`kind`, 'label', task.`label`, 'taskTypeId', task.`task_type_id`, 'encounterSpellId', task.`encounter_spell_id`, 'playerSpellId', task.`player_spell_id`, 'executorSlotKey', task.`executor_slot_key`, 'targetSlotKey', task.`target_slot_key`, 'fallbackSlotKey', task.`fallback_slot_key`, 'offsetMs', task.`offset_ms`, 'windowMs', task.`window_ms`, 'phaseLabel', task.`phase_label`, 'occurrence', task.`occurrence`, 'reminderMs', task.`reminder_ms`, 'notes', task.`notes`)
FROM `boss_strategies` AS strategy
INNER JOIN `boss_strategy_versions` AS version
    ON version.`id` = COALESCE(
        (SELECT published.`id` FROM `boss_strategy_versions` AS published WHERE published.`strategy_id` = strategy.`id` AND published.`status` = 'PUBLISHED' ORDER BY published.`version_no` DESC, published.`id` DESC LIMIT 1),
        (SELECT draft.`id` FROM `boss_strategy_versions` AS draft WHERE draft.`strategy_id` = strategy.`id` AND draft.`status` = 'DRAFT' ORDER BY draft.`version_no` DESC, draft.`id` DESC LIMIT 1)
    )
INNER JOIN `boss_strategy_tasks` AS task ON task.`version_id` = version.`id`
LEFT JOIN `game_spells` AS player_spell ON player_spell.`id` = task.`player_spell_id`
WHERE task.`kind` NOT IN ('ASSIGNMENT', 'SEQUENCE', 'TIMELINE')
   OR task.`encounter_spell_id` IS NOT NULL
   OR (task.`player_spell_id` IS NOT NULL AND player_spell.`spell_id` IS NULL)
ON DUPLICATE KEY UPDATE `payload` = VALUES(`payload`);

-- CreateTable
CREATE TABLE `activity_strategy_task_executions` (
    `id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT COMMENT '本场任务执行配置主键',
    `target_id` BIGINT UNSIGNED NOT NULL COMMENT '所属活动 Boss 目标 ID',
    `strategy_item_id` BIGINT UNSIGNED NOT NULL COMMENT '被配置的预案内容项 ID',
    `notes` MEDIUMTEXT NULL COMMENT '本场任务执行备注',
    `revision` INTEGER UNSIGNED NOT NULL DEFAULT 1 COMMENT '乐观锁修订号，每次保存递增',
    `updated_by` BIGINT UNSIGNED NULL COMMENT '最后编辑人用户 ID',
    `updated_at` DATETIME(0) NOT NULL DEFAULT CURRENT_TIMESTAMP(0) COMMENT '本场执行配置最后修改时间',

    INDEX `idx_activity_strategy_execution_source`(`strategy_item_id`),
    UNIQUE INDEX `uk_activity_strategy_execution_item`(`target_id`, `strategy_item_id`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci COMMENT='活动 Boss 目标对预案内容项的本场执行配置';

-- CreateTable
CREATE TABLE `activity_strategy_task_entries` (
    `id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT COMMENT '本场战术人员条目主键',
    `execution_id` BIGINT UNSIGNED NOT NULL COMMENT '所属本场任务执行配置 ID',
    `signup_id` BIGINT UNSIGNED NOT NULL COMMENT '被安排的同活动报名 ID',
    `order_index` SMALLINT UNSIGNED NOT NULL DEFAULT 0 COMMENT '人员顺序或稳定展示顺序',
    `offset_ms` INTEGER UNSIGNED NOT NULL DEFAULT 0 COMMENT '时间轴相对战斗开始偏移毫秒，非时间轴类型为 0',
    `window_ms` INTEGER UNSIGNED NULL COMMENT '本次执行时间窗毫秒，仅时间轴任务使用',
    `phase_label` VARCHAR(64) NULL COMMENT '本次执行的阶段显示名，仅时间轴任务使用',
    `occurrence` SMALLINT UNSIGNED NOT NULL DEFAULT 0 COMMENT '成员在同一任务内的重复位置键：ASSIGNMENT=0、SEQUENCE=顺序位、TIMELINE=施法序号',
    `reminder_ms` INTEGER UNSIGNED NULL COMMENT '该人员条目的提前提醒毫秒数',
    `assigned_by` BIGINT UNSIGNED NULL COMMENT '最近分配该人员的用户 ID',
    `assigned_at` DATETIME(0) NOT NULL DEFAULT CURRENT_TIMESTAMP(0) COMMENT '最近分配时间',

    INDEX `idx_activity_strategy_entry_signup`(`signup_id`),
    INDEX `idx_activity_strategy_entry_order`(`execution_id`, `order_index`),
    INDEX `idx_activity_strategy_entry_assigner`(`assigned_by`),
    UNIQUE INDEX `uk_activity_strategy_entry_member_occurrence`(`execution_id`, `signup_id`, `occurrence`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci COMMENT='活动战术任务的真实报名成员、顺序与时序分配';

-- CreateTable
CREATE TABLE `activity_boss_notes` (
    `id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT COMMENT '活动 Boss 笔记主键',
    `target_id` BIGINT UNSIGNED NOT NULL COMMENT '所属活动 Boss 目标 ID，每个目标唯一一条笔记',
    `content_json` JSON NOT NULL COMMENT 'TipTap JSON 正式笔记，不接受图片或附件节点',
    `revision` INTEGER UNSIGNED NOT NULL DEFAULT 0 COMMENT '正式笔记修订号；空笔记初始为 0',
    `updated_by` BIGINT UNSIGNED NULL COMMENT '最后提交正式笔记的用户 ID',
    `updated_at` DATETIME(0) NOT NULL DEFAULT CURRENT_TIMESTAMP(0) COMMENT '正式笔记最后保存时间',

    UNIQUE INDEX `uk_activity_boss_note_target`(`target_id`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci COMMENT='每个活动 Boss 目标唯一的正式 TipTap 笔记';

-- Create one empty new-model note for each historic target. Legacy snapshot blocks remain untouched and readable.
INSERT INTO `activity_boss_notes` (`target_id`, `content_json`, `revision`)
SELECT target.`id`, JSON_OBJECT('type', 'doc', 'content', JSON_ARRAY(JSON_OBJECT('type', 'paragraph'))), 0
FROM `activity_raid_targets` AS target;

-- CreateTable
CREATE TABLE `activity_boss_note_drafts` (
    `id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT COMMENT '用户笔记草稿主键',
    `note_id` BIGINT UNSIGNED NOT NULL COMMENT '所属活动 Boss 正式笔记 ID',
    `user_id` BIGINT UNSIGNED NOT NULL COMMENT '草稿所有者用户 ID',
    `content_json` JSON NOT NULL COMMENT 'TipTap JSON 自动保存草稿，不接受图片或附件节点',
    `draft_revision` INTEGER UNSIGNED NOT NULL DEFAULT 1 COMMENT '该编辑者草稿修订号',
    `base_note_revision` INTEGER UNSIGNED NOT NULL COMMENT '开始编辑时读取的正式笔记修订号',
    `updated_at` DATETIME(0) NOT NULL DEFAULT CURRENT_TIMESTAMP(0) COMMENT '草稿最近自动保存时间',

    INDEX `idx_activity_boss_note_draft_user`(`user_id`, `updated_at`),
    UNIQUE INDEX `uk_activity_boss_note_draft_user`(`note_id`, `user_id`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci COMMENT='每位编辑者独立的活动 Boss 笔记自动保存草稿';

-- CreateIndex
CREATE INDEX `idx_activity_raid_target_strategy` ON `activity_raid_targets`(`strategy_id`);

-- AddForeignKey
ALTER TABLE `game_encounters` ADD CONSTRAINT `fk_game_encounter_instance` FOREIGN KEY (`journal_instance_id`) REFERENCES `game_journal_instances`(`journal_instance_id`) ON DELETE SET NULL ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE `raid_game_instance_mappings` ADD CONSTRAINT `fk_raid_game_instance_raid` FOREIGN KEY (`raid_id`) REFERENCES `raids`(`id`) ON DELETE CASCADE ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE `raid_game_instance_mappings` ADD CONSTRAINT `fk_raid_game_instance_journal` FOREIGN KEY (`journal_instance_id`) REFERENCES `game_journal_instances`(`journal_instance_id`) ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE `boss_game_data_mappings` ADD CONSTRAINT `fk_boss_game_mapping_boss` FOREIGN KEY (`boss_id`) REFERENCES `bosses`(`id`) ON DELETE CASCADE ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE `boss_game_data_mappings` ADD CONSTRAINT `fk_boss_game_mapping_encounter` FOREIGN KEY (`journal_encounter_id`) REFERENCES `game_encounters`(`journal_encounter_id`) ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE `game_encounter_creatures` ADD CONSTRAINT `fk_game_encounter_creature_encounter` FOREIGN KEY (`journal_encounter_id`) REFERENCES `game_encounters`(`journal_encounter_id`) ON DELETE CASCADE ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE `game_encounter_creatures` ADD CONSTRAINT `fk_game_encounter_creature_model` FOREIGN KEY (`model_id`) REFERENCES `game_creature_models`(`model_id`) ON DELETE SET NULL ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE `game_encounter_sections` ADD CONSTRAINT `fk_game_encounter_section_encounter` FOREIGN KEY (`journal_encounter_id`) REFERENCES `game_encounters`(`journal_encounter_id`) ON DELETE CASCADE ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE `game_encounter_sections` ADD CONSTRAINT `fk_game_encounter_section_spell` FOREIGN KEY (`spell_id`) REFERENCES `game_spells`(`spell_id`) ON DELETE SET NULL ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE `game_spell_variants` ADD CONSTRAINT `fk_game_spell_variant_spell` FOREIGN KEY (`spell_id`) REFERENCES `game_spells`(`spell_id`) ON DELETE CASCADE ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE `boss_strategy_items` ADD CONSTRAINT `fk_boss_strategy_item_strategy` FOREIGN KEY (`strategy_id`) REFERENCES `boss_strategies`(`id`) ON DELETE CASCADE ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE `boss_strategy_items` ADD CONSTRAINT `fk_boss_strategy_item_type` FOREIGN KEY (`task_type_id`) REFERENCES `strategy_task_types`(`id`) ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE `boss_strategy_items` ADD CONSTRAINT `fk_boss_strategy_item_section` FOREIGN KEY (`encounter_section_id`) REFERENCES `game_encounter_sections`(`journal_encounter_section_id`) ON DELETE SET NULL ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE `boss_strategy_items` ADD CONSTRAINT `fk_boss_strategy_item_spell` FOREIGN KEY (`player_spell_id`) REFERENCES `game_spells`(`spell_id`) ON DELETE SET NULL ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE `activity_raid_targets` ADD CONSTRAINT `fk_activity_raid_target_strategy` FOREIGN KEY (`strategy_id`) REFERENCES `boss_strategies`(`id`) ON DELETE SET NULL ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE `activity_strategy_task_executions` ADD CONSTRAINT `fk_activity_strategy_execution_target` FOREIGN KEY (`target_id`) REFERENCES `activity_raid_targets`(`id`) ON DELETE CASCADE ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE `activity_strategy_task_executions` ADD CONSTRAINT `fk_activity_strategy_execution_item` FOREIGN KEY (`strategy_item_id`) REFERENCES `boss_strategy_items`(`id`) ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE `activity_strategy_task_executions` ADD CONSTRAINT `fk_activity_strategy_execution_updater` FOREIGN KEY (`updated_by`) REFERENCES `users`(`id`) ON DELETE SET NULL ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE `activity_strategy_task_entries` ADD CONSTRAINT `fk_activity_strategy_entry_execution` FOREIGN KEY (`execution_id`) REFERENCES `activity_strategy_task_executions`(`id`) ON DELETE CASCADE ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE `activity_strategy_task_entries` ADD CONSTRAINT `fk_activity_strategy_entry_signup` FOREIGN KEY (`signup_id`) REFERENCES `activity_signups`(`id`) ON DELETE CASCADE ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE `activity_strategy_task_entries` ADD CONSTRAINT `fk_activity_strategy_entry_assigner` FOREIGN KEY (`assigned_by`) REFERENCES `users`(`id`) ON DELETE SET NULL ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE `activity_boss_notes` ADD CONSTRAINT `fk_activity_boss_note_target` FOREIGN KEY (`target_id`) REFERENCES `activity_raid_targets`(`id`) ON DELETE CASCADE ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE `activity_boss_notes` ADD CONSTRAINT `fk_activity_boss_note_updater` FOREIGN KEY (`updated_by`) REFERENCES `users`(`id`) ON DELETE SET NULL ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE `activity_boss_note_drafts` ADD CONSTRAINT `fk_activity_boss_note_draft_note` FOREIGN KEY (`note_id`) REFERENCES `activity_boss_notes`(`id`) ON DELETE CASCADE ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE `activity_boss_note_drafts` ADD CONSTRAINT `fk_activity_boss_note_draft_user` FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON DELETE CASCADE ON UPDATE RESTRICT;



-- The Prisma schema does not express MySQL CHECK constraints; retain these invariants in SQL.
ALTER TABLE `boss_strategy_items` ADD CONSTRAINT `chk_boss_strategy_item_kind` CHECK (`kind` IN ('POSITIONING', 'ASSIGNMENT', 'SEQUENCE', 'TIMELINE'));
ALTER TABLE `game_data_sync_runs` ADD CONSTRAINT `chk_game_data_sync_run_status` CHECK (`status` IN ('DRY_RUN', 'APPLIED', 'FAILED'));
ALTER TABLE `game_data_sync_runs` ADD CONSTRAINT `chk_game_data_current_slot` CHECK ((`is_current` = 1 AND `current_dataset_slot` = 1) OR (`is_current` = 0 AND `current_dataset_slot` IS NULL));
ALTER TABLE `legacy_activity_strategy_mapping_issues` ADD CONSTRAINT `chk_legacy_activity_strategy_issue_reason` CHECK (`reason` IN ('VERSION_MISSING', 'STRATEGY_MISSING', 'BOSS_MISMATCH'));
ALTER TABLE `legacy_strategy_content_review_items` ADD CONSTRAINT `chk_legacy_strategy_review_source_type` CHECK (`source_type` IN ('BLOCK', 'TASK'));
ALTER TABLE `legacy_strategy_content_review_items` ADD CONSTRAINT `chk_legacy_strategy_review_reason` CHECK (`reason` IN ('UNSUPPORTED_BLOCK_TYPE', 'UNSUPPORTED_TASK_KIND', 'LEGACY_SPELL_REFERENCE', 'NON_BASELINE_VERSION'));
ALTER TABLE `legacy_strategy_content_review_items` ADD CONSTRAINT `fk_legacy_strategy_review_strategy` FOREIGN KEY (`strategy_id`) REFERENCES `boss_strategies`(`id`) ON DELETE RESTRICT ON UPDATE RESTRICT;
