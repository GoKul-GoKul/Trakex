// Trakex Service Worker v4
// Uses network-first for HTML/CSS/JS so updates appear immediately,
// and cache-first for static image/icon assets.
const CACHE_NAME = "trakex-shell-v4";
const STATIC_ASSETS = ["./assets/icon.svg", "./assets/hero-coins.jpg"];

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) => cache.addAll(STATIC_ASSETS).catch(() => {}))
  );
  self.skipWaiting();
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(keys.filter((k) => k !== CACHE_NAME).map((k) => caches.delete(k)))
    )
  );
  self.clients.claim();
});

self.addEventListener("fetch", (event) => {
  const { request } = event;
  if (request.method !== "GET") return;

  const url = new URL(request.url);
  // Never cache Supabase API traffic or config.js
  if (url.hostname.includes("supabase.co") || url.pathname.endsWith("/config.js")) {
    return;
  }

  // Only handle same-origin assets
  if (url.origin !== self.location.origin) return;

  const isStaticMedia = /\.(jpg|jpeg|png|webp|svg|ico)$/i.test(url.pathname);

  if (isStaticMedia) {
    event.respondWith(
      caches.match(request).then(
        (cached) =>
          cached ||
          fetch(request).then((response) => {
            if (response.ok) {
              const copy = response.clone();
              caches.open(CACHE_NAME).then((cache) => cache.put(request, copy));
            }
            return response;
          })
      )
    );
    return;
  }

  // Network-first for HTML, CSS, JS, manifest so changes reflect immediately
  event.respondWith(
    fetch(request)
      .then((response) => {
        if (response.ok) {
          const copy = response.clone();
          caches.open(CACHE_NAME).then((cache) => cache.put(request, copy));
        }
        return response;
      })
      .catch(() => caches.match(request))
  );
});
