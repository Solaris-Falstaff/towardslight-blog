/**
 * Cloudflare Worker Cron Trigger：到点调用 GitHub Actions 的 workflow_dispatch，
 * 触发博客仓库里的“同步 EdgeEver 博客文章”工作流。
 *
 * 只做“按定时按钮”，文章同步、图片下载、commit/push 仍由 GitHub Actions 完成。
 *
 * 需要在 Worker 里配置加密环境变量（Secret）：
 *   GITHUB_TOKEN  GitHub fine-grained PAT，仅 towardslight-blog 仓库的 Actions: Read and write
 */
const OWNER = 'Solaris-Falstaff';
const REPO = 'towardslight-blog';
const WORKFLOW = 'sync-edgeever-posts.yml';
const REF = 'main';

export default {
  async scheduled(event, env, ctx) {
    const url = `https://api.github.com/repos/${OWNER}/${REPO}/actions/workflows/${WORKFLOW}/dispatches`;
    const res = await fetch(url, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${env.GITHUB_TOKEN}`,
        Accept: 'application/vnd.github+json',
        'User-Agent': 'towardslight-sync-trigger',
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ ref: REF }),
    });
    if (res.status !== 204) {
      const text = await res.text().catch(() => '');
      console.error(`workflow dispatch failed: HTTP ${res.status} ${text.slice(0, 300)}`);
      throw new Error(`workflow dispatch failed: HTTP ${res.status}`);
    }
    console.log(`workflow dispatched at ${new Date(event.scheduledTime).toISOString()}`);
  },
};
