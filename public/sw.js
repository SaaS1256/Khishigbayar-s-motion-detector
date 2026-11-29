// Асаргаа — Web Push service worker: уналтын мэдэгдлийг сайт хаалттай байсан ч харуулна.
self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", (e) => e.waitUntil(self.clients.claim()));

self.addEventListener("push", (e) => {
  let d = {};
  try {
    d = e.data ? e.data.json() : {};
  } catch {
    d = { title: "Асаргаа", body: e.data ? e.data.text() : "" };
  }
  e.waitUntil(
    self.registration.showNotification(d.title || "Асаргаа", {
      body: d.body || "",
      tag: d.tag || "motioncare",
      renotify: true,
      requireInteraction: Boolean(d.urgent),
      icon: "/icon-192.png",
      badge: "/badge-72.png",
      vibrate: d.urgent ? [400, 150, 400, 150, 800] : [200],
      data: { url: d.url || "/" },
    }),
  );
});

self.addEventListener("notificationclick", (e) => {
  e.notification.close();
  const url = new URL((e.notification.data && e.notification.data.url) || "/", self.location.origin).href;
  e.waitUntil(
    (async () => {
      const wins = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
      for (const w of wins) {
        if (w.url.startsWith(self.location.origin)) {
          await w.focus();
          return;
        }
      }
      await self.clients.openWindow(url);
    })(),
  );
});
