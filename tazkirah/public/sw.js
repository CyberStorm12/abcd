/* তাযকিরাহ service worker — push reminders + notification clicks. */
self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", (event) => event.waitUntil(self.clients.claim()));

self.addEventListener("push", (event) => {
  let data = {};
  try {
    data = event.data ? event.data.json() : {};
  } catch (e) {
    data = { title: "তাযকিরাহ", body: event.data ? event.data.text() : "" };
  }
  event.waitUntil(
    self.registration.showNotification(data.title || "তাযকিরাহ", {
      body: data.body || "",
      icon: "/icons/icon-192.png",
      badge: "/icons/badge-96.png",
      tag: data.tag || undefined,
      renotify: Boolean(data.tag),
      lang: "bn",
      data: { url: data.url || "/" },
      timestamp: Date.now(),
    }),
  );
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const target = new URL((event.notification.data && event.notification.data.url) || "/", self.location.origin).href;
  event.waitUntil(
    (async () => {
      const windows = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
      for (const client of windows) {
        if (new URL(client.url).origin === self.location.origin && "focus" in client) {
          try {
            await client.navigate(target);
          } catch (e) {}
          return client.focus();
        }
      }
      return self.clients.openWindow(target);
    })(),
  );
});

/* The browser replaced its push subscription: subscribe again with the same key, and let the server swap the old address for the new one. */
self.addEventListener("pushsubscriptionchange", (event) => {
  event.waitUntil(
    (async () => {
      const old = event.oldSubscription;
      const sub = event.newSubscription || (old && old.options ? await self.registration.pushManager.subscribe(old.options) : null);
      if (!sub || !old) return;
      await fetch("/api/push/subscribe", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ oldEndpoint: old.endpoint, subscription: sub.toJSON() }),
      });
    })().catch(() => {}),
  );
});

/* ── Offline reading: static assets cache-first, visited pages network-first ── */
const STATIC_CACHE = "tazkirah-static-v1";
const PAGE_CACHE = "tazkirah-pages-v1";
const MAX_PAGES = 120;

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches.keys().then((keys) => Promise.all(keys.filter((k) => k.startsWith("tazkirah-") && k !== STATIC_CACHE && k !== PAGE_CACHE).map((k) => caches.delete(k)))),
  );
});

async function trim(cacheName, max) {
  const cache = await caches.open(cacheName);
  const keys = await cache.keys();
  for (let i = 0; i < keys.length - max; i++) await cache.delete(keys[i]);
}

async function cacheFirst(request) {
  const hit = await caches.match(request);
  if (hit) return hit;
  const res = await fetch(request);
  if (res.ok) (await caches.open(STATIC_CACHE)).put(request, res.clone());
  return res;
}

async function networkFirst(request) {
  try {
    const res = await fetch(request);
    if (res.ok && res.type === "basic") {
      const cache = await caches.open(PAGE_CACHE);
      await cache.put(request, res.clone());
      trim(PAGE_CACHE, MAX_PAGES);
    }
    return res;
  } catch (e) {
    const hit = await caches.match(request);
    if (hit) return hit;
    if (request.mode === "navigate") {
      return new Response(
        '<!doctype html><html lang="bn"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>তাযকিরাহ</title><body style="margin:0;min-height:100vh;display:grid;place-items:center;background:#f3ede2;color:#1e1b15;font-family:sans-serif;text-align:center"><main><p style="color:#1d4f3e;font-weight:600">◆ তাযকিরাহ</p><h1 style="font-size:20px">ইন্টারনেট সংযোগ নেই</h1><p>আগে খোলা পাতাগুলো অফলাইনেও পড়া যায়।</p></main></body></html>',
        { headers: { "content-type": "text/html; charset=utf-8" } },
      );
    }
    throw e;
  }
}

self.addEventListener("fetch", (event) => {
  const req = event.request;
  if (req.method !== "GET") return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;
  if (url.pathname.startsWith("/_next/static/") || url.pathname.startsWith("/icons/")) {
    event.respondWith(cacheFirst(req));
  } else if (req.mode === "navigate" || url.pathname.startsWith("/api/quran/") || url.pathname.startsWith("/api/ayah/")) {
    event.respondWith(networkFirst(req));
  }
});
