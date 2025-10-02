const CACHE_NAME = 'radio-pwa-v1';
const ASSETS = [
  '/',
  '/index.html',
  '/styles.css',
  '/app.js',
  '/manifest.json',
  '/icons/icon-192.png',
  '/icons/icon-512.png',
  '/offline.html'
];

// install - cache core assets
self.addEventListener('install', (event) => {
  self.skipWaiting();
  event.waitUntil(
    caches.open(CACHE_NAME).then(cache => cache.addAll(ASSETS))
  );
});

// activate - cleanup old caches
self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then(keys =>
      Promise.all(keys.map(k => (k !== CACHE_NAME) ? caches.delete(k) : null))
    ).then(() => self.clients.claim())
  );
});

// fetch - network first for API/stream, fallback to cache; otherwise cache-first
self.addEventListener('fetch', (event) => {
  const url = new URL(event.request.url);
  // avoid caching the live stream; just try network
  if (url.pathname.includes('/stream') || url.pathname.includes('cp/get_info.php')) {
    event.respondWith(fetch(event.request).catch(()=> caches.match('/index.html')));
    return;
  }
  // default: try network then cache fallback
  event.respondWith(
    fetch(event.request).then(resp => {
      // put GET responses into cache for offline
      if(event.request.method === 'GET' && resp && resp.type !== 'opaque') {
        const copy = resp.clone();
        caches.open(CACHE_NAME).then(cache => cache.put(event.request, copy));
      }
      return resp;
    }).catch(() => caches.match(event.request).then(m => m || caches.match('/offline.html') || caches.match('/index.html')))
  );
});