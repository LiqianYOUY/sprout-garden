const CACHE = 'sprout-garden-v5';
const SHELL = './index.html?v=5';
const FILES = [
  SHELL, './manifest.webmanifest',
  './src/app.js?v=5', './src/core.js?v=4', './src/storage.js?v=4', './src/catalog.js?v=4',
  './src/github.js?v=4', './src/archive.js', './src/merge.js?v=4', './src/ui.js?v=4', './src/journal.js?v=4', './src/entry-form.js?v=4',
  './src/styles.css?v=4', './src/journal.css?v=4', './src/entry-form.css?v=4',
  './assets/icon.svg', './assets/hero-garden.svg', './assets/strawberry.svg', './assets/kangkong.svg',
  './assets/pepper.svg', './assets/tomato.svg', './assets/lettuce.svg', './assets/custom.svg', './assets/amaranth.svg',
];
const appURL = path => new URL(path, self.registration.scope).href;
const assets = new Set(FILES.map(appURL));

self.addEventListener('install', event => {
  event.waitUntil((async () => {
    const cache = await caches.open(CACHE);
    // Only switch to this release once its entire module graph is available offline.
    await cache.addAll(FILES.map(path => new Request(appURL(path), { cache: 'reload' })));
    await self.skipWaiting();
  })());
});

self.addEventListener('activate', event => {
  event.waitUntil((async () => {
    const keys = await caches.keys();
    await Promise.all(keys.filter(key => key.startsWith('sprout-garden-') && key !== CACHE)
      .map(key => caches.delete(key)));
    await self.clients.claim();
  })());
});

self.addEventListener('fetch', event => {
  const request = event.request;
  if (request.method !== 'GET') return;
  const url = new URL(request.url);
  const navigation = request.mode === 'navigate' && url.origin === self.location.origin
    && [appURL('./'), appURL('./index.html')].includes(url.origin + url.pathname);
  if (!navigation && !assets.has(url.href)) return;
  event.respondWith((async () => {
    // Keep local previews live. Deployed modules and styles share one release cache.
    if (navigation || ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname)) {
      try {
        const response = await fetch(request, { cache: 'no-cache' });
        if (response.ok) return response;
      } catch { /* Use the installed release without a connection. */ }
    }
    const cached = await caches.match(navigation ? appURL(SHELL) : request, { cacheName: CACHE });
    return cached || fetch(request);
  })());
});
self.addEventListener('notificationclick',event=>{event.notification.close();const url=new URL('./#care',self.registration.scope).href;event.waitUntil(self.clients.matchAll({type:'window'}).then(clients=>{const client=clients.find(c=>c.url.startsWith(self.registration.scope));if(client){client.navigate(url);return client.focus();}return self.clients.openWindow(url);}));});
