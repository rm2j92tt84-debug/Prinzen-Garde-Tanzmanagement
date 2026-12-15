// Service Worker: empfängt Push-Nachrichten und öffnet beim Antippen die Einteilung.
self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", (e) => e.waitUntil(self.clients.claim()));

self.addEventListener("push", (event) => {
  let data = { title: "Prinzen-Garde Köln", body: "", url: "/einteilung" };
  try {
    data = { ...data, ...event.data.json() };
  } catch {
    if (event.data) data.body = event.data.text();
  }
  event.waitUntil(
    self.registration.showNotification(data.title, {
      body: data.body,
      icon: "/icon-192.png",
      // Android/Samsung: kleines Symbol in der Statusleiste muss einfarbig und transparent sein
      badge: "/badge-96.png",
      vibrate: [120, 60, 120],
      data: { url: data.url },
      tag: data.url,
      renotify: true,
    }),
  );
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const url = new URL(event.notification.data?.url ?? "/einteilung", self.location.origin).href;
  event.waitUntil(
    self.clients.matchAll({ type: "window", includeUncontrolled: true }).then((list) => {
      // Vorhandenes Fenster nutzen; navigate() klappt nur bei Fenstern unter Kontrolle dieses Workers
      // (auf Android/Samsung oft nicht) – dann neues Fenster öffnen.
      for (const c of list)
        if ("focus" in c)
          return c
            .focus()
            .then((w) => (w && "navigate" in w ? w.navigate(url) : null))
            .catch(() => self.clients.openWindow(url));
      return self.clients.openWindow(url);
    }),
  );
});
