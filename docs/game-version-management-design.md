# 游戏版本集中管理设计

状态：第一阶段实现中  
日期：2026-12-26

## 实施记录

当前工作分支已加入资料片、赛季、补丁、当前版本指针、Raid 赛季归属及 Dungeon 赛季 roster 的 Prisma 模型和迁移。Raid 通过 `raids.season_id` 归属唯一赛季，`raids.wcl_zone_id` 记录 WCL 扫描容器，`raids.introduced_patch_id` 可选记录上线补丁。Dungeon 保留 `game_season_dungeons` 多对多关系。Raid 与 Dungeon 的 patch 生效窗口字段已移除。迁移已应用到本机 `ttz` 数据库。

API 按当前赛季与 Raid `is_active` 返回目录，并提供公开只读的 `GET /raid-progress/game-version`。WCL raid sync 和出勤按 Raid 的赛季归属与 zone 读取。Worker 只同步人工创建的 ACTIVE / COMPLETED 计划，不自动创建或激活团本计划。Wowdata apply 会把运行记录关联到当前补丁。

迁移初始目录按目前讨论的至暗之夜数据预置 Season 1、Season 2 和 `12.0.0`、`12.1.0`、`12.1.5`、`12.1.7`。现有三个团本 roster 通过名字匹配加入 Season 2，每个团本映射 WCL zone `53`。旧进度计划映射到 Season 2 并保留原季名快照。Dungeon 表目前没有记录，因此不会预置地下城池。本机已核对当前指针指向 Season 2 / `12.1.7`，三个 raid 均在 roster 中，六条历史计划均保留。

当前仍由维护者在数据库目录表中维护未来赛季和内容关联。当前版本管理 UI、完整 CRUD API、Season Dungeon 消费入口以及 Wowdata apply 的显式补丁选择仍待后续完成。

## 目标

TTZ 站点需要表达当前魔兽内容周期，并据此决定当前 Raid、Mythic+ 地下城、WCL 进度计划和已导入游戏手册数据。版本切换应由数据库中的一处当前版本配置驱动，不再要求维护者同时改 Raid / Dungeon 文本字段和多份 API / Worker 环境变量。

版本目录承担内容编排职责。它记录资料片、赛季、补丁之间的正式关系，以及每个赛季使用的 Raid 和地下城集合。它不替代 WCL、Blizzard Journal、Map.db2 等外部系统自己的 ID，也不把一次 Wowdata 导入的客户端 build 当作赛季本身。

## 当前实现与问题

### 当前字段

- `raids.expansion`、`raids.season`、`dungeons.expansion`、`dungeons.season` 是 nullable 中文自由文本，没有目录外键，也没有统一标识。
- `RaidProgressPlan.season` 是字符串。它被 Worker 从 `WCL_SEASON` 环境变量写入，用于展示和区分计划语境。
- API 和 Worker 都配置 `WCL_SEASON`、`WCL_SEASON_START_AT`。`WCL_SEASON` 默认值为 `current`，另有 `WCL_RAID_ZONE_ID(S)` 控制 WCL zone 范围。
- `raids.wcl_zone_id` 当前有唯一约束，只能把一个 WCL zone 直接挂到一个 TTZ Raid。WCL 将中期推出的单 Boss Raid 合并进大团本 zone 时，这个一对一关系表达不了实际情况。
- WCL season key、WCL zone ID、Boss 的 WCL DungeonEncounter ID 分别属于 WCL 不同概念空间。
- `GameDataSyncRun.sourceBuild` 和游戏数据行上的 `sourceBuild` 记录 Wowdata 的真实客户端 build 字符串。`GameDataSyncRun.currentDatasetSlot = 1` 表示当前已应用的数据集。
- Wowdata manifest、plan、preflight 和 apply 使用确切 build 输入及 `build-<clientBuild>-zhCN` 目录。这套流程校验的是可追溯的导出数据，不应依赖“当前赛季”文本推算 build。

### 需要收敛的职责

- 哪个 season 当前生效，不应通过某几个 Raid 的 `is_active`、Raid / Dungeon 上的中文文本或服务进程的 env 推断。
- 当前赛季的 Raid roster 和 Mythic+ dungeon pool 应由该 season 的关联记录表达。
- 活跃周期切换不应该覆盖 WCL zone ID、Boss encounter ID、JournalInstance ID、MapID 等外部系统标识。
- 赛季历史进度应继续可读。切换赛季时应新增 / 激活新 season 的计划，不能把旧计划改写成新 season。
- 12.x.y.z 的某一段不能作为 season 的数据库主键，也不宜用字符串解析替代经过审核的赛季关系。版本编号表达补丁线，赛季是独立内容周期实体。即使当前团队约定某个 minor patch 通常开启新赛季，这条关系仍应显式录入。

## 建议的概念模型

### `GameExpansion`

描述资料片。

- `id` 使用稳定内部主键。
- `code` 使用不可变机器标识，例如 `midnight`。
- `name`、`nameEn` 保存显示名。
- `versionMajor` 保存客户端版本主号，例如 `12`，并设置唯一约束。
- `sortOrder` 控制目录排序。

不把中文显示名作为关联键。文案修订不应影响版本引用。

### `GameSeason`

描述资料片内有独立内容周期的赛季。

- 关联 `GameExpansion`。
- 有稳定 `code`，如 `midnight-s1`，以及 `name`、`nameEn`。
- `ordinal` 表示资料片内季序。
- `startsAt`、`endsAt` 为可选真实时间。计划窗口不需要依赖它们时可以为空。
- `wclSeasonKey` 保存传给 WCL API 的 season key。它不等于展示名称，也不默认是数字。
- 可以保存说明和排序信息。

`GameSeason.code` 建议全局唯一。`expansionId + ordinal` 也加唯一约束。未来 WCL 改变 key 时，只需更新外部映射字段，不改内部 season 身份和历史计划。

### `GamePatch`

描述客户端补丁，不负责推断赛季。

- 关联 `GameExpansion`。
- `version` 保存标准化补丁版本，例如 `12.1.5`，并对 expansion 唯一。
- 可以记录 `releasedAt`、备注及来源。
- 可选 `seasonId` 表示该补丁属于或开始某个赛季。是否一个 patch 必须关联一个 season，留给实际版本资料规则决定。

用户界面的 `12.1.7.71586` 可以分开显示为 expansion / patch / build。数据库仍保存显式的 expansion、season、patch 关联，不以显示串做全部数据的主键。

### 客户端 build 与 Wowdata 导入

短期不需要再建一份平行 build 目录表。已导入 build 仍以 `GameDataSyncRun.sourceBuild` 和行上的 `sourceBuild` 为事实来源，因为它们是 manifest 中的确切导出版本。可以在 sync run 增加可空 `gamePatchId`，由计划审核时明确指向 `GamePatch`。这保留精确原始 build，同时能查询当前赛季下使用的游戏资料补丁。

如果之后需要维护 build 发布时间、下载位置、每个 patch 的多个 build 或官方 build 状态，再独立增加 `GameClientBuild`。不要为了满足当前赛季切换先复制一张只存同一 `sourceBuild` 字符串的表。

### `GameVersionState` 单例

用唯一一行保存站点当前版本指针，例如主键固定为 `1`。

- `currentSeasonId` 必填并引用 `GameSeason`。
- `currentPatchId` 可空，引用当前采用的 `GamePatch`。
- `updatedAt`、`updatedBy` 和可选变更备注。

每次赛季更替只需原子更新这一行，并维护该赛季的关联内容清单。API 和 Worker 读取此记录。字段使用可空关系可覆盖 patch 暂未确定的切换窗口。数据库可以用外键保证引用有效，API / 管理操作额外校验 current patch 与 current season 的归属一致。

不在每条 Expansion / Season / Patch 上各自维护 `isCurrent`，避免多个表出现互相矛盾的当前标记。

## 内容可用关系

### Raid 赛季归属

一个 Raid 只属于一个赛季且不会跨赛季返场，因此直接在 `raids` 保存可空 `seasonId`，不需要单独的 `GameSeasonRaid` join table。

- `raids.seasonId` 指定 Raid 唯一归属赛季。
- `raids.wclZoneId` 保存 WCL 扫描容器 ID。多个 Raid 可以共享同一个 WCL zone。
- `raids.introducedPatchId` 可选记录该 Raid 首次上线的补丁，不参与赛季内容筛选。
- `raids.sort` 保持目录顺序，`raids.is_active` 只作为人工隐藏开关。

### `GameSeasonDungeon`

多对多关联一个 season 中的地下城。

- 唯一键为 `(seasonId, dungeonId)`。
- `sortOrder` 控制池内顺序。
- 若不同地下城用途需要同时表达，增加明确的用途枚举，例如 `MYTHIC_PLUS`，或者使用 `isMythicPlus`。不要把“赛季启用”和全局 `dungeons.is_active` 混作一个含义。
- 地下城池只按赛季关系确定，暂不使用补丁生效窗口字段。

## `is_active` 的职责

### Raid 和 Dungeon 的全局状态

保留 `raids.is_active` 作为人工隐藏开关。当前赛季归属由 `raids.seasonId` 与 `GameVersionState.currentSeasonId` 是否匹配决定。Dungeon 是否在当前大秘境池中由 `GameSeasonDungeon` 决定。

确认所有入口切换到赛季关联后，再评估是否删除全局 `is_active`。不要在第一期同时改变软停用、历史页面和赛季切换语义。

### Raid / Dungeon 内容选择

- 当前活动创建、团本进度、新赛季目录和 Mythic+ 池的默认选择，都查询 `GameVersionState.currentSeason` 下的 join rows。
- 维护后台可查看历史 season 的完整目录，并可以为将来 season 预先配置内容。
- Raid 的 `wclZoneId` 仍可空；没有独立 WCL 分类的 Raid 可属于当前 season，但不会自动拥有独立 WCL progress ingestion。

## WCL 进度与出勤

### 数据源

- 用 `GameSeason.wclSeasonKey` 替换 `WCL_SEASON`。
- 用 WCL season / season-Raid 配置存储 `WCL_SEASON_START_AT` 的日期语义。若一个 WCL season 对所有 zone 共用起始时间，放在 `GameSeason.startsAt`；如果每个 zone 的历史拉取起点不同，放在单独 WCL zone mapping 配置中。
- WCL scan zone 存在 `raids.wclZoneId`。一个 WCL zone 可以对应多个 Raid。Worker 每个 zone 只拉取一次，再由每个手动建立的 Raid 计划按 Boss WCL encounter ID 接收对应 fights。
- 一个 WCL zone 内出现的 Boss 可以分属多个 TTZ Raid，zone 是采集范围，Raid 自身的 `seasonId` 决定其本地赛季归属。
- 自动同步只为 current season 创建 / 激活进度计划。`RaidProgressPlan` 用 `seasonId` 外键取代自由文本 `season`，历史计划指向旧 season。
- WCL zone `53` 是 WCL 扫描容器 ID。它不等于 Raid 的 MapID、JournalInstance ID 或 season ID。
- Boss encounter 仍按全局 WCL `bosses.wcl_id` 精确匹配；Raid 的 `journalInstanceId`、Boss 的 `journalEncounterId` 仍是 Blizzard Journal 关系。

### 计划生命周期

建议让计划唯一约束成为 `(raidId, difficulty, seasonId)`。自动同步不应在全局当前 season 改动时把历史 season 计划直接覆盖为新 season。第一次部署目录时，应为 current season + 已配置且有 WCL zone 的 Raid 创建计划；之后按当前 season 的状态维护。

手动保存进度计划时，season 来自当前版本状态，不在请求体里接受任意 season 文本。历史查询继续显示该计划关联的 season name/code。

Guild WCL 出勤使用 `plan.season.wclSeasonKey` 及关联 Raid / Boss roster，而不依赖进程环境变量。Guild tag、region、guild ID 仍属站点 WCL 连接配置，不属于游戏版本目录。

## API 与客户端职责

- 增加只读 current-version endpoint，返回 expansion、season、patch、当前已应用 Wowdata build 和当前 season 的 Raid / Dungeon roster。
- Raid catalog 查询匹配当前 season 的 `raids.seasonId`，并保留 `raids.is_active = 1` 的人工隐藏过滤。
- Mythic+ 地下城列表使用 `GameSeasonDungeon`，并保留可配置排序。
- 版本维护入口负责新增未来 season / patch，编辑多语言名称，配置 Raid / Dungeon membership，设置 WCL key / start date，以及切换 current season / patch。
- 切换 current season 在数据库事务中更新 current pointer，并保留所有旧 season、计划和导入数据。
- 客户端显示名来自目录表；表之间仅使用内部主键 / 稳定 code。

## 建议的运营更新流程

1. 维护者预先建立 expansion、season 和 patch 目录条目。
2. 配置该 season 的 Raid / Dungeon roster、顺序、WCL key、WCL scan zone 到多个 Raid 的映射与起始时间。
3. 用 `wowdata:manifest`、`preflight`、`plan` 审核目标 client build。输入仍为精确 build，不输入 season 名称。
4. Apply 后将 `GameDataSyncRun.sourceBuild` 关联到人工确认的 patch，当前 dataset slot 继续代表当前已应用 Journal / Spell 数据。
5. 审核 WCL zone 和 Boss encounter 对应，创建新 season 的 WCL 计划。
6. 最后通过单次事务把 `GameVersionState` 指针切到目标 season / patch。
7. 观察 Raid / Dungeon roster、WCL 首次同步和手册版本；问题时可以将当前指针切回旧 season，不必撤销旧计划或旧数据。

## 分阶段实施建议

### 第一阶段：规范化数据模型

- 新建 expansion、season、patch、current version state 和 season-content join tables。
- 为历史中文 `raids.expansion / season`、`dungeons.expansion / season` 建立人工审核的数据迁移映射。
- 为现存 progress plans 根据已有 `season` 文本和创建时期映射到 season。将 `current` 这类 WCL 特殊 key 与中文显示名拆开。
- 迁移完成后短期保留旧文本列供回滚核对，再单独删除。

### 第二阶段：读路径切换

- Raid / Dungeon catalog、活动创建、站位编辑器、策略管理和 Mythic+ 入口查询 current season join table。
- 进度计划 API、Worker 自动建计划、WCL attendance 读取数据库内 WCL 配置。
- 添加赛季 Raid / Dungeon 归属和缺失 WCL mapping 的管理诊断页。

### 第三阶段：去除旧配置

- 移除 `raids.expansion`、`raids.season`、`dungeons.expansion`、`dungeons.season` 的运行时依赖。
- 验证 API / Worker / deployment 使用的 env 后，删除 `WCL_SEASON`、`WCL_SEASON_START_AT`；再评估 zone ID 是否也迁入数据库。
- 运行一整个赛季切换的预演和回滚演练。

## 初始数据策略

- 扩展名和赛季显示文案必须作为可编辑数据录入，避免代码中用 `12.1` 等号段推断 season。
- `12.1.5` 之类的 patch 可显式关联到对应 season，并为单独晚加入的 Raid 标注首次可用 patch。
- `12.1.7.71586` 的完整 build 字符串记录到当前数据集导入来源；其 patch 归属通过显式 `GamePatch` 关系确定。
- 具体 season code、WCL season key、开服时间和 Mythic+ dungeon roster 应按站点实际维护的数据审核后录入，不应从名称或版本字符串自动猜测。

## 尚待实施时确认的边界

- 一个 WCL season key 是否可能覆盖多个站点 GameSeason。
- WCL zone 列表是否按当前 season 完整提供，还是有需要手工补录的特殊 Raid。
- Dungeon 的 Mythic+ rotation 是否只按 season 生效，或需要 patch 级生效区间。
- 各客户端 build 对应 patch 是否必须在 Wowdata plan apply 时填写。建议第一版允许空值并在当前版本上线检查中提示。
