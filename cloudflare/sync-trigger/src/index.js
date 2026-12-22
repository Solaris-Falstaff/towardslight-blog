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
const DISPATCH_URL = `https://api.github.com/repos/${OWNER}/${REPO}/actions/workflows/${WORKFLOW}/dispatches`;
const REQUEST_TIMEOUT_MS = 15000;
const MAX_ATTEMPTS = 2;

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function dispatchOnce(env) {
  const res = await fetch(DISPATCH_URL, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${env.GITHUB_TOKEN}`,
      Accept: 'application/vnd.github+json',
      'User-Agent': 'towardslight-sync-trigger',
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ ref: REF }),
    signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
  });
  if (res.status === 204) return;
  const text = await res.text().catch(() => '');
  const err = new Error(`HTTP ${res.status} ${text.slice(0, 200)}`);
  err.httpStatus = res.status;
  throw err;
}

export default {
  async scheduled(event, env, ctx) {
    let lastErr = null;
    for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt++) {
      try {
        await dispatchOnce(env);
        console.log(`workflow dispatched at ${new Date(event.scheduledTime).toISOString()}`);
        return;
      } catch (err) {
        lastErr = err;
        const status = err?.httpStatus;
        // 4xx（429 除外）通常是 token 权限/过期等问题，重试无意义，直接暴露错误
        const retryable = !status || status === 429 || status >= 500;
        console.error(
          `workflow dispatch attempt ${attempt}/${MAX_ATTEMPTS} failed: ${err?.message || err}`
        );
        if (!retryable || attempt === MAX_ATTEMPTS) break;
        await sleep(2000);
      }
    }
    throw lastErr instanceof Error ? lastErr : new Error(String(lastErr));
  },
};
