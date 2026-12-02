/*generated into dist/sw.js at build time by sumiuchi-pwa in vite.config.ts (unused in dev).
   - install caches the app shell (must succeed) and sentence packs (best-effort) for offline use
   - navigations try network first, falling back to cached index.html for any path
   - same-origin assets are cache-first (the 17mb kuromoji dict is cached lazily on first epub import)
   - google fonts use stale-while-revalidate
   - activate wipes old sumiuchi-core-* caches*/

const VERSION = '__VERSION__';
const PRECACHE = __PRECACHE__;

const CORE_CACHE = `sumiuchi-core-${VERSION}`;
const RUNTIME_CACHE = 'sumiuchi-runtime-v2';
const FONT_HOSTS = ['fonts.googleapis.com', 'fonts.gstatic.com'];

//shell must cache fully- packs are best-effort so one missing mid-deploy doesn't block the update (cacheFirst picks them up later)
const isPack = (path) => path.includes('packs/');

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches
      .open(CORE_CACHE)
      .then((cache) =>
        Promise.all([
          cache.addAll(PRECACHE.filter((p) => !isPack(p))),
          Promise.allSettled(PRECACHE.filter(isPack).map((p) => cache.add(p))),
        ])
      )
      .then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(
          keys
            .filter(
              (key) =>
                (key.startsWith('sumiuchi-core-') && key !== CORE_CACHE) ||
                (key.startsWith('sumiuchi-runtime-') && key !== RUNTIME_CACHE)
            )
            .map((key) => caches.delete(key))
        )
      )
      .then(() => self.clients.claim())
  );
});

async function networkFirstPage(request) {
  const url = new URL(request.url);
  const isAppEntry = url.pathname === '/' || url.pathname === '/index.html';
  try {
    const response = await fetch(request);
    if (response.ok) {
      const cache = await caches.open(CORE_CACHE);
      cache.put(isAppEntry ? './index.html' : request, response.clone()).catch(() => {});
    }
    return response;
  } catch {
    //offline: any path falls back to the app shell (missing paths now 404 instead of serving index.html)
    const core = await caches.open(CORE_CACHE);
    return (
      (!isAppEntry && (await core.match(request))) ||
      (await core.match('./index.html')) ||
      (!isAppEntry && (await caches.match(request))) ||
      (await caches.match('./index.html')) ||
      Response.error()
    );
  }
}

function isHtmlFallbackForAsset(request, response) {
  const ct = response.headers.get('content-type') || '';
  if (!ct.includes('text/html')) return false;
  const path = new URL(request.url).pathname;
  return path.startsWith('/assets/') || /\.(?:js|css|json|png|svg|ico|gz|webmanifest)$/i.test(path);
}

async function cacheFirst(request) {
  const core = await caches.open(CORE_CACHE);
  const coreHit = await core.match(request);
  if (coreHit && !isHtmlFallbackForAsset(request, coreHit)) return coreHit;

  const runtime = await caches.open(RUNTIME_CACHE);
  const runtimeHit = await runtime.match(request);
  if (runtimeHit && !isHtmlFallbackForAsset(request, runtimeHit)) return runtimeHit;

  try {
    const response = await fetch(request);
    if (response.ok && !isHtmlFallbackForAsset(request, response)) {
      runtime.put(request, response.clone()).catch(() => {});
    }
    return response;
  } catch {
    return Response.error();
  }
}

async function staleWhileRevalidate(event, request) {
  const cache = await caches.open(RUNTIME_CACHE);
  const cached = await cache.match(request);
  const refresh = fetch(request)
    .then((response) => {
      if (response.ok || response.type === 'opaque') {
        return cache
          .put(request, response.clone())
          .catch(() => {})
          .then(() => response);
      }
      return response;
    })
    .catch(() => cached || Response.error());
  if (cached) {
    event.waitUntil(refresh);
    return cached;
  }
  return refresh;
}

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET') return;
  const url = new URL(request.url);

  if (request.mode === 'navigate') {
    event.respondWith(networkFirstPage(request));
  } else if (url.origin === self.location.origin) {
    event.respondWith(cacheFirst(request));
  } else if (FONT_HOSTS.includes(url.hostname)) {
    event.respondWith(staleWhileRevalidate(event, request));
  }
});
