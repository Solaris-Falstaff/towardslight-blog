/** 链接分组的整色色调:不配=中性;配了整组浸染为该色。纪律:彩色分组不超过 3 个 */
export type LinkGroupTone = 'accent' | 'contrast' | 'steel';

export interface LinkGroupDef {
  /** 供链接的 group 字段引用,构建期类型校验 */
  id: string;
  /** 页面显示名 */
  label: string;
  description: string;
  tone?: LinkGroupTone;
}

// 原始模板链接参考保留在 personal.template/links.ts（已加入 .gitignore，不参与构建）。
/** 链接分组:id 供链接的 group 字段引用,label 为页面显示名;tone 给整组浸染色调 */
export const linkGroups = [
  { id: 'site', label: 'Site', description: '本站与个人仓库', tone: 'accent' },
  { id: 'code', label: 'Code', description: '代码托管与开源项目', tone: 'steel' },
  { id: 'build', label: 'Build', description: '构建本站与日常项目的工具链', tone: 'contrast' },
  { id: 'explore', label: 'Explore', description: '学习与查证的去处' },
  { id: 'write', label: 'Write', description: '写作平台与笔记工具', tone: 'steel' },
  { id: 'tools', label: 'Tools', description: '日常在用的软件' },
] as const satisfies readonly LinkGroupDef[];

export type LinkGroupId = (typeof linkGroups)[number]['id'];

export interface TechLink {
  title: string;
  description: string;
  href: string;
  /** 必须是 linkGroups 里声明过的 id;拼错会在类型检查和构建期同时报错 */
  group: LinkGroupId;
  icon?: string;
  external?: boolean;
  featured?: boolean;
  /** 首页「常用去处」展示,与 featured 独立;最多 3 个,超出构建期只取前 3 */
  home?: boolean;
  status?: string;
}

export const techLinks: TechLink[] = [
  {
    title: 'Solaris 的个人博客',
    description: '本站首页，记录代码与文字的地方',
    href: 'https://www.solaris-falstaff.com/',
    group: 'site',
    icon: 'home',
    external: true,
    featured: true,
    home: true,
  },
  {
    title: 'GitHub',
    description: '我的代码与开源项目',
    href: 'https://github.com/Solaris-Falstaff',
    group: 'code',
    icon: 'github',
    external: true,
    featured: true,
    home: true,
    status: '每天使用',
  },
  {
    title: '博客仓库',
    description: '本站的 Astro 源码仓库',
    href: 'https://github.com/Solaris-Falstaff/towardslight-blog',
    group: 'code',
    icon: 'database',
    external: true,
    featured: true,
    home: true,
    status: '本站源码',
  },
  {
    title: 'Astro',
    description: '这个博客现在跑在它上面，内容优先，交付的 JS 很少',
    href: 'https://astro.build',
    group: 'build',
    icon: 'rocket',
    external: true,
    featured: true,
    status: '本站使用',
  },
  {
    title: 'Vite',
    description: '日常项目的默认构建工具，快得理所当然',
    href: 'https://vite.dev',
    group: 'build',
    icon: 'zap',
    external: true,
  },
  {
    title: 'MDN Web Docs',
    description: '查 Web API 的第一站，比任何二手教程都可靠',
    href: 'https://developer.mozilla.org',
    group: 'explore',
    icon: 'book-open',
    external: true,
    featured: true,
  },
  {
    title: 'web.dev',
    description: '性能和可用性相关的系统文章，常翻常新',
    href: 'https://web.dev',
    group: 'explore',
    icon: 'compass',
    external: true,
  },
  {
    title: 'Hacker News',
    description: '每天扫一眼标题，深读靠运气',
    href: 'https://news.ycombinator.com',
    group: 'explore',
    icon: 'message-square',
    external: true,
  },
  {
    title: 'V2EX',
    description: '中文技术社区，看大家折腾什么东西',
    href: 'https://www.v2ex.com',
    group: 'explore',
    icon: 'messages-square',
    external: true,
  },
  {
    title: 'Obsidian',
    description: '文章草稿都在本地 Markdown 里，先写好再发布',
    href: 'https://obsidian.md',
    group: 'write',
    icon: 'notebook-pen',
    external: true,
    status: '主力笔记',
  },
  {
    title: '少数派',
    description: '写长文时会参考它的排版和节奏',
    href: 'https://sspai.com',
    group: 'write',
    icon: 'pen-line',
    external: true,
  },
  {
    title: 'Raycast',
    description: '启动器、剪贴板历史、窗口管理，一个顶好几个',
    href: 'https://www.raycast.com',
    group: 'tools',
    icon: 'command',
    external: true,
  },
  {
    title: 'Excalidraw',
    description: '画架构草图和手示意图，不需要好看，需要快',
    href: 'https://excalidraw.com',
    group: 'tools',
    icon: 'pen-tool',
    external: true,
  },
];

// 构建期校验:group 引用了未声明的分组 id 时直接报错,避免链接静默消失
const declaredGroups = new Set<string>(linkGroups.map((g) => g.id));
for (const link of techLinks) {
  if (!declaredGroups.has(link.group)) {
    throw new Error(`[links] "${link.title}" 的 group "${link.group}" 未在 linkGroups 中声明`);
  }
}

export function linksByGroup() {
  return linkGroups.map((g) => ({ ...g, links: techLinks.filter((l) => l.group === g.id) }));
}
