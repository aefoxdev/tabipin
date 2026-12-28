const SHELL_CACHE = 'tabipin-shell-v5';
const TILES_CACHE = 'tabipin-tiles-v3';

const APP_SHELL = [
  './',
  './index.html',
  './manifest.json',
  './icon.svg',
  './icon-192.png',
  './icon-512.png',
  './apple-touch-icon.png',
  './data/trip.json',
  './vendor/leaflet.css',
  './vendor/leaflet.js',
  './vendor/lucide.min.js',
  './vendor/tailwind.js',
  './css/app.css',
  './js/store.js',
  './js/mapEngine.js',
  './js/aiParser.js',
  './js/app.js',
  './tiles/manifest.json'
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(SHELL_CACHE).then((cache) =>
      Promise.allSettled(APP_SHELL.map((rel) => cache.add(new URL(rel, self.location).href)))
    )
  );
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(
        keys
          .filter((k) => k !== SHELL_CACHE && k !== TILES_CACHE)
          .map((k) => caches.delete(k))
      )
    )
  );
  self.clients.claim();
});

self.addEventListener('fetch', (event) => {
  const url = new URL(event.request.url);
  if (event.request.method !== 'GET') return;

  // Trip JSON (local server /api/trip or static ./data/trip.json): Network first, cache fallback
  if (url.pathname.endsWith('/api/trip') || url.pathname.endsWith('/data/trip.json')) {
    event.respondWith(
      fetch(event.request)
        .then((res) => {
          if (res.ok) {
            const clone = res.clone();
            caches.open(SHELL_CACHE).then((c) => c.put(event.request, clone));
          }
          return res;
        })
        .catch(() => caches.match(event.request))
    );
    return;
  }

  if (url.pathname.includes('/api/')) return;

  // Offline Map Tiles: Cache First -> Network -> Save to TILES_CACHE
  if (url.pathname.includes('/tiles/') || url.hostname.includes('arcgisonline.com')) {
    event.respondWith(
      caches.open(TILES_CACHE).then((cache) =>
        cache.match(event.request).then((cached) => {
          if (cached) return cached;
          return fetch(event.request).then((res) => {
            if (res.ok) {
              cache.put(event.request, res.clone());
            }
            return res;
          });
        })
      )
    );
    return;
  }

  // App shell & vendor assets: Cache First with background update
  if (url.origin === self.location.origin) {
    event.respondWith(
      caches.open(SHELL_CACHE).then((cache) =>
        cache.match(event.request).then((cached) => {
          const networkPromise = fetch(event.request)
            .then((res) => {
              if (res.ok) cache.put(event.request, res.clone());
              return res;
            })
            .catch(() => cached);
          return cached || networkPromise;
        })
      )
    );
  }
});
