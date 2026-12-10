// Service worker: lưu toàn bộ app vào máy để mở được khi không có mạng (kể cả ở nước ngoài).
// Có mạng thì tải bản mới ở nền; lần mở sau dùng bản mới.
const VERSION = 'v1.0.1';
const CACHE = 'troly-' + VERSION;
const FILES = ['./', 'index.html', 'app.js', 'calc.js', 'manifest.webmanifest', 'icons/apple-touch-icon.png', 'icons/icon-192.png', 'icons/icon-512.png', 'icons/maskable-512.png'];
self.addEventListener('install', e => { e.waitUntil(caches.open(CACHE).then(c => c.addAll(FILES)).then(() => self.skipWaiting())); });
self.addEventListener('activate', e => {
  e.waitUntil((async () => {
    for (const k of await caches.keys()) if (k.startsWith('troly-') && k !== CACHE) await caches.delete(k);
    await self.clients.claim();
  })());
});
self.addEventListener('fetch', e => {
  const req = e.request;
  if (req.method !== 'GET' || new URL(req.url).origin !== location.origin) return;
  e.respondWith((async () => {
    const cache = await caches.open(CACHE);
    const k = req.mode === 'navigate' ? new URL('./', self.registration.scope).href : req;
    const hit = await cache.match(k, { ignoreSearch: true });
    if (hit) return hit;
    try { const res = await fetch(req); if (res.ok) cache.put(req, res.clone()); return res; }
    catch (err) { return (await cache.match(new URL('./', self.registration.scope).href)) || Response.error(); }
  })());
});
