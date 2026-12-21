/* Offline support and update checks for Magic Mirror Numbers.
 * Same-origin GET requests go to the network first, so updated files are
 * picked up whenever the tablet is online, and fall back to the cache when
 * there is no connection.
 *
 * The cache also stores SHA-256 fingerprints of the small app files so the
 * page can ask CHECK_UPDATE whether anything new has been deployed, and
 * APPLY_UPDATE to swap in a fresh cache before reloading.
 */
const CACHE_NAME = 'magic-mirror-v6';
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
  './src/tts.js',
  './src/updates.js',
  './src/voice.js',
  './vendor/three/three.module.js',
  './vendor/three/three.core.js',
  './vendor/three/addons/geometries/RoundedBoxGeometry.js',
];

/**
 * Fingerprint every small app file; the large vendored Three.js files are
 * left out so a check only re-downloads a couple of hundred kilobytes.
 */
const WATCHED = ASSETS.filter((asset) => !asset.startsWith('./vendor/'));
const META_URL = new URL('./__asset-fingerprints__', self.registration.scope).href;

async function fingerprint(response) {
  const buffer = await response.clone().arrayBuffer();
  const digest = await crypto.subtle.digest('SHA-256', buffer);
  return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, '0')).join('');
}

async function fetchFresh(asset) {
  const response = await fetch(new Request(asset, { cache: 'no-store' }));
  if (!response || !response.ok) {
    throw new Error(`Could not fetch ${asset}: ${response ? response.status : 'no response'}`);
  }
  return response;
}

/**
 * Download every asset fresh, then replace the cache and fingerprint baseline
 * in one go. All downloads finish before the cache is touched, so a dropped
 * connection leaves the previous offline copy intact.
 *
 * Files are fetched one at a time: parallel fetches from inside a service
 * worker can stall against simple static servers (including this project's
 * `serve.py` with its `no-store` headers), and sequential is quick for a
 * cache this small.
 */
async function precache() {
  const fresh = [];
  const files = {};
  for (const asset of ASSETS) {
    const response = await fetchFresh(asset);
    if (WATCHED.includes(asset)) files[asset] = await fingerprint(response);
    fresh.push([asset, response]);
  }
  const cache = await caches.open(CACHE_NAME);
  for (const [asset, response] of fresh) {
    await cache.put(asset, response);
  }
  await cache.put(META_URL, new Response(JSON.stringify({ files, savedAt: Date.now() }), {
    headers: { 'Content-Type': 'application/json' },
  }));
}

/** Compare the deployed app files with the fingerprints saved at install. */
async function checkForUpdates() {
  const cache = await caches.open(CACHE_NAME);
  const metaResponse = await cache.match(META_URL);
  if (!metaResponse) return { ok: false, reason: 'no-baseline' };
  let meta;
  try {
    meta = await metaResponse.json();
  } catch {
    return { ok: false, reason: 'no-baseline' };
  }
  const changed = [];
  for (const asset of WATCHED) {
    let hash;
    try {
      hash = await fingerprint(await fetchFresh(asset));
    } catch {
      return { ok: false, reason: 'offline' };
    }
    if (!meta.files || meta.files[asset] !== hash) changed.push(asset);
  }
  return { ok: true, available: changed.length > 0, changed };
}

self.addEventListener('install', (event) => {
  event.waitUntil(
    precache()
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

self.addEventListener('message', (event) => {
  const data = event.data || {};
  const port = event.ports && event.ports[0];
  const reply = (payload) => {
    if (port) port.postMessage(payload);
  };
  if (data.type === 'CHECK_UPDATE') {
    event.waitUntil(checkForUpdates().then(reply, () => reply({ ok: false, reason: 'error' })));
  } else if (data.type === 'APPLY_UPDATE') {
    event.waitUntil(precache().then(() => reply({ ok: true }), () => reply({ ok: false, reason: 'offline' })));
  }
});
