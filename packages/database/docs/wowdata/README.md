# WoW 游戏资料导入

## 资料目录约定

在 `packages/database/.env` 中配置导出根目录（此文件已被 Git 忽略）：

```dotenv
TTZ_WOWDATA_PATH=C:/projects/ttz-wowdata
```

每个 build 放在固定命名的子目录中，例如：

```text
C:/projects/ttz-wowdata/
└── build-12.1.71401-zhCN/
    ├── journalinstance.csv
    ├── journalencounter.csv
    ├── journalencountercreature.csv
    ├── creaturedisplayinfo.csv
    ├── creaturemodeldata.csv
    ├── journalencountersection.csv
    ├── spell.csv
    ├── spellname.csv
    ├── spellmisc.csv
    ├── verified-listfile.csv
    └── manifest.json       # 由 wowdata:manifest 生成
```

必要 CSV 从 `wow-tools-local` 导出并放入对应 build 目录。`verified-listfile.csv` 是无表头、分号分隔；其他 CSV 使用带表头逗号分隔。不要用已废弃的 `filedata.csv` 替代 verified ListFile。

**输入参数只传 build，不传文件夹路径。** CLI 从 `TTZ_WOWDATA_PATH` 解析 `build-<build>-zhCN`。它不需要 `cos-object-keys.csv` 或 `boss-mappings.json`。

## 生成 manifest

```powershell
pnpm --filter @ttz/database wowdata:manifest -- --input 12.1.71401
```

生成器会读取必需 CSV，检查列结构，并计算每个文件的 SHA-256 和数据行数，然后在该 build 目录写出 `manifest.json`。版本/build 是你传入的真实客户端 build；locale 固定为 `zhCN`。可选地在 `packages/database/.env` 设置 `TTZ_WOWDATA_EXPORTER_VERSION` 和 `TTZ_WOWDATA_DEFINITIONS_REVISION` 记录导出器/DBD 版本。若当前无法提供，manifest 会明确记录 `not-recorded`，不影响 CSV 校验；后续可补充来源追溯信息。

## 只读预检与计划

先运行只读预检：

```powershell
pnpm --filter @ttz/database wowdata:preflight -- --input 12.1.71401 --report C:/temp/wowdata-preflight.json
```

预检仅读取本地 CSV/manifest，不连接 MySQL、不写数据库，也不调用 COS。

通过后生成待审阅计划：

```powershell
pnpm --filter @ttz/database wowdata:plan -- --input 12.1.71401 --output C:/temp/wowdata-import-plan.json
```

查看计划中的 `blockedReasons`、`projectionErrors`、行数、样例与警告。计划文件只包含汇总和样例，不是原始数据备份。

## 资源路径与 COS

导入器从 `verified-listfile.csv` 将 FileDataID 转为原始游戏路径，并将路径存入资料字段，例如 `Interface/Icons/Spell_example.blp`。TTZ 的 API 公共 `assetUrl` 会在构造 CDN URL 时把末尾 `.blp` 转为 `.png`。本项目约定 COS importer 保留相同目录和文件名，只转换已上传资源的扩展名，因此不需要重复维护 `cos-object-keys.csv`。ListFile 缺少路径时对应资源字段留空并在预检中给出 warning。导入本身不访问 COS，也不验证对象是否实际存在。

## Raid / Boss 映射

`raids.journal_instance_id` 与 `bosses.journal_encounter_id` 是可空唯一外键，直接关联 JournalInstance 和 JournalEncounter。首次导入游戏 Journal 数据后，根据预检/计划中的副本与遭遇战 ID，人工审核并维护这两个字段。Boss 到 JournalEncounter 的映射应匹配 Boss 的 WCL DungeonEncounterID；人工选择时也应核对其所在副本。不要仅靠名字自动写入映射。

可以用以下只读 SQL 列出候选，再人工确认 ID 后分别写入两张映射表：

```sql
-- 查 JournalInstance 候选；先根据副本名、MapID 和本次导入 build 确认具体 ID。
SELECT journal_instance_id, name, map_id
FROM game_journal_instances
WHERE source_build = '12.1.71401' AND locale = 'zhCN'
ORDER BY name;

-- 在 Raid 已有 JournalInstance 映射后，按 WCL DungeonEncounterID 列出 Boss 候选。
SELECT b.id AS boss_id, b.name AS boss_name, b.wcl_id,
       e.journal_encounter_id, e.name AS journal_encounter_name,
       e.journal_instance_id
FROM bosses AS b
JOIN game_encounters AS e
  ON e.dungeon_encounter_id = b.wcl_id
 AND e.journal_instance_id = (SELECT r.journal_instance_id FROM raids AS r WHERE r.id = b.raid_id)
WHERE b.raid_id = <TTZ_RAID_ID>
ORDER BY b.order_index;
```

人工审定后，分别更新 `raids.journal_instance_id` 和 `bosses.journal_encounter_id`。不要对候选查询结果未经审核直接批量写入。WCL Boss 同步按全局 `bosses.wcl_id` 识别已有行，后续同步保留管理员设置的 `raid_id`。

## 首次 apply 前的安全检查

Apply 目前仅允许显式对本机 loopback MySQL 的 `ttz` 数据库运行，并要求 additive migration 已应用、计划已审核、提供准确的计划 hash 和 `--reconcile-full-build`。第一次导入前请备份本地数据库，并先在独立测试库验收完整流程。

```powershell
pnpm --filter @ttz/database wowdata:apply -- --input 12.1.71401 --plan-input C:/temp/wowdata-import-plan.json --apply --reconcile-full-build --expected-database ttz --confirm-plan-sha256 <审核计划输出的hash>
```

当数据库已有 current dataset 时，还必须通过 `--retain-current-build <旧build>` 提供对应归档 bundle，以核对之前导入的源文件 hash。若当前数据与本次导入使用同一份 build/locale bundle，`--retain-current-build` 可与 `--input` 使用相同 build。相同 manifest 只有在导入行投影 hash 也相同时才会作为重复导入拦截，因此数据库结构或投影逻辑更新后可用同一份源 bundle 重新导入。Apply 在单一数据库事务中暂存、校验、upsert 与受保护的 stale reconcile；失败时回滚。它不调用 COS，也不自动修改 Raid/Boss 映射。不要将本地导入命令用于生产环境。

Apply 会向终端输出当前阶段、已用时间和批次行数；最终 JSON 的 `applied: true` 才表示事务已经提交。从另一个数据库连接查询时，提交前看不到本次导入的数据。如果取消导入，请确认上一条 MySQL 导入连接已退出或回滚已完成，再启动新的 apply，不要同时运行两个导入。
