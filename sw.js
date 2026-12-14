const V = 'kc-v21';
const FILES = ['./', './index.html', './style.css', './core.js', './app.js', './manifest.webmanifest', './manifest.webmanifest?v=3', './ojuara-c-192.png', './ojuara-c-512.png', './ojuara-m2-192.png', './ojuara-m2-512.png', './ojuara-192.png', './ojuara-512.png', './ojuara-180.png', './logo.jpg', './ojuara-mask-192.png', './ojuara-mask-512.png', './lib/qrcode.js', './lib/mqtt.min.js'];
self.addEventListener('install', e => { e.waitUntil(caches.open(V).then(c => c.addAll(FILES))); self.skipWaiting(); });
self.addEventListener('activate', e => { e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k !== V).map(k => caches.delete(k))))); self.clients.claim(); });
self.addEventListener('fetch', e => {
  const u = new URL(e.request.url);
  if (u.origin !== location.origin || e.request.method !== 'GET') return;
  e.respondWith(fetch(e.request).then(r => { const cp = r.clone(); caches.open(V).then(c => c.put(e.request, cp)); return r; })
    .catch(() => caches.match(e.request, { ignoreSearch: true })));
});
