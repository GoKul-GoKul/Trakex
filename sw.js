// Trakex hardened service worker v67
const CACHE_NAME = "trakex-shell-v67";
const STATIC_ASSETS = [
  "./assets/icon.svg?v=8",
  "./assets/icon-192.png?v=8",
  "./assets/icon-512.png?v=8",
  "./assets/apple-touch-icon.png?v=8",
  "./assets/hero-coins.svg"
];

function isSensitiveRequest(url) {
  const host = url.hostname.toLowerCase();
  const path = url.pathname.toLowerCase();
  if (host.includes("supabase.co") || host.includes("supabase.in")) return true;
  if (path.endsWith("/config.js")) return true;
  if (path.includes("/auth/") || path.includes("/rest/") || path.includes("/functions/") || path.includes("/storage/")) return true;
  return false;
}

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

self.addEventListener("message", (event) => {
  if (event.data && event.data.type === "CLEAR_CACHE") {
    event.waitUntil(
      caches.keys().then((keys) => Promise.all(keys.map((k) => caches.delete(k))))
    );
  }
});

self.addEventListener("fetch", (event) => {
  const { request } = event;
  if (request.method !== "GET") return;

  const url = new URL(request.url);
  if (isSensitiveRequest(url)) return;
  if (url.origin !== self.location.origin) return;

  const isStaticMedia = /\.(jpg|jpeg|png|webp|svg|ico)$/i.test(url.pathname);
  if (isStaticMedia) {
    event.respondWith(
      caches.match(request).then(
        (cached) =>
          cached ||
          fetch(request).then((response) => {
            if (response.ok && response.type === "basic") {
              const cc = (response.headers.get("cache-control") || "").toLowerCase();
              if (!cc.includes("no-store") && !cc.includes("private")) {
                const copy = response.clone();
                caches.open(CACHE_NAME).then((cache) => cache.put(request, copy));
              }
            }
            return response;
          })
      )
    );
    return;
  }

  // Network-first for HTML/JS/CSS shell; never cache no-store/private/non-basic responses
  event.respondWith(
    fetch(request)
      .then((response) => {
        if (response.ok && response.type === "basic") {
          const cc = (response.headers.get("cache-control") || "").toLowerCase();
          if (!cc.includes("no-store") && !cc.includes("private")) {
            const copy = response.clone();
            caches.open(CACHE_NAME).then((cache) => cache.put(request, copy));
          }
        }
        return response;
      })
      .catch(() => caches.match(request))
  );
});
