// Raise the version whenever a file below changes.
const CACHE = 'webp-studio-v2.1.0';
const ASSETS = ['./', './index.html', './en/', './en/index.html', './style.css', './app.js', './engine.js', './worker.js', './converter.js', './zip.js', './i18n.js',
  './vendor/webp_enc.js', './vendor/webp_enc.wasm', './fonts/vazirmatn-arabic-wght-normal.woff2', './fonts/vazirmatn-latin-wght-normal.woff2',
  './demo-before.jpg', './demo-after.webp', './manifest.json', './icon.svg', './icon-192.png', './icon-512.png'];
const FIXED = /\/(vendor|fonts)\//; // large files that never change within a version

self.addEventListener('install', e => e.waitUntil(
  caches.open(CACHE).then(c => c.addAll(ASSETS.map(url => new Request(url, { cache: 'reload' })))).then(() => self.skipWaiting())));

self.addEventListener('activate', e => e.waitUntil(
  caches.keys()
    .then(keys => Promise.all(keys.filter(k => k.startsWith('webp-studio-') && k !== CACHE).map(k => caches.delete(k))))
    .then(() => self.clients.claim())));

self.addEventListener('fetch', e => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.origin !== location.origin) return;
  const fromCache = () => caches.open(CACHE).then(c => c.match(e.request));
  const fromNetwork = () => fetch(e.request).then(r => {
    if (r.ok) { const copy = r.clone(); e.waitUntil(caches.open(CACHE).then(c => c.put(e.request, copy))); }
    return r;
  });
  if (FIXED.test(url.pathname)) { e.respondWith(fromCache().then(r => r || fromNetwork())); return; }
  e.respondWith(fromNetwork().catch(async () => {
    const hit = await fromCache();
    if (hit) return hit;
    if (e.request.mode !== 'navigate') return Response.error();
    const english = url.pathname.startsWith(new URL('./en/', self.location.href).pathname);
    return caches.match(english ? './en/index.html' : './index.html');
  }));
});
