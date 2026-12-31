const CACHE_NAME = 'mi-negocio-v1';
const APP_SHELL = [
  '/',
  '/index.html',
  '/manifest.json',
  '/js/db.js',
  '/js/api.js',
  '/js/ui.js',
  '/js/app.js',
  '/js/config.js'
];

self.addEventListener('install', event => {
  event.waitUntil(
    caches.open(CACHE_NAME).then(cache => cache.addAll(APP_SHELL))
  );
  self.skipWaiting();
});

self.addEventListener('activate', event => {
  event.waitUntil(
    caches.keys().then(keys =>
      Promise.all(keys.filter(k => k !== CACHE_NAME).map(k => caches.delete(k)))
    )
  );
  self.clients.claim();
});

self.addEventListener('fetch', event => {
  const url = new URL(event.request.url);

  // Never cache API calls in SW (IndexedDB owns data persistence)
  if (url.hostname.endsWith('supabase.co')) return;
  if (event.request.method !== 'GET') return;

  // Stale-While-Revalidate for shell, assets, Google Fonts, and Tailwind CDN
  event.respondWith(
    caches.match(event.request).then(cached => {
      const networkFetch = fetch(event.request)
        .then(response => {
          if (response && (response.status === 200 || response.type === 'opaque')) {
            const copy = response.clone();
            caches.open(CACHE_NAME).then(cache => cache.put(event.request, copy));
          }
          return response;
        })
        .catch(() => cached);

      return cached || networkFetch;
    })
  );
});