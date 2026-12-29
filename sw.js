// Offline-Cache. Nach Änderungen an der App die Versionsnummer erhöhen.
var CACHE = 'milchbuch-v16';
var ASSETS = ['./', './index.html', './hilfe.html', './style.css', './app.js', './scan.js', './zip.js', './vendor/jspdf.umd.min.js', './vendor/pdf-lib.min.js',
  './manifest.webmanifest', './icon-180.png', './icon-512.png'];

self.addEventListener('install', function (e) {
  e.waitUntil(caches.open(CACHE).then(function (c) {
    // cache: 'reload' umgeht den HTTP-Cache, damit wirklich die neue Version gespeichert wird
    return c.addAll(ASSETS.map(function (u) { return new Request(u, { cache: 'reload' }); }));
  }).then(function () { return self.skipWaiting(); }));
});
self.addEventListener('activate', function (e) {
  e.waitUntil(caches.keys().then(function (keys) {
    return Promise.all(keys.filter(function (k) { return k !== CACHE; }).map(function (k) { return caches.delete(k); }));
  }).then(function () { return self.clients.claim(); }));
});
self.addEventListener('fetch', function (e) {
  if (e.request.method !== 'GET') return;
  e.respondWith(caches.match(e.request, { ignoreSearch: true }).then(function (r) { return r || fetch(e.request); }));
});
