# towardslight-sync-trigger

Cloudflare Worker Cron Trigger，每隔 10 分钟调用一次 GitHub Actions `workflow_dispatch`，
触发 `.github/workflows/sync-edgeever-posts.yml` 同步 EdgeEver 博客文章。
Worker 只负责“按定时按钮”，同步/构建仍由 GitHub Actions 和 Cloudflare Pages 完成。

## 部署

需要两个凭据（不要写入仓库）：

- `CLOUDFLARE_API_TOKEN`：Cloudflare API Token，模板 `Edit Cloudflare Workers`（或包含
  `Account > Workers Scripts: Edit` 和 `Account > Account Settings: Read`）
- `GITHUB_TOKEN`：GitHub fine-grained PAT，仅选中 `Solaris-Falstaff/towardslight-blog` 仓库，
  授予 `Actions: Read and write`
- 可选 `CLOUDFLARE_ACCOUNT_ID`：Dashboard 地址栏 `dash.cloudflare.com/<id>/` 中的 32 位 ID；
  不填时用 `GET /accounts` 查询

```powershell
$env:CLOUDFLARE_API_TOKEN = '...'
$env:GITHUB_TOKEN = '...'
node cloudflare/sync-trigger/deploy.mjs
```

部署脚本会：上传 Worker 脚本 → 写入 `GITHUB_TOKEN` Secret → 设置 Cron Trigger → 回读验证。

## 文件

- `src/index.js`：Worker 入口（只有 `scheduled` 处理器）
- `wrangler.toml`：Worker 名称、入口和 Cron 配置（使用 wrangler 部署时同样可用）
- `deploy.mjs`：通过 Cloudflare REST API 部署/更新 Worker 与 Secret
