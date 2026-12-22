// Cho app mở được khi không có mạng. Đổi VERSION mỗi lần cập nhật.
const VERSION = 'v3.4.0';
const SHELL = ['./', 'index.html', 'css/app.css', 'js/app.js', 'js/db.js', 'js/parse.js', 'js/lunar.js', 'js/categories.js', 'js/scan.js', 'js/inbox.js', 'js/voice.js', 'js/ghinbox.js', 'js/theme.js', 'js/numwords.js', 'js/money.js', 'js/smart.js', 'js/backup.js', 'js/query.js', 'manifest.webmanifest', 'icons/icon-180.png', 'icons/icon-192.png'];
const SHELL_CACHE = 'shell-' + VERSION;
const OCR_CACHE = 'ocr-v1';

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(SHELL_CACHE).then((c) => c.addAll(SHELL)).then(() => self.skipWaiting()));
});
self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys().then((keys) => Promise.all(keys.filter((k) => k !== SHELL_CACHE && k !== OCR_CACHE).map((k) => caches.delete(k)))).then(() => self.clients.claim()));
});
self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.origin !== location.origin) return;
  if (url.pathname.endsWith('/inbox.json') || url.pathname.includes('/cai-dat/')) return;
  if (url.pathname.includes('/vendor/')) {
    // Bộ đọc chữ: tải 1 lần rồi giữ lại
    e.respondWith(caches.open(OCR_CACHE).then(async (c) => (await c.match(e.request)) || fetch(e.request).then((r) => { if (r.ok) c.put(e.request, r.clone()); return r; })));
    return;
  }
  // Giao diện: lấy bản mới nếu có mạng, mất mạng thì dùng bản đã lưu
  e.respondWith(fetch(e.request).then((r) => { if (r.ok) caches.open(SHELL_CACHE).then((c) => c.put(e.request, r.clone())); return r; })
    .catch(() => caches.match(e.request, { ignoreSearch: true }).then((r) => r || caches.match('index.html'))));
});
