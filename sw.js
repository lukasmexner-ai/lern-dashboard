// Service Worker: legt die Seite auf dem Gerät ab, damit sie ohne Internet startet.
// Mit Internet kommt immer die neueste Fassung.
const LAGER = 'lern-dashboard-seite', DATEIEN = ['./', 'index.html', 'style.css', 'core.js', 'speicher.js', 'app.js', 'manifest.webmanifest', 'icon-180.png', 'icon-512.png'];
self.addEventListener('install', e => e.waitUntil(caches.open(LAGER).then(c => c.addAll(DATEIEN.map(d => new Request(d, { cache: 'reload' })))).then(() => self.skipWaiting())));
self.addEventListener('activate', e => e.waitUntil(self.clients.claim()));
self.addEventListener('fetch', e => {
  if (e.request.method !== 'GET' || new URL(e.request.url).origin !== location.origin) return;
  e.respondWith((async () => {
    const c = await caches.open(LAGER), ab = new AbortController(), uhr = setTimeout(() => ab.abort(), 4000);
    try { const r = await fetch(e.request.url, { cache: 'no-cache', signal: ab.signal }); if (r.ok) c.put(e.request.url.split(/[?#]/)[0], r.clone()); return r; }
    catch (x) { return await c.match(e.request, { ignoreSearch: true }) || await c.match('index.html') || Response.error(); }
    finally { clearTimeout(uhr); }
  })());
});
