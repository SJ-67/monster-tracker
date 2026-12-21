const CACHE = "monster-tracker-v11";
const ASSETS = ["./", "index.html", "style.css", "app.js", "catalog.js", "achievements.js", "casino-audio.js", "casino.js", "work.js", "manifest.json", "icon.svg"];

self.addEventListener("install", (event) => {
  event.waitUntil(caches.open(CACHE).then((c) => c.addAll(ASSETS)));
  self.skipWaiting();
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches.keys().then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
  );
  self.clients.claim();
});

self.addEventListener("fetch", (event) => {
  const url = new URL(event.request.url);
  // Firestore/Firebase/Scanner-Requests nie aus dem Cache bedienen
  if (url.origin !== location.origin) return;

  // Network-first UND am Browser-HTTP-Cache vorbei (sonst merkt man Updates
  // teils erst nach mehreren Reloads), Cache nur als Offline-Fallback.
  event.respondWith(
    fetch(event.request.url, { cache: "no-store" })
      .then((res) => {
        const copy = res.clone();
        caches.open(CACHE).then((c) => c.put(event.request, copy));
        return res;
      })
      .catch(() => caches.match(event.request))
  );
});
