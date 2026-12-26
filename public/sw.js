// Ranchi Pathology — Lightweight PWA Service Worker
// Enables Android/Desktop "Install app" while keeping API data & pages fresh.
const CACHE_NAME = 'rp-pwa-v1';

self.addEventListener('install', (event) => {
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(keys.filter((k) => k !== CACHE_NAME).map((k) => caches.delete(k)))
    ).then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  // Never intercept non-GET, API calls, or cross-origin requests
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;
  if (url.pathname.startsWith('/api/')) return;
  if (url.pathname.startsWith('/admin')) return;

  // Network-first strategy so users always get latest updates
  event.respondWith(
    fetch(req).catch(() => caches.match(req))
  );
});
