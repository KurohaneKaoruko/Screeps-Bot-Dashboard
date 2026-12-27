# Screeps Bot Dashboard

将多个 Screeps Bot 面板合并为一个可切换的静态站点，并通过 Cloudflare 的 Git 集成自动构建部署。当前包含：

- **Rosmarin**：`/rosmarin/`，指挥中心、指令目录与实时控制台。
- **Nexus**：`/nexus/`，房间管理、世界地图、市场与实时控制台。
- **统一外壳**：`/`，顶部切换 Bot，按需加载并保留各面板连接。
- **同源游戏服代理**：`/api/official/*` 与 `/api/game-proxy`，由 Cloudflare Worker / Pages Functions 与本地开发服务共用。

两套面板各自保留独立的页面资源、业务协议与存储键（`rosmarin.accounts.v1:` / `nexus.dashboard.v1:`，均按页面路径隔离）。页面凭据只保存在当前浏览器，仓库不依赖 `.secret.json` 或旧的服务端登录网关。

## 目录结构

```text
shell/                 统一外壳（Bot 注册表、切换与 iframe 容器）
bots/rosmarin/         Rosmarin 面板源码与预构建命令目录快照
bots/nexus/            Nexus 面板源码
shared/official-proxy.js  官方服同源代理（Worker 与本地服务共用）
shared/game-proxy.js   自定义服同源代理（API 转发，WebSocket 仍直连）
worker/index.js        Cloudflare Worker 入口
functions/api/         Cloudflare Pages Functions 入口（复用同一代理）
scripts/build.mjs      构建全部页面到 dist/
scripts/dev-server.mjs 本地静态预览 + 同源代理
tests/                 构建、代理、外壳与两套客户端的测试
wrangler.jsonc         Workers Static Assets 配置
```

## 本地开发

需要 Node.js 22 或更高版本，运行时零第三方依赖。

```bash
npm test          # 运行全部测试
npm run build     # 生成 dist/
npm run dev       # 构建并启动本地服务（默认 http://127.0.0.1:8787）
```

本地服务会同时提供 `dist/` 静态页面与 `/api/official/*`、`/api/game-proxy` 代理，行为与 Cloudflare Worker 一致。

## 部署到 Cloudflare

部署使用 Cloudflare 控制台的 Git 集成：首次在控制台连接本 GitHub 仓库并手动创建/部署一次，之后每次推送到 `main` 会由 Cloudflare 自动构建并部署，不需要 GitHub Actions 或自备 API Token。

### Workers（推荐，Worker + 静态资源一起部署）

1. 在 Cloudflare Dashboard → Workers & Pages 创建 Worker 并连接此仓库。
2. 设置生产分支 `main`、根目录 `/`、构建命令 `npm run build`、部署命令 `npx wrangler deploy`。
3. `wrangler.jsonc` 已声明 `worker/index.js` 处理 `/api/official/*` 与 `/api/game-proxy`，并把 `./dist` 绑定为静态资源 `ASSETS`。
4. 首次手动部署完成后，后续提交自动生效；自定义域名在 Worker 的 Settings → Domains & Routes 中绑定。

### Pages（如果项目类型是 Pages）

- 构建命令：`npm run build`
- 构建输出目录：`dist`
- 根目录：`/`
- 仓库内的 `functions/api/official/[[path]].js` 与 `functions/api/game-proxy.js` 会自动承接 `/api/official/*` 与 `/api/game-proxy`，无需额外配置。

### 本地手动部署（可选）

```bash
npx wrangler login
npm run deploy    # 构建后执行 wrangler deploy
```

绑定域名后通过该域名打开页面，官方服请求会自动走同源 `/api/official/*` 代理，自定义服 API 会走 `/api/game-proxy` 代理；WebSocket 仍由浏览器直连对应服务器。

## 同源代理

### 官方服 `/api/official/*`

`shared/official-proxy.js` 只处理 `/api/official/*`：

- 仅允许 `GET` / `POST`，并拒绝跨站 `Origin`、`Referer` 或 `Sec-Fetch-Site`。
- 只转发白名单端点：
  - `GET auth/me`、`user/memory`、`game/time`、`game/room-objects`、`game/room-terrain`、`game/market/orders-index`、`game/market/my-orders`、`game/market/orders`
  - `POST auth/signin`、`user/console`
- 仅转发 `X-Token` / `X-Username` 到 `https://screeps.com/api/*`，不转发浏览器 Cookie，不保存 Token。
- 透传上游的 `X-Token` 轮换响应头；请求上游时使用 `Accept-Encoding: identity` 并剥离压缩/长度头，避免浏览器二次解压失败。

### 自定义服 `/api/game-proxy?target=<编码后的 API 地址>`

`shared/game-proxy.js` 用于解决自定义服务器未配置 CORS 时浏览器无法直接请求 API 的问题：

- 仅转发同一套 Screeps API 白名单端点，拒绝跨站请求与指向面板自身、回环、内网地址的目标。
- 仅转发 `X-Token` / `X-Username`，不转发 Cookie，不保存凭据，并同样透传 `X-Token` 轮换与剥离压缩响应头。
- 自定义服务器的 WebSocket 仍由浏览器直连（WebSocket 不受 CORS 限制）。

连接官方服时，两个面板都会先通过代理调用 `auth/me` 自动获取用户 ID；Rosmarin 为只读模式，Nexus 按 Token 权限提供控制台。Rosmarin 连接后通过同源代理轮询 `Memory.dashboard` 快照并保留 WebSocket 订阅。

## 新增 Bot 面板

1. 在 `bots/<id>/` 放置独立前端资源与构建脚本，构建结果写入 `dist/<id>/`。
2. 在 `scripts/build.mjs` 中调用该构建脚本。
3. 在 `shell/bots.js` 注册 `id`、显示名、描述、路径与强调色。

外壳会为该 Bot 懒加载 `/<id>/` iframe 并保留其连接；页面内本地存储请继续使用按 `location.pathname` 或 `new URL('.', location.href).pathname` 隔离的键。

## 更新 Rosmarin 命令目录

`bots/rosmarin/data/bootstrap.json` 与 `demo.json` 是预构建快照，直接发布为静态 JSON，不再在站点构建时读取 Bot 源码。Bot 指令或演示数据变化后，重新生成这两个文件并替换即可。
