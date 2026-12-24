// lowNetworkTimeout : bascule vite sur le cache en cas de réseau lent ou instable
const SW_VER = 'v1798124249';
const CACHE_NAME = `tousteo-${SW_VER}`;

const ASSETS = [
    '/',
    `/style.css?v=${SW_VER}`,
    `/script.js?v=${SW_VER}`,
    `/logo.webp?v=${SW_VER}`,
    `/manifest.json?v=${SW_VER}`,
    `/home-logo.webp?v=${SW_VER}`
];

function fetchWithTimeout(request, timeoutMs = 3500) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  const url = new URL(request.url);
  const isAssetOrManifest =
    request.mode === 'navigate' ||
    url.pathname === '/manifest.json' ||
    /\.(webp|png|jpe?g|css|js)$/i.test(url.pathname);

  return fetch(request, {
    signal: controller.signal,
    cache: isAssetOrManifest ? 'no-store' : 'default'
  }).finally(() => clearTimeout(timer));
}

self.addEventListener('install', (event) => {
    self.skipWaiting();
    event.waitUntil(
        caches.open(CACHE_NAME).then((cache) => cache.addAll(ASSETS))
    );
});

self.addEventListener('activate', (event) => {
    event.waitUntil(
        caches.keys().then((keys) =>
            Promise.all(
                keys
                    .filter((key) => key.startsWith('tousteo-') && key !== CACHE_NAME)
                    .map((key) => caches.delete(key))
            )
        ).then(() => self.clients.claim())
    );
});

self.addEventListener('fetch', (e) => { try { const u = new URL(e.request.url); if (u.pathname === '/stats' || u.pathname.startsWith('/api/stats')) return; } catch (_) {} });
self.addEventListener('fetch', (event) => {
    if (event.request.method !== 'GET') return;
    event.respondWith(
        fetchWithTimeout(event.request, event.request.mode === 'navigate' ? 3500 : 5000)
            .catch(() => caches.match(event.request, { ignoreSearch: true }))
    );
});


self.addEventListener("fetch", (event) => {
  const req = event.request;
  if (!req || req.method !== "GET") return;
  const url = new URL(req.url);
  if (url.pathname.startsWith("/api/")) {
    event.respondWith(
      fetch(req).catch(() => new Response(JSON.stringify({ error: "Réseau indisponible", routes: [] }), {
        status: 503,
        headers: { "Content-Type": "application/json; charset=utf-8" },
      }))
    );
  }
});
