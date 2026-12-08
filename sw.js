const CACHE_NAME = 'quaivat-3d-pwa-v1.5-house-hud-fix';
const STATIC_ASSETS = [
  './',
  './index.html',
  './lan-multiplayer.css?v=1.2-cloud',
  './lan-multiplayer.js?v=1.2-cloud',
  './cloud-sync.css?v=1.2-cloud',
  './cloud-sync.js?v=1.2-cloud',
  './supabase-config.js?v=1.2-cloud',
  './lan-multiplayer.css',
  './lan-multiplayer.js',
  './cloud-sync.css',
  './cloud-sync.js',
  './supabase-config.js',
  './manifest.json',
  './icons/icon.svg',
  './icons/icon-192.png',
  './icons/icon-512.png',
  './icons/apple-touch-icon.png'
];
const CDN_ASSETS = [
  'https://cdnjs.cloudflare.com/ajax/libs/three.js/r128/three.min.js',
  'https://unpkg.com/peerjs@1.5.4/dist/peerjs.min.js',
  'https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2/dist/umd/supabase.min.js'
];

self.addEventListener('install', event => {
  event.waitUntil(
    caches.open(CACHE_NAME).then(async cache => {
      await cache.addAll(STATIC_ASSETS);
      for (const url of CDN_ASSETS) {
        try {
          const resp = await fetch(url, { mode: 'cors' });
          if (resp && resp.ok) await cache.put(url, resp);
        } catch (e) {}
      }
    }).then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', event => {
  event.waitUntil(
    caches.keys().then(keys =>
      Promise.all(keys.filter(k => k !== CACHE_NAME).map(k => caches.delete(k)))
    ).then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', event => {
  if (event.request.method !== 'GET') return;
  // Không lưu cache các yêu cầu Auth / REST API tới Supabase
  if (event.request.url.includes('.supabase.co')) return;
  if (event.request.mode === 'navigate') {
    event.respondWith(
      fetch(event.request).then(resp => {
        if (resp && resp.ok) {
          const copy = resp.clone();
          caches.open(CACHE_NAME).then(c => c.put('./index.html', copy)).catch(() => {});
        }
        return resp;
      }).catch(() => caches.match(event.request).then(c => c || caches.match('./index.html')))
    );
    return;
  }
  event.respondWith(
    caches.match(event.request).then(cached => {
      const networkFetch = fetch(event.request).then(resp => {
        if (resp && (resp.ok || resp.type === 'opaque')) {
          const copy = resp.clone();
          caches.open(CACHE_NAME).then(c => c.put(event.request, copy)).catch(() => {});
        }
        return resp;
      }).catch(() => {
        if (cached) return cached;
        return new Response('', { status: 503, statusText: 'Offline' });
      });
      return cached || networkFetch;
    })
  );
});
