'use strict';

/* ============================================================================
   ذكرياتنا — service worker
   App shell cached so the app opens instantly and shows a real offline state.
   Bump VERSION on a release that changes the shell files.
   ========================================================================== */

const VERSION = 'v21';
const SHELL_CACHE = `zekrayat-shell-${VERSION}`;
const MEDIA_CACHE = `zekrayat-media-${VERSION}`;

const SHELL = [
  '/',
  '/styles.css',
  '/fonts.css',
  '/theme-boot.js',
  '/i18n.js',
  '/app.js',
  '/manifest.webmanifest',
  '/icons/icon-192.png',
  '/icons/icon-512.png',
  '/icons/maskable-512.png',
  '/icons/apple-touch-icon.png',
  '/icons/logo-mark.png',
  '/icons/favicon-48.png',
  '/img/char/rest.webp',
  '/img/char/peek.webp',
];

const OFFLINE_HTML = `<!doctype html>
<html lang="ar" dir="rtl"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>ذكرياتنا</title>
<style>
  html,body{height:100%;margin:0}
  body{display:grid;place-items:center;background:#0a0818;color:#f7f5f3;
       font-family:"Cairo",system-ui,-apple-system,"Segoe UI",Tahoma,sans-serif;text-align:center;padding:32px}
  h1{font-size:22px;margin:0 0 10px}
  p{color:#7d7977;font-size:14px;line-height:1.7;margin:0 0 22px;max-width:32ch}
  button{font:inherit;font-weight:700;padding:12px 26px;border:0;border-radius:999px;
         background:#ff5c7a;color:#1a0709;cursor:pointer}
</style></head>
<body><div>
  <h1>مفيش نت دلوقتي</h1>
  <p>ذكرياتنا مش موصول بالإنترنت. أول ما الاتصال يرجع، الصور والألبومات هتظهر تاني.</p>
  <button onclick="location.reload()">جرّب تاني</button>
</div></body></html>`;

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches
      .open(SHELL_CACHE)
      .then((cache) => cache.addAll(SHELL.map((url) => new Request(url, { cache: 'reload' }))))
      .catch(() => undefined)
      .then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(
          keys
            .filter((key) => key !== SHELL_CACHE && key !== MEDIA_CACHE)
            .map((key) => caches.delete(key))
        )
      )
      .then(() => self.clients.claim())
  );
});

const offlineResponse = () =>
  new Response(JSON.stringify({ error: 'مفيش نت دلوقتي. جرّب تاني أول ما الاتصال يرجع.', offline: true }), {
    status: 503,
    headers: { 'content-type': 'application/json; charset=utf-8' },
  });

async function networkFirst(request, fallbackKey) {
  const cache = await caches.open(SHELL_CACHE);
  try {
    const response = await fetch(request);
    if (response && response.ok) cache.put(fallbackKey, response.clone());
    return response;
  } catch (error) {
    const cached = (await cache.match(fallbackKey)) || (await cache.match('/'));
    if (cached) return cached;
    return new Response(OFFLINE_HTML, {
      status: 200,
      headers: { 'content-type': 'text/html; charset=utf-8' },
    });
  }
}

async function cacheFirst(request, cacheName) {
  const cache = await caches.open(cacheName);
  const cached = await cache.match(request);
  if (cached) {
    // refresh quietly in the background so the next open is current
    fetch(request)
      .then((response) => response && response.ok && cache.put(request, response.clone()))
      .catch(() => undefined);
    return cached;
  }
  const response = await fetch(request);
  if (response && response.ok) cache.put(request, response.clone());
  return response;
}

// Logging out drops the photos that were cached for offline viewing: they
// belong to the account that cached them, not to the device.
self.addEventListener('message', (event) => {
  const data = event.data;
  if (data && data.type === 'clear-media') {
    event.waitUntil(caches.delete(MEDIA_CACHE));
  }
});

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET') return;

  const url = new URL(request.url);

  // API: always live, never cached. Offline gets a JSON 503 the app can explain.
  if (url.origin === self.location.origin && url.pathname.startsWith('/api/')) {
    event.respondWith(fetch(request).catch(offlineResponse));
    return;
  }

  // Navigations: fresh when online, cached shell when not.
  if (request.mode === 'navigate') {
    event.respondWith(networkFirst(request, '/'));
    return;
  }

  // Photos: cache what has been opened, so the gallery still works offline.
  if (url.origin === self.location.origin && url.pathname.startsWith('/photos/')) {
    event.respondWith(cacheFirst(request, MEDIA_CACHE).catch(offlineResponse));
    return;
  }

  // Same-origin static (styles, app.js, icons, manifest): cache first.
  if (url.origin === self.location.origin) {
    event.respondWith(cacheFirst(request, SHELL_CACHE).catch(offlineResponse));
    return;
  }

  // Fonts and anything else cross-origin: let the network answer, keep a copy.
  event.respondWith(
    fetch(request)
      .then((response) => {
        if (response && (response.ok || response.type === 'opaque')) {
          const copy = response.clone();
          caches.open(MEDIA_CACHE).then((cache) => cache.put(request, copy)).catch(() => undefined);
        }
        return response;
      })
      .catch(() => caches.match(request).then((hit) => hit || offlineResponse()))
  );
});
