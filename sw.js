// Service worker: keeps the app working (and the Emergency Call button usable) without internet.
// Updates reach phones by themselves: app files are always fetched fresh from the network
// (bypassing the browser cache) and the saved copy is used only when the phone is offline.
// When you change app files, also raise the ?v= number on the css/js links in the .html files
// and the VERSION below (both the same number).
var VERSION = "13";
var CACHE = "rescue-labs-v" + VERSION;
importScripts("outbox.js?v=" + VERSION);
var FILES = [
  "./", "index.html", "privacy.html", "manifest.webmanifest",
  "styles.css?v=" + VERSION, "config.js?v=" + VERSION, "i18n.js?v=" + VERSION, "app.js?v=" + VERSION, "outbox.js?v=" + VERSION,
  "icons/icon-192.png", "icons/icon-512.png", "icons/apple-touch-icon.png", "icons/logo-clear.png?v=" + VERSION
];

self.addEventListener("install", function (e) {
  e.waitUntil(caches.open(CACHE).then(function (c) {
    // cache: "reload" = skip the browser's own HTTP cache, so old files are never saved again.
    return c.addAll(FILES.map(function (f) { return new Request(f, { cache: "reload" }); }));
  }).then(function () { return self.skipWaiting(); }));
});

self.addEventListener("activate", function (e) {
  e.waitUntil(caches.keys().then(function (keys) {
    return Promise.all(keys.filter(function (k) { return k !== CACHE; }).map(function (k) { return caches.delete(k); }));
  }).then(function () { return self.clients.claim(); }));
});

// App files: always from the network (no browser cache), saved copy only when offline.
// Backend, maps and other sites are never touched.
self.addEventListener("fetch", function (e) {
  var req = e.request;
  var url = new URL(req.url);
  if (req.method !== "GET" || url.origin !== location.origin) return;
  e.respondWith(
    fetch(req.url, { cache: "no-store", credentials: "same-origin" }).then(function (res) {
      if (res.ok) {
        var copy = res.clone();
        caches.open(CACHE).then(function (c) { c.put(req, copy); });
      }
      return res;
    }).catch(function () {
      return caches.match(req, { ignoreSearch: req.mode === "navigate" }).then(function (r) {
        return r || caches.match("index.html");
      });
    })
  );
});

// Reports saved while offline: on phones that support it (most Android phones), the browser
// wakes this worker when the internet is back and it sends them, even if the app is closed.
self.addEventListener("sync", function (e) {
  if (e.tag !== "rl-outbox") return;
  e.waitUntil(self.RLOutbox.flush().then(function (r) {
    return self.clients.matchAll().then(function (cs) { cs.forEach(function (c) { c.postMessage({ type: "rl-outbox" }); }); })
      .then(function () { if (r.left) throw new Error("still offline"); });   // the browser tries again later
  }));
});
