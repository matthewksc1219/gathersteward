/* GatherSteward service worker — cache-first app shell, works offline after first load */
var CACHE = 'gathersteward-v1.4.0';
var ASSETS = [
  '.', 'index.html', 'css/styles.css', 'js/core.js', 'js/i18n.js', 'js/app.js',
  'manifest.webmanifest', 'version.json', 'assets/icon-192.png', 'assets/icon-512.png',
  'assets/icon-180.png', 'assets/favicon-32.png', 'assets/icon.svg'
];
self.addEventListener('install', function (e) {
  e.waitUntil(caches.open(CACHE).then(function (c) { return c.addAll(ASSETS); })
    .then(function () { return self.skipWaiting(); }));
});
self.addEventListener('activate', function (e) {
  e.waitUntil(caches.keys().then(function (keys) {
    return Promise.all(keys.filter(function (k) { return k !== CACHE; })
      .map(function (k) { return caches.delete(k); }));
  }).then(function () { return self.clients.claim(); }));
});
self.addEventListener('fetch', function (e) {
  if (e.request.method !== 'GET') return;
  var url = new URL(e.request.url);
  if (url.origin !== self.location.origin) return; /* AI endpoints: network only */
  if (url.pathname.endsWith('version.json')) {
    e.respondWith(fetch(e.request).catch(function () {
      return caches.match(e.request);
    }));
    return;
  }
  e.respondWith(caches.match(e.request).then(function (hit) {
    return hit || fetch(e.request).then(function (res) {
      var copy = res.clone();
      caches.open(CACHE).then(function (c) { c.put(e.request, copy); });
      return res;
    });
  }));
});
