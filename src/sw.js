// Caches the app shell only: the built files listed below, from this origin.
// Requests to Supabase are never intercepted, so no trip data is ever cached.
// __VERSION__ and __FILES__ are filled in by vite.config.js.
const CACHE = 'fareshare-__VERSION__';
const FILES = __FILES__;
// Hosts may send "Vary: Origin", which would make cached scripts look like misses.
const MATCH = { cacheName: CACHE, ignoreVary: true };
const urls = new Set(FILES.map((file) => new URL(file, self.registration.scope).href));

self.addEventListener('install', (event) => {
  event.waitUntil(caches.open(CACHE).then((cache) => cache.addAll(FILES.map((f) => new Request(f, { cache: 'reload' })))).then(() => self.skipWaiting()));
});
self.addEventListener('activate', (event) => {
  event.waitUntil(caches.keys()
    .then((keys) => Promise.all(keys.filter((k) => k.startsWith('fareshare-') && k !== CACHE).map((k) => caches.delete(k))))
    .then(() => self.clients.claim()));
});
self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET') return;
  if (request.mode === 'navigate' && request.url.split(/[?#]/)[0] === self.registration.scope) {
    // Fresh page when online, cached shell when not.
    event.respondWith(fetch(request).catch(() => caches.match('./', MATCH)));
  } else if (urls.has(request.url)) {
    event.respondWith(caches.match(request, MATCH).then((hit) => hit ?? fetch(request)));
  }
});
