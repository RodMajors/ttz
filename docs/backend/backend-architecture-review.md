# TTZ 项目结构整体评审与实施状态

> 更新日期：2026-11-30
> 范围：统一 monorepo 中的 Web、小程序、NestJS API、Worker 与共享 packages。

## 当前结论

**顶层 workspace 与业务模块拆分已经合理，不建议再做一次全仓目录重排。** 复杂模块按职责组织，小模块保持简单；后续改进应围绕依赖边界、接口可读性和具体用例，不以目录对称或减少行数为目标。

前后端现已在同一个 pnpm/Turborepo 仓库中，`@ttz/contracts` 是唯一共享 Zod schema/DTO 来源。API、Worker 依赖的数据库、配置与 WCL packages 也已加入 workspace。后端后续修改只在本仓库进行；旧 `ttz-server` 仓库保留为历史备份，不再作为开发入口。

## 已实施的结构约束

- 按业务域组织 API：`activities`、`members`、`public`、`raid-progress`、`warcraft-logs` 等；大模块按需划分 `controller/`、`service/`、`dto/` 和 `__tests__/`。
- `members`、`public`、`warcraft-logs` 的业务 Controller 已将数据库访问、授权查询、事务和序列化委托给 Service。Controller 只保留 HTTP 参数绑定/校验、身份提取和应用服务调用。
- `health.controller.ts` 是唯一保留直接注入 Prisma 的 Controller：它是数据库连通性探针，不承载业务数据访问或授权决策。
- `DatabaseModule` 已不再是 `@Global()`；实际依赖 Prisma 的 Nest 模块显式导入该模块，依赖图可以从模块声明中追踪。
- `common/openapi.ts` 统一提供 Zod→OpenAPI 转换、成功 envelope 和错误 envelope；活动、公告、成员、站点设置、出勤、WCL 与团本/战术接口均有中文摘要和主要输入说明。
- 架构测试保护“业务 Controller 不依赖 Prisma”边界；OpenAPI 测试检查主要 API 分组的路由摘要、认证和请求/响应模型。
- 环境变量按 Web、API、Worker、数据库职责拆分；`DATABASE_URL` 只由 `packages/database/.env` 管理，API/Worker 启动时读取该文件。

## 有意保留的设计

### 大型 Service 不按行数直接切割

`ActivitiesService` 与 `RaidProgressService` 仍是较大的应用服务。当前它们分别承载相互关联的活动状态/报名/名单快照事务，以及进度同步/战术版本/活动快照操作。行数是进一步评审的信号，不是拆分本身的理由。

若后续需要拆分，应先按真实用例画出依赖和事务边界，优先把内聚的一组用例抽成专门的应用服务；同一业务操作的事务和并发检查必须保持原子性。需要配套保留活动报名竞争、锁名单、战术快照版本和 WCL 同步测试。当前没有证据证明再抽一层薄 Repository 或按每个 endpoint 建 Service 会带来收益，因此暂不实施。

### Controller 命名与小模块目录

- 保留 `.controller.ts` / `.service.ts` 后缀，方便搜索和识别 Nest 角色。
- 小模块不为了形式统一而建立空的职责目录；仅在文件数量或职责复杂度确实需要时再分层。
- 不为每张 Prisma 表建立薄 Repository；Service 直接依赖 Prisma 是当前合适的持久化边界。

### TSDoc 与 Swagger 分工

- HTTP 行为、认证、输入、响应和错误优先记录在 Swagger；Zod contracts 继续作为运行时验证和共享契约的事实来源。
- TSDoc 使用中文，优先解释状态机、授权、事务、并发、隐私及非显然算法；公开 Service 方法按需要补充有信息量的 `@param`、`@returns`、`@throws`、`@remarks`。
- 简单转发和显然 helper 不堆模板注释；不使用逐方法 `@date` / `@author`，由 Git 历史记录变更来源。

## 仍可逐步完善的事项

1. **Swagger 的响应模型细化**：已有接口摘要、认证、主要请求体和公共 response schema；后续可继续为成员管理、出勤、WCL 和战术端点补齐精确响应 Zod schema，而不是用臃肿的通用对象替代真实契约。
2. **较大 Service 的用例拆分设计**：独立评估 `ActivitiesService` 与 `RaidProgressService` 的候选边界；无明确事务/变更隔离收益时维持现状。
3. **Contracts 持续治理**：共享 schema 已在同一仓库、同一 workspace 消除跨仓分叉。可为关键响应 schema 增加前后端 parse 测试和 API 示例；无需再引入单独 Git 仓库或重复 parity copy。
4. **OpenAPI 导入回归**：持续在测试中检查会话 Cookie/Bearer、日期格式、nullable、ID 字符串和 `{ data, requestId }` / error envelope；面向 APIFOX 的完整导入验收可与接口开发同步进行。

## 验收命令

```bash
pnpm db:generate
pnpm typecheck
pnpm check
pnpm test
pnpm build
```

目前架构调整以小批次提交；不改变与结构重构无关的业务语义或数据库 schema。
