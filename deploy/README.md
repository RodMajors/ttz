# TTZ 首次部署与日常发布

## 发布规则

日常开发合并到 `main`。PR、推送到 `main` 和创建 `release` 分支都会跑检查、空库迁移、测试、构建和 Linux 镜像启动检查。向已有 `release` 分支推送更新后，GitHub Actions 自动上传镜像并发布，无需再点按钮。建议在 GitHub 对 `release` 启用分支规则，要求通过 PR 合并并禁止强推，避免绕过合并流程。发布只处理当前分支头，串行执行。

CI 使用 Node.js 26.13.1 和 pnpm 12.31.0。Web 的公开地址在构建时写入，网页和小程序均请求 `https://ttzwow.com/api`。工作流不上传或发布微信小程序。服务端部署 Web、API、Worker，宿主机 Node 版本不变。小程序真机还需要在微信后台设置 API 和素材所用的合法域名。

## 首次上线前

1. **验证 CI。** 将工作流合入 `main`，在 Actions 中查看 `TTZ CI and release` 的 `validate`。先修复 Linux 构建或空库迁移失败，再创建 `release` 基线。若基线与 main 完全相同，下一次真正合并变更时才会发布。
2. **确认 MySQL。** 先确认 `ttz` 库不存在或为空，备份脚本固定只备份这个库。单独创建 `ttz` 空库，字符集使用 `utf8mb4`。为应用、迁移和备份分别创建仅限本机且仅可访问该库的账号。应用账号只需业务读写权限，迁移账号需支持建表、索引、外键、更新和删改表，备份账号需读取全库及视图和触发器。不要复用其他站点的数据库账号。禁止对生产执行 `migrate reset`、`db push` 或开发 seed。
3. **准备 Redis。** 选用未占用的逻辑库或专用 Redis，API 和 Worker 的 `REDIS_URL` 必须一致。容器使用宿主机网络以访问回环上的 MySQL 和 Redis，网络与宿主机共享。Web 和 API 只绑定 `127.0.0.1:13000`、`127.0.0.1:13001`。Worker 不对外提供管理面板。
4. **准备环境变量。** 用 `sudoedit` 在服务器创建下表中的文件，所有者为 root，权限 600。环境文件每行写一个 `KEY=value`，用原始值，不加引号。MySQL URL 中的特殊字符要做 URL 编码。不要将文件复制到代码仓库、聊天或 Actions 日志。
5. **准备独立的部署身份。** 在本地创建 GitHub Actions 专用 SSH 密钥对，不能复用个人运维密钥。只将公钥放到服务器 `/var/lib/ttz-deploy/.ssh/authorized_keys`，使用下文的命令限制。私钥通过 GitHub 的 production 环境 Secret 保存。服务器只需要可读取两个 TTZ 镜像的 GHCR 登录态。
6. **接入域名。** 为 `ttzwow.com` 新建独立的 Nginx 站点。先用只含 HTTP 的站点为 `/.well-known/acme-challenge/` 提供 `/var/www/ttz` 目录，用 Certbot webroot 模式为该域名签发证书。证书就绪、容器本机检查通过后，再启用 `ttzwow.com.conf`。每次先运行 `sudo nginx -t`，通过后再平滑重载。不要替换默认站点、清空 sites-enabled 或改动其他域名。
7. **第一次发布。** 确认以上依赖后，将包含待发布更新的 PR 合并到已有的 `release`。查看 deploy 日志并完成下文验收。单机更新容器时可能有短暂中断。

| 文件 | 所需配置 |
| --- | --- |
| `/etc/ttz/api.env` | `DATABASE_URL`、`REDIS_URL`、`WECHAT_APP_ID`、`WECHAT_APP_SECRET`、WCL 和 COS 配置 |
| `/etc/ttz/worker.env` | 同一应用数据库和 Redis、WCL 和 COS 配置。不要填写针对单场的调试变量 |
| `/etc/ttz/migrate.env` | 仅填迁移账号的 `DATABASE_URL`，目标库必须为 `ttz` |
| `/etc/ttz/backup.cnf` | MySQL 客户端配置，包含 `[client]`、`host=127.0.0.1`、`user=备份用户`、`password=备份密码`，各自独占一行 |

WCL 和 COS 字段见 `apps/api/.env.example`、`apps/worker/.env.example`。WCL 回调配置为 `https://ttzwow.com/api/auth/wcl/callback`。生产 Compose 禁用本地免微信登录。微信小程序 AppID 要与 API 的 AppID 一致。

### 主站证书与静态资源

主站证书覆盖 `ttzwow.com` 和 `www.ttzwow.com`，不含 `static`。HTTP 及带 www 的 HTTPS 请求统一跳转到 `https://ttzwow.com`，保留路径和查询参数。首次签发前将 `ttzwow.com.bootstrap.conf` 安装为 `/etc/nginx/sites-available/ttzwow.com` 并从 sites-enabled 链接到该文件，创建 `/var/www/ttz/.well-known/acme-challenge/` 并从外网分别测试两个域名的验证文件。下述命令适用于已有 Certbot 生产账号的服务器，仅针对 TTZ，使用系统现有的 `certbot.timer`。

```bash
sudo certbot certonly --webroot -w /var/www/ttz --cert-name ttzwow.com -d ttzwow.com -d www.ttzwow.com \
  --no-directory-hooks --deploy-hook '/usr/sbin/nginx -t && /usr/bin/systemctl reload nginx' --keep-until-expiring
sudo certbot renew --cert-name ttzwow.com --dry-run --no-directory-hooks --run-deploy-hooks
systemctl list-timers certbot.timer
```

签发后在同一站点文件位置换用 `ttzwow.com.maintenance.conf`，此时 HTTP 跳转 HTTPS，维护提示返回 503 是预期行为。首次发布后先在服务器回环地址核验 Web 和 API，再切换到 `ttzwow.com.conf`。每次切换都须保留原文件，先 `sudo nginx -t` 再 `sudo systemctl reload nginx`，失败还原。保留 80 端口的验证路径以便续期。

`static.ttzwow.com` 由 EdgeOne 单独部署边缘证书，保留 CNAME 并开启私有 COS 回源授权。生产 `ASSET_BASE_URL`、`COS_PUBLIC_BASE_URL` 均设为 `https://static.ttzwow.com`，不使用未签名的 COS 直链。使用一张已知的公开素材验证 HTTPS 和回源，不能只测试域名根路径。私有桶不等于 CDN 访问受限，需保密的文件不得通过公开路径直接分发。

### 一次性初始化

在服务器的交互式 SSH 终端执行 `sudo /usr/local/sbin/ttz-init-db`，在提示中输入 MySQL root 密码。脚本仅适用于本机 MySQL 8、空的 Redis 15 号逻辑库和首次初始化。已有同名账号、库内对象、库级授权或 TTZ 配置时会停止。脚本不执行迁移，不启动服务。

成功后四份配置在 `/etc/ttz/pending/`，不是正式发布路径。执行 `sudo /usr/local/sbin/ttz-configure` 依次填入小程序、素材、WCL 和 COS 配置，仅输入值，不加引号。回车保留已有值或跳过空项；输入 `yes` 后才保存，API 的 WCL 和 COS 共用凭证同步到 Worker。可重复运行补齐，工具不会联网核验凭证。素材和上传文件共用域名时 `COS_PUBLIC_BASE_URL` 可留空。

确认完整后由运维人员将四份配置移到 `/etc/ttz/`，保持 root 所有、权限 0600，不覆盖已有配置。若初始化中断，MySQL 可能已完成部分操作，保留暂存目录并核实状态，不要直接删除重试。

### 服务器文件清单

| 仓库文件 | Ubuntu 位置 | 所有者与权限 |
| --- | --- | --- |
| `compose.yaml` | `/opt/ttz/compose.yaml` | root 0644 |
| `release.sh` | `/usr/local/sbin/ttz-release` | root 0755 |
| `init-db.py` | `/usr/local/sbin/ttz-init-db` | root 0700，仅首次初始化 |
| `configure.py` | `/usr/local/sbin/ttz-configure` | root 0700，仅修改待启用配置 |
| `ttz-deploy-command.sh` | `/usr/local/bin/ttz-deploy-command` | root 0755 |
| `ttz-deploy.sudoers` | `/etc/sudoers.d/ttz-deploy` | root 0440，安装前用 visudo 验证 |

以上文件由运维账号安装，后续更新这些文件需要重新同步。自动发布流程只更新应用镜像和 Prisma 迁移。部署账号不加入 docker 或 sudo 组。它的家目录和 .ssh 目录由 root 管理，公钥文件保持 root 所有、0644 可读。每个发布公钥单独一行，格式如下。

```text
restrict,command="/usr/local/bin/ttz-deploy-command" ssh-ed25519 <发布公钥的主体> ttz-release
```

保持 `ttz-web` 和 `ttz-backend` 两个 GHCR 包为 Private。首次发布前，用允许读取对应包的 GitHub 账号和仅具备 `read:packages` 的 classic PAT，在服务器交互执行 `sudo -H docker login ghcr.io -u 账号名`。令牌在密码提示中输入，不放入命令行、仓库或环境文件。发布脚本以 root 身份拉取镜像，要在令牌过期前用新令牌重新登录。工作流用 GitHub 自动提供的 `GITHUB_TOKEN` 写入镜像，无需将服务器的读取令牌存入 GitHub。因服务器到 GHCR 镜像层的传输可能较慢，自动发布任务预留 60 分钟。首次成功下载后，同一层可由 Docker 缓存复用；后续只有新镜像层需要传输。

### GitHub 设置

在仓库 Settings → Environments 创建 `production`，只允许 `release` 发布，关闭人工审批。使用以下名称。

| 类型 | 名称 | 值 |
| --- | --- | --- |
| Variable | `TTZ_DEPLOY_HOST` | 服务器地址，须与 known_hosts 中的主机字段一致 |
| Variable | `TTZ_DEPLOY_PORT` | 默认 22，可不填 |
| Secret | `TTZ_DEPLOY_KEY` | 专用的自动化 SSH 私钥，保留换行 |
| Secret | `TTZ_KNOWN_HOSTS` | 经核对的 SSH 服务器公钥完整记录，不能只填 SHA256 指纹 |

### 首位管理员与内容

空库会自动执行全部 Prisma 迁移，保留迁移内置的版本、职业专精和 HR 身份组等数据。首次实际微信登录后，请由数据库管理员核实本人账号，再仅针对该账号设置 `is_approved=1` 和 `privilege=2`，并记录这次初始化。不要自动提权第一个登录者。核心组使用 ID 1，HR 组使用 ID 2。活动类型、团本、首领、地下城和其他游戏数据需要另行维护。远程维护数据库时使用 SSH 隧道，不要为此对公网开放 3306。

## 验收与回退

在服务器上检查当前版本、应用和队列状态。

```bash
cd /opt/ttz
version=$(sudo cat current)
sudo env TTZ_VERSION="$version" docker compose ps
sudo env TTZ_VERSION="$version" docker compose logs --tail 50 worker
curl -fsS http://127.0.0.1:13001/api/health/ready
curl -fsS https://ttzwow.com/api/health/ready
curl -fsS https://ttzwow.com/sitemap.xml
free -h
vmstat 1 5
```

验收网页扫码、访客申请、数据访问和 WCL 回调。Worker 的运行状态不能证明外部同步成功，还要确认队列与日志。容器内存上限是初始预算，首次同步时观察实际占用。高峰持续换页时再评估 MySQL 参数或扩容。

发布脚本先备份 `ttz` 到 `/var/backups/ttz`，再执行 Prisma 迁移。备份或迁移失败立即停止。新容器健康检查失败时尝试恢复之前的应用镜像。首次发布没有可回退版本，失败会停掉 TTZ 容器。数据库不会自动回退，MySQL 的 DDL 可能部分生效。发布前确认迁移兼容上一版，破坏性变更需另行设计分阶段迁移。备份保留在本机，另行安排异地备份、恢复演练和空间清理。

发生故障时先查看 Actions 日志和容器状态。只有确认旧版兼容当前库结构后，才可由运维人员用记录的旧版标识运行 `sudo /usr/local/sbin/ttz-release "deploy 旧版标识"`。脚本会再次执行备份和迁移检查。
