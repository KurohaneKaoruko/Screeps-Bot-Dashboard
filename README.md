# Screeps Bot Dashboard

将多个 Screeps Bot 面板合并为一个可切换的静态站点，并部署到 Cloudflare Workers Static Assets。当前包含：

- **Rosmarin**：`/rosmarin/`，指挥中心、指令目录与实时控制台。
- **Nexus**：`/nexus/`，房间管理、世界地图、市场与实时控制台。
- **统一外壳**：`/`，顶部切换 Bot，按需加载并保留各面板连接。
- **官方服代理**：`/api/official/*`，由 Cloudflare Worker 与本地开发服务共用。

两套面板各自保留独立的页面资源、业务协议与存储键（`rosmarin.accounts.v1:` / `nexus.dashboard.v1:`，均按页面路径隔离）。页面凭据只保存在当前浏览器，仓库不依赖 `.secret.json` 或旧的服务端登录网关。

## 目录结构

```text
shell/                 统一外壳（Bot 注册表、切换与 iframe 容器）
bots/rosmarin/         Rosmarin 面板源码与预构建命令目录快照
bots/nexus/            Nexus 面板源码
shared/official-proxy.js  官方服同源代理（Worker 与本地服务共用）
worker/index.js        Cloudflare Worker 入口
scripts/build.mjs      构建全部页面到 dist/
scripts/dev-server.mjs 本地静态预览 + 官方代理
tests/                 构建、代理、外壳与两套客户端的测试
wrangler.jsonc         Workers Static Assets 配置
.github/workflows/     Cloudflare 部署工作流
```

## 本地开发

需要 Node.js 22 或更高版本，运行时零第三方依赖。

```bash
npm test          # 运行全部测试
npm run build     # 生成 dist/
npm run dev       # 构建并启动本地服务（默认 http://127.0.0.1:8787）
```

本地服务会同时提供 `dist/` 静态页面与 `/api/official/*` 代理，行为与 Cloudflare Worker 一致。

## 部署到 Cloudflare

`wrangler.jsonc` 使用 Workers Static Assets：`worker/index.js` 处理 `/api/official/*`，其余请求交给 `./dist` 静态资源绑定。

### GitHub Actions

推送到 `main` 或手动触发 `.github/workflows/deploy.yml` 即可测试、构建并部署。需要在仓库 Secrets 中配置：

- `CLOUDFLARE_API_TOKEN`：具有 Workers 部署权限的 API Token。
- `CLOUDFLARE_ACCOUNT_ID`：Cloudflare 账号 ID。

### 本地部署

```bash
npm run deploy    # 构建后执行 wrangler deploy
```

首次部署前可先在 Cloudflare 控制台创建或确认对应 Worker 名称；自定义域名在 Worker 的 Settings → Domains & Routes 中绑定。绑定域名后通过该域名打开页面，官方服请求会自动走同源 `/api/official/*` 代理，WebSocket 仍直连 `wss://screeps.com`。

## 官方服代理

`shared/official-proxy.js` 只处理 `/api/official/*`：

- 仅允许 `GET` / `POST`，并拒绝跨站 `Origin`、`Referer` 或 `Sec-Fetch-Site`。
- 只转发白名单端点：
  - `GET auth/me`、`user/memory`、`game/time`、`game/room-objects`、`game/room-terrain`、`game/market/orders-index`、`game/market/my-orders`、`game/market/orders`
  - `POST auth/signin`、`user/console`
- 仅转发 `X-Token` / `X-Username` 到 `https://screeps.com/api/*`，不转发浏览器 Cookie，不保存 Token。
- 透传上游的 `X-Token` 轮换响应头；请求上游时使用 `Accept-Encoding: identity` 并剥离压缩/长度头，避免浏览器二次解压失败。

连接官方服时，两个面板都会先通过代理调用 `auth/me` 自动获取用户 ID；Rosmarin 为只读模式，Nexus 按 Token 权限提供控制台。自定义服务器仍由浏览器直连其 API 与 WebSocket。

## 新增 Bot 面板

1. 在 `bots/<id>/` 放置独立前端资源与构建脚本，构建结果写入 `dist/<id>/`。
2. 在 `scripts/build.mjs` 中调用该构建脚本。
3. 在 `shell/bots.js` 注册 `id`、显示名、描述、路径与强调色。

外壳会为该 Bot 懒加载 `/<id>/` iframe 并保留其连接；页面内本地存储请继续使用按 `location.pathname` 或 `new URL('.', location.href).pathname` 隔离的键。

## 更新 Rosmarin 命令目录

`bots/rosmarin/data/bootstrap.json` 与 `demo.json` 是预构建快照，直接发布为静态 JSON，不再在站点构建时读取 Bot 源码。Bot 指令或演示数据变化后，重新生成这两个文件并替换即可。
