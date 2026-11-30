# TTZ 项目结构整体评审

> 评审日期：2026-11-30
> 状态：供团队评审；本文只记录候选优化，不代表已经批准或开始实施。
> 范围：`ttz-server` 后端 monorepo、同级 `ttz` 前端/小程序仓库，以及两边的 `@ttz/contracts`。

## 结论

**目前的顶层拆分合理，不建议再做一次全仓目录重排。** 后端已经按 API、Worker 和共享 packages 分层；业务也按 Nest module 划分。活动与公告模块已验证按职责分区的结构，其他小模块继续保持简单即可。

仍有几项值得评审，按潜在收益排序：

1. **确定前后端 `@ttz/contracts` 的单一事实来源或同步机制**；
2. **移除成员、公开设置、WCL 报告业务 Controller 的 Prisma 依赖**；
3. **将 Swagger 从活动/公告扩展至其他对外 API，并统一 schema 生成方式**；
4. **评估 `ActivitiesService` 与 `RaidProgressService` 的用例拆分边界**；
5. **在前述边界稳定后，考虑架构规则检查及显式数据库依赖声明**。

这些属于按风险递增的结构改进，不需要一次性完成。第 1、2 项的收益较明确；第 4、5 项应先做设计/试点，不应为了减少行数而机械拆分。

## 当前结构中已经做得合理的部分

- 后端 `apps/api`、`apps/worker` 与 `packages/config`、`contracts`、`database`、`warcraft-logs` 的职责总体清楚；Worker 与 HTTP API 分开运行是有意义的边界。
- API 已按 `activities`、`auth`、`members`、`raid-progress` 等业务域拆模块，根目录没有按技术层把所有 Controller/Service 聚在一起。
- `activities/` 与 `announcements/` 已采用模块内职责目录，复杂模块的测试归入 `__tests__/`；其他文件少、职责单一的模块没有被强制建立空的 `controller/`、`service/` 目录。
- `attendance` 已通过 `AttendanceService` 承载业务数据访问；`auth` 中也有独立 Service 和 Guard。可以沿用这些现有边界，无需重新设计全新架构模式。
- 前端路由以 Next.js app 路由/页面功能组织；没有证据表明它需要做同等级别的目录重构。此轮前端相关的结构问题主要是 contracts 的跨仓库同步。

## 值得评审的候选项

### 1. 前后端 contracts 存在两份独立事实来源

当前两个仓库都包含一份 `packages/contracts/src/index.ts`：

- 前端：`C:\projects\ttz\packages\contracts\src\index.ts`
- 后端：`C:\projects\ttz-server\packages\contracts\src\index.ts`

它们不是完全相同的副本，既有两端专属 schema，也有相同业务 schema 的字段/验证差异。例如当前 `rosterEntrySchema` 在两仓的专精/职责字段要求不同，活动创建与 WCL 配置 schema 也存在规则差异。部分差异可能是有意的，但目前仅从文件位置无法区分“有意分化”和“同步遗漏”。这会让前端测试与后端运行时校验有潜在漂移风险。

**建议团队先决定契约所有权，不宜直接覆盖同步：**

1. 把接口中由双方共同消费的 request/response contracts 明确标为“共享契约”；前端页面状态、服务端内部 worker 输入等可继续作为仓库本地 schema。
2. 评估将共享部分提取为单独、带版本的 `@ttz/contracts` 包，让前后端按版本消费。这样边界清楚，但会增加包发布、版本升级和本地开发流程。
3. 若现阶段不具备独立发包条件，至少为明确的共享 schema 增加自动化 parity 测试/生成快照，并在 PR 中显式审查 schema 变更；不要对两份完整 `index.ts` 做逐字节相等检查，因为其中已有合理的端侧专属内容。

**评审问题：**团队愿意增加一个可独立版本化的 contracts 包吗？还是先采用“标记共享区域 + CI parity 检查”？

### 2. 仍有业务 Controller 直接依赖 Prisma

本次审计中，公告与活动 Controller 已经委托 Service；仍发现以下业务 Controller 注入 `PrismaService`：

- `apps/api/src/members/members.controller.ts`：约 408 行，涵盖用户/成员查询、角色流程和身份组相关操作；已有 `CharactersService`，但 Controller 仍直查/直写其他数据。
- `apps/api/src/public/public.controller.ts`：公开设置读取、WCL 进度读取和管理设置写入位于同一文件/多个 Controller 中，并直接访问 Prisma。
- `apps/api/src/warcraft-logs/warcraft-logs.controller.ts`：WCL 报告注册、活动授权、报告查询/映射和队列触发存在直接数据访问；已有 WCL queue/binding services，可继续抽出报告用例服务。
- `apps/api/src/health.controller.ts`：数据库健康探针可以保留为基础设施例外，不必为了形式化消除 Prisma 依赖而额外造复杂层。

推荐顺序是先处理 `members` 和 WCL 报告这些带业务授权/事务的数据访问，再处理站点设置。Controller 留下路由、Zod pipe、用户提取、调用 Service 与返回值即可。Repository 不应按 Prisma 每张表机械创建；仅在复杂查询或持久化边界确实需要时再引入。

`public.controller.ts` 同时包含公开读取 Controller 与管理员写入 Controller，是一个低风险的文件职责拆分点；它可以和 Service 抽取同一轮完成，但无需为每个 Controller 都建立独立模块。

### 3. Swagger 覆盖与 schema 来源还未全局一致

`/api/docs` 和 OpenAPI 生成已经存在；目前活动、公告完成了接口级描述，其他主要 Controller（认证、成员、公开设置、出勤、团本进度、WCL）仍需补齐。这是对外可测试性缺口，不是缺少 Swagger 依赖或入口。

同时有两种 OpenAPI schema 描述方式：公告模块使用 Swagger DTO class；活动模块复用 contracts 的 Zod schema 转 OpenAPI。前者适用于需要额外文档说明的 class DTO，但如果再复制字段定义，就需要维护 class 与 Zod 两份结构。建议以 **contracts/Zod 为验证与响应事实来源，Swagger 生成/引用同一 schema** 为优先模式；只有 Zod 无法表达的文档信息才额外添加 Swagger metadata。

可按 Controller 分批覆盖，并为每个模块添加 OpenAPI 生成测试，重点验证认证 scheme、日期和 ID 格式、nullable/枚举、全局 `{ data, requestId }` envelope 与错误 envelope。无需一次性为所有私有或内部操作写冗长描述。

### 4. 两个大 Service 值得做用例边界评审，但不要立即大拆

当前 `ActivitiesService` 约 1,621 行，`RaidProgressService` 约 1,413 行。行数本身不是拆分的充分理由，但它们各自同时处理多个用例、Prisma 查询、事务、序列化和权限决策，长期修改容易互相影响。

建议先画出方法/事务边界，再决定是否拆：

- `ActivitiesService` 可评估活动查询/详情、生命周期和报名、名单/团队布局、快照锁定等边界；跨表原子操作仍应留在一个明确的应用用例/事务中。
- `RaidProgressService` 可区分 WCL 进度计算/同步、战术预设、活动快照/战术编辑等不同业务用例；如果多个用例共享重要的事务或授权规则，先抽纯领域 helper，不要把事务拆散。
- 保留 `ActivitiesModule` / `RaidProgressModule` 作为业务模块边界，不按每个 endpoint 创建一个 Service。

建议将拆分作为独立提案，配套现有竞争、版本、隐私、锁定及 WCL 同步测试；先拆一组内聚用例观察导入与测试复杂度，再继续。

### 5. 数据库全局模块与架构规则检查：低优先级

`DatabaseModule` 当前标记为 `@Global()`，因此所有模块可隐式注入 Prisma。它降低了模块 wiring 成本，也让数据库依赖图不够显式。当前直接 Prisma 的 Controller 收敛后，再评估是否改成每个需要数据库的业务模块显式 `imports: [DatabaseModule]`。

若团队希望长期保证 Controller 不再直接注入 Prisma，可以加一个轻量架构测试或 Biome/ESLint import boundary，允许健康检查等明确例外。这个门禁应跟随 Service 边界落地，否则只会把现有代码变成豁免清单。

## 不建议作为当前重构目标的事项

- 不要求 `attendance`、`auth`、`common` 等小模块为了目录对称而创建 Role-Folder 空目录。
- 不要求移除 `.controller.ts` / `.service.ts` 后缀；当前它们有搜索与角色辨识价值。
- 不为所有方法统一堆满 TSDoc 标签。继续遵循既定约定：复杂 Service 规则使用 `@param`、`@returns`、`@throws`、`@remarks`，简单转发和显然的 helper 保持简洁。
- 不为了 Repository 模式给每个 Prisma model 包一层薄代理。
- 不在本轮顺带更改业务状态机、数据库 schema 或 API 字段语义。

## 建议的评审/实施顺序

1. 先确认 contracts 所有权与同步策略（跨仓库影响最大）。
2. 以 `members` 或 WCL 报告模块做一次 Controller → Service 试点，补齐对应 Swagger 和 Service 测试。
3. 按用户调用优先级分批补全主要 API 的 OpenAPI，不必等待所有 Controller 重构结束。
4. 对 `ActivitiesService` / `RaidProgressService` 提交独立的用例拆分设计，再决定要不要改代码。
5. 最后再考虑取消 `DatabaseModule @Global()` 与添加架构门禁。

**本次评审没有执行上述重构；这里只列出有证据、可讨论的候选项。**
