# Boss 游戏数据与站位规划器改动记录

日期：2026-12-26

本文记录本轮对话完成的 Boss 游戏资料关联、WCL 同步、战斗生物资源和站位规划器改动，供后续维护和交接使用。

## Boss 战斗生物与游戏手册章节

- Boss 生物素材现在合并读取 `game_encounter_creatures` 和 `game_encounter_sections` 中 `source_type = 1` 的章节记录。
- creature 表内按遭遇战、名称和模型 ID 去重；section 表内按遭遇战、标题和 CreatureDisplayInfo ID 去重。两表间按名称与解析出的模型 ID 合并，creature 记录优先作为代表。
- GIF 资源上传或清除时，事务会同步更新该实体匹配的所有 creature 和 section 行。API 与站位图实体携带 `CREATURE` / `SECTION` 来源，以免两表独立 ID 空间发生冲突。
- `game_encounter_sections` 导入和 schema 已包含 `icon_creature_display_info_id`、`model_id`、`ui_model_scene_id` 和 `gif_asset_key`。导入器保留人工 GIF，并在完整 build reconcile 时保护包含人工资源或策略引用的数据。

## 生物图片格式与画布播放

- Boss 生物图片上传接受 GIF、PNG、JPEG、WebP 和 APNG，服务端依据文件头判断类型并设置对象扩展名和响应 MIME 类型，单文件仍限制为 32 MiB。
- 站位画布用独立 DOM `<img>` 覆盖层播放动画格式，使 GIF、动态 WebP、APNG 使用浏览器原生解码。静态图片也由同一层渲染。
- 上传接口字段、对象键空间继续沿用历史 `gif` / `gifAssetKey` 名称，以维持现有调用兼容。

## Raid、Boss 与 Journal 关联

- Raid 到 JournalInstance 的外键直接存放在 `raids.journal_instance_id`，Boss 到 JournalEncounter 的外键直接存放在 `bosses.journal_encounter_id`。两列可空且唯一，均由外键约束。
- `raid_game_instance_mappings` 和 `boss_game_data_mappings` 已通过迁移移除。历史 mapping source / 创建时间审计列不再保留。
- WCL Boss 目录同步用全局 `bosses.wcl_id` 识别已有 encounter。找到已有行时更新 WCL 名称和排序字段，保留人工设置的 `raid_id`。Boss 的 `wcl_id` 仍是 WCL DungeonEncounter ID，已设置全局唯一约束。
- WCL zone 仍按 zone ID 建立进度计划，并包含该 zone 返回的 encounter。移出 Raid 的 Boss 仍可能由原 zone 的计划跟踪。公会出勤以计划 Raid 当前 Boss 集合筛选，因此被移出的 Boss 不再作为该 Raid 的出勤目标。
- `raids.wcl_id` 已移除，`raids.wcl_zone_id` 保持可空。`raids.instance_id` 已重命名为 `raids.map_id`，本机现存 MapID 数值已保留。
- 本机当前 Raid 值核对为烈毒之渊 `wcl_zone_id = 53`、`map_id = 3004`；潮缚石窟 `wcl_zone_id = NULL`、`map_id = 2987`；基希克斯破封 `wcl_zone_id = NULL`、`map_id = 3095`。
- WCL 没有独立 zone 的 Raid 可以保留 `wcl_zone_id = NULL`。它们不能按自身 Raid 创建 WCL 进度同步计划。其 Boss 若出现在其他 zone 的 WCL encounter 列表中，仍可能被那个 zone 的计划全局识别。

## RaidPlan 站位底图

- Worker 查询 Raid 及关联数据时，对 `journalInstanceId` 这类标量使用 Prisma `select`，对 Boss 与 JournalEncounter 关系使用嵌套 relation selection，避免将 scalar 放入 `include`。
- 底图候选身份由同步来源、RaidPlan Boss key 和 map slug 组成，底图英文名称不是匹配键。
- 后续预览不再覆盖已有候选的 `positioning_map_assets.name`，因此管理员可以直接把该字段改成中文。已应用的 `positioning_map_versions.name` 会优先显示资产行名称。重新应用同一候选产生的新版本时，也会使用当前资产名称。

## 站位工作台默认底图与加载

- 只读和可编辑工作台都会请求当前 Boss 的底图列表。文档没有可用 mapVersionId 时，画布显示底图列表最后一项，不自动写入文档。
- 自由站位入口仍默认选择最后一个 Raid 和最后一个 Boss。目标底图列表加载期间不显示空白网格。
- 地图 URL 开始解码时显示不透出网格的加载遮罩；成功后显示目标底图。若图片解码失败，遮罩结束并显示原有加载失败提示和网格。

## 本地草稿

- 草稿恢复不再把 IndexedDB 中任意一条记录都当作可恢复改动。空文档、空状态、空分组且标题未变的记录会被判断为空草稿并清除。
- 自由工作台首次自动选 Raid / Boss，以及底图列表默认显示最后一张地图，都不会被当作实际画布改动写成草稿。
- 自动保存、离开页面保存和“重新加载最新版本”保留草稿时统一检查是否存在有意义改动。清空已有内容、实际图元编辑或标题修改仍会保留为草稿。

## 数据库迁移

- `20261225000000_encounter_section_creatures` 增加 section 生物模型和 GIF 字段。
- `20261225163721` 为本机已执行的 Prisma migration 记录，保留现有数据库迁移状态。
- `20261225170000_inline_journal_mappings_and_global_wcl_bosses` 将 Journal 外键内联至 Raid / Boss 并删除两张 mapping 表，同时将 Boss WCL encounter ID 改为全局唯一。
- `20261226100000_remove_raid_wcl_id_and_rename_map_id` 删除 Raid 旧 `wcl_id` 并将 `instance_id` 改名 `map_id`。
- 本机执行 `prisma migrate status` 时报告数据库 schema up to date。映射表内联迁移前检查到两个示例 Boss 与 Journal ID 均无重复目标。

## 验证

- API 测试：42 个测试文件、184 项通过。
- Worker 测试：22 项通过。
- 数据库脚本测试：56 项通过。
- 全仓 `pnpm typecheck` 和 `pnpm test` 通过。Web 检查前先运行 `next typegen` 刷新了陈旧的 `.next/types` 路由类型。
- 涉及文件的 Biome 检查、`git diff --check` 和 Prisma migration status 检查通过。
