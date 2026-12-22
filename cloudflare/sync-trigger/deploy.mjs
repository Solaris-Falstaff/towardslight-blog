/**
 * 部署 towardslight-sync-trigger Worker（纯 Cloudflare REST API，无需 wrangler）。
 *
 * 用法（通过环境变量传入，不要写进文件）：
 *   CLOUDFLARE_API_TOKEN    Cloudflare API Token（Edit Cloudflare Workers 模板或
 *                           Account: Workers Scripts:Edit + Account Settings:Read）
 *   GITHUB_TOKEN            GitHub fine-grained PAT（towardslight-blog 仓库 Actions: Read and write）；
 *                           不提供时跳过 secret 写入（适合只改 Cron Trigger 的重跑）
 *   CLOUDFLARE_ACCOUNT_ID   可选，Dashboard 地址栏里的 32 位 Account ID；缺省时用 /accounts 查询
 *   WORKER_NAME             可选，默认 towardslight-sync-trigger
 *   CRONS                   可选，逗号分隔的 cron 表达式，默认每 10 分钟（见 wrangler.toml）
 *
 * 命令行参数：
 *   --verify                部署后临时把 cron 设为每分钟约 100 秒，再恢复正式 cron；
 *                           是否触发了 GitHub Actions run 由外部命令查询确认。
 *
 * 流程：上传 Worker 脚本 → 写入 GITHUB_TOKEN secret → 设置 Cron Trigger → 回读验证。
 * 脚本不会打印任何 token。
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const DIR = path.dirname(fileURLToPath(import.meta.url));
const WORKER_NAME = process.env.WORKER_NAME || 'towardslight-sync-trigger';
const API = 'https://api.cloudflare.com/client/v4';
const CF_TOKEN = process.env.CLOUDFLARE_API_TOKEN;
const GH_TOKEN = process.env.GITHUB_TOKEN;
const VERIFY = process.argv.includes('--verify');
const CRONS = (process.env.CRONS || '*/10 * * * *')
  .split(',')
  .map((s) => s.trim())
  .filter(Boolean);

if (!CF_TOKEN) throw new Error('缺少环境变量 CLOUDFLARE_API_TOKEN');

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function cf(method, endpoint, body, headers = {}) {
  const res = await fetch(`${API}${endpoint}`, {
    method,
    headers: {
      Authorization: `Bearer ${CF_TOKEN}`,
      Accept: 'application/json',
      ...headers,
    },
    body,
    signal: AbortSignal.timeout(20000),
  });
  const text = await res.text();
  let data = null;
  try {
    data = text ? JSON.parse(text) : null;
  } catch {
    /* 非 JSON 响应保留原文 */
  }
  if (!res.ok || (data && data.success === false)) {
    const detail =
      data?.errors?.map((e) => `${e.code}: ${e.message}`).join('; ') || text.slice(0, 300);
    throw new Error(`Cloudflare API ${method} ${endpoint} -> HTTP ${res.status} ${detail}`);
  }
  return data;
}

async function resolveAccountId() {
  if (process.env.CLOUDFLARE_ACCOUNT_ID) return process.env.CLOUDFLARE_ACCOUNT_ID.trim();
  const data = await cf('GET', '/accounts');
  const accounts = data?.result || [];
  if (!accounts.length) {
    throw new Error('Token 查不到 Cloudflare 账户，请设置 CLOUDFLARE_ACCOUNT_ID 后重试');
  }
  if (accounts.length > 1) {
    console.warn(`发现多个账户，使用第一个：${accounts[0].id}`);
  }
  return accounts[0].id;
}

async function putSchedules(accountId, crons) {
  // Cloudflare API 要求请求体是对象数组：[{ "cron": "*/10 * * * *" }]
  const body = crons.map((cron) => ({ cron }));
  return cf(
    'PUT',
    `/accounts/${accountId}/workers/scripts/${WORKER_NAME}/schedules`,
    JSON.stringify(body),
    { 'Content-Type': 'application/json' }
  );
}

async function verifyDispatch(accountId) {
  // 不在这里查 GitHub API（本机直连 GitHub 可能卡住），只负责临时开启每分钟触发
  // 约 100 秒（跨越 1-2 个整分钟点）后恢复正式 cron；触发结果由外部命令查询确认。
  await putSchedules(accountId, ['* * * * *']);
  console.log('⏳ 临时设为每分钟触发 100 秒，等待 Cloudflare 调度 Worker...');
  try {
    await sleep(100000);
  } finally {
    await putSchedules(accountId, CRONS);
    console.log(`✓ 已恢复正式 Cron Trigger：${CRONS.join(', ')}`);
  }
}

async function main() {
  const accountId = await resolveAccountId();
  console.log(`account=${accountId} worker=${WORKER_NAME}`);

  // 1) 上传 Worker 脚本（ES module）
  const scriptSource = fs.readFileSync(path.join(DIR, 'src', 'index.js'), 'utf8');
  const metadata = {
    main_module: 'index.js',
    compatibility_date: '2026-12-01',
  };
  const form = new FormData();
  form.append('metadata', new Blob([JSON.stringify(metadata)], { type: 'application/json' }));
  form.append(
    'index.js',
    new Blob([scriptSource], { type: 'application/javascript+module' }),
    'index.js'
  );
  await cf('PUT', `/accounts/${accountId}/workers/scripts/${WORKER_NAME}`, form);
  console.log('✓ Worker 脚本已上传');

  // 2) 写入 GITHUB_TOKEN secret（已有同配置时可跳过）
  if (GH_TOKEN) {
    await cf(
      'PUT',
      `/accounts/${accountId}/workers/scripts/${WORKER_NAME}/secrets`,
      JSON.stringify({ name: 'GITHUB_TOKEN', text: GH_TOKEN, type: 'secret_text' }),
      { 'Content-Type': 'application/json' }
    );
    console.log('✓ GITHUB_TOKEN secret 已写入');
  } else {
    console.log('- 未提供 GITHUB_TOKEN，跳过 secret 写入');
  }

  // 3) 设置 Cron Trigger
  await putSchedules(accountId, CRONS);
  console.log(`✓ Cron Trigger 已设置：${CRONS.join(', ')}`);

  // 4) 回读验证
  const schedules = await cf(
    'GET',
    `/accounts/${accountId}/workers/scripts/${WORKER_NAME}/schedules`
  );
  const cronList = (schedules?.result?.schedules || schedules?.result || [])
    .map((s) => (typeof s === 'string' ? s : s.cron))
    .filter(Boolean);
  console.log(`验证 schedules: ${cronList.join(', ')}`);
  const secrets = await cf('GET', `/accounts/${accountId}/workers/scripts/${WORKER_NAME}/secrets`);
  const names = (secrets?.result || []).map((s) => s.name);
  console.log(`验证 secrets: ${names.join(', ')}`);

  // 5) 可选端到端验证
  if (VERIFY) {
    await verifyDispatch(accountId);
  }
}

main().catch((err) => {
  console.error(err.message || err);
  process.exit(1);
});
