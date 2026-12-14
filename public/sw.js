// LibreTV 本地资源与页面缓存 Service Worker
const STATIC_CACHE = 'libretv-static-v3';
const PAGE_CACHE = 'libretv-pages-v3';
const API_CACHE = 'libretv-api-v3';

const PRECACHE_URLS = [
  '/',
  '/icons/logo-mark.svg',
  '/icons/logo-mark.png',
  '/icons/icon-512.png',
  '/icons/icon-192.png',
  '/icons/apple-touch-icon.png',
  '/favicon.ico',
  '/player-poster.png',
  '/manifest.webmanifest',
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(STATIC_CACHE).then((cache) => cache.addAll(PRECACHE_URLS).catch(() => {}))
  );
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  const keep = new Set([STATIC_CACHE, PAGE_CACHE, API_CACHE]);
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(
        keys
          .filter((k) => k.startsWith('libretv-') && !keep.has(k) && k !== 'libretv-cover-cache-v1')
          .map((k) => caches.delete(k))
      )
    )
  );
  self.clients.claim();
});

function isStaticAsset(pathname) {
  return (
    pathname.startsWith('/_next/static/') ||
    pathname.startsWith('/icons/') ||
    pathname === '/favicon.ico' ||
    pathname === '/player-poster.png' ||
    pathname === '/manifest.webmanifest'
  );
}

function isCacheableApi(pathname) {
  return (
    pathname === '/api/douban' ||
    pathname === '/api/hot-list' ||
    pathname === '/api/bangumi/calendar' ||
    pathname === '/api/short-drama'
  );
}

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;

  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;

  // 1. Logo、图标、JS/CSS 静态资源：Cache-First（本机秒开，零等待）
  if (isStaticAsset(url.pathname)) {
    event.respondWith(
      caches.open(STATIC_CACHE).then(async (cache) => {
        const cached = await cache.match(req);
        if (cached) return cached;
        const fresh = await fetch(req);
        if (fresh && fresh.ok) cache.put(req, fresh.clone());
        return fresh;
      })
    );
    return;
  }

  // 2. 推荐列表接口：Stale-While-Revalidate（先读本地缓存秒出，后台静默更新）
  if (isCacheableApi(url.pathname)) {
    event.respondWith(
      caches.open(API_CACHE).then(async (cache) => {
        const cached = await cache.match(req);
        const networkPromise = fetch(req)
          .then((res) => {
            if (res && res.ok) cache.put(req, res.clone());
            return res;
          })
          .catch(() => cached);
        return cached || networkPromise;
      })
    );
    return;
  }

  // 3. 页面 HTML / RSC 导航：Network-First（保证部署后刷新即最新，断网再回退缓存）
  if (
    req.mode === 'navigate' ||
    url.pathname === '/' ||
    url.pathname === '/search' ||
    url.pathname === '/filter' ||
    url.pathname === '/history' ||
    url.pathname === '/downloads' ||
    url.pathname === '/settings' ||
    url.pathname === '/live' ||
    url.pathname === '/watch' ||
    url.pathname === '/about'
  ) {
    event.respondWith(
      caches.open(PAGE_CACHE).then(async (cache) => {
        try {
          const fresh = await fetch(req);
          if (fresh && fresh.ok) cache.put(req, fresh.clone());
          return fresh;
        } catch {
          const cached = await cache.match(req);
          if (cached) return cached;
          throw new Error('offline');
        }
      })
    );
  }
});
