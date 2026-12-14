# 战术旧数据只读迁移审计

`scripts/audit-tactics-migration.mjs` 用于在新结构部署前后检查旧战术版本、活动快照和新增模型之间的映射。该工具只执行 `INFORMATION_SCHEMA` 与 `SELECT` 查询；不会执行 Prisma migration，也不会写入业务表。可将 JSON 报告写到本地文件：

```powershell
pnpm --filter @ttz/database tactics:migration-audit -- --output C:\temp\ttz-tactics-audit.json
```

## 扩展迁移前

当 `boss_strategy_items` 尚不存在时，投影状态为 `WAITING_FOR_EXPAND`。`DIRECT_STRATEGY_NOT_BACKFILLED`、`POSITIONING_SOURCE_ITEM_UNMAPPED` 和 `SOURCE_TASK_NOT_IN_BASELINE_DEFINITION` 在此阶段说明尚无迁移后数据可供对照，**不能解读为实际数据损坏或映射冲突**。请先保留报告，迁移由维护者另行执行后，再重跑本审计。

## 扩展迁移后

snapshot 投影按 target 的直接 strategy、旧 source task/block ID、新 `BossStrategyItem`、signup 和 snapshot slot 生成逐项目预演。每个旧 snapshot 在兼容读取和迁移后对账确认之前都标记为必须保留。检查项包括：

- 新旧 task kind 与来源 ID 是否匹配；
- signup 是否属于同一活动、当前仍确认且有角色；旧 slot key 是否能唯一解析；
- fallback/target 角色、重复成员 occurrence、旧 repeat rule、无法表达的时间字段；
- 旧 POSITIONING snapshot 是否与当前预案定义一致；
- NOTES Markdown 来源数量、字符数和 SHA-256，供后续 Markdown→TipTap 转换审阅。
- 旧 snapshot task notes 是否与来源版本的预案默认说明一致；不一致时只输出长度/hash 和审阅原因，不把笔记原文复制进审计报告。

投影只列出建议，不会创建 execution、entry 或新笔记。旧活动 snapshot 的冻结身份、槽位和 Markdown/画布不能由新结构完全等价表达时，应继续经旧 API/UI 展示或进入经评审的只读归档。无论当前报告是否出现映射问题，`safeToDropLegacySnapshotTables` 都固定为 `false`；删除旧表需要单独通过历史内容兼容与逐项对账门槛。

工具会读取旧活动的 signup ID 与当前确认/角色状态用于验证，但报告不输出 signup 表全量数据、成员姓名或笔记正文；文本仅输出长度与 SHA-256，冻结人员快照仅输出存在标记/hash。报告仍包含内部主键、Boss/方案名称和业务计数，应放在受控本地目录，不要提交 Git 或公开分享。

## 阶段五：归档、转换、对账

暂停 API/worker 的相关写入。你当前确认本地数据可以丢弃，因此最简单的路径是完整重建本地数据库（会删除 users、characters、导入的 WoW 资料、活动、报名、出勤等所有数据）：

```powershell
pnpm --filter @ttz/database exec prisma migrate reset
```

迁移会从头重放；收缩 guard 仅在确认所有旧版本/快照表、旧引用及来源映射都为空时允许删除，不需要历史归档。重建后按需重新运行本地用户 seed 和 WoW 资料导入。

如果改为保留现有数据，则不能 reset：使用下面的仓库外归档与转换路径。此路径先 `migrate deploy` 应用前置迁移，收缩迁移会在第一条 guard 处有意失败（尚未执行任何删除）；完成转换后再用 `migrate resolve --rolled-back` 并重试 deploy。更早迁移若失败则停止，不要 resolve。

保留数据路径：选择仅维护者可访问、**仓库之外**的归档目录，生成预演和归档：

```powershell
pnpm --filter @ttz/database tactics:convert-history -- --output C:/ttz-backups/tactics-review.json --archive C:/ttz-backups/tactics-legacy.json
```

归档包含旧预案、新版内容项来源、所有旧版本（含未发布草稿）、槽位、快照正文/画布、冻结成员身份及相关报名操作历史，是敏感文件；不要上传聊天、日志或 Git。它不能代替数据库备份。审阅文件不含笔记正文。

审核审阅文件中的 `reviewRequired`、`INSERT` / `FILL_PLACEHOLDER`、`REVIEW_REQUIRED` 和 `KEEP_EXISTING_*`。只有 `reviewRequired: 0` 且业务上认可所有状态时，才运行事务转换：

```powershell
pnpm --filter @ttz/database tactics:convert-history -- --apply --archive C:/ttz-backups/tactics-legacy.json --confirm-sha256 <确认指纹>
```

执行前会重新读取历史并核对归档 SHA-256、计划指纹；转换与回读对账在同一事务中完成。当前本机历史没有活动级人员分配或旧 Boss 笔记，因此预期不会插入空 execution/entry，也不会写笔记。新执行、笔记或草稿冲突会阻止自动退役。

转换后再生成只读报告，确认待写项目均为 `ALREADY_PRESENT` 且 `reviewRequired: 0`。随后将此前仅在首条 guard 失败的迁移标记为回滚，再部署收缩迁移：

```powershell
pnpm --filter @ttz/database exec prisma migrate resolve --rolled-back 20261211170000_retire_legacy_tactics
pnpm --filter @ttz/database exec prisma migrate deploy
```

收缩迁移会再次核对 receipt 中的旧预案、Boss 预案内容项、版本、活动快照、目标及审阅行数，并要求映射问题为零，然后才删除旧表和旧列。不能转换前 resolve，也不要 reset。迁移成功后日常开发可恢复使用 `pnpm db:migrate`。

| 对象                                                                                                                                       | 收缩处置                                                                  |
| ------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------- |
| `boss_strategy_versions`、`boss_strategy_blocks`、`boss_strategy_tasks`、`boss_strategy_slots`                                             | 运行时版本/API/UI 已移除；全部来源先归档，guard 核验后删除                |
| `activity_strategy_snapshots`、`activity_strategy_snapshot_blocks`、`activity_strategy_snapshot_tasks`、`activity_strategy_snapshot_slots` | 新旧活动都使用直接 Boss 预案、活动执行与 TipTap 笔记；旧快照归档后删除    |
| `activity_raid_targets.strategy_version_id`、`boss_strategy_items.legacy_source_*`                                                         | 新契约与运行代码已移除；在回执核对后删除                                  |
| `legacy_activity_strategy_mapping_issues`、`legacy_strategy_content_review_items`                                                          | 必须无未解决映射问题；完整原始 payload 已归档，guard 核对后删除           |
| `activities.template`、`bosses.progress`                                                                                                   | 已在前序独立迁移中做数据 guard 后删除；新进度由 `raid_boss_progress` 提供 |

### 本地盘点（2026-12-14，只读复核）

- 旧策略 1、新版策略内容项 2、版本 2（含未发布版本）、活动快照 10、目标 10、旧内容审阅项 2、Boss 映射问题 0。
- 10/10 站位快照均与对应当前定义一致；10 个旧任务快照均无人员分配，故不会创建空的新版执行/人员条目。旧快照没有额外 Boss 笔记内容待迁移。当前计划计数为 `executionInserts=0`、`entryInserts=0`、`noteWrites=0`、`reviewRequired=0`。
- 未发布版本及其内容审阅 payload 会包含在仓库外完整归档中；不会自动发布或混入当前新版预案。
- 本次只读复核没有写入归档文件、转换历史或删除任何数据库对象。归档/确认指纹会随数据变化，执行前必须重新生成审阅计划。
- 本地全新 reset 验证过收缩迁移：guard 的“无归档回执但所有旧来源为空”分支必须位于 `EXISTS(receipts)` 外层；收缩时也先删除目标表的旧版本外键，再删除版本表。2026-12-14 本地 `migrate reset` 已从头成功重放全部 37 个迁移。
- 注释迁移此前在独立 MySQL 库完整回放验证：补齐 48 个缺失业务列注释；两条空置列 migration 先用数据 guard 拒绝非默认值后再删除。
