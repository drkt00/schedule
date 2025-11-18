const APP_VERSION = "v1";
const STATIC_CACHE = `schedule-static-${APP_VERSION}`;
const DATA_CACHE = `schedule-data-${APP_VERSION}`;
const APP_SHELL = ["/", "/index.html", "/manifest.webmanifest", "/favicon.svg"];

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches.open(STATIC_CACHE).then((cache) => cache.addAll(APP_SHELL))
  );
  self.skipWaiting();
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(
        keys
          .filter((key) => key !== STATIC_CACHE && key !== DATA_CACHE)
          .map((key) => caches.delete(key))
      )
    )
  );
  self.clients.claim();
});

const fetchScheduleWithCache = async (request) => {
  try {
    const response = await fetch(request);
    if (response && response.ok) {
      const copy = response.clone();
      const cache = await caches.open(DATA_CACHE);
      await cache.put(request, copy);
    }
    return response;
  } catch (error) {
    const cache = await caches.open(DATA_CACHE);
    const cached = await cache.match(request);
    if (cached) {
      return cached;
    }
    return new Response(JSON.stringify({ message: "offline" }), {
      status: 503,
      headers: { "Content-Type": "application/json" }
    });
  }
};

const staleWhileRevalidate = (request) =>
  caches.match(request).then((cached) => {
    const networkFetch = fetch(request)
      .then((response) => {
        if (response && response.ok) {
          const copy = response.clone();
          caches.open(STATIC_CACHE).then((cache) => cache.put(request, copy));
        }
        return response;
      })
      .catch(() => cached);

    return cached ?? networkFetch;
  });

self.addEventListener("fetch", (event) => {
  const { request } = event;

  if (request.method !== "GET") {
    return;
  }

  const url = new URL(request.url);

  if (url.origin === self.location.origin && url.pathname === "/api/schedule") {
    event.respondWith(fetchScheduleWithCache(request));
    return;
  }

  if (request.mode === "navigate") {
    event.respondWith(
      fetch(request)
        .then((response) => {
          const copy = response.clone();
          caches.open(STATIC_CACHE).then((cache) => cache.put(request, copy));
          return response;
        })
        .catch(async () => {
          const cached = await caches.match(request);
          if (cached) {
            return cached;
          }
          return caches.match("/index.html");
        })
    );
    return;
  }

  if (
    APP_SHELL.includes(url.pathname) ||
    ["style", "script", "font", "image", "worker"].includes(request.destination)
  ) {
    event.respondWith(staleWhileRevalidate(request));
  }
});

self.addEventListener("push", (event) => {
  if (!event.data) {
    return;
  }

  let payload;
  try {
    payload = event.data.json();
  } catch (error) {
    payload = { title: "Оновлення розкладу", body: event.data.text() };
  }

  const title = payload?.title ?? "Оновлення розкладу";
  const options = {
    body: payload?.body ?? "Розклад оновлено",
    data: payload?.data ?? {},
    icon: "/favicon.svg",
    badge: "/favicon.svg",
    tag: payload?.tag
  };

  event.waitUntil(self.registration.showNotification(title, options));
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const destination = event.notification?.data?.url ?? "/";
  const targetUrl = new URL(destination, self.location.origin).href;

  event.waitUntil(
    self.clients
      .matchAll({ type: "window", includeUncontrolled: true })
      .then((clients) => {
        const matchingClient = clients.find((client) => client.url === targetUrl);
        if (matchingClient) {
          return matchingClient.focus();
        }
        return self.clients.openWindow(targetUrl);
      })
  );
});
