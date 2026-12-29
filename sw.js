/* SynapseTrace Service Worker - Offline-first PWA (v14) */
const CACHE_NAME = 'synapsetrace-v14';
const ASSETS = [
  './',
  './index.html',
  './styles.css',
  './app.js',
  './manifest.json',
  './src/hh.js',
  './src/axon.js',
  './src/rescue.js',
  './src/rescue-view.js',
  './src/excitability.js',
  './src/excitability-view.js',
  './src/stdp.js',
  './src/export.js',
  './src/takeaway.js',
  './src/share.js',
  './src/printsheet.js',
  './src/myelination.js',
  './src/myelination-svg.js',
  './src/stdp-window.js',
  './src/comparator.js',
  './src/cases.js',
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) => cache.addAll(ASSETS))
  );
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(keys.filter((k) => k.startsWith('synapsetrace-') && k !== CACHE_NAME).map((k) => caches.delete(k)))
    )
  );
  self.clients.claim();
});

self.addEventListener('fetch', (event) => {
  event.respondWith(
    caches.open(CACHE_NAME).then((cache) =>
      cache.match(event.request, { ignoreSearch: true }).then((cached) => {
        if (cached) return cached;
        return fetch(event.request).then((response) => {
          if (response.ok && event.request.method === 'GET') {
            cache.put(event.request, response.clone());
          }
          return response;
        }).catch(() => {
          // Offline fallback: serve index.html for navigation requests
          if (event.request.mode === 'navigate') {
            return cache.match('./index.html');
          }
        });
      })
    )
  );
});
