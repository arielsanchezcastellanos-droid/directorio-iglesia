const CACHE_NAME = 'fuente-de-vida-v29-cache-v5';
const SHARE_CACHE = 'fuente-de-vida-share-target';
const ASSETS = [
  './',
  './index.html',
  './manifest.json',
  './logo.png',
  './icon-192.png',
  './icon-512.png'
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) => cache.addAll(ASSETS))
  );
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(
        keys
          .filter((k) => k !== CACHE_NAME && k !== SHARE_CACHE)
          .map((k) => caches.delete(k))
      )
    )
  );
  self.clients.claim();
});

async function notifyClientsNewVersion() {
  const clients = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
  for (const client of clients) {
    client.postMessage({ type: 'NEW_VERSION_AVAILABLE' });
  }
}

self.addEventListener('fetch', (event) => {
  const url = new URL(event.request.url);

  // Recepción directa de archivos compartidos desde WhatsApp / Android (Web Share Target)
  if (event.request.method === 'POST' && url.pathname.endsWith('/share-target')) {
    event.respondWith((async () => {
      try {
        const formData = await event.request.formData();
        const file = formData.get('backup_file');
        if (file) {
          const text = await file.text();
          const cache = await caches.open(SHARE_CACHE);
          const metaHeader = encodeURIComponent(file.name || 'Respaldo_Compartido.json');
          await cache.put(
            './shared-backup.json',
            new Response(text, {
              headers: {
                'Content-Type': 'application/json; charset=utf-8',
                'X-Shared-Filename': metaHeader
              }
            })
          );
        }
      } catch (err) {
        // Si falla la lectura, igual redirige a la app
      }
      return Response.redirect('./index.html?shared=1', 303);
    })());
    return;
  }

  if (event.request.method !== 'GET') return;

  const isHtmlRequest =
    event.request.mode === 'navigate' ||
    url.pathname.endsWith('/') ||
    url.pathname.endsWith('/index.html');

  event.respondWith(
    caches.match(event.request).then((cached) => {
      const networkFetch = fetch(event.request, isHtmlRequest ? { cache: 'no-cache' } : undefined)
        .then(async (response) => {
          if (response && response.status === 200 && response.type === 'basic') {
            const cloneForCache = response.clone();
            if (isHtmlRequest && cached) {
              try {
                const [oldText, newText] = await Promise.all([
                  cached.clone().text(),
                  response.clone().text()
                ]);
                const cache = await caches.open(CACHE_NAME);
                await cache.put(event.request, cloneForCache);
                if (newText && oldText && newText !== oldText) {
                  await notifyClientsNewVersion();
                }
              } catch (e) {
                const cache = await caches.open(CACHE_NAME);
                await cache.put(event.request, cloneForCache);
              }
            } else {
              const cache = await caches.open(CACHE_NAME);
              await cache.put(event.request, cloneForCache);
            }
          }
          return response;
        })
        .catch(() => cached || caches.match('./index.html'));

      return cached || networkFetch;
    })
  );
});
