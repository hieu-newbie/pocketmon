const CACHE_NAME = 'pokemon-3d-v2.5.0';
const STATIC_ASSETS = [
  './',
  './index.html',
  './lan-multiplayer.css?v=1.4.0',
  './lan-multiplayer.js?v=2.4.2',
  './cloud-sync.js?v=1.2.5',
  './online-ecosystem.css?v=1.4.0',
  './online-ecosystem.js?v=1.4.0',
  './solo-tower.css?v=1.7.0',
  './solo-tower.js?v=2.4.5',
  './bridge-arrow-rain.css?v=1.8.0',
  './bridge-arrow-rain.js?v=2.3.1',
  './expansion-v190.css?v=1.9.0',
  './expansion-v190.js?v=2.3.2',
  './sandbox-v200.css?v=2.0.0',
  './sandbox-v200.js?v=2.3.5',
  './villa-pokedex-v210.css?v=2.1.0',
  './villa-pokedex-v210.js?v=2.3.5',
  './mirror-fireworks-v220.css?v=2.2.0',
  './mirror-fireworks-v220.js?v=2.4.5',
  './style-buddy-radio-v230.css?v=2.3.5',
  './style-buddy-radio-v230.js?v=2.4.5',
  './cross-device-coop-v240.css?v=2.4.0',
  './cross-device-coop-v240.js?v=2.4.5',
  './ai-guide.js?v=2.5.0',
  './lan-multiplayer.css',
  './lan-multiplayer.js',
  './cloud-sync.js',
  './online-ecosystem.css',
  './online-ecosystem.js',
  './solo-tower.css',
  './solo-tower.js',
  './bridge-arrow-rain.css',
  './bridge-arrow-rain.js',
  './expansion-v190.css',
  './expansion-v190.js',
  './sandbox-v200.css',
  './sandbox-v200.js',
  './villa-pokedex-v210.css',
  './villa-pokedex-v210.js',
  './mirror-fireworks-v220.css',
  './mirror-fireworks-v220.js',
  './style-buddy-radio-v230.css',
  './style-buddy-radio-v230.js',
  './cross-device-coop-v240.css',
  './cross-device-coop-v240.js',
  './ai-guide.js',
  './manifest.json',
  './icons/icon.svg',
  './icons/icon-192.png',
  './icons/icon-512.png',
  './icons/apple-touch-icon.png'
];
const CDN_ASSETS = [
  'https://cdnjs.cloudflare.com/ajax/libs/three.js/r128/three.min.js',
  'https://unpkg.com/peerjs@1.5.4/dist/peerjs.min.js'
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

function isCoreCodeAsset(request) {
  try {
    const url = new URL(request.url);
    if (url.origin !== self.location.origin) return false;
    const p = url.pathname.toLowerCase();
    return p === '/' || p.endsWith('/') || p.endsWith('.html') || p.endsWith('.js') || p.endsWith('.css') || p.endsWith('manifest.json');
  } catch (e) {
    return false;
  }
}

self.addEventListener('fetch', event => {
  if (event.request.method !== 'GET') return;
  // Không lưu cache các yêu cầu Auth / REST API tới Supabase hoặc PeerJS signaling
  if (event.request.url.includes('.supabase.co')) return;

  // Chiến lược Network-First cho trang chính và toàn bộ tệp mã nguồn cốt lõi (.html, .js, .css, manifest.json)
  if (event.request.mode === 'navigate' || isCoreCodeAsset(event.request)) {
    event.respondWith(
      fetch(event.request).then(resp => {
        if (resp && resp.ok) {
          const copy = resp.clone();
          const cacheKey = event.request.mode === 'navigate' ? './index.html' : event.request;
          caches.open(CACHE_NAME).then(c => c.put(cacheKey, copy)).catch(() => {});
        }
        return resp;
      }).catch(() =>
        caches.match(event.request).then(c => c || (event.request.mode === 'navigate' ? caches.match('./index.html') : new Response('', { status: 503, statusText: 'Offline' })))
      )
    );
    return;
  }

  // Stale-While-Revalidate cho biểu tượng & thư viện CDN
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
