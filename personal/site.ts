export interface FlipItem {
  icon: string;
  text: string;
  href?: string;
}

export interface FlipPanel {
  label: string;
  items: FlipItem[];
}

// 这里是 Solaris 的个人档案配置。
// 原始模板参考保留在 personal.template/site.ts（已加入 .gitignore，不参与构建）。
export const site = {
  // 站点名称：中文名 / 英文名
  siteName: '索拉里斯之声',
  /** 站点完整 URL(影响 RSS/canonical);部署时可用 SITE_URL 环境变量覆盖 */
  siteUrl: 'https://www.solaris-falstaff.com',
  siteNameEn: 'SOLARIS',
  // 显示名使用 Solaris（不使用真名）
  author: 'Solaris',
  bio: '在代码与日常之间记录思考，把遇到的问题一点点想清楚，也把走过的路慢慢留下来。',
  shortBio: '写代码，也写下把问题想清楚的过程。',
  // 头像：图片放进 personal/images/，这里写 /images/xxx
  avatar: '/images/avatar.jpg',
  /** 头像裁切焦点(object-position),竖向人像建议 'center 30%' */
  avatarPosition: 'center',
  /** 默认主题:system=跟随系统;light/dark=固定默认(访客手动切换后仍记住其选择) */
  themeDefault: 'system' as 'system' | 'light' | 'dark',
  email: 'yanceygao@163.com',
  navigation: [
    { label: 'Home', href: '/', icon: 'home' },
    { label: 'Archive', href: '/archive', icon: 'archive' },
    { label: 'Tags', href: '/tags', icon: 'tag' },
    { label: 'Categories', href: '/categories', icon: 'folder' },
    { label: 'Links', href: '/links', icon: 'link' },
  ],
  socialLinks: [
    { label: 'GitHub', href: 'https://github.com/Solaris-Falstaff', icon: 'github' },
    { label: 'Blog Repo', href: 'https://github.com/Solaris-Falstaff/towardslight-blog', icon: 'database' },
    { label: 'RSS', href: '/rss.xml', icon: 'rss' },
  ],
  homeHero: {
    // 首页大字：中文名与英文名每 5 秒翻滚切换
    greeting: '索拉里斯之声',
    titleEn: 'SOLARIS',
    tagline: '在代码与日常之间，记录一些想清楚的事',
    intro: '把走过的路与想明白的问题，慢慢写下来',
    // 首页背景图：图片放进 personal/images/，这里写 /images/xxx
    background: '/images/hero-bg.webp',
    /** 图上文字模式:auto=按处理后背景亮度自动;on-dark=浅字;on-light=深字(仅影响亮色主题,深色主题一律收暗配浅字) */
    textMode: 'auto' as 'auto' | 'on-dark' | 'on-light',
  },
  // 归档/标签/分类/链接页的背景图，留空则使用默认样式；需要时填 /images/xxx
  pageBackdrops: {
    archive: '',
    tags: '',
    categories: '',
    links: '',
  },

  /** 各内容页文案:标题 + 描述;详情页标题为插值模板,留在代码里 */
  pages: {
    archive: { title: '归档', titleEn: 'Archive', description: '写过的所有文章，按年份排列。' },
    tags: { title: '标签', titleEn: 'Tags', description: '文章按主题打的标签，比分类更细一些。' },
    categories: { title: '分类', titleEn: 'Categories', description: '文章的大致归属，每个分类是一种长期关心的事。' },
    links: { title: '链接', titleEn: 'Links', description: '我常用的工具、常去的社区、认可的平台。不是导航站，是个人选择。' },
    notFound: {
      title: '这一页不存在',
      description: '链接可能已经过期，或者地址打错了。文章都还在，从下面回去就能找到。',
    },
  },
  currentStatus: {
    mode: 'writing' as 'writing' | 'building' | 'available' | 'offline',
    text: '持续写作与记录中',
  },
  stack: ['Astro', 'TypeScript', 'Node.js', 'SQLite', 'Tailwind-free CSS'],
  /** 分类视觉配置:图标 + 双色池色调 + 描述;未配置的分类用 folder + accent 兜底 */
  categoryMeta: {
    技术栈: {
      icon: 'code',
      tone: 'steel',
      description: '语言、框架、原理与工程实践',
    },
    工具: {
      icon: 'wrench',
      tone: 'contrast',
      description: '顺手的软件、命令行与工作流',
    },
    随笔: {
      icon: 'pen-line',
      tone: 'accent',
      description: '看到、想到与经历过的',
    },
    痕迹: {
      icon: 'rocket',
      tone: 'accent',
      description: '踩过的坑与留下的作品，都是走过的证据',
    },
  } as Record<string, { icon: string; tone: 'accent' | 'contrast' | 'steel'; description: string }>,
  /** 首页介绍区底部的翻牌栏:两套内容定时滚换 */
  flipRow: {
    interval: 3000,
    panels: [
      {
        label: 'STACK',
        items: [
          { icon: 'omega', text: 'Astro' },
          { icon: 'file-type', text: 'TypeScript' },
          { icon: 'cpu', text: 'Node.js' },
          { icon: 'database', text: 'SQLite' },
          { icon: 'wind', text: 'Tailwind-free CSS' },
        ],
      },
      {
        label: 'CONNECT',
        items: [
          { icon: 'github', text: 'github.com/Solaris-Falstaff', href: 'https://github.com/Solaris-Falstaff' },
          { icon: 'mail', text: 'yanceygao@163.com', href: 'mailto:yanceygao@163.com' },
          { icon: 'rss', text: 'RSS 订阅', href: '/rss.xml' },
        ],
      },
    ] as FlipPanel[],
  },
} as const;

export type SiteConfig = typeof site;
