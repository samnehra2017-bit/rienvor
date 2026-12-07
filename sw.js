/* RIENVOR service worker.
 *
 * Deliberately conservative. The failure mode of an over-eager service worker
 * is a site that serves stale pages for days, which is worse than having no
 * service worker at all. So:
 *
 *   - Navigations (HTML) are NETWORK-FIRST. The network answer always wins when
 *     it is available; the cache is only a fallback when the visitor is offline.
 *   - Static assets (css/js/images/fonts) are STALE-WHILE-REVALIDATE: instant
 *     from cache, refreshed in the background for next time.
 *   - /api/* is NEVER touched. The Rating Check must always hit the live
 *     engine — a cached rating is a wrong rating.
 *
 * Bump CACHE_VERSION on any deploy that changes what should be re-fetched.
 */

var CACHE_VERSION = 'rienvor-v3';
var OFFLINE_URL = '/404';

var PRECACHE = [
  '/',
  '/css/style.css?v=14',
  '/js/main.js?v=15'
];

self.addEventListener('install', function (event) {
  event.waitUntil(
    caches.open(CACHE_VERSION)
      .then(function (cache) { return cache.addAll(PRECACHE); })
      // A failed precache must not block activation.
      .catch(function () { return null; })
      .then(function () { return self.skipWaiting(); })
  );
});

self.addEventListener('activate', function (event) {
  event.waitUntil(
    caches.keys().then(function (keys) {
      return Promise.all(keys.map(function (k) {
        return k === CACHE_VERSION ? null : caches.delete(k);
      }));
    }).then(function () { return self.clients.claim(); })
  );
});

function isStaticAsset(url) {
  return /\.(css|js|png|jpg|jpeg|webp|svg|ico|woff2?)$/i.test(url.pathname);
}

self.addEventListener('fetch', function (event) {
  var req = event.request;
  if (req.method !== 'GET') return;

  var url;
  try { url = new URL(req.url); } catch (e) { return; }

  // Same-origin only. Never intercept analytics, fonts from third parties, etc.
  if (url.origin !== self.location.origin) return;

  // The rating engine must always be live.
  if (url.pathname.indexOf('/api/') === 0) return;

  // HTML: network-first, cache as offline fallback.
  if (req.mode === 'navigate') {
    event.respondWith(
      fetch(req).then(function (res) {
        var copy = res.clone();
        caches.open(CACHE_VERSION).then(function (c) { c.put(req, copy); });
        return res;
      }).catch(function () {
        return caches.match(req).then(function (hit) {
          return hit || caches.match(OFFLINE_URL) || Response.error();
        });
      })
    );
    return;
  }

  // Static assets: serve from cache, refresh in the background.
  if (isStaticAsset(url)) {
    event.respondWith(
      caches.match(req).then(function (hit) {
        var net = fetch(req).then(function (res) {
          if (res && res.status === 200) {
            var copy = res.clone();
            caches.open(CACHE_VERSION).then(function (c) { c.put(req, copy); });
          }
          return res;
        }).catch(function () { return hit; });
        return hit || net;
      })
    );
  }
});
