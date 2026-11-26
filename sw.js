const CACHE_NAME = "unitrack-v2";
const ASSETS = [
  "./",
  "./index.html",
  "./css/styles.css",
  "./js/firebase-config.js",
  "./js/auth.js",
  "./js/app.js",
  "./manifest.json",
  "./icon.svg"
];

self.addEventListener("install", (e) => {
  e.waitUntil(caches.open(CACHE_NAME).then((cache) => cache.addAll(ASSETS)));
});

self.addEventListener("fetch", (e) => {
  e.respondWith(
    fetch(e.request).catch(() => caches.match(e.request))
  );
});