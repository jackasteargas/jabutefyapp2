// Lightweight media caching Service Worker for jabutefy
// Serves cached /api/media/file/* images & videos directly from disk,
// including HTTP 206 Partial Content byte-range slicing for instant video seeking.

const MEDIA_CACHE = 'jabutefy-media-v1';
const MAX_ENTRIES = 60;
const MAX_VIDEO_CACHE_BYTES = 35 * 1024 * 1024;

self.addEventListener('install', () => {
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(
        keys
          .filter((k) => k.startsWith('jabutefy-media-') && k !== MEDIA_CACHE)
          .map((k) => caches.delete(k))
      )
    ).then(() => self.clients.claim())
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

async function trimCache(cache) {
  const keys = await cache.keys();
  if (keys.length > MAX_ENTRIES) {
    await Promise.all(keys.slice(0, keys.length - MAX_ENTRIES).map((k) => cache.delete(k)));
  }
}

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;

  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;
  if (!url.pathname.startsWith('/api/media/file/') && !url.pathname.startsWith('/mock-media/')) return;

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

      // Pass range requests straight to the server (which streams fast 206 chunks)
      if (rangeHeader) {
        return fetch(req);
      }

      // Non-range GET (images or full video prefetches): cache if within safe size limit
      const networkRes = await fetch(req);
      if (networkRes && networkRes.ok && networkRes.status === 200) {
        const len = Number(networkRes.headers.get('content-length') || '0');
        if (len === 0 || len <= MAX_VIDEO_CACHE_BYTES) {
          cache.put(url.pathname, networkRes.clone()).then(() => trimCache(cache)).catch(() => {});
        }
      }
      return networkRes;
    })()
  );
});
