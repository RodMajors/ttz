# 前后端 Monorepo 迁移记录

## 目标状态

Web、小程序、NestJS API、Worker 与服务端共享包统一在本仓库的 pnpm/Turborepo workspace 中。`@ttz/contracts` 是唯一的共享 Zod schema / DTO 来源；应用之间通过 `workspace:*` 消费，不再跨 Git 仓库复制契约。

## 已迁移内容

- `apps/api`、`apps/worker`
- `packages/config`、`packages/database`、`packages/warcraft-logs`
- 后端架构评审文档
- API/Worker 的 workspace、Turbo 任务、依赖、数据库命令、CI 与 Husky 检查
- 环境变量按应用/职责拆分：Web、API、Worker 和 database workspace 各自提供 `.env.example`；`DATABASE_URL` 唯一配置于 `packages/database/.env`
- 后端独有的契约导出合并进 `packages/contracts`；前端独有 schema 保留。名单写入契约采用后端已实现的必填专精规则

Prisma 生成目录是构建产物，不纳入 Git。迁入后需从根目录运行 `pnpm db:generate`。根目录不再维护实际应用密钥的 `.env`；API/Worker 启动时会加载 `packages/database/.env` 和自身 workspace 的 `.env`。

## Git 仓库收尾

本迁移只修改并验证 `ttz` 仓库，不会删除 `ttz-server` 的本地目录、远程仓库、分支或提交历史。待 Monorepo 变更提交并推送、CI 通过且部署流程切换后，可将旧 `ttz-server` 仓库设为只读/归档，保留其历史作为迁移审计与回滚依据；不要在切换完成前删除。

旧仓库尚未提交的 `packages/contracts/src/index.ts` 变更已合并到唯一 contracts 包；源目录仍保持原样，便于核对。
