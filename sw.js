// Service worker: lưu toàn bộ app vào máy để mở được khi không có mạng.
// Có mạng thì lặng lẽ tải bản mới; lần mở sau dùng bản mới (app báo "Đã có bản cập nhật").
const VERSION = '205ca02899-tl';
const CACHE = 'tusach-' + VERSION;
const FILES = ["./", "fonts/be-vietnam-pro-latin-400-normal.woff2", "fonts/be-vietnam-pro-latin-500-normal.woff2", "fonts/be-vietnam-pro-latin-600-normal.woff2", "fonts/be-vietnam-pro-latin-ext-400-normal.woff2", "fonts/be-vietnam-pro-latin-ext-500-normal.woff2", "fonts/be-vietnam-pro-latin-ext-600-normal.woff2", "fonts/be-vietnam-pro-vietnamese-400-normal.woff2", "fonts/be-vietnam-pro-vietnamese-500-normal.woff2", "fonts/be-vietnam-pro-vietnamese-600-normal.woff2", "fonts/fonts.css", "fonts/literata-latin-400-italic.woff2", "fonts/literata-latin-400-normal.woff2", "fonts/literata-latin-600-normal.woff2", "fonts/literata-latin-ext-400-italic.woff2", "fonts/literata-latin-ext-400-normal.woff2", "fonts/literata-latin-ext-600-normal.woff2", "fonts/literata-vietnamese-400-italic.woff2", "fonts/literata-vietnamese-400-normal.woff2", "fonts/literata-vietnamese-600-normal.woff2", "icons/apple-touch-icon.png", "icons/favicon-32.png", "icons/icon-192.png", "icons/icon-512.png", "icons/maskable-512.png", "index.html", "js/app.js", "js/formats.js", "js/scroller.js", "js/store.js", "js/views.js", "manifest.webmanifest", "vendor/jszip.min.js", "vendor/pdf.min.mjs", "vendor/pdf.worker.min.mjs"];

self.addEventListener('install', e => {
  e.waitUntil(caches.open(CACHE).then(c => c.addAll(FILES)));
});
self.addEventListener('activate', e => {
  e.waitUntil((async () => {
    for (const k of await caches.keys()) if (k.startsWith('tusach-') && k !== CACHE) await caches.delete(k);
    await self.clients.claim();
  })());
});
self.addEventListener('message', e => { if (e.data === 'skipWaiting') self.skipWaiting(); });
self.addEventListener('fetch', e => {
  const req = e.request;
  if (req.method !== 'GET' || new URL(req.url).origin !== location.origin) return;
  // app Trợ lý nằm ở thư mục con tro-ly/ và có service worker riêng — không xử lý ở đây
  if (new URL(req.url).pathname.includes('/tro-ly/')) return;
  e.respondWith((async () => {
    const cache = await caches.open(CACHE);
    // mở app (điều hướng) luôn trả về trang chính đã lưu
    const key = req.mode === 'navigate' ? new URL('./', self.registration.scope).href : req;
    const hit = await cache.match(key, { ignoreSearch: true });
    if (hit) return hit;
    try {
      const res = await fetch(req);
      if (res.ok) cache.put(req, res.clone());
      return res;
    } catch {
      return req.mode === 'navigate' ? (await cache.match('./index.html')) || Response.error() : Response.error();
    }
  })());
});
