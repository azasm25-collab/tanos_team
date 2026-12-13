const offlineCache = "shieldpay-offline-v1";

self.addEventListener("install", event => {
  event.waitUntil(caches.open(offlineCache).then(cache => cache.add("/offline.html")));
});

self.addEventListener("activate", event => {
  event.waitUntil(Promise.all([
    self.clients.claim(),
    caches.keys().then(keys => Promise.all(keys.filter(key => key.startsWith("shieldpay-offline-") && key !== offlineCache)
      .map(key => caches.delete(key)))),
  ]));
});

self.addEventListener("fetch", event => {
  const url = new URL(event.request.url);
  if (url.origin !== self.location.origin || event.request.mode !== "navigate" || url.pathname.startsWith("/api/")) return;
  event.respondWith(fetch(event.request, { cache: "no-store" }).catch(async () => {
    return await caches.match("/offline.html") ?? new Response("ShieldPay is offline.", {
      status: 503, headers: {"Content-Type": "text/plain; charset=utf-8"},
    });
  }));
});

self.addEventListener("push", event => {
  let text = "ShieldPay";
  try {
    const payload = event.data?.json();
    if (typeof payload?.text === "string") text = payload.text.slice(0, 240);
  } catch {}
  event.waitUntil(self.registration.showNotification("ShieldPay", {
    body: text, icon: "/shieldpay-192.png",
  }));
});

self.addEventListener("notificationclick", event => {
  event.notification.close();
  event.waitUntil(self.clients.openWindow("/app/overview"));
});
