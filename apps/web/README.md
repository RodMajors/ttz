# TTZ Web

Next.js 16 + React 19 Web。公开站使用独立的深色样式。工作台通过 TanStack Query 调用 `NEXT_PUBLIC_API_BASE_URL`，响应由 `@ttz/contracts` 的 Zod schema 校验。

## 路由组织

- `src/app/(external)` 下的 `_components/expedition.tsx` 和 `recruitment/recruitment.tsx` 分别维护首页和招募页文案。招募页通过 `/recruitment/hr-contact` 获取 HR 微信名片。扫码登录和成员审核状态依赖认证 API。
- `src/app/(main)/dashboard`：受 `AuthBoundary` 保护的内部工作台。
- 各业务路由的交互组件放在路由目录或 `_components` 中。
- `src/components/ui`：shadcn/ui 源码，不在业务页面中复制控件实现。
- `src/lib/api-client.ts`：统一 API envelope、Cookie 请求和 Zod 响应解析。
- `src/navigation/sidebar`：TTZ 导航与权限等级、身份组展示规则。

## 公开站素材与动效

首页包含序章、公会、战绩、阵容、首杀和招募。最新启用团本计划没有默认合影时自动跳过首杀一幕。点击公会名可切换五套字体与动效，文字效果参考 [React Bits BlurText](https://reactbits.dev/text-animations/blur-text)，许可见 [React Bits 许可](src/app/%28external%29/_components/react-bits-LICENSE.md)。滚动、方向键、章节导航与画廊拖动共用 Motion 的滚动进度。WebGL 2 实时绘制日冕，Canvas 绘制星尘与阵容星图，Three.js 纹章按需加载。系统启用减少动态效果时停用自动旋转和视差。环境音由 Web Audio 生成，默认关闭。

战绩使用工作台的公开接口 `/raid-progress/epic-timeline`，接口无数据或暂不可用时显示带同步时间的 WCL 快照。服务器排名和活动时间仍标为示例。星图从 `/public/roster` 获取身份组 1 中已通过审批且启用的成员的在用主角色。没有主角色的成员不显示，缺少专精的角色列入「未定」。

## 招募与首杀运营

部署前应用数据库迁移并重新生成 Prisma 客户端。图片使用 API 的 COS 配置，需提供 `COS_SECRET_ID`、`COS_SECRET_KEY`、`COS_BUCKET`、`COS_REGION` 和 `COS_PUBLIC_BASE_URL`（也可使用 `ASSET_BASE_URL`）。

- 管理员在成员页为 HR 分配启用的身份组 2（编码 `hr`）。管理员和 HR 可以在「招募相关」选择 HR 联系人并上传微信名片。后端用 Sharp 与 ZXing 检查静态图和微信联系码格式，保留历史图片、所属人员、操作人和时间。二维码与所选人员的对应关系由上传者核对。公开页只读取当前有效联系人的展示名与图片地址。
- 「入会审批」默认列出待审申请，切换到「已通过」可以撤销资格。HR 不具备其他管理员权限。
- 「首杀高光」向已审核成员开放浏览。只有管理员可以上传、编辑、设为默认或删除。首页从 `/raid-progress/highlights` 读取 ID 最大的启用计划中每个首领的默认合影，按首领顺序排列。可选视频只接受 HTTPS 外链。数据库生成列 `default_slot` 和联合唯一索引保证同一计划与首领至多有一个默认图。

场景图层在 `public/twilight/`。山谷、岩石和备用场景使用 [雪峰](https://images.unsplash.com/photo-1506905925346-21bda4d32df4)、[山壁](https://images.unsplash.com/photo-1493246507139-91e8fad9978e)、[星空](https://images.unsplash.com/photo-1519681393784-d120267933ba) 和 [岩石](https://images.unsplash.com/photo-1519904981063-b0cf448d479e) 的局部纹理，适用 [Unsplash 许可](https://unsplash.com/license)。[Cinzel](https://github.com/google/fonts/tree/main/ofl/cinzel) 字体与 OFL 许可一同存放在路由的 `_fonts/` 目录中。

## 认证

`/login` 创建短期二维码会话，浏览器保存一次性 `browserSecret` 并轮询状态。小程序确认后后端写入 HttpOnly、Secure（生产）、SameSite=Strict Cookie。内部页面仍由后端 Guard 做最终鉴权，前端的菜单隐藏不是权限边界。

## 常用命令

```bash
pnpm --filter @ttz/web dev
pnpm --filter @ttz/web typecheck
pnpm --filter @ttz/web build
pnpm --filter @ttz/web start
```

生产构建启用 Next.js standalone 输出。部署时需一并提供 `public/` 和 `.next/static/` 静态目录。
