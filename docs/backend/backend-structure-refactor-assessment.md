# NestJS 后端结构重构评估与建议

> 状态：分阶段实施中。
> 检查范围：`apps/api/src`、`apps/api` 配置、`packages/contracts` 与仓库 README。
> 目标：评估是否需要从模块内平铺改为按职责分区，并梳理 Swagger、注释、数据访问边界和类型设计。

> 最新实施进度：monorepo 已统一；members、public、WCL 报告 Controller 已解耦 Prisma；DatabaseModule 已改为显式导入；共享 OpenAPI helper 和主要 API 文档已补齐。历史评估中与当前状态不一致的段落以本文末尾“实施状态更新”为准。

## 结论摘要

**有必要进行渐进式重构，但不建议先做一次全仓目录搬迁。** 当前问题不只是目录平铺：部分 Controller 同时承担 Prisma 查询、事务、业务规则和响应序列化；Swagger 虽已在应用启动时启用，但大部分接口缺少接口级描述；部分查询结果类型被手写成较长的结构字面量。

建议采用“**按业务模块组织，模块内按职责分区**”的方式。模块小则保持简单，模块复杂再引入 `controller/`、`service/`、`dto/`、`__tests__/` 等目录，不要求每个模块都建立空目录。先以 `announcements` 为试点验证边界与约定，再迁移 `activities` 等大模块。测试目录、文件命名都属于可读性优化，不应和业务行为迁移混在同一个大改动中。

| 主题                   | 评估                                                                                                            | 建议                                                                                   |
| ---------------------- | --------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------- |
| 模块文件平铺           | `activities/` 当前有 13 个测试文件，另有 Controller、Service、领域逻辑和常量                                    | 大模块按职责分区；小模块不强制分层                                                     |
| Controller 依赖 Prisma | 公告与活动已完成 Controller → Service；成员、公开设置、WCL 报告仍有业务 Controller 依赖 Prisma，健康检查属于探针例外 | 按业务模块逐步解耦其余 Controller；健康检查可保留轻量探针例外 |
| Swagger                | `main.ts` 已在非生产环境挂载 `/api/docs`；活动和公告已添加接口级文档，其余主要模块尚未覆盖 | 继续补齐成员、认证、团本进度、出勤和 WCL 接口，并验证 OpenAPI/APIFOX |
| DTO / VO / Query 类型  | `@ttz/contracts` 已是 Zod schema 与输入类型的共享来源，但没有统一的响应契约体系                                 | 输入继续从 schema 派生；HTTP 响应契约逐步补齐；Prisma payload 仅作内部查询类型         |
| 注释                   | 尚无统一 TSDoc 约定                                                                                             | 为公共 API、复杂规则和非显然边界写中文 TSDoc，不给每个显然的 getter/转发方法加模板注释 |
| 权限与状态常量         | 公告 Controller 内有权限阈值重复判断和领域状态映射；活动模块已有 `activity.constants.ts` 先例                   | 提取有业务含义的策略和领域常量；优先语义化 helper/guard，不散落数值字面量              |

## 1. 目录组织：按业务模块为主，职责目录按需引入

NestJS 的常见组织首先是**按 feature/module 划分**，在模块内放 Controller、Service、DTO、Entity 等相关文件。你的 Role-Folder 思路适合当前已经长大的模块，但“全局每个模块强制同一套空目录”并不是目标本身。建议结构如下：

```text
activities/
├── controller/
│   └── activities.controller.ts
├── service/
│   ├── activities.service.ts
│   ├── signup-policy.ts
│   └── activity-lifecycle.ts
├── dto/                         # 仅当模块级 HTTP DTO 足够多时建立
├── __tests__/
│   ├── activity-create.test.ts
│   └── ...
├── activity.constants.ts
└── activities.module.ts
```

也可以采用 `controllers/`、`services/` 复数命名；关键是全仓统一。建议使用单数角色目录（`controller/`、`service/`），与当前模块单一入口职责相符。测试放入 `__tests__/` 能让生产文件列表更清爽；不过测试与被测纯领域函数相邻也有可发现性优势。此处应按模块统一，Vitest 当前按 `*.test.ts` 扫描，目录迁移不会要求改变测试运行方式。

### 是否移除 `.controller` / `.service` 文件后缀？

**建议保留。** `controller/activities.controller.ts` 看起来有少量冗余，但目录只表达大类，文件后缀还能表达精确 Nest 角色，便于全局搜索、IDE 标签和搬迁过程中辨认；也符合大量 NestJS 项目的惯用命名。`controller.ts` 只有在目录里严格一文件且团队明确偏好时才有轻微优势，收益不足以抵消全仓改名和 Git 历史噪音。Service 同理。

## 2. TSDoc 与 Swagger：分别解决代码理解和 HTTP 契约

当前 API 已在 `main.ts` 配置 `DocumentBuilder` 和 `SwaggerModule.setup("api/docs", ...)`，依赖 `@nestjs/swagger` 也已存在，所以并非“没有 Swagger”；实际缺口是**接口没有足够的装饰器元数据，生成的文档不够可用**。仅添加 `@ApiOperation` 仍不足以交给测试人员：还需说明认证方式、路径/查询参数、请求体字段、成功响应结构、枚举/可空字段及常见错误。

建议 Controller 方法按需添加：

- `@ApiTags()`：模块/资源分组；
- `@ApiOperation({ summary, description })`：简洁中文说明行为及限制；
- `@ApiBearerAuth()` 或项目实际 Cookie/session 安全方案的 OpenAPI security 配置；不可为了文档虚构 Bearer token；
- `@ApiParam()`、`@ApiQuery()`、`@ApiBody()`：路径、筛选与请求结构；
- `@ApiOkResponse()` / `@ApiCreatedResponse()` 等：成功响应模型；
- `@ApiBadRequestResponse()`、`@ApiUnauthorizedResponse()`、`@ApiForbiddenResponse()`、`@ApiNotFoundResponse()` 等：按接口真实行为列出错误。

仓库使用 Zod pipe 且共享契约在 `@ttz/contracts`，Swagger 不会仅凭 TypeScript 的 `z.infer` 自动得到运行时 schema。可以先采用具名 DTO class + Swagger 属性装饰器描述 OpenAPI，同时通过测试确保 DTO/schema 对齐；也可以评估一个与当前 Zod 版本兼容的 Zod→OpenAPI 路径，减少重复定义。**不要为了 Swagger 再建立第二套长期漂移的请求验证规则。** 最终要输出并检查 OpenAPI JSON，确认日期格式、nullable、枚举、认证和错误 envelope 与实际 API 一致，并记录 APIFOX 导入方式。

TSDoc 建议中文，但不宜变成“所有函数都写一句废话”的全量注释任务。优先解释：模块/Service 的职责，公开方法的前置条件与副作用，状态机/权限/并发/事务规则，非显然算法，以及 DTO 的字段语义。简单的参数转发和名称已足够清楚的私有 helper 不必重复代码本身。HTTP 接口行为用 Swagger 承载，领域代码的设计约束用 TSDoc 承载。

### 本项目 TSDoc 写作约定

- 每段以一句准确摘要开头；有业务边界时再补充正文和标签，不强求每个方法使用完整模板。
- 公开 Service 方法遇到语义不明显的输入时写 `@param`；返回值有筛选、脱敏、事务、副作用等约定时写 `@returns`；会抛出对调用方有意义的业务异常时写 `@throws`；状态机、并发、事务、隐私策略等较长说明放在 `@remarks`。
- 参数名和类型已清楚、返回值就是明显的 `void`/简单结果时，可以省略对应标签；不可写“返回结果”这类没有新增信息的描述。
- Controller 的接口概述、请求字段、认证和 HTTP 错误优先在 Swagger 描述；TSDoc 可以说明其适配职责，但不复制 Swagger 内容。
- **不在每个方法上写 `@date` / `@author`。** 时间和变更作者由 Git 历史维护；只有某个模块确实需要稳定维护责任人时，才在模块级维护者文档中说明。

推荐示例：

```ts
/** 批量确认待确认报名；替补和拒绝状态不受影响。
 *
 * @param id 活动主键。
 * @param user 当前负责人或管理员。
 * @returns 实际确认的报名数量。
 * @throws ConflictException 名单不可编辑或活动版本已被其他请求修改。
 * @remarks 状态更新与活动版本递增在同一事务中完成。
 */
```

## 3. Controller 与 Prisma：业务数据访问应移入 Service

理想职责是：Controller 负责 HTTP 路由、参数绑定/校验、认证用户提取、调用应用服务和确定 HTTP 结果；Service/use-case 负责业务规则、授权决策、数据库访问、事务与领域结果构造。Nest 并不禁止 Controller 注入 Prisma，但在本项目中直接访问 Prisma 已造成边界与测试问题。

当前检查发现直接注入 `PrismaService` 的 Controller 有：

- `announcements.controller.ts`：列表可见性筛选、创建/更新、身份组校验及事务；这是明确的业务逻辑，应迁入 `AnnouncementsService`。
- `members.controller.ts`：除调用 `CharactersService` 外仍承担多处 Prisma 数据读写及序列化，适合逐步抽出 `MembersService`/用例。
- `public.controller.ts`：公开读取与管理员设置写入都直接访问 Prisma，应由对应服务承担。
- `warcraft-logs.controller.ts`：报告查询、关联活动权限判断及数据写入逻辑直接访问 Prisma，应迁到 WCL 报告应用服务。
- `health.controller.ts`：数据库连通性探针可以作为有意的基础设施例外；若需要统一边界，可注入 `DatabaseHealthService`，无需为了形式化抽象而过度设计。

不要把所有 `PrismaService` 都理解为架构错误：Service 本来就可以依赖 Prisma；Repository 层只有在查询复杂/复用、需要隔离持久化细节或项目明确采用该抽象时再引入，不需要为每张表都包一层 Repository。单体 Nest 模块中 `Service → PrismaService` 是务实且常见的边界。

控制器测试应验证 HTTP 参数校验和“调用了哪个用例/返回什么”；数据库查询条件、事务、权限筛选和竞争行为应在 Service 测试中覆盖。公告模块已按此边界迁移，其余直接依赖 Prisma 的业务 Controller 也应逐步调整。

## 4. DTO、查询类型、Prisma payload 与响应 VO

“不要在函数签名中嵌入 13 行对象字面量”这个判断是对的，但 Prisma `GetPayload` 和 API DTO/VO 解决的不是同一个问题：

1. **输入 DTO / Query**：描述并校验外部输入。当前 `@ttz/contracts` 中的 Zod schema 和 `z.infer` 是适合 monorepo 共享的事实来源；Nest Controller 可继续使用 Zod pipe，不必为了 Nest 名称改成 class-validator。
2. **Prisma payload 类型**：描述某个具体 `select`/`include` 查询返回的数据库形状，适合 Service 与 serializer 的内部参数。可提取 include 常量并派生具名类型，例如：

   ```ts
   const announcementInclude = {
     groups: { select: { groupId: true } },
   } satisfies Prisma.AnnouncementInclude;

   type AnnouncementWithGroups = Prisma.AnnouncementGetPayload<{
     include: typeof announcementInclude;
   }>;
   ```

   然后 `serializeAnnouncement(row: AnnouncementWithGroups, ...)` 明确依赖它。若查询使用 `select`，用 `GetPayload<{ select: typeof ... }>`；也可用 `Prisma.validator`（注意 Prisma 版本 API）。不要直接对一个臃肿 `include` 查询随意声称它是另一种 payload。

3. **输出 DTO / VO**：描述 API 真正返回给调用方的结构与语义，不应等同于数据库实体。建议在 `@ttz/contracts` 为跨前端使用的接口响应逐步定义 Zod response schema/type；本地内部端点可先放模块的 `dto/`。BigInt 转字符串、数据库整数枚举映射、权限裁剪、日期序列化都属于显式映射层。

不需要在每个地方生硬地区分叫 `Query`、`DTO`、`VO` 的文件。按用途取名：`ListActivitiesQuery`、`CreateActivityDto`、`ActivityDetailResponse`、`AnnouncementWithGroups`。目前 `Parameters<typeof ActivitiesService[...]>` 能避免重复一份类型，但 Controller 与 Service 由方法签名隐式耦合；输入 schema 对外稳定时，优先引用具名 contract type。`serializeAnnouncement` 的内联类型则应改为上面的具名 payload type 或等价具名结构。

## 5. 权限策略与领域常量

公告列表中的 `user.privilege >= 1` 在同一个 Controller 方法既控制 where 条件又控制序列化，是 Controller 同时理解策略与数据规则的例子。应迁入 Service，表达成 `canManageAnnouncements(user)`、`buildAnnouncementVisibilityWhere(user, now)` 等具名纯函数/策略；“管理员”最好复用统一权限语义或 guard，而不是在多个模块散落数字 `1`。如果业务确实由 privilege 等级驱动，可在权限模块定义 `PrivilegeLevel`/语义常量，并避免重复阈值。不要只改成 `private readonly MANAGE_PRIVILEGE = 1` 就认为分层问题已解决。

`statusCode` / `statusName` 描述公告领域与持久化映射，不应停留在 Controller。建议试点中归入 `announcements.constants.ts` 或 `announcement-status.ts`，Service 和 serializer 共享。对外状态若已由 contracts 定义，则可用单一映射避免两处枚举定义。活动模块已有 `activity.constants.ts`，可作为统一命名与职责的参考；不要仅为少数常量建立过深目录。

## 6. 建议实施顺序与验收

### 阶段 A：约定与试点（announcements）

1. 建立模块内 `controller/`、`service/`、`__tests__/`（以及按需的 `dto/`），将数据访问、组校验、可见性规则和事务由 Controller 移入 `AnnouncementsService`。
2. 抽取公告状态映射和具名 Prisma payload 类型；响应序列化保持清晰、可测试。
3. 补充中文 Swagger 描述与认证/请求/响应/错误模型；确认 `/api/docs` OpenAPI JSON 可成功生成且可导入 APIFOX。
4. 为该模块关键公开方法和业务规则添加中文 TSDoc；验证 Controller 不再依赖 Prisma。
5. 跑对应单测、全量 `pnpm typecheck`、`pnpm test`、`pnpm build`，对比重构前后的 API 行为。

### 阶段 B：复杂模块按收益迁移

优先评估 `activities/`（当前 13 个测试文件、最大业务面）、`members/`、`raid-progress/`、`warcraft-logs/`。先移动文件与修正导入，单个模块一个提交；随后按业务边界拆 Service、补 Swagger 与 contracts，不要把纯目录搬迁和行为改变捆成一次不可审查的提交。

### 阶段 C：全局一致性

- 对剩余 Controller 做 Prisma 依赖审计，并记录有意保留的基础设施例外。
- 完成主要 endpoint 的 OpenAPI 覆盖率和 APIFOX 导入检查。
- 对关键公开 contract 增加 response schema 和示例；记录错误 envelope 与认证方式。
- 统一目录、文件名、TSDoc 与测试命名约定，并更新 README 的目录说明。

**验收标准**：业务 Controller 不直连 Prisma；Controller 不包含事务和重复领域权限策略；Swagger 对前端/测试同学可用；输入验证与 contracts 不分叉；查询 payload 类型可追溯至 Prisma 查询；重构前后 endpoint、状态码、响应 envelope 与行为一致；Husky、类型检查、测试和构建通过。

## 总体建议

你的方向是正确的：精简 Controller、把领域策略和常量移出 HTTP 层、用具名类型替代长内联对象、提高 Swagger 的可读性，都有明确维护价值。需要避免的两个极端是：**全仓所有小模块都为了统一而建多层目录**，以及**为满足 Swagger/TSDoc 形式而重复维护两套类型或给每个函数添加无意义注释**。用公告模块试点定规矩，再以业务模块为单位渐进迁移，风险和审查成本最低。

## 实施进度

- **announcements 试点：已完成并提交**。`bbf4fb2` 将公告数据访问与业务规则移入 Service，补充模块分区、领域常量、Prisma 查询 payload、Swagger 和 Service/Controller/OpenAPI 测试。
- **activities 结构与 API 契约：已完成并提交**。`bbf4fb2` 完成职责目录归拢；`91d387a` 集中活动响应契约并移除 Controller 中手写的响应 schema；Web 调用方和对应 contracts 在 `dd079cd` 同步更新。
- **后端全景评审：进行中**。其余模块的边界与候选重构见独立架构评审文档；不会要求所有小模块强制采用同一目录模板。
- **成员、公开设置、WCL 报告 Controller 解耦：已完成首轮**。业务数据库访问、事务与响应序列化已移入相应 Service；健康检查仍作为基础设施探针直接访问 Prisma。
- **DatabaseModule 显式依赖：已完成首轮**。移除全局模块，Nest 业务模块显式导入数据库模块。
- **Swagger 覆盖：已完成主要路由首轮**。新增公共 OpenAPI helper、各模块的中文接口摘要/输入说明和 API OpenAPI 覆盖测试；响应模型细化可随 contracts 补全继续迭代。
- **大型 Service 拆分：暂缓**。`ActivitiesService` 与 `RaidProgressService` 的行数提示需要单独评估事务与用例边界，本轮未机械拆分。

## 实施状态更新（2026-11-30）

- **Contracts 单一事实来源：完成。** Web、小程序、API、Worker 共用根目录 `packages/contracts`，不再维护两份仓库副本。
- **Controller → Service：完成首轮。** `MembersController`、`PublicController`、`SiteSettingsController` 和 `WarcraftLogsController` 已将业务数据访问/事务委托给 Service；仅健康探针保留 Prisma 依赖。
- **数据库依赖图：完成首轮。** 移除 `DatabaseModule @Global()`，业务模块显式导入数据库模块；新增架构测试防止业务 Controller 重新依赖 Prisma。
- **Swagger：主要路由已覆盖。** 成员、公开站点、站点设置、出勤、WCL、团本/战术增加中文接口摘要、主要参数与请求体、认证和公共错误 envelope；新增 OpenAPI 覆盖测试。后续可随着响应 schema 完备逐条替换通用响应描述。
- **Service 用例拆分：暂不实施。** `ActivitiesService` 与 `RaidProgressService` 虽较大，但事务边界仍需先专项评估；本轮没有机械按行数拆类，也没有改变业务事务。
- **本轮提交前验证：待执行。** 运行全 workspace 类型检查、Biome、测试、Prisma 校验和生产构建，再通过 Husky 提交。
