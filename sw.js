/* Offline support for Magic Mirror Numbers.
 * Same-origin GET requests go to the network first, so updated files are
 * picked up whenever the tablet is online, and fall back to the cache when
 * there is no connection.
 */
const CACHE_NAME = 'magic-mirror-v5';
const ASSETS = [
  './',
  './index.html',
  './styles.css',
  './manifest.webmanifest',
  './icons/icon-192.png',
  './icons/icon-512.png',
  './icons/icon-maskable-512.png',
  './src/audio.js',
  './src/camera.js',
  './src/camera3d.js',
  './src/config.js',
  './src/layout-overrides.js',
  './src/layouts.js',
  './src/main.js',
  './src/number-words.js',
  './src/placement.js',
  './src/render.js',
  './src/render3d.js',
  './src/rules.js',
  './src/voice.js',
  './vendor/three/three.module.js',
  './vendor/three/three.core.js',
  './vendor/three/addons/geometries/RoundedBoxGeometry.js',
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME)
      .then((cache) => cache.addAll(ASSETS))
      .then(() => self.skipWaiting()),
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((key) => key !== CACHE_NAME).map((key) => caches.delete(key))))
      .then(() => self.clients.claim()),
  );
});

self.addEventListener('fetch', (event) => {
  const request = event.request;
  if (request.method !== 'GET') return;

  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;

  event.respondWith(
    // Revalidate with the server when online so a fresh deploy is picked up;
    // fall back to the cache when the network is unavailable.
    fetch(request, { cache: 'no-cache' })
      .then((response) => {
        if (response && response.ok) {
          const copy = response.clone();
          caches.open(CACHE_NAME).then((cache) => cache.put(request, copy)).catch(() => {});
        }
        return response;
      })
      .catch(async () => {
        const cached = await caches.match(request);
        if (cached) return cached;
        if (request.mode === 'navigate') {
          return (await caches.match('./index.html')) || Response.error();
        }
        return Response.error();
      }),
  );
});
