/**
 * 封面图本地缓存（Cache Storage + 内存 ObjectURL）：
 * - 命中缓存时直接从本机返回，不再向豆瓣或片源图床重复发请求；
 * - 限制最多保留 600 张封面，超出时按写入顺序淘汰最旧条目，控制本机占用。
 */

const CACHE_NAME = 'libretv-cover-cache-v1';
const MAX_ENTRIES = 600;
const memoryUrls = new Map<string, string>();
const inflight = new Set<string>();

function hasCacheStorage(): boolean {
  return typeof window !== 'undefined' && 'caches' in window;
}

/** 从本机缓存读取封面图（命中返回可直接给 <img> 的 blob: URL，未命中返回 null） */
export async function getCachedCoverUrl(originalUrl: string): Promise<string | null> {
  if (!originalUrl) return null;
  const mem = memoryUrls.get(originalUrl);
  if (mem) return mem;
  if (!hasCacheStorage()) return null;

  try {
    const cache = await caches.open(CACHE_NAME);
    const res = await cache.match(originalUrl);
    if (!res || !res.ok) return null;
    const blob = await res.blob();
    if (blob.size === 0) return null;
    const objUrl = URL.createObjectURL(blob);
    memoryUrls.set(originalUrl, objUrl);
    return objUrl;
  } catch {
    return null;
  }
}

/** 封面图加载成功后异步写入本机 Cache Storage（CORS 受限时回退走本站图片代理拉取） */
export async function cacheCoverImage(originalUrl: string, loadedSrc: string): Promise<void> {
  if (!originalUrl || !loadedSrc || !hasCacheStorage()) return;
  if (memoryUrls.has(originalUrl) || inflight.has(originalUrl)) return;
  inflight.add(originalUrl);
  try {
    const cache = await caches.open(CACHE_NAME);
    const existing = await cache.match(originalUrl);
    if (existing) return;

    let res: Response | null = null;
    try {
      const direct = await fetch(loadedSrc, { mode: 'cors', referrerPolicy: 'no-referrer' });
      if (direct.ok && direct.type !== 'opaque') res = direct;
    } catch {
      /* 图床未开 CORS，尝试走本站同源图片代理缓存 */
    }

    if (!res && /^https?:\/\//i.test(originalUrl)) {
      try {
        const proxied = await fetch(`/api/proxy?url=${encodeURIComponent(originalUrl)}`);
        if (proxied.ok) res = proxied;
      } catch {
        /* 代理拉取失败时静默跳过，不影响正常展示 */
      }
    }

    if (!res) return;
    const ct = res.headers.get('content-type') || '';
    if (ct && !ct.startsWith('image/')) return;

    const clone = res.clone();
    await cache.put(originalUrl, clone);
    const keys = await cache.keys();
    if (keys.length > MAX_ENTRIES) {
      const overflow = keys.length - MAX_ENTRIES;
      await Promise.all(keys.slice(0, overflow).map((k) => cache.delete(k)));
    }
  } catch {
    /* 隐私模式或存储配额受限时忽略 */
  } finally {
    inflight.delete(originalUrl);
  }
}
