const V = 'kc-v18';
const FILES = ['./', './index.html', './style.css', './core.js', './app.js', './manifest.webmanifest', './icon-192.png', './icon-512.png', './icon-180.png', './logo.jpg', './icon-mask-192.png', './icon-mask-512.png', './lib/qrcode.js', './lib/mqtt.min.js'];
self.addEventListener('install', e => { e.waitUntil(caches.open(V).then(c => c.addAll(FILES))); self.skipWaiting(); });
self.addEventListener('activate', e => { e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k !== V).map(k => caches.delete(k))))); self.clients.claim(); });
self.addEventListener('fetch', e => {
  const u = new URL(e.request.url);
  if (u.origin !== location.origin || e.request.method !== 'GET') return;
  e.respondWith(fetch(e.request).then(r => { const cp = r.clone(); caches.open(V).then(c => c.put(e.request, cp)); return r; })
    .catch(() => caches.match(e.request, { ignoreSearch: true })));
});
