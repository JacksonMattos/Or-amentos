const CACHE_VERSION = 'v4';
const SHELL_CACHE   = 'shell-'  + CACHE_VERSION;
const CDN_CACHE     = 'cdn-'    + CACHE_VERSION;
const ALL_CACHES    = [SHELL_CACHE, CDN_CACHE];

// App shell – always served from cache first
const SHELL = [
  './index.html',
  './manifest.json',
  './icon-192.png',
  './icon-512.png',
  './favicon.png'
];

// CDN hosts that should be cached with stale-while-revalidate
const CDN_HOSTS = [
  'cdn.tailwindcss.com',
  'unpkg.com',
  'cdnjs.cloudflare.com'
];

// Hosts that must always bypass the SW (Firebase, Google APIs)
const BYPASS_HOSTS = [
  'firestore.googleapis.com',
  'googleapis.com',
  'firebase.googleapis.com',
  'identitytoolkit.googleapis.com',
  'securetoken.googleapis.com',
  'firebaseapp.com',
  'firebase.com'
];

// ─── Install ───────────────────────────────────────────────────
self.addEventListener('install', event => {
  event.waitUntil(
    caches.open(SHELL_CACHE)
      .then(c => c.addAll(SHELL))
      .then(() => self.skipWaiting())
      .catch(err => console.warn('[SW] Install cache error:', err))
  );
});

// ─── Activate ──────────────────────────────────────────────────
self.addEventListener('activate', event => {
  event.waitUntil(
    caches.keys()
      .then(keys => Promise.all(
        keys.filter(k => !ALL_CACHES.includes(k)).map(k => caches.delete(k))
      ))
      .then(() => self.clients.claim())
  );
});

// ─── Fetch ─────────────────────────────────────────────────────
self.addEventListener('fetch', event => {
  const url = new URL(event.request.url);

  // Skip non-GET requests
  if (event.request.method !== 'GET') return;

  // 1. Let Firebase / Google API calls go straight to network (no cache)
  if (BYPASS_HOSTS.some(h => url.hostname.includes(h))) return;

  // 2. CDN resources – stale-while-revalidate
  if (CDN_HOSTS.some(h => url.hostname.includes(h))) {
    event.respondWith(staleWhileRevalidate(event.request, CDN_CACHE));
    return;
  }

  // 3. App shell (and everything else local) – cache-first, fallback to network,
  //    then offline page
  event.respondWith(
    caches.match(event.request).then(cached => {
      if (cached) return cached;
      return fetch(event.request)
        .then(response => {
          // Cache successful GET responses for the shell cache
          if (response.status === 200) {
            const clone = response.clone();
            caches.open(SHELL_CACHE).then(c => c.put(event.request, clone));
          }
          return response;
        })
        .catch(() => caches.match('./index.html'));
    })
  );
});

// ─── Helper: stale-while-revalidate ────────────────────────────
function staleWhileRevalidate(request, cacheName) {
  return caches.open(cacheName).then(cache => {
    return cache.match(request).then(cached => {
      const fetchPromise = fetch(request).then(response => {
        if (response.status === 200) {
          cache.put(request, response.clone());
        }
        return response;
      }).catch(() => cached); // network error → return cached if available

      // Return cached immediately; update in background
      return cached || fetchPromise;
    });
  });
}

// ─── Message handler ──────────────────────────────────────────
self.addEventListener('message', event => {
  if (event.data && event.data.type === 'SKIP_WAITING') {
    self.skipWaiting();
  }
});
