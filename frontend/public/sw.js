// QueUp service worker — same-origin asset caching.
// Cache version is bumped manually; the full offline strategy lands in Milestone 3.

const CACHE_NAME = 'queup-shell-v3';
const APP_SHELL = ['/', '/manifest.webmanifest', '/icon.svg'];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches
      .open(CACHE_NAME)
      .then((cache) => cache.addAll(APP_SHELL))
      .then(() => self.skipWaiting()),
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((cacheNames) =>
        Promise.all(
          cacheNames
            .filter((cacheName) => cacheName !== CACHE_NAME)
            .map((cacheName) => caches.delete(cacheName)),
        ),
      )
      .then(() => self.clients.claim()),
  );
});

self.addEventListener('fetch', (event) => {
  const { request } = event;

  if (request.method !== 'GET') {
    return;
  }

  const url = new URL(request.url);

  // Never cache API traffic; only same-origin static assets are served from the cache.
  if (url.origin !== self.location.origin || url.pathname.startsWith('/api/')) {
    return;
  }

  // Navigation requests are network-first so a new deploy's index.html (and its new
  // hashed /assets/* bundles) reaches clients immediately; the cached shell is only a
  // fallback when offline. Cache-first is reserved for the immutable hashed assets,
  // which are re-fetched anyway whenever index.html changes.
  if (request.mode === 'navigate') {
    event.respondWith(
      fetch(request)
        .then((networkResponse) => {
          if (networkResponse.ok && networkResponse.type === 'basic') {
            const responseToCache = networkResponse.clone();
            caches.open(CACHE_NAME).then((cache) => cache.put(request, responseToCache));
          }

          return networkResponse;
        })
        .catch(() => caches.match('/')),
    );

    return;
  }

  event.respondWith(
    caches.match(request).then((cachedResponse) => {
      if (cachedResponse) {
        return cachedResponse;
      }

      return fetch(request)
        .then((networkResponse) => {
          if (networkResponse.ok && networkResponse.type === 'basic') {
            const responseToCache = networkResponse.clone();
            caches.open(CACHE_NAME).then((cache) => cache.put(request, responseToCache));
          }

          return networkResponse;
        })
        .catch(() => caches.match('/'));
    }),
  );
});

self.addEventListener('push', (event) => {
  let payload = {};
  if (event.data) {
    try {
      payload = event.data.json();
    } catch (err) {
      payload = err ? { body: event.data.text() } : {};
    }
  }

  const title = typeof payload.title === 'string' && payload.title ? payload.title : 'QueUp Alert';
  const body =
    typeof payload.body === 'string' && payload.body
      ? payload.body
      : 'Check your live ticket for an update.';
  const url = typeof payload.url === 'string' && payload.url ? payload.url : '/';
  const tag = typeof payload.tag === 'string' && payload.tag ? payload.tag : undefined;
  const vibrate = Array.isArray(payload.vibrate) ? payload.vibrate : [250, 100, 250];

  event.waitUntil(
    self.registration.showNotification(title, {
      body,
      icon: '/icon.svg',
      badge: '/icon.svg',
      tag,
      renotify: Boolean(tag),
      requireInteraction: Boolean(payload.requireInteraction),
      vibrate,
      data: { url },
    }),
  );
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const rawUrl = (event.notification.data && event.notification.data.url) || '/';
  const targetUrl = new URL(rawUrl, self.location.origin).href;

  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((windowClients) => {
      const existing = windowClients.find(
        (client) => client.url.startsWith(self.location.origin) && 'focus' in client,
      );
      if (existing) {
        return existing.focus().then((focused) => {
          if (focused && focused.url !== targetUrl && 'navigate' in focused) {
            return focused.navigate(targetUrl);
          }
          return focused;
        });
      }
      if (self.clients.openWindow) {
        return self.clients.openWindow(targetUrl);
      }
      return undefined;
    }),
  );
});
