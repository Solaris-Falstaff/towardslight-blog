# towardslight-sync-trigger

Cloudflare Worker Cron Trigger，每隔 10 分钟调用一次 GitHub Actions `workflow_dispatch`，
触发 `.github/workflows/sync-edgeever-posts.yml` 同步 EdgeEver 博客文章。
Worker 只负责“按定时按钮”，同步/构建仍由 GitHub Actions 和 Cloudflare Pages 完成。

## 部署 / 更新

需要两个凭据（不要写入仓库）：

- `CLOUDFLARE_API_TOKEN`：Cloudflare API Token，模板 `Edit Cloudflare Workers`（或包含
  `Account > Workers Scripts: Edit` 和 `Account > Account Settings: Read`）
- `GITHUB_TOKEN`：GitHub fine-grained PAT，仅选中 `Solaris-Falstaff/towardslight-blog` 仓库，
  授予 `Actions: Read and write`（仅更新 Worker 代码时可以不带，Worker 里已有 secret 会保留）
- 可选 `CLOUDFLARE_ACCOUNT_ID`：Dashboard 地址栏 `dash.cloudflare.com/<id>/` 中的 32 位 ID；
  不填时用 `GET /accounts` 查询

```powershell
$env:CLOUDFLARE_API_TOKEN = '...'
$env:GITHUB_TOKEN = '...'
node cloudflare/sync-trigger/deploy.mjs
```

部署脚本会：上传 Worker 脚本 → 写入 `GITHUB_TOKEN` Secret → 设置 Cron Trigger（`*/10 * * * *`）
→ 回读验证。脚本没有临时切每分钟 cron 的开关；验证请在下一个 10 分钟整点后看
GitHub Actions 是否出现新的 `workflow_dispatch` 运行。

## 轮换 GitHub token

1. 在 GitHub 新建一个同权限 fine-grained PAT（仅 `towardslight-blog`，Actions: Read and write）
2. 重新运行上面的部署命令（带上新的 `GITHUB_TOKEN`），脚本会覆盖 Worker Secret
3. 在 GitHub 撤销旧 token；记下新 token 的到期时间，到期前重复此流程

## 排查

- Cloudflare Dashboard → Workers & Pages → `towardslight-sync-trigger` → Logs：查看定时执行日志
  （`workflow dispatched at ...` 表示成功；401/403 通常是 token 过期或权限被改）
- GitHub Actions →「同步 EdgeEver 博客文章」：查看每次同步结果；失败时会显示具体原因
- 定时触发器配置在 Cloudflare Dashboard → Worker → Settings → Triggers → Cron Triggers

## 文件

- `src/index.js`：Worker 入口（只有 `scheduled` 处理器；带 15 秒超时和一次重试）
- `wrangler.toml`：Worker 名称、入口和 Cron 配置（使用 wrangler 部署时同样可用）
- `deploy.mjs`：通过 Cloudflare REST API 部署/更新 Worker 与 Secret
