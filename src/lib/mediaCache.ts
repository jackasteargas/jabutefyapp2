// Client-side persistent media cache (Cache Storage API + in-memory blob URL LRU)
// Enables instant 0ms video playback, seeking, and looping once cached.

import {
  getConfiguredApiBaseUrl,
  getFetchCredentials,
  resolveApiUrl,
} from './mobileRuntime';

const CACHE_NAME = 'jabutefy-media-v1';
const MAX_CACHEABLE_BYTES = 35 * 1024 * 1024; // 35MB cap per video for safe mobile RAM/disk usage
const MAX_BLOB_ENTRIES = 12;
const MAX_CONCURRENT_PREFETCHES = 2;

const blobUrlCache = new Map<string, string>();
const inFlightPrefetches = new Map<string, Promise<string | null>>();
let activePrefetchCount = 0;
const prefetchWaiters: Array<() => void> = [];

function shouldSkipBackgroundPrefetch(): boolean {
  if (typeof navigator === 'undefined') return false;
  const conn = (navigator as Navigator & {
    connection?: { saveData?: boolean; effectiveType?: string };
  }).connection;
  if (!conn) return false;
  if (conn.saveData) return true;
  return conn.effectiveType === 'slow-2g' || conn.effectiveType === '2g';
}

async function acquirePrefetchSlot(): Promise<void> {
  if (activePrefetchCount < MAX_CONCURRENT_PREFETCHES) {
    activePrefetchCount += 1;
    return;
  }
  await new Promise<void>((resolve) => {
    prefetchWaiters.push(resolve);
  });
  activePrefetchCount += 1;
}

function releasePrefetchSlot(): void {
  activePrefetchCount = Math.max(0, activePrefetchCount - 1);
  const next = prefetchWaiters.shift();
  if (next) next();
}

export function clearMediaMemoryCache(): void {
  for (const blobUrl of blobUrlCache.values()) {
    try {
      URL.revokeObjectURL(blobUrl);
    } catch {
      // Ignore revoke errors
    }
  }
  blobUrlCache.clear();
}

function supportsCacheStorage(): boolean {
  return typeof window !== 'undefined' && 'caches' in window;
}

function isCacheableUrl(url: string): boolean {
  if (!url) return false;
  const origin = window.location.origin;
  const remoteBase = getConfiguredApiBaseUrl();
  return (
    url.startsWith('/api/media/file/') ||
    url.startsWith(`${origin}/api/media/file/`) ||
    (Boolean(remoteBase) && url.startsWith(`${remoteBase}/api/media/file/`))
  );
}

function storeBlobUrl(url: string, blobUrl: string) {
  if (blobUrlCache.has(url)) {
    // Refresh LRU order
    const existing = blobUrlCache.get(url)!;
    blobUrlCache.delete(url);
    blobUrlCache.set(url, existing);
    return;
  }
  if (blobUrlCache.size >= MAX_BLOB_ENTRIES) {
    const oldestKey = blobUrlCache.keys().next().value;
    if (oldestKey) {
      const oldBlob = blobUrlCache.get(oldestKey);
      blobUrlCache.delete(oldestKey);
      if (oldBlob) {
        // Delay revocation slightly in case an unmounting <video> still holds it
        setTimeout(() => URL.revokeObjectURL(oldBlob), 15_000);
      }
    }
  }
  blobUrlCache.set(url, blobUrl);
}

/** Synchronous hit check for instant 0ms render when video is already in RAM blob cache */
export function getMemoryCachedUrl(url: string): string | null {
  const hit = blobUrlCache.get(url);
  if (!hit) return null;
  // Refresh LRU recency
  blobUrlCache.delete(url);
  blobUrlCache.set(url, hit);
  return hit;
}

/** Read from RAM or persistent Cache Storage (never triggers a network download) */
export async function getCachedMediaUrl(url: string): Promise<string | null> {
  if (typeof window === 'undefined' || !isCacheableUrl(url)) return null;
  const mem = getMemoryCachedUrl(url);
  if (mem) return mem;

  if (!supportsCacheStorage()) return null;
  try {
    const cache = await caches.open(CACHE_NAME);
    const match = await cache.match(url);
    if (!match || !match.ok) return null;
    const blob = await match.blob();
    if (!blob || blob.size === 0) return null;
    const blobUrl = URL.createObjectURL(blob);
    storeBlobUrl(url, blobUrl);
    return blobUrl;
  } catch {
    return null;
  }
}

/** Background warm-up: downloads eligible video into persistent Cache Storage + RAM blob URL */
export function prefetchMediaToCache(url: string): Promise<string | null> {
  if (typeof window === 'undefined' || !isCacheableUrl(url) || shouldSkipBackgroundPrefetch()) {
    return Promise.resolve(null);
  }
  const mem = getMemoryCachedUrl(url);
  if (mem) return Promise.resolve(mem);

  const pending = inFlightPrefetches.get(url);
  if (pending) return pending;

  const task = (async (): Promise<string | null> => {
    await acquirePrefetchSlot();
    try {
      // Check persistent Cache Storage first
      const existing = await getCachedMediaUrl(url);
      if (existing) return existing;

      const targetUrl = resolveApiUrl(url);
      const credentials = getFetchCredentials();

      // Probe file size with HEAD so we never blow up mobile memory on huge 100MB+ uploads
      const headRes = await fetch(targetUrl, { method: 'HEAD', credentials });
      if (!headRes.ok) return null;
      const lenHeader = headRes.headers.get('content-length');
      const size = lenHeader ? Number(lenHeader) : 0;
      if (size > MAX_CACHEABLE_BYTES) return null;

      // Fetch full asset (200 OK) so Cache Storage holds the complete playable file
      const res = await fetch(targetUrl, { credentials, cache: 'force-cache' });
      if (!res.ok || res.status !== 200) return null;

      if (supportsCacheStorage()) {
        try {
          const cache = await caches.open(CACHE_NAME);
          await cache.put(url, res.clone());
          // Trim disk cache to at most 40 entries
          const keys = await cache.keys();
          if (keys.length > 40) {
            await Promise.all(keys.slice(0, keys.length - 40).map((k) => cache.delete(k)));
          }
        } catch {
          // Storage quota exceeded — continue safely with blob URL only
        }
      }

      const blob = await res.blob();
      if (!blob || blob.size === 0) return null;
      const blobUrl = URL.createObjectURL(blob);
      storeBlobUrl(url, blobUrl);
      return blobUrl;
    } catch {
      return null;
    } finally {
      releasePrefetchSlot();
      inFlightPrefetches.delete(url);
    }
  })();

  inFlightPrefetches.set(url, task);
  return task;
}

/** Register our lightweight media-caching service worker */
export function registerMediaServiceWorker() {
  if (typeof window === 'undefined' || !('serviceWorker' in navigator)) return;
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('/sw.js').catch(() => {
      // Ignore if running in a restricted iframe context
    });
  });
}
