/**
 * 服务器中转下载：把播放地址交给后端 /api/download 拼接成整片再回传。
 *
 * 用于没有 Cache Storage 的环境（http 站点、部分 WebView）——浏览器分片下载链路
 * 依赖 Cache Storage，非安全上下文下 caches 为 undefined，只能由服务端代为拉流。
 */
export function buildServerDownloadUrl(url: string, title: string): string {
  const params = new URLSearchParams({ url, title });
  return `/api/download?${params.toString()}`;
}

/** 当前页面是否处于安全上下文（HTTPS / localhost）；http 站点下载只能走中转 */
export function isSecurePageContext(): boolean {
  if (typeof window === 'undefined') return false;
  return window.isSecureContext === true;
}
