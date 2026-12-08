/**
 * 站点列表与失效自动切换逻辑（设置页与全局 failover 共用）。
 *
 * 设计要点：
 * - 联通云对未备案 IP 的 80/443 有入口拦截，故默认站点为 59.80.20.98；
 * - 切换站点前先探测目标可达性，目标失效时自动改切到其他可用站点；
 * - 全局 failover：当前站点连续探测失败时自动跳转，会话内限频防循环；
 * - 本文件改动由 auto-sync 常驻服务自动 commit/push/deploy（2026-12-08 接入）。
 */

export interface SiteOption {
  id: string;
  label: string;
  url: string;
}

export const SITE_OPTIONS: SiteOption[] = [
  { id: 'recommended', label: '推荐', url: 'http://59.80.20.98:8081/' },
  { id: 'proxy', label: '备用', url: 'https://libretv-alyq.onrender.com/' },
];

/** 探测站点是否可达（no-cors：能建立连接即视为可用，无需读响应内容） */
export async function probeSite(url: string, timeoutMs = 8000): Promise<boolean> {
  // HTTPS 页面探测 http:// 目标会被浏览器按混合内容直接拦截，探测结果不可信。
  // 这类跨协议切换不能据此判定目标失效，交给顶层跳转去验证。
  if (typeof window !== 'undefined' && window.location.protocol === 'https:' && /^http:\/\//i.test(url)) {
    return true;
  }
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    await fetch(`${url}api/status`, { mode: 'no-cors', cache: 'no-store', signal: controller.signal });
    clearTimeout(timer);
    return true;
  } catch {
    return false;
  }
}

/** 找到第一个可用站点（可排除当前站点），全部不可用返回 null */
export async function findFirstAliveSite(excludeUrl?: string): Promise<SiteOption | null> {
  for (const site of SITE_OPTIONS) {
    if (excludeUrl && site.url === excludeUrl) continue;
    if (await probeSite(site.url)) return site;
  }
  return null;
}

const FAILOVER_KEY = 'site-failover-at';
const FAILOVER_COOLDOWN_MS = 15 * 60 * 1000;

/** 会话内限频：15 分钟内最多自动跳转一次，防止在两个失效站点间来回弹跳 */
export function canAutoFailover(): boolean {
  try {
    const last = Number(sessionStorage.getItem(FAILOVER_KEY) || 0);
    return Date.now() - last > FAILOVER_COOLDOWN_MS;
  } catch {
    return false;
  }
}

export function markAutoFailover(): void {
  try {
    sessionStorage.setItem(FAILOVER_KEY, String(Date.now()));
  } catch {
    /* 忽略 */
  }
}
