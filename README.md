# TTZ Monorepo

TTZ 公会站的统一 pnpm + Turborepo monorepo，包含公开 Web、微信小程序、NestJS API、BullMQ Worker，以及数据库和共享契约包。

## 目录结构

```text
ttz/
├─ apps/
│  ├─ web/                 Next.js 公开站与桌面工作台
│  ├─ miniapp/             原生微信小程序
│  ├─ api/                 NestJS REST API、Swagger 与 Vitest
│  └─ worker/              BullMQ Warcraft Logs 同步 Worker
├─ packages/
│  ├─ contracts/           前后端共同使用的 Zod schemas 与 DTO types
│  ├─ config/              服务端环境变量校验
│  ├─ database/             Prisma schema、client 与 migrations
│  └─ warcraft-logs/       WCL OAuth、GraphQL 客户端及测试
├─ docs/                    项目文档
└─ .github/workflows/       monorepo CI
```

`@ttz/contracts` 是前端与后端唯一共享的契约来源。接口 schema、请求/响应 DTO 或领域枚举变更应直接在该 workspace package 修改，不再跨仓复制同步。

## 本地开发

要求 Node.js 26.13.1（26.x）与 pnpm 12.18.0。各应用和服务包分别维护本地环境文件，按需复制示例文件并填写凭证；所有实际 `.env` 文件均被 Git 忽略，不要提交真实凭证：

- Web：`apps/web/.env.local.example` → `apps/web/.env.local`
- API：`apps/api/.env.example` → `apps/api/.env`
- Worker：`apps/worker/.env.example` → `apps/worker/.env`
- 数据库：`packages/database/.env.example` → `packages/database/.env`

`DATABASE_URL` 只配置在 `packages/database/.env`。Prisma CLI 会在 database workspace 执行并读取该文件；API/Worker 的启动脚本也会先加载数据库环境，再加载各自的 `.env`。应用环境覆盖数据库环境中的同名变量，进程/部署平台注入的环境变量优先级最高。API 与 Worker 需要访问数据库，因此启动时会消费 database env，但不需要复制存储数据库凭证。

### 时间与时区

全项目使用 `@ttz/time`（基于 date-fns v4 与 `@date-fns/tz`）处理 TTZ 日程时间、格式化、`datetime-local` 输入转换和时长计算。业务时区固定为 `Asia/Shanghai`（UTC+8）；不要在业务页面自行使用宿主机时区的 `Date#toLocaleString`、`getTimezoneOffset` 或 `new Date("YYYY-MM-DDTHH:mm")` 转换本地时间。

MySQL `DATETIME` 字段继续以 UTC 时刻保存，页面和小程序在边界统一转换为 UTC+8 展示/输入。不要把已存值直接整体加 8 小时：`DATETIME` 本身不带时区元数据，这会改变业务时刻，且可能影响 WCL 时间、会话过期、出勤和审计历史。调试数据库时可显式投影 UTC+8 便于人工阅读，例如：

```sql
SELECT id,
       DATE_ADD(signup_deadline, INTERVAL 8 HOUR) AS signup_deadline_utc8,
       DATE_ADD(team_up_at, INTERVAL 8 HOUR)      AS team_up_at_utc8,
       DATE_ADD(begin_at, INTERVAL 8 HOUR)        AS begin_at_utc8,
       DATE_ADD(end_at, INTERVAL 8 HOUR)          AS end_at_utc8
FROM activities;
```

```bash
pnpm install
pnpm db:generate
pnpm dev
```

主要应用默认地址：Web `http://localhost:3000`、API `http://localhost:3001/api`。非生产环境 Swagger 文档位于 `/api/docs`。Worker 由 `REDIS_ENABLED` 控制。

常用命令：

```bash
pnpm --filter @ttz/web dev
pnpm --filter @ttz/api dev
pnpm --filter @ttz/worker dev
pnpm typecheck
pnpm check
pnpm test
pnpm build
pnpm db:validate
pnpm db:migrate
pnpm wcl:sync-reference-data
```

### 本地启动后台 Worker

`apps/worker` 是独立的 BullMQ 消费进程；它负责定时维护活动、同步 WCL 团本进度与出勤，以及处理 API 入队的 WCL 导入任务。BullMQ 把队列和任务状态放在 Redis 中，因此本地使用 Worker 时需要先启动 Redis，再启动 Worker。Redis 只存队列/任务元数据，业务报告、出勤结果等仍保存在 MySQL。

1. 在一个 PowerShell 窗口启动本机 Redis（如果 `redis-server` 已加入 PATH）：

   ```powershell
   redis-server
   ```

   保持窗口运行；另开一个窗口可用 `redis-cli -h 127.0.0.1 -p 6379 ping` 检查，正常应返回 `PONG`。

2. 在 `apps/worker/.env` 设置 `REDIS_ENABLED=true`、正确的 `WCL_CLIENT_ID` / `WCL_CLIENT_SECRET`。`REDIS_URL` 默认是 `redis://127.0.0.1:6379`；若 API 也要向 Worker 投递 WCL/进度同步任务，`apps/api/.env` 中应启用 Redis 并使用**完全相同**的 `REDIS_URL`。本地默认 Redis 数据库即可，不要只改其中一个应用的 URL。

3. 从仓库根目录另开终端启动：

   ```powershell
   pnpm --filter @ttz/worker dev
   ```

Worker 的周期任务会自行注册：活动维护/出勤检查每 5 分钟触发一次，进度同步每 30 分钟触发一次（启动时都会立即触发）；但每个进度计划的 WCL 出勤报告默认每 24 小时才重新同步一次。因此迁移把计划的上次同步时间清空后，保持 Worker 运行即可立即重新轮询历史报告；不需要手动向 BullMQ 添加任务。

Redis 重启后队列数据是否保留取决于该 Redis 实例的 RDB/AOF 持久化配置；本地开发丢失队列元数据通常只需重新启动 Worker 注册周期任务。Redis 的持久化目录由 Redis 自身配置决定；不要对正在供其他项目使用的实例执行 `FLUSHDB` / `FLUSHALL`。本项目需要与其他应用隔离时，优先用独立 Redis 实例；若改用逻辑数据库，也要确保 API 和 Worker 连接到同一个 URL。

### 本地多人报名流程测试

本地 API 环境显式设置 `NODE_ENV=development` 和 `ALLOW_LOCAL_DEV_LOGIN=true` 后，运行：

```bash
pnpm db:seed:local
```

该命令幂等创建一个本地管理员以及 30 个已审核的测试成员，每个成员带有不同职责/专精的测试角色。它只允许连接 loopback 上名为 `ttz`、`ttz_local` 或 `ttz_dev` 的数据库；不会删除或重置任何数据。重复运行会更新这些保留命名空间（`local-dev-*`）内的账号和角色。

随后打开 `/login`，在“本地测试身份”下拉框中选择成员或管理员并登录。这个选择器只在前端指向本机 API 时显示；服务端还会再次检查开发环境开关及 loopback 请求。相关 API 即使误部署到生产，也因 `NODE_ENV` 校验而不可用，不要在生产环境设置本地开发开关。

`db:migrate` 会修改 `packages/database/.env` 中 `DATABASE_URL` 指向的数据库，只能用于本地开发库。修改 `packages/database/prisma/schema.prisma` 后，先校验并按项目数据库流程生成 migration，再运行 `pnpm db:generate` 更新 Prisma Client。

## CI 与提交

GitHub Actions 在统一 workspace 中安装依赖、生成并校验 Prisma Client、执行类型检查、静态检查、测试和构建。Husky pre-commit 执行全 workspace 类型检查、测试与 lint-staged。提交使用 Conventional Commits。

后端目录迁移与结构评估文档位于 [`docs/backend`](docs/backend/)；数据库和业务设计文档继续维护在 `docs/`。
