// Network first, so updates arrive; cache keeps the app opening offline.
const CACHE = 'tempora-v42';
const FILES = ['./', 'index.html', 'engine.js?v=10', 'schedule-guard.js?v=2', 'app.js?v=33', 'task-scheduler.js?v=9', 'favicon.svg?v=2', 'site.webmanifest?v=2', 'apple-touch-icon.png?v=3'];
self.addEventListener('install', e => { self.skipWaiting(); e.waitUntil(caches.open(CACHE).then(c => c.addAll(FILES))); });
self.addEventListener('activate', e => e.waitUntil(
  caches.keys().then(keys => Promise.all(keys.filter(k => k !== CACHE).map(k => caches.delete(k)))).then(() => self.clients.claim())));
self.addEventListener('fetch', e => {
  if (e.request.method !== 'GET' || new URL(e.request.url).origin !== location.origin) return;
  e.respondWith(fetch(e.request, { cache: 'no-cache' }).then(res => {
    if (res.ok) { const copy = res.clone(); caches.open(CACHE).then(c => c.put(e.request, copy)); }
    return res;
  }).catch(() => caches.match(e.request)));
});

self.addEventListener('push', event => {
  let payload = {};
  try { payload = event.data ? event.data.json() : {}; } catch {}
  event.waitUntil(self.registration.showNotification(payload.title || 'Tempora', {
    body: payload.body || "Your event has ended.",
    icon: './apple-touch-icon.png',
    badge: './apple-touch-icon.png',
    tag: payload.tag || 'tempora-alert',
    renotify: true,
    data: { url: payload.url || './' }
  }));
});
self.addEventListener('notificationclick', event => {
  event.notification.close();
  const target = new URL(event.notification.data?.url || './', self.registration.scope).href;
  event.waitUntil(self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then(async clients => {
    for (const client of clients) {
      if ('focus' in client) {
        await client.navigate(target);
        return client.focus();
      }
    }
    return self.clients.openWindow(target);
  }));
});
