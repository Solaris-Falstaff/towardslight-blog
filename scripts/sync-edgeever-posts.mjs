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
 *   node scripts/sync-edgeever-posts.mjs [--dry-run] [--force]
 *   --force  允许在本次同步中清空或大幅减少已发布文章（绕过同步保护，用于有意清空博客）
 *
 * 环境变量：
 *   EDGEEVER_TOKEN      EdgeEver MCP Bearer token（GitHub Actions 里用 Repository secret）
 *   EDGEEVER_MCP_URL    可选，默认 https://edgeever.solaris-falstaff.com/mcp
 *   EDGEEVER_NOTEBOOK_ID 可选，默认使用「AI AGENTS → 网站与博客 → 博客文章」笔记本
 *   SYNC_ALLOW_PRUNE    设为 1/true 等价于 --force（workflow_dispatch 的 allow_prune 勾选项会设置它）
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
const ALLOW_PRUNE =
  process.argv.includes('--force') ||
  ['1', 'true', 'yes'].includes(String(process.env.SYNC_ALLOW_PRUNE || '').trim().toLowerCase());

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
  for (let page = 0; page < 100; page++) {
    const data = await client.callTool('list_memos', {
      notebookId: NOTEBOOK_ID,
      limit: 100,
      offset,
      includeContent: true,
    });
    // 上游结构异常时不能静默当空数组，否则会把全站文章当成“已删除”
    if (!data || typeof data !== 'object' || !Array.isArray(data.memos)) {
      throw new Error('EdgeEver list_memos 返回结构异常：缺少 memos 数组，已中止同步');
    }
    const list = data.memos;
    memos.push(...list);
    if (!data.hasMore) break;
    if (!list.length) {
      throw new Error(`EdgeEver list_memos 分页异常：hasMore=true 但第 ${page + 1} 页为空，已中止同步`);
    }
    const next = Number.isFinite(data.nextOffset) ? data.nextOffset : offset + list.length;
    if (!(next > offset)) {
      throw new Error(`EdgeEver list_memos 分页异常：nextOffset=${next} 未前进（offset=${offset}），已中止同步`);
    }
    offset = next;
    if (page === 99) {
      throw new Error('EdgeEver list_memos 分页超过 100 页，已中止同步');
    }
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

/** 去掉 YAML 未加引号值后面的行内注释（引号内的 # 保留） */
function stripInlineComment(raw) {
  const s = String(raw ?? '');
  let quote = null;
  for (let i = 0; i < s.length; i++) {
    const ch = s[i];
    if (quote) {
      if (quote === '"' && ch === '\\') {
        i++;
        continue;
      }
      if (ch === quote) {
        if (quote === "'" && s[i + 1] === "'") {
          i++;
          continue;
        }
        quote = null;
      }
      continue;
    }
    if (ch === '"' || ch === "'") {
      quote = ch;
      continue;
    }
    if (ch === '#' && (i === 0 || /\s/.test(s[i - 1]))) {
      return s.slice(0, i).trimEnd();
    }
  }
  return s.trimEnd();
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
    const valueRaw = stripInlineComment((m[2] ?? '').trim()).trim();
    if (/^[|>][+-]?\d*$/.test(valueRaw)) {
      // 多行块标量（description: | / > 等）
      const style = valueRaw[0];
      const chomp = valueRaw.includes('-') ? 'strip' : valueRaw.includes('+') ? 'keep' : 'clip';
      let j = i + 1;
      let baseIndent = null;
      const blockLines = [];
      while (j < lines.length) {
        const line = lines[j];
        if (line.trim() === '') {
          blockLines.push('');
          j++;
          continue;
        }
        const indent = line.match(/^\s*/)[0].length;
        if (indent === 0) break;
        if (baseIndent === null) baseIndent = indent;
        blockLines.push(line.slice(Math.min(indent, baseIndent)));
        j++;
      }
      while (blockLines.length && blockLines[blockLines.length - 1] === '') blockLines.pop();
      let text;
      if (style === '|') {
        text = blockLines.join('\n');
      } else {
        text = '';
        for (let k = 0; k < blockLines.length; k++) {
          const line = blockLines[k];
          if (line === '') {
            text = text.replace(/ $/, '') + '\n';
          } else {
            if (text && !text.endsWith('\n')) text += ' ';
            text += line;
          }
        }
      }
      if (chomp !== 'strip' && text && !text.endsWith('\n')) text += '\n';
      if (chomp === 'keep' && text.endsWith('\n')) text += '\n';
      data[key] = text;
      i = j - 1;
      continue;
    }
    if (valueRaw === '') {
      const arr = [];
      let j = i + 1;
      while (j < lines.length) {
        const lm = lines[j].match(/^\s*-\s+(.*)$/);
        if (!lm) break;
        arr.push(parseScalar(stripInlineComment(lm[1])));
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

/** draft 字段只有明确的 false/no/0 才视为已发布；无法识别时保守按草稿处理 */
function parseDraftFlag(v) {
  if (typeof v === 'boolean') return v;
  const s = String(v ?? '').trim().toLowerCase();
  if (['true', 'yes', '1'].includes(s)) return true;
  if (['false', 'no', '0'].includes(s)) return false;
  return true;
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
  const draft = fm.draft === undefined ? false : parseDraftFlag(fm.draft);
  if (draft || memo?.isArchived === true) return { skip: 'draft' };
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
  const rawSlug = asString(fm.slug);
  const slug = normalizeSlug(rawSlug);
  if (rawSlug && !slug) {
    console.warn(`[sync-edgeever-posts] 警告：文章「${title}」的 slug "${rawSlug}" 不合法，已回退为 memo id 文件名`);
  }
  return {
    meta,
    body,
    slug,
    title,
    memo,
  };
}

const RESOURCE_URL_RE = /(?:https?:\/\/[^\s)"'<>]+)?\/api\/v1\/resources\/(res_[A-Za-z0-9]+)\/blob/g;
const EXTERNAL_MD_IMAGE_RE = /!\[([^\]]*)\]\((https?:\/\/[^\s)"'<>]+)(\s+(?:"[^"]*"|'[^']*'|\([^)]*\)))?\)/g;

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

/** 原子写文件：先写同目录临时文件再 rename，避免进程中断留下半文件 */
function writeFileAtomic(file, data) {
  const dir = path.dirname(file);
  fs.mkdirSync(dir, { recursive: true });
  const tmp = path.join(dir, `.${path.basename(file)}.tmp-${process.pid}`);
  try {
    fs.writeFileSync(tmp, data);
    fs.renameSync(tmp, file);
  } catch (err) {
    try {
      fs.rmSync(tmp, { force: true });
    } catch {
      /* 清理临时文件失败可忽略 */
    }
    throw err;
  }
}

/**
 * 把围栏代码块和行内代码替换成占位符，后续图片地址改写只作用于普通正文，
 * 避免破坏文章里展示的代码/示例。restore() 恢复原样。
 */
function maskCodeRegions(body) {
  const saved = [];
  const makePlaceholder = (text) => {
    const ph = `\uE000CODE${saved.length}\uE000`;
    saved.push({ ph, text });
    return ph;
  };
  const lines = String(body).split('\n');
  const out = [];
  let fence = null;
  let buf = [];
  for (const line of lines) {
    if (fence) {
      buf.push(line);
      const close = line.match(/^\s{0,3}(`+|~+)\s*$/);
      if (close && close[1][0] === fence.char && close[1].length >= fence.len) {
        out.push(makePlaceholder(buf.join('\n')));
        buf = [];
        fence = null;
      }
      continue;
    }
    const open = line.match(/^\s{0,3}(`{3,}|~{3,})/);
    if (open) {
      fence = { char: open[1][0], len: open[1].length };
      buf = [line];
      continue;
    }
    out.push(line);
  }
  if (fence) out.push(makePlaceholder(buf.join('\n')));
  let text = out.join('\n');
  text = text.replace(/(`+)([^`]*?)\1/g, (match) => makePlaceholder(match));
  return {
    text,
    restore(value) {
      let result = String(value);
      for (const item of saved) {
        result = result.split(item.ph).join(item.text);
      }
      return result;
    },
  };
}

function findLocalImage(slugDir, prefix) {
  const dir = path.join(POSTS_DIR, 'image', slugDir);
  let names;
  try {
    names = fs.readdirSync(dir);
  } catch {
    return null;
  }
  const hit = names.find((f) => f.startsWith(prefix) && /^[A-Za-z0-9._-]+$/.test(f));
  return hit ? `image/${slugDir}/${hit}` : null;
}

/**
 * 把正文里的图片本地化到 personal/posts/image/<文章>/：
 * 1. EdgeEver 资源图片是受保护相对地址 `/api/v1/resources/<id>/blob`（需 Bearer 令牌）。
 *    仓库已有同名本地文件时直接复用（资源 ID 内容不可变）；本地缺失且下载失败则抛错中止同步，
 *    绝不把无法访问的受保护地址发布到博客，也不会顺带删掉旧的本地图片。
 * 2. 外链图片（如 Gitee raw / 百度 bkimg）下载到仓库；仓库已有 `ext_<hash>.*` 时直接复用，
 *    不再每次同步重复请求图床。首次下载失败保留原始链接（rehype 已加 no-referrer）并警告。
 * 3. 围栏代码块/行内代码里的地址不改写；代码外若用 HTML <img> 引用 EdgeEver 资源会抛错提示。
 */
async function localizeResourceImages(body, slugDir, ctx, cache, stats) {
  const images = [];
  const writeImage = (rel, buf) => {
    const abs = path.join(POSTS_DIR, rel);
    const existing = fs.existsSync(abs) ? fs.readFileSync(abs) : null;
    if (!existing || !existing.equals(buf)) {
      if (!DRY_RUN) writeFileAtomic(abs, buf);
      stats.imagesWritten.push(rel);
    }
    images.push(rel);
  };

  const masked = maskCodeRegions(body);
  const scanText = masked.text;

  for (const m of scanText.matchAll(/<img\b[^>]*>/gi)) {
    if (/\/api\/v1\/resources\//.test(m[0])) {
      throw new Error(
        '正文包含 HTML <img> 引用 EdgeEver 资源图片，无法本地化；请改用 Markdown 图片语法后重新同步'
      );
    }
  }

  // 1) EdgeEver 资源图片
  const ids = [];
  for (const match of scanText.matchAll(RESOURCE_URL_RE)) {
    if (!ids.includes(match[1])) ids.push(match[1]);
  }
  const replacements = new Map();
  for (const id of ids) {
    const existingRel = findLocalImage(slugDir, `${id}.`);
    if (existingRel) {
      replacements.set(id, existingRel);
      images.push(existingRel);
      continue;
    }
    let info;
    try {
      info = await fetchResourceBytes(id, ctx, cache);
    } catch (err) {
      throw new Error(`${err.message}（已中止同步，避免发布无法访问的坏链接）`);
    }
    const rel = `image/${slugDir}/${id}${info.ext}`;
    writeImage(rel, info.buf);
    replacements.set(id, rel);
  }
  let rewritten = scanText.replace(RESOURCE_URL_RE, (match, id) => replacements.get(id) ?? match);

  // 2) 外链 Markdown 图片
  const extUrls = [];
  for (const match of rewritten.matchAll(EXTERNAL_MD_IMAGE_RE)) {
    if (!extUrls.includes(match[2])) extUrls.push(match[2]);
  }
  const extReplacements = new Map();
  for (const url of extUrls) {
    const hash = createHash('sha1').update(url).digest('hex').slice(0, 10);
    const existingRel = findLocalImage(slugDir, `ext_${hash}.`);
    if (existingRel) {
      extReplacements.set(url, existingRel);
      images.push(existingRel);
      continue;
    }
    let info;
    try {
      info = await fetchExternalImageBytes(url, cache);
    } catch (err) {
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
  return { body: masked.restore(rewritten), images };
}

/* ───────────────────────── manifest 与文件同步 ───────────────────────── */

function readManifest() {
  if (!fs.existsSync(MANIFEST_PATH)) {
    return { version: 1, notebookId: NOTEBOOK_ID, posts: {} };
  }
  let parsed;
  try {
    parsed = JSON.parse(fs.readFileSync(MANIFEST_PATH, 'utf8'));
  } catch (err) {
    throw new Error(`同步记录 personal/.edgeever-posts.json 解析失败：${err.message}（已中止同步）`);
  }
  if (
    !parsed ||
    typeof parsed !== 'object' ||
    !parsed.posts ||
    typeof parsed.posts !== 'object' ||
    Array.isArray(parsed.posts)
  ) {
    throw new Error('同步记录 personal/.edgeever-posts.json 结构异常：缺少 posts 对象（已中止同步）');
  }
  return { version: 1, notebookId: parsed.notebookId || NOTEBOOK_ID, posts: parsed.posts };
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

  // 防护：上游返回空/异常时绝不把旧文章、旧图片和 manifest 清空
  const oldPostCount = Object.keys(oldPosts).length;
  if (!ALLOW_PRUNE && oldPostCount > 0) {
    const tooFew = articles.length === 0 || (oldPostCount >= 4 && articles.length * 2 < oldPostCount);
    if (tooFew) {
      throw new Error(
        `同步保护中止：已有 ${oldPostCount} 篇已发布文章，但本次从 EdgeEver 只解析出 ${articles.length} 篇。` +
          `请先检查 EdgeEver 是否正常；若确实要清空或大幅下架文章，请本地运行加 --force，或在 GitHub Actions 手动触发时勾选 allow_prune。`
      );
    }
  }

  ensurePostsDir();

  const usedFiles = new Set();
  const desired = new Map(); // memoId -> { file, content, article }
  for (const article of articles) {
    const memo = article.memo;
    const oldEntry = oldPosts[memo.id];
    const oldFile = safePostFile(oldEntry?.file) ? oldEntry.file : null;
    const oldFileTakenByOther = Boolean(
      oldFile && Object.entries(oldPosts).some(([id, e]) => id !== memo.id && e?.file === oldFile)
    );
    // 已有记录且 slug 未变时保留原文件名（含历史上因冲突生成的 <slug>-<shortId>.md），避免 URL 漂移
    const canKeepOldFile =
      oldFile &&
      !usedFiles.has(oldFile) &&
      !oldFileTakenByOther &&
      (!article.slug || oldEntry?.slug === article.slug);
    let filename;
    const shortId =
      String(memo.id).replace(/^memo_/, '').replace(/[^A-Za-z0-9_-]/g, '').slice(0, 6) || 'post';
    if (canKeepOldFile) {
      filename = oldFile;
    } else {
      const memoIdSafe =
        /^[A-Za-z0-9][A-Za-z0-9._-]*$/.test(String(memo.id)) &&
        !String(memo.id).includes('..') &&
        !String(memo.id).endsWith('.');
      const base = article.slug || (memoIdSafe ? String(memo.id) : `post-${shortId}`);
      let candidate = `${base}.md`;
      let attempt = 0;
      while (true) {
        const conflictDesired = usedFiles.has(candidate);
        const ownedByThisMemo = oldFile === candidate;
        const existsOnDisk = fs.existsSync(path.join(POSTS_DIR, candidate));
        // 已存在的文件只允许覆盖本 memo 之前同步生成的它；手写文章/其他来源文件一律避让
        const conflictDisk = existsOnDisk && !ownedByThisMemo && !oldFiles.has(candidate);
        const conflictOldOther = Object.entries(oldPosts).some(([id, e]) => id !== memo.id && e?.file === candidate);
        if (!conflictDesired && !conflictDisk && !conflictOldOther) break;
        attempt++;
        if (attempt > 20) throw new Error(`无法为 ${memo.id} 找到可用文件名（base=${base}）`);
        candidate = `${base}-${shortId}${attempt > 1 ? `-${attempt}` : ''}.md`;
      }
      filename = candidate;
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
    if (!DRY_RUN) writeFileAtomic(target, entry.content);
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
    writeFileAtomic(MANIFEST_PATH, manifestText);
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

const isDirectRun =
  Boolean(process.argv[1]) && path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url));

if (isDirectRun) {
  main().catch((err) => {
    console.error(`[sync-edgeever-posts] 失败：${err?.message || err}`);
    process.exit(1);
  });
}

export { buildArticle, parseFrontmatterLines, splitFrontmatter, localizeResourceImages };
