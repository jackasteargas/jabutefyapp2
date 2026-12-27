// jabutefy Service Worker
// 1. Network-first navigation & shell caching so live web/APK updates apply immediately while offline launches still boot into Offline Downloads.
// 2. Serves cached /api/media/file/* images & videos directly from disk, including HTTP 206 Partial Content byte-range slicing.

const MEDIA_CACHE = 'jabutefy-media-v1';
const SHELL_CACHE = 'jabutefy-shell-v1';
const MAX_MEDIA_ENTRIES = 60;
const MAX_SHELL_ENTRIES = 50;
const MAX_VIDEO_CACHE_BYTES = 35 * 1024 * 1024;

self.addEventListener('install', () => {
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(
          keys
            .filter(
              (k) =>
                (k.startsWith('jabutefy-media-') && k !== MEDIA_CACHE) ||
                (k.startsWith('jabutefy-shell-') && k !== SHELL_CACHE)
            )
            .map((k) => caches.delete(k))
        )
      )
      .then(() => self.clients.claim())
  );
});

async function buildRangeResponse(fullResponse, rangeHeader) {
  const buf = await fullResponse.arrayBuffer();
  const total = buf.byteLength;
  const match = /^bytes=(\d*)-(\d*)$/.exec((rangeHeader || '').trim());
  if (!match) {
    return new Response(null, {
      status: 416,
      headers: { 'Content-Range': `bytes */${total}` },
    });
  }
  const start = match[1] ? parseInt(match[1], 10) : 0;
  const end = match[2] ? Math.min(parseInt(match[2], 10), total - 1) : total - 1;
  if (Number.isNaN(start) || Number.isNaN(end) || start > end || start >= total) {
    return new Response(null, {
      status: 416,
      headers: { 'Content-Range': `bytes */${total}` },
    });
  }
  const sliced = buf.slice(start, end + 1);
  return new Response(sliced, {
    status: 206,
    statusText: 'Partial Content',
    headers: {
      'Content-Type': fullResponse.headers.get('Content-Type') || 'application/octet-stream',
      'Content-Range': `bytes ${start}-${end}/${total}`,
      'Content-Length': String(sliced.byteLength),
      'Accept-Ranges': 'bytes',
      'Cache-Control': 'public, max-age=31536000, immutable',
    },
  });
}

async function trimCache(cache, maxEntries) {
  const keys = await cache.keys();
  if (keys.length > maxEntries) {
    await Promise.all(keys.slice(0, keys.length - maxEntries).map((k) => cache.delete(k)));
  }
}

function isStaticShellAsset(pathname) {
  return (
    pathname.startsWith('/assets/') ||
    pathname.startsWith('/src/assets/') ||
    pathname === '/favicon.ico' ||
    pathname === '/manifest.webmanifest'
  );
}

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;

  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;

  // 1. Network-first HTML navigation so deployed updates take effect immediately online,
  // while falling back to the cached shell when offline (preserving same-origin IndexedDB Downloads).
  if (req.mode === 'navigate') {
    event.respondWith(
      (async () => {
        const cache = await caches.open(SHELL_CACHE);
        try {
          const networkRes = await fetch(req, { cache: 'no-store' });
          if (networkRes && networkRes.ok && networkRes.status === 200) {
            const ct = (networkRes.headers.get('content-type') || '').toLowerCase();
            if (ct.includes('text/html')) {
              cache.put('/', networkRes.clone()).catch(() => {});
            }
          }
          return networkRes;
        } catch (err) {
          const cachedShell = (await cache.match('/')) || (await cache.match('/index.html'));
          if (cachedShell) {
            return cachedShell;
          }
          throw err;
        }
      })()
    );
    return;
  }

  // 2. Same-origin bundled static assets (/assets/* JS/CSS/fonts/images)
  if (isStaticShellAsset(url.pathname)) {
    event.respondWith(
      (async () => {
        const cache = await caches.open(SHELL_CACHE);
        const cached = await cache.match(url.pathname);
        if (cached && cached.ok && /\-[a-zA-Z0-9_-]{6,}\.(js|css|woff2?)$/i.test(url.pathname)) {
          return cached;
        }
        try {
          const networkRes = await fetch(req);
          if (networkRes && networkRes.ok && networkRes.status === 200) {
            cache
              .put(url.pathname, networkRes.clone())
              .then(() => trimCache(cache, MAX_SHELL_ENTRIES))
              .catch(() => {});
          }
          return networkRes;
        } catch (err) {
          if (cached) return cached;
          throw err;
        }
      })()
    );
    return;
  }

  // 3. Cached /api/media/file/* streaming & instant seek support
  if (!url.pathname.startsWith('/api/media/file/')) return;

  const rangeHeader = req.headers.get('range');

  event.respondWith(
    (async () => {
      const cache = await caches.open(MEDIA_CACHE);
      const cached = await cache.match(url.pathname);
      if (cached && cached.ok && cached.status === 200) {
        if (rangeHeader) {
          return buildRangeResponse(cached, rangeHeader);
        }
        return cached;
      }

      if (rangeHeader) {
        return fetch(req);
      }

      const networkRes = await fetch(req);
      if (networkRes && networkRes.ok && networkRes.status === 200) {
        const len = Number(networkRes.headers.get('content-length') || '0');
        if (len === 0 || len <= MAX_VIDEO_CACHE_BYTES) {
          cache
            .put(url.pathname, networkRes.clone())
            .then(() => trimCache(cache, MAX_MEDIA_ENTRIES))
            .catch(() => {});
        }
      }
      return networkRes;
    })()
  );
});

self.addEventListener('push', (event) => {
  let payload = {};
  try {
    payload = event.data ? event.data.json() : {};
  } catch {
    payload = { body: event.data ? event.data.text() : 'New activity on jabutefy' };
  }

  const title = payload.title || 'jabutefy';
  const options = {
    body: payload.body || 'New activity on jabutefy',
    icon: payload.icon || '/icon-192.png',
    badge: '/icon-192.png',
    tag: payload.tag || 'jabutefy-notification',
    renotify: true,
    data: {
      url: payload.url || '/',
    },
  };

  event.waitUntil(self.registration.showNotification(title, options));
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const targetUrl =
    (event.notification.data && event.notification.data.url) || '/';

  event.waitUntil(
    self.clients
      .matchAll({ type: 'window', includeUncontrolled: true })
      .then((clientList) => {
        for (const client of clientList) {
          try {
            const clientUrl = new URL(client.url);
            if (clientUrl.origin === self.location.origin && 'focus' in client) {
              client.postMessage({ type: 'JABUTEFY_OPEN_URL', url: targetUrl });
              return client.focus();
            }
          } catch {
            // Ignore invalid client URL
          }
        }
        if (self.clients.openWindow) {
          return self.clients.openWindow(targetUrl);
        }
        return undefined;
      })
  );
});
