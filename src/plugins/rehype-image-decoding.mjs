/**
 * 正文图片统一处理:markdown 渲染出的所有 <img> 自动加 decoding="async",
 * 大图解码不阻塞主线程(页面转场动画期尤为明显)。与 image-guard 互补:
 * 一个管"图在不在",一个管"图怎么解码"。
 *
 * 同时加 referrerpolicy="no-referrer":部分外链图床（百度 bkimg、Gitee raw）
 * 会校验 Referer,带外站 Referer 会返回 403/跳转非图片;不带 Referer 才能正常加载。
 */
export function rehypeImageDecoding() {
  return (tree) => {
    const walk = (node) => {
      if (!node || typeof node !== 'object') return;
      if (node.type === 'element' && node.tagName === 'img') {
        node.properties = { ...node.properties, decoding: 'async', referrerPolicy: 'no-referrer' };
      }
      if (Array.isArray(node.children)) node.children.forEach(walk);
    };
    walk(tree);
  };
}
