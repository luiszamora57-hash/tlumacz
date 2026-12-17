// Offline cache: everything the app fetches is stored and served from the phone afterwards.
const CACHE = 'tlumacz-v1';
const SHELL = ['./', './index.html', './app.js', './worker.js', './voice.js', './phrases.js', './manifest.webmanifest', './icon-192.png', './icon-512.png', './models/MODELS.json'];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(SHELL)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches.keys().then((keys) => Promise.all(keys.filter((k) => k !== CACHE && k !== 'tlumacz-voice' /* never delete saved voices */).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

// Adds the headers that unlock multi-threaded speech recognition (faster on most phones).
function isolate(res) {
  if (!res || res.type === 'opaque') return res;
  const h = new Headers(res.headers);
  h.set('Cross-Origin-Opener-Policy', 'same-origin');
  h.set('Cross-Origin-Embedder-Policy', 'require-corp');
  h.set('Cross-Origin-Resource-Policy', 'same-origin');
  return new Response(res.body, { status: res.status, statusText: res.statusText, headers: h });
}

// Model files over 100 MB are stored in parts (a hosting limit) and joined back together here.
let splits = null;
async function splitMap() {
  if (!splits) {
    const res = (await caches.match('./models/MODELS.json', { ignoreSearch: true })) || (await fetch('./models/MODELS.json'));
    splits = (await res.json()).split || {};
  }
  return splits;
}
async function cached(url, cache) {
  const hit = await cache.match(url);
  if (hit) return hit;
  const res = await fetch(url);
  if (!res.ok) return res; // e.g. an optional file that doesn't exist: pass the 404 through
  await cache.put(url, res.clone());
  return res;
}
async function joined(url, parts) {
  const cache = await caches.open(CACHE);
  const blobs = [];
  for (let i = 0; i < parts; i++) {
    const r = await cached(url + '.part' + i, cache);
    if (!r.ok) return r;
    blobs.push(await r.blob());
  }
  const blob = new Blob(blobs);
  return new Response(blob, { headers: { 'Content-Type': 'application/octet-stream', 'Content-Length': String(blob.size) } });
}

self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.origin !== location.origin) return;
  if (url.pathname.includes('/models/') && !url.pathname.includes('.part')) {
    e.respondWith((async () => {
      const rel = url.pathname.slice(url.pathname.indexOf('/models/') + 8);
      const n = (await splitMap())[rel];
      if (n) return isolate(await joined(url.origin + url.pathname, n));
      const cache = await caches.open(CACHE);
      return isolate(await cached(url.origin + url.pathname, cache));
    })());
    return;
  }
  // App files: answer from the phone immediately (weak signal on the street must not stall the app),
  // and refresh the stored copy in the background when there is a connection.
  e.respondWith((async () => {
    const cache = await caches.open(CACHE);
    const hit = await cache.match(e.request, { ignoreSearch: true });
    const update = fetch(e.request).then(async (res) => {
      if (res.ok) await cache.put(e.request, res.clone());
      return res;
    });
    if (hit) { e.waitUntil(update.catch(() => {})); return isolate(hit); }
    return isolate(await update);
  })());
});
