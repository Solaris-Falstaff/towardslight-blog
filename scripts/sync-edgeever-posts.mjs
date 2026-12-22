#!/usr/bin/env node
/**
 * 从 EdgeEver 的「博客文章」笔记本同步文章到 personal/posts/。
 *
 * 约定：
 * - 只有带 YAML frontmatter 的笔记会被当作文章（没有 frontmatter 的笔记会被跳过）。
 * - frontmatter 里 draft: true（或被归档）的文章不会同步；之前同步过的会被移除。
 * - slug 决定文件名 personal/posts/<slug>.md（即 /posts/<slug>）；未填则用 EdgeEver 笔记 ID。
 * - 已生成的文件记录在 personal/.edgeever-posts.json，不会删除/覆盖非同步生成的手写文章。
 *
 * 用法：
 *   node scripts/sync-edgeever-posts.mjs [--dry-run]
 *
 * 环境变量：
 *   EDGEEVER_TOKEN      EdgeEver MCP Bearer token（GitHub Actions 里用 Repository secret）
 *   EDGEEVER_MCP_URL    可选，默认 https://edgeever.solaris-falstaff.com/mcp
 *   EDGEEVER_NOTEBOOK_ID 可选，默认使用「AI AGENTS → 网站与博客 → 博客文章」笔记本
 *
 * 本地没有设置 EDGEEVER_TOKEN 时，会尝试读取本机 OpenCode 配置里的 EdgeEver MCP 配置。
 */
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const POSTS_DIR = path.join(ROOT, 'personal', 'posts');
const MANIFEST_PATH = path.join(ROOT, 'personal', '.edgeever-posts.json');
const DEFAULT_MCP_URL = 'https://edgeever.solaris-falstaff.com/mcp';
const NOTEBOOK_ID = process.env.EDGEEVER_NOTEBOOK_ID || 'nb_08abfcc2daa6423e8045d49b94e91bdd';
const DEFAULT_CATEGORY = '随笔';
const DRY_RUN = process.argv.includes('--dry-run');

function log(...args) {
  console.log(...args);
}

function readLocalEdgeEverConfig() {
  const candidates = [
    process.env.OPENCODE_CONFIG,
    path.join(os.homedir(), '.config', 'opencode', 'opencode.json'),
  ].filter(Boolean);
  for (const file of candidates) {
    try {
      if (!fs.existsSync(file)) continue;
      const json = JSON.parse(fs.readFileSync(file, 'utf8'));
      const cfg = json?.mcp?.edgeever;
      if (cfg && (cfg.url || cfg.headers)) return cfg;
    } catch {
      /* 忽略无法读取的本地配置 */
    }
  }
  return null;
}

function resolveEdgeEverConfig() {
  const local = readLocalEdgeEverConfig();
  const url = (process.env.EDGEEVER_MCP_URL || local?.url || DEFAULT_MCP_URL).trim();
  let token = String(process.env.EDGEEVER_TOKEN || '').trim();
  if (!token) {
    const auth = local?.headers?.Authorization || local?.headers?.authorization;
    if (typeof auth === 'string') token = auth.trim();
  }
  token = token.replace(/^Bearer\s+/i, '').trim();
  if (!token) {
    throw new Error('缺少 EdgeEver 令牌：请设置环境变量 EDGEEVER_TOKEN（本地未找到 OpenCode 里的 EdgeEver 配置）');
  }
  return { url, token };
}

/* ───────────────────────── MCP (Streamable HTTP, stateless) ───────────────────────── */

function parseMcpMessages(text, contentType) {
  if (!text || !text.trim()) return [];
  if (contentType.includes('text/event-stream')) {
    const messages = [];
    for (const block of text.split(/\r?\n\r?\n/)) {
      const data = block
        .split(/\r?\n/)
        .filter((line) => line.startsWith('data:'))
        .map((line) => line.slice(5).trim())
        .join('\n');
      if (!data) continue;
      try {
        messages.push(JSON.parse(data));
      } catch {
        /* ignore malformed event */
      }
    }
    return messages;
  }
  try {
    return [JSON.parse(text)];
  } catch {
    return [];
  }
}

class EdgeEverMcpClient {
  constructor(url, token) {
    this.url = url;
    this.token = token;
    this.nextId = 1;
    this.sessionId = '';
  }

  async post(body) {
    const headers = {
      'Content-Type': 'application/json',
      Accept: 'application/json, text/event-stream',
      Authorization: `Bearer ${this.token}`,
    };
    if (this.sessionId) headers['Mcp-Session-Id'] = this.sessionId;

    let res;
    try {
      res = await fetch(this.url, {
        method: 'POST',
        headers,
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(30000),
      });
    } catch (err) {
      throw new Error(`无法连接 EdgeEver MCP：${err?.message || err}`);
    }
    const text = await res.text();
    const sid = res.headers.get('mcp-session-id');
    if (sid) this.sessionId = sid;
    if (!res.ok) {
      const snippet = text.replace(/\s+/g, ' ').slice(0, 220);
      throw new Error(`EdgeEver MCP 返回 HTTP ${res.status}${snippet ? `：${snippet}` : ''}`);
    }
    return parseMcpMessages(text, res.headers.get('content-type') || '');
  }

  async initialize() {
    const id = this.nextId++;
    const messages = await this.post({
      jsonrpc: '2.0',
      id,
      method: 'initialize',
      params: {
        protocolVersion: '2025-03-26',
        capabilities: {},
        clientInfo: { name: 'towardslight-blog-sync', version: '1.0.0' },
      },
    });
    const msg = messages.find((m) => m && m.id === id);
    if (!msg || msg.error) {
      throw new Error(`EdgeEver MCP initialize 失败：${msg?.error?.message || '无响应'}`);
    }
    await this.post({ jsonrpc: '2.0', method: 'notifications/initialized' });
  }

  async callTool(name, args = {}) {
    const id = this.nextId++;
    const messages = await this.post({
      jsonrpc: '2.0',
      id,
      method: 'tools/call',
      params: { name, arguments: args },
    });
    const msg = messages.find((m) => m && m.id === id) || messages.find((m) => m && (m.result || m.error));
    if (!msg) throw new Error(`EdgeEver MCP 调用 ${name} 无响应`);
    if (msg.error) throw new Error(`EdgeEver MCP 调用 ${name} 失败：${msg.error.message || JSON.stringify(msg.error)}`);
    const result = msg.result || {};
    if (result.isError) {
      const text = (result.content || []).map((c) => c.text).filter(Boolean).join(' ');
      throw new Error(`EdgeEver MCP 调用 ${name} 失败：${text.slice(0, 300)}`);
    }
    const textPart = (result.content || []).find((c) => c.type === 'text' && typeof c.text === 'string');
    if (!textPart) return result;
    try {
      return JSON.parse(textPart.text);
    } catch {
      return textPart.text;
    }
  }
}

async function fetchNotebookMemos(client) {
  const memos = [];
  let offset = 0;
  let hasMore = true;
  for (let page = 0; page < 100 && hasMore; page++) {
    const data = await client.callTool('list_memos', {
      notebookId: NOTEBOOK_ID,
      limit: 100,
      offset,
      includeContent: true,
    });
    const list = Array.isArray(data?.memos) ? data.memos : [];
    memos.push(...list);
    if (!list.length || !data?.hasMore) break;
    const next = Number.isFinite(data.nextOffset) ? data.nextOffset : offset + list.length;
    if (next <= offset) break;
    offset = next;
    hasMore = true;
  }
  return memos.filter((m) => m && !m.isDeleted && (!m.notebookId || m.notebookId === NOTEBOOK_ID));
}

/* ───────────────────────── frontmatter 解析与规范化 ───────────────────────── */

function splitFrontmatter(content) {
  const normalized = String(content ?? '').replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n');
  const lines = normalized.split('\n');
  if (lines[0].trim() !== '---') return null;
  let close = -1;
  for (let i = 1; i < lines.length; i++) {
    if (lines[i].trim() === '---') {
      close = i;
      break;
    }
  }
  if (close === -1) return null;
  return { lines: lines.slice(1, close), body: lines.slice(close + 1).join('\n') };
}

function parseScalar(raw) {
  const s = String(raw ?? '').trim();
  if (s === '') return '';
  if (s.startsWith('"') && s.endsWith('"') && s.length >= 2) {
    try {
      return JSON.parse(s);
    } catch {
      return s.slice(1, -1);
    }
  }
  if (s.startsWith("'") && s.endsWith("'") && s.length >= 2) {
    return s.slice(1, -1).replace(/''/g, "'");
  }
  if (/^(true|false)$/i.test(s)) return s.toLowerCase() === 'true';
  if (/^(null|~)$/i.test(s)) return null;
  return s;
}

function parseFlowArray(inner) {
  const s = inner.trim();
  if (!s) return [];
  const items = [];
  let cur = '';
  let quote = null;
  for (let i = 0; i < s.length; i++) {
    const ch = s[i];
    if (quote) {
      cur += ch;
      if (quote === '"' && ch === '\\' && i + 1 < s.length) {
        cur += s[++i];
        continue;
      }
      if (quote === "'" && ch === "'" && s[i + 1] === "'") {
        cur += s[++i];
        continue;
      }
      if (ch === quote) quote = null;
    } else if (ch === '"' || ch === "'") {
      quote = ch;
      cur += ch;
    } else if (ch === ',') {
      items.push(cur);
      cur = '';
    } else {
      cur += ch;
    }
  }
  if (cur.trim() !== '' || s.endsWith(',')) items.push(cur);
  return items.map((item) => parseScalar(item));
}

function parseFrontmatterLines(lines) {
  const data = {};
  for (let i = 0; i < lines.length; i++) {
    const raw = lines[i];
    const trimmed = raw.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;
    const m = raw.match(/^([A-Za-z0-9_-]+):(?:\s*(.*))?$/);
    if (!m) continue;
    const key = m[1];
    const valueRaw = (m[2] ?? '').trim();
    if (valueRaw === '') {
      const arr = [];
      let j = i + 1;
      while (j < lines.length) {
        const lm = lines[j].match(/^\s*-\s+(.*)$/);
        if (!lm) break;
        arr.push(parseScalar(lm[1]));
        j++;
      }
      if (arr.length) {
        data[key] = arr;
        i = j - 1;
      } else {
        data[key] = '';
      }
    } else if (valueRaw.startsWith('[') && valueRaw.endsWith(']')) {
      data[key] = parseFlowArray(valueRaw.slice(1, -1));
    } else {
      data[key] = parseScalar(valueRaw);
    }
  }
  return data;
}

function asString(v) {
  if (typeof v === 'string') return v.trim();
  if (v == null) return '';
  return String(v).trim();
}

function asBool(v, fallback = false) {
  if (typeof v === 'boolean') return v;
  if (typeof v === 'number') return v !== 0;
  if (typeof v === 'string') {
    const s = v.trim().toLowerCase();
    if (['true', 'yes', '1'].includes(s)) return true;
    if (['false', 'no', '0'].includes(s)) return false;
  }
  return fallback;
}

function asTags(v, fallback) {
  if (Array.isArray(v)) return v.map(asString).filter(Boolean);
  if (typeof v === 'string' && v.trim()) return v.split(/[,，]/).map(asString).filter(Boolean);
  if (Array.isArray(fallback)) return fallback.map(asString).filter(Boolean);
  return [];
}

function toDateString(value, fallbackIso) {
  if (value instanceof Date && !Number.isNaN(value.getTime())) return value.toISOString().slice(0, 10);
  if (typeof value === 'string') {
    const s = value.trim();
    const m = s.match(/^(\d{4}-\d{2}-\d{2})/);
    if (m) return m[1];
    const d = new Date(s);
    if (!Number.isNaN(d.getTime())) return d.toISOString().slice(0, 10);
  }
  if (typeof value === 'number') {
    const d = new Date(value);
    if (!Number.isNaN(d.getTime())) return d.toISOString().slice(0, 10);
  }
  if (fallbackIso) {
    const m = String(fallbackIso).match(/^(\d{4}-\d{2}-\d{2})/);
    if (m) return m[1];
  }
  return new Date().toISOString().slice(0, 10);
}

function plainExcerpt(body) {
  const text = String(body || '')
    .split('\n')
    .map((line) => line.trim())
    .filter((line) => line && !line.startsWith('#') && !line.startsWith('```') && !line.startsWith('|') && !line.startsWith('!['))
    .join(' ')
    .replace(/!\[[^\]]*\]\([^)]*\)/g, ' ')
    .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
    .replace(/[`*_~>]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  return text.slice(0, 120);
}

function normalizeSlug(v) {
  const s = asString(v).toLowerCase();
  if (!s) return '';
  if (/^[a-z0-9][a-z0-9._-]*$/.test(s) && !s.includes('..') && !s.endsWith('.')) return s;
  return '';
}

function yamlScalar(value, flow = false) {
  if (typeof value === 'boolean') return value ? 'true' : 'false';
  if (typeof value === 'number') return String(value);
  const s = String(value ?? '');
  if (s === '') return "''";
  const risky =
    /^[\s\-?:,[\]{}#&*!|>'"%@`]/.test(s) ||
    /\s$/.test(s) ||
    /:(?:\s|$)/.test(s) ||
    /\s#/.test(s) ||
    /[\n\r]/.test(s) ||
    /^(true|false|null|~)$/i.test(s) ||
    /^[-+]?\d+(?:\.\d+)?$/.test(s) ||
    (flow && /[,[\]{}]/.test(s));
  return risky ? JSON.stringify(s) : s;
}

function serializeFrontmatter(meta) {
  const lines = ['---'];
  lines.push(`title: ${yamlScalar(meta.title)}`);
  lines.push(`description: ${yamlScalar(meta.description)}`);
  lines.push(`pubDate: ${yamlScalar(meta.pubDate)}`);
  if (meta.updatedDate) lines.push(`updatedDate: ${yamlScalar(meta.updatedDate)}`);
  lines.push(`category: ${yamlScalar(meta.category)}`);
  lines.push(`tags: [${meta.tags.map((t) => yamlScalar(t, true)).join(', ')}]`);
  lines.push(`draft: ${meta.draft ? 'true' : 'false'}`);
  if (meta.featured) lines.push('featured: true');
  if (meta.cover) {
    lines.push(`cover: ${yamlScalar(meta.cover)}`);
    if (meta.coverAlt) lines.push(`coverAlt: ${yamlScalar(meta.coverAlt)}`);
    if (meta.coverPosition) lines.push(`coverPosition: ${yamlScalar(meta.coverPosition)}`);
  }
  lines.push('---');
  return lines.join('\n');
}

/**
 * 返回：
 * - { skip: 'no-frontmatter' }
 * - { skip: 'draft' }
 * - { skip: 'empty' }
 * - { meta, body, slug, title, memo }
 */
function buildArticle(memo) {
  const content = memo?.contentMarkdown ?? memo?.content ?? '';
  const split = splitFrontmatter(content);
  if (!split) return { skip: 'no-frontmatter' };
  const fm = parseFrontmatterLines(split.lines);
  if (asBool(fm.draft, false) || memo?.isArchived === true) return { skip: 'draft' };
  const body = split.body.replace(/^\n+/, '').trimEnd() + '\n';
  if (!body.trim()) return { skip: 'empty' };

  const title = asString(fm.title) || asString(memo.title) || '未命名文章';
  const description = asString(fm.description) || plainExcerpt(body) || title;
  const pubDate = toDateString(fm.pubDate, memo.createdAt);
  const updatedDate = fm.updatedDate ? toDateString(fm.updatedDate, '') : '';
  const category = asString(fm.category) || DEFAULT_CATEGORY;
  const tags = asTags(fm.tags, memo.tags);
  const cover = asString(fm.cover);
  const coverAlt = asString(fm.coverAlt);
  const coverPosition = asString(fm.coverPosition);
  const meta = {
    title,
    description,
    pubDate,
    updatedDate,
    category,
    tags,
    draft: false,
    featured: asBool(fm.featured, false),
    cover,
    coverAlt,
    coverPosition,
  };
  return {
    meta,
    body,
    slug: normalizeSlug(fm.slug),
    title,
    memo,
  };
}

const RESOURCE_URL_RE = /(?:https?:\/\/[^\s)"'<>]+)?\/api\/v1\/resources\/(res_[A-Za-z0-9]+)\/blob/g;
const EXTERNAL_MD_IMAGE_RE = /!\[([^\]]*)\]\((https?:\/\/[^\s)"'<>]+)(\s+"[^"]*")?\)/g;

function extFromMime(mime) {
  const map = {
    'image/png': '.png',
    'image/jpeg': '.jpg',
    'image/jpg': '.jpg',
    'image/webp': '.webp',
    'image/gif': '.gif',
    'image/svg+xml': '.svg',
    'image/avif': '.avif',
  };
  return map[mime] || '';
}

function extFromBuffer(buf) {
  if (!buf || !buf.length) return '';
  if (buf.length >= 8 && buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47) return '.png';
  if (buf.length >= 3 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return '.jpg';
  if (buf.length >= 6) {
    const head6 = buf.subarray(0, 6).toString('ascii');
    if (head6 === 'GIF89a' || head6 === 'GIF87a') return '.gif';
  }
  if (buf.length >= 12 && buf.subarray(0, 4).toString('ascii') === 'RIFF' && buf.subarray(8, 12).toString('ascii') === 'WEBP') {
    return '.webp';
  }
  if (buf.subarray(0, 16).toString('utf8').trimStart().toLowerCase().startsWith('<svg')) return '.svg';
  return '';
}

async function fetchResourceBytes(resourceId, ctx, cache) {
  if (cache.has(resourceId)) return cache.get(resourceId);
  const target = new URL(`/api/v1/resources/${resourceId}/blob`, ctx.origin).href;
  let lastErr = null;
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      const res = await fetch(target, {
        headers: { Authorization: `Bearer ${ctx.token}` },
        signal: AbortSignal.timeout(30000),
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const buf = Buffer.from(await res.arrayBuffer());
      const mime = (res.headers.get('content-type') || '').split(';')[0].trim().toLowerCase();
      const ext = extFromMime(mime) || extFromBuffer(buf) || '.bin';
      const info = { buf, ext };
      cache.set(resourceId, info);
      return info;
    } catch (err) {
      lastErr = err;
    }
  }
  throw new Error(`下载 EdgeEver 图片资源 ${resourceId} 失败：${lastErr?.message || lastErr}`);
}

async function fetchExternalImageBytes(url, cache) {
  const cacheKey = `url:${url}`;
  if (cache.has(cacheKey)) return cache.get(cacheKey);
  let lastErr = null;
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      const res = await fetch(url, {
        redirect: 'follow',
        headers: { 'User-Agent': 'Mozilla/5.0 (compatible; towardslight-blog-sync/1.0)' },
        signal: AbortSignal.timeout(30000),
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const buf = Buffer.from(await res.arrayBuffer());
      if (!buf.length) throw new Error('空响应');
      const mime = (res.headers.get('content-type') || '').split(';')[0].trim().toLowerCase();
      const ext = extFromBuffer(buf) || extFromMime(mime);
      if (!ext) throw new Error(`响应不是图片（${mime || '未知类型'}）`);
      const info = { buf, ext };
      cache.set(cacheKey, info);
      return info;
    } catch (err) {
      lastErr = err;
    }
  }
  throw new Error(`下载外链图片 ${url} 失败：${lastErr?.message || lastErr}`);
}

/**
 * 把正文里的图片本地化到 personal/posts/image/<文章>/：
 * 1. EdgeEver 粘贴图片是受保护相对地址 `/api/v1/resources/<id>/blob`（需 Bearer 令牌）；
 * 2. 外链图片（如 Gitee raw / 百度 bkimg，有防盗链或访问不稳定）也下载到仓库。
 * 下载成功后把正文地址改写为相对路径，由 Astro 作为本地资源打包；
 * 下载失败则保留原始链接并打印警告，不阻塞其他文章同步。
 */
async function localizeResourceImages(body, slugDir, ctx, cache, stats) {
  const images = [];
  const writeImage = (rel, buf) => {
    const abs = path.join(POSTS_DIR, rel);
    const existing = fs.existsSync(abs) ? fs.readFileSync(abs) : null;
    if (!existing || !existing.equals(buf)) {
      if (!DRY_RUN) {
        fs.mkdirSync(path.dirname(abs), { recursive: true });
        fs.writeFileSync(abs, buf);
      }
      stats.imagesWritten.push(rel);
    }
    images.push(rel);
  };

  // 1) EdgeEver 资源图片
  const ids = [];
  for (const match of body.matchAll(RESOURCE_URL_RE)) {
    if (!ids.includes(match[1])) ids.push(match[1]);
  }
  const replacements = new Map();
  for (const id of ids) {
    let info;
    try {
      info = await fetchResourceBytes(id, ctx, cache);
    } catch (err) {
      console.warn(`[sync-edgeever-posts] 警告：${err.message}（保留原始链接）`);
      stats.warnings.push(err.message);
      continue;
    }
    const rel = `image/${slugDir}/${id}${info.ext}`;
    writeImage(rel, info.buf);
    replacements.set(id, rel);
  }
  let rewritten = body.replace(RESOURCE_URL_RE, (match, id) => replacements.get(id) ?? match);

  // 2) 外链 Markdown 图片
  const extUrls = [];
  for (const match of rewritten.matchAll(EXTERNAL_MD_IMAGE_RE)) {
    if (!extUrls.includes(match[2])) extUrls.push(match[2]);
  }
  const extReplacements = new Map();
  for (const url of extUrls) {
    const hash = createHash('sha1').update(url).digest('hex').slice(0, 10);
    let info;
    try {
      info = await fetchExternalImageBytes(url, cache);
    } catch (err) {
      // 当前网络无法下载（如本机访问 Gitee raw 被重置），但仓库里可能已有上次
      // 同步（如 GitHub Actions 网络）下载好的文件；按 URL hash 复用，避免误删已本地化图片。
      const relDir = path.join(POSTS_DIR, 'image', slugDir);
      let existingRel = null;
      try {
        const prefix = `ext_${hash}.`;
        const hit = fs.existsSync(relDir) ? fs.readdirSync(relDir).find((f) => f.startsWith(prefix)) : null;
        if (hit) existingRel = `image/${slugDir}/${hit}`;
      } catch {
        /* 目录不存在或不可读 */
      }
      if (existingRel) {
        extReplacements.set(url, existingRel);
        images.push(existingRel);
        console.warn(`[sync-edgeever-posts] 提示：${err.message}，复用已本地化文件 ${existingRel}`);
        continue;
      }
      console.warn(`[sync-edgeever-posts] 警告：${err.message}（保留原始链接）`);
      stats.warnings.push(err.message);
      continue;
    }
    const rel = `image/${slugDir}/ext_${hash}${info.ext}`;
    writeImage(rel, info.buf);
    extReplacements.set(url, rel);
  }
  if (extReplacements.size) {
    rewritten = rewritten.replace(EXTERNAL_MD_IMAGE_RE, (match, alt, url, title) => {
      const local = extReplacements.get(url);
      return local ? `![${alt}](${local}${title || ''})` : match;
    });
  }
  return { body: rewritten, images };
}

/* ───────────────────────── manifest 与文件同步 ───────────────────────── */

function readManifest() {
  try {
    const parsed = JSON.parse(fs.readFileSync(MANIFEST_PATH, 'utf8'));
    if (parsed && typeof parsed === 'object' && parsed.posts && typeof parsed.posts === 'object') {
      return { version: 1, notebookId: parsed.notebookId || NOTEBOOK_ID, posts: parsed.posts };
    }
  } catch {
    /* 无 manifest 或格式损坏时按空处理 */
  }
  return { version: 1, notebookId: NOTEBOOK_ID, posts: {} };
}

function safePostFile(file) {
  return typeof file === 'string' && /^[A-Za-z0-9][A-Za-z0-9._-]*\.md$/.test(file) && !file.includes('..');
}

function ensurePostsDir() {
  if (!fs.existsSync(POSTS_DIR)) {
    if (!DRY_RUN) fs.mkdirSync(POSTS_DIR, { recursive: true });
  }
}

async function sync(memos, edgeever) {
  const oldManifest = readManifest();
  const oldPosts = oldManifest.posts;
  const stats = { imagesWritten: [], warnings: [] };
  const resourceCache = new Map();
  const oldFiles = new Set(
    Object.values(oldPosts)
      .map((e) => e?.file)
      .filter((f) => safePostFile(f)),
  );

  const sorted = [...memos].sort((a, b) => {
    const ta = String(a.createdAt || '');
    const tb = String(b.createdAt || '');
    if (ta !== tb) return ta < tb ? -1 : 1;
    return String(a.id).localeCompare(String(b.id));
  });

  const skippedDraft = [];
  const skippedNoFm = [];
  const skippedEmpty = [];
  const articles = [];
  for (const memo of sorted) {
    const article = buildArticle(memo);
    if (article.skip === 'draft') {
      skippedDraft.push(memo.title || memo.id);
      continue;
    }
    if (article.skip === 'no-frontmatter') {
      skippedNoFm.push(memo.title || memo.id);
      continue;
    }
    if (article.skip === 'empty') {
      skippedEmpty.push(memo.title || memo.id);
      continue;
    }
    articles.push(article);
  }

  ensurePostsDir();

  const usedFiles = new Set();
  const desired = new Map(); // memoId -> { file, content, article }
  for (const article of articles) {
    const memo = article.memo;
    const base = article.slug || memo.id;
    const oldFile = oldPosts[memo.id]?.file;
    const shortId = String(memo.id).replace(/^memo_/, '').slice(0, 6);
    let filename = `${base}.md`;
    let attempt = 0;
    while (true) {
      const conflictDesired = usedFiles.has(filename);
      const ownedByThisMemo = oldFile === filename;
      const existsOnDisk = fs.existsSync(path.join(POSTS_DIR, filename));
      // 已存在的文件只允许覆盖本 memo 之前同步生成的它；手写文章/其他来源文件一律避让
      const conflictDisk = existsOnDisk && !ownedByThisMemo && !oldFiles.has(filename);
      const conflictOldOther = Object.entries(oldPosts).some(([id, e]) => id !== memo.id && e?.file === filename);
      if (!conflictDesired && !conflictDisk && !conflictOldOther) break;
      attempt++;
      if (attempt > 20) throw new Error(`无法为 ${memo.id} 找到可用文件名（base=${base}）`);
      filename = `${base}-${shortId}${attempt > 1 ? `-${attempt}` : ''}.md`;
    }
    if (!article.slug) {
      if (oldPosts[memo.id]?.file) filename = oldPosts[memo.id].file;
    }
    usedFiles.add(filename);
    const slugDir = filename.replace(/\.md$/i, '');
    const localized = await localizeResourceImages(article.body, slugDir, edgeever, resourceCache, stats);
    const content = `${serializeFrontmatter(article.meta)}\n\n${localized.body}`;
    desired.set(memo.id, {
      file: filename,
      content,
      images: localized.images,
      title: article.title,
      slug: article.slug || undefined,
      updatedAt: memo.updatedAt || memo.createdAt || undefined,
    });
  }

  const changed = [];
  const removed = [];
  const created = [];
  for (const [memoId, entry] of desired) {
    const target = path.join(POSTS_DIR, entry.file);
    const existing = fs.existsSync(target) ? fs.readFileSync(target, 'utf8') : null;
    if (existing === entry.content) continue;
    if (!DRY_RUN) fs.writeFileSync(target, entry.content, 'utf8');
    if (existing === null) created.push(entry.file);
    else changed.push(entry.file);
  }

  const finalFiles = new Set([...desired.values()].map((e) => e.file));
  for (const [memoId, oldEntry] of Object.entries(oldPosts)) {
    const oldFile = oldEntry?.file;
    if (!safePostFile(oldFile)) continue;
    const stillUsed = desired.get(memoId)?.file === oldFile;
    if (stillUsed) continue;
    if (finalFiles.has(oldFile)) continue;
    const target = path.join(POSTS_DIR, oldFile);
    if (fs.existsSync(target)) {
      if (!DRY_RUN) fs.rmSync(target, { force: true });
      removed.push(oldFile);
    }
  }

  const finalImages = new Set([...desired.values()].flatMap((e) => e.images || []));
  const safeImagePath = (rel) =>
    typeof rel === 'string' && /^image\/[A-Za-z0-9._-]+\/[A-Za-z0-9._-]+$/.test(rel) && !rel.includes('..');
  const removedImages = new Set();
  for (const oldEntry of Object.values(oldPosts)) {
    const oldImages = Array.isArray(oldEntry?.images) ? oldEntry.images : [];
    for (const rel of oldImages) {
      if (!safeImagePath(rel) || finalImages.has(rel) || removedImages.has(rel)) continue;
      const abs = path.join(POSTS_DIR, rel);
      if (fs.existsSync(abs)) {
        if (!DRY_RUN) {
          fs.rmSync(abs, { force: true });
          const dir = path.dirname(abs);
          try {
            if (fs.readdirSync(dir).length === 0) fs.rmdirSync(dir);
          } catch {
            /* 目录非空或已不存在 */
          }
        }
        removedImages.add(rel);
      }
    }
  }

  const newManifest = { version: 1, notebookId: NOTEBOOK_ID, posts: {} };
  const sortedDesired = [...desired.entries()].sort((a, b) => {
    const fa = a[1].file;
    const fb = b[1].file;
    return fa < fb ? -1 : fa > fb ? 1 : 0;
  });
  for (const [memoId, entry] of sortedDesired) {
    const record = { file: entry.file };
    if (entry.slug) record.slug = entry.slug;
    if (entry.title) record.title = entry.title;
    if (entry.updatedAt) record.updatedAt = entry.updatedAt;
    if (entry.images?.length) record.images = entry.images;
    newManifest.posts[memoId] = record;
  }
  const manifestText = `${JSON.stringify(newManifest, null, 2)}\n`;
  const oldManifestText = fs.existsSync(MANIFEST_PATH) ? fs.readFileSync(MANIFEST_PATH, 'utf8') : null;
  const manifestChanged = oldManifestText !== manifestText;
  if (manifestChanged && !DRY_RUN) {
    fs.mkdirSync(path.dirname(MANIFEST_PATH), { recursive: true });
    fs.writeFileSync(MANIFEST_PATH, manifestText, 'utf8');
  }

  const prefix = DRY_RUN ? '[dry-run] ' : '';
  log(`${prefix}读取 EdgeEver 笔记 ${memos.length} 条，待同步文章 ${desired.size} 篇`);
  for (const f of created) log(`${prefix}新增：personal/posts/${f}`);
  for (const f of changed) log(`${prefix}更新：personal/posts/${f}`);
  for (const f of removed) log(`${prefix}删除：personal/posts/${f}`);
  if (stats.imagesWritten.length) log(`${prefix}图片写入 ${stats.imagesWritten.length} 个：${stats.imagesWritten.join('、')}`);
  if (removedImages.size) log(`${prefix}图片删除 ${removedImages.size} 个：${[...removedImages].join('、')}`);
  if (skippedDraft.length) log(`${prefix}草稿跳过 ${skippedDraft.length} 条：${skippedDraft.join('、')}`);
  if (skippedNoFm.length) log(`${prefix}无 frontmatter 跳过 ${skippedNoFm.length} 条：${skippedNoFm.join('、')}`);
  if (skippedEmpty.length) log(`${prefix}正文为空跳过 ${skippedEmpty.length} 条：${skippedEmpty.join('、')}`);
  if (!created.length && !changed.length && !removed.length && !stats.imagesWritten.length && !removedImages.size && !manifestChanged) {
    log(`${prefix}没有变化`);
  } else if (manifestChanged) {
    log(`${prefix}更新同步记录：personal/.edgeever-posts.json`);
  }
  return { created, changed, removed, imagesWritten: stats.imagesWritten, imagesRemoved: [...removedImages], manifestChanged };
}

async function main() {
  const { url, token } = resolveEdgeEverConfig();
  const client = new EdgeEverMcpClient(url, token);
  await client.initialize();
  const memos = await fetchNotebookMemos(client);
  const origin = new URL(url).origin;
  await sync(memos, { url, token, origin });
}

main().catch((err) => {
  console.error(`[sync-edgeever-posts] 失败：${err?.message || err}`);
  process.exit(1);
});
