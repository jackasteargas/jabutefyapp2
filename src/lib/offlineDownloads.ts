import { useEffect, useState } from 'react';
import type { PostItem, SubtitleTrackItem } from '../components/PostCard';
import { apiFetch } from './api';
import { getFetchCredentials, resolveMediaUrl } from './mobileRuntime';
import { useAppStore } from '../store/useAppStore';

export type DownloadStatus = 'downloading' | 'completed' | 'failed';

export interface OfflineDownloadRecord {
  postId: number;
  mediaId: number;
  mediaUrl: string;
  thumbnailUrl: string;
  title: string;
  creatorName: string;
  creatorUsername: string;
  creatorAvatar: string;
  durationSec: number;
  sizeBytes: number;
  downloadedBytes: number;
  mimeType: string;
  status: DownloadStatus;
  paused: boolean;
  errorMessage?: string;
  downloadedAt?: string;
  updatedAt: string;
  lastPositionSec: number;
  width?: number;
  height?: number;
  subtitles?: SubtitleTrackItem[];
}

interface StoredBlobEntry {
  postId: number;
  videoBlob: Blob;
  thumbnailBlob?: Blob;
}

interface PartialChunkEntry {
  postId: number;
  chunks: Blob[];
  bytesReceived: number;
  totalBytes: number;
  mimeType: string;
}

const DB_NAME = 'jabutefy_offline_v1';
const DB_VERSION = 1;
const STORE_RECORDS = 'records';
const STORE_FILES = 'files';
const STORE_CHUNKS = 'chunks';

const activeControllers = new Map<number, AbortController>();
const listeners = new Set<() => void>();
let cachedRecordsSnapshot: OfflineDownloadRecord[] = [];

function notifyListeners() {
  for (const cb of listeners) {
    try {
      cb();
    } catch {
      // Ignore listener errors
    }
  }
}

export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  if (bytes < 1024 * 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  return `${(bytes / (1024 * 1024 * 1024)).toFixed(2)} GB`;
}

export function validateCompletedDownload(downloadedBytes: number, expectedBytes: number): boolean {
  if (!Number.isFinite(downloadedBytes) || downloadedBytes <= 0) return false;
  if (expectedBytes > 0 && downloadedBytes !== expectedBytes) return false;
  return true;
}

function openOfflineDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('Offline storage is not supported in this browser'));
      return;
    }
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_RECORDS)) {
        db.createObjectStore(STORE_RECORDS, { keyPath: 'postId' });
      }
      if (!db.objectStoreNames.contains(STORE_FILES)) {
        db.createObjectStore(STORE_FILES, { keyPath: 'postId' });
      }
      if (!db.objectStoreNames.contains(STORE_CHUNKS)) {
        db.createObjectStore(STORE_CHUNKS, { keyPath: 'postId' });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error || new Error('Failed to open offline storage'));
  });
}

async function idbGet<T>(storeName: string, key: number): Promise<T | undefined> {
  const db = await openOfflineDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(storeName, 'readonly');
    const req = tx.objectStore(storeName).get(key);
    req.onsuccess = () => resolve(req.result as T | undefined);
    req.onerror = () => reject(req.error);
  });
}

async function idbGetAll<T>(storeName: string): Promise<T[]> {
  const db = await openOfflineDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(storeName, 'readonly');
    const req = tx.objectStore(storeName).getAll();
    req.onsuccess = () => resolve((req.result as T[]) || []);
    req.onerror = () => reject(req.error);
  });
}

async function idbPut<T>(storeName: string, value: T): Promise<void> {
  const db = await openOfflineDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(storeName, 'readwrite');
    tx.objectStore(storeName).put(value);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error || new Error('Failed to write offline storage'));
  });
}

async function idbDelete(storeName: string, key: number): Promise<void> {
  const db = await openOfflineDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(storeName, 'readwrite');
    tx.objectStore(storeName).delete(key);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

async function idbClearAll(): Promise<void> {
  const db = await openOfflineDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction([STORE_RECORDS, STORE_FILES, STORE_CHUNKS], 'readwrite');
    tx.objectStore(STORE_RECORDS).clear();
    tx.objectStore(STORE_FILES).clear();
    tx.objectStore(STORE_CHUNKS).clear();
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

export async function listOfflineDownloads(): Promise<OfflineDownloadRecord[]> {
  if (typeof indexedDB === 'undefined') return [];
  try {
    const all = await idbGetAll<OfflineDownloadRecord>(STORE_RECORDS);
    all.sort((a, b) => new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime());
    cachedRecordsSnapshot = all;
    return all;
  } catch {
    return [];
  }
}

export async function getOfflineDownloadRecord(
  postId: number
): Promise<OfflineDownloadRecord | undefined> {
  if (typeof indexedDB === 'undefined') return undefined;
  try {
    return await idbGet<OfflineDownloadRecord>(STORE_RECORDS, postId);
  } catch {
    return undefined;
  }
}

export async function getOfflinePlaybackAssets(postId: number): Promise<{
  videoUrl: string;
  thumbnailUrl?: string;
  record: OfflineDownloadRecord;
} | null> {
  if (typeof indexedDB === 'undefined') return null;
  try {
    const [rec, fileEntry] = await Promise.all([
      idbGet<OfflineDownloadRecord>(STORE_RECORDS, postId),
      idbGet<StoredBlobEntry>(STORE_FILES, postId),
    ]);
    if (!rec || rec.status !== 'completed' || !fileEntry?.videoBlob) return null;
    if (!validateCompletedDownload(fileEntry.videoBlob.size, rec.sizeBytes)) return null;
    const videoUrl = URL.createObjectURL(fileEntry.videoBlob);
    const thumbnailUrl = fileEntry.thumbnailBlob
      ? URL.createObjectURL(fileEntry.thumbnailBlob)
      : undefined;
    return { videoUrl, thumbnailUrl, record: rec };
  } catch {
    return null;
  }
}

export async function updateOfflinePlaybackPosition(
  postId: number,
  positionSec: number
): Promise<void> {
  const rec = await getOfflineDownloadRecord(postId);
  if (!rec || rec.status !== 'completed') return;
  const rounded = Math.max(0, Math.floor(positionSec));
  if (Math.abs((rec.lastPositionSec || 0) - rounded) < 2) return;
  await idbPut(STORE_RECORDS, {
    ...rec,
    lastPositionSec: rounded,
  });
}

export async function getStorageEstimate(): Promise<{
  usedByDownloadsBytes: number;
  quotaBytes: number | null;
  availableBytes: number | null;
}> {
  const records = await listOfflineDownloads();
  const usedByDownloadsBytes = records.reduce(
    (sum, r) => sum + (r.status === 'completed' ? r.sizeBytes : r.downloadedBytes || 0),
    0
  );
  if (typeof navigator !== 'undefined' && navigator.storage?.estimate) {
    try {
      const est = await navigator.storage.estimate();
      const quota = typeof est.quota === 'number' ? est.quota : null;
      const usage = typeof est.usage === 'number' ? est.usage : 0;
      const available = quota !== null ? Math.max(0, quota - usage) : null;
      return { usedByDownloadsBytes, quotaBytes: quota, availableBytes: available };
    } catch {
      // Fallback if storage estimate unavailable
    }
  }
  return { usedByDownloadsBytes, quotaBytes: null, availableBytes: null };
}

function syncServerDownloadPatch(
  postId: number,
  payload: {
    status?: DownloadStatus;
    sizeBytes?: number;
    downloadedBytes?: number;
    mimeType?: string;
  }
) {
  const token = useAppStore.getState().token;
  if (!token) return;
  apiFetch(`/api/downloads/${postId}`, {
    method: 'PATCH',
    body: JSON.stringify(payload),
  }).catch(() => {});
}

async function runChunkedDownload(record: OfflineDownloadRecord, resumeFromPartial: boolean) {
  const postId = record.postId;
  if (activeControllers.has(postId)) return;

  const controller = new AbortController();
  activeControllers.set(postId, controller);

  let currentRecord: OfflineDownloadRecord = {
    ...record,
    status: 'downloading',
    paused: false,
    errorMessage: undefined,
    updatedAt: new Date().toISOString(),
  };
  await idbPut(STORE_RECORDS, currentRecord);
  notifyListeners();

  try {
    let existingPartial = resumeFromPartial
      ? await idbGet<PartialChunkEntry>(STORE_CHUNKS, postId)
      : undefined;

    let bytesReceived = existingPartial?.bytesReceived || 0;
    let totalBytes = existingPartial?.totalBytes || currentRecord.sizeBytes || 0;
    let mimeType = existingPartial?.mimeType || currentRecord.mimeType || 'video/mp4';
    const chunks: Blob[] = existingPartial?.chunks ? [...existingPartial.chunks] : [];

    const targetMediaUrl = resolveMediaUrl(currentRecord.mediaUrl);
    const fetchCredentials = getFetchCredentials();

    // Probe HEAD for total size & storage quota check before streaming
    if (totalBytes === 0) {
      try {
        const headRes = await fetch(targetMediaUrl, {
          method: 'HEAD',
          credentials: fetchCredentials,
          signal: controller.signal,
        });
        if (headRes.ok) {
          const len = Number(headRes.headers.get('content-length') || '0');
          if (len > 0) totalBytes = len;
          const ct = headRes.headers.get('content-type');
          if (ct) mimeType = ct.split(';')[0].trim();
        }
      } catch (err: any) {
        if (err?.name === 'AbortError') throw err;
      }
    }

    if (totalBytes > 0) {
      const est = await getStorageEstimate();
      const remainingNeeded = Math.max(0, totalBytes - bytesReceived);
      if (est.availableBytes !== null && est.availableBytes < remainingNeeded + 2 * 1024 * 1024) {
        throw new Error(
          `Insufficient device storage (${formatBytes(est.availableBytes)} free, need ${formatBytes(remainingNeeded)})`
        );
      }
    }

    const headers: Record<string, string> = {};
    if (bytesReceived > 0 && (!totalBytes || bytesReceived < totalBytes)) {
      headers.Range = `bytes=${bytesReceived}-`;
    } else if (bytesReceived > 0 && totalBytes > 0 && bytesReceived === totalBytes) {
      // Already have all bytes in chunks
    }

    if (!(bytesReceived > 0 && totalBytes > 0 && bytesReceived >= totalBytes)) {
      const response = await fetch(targetMediaUrl, {
        headers,
        credentials: fetchCredentials,
        signal: controller.signal,
      });

      if (!response.ok && response.status !== 206) {
        throw new Error(`Download failed (${response.status})`);
      }

      // If server returned 200 instead of 206, restart cleanly
      if (bytesReceived > 0 && response.status === 200) {
        chunks.length = 0;
        bytesReceived = 0;
      }

      const ct = response.headers.get('content-type');
      if (ct) mimeType = ct.split(';')[0].trim();

      const contentRange = response.headers.get('content-range');
      if (contentRange) {
        const m = /\/(\d+)$/.exec(contentRange);
        if (m) totalBytes = Number(m[1]);
      } else {
        const cl = Number(response.headers.get('content-length') || '0');
        if (cl > 0) totalBytes = bytesReceived + cl;
      }

      currentRecord = {
        ...currentRecord,
        sizeBytes: totalBytes,
        downloadedBytes: bytesReceived,
        mimeType,
        updatedAt: new Date().toISOString(),
      };
      await idbPut(STORE_RECORDS, currentRecord);
      notifyListeners();

      if (!response.body) {
        const buf = await response.blob();
        chunks.push(buf);
        bytesReceived += buf.size;
      } else {
        const reader = response.body.getReader();
        let lastUiTick = Date.now();
        let pendingFlushBytes = 0;

        while (true) {
          const { done, value } = await reader.read();
          if (done) break;
          if (value && value.byteLength > 0) {
            chunks.push(new Blob([value], { type: mimeType }));
            bytesReceived += value.byteLength;
            pendingFlushBytes += value.byteLength;

            const now = Date.now();
            if (now - lastUiTick >= 220 || pendingFlushBytes >= 1024 * 1024) {
              lastUiTick = now;
              if (pendingFlushBytes >= 1024 * 1024) {
                pendingFlushBytes = 0;
                await idbPut<PartialChunkEntry>(STORE_CHUNKS, {
                  postId,
                  chunks: [...chunks],
                  bytesReceived,
                  totalBytes,
                  mimeType,
                });
              }
              currentRecord = {
                ...currentRecord,
                sizeBytes: totalBytes || bytesReceived,
                downloadedBytes: bytesReceived,
                mimeType,
                updatedAt: new Date().toISOString(),
              };
              await idbPut(STORE_RECORDS, currentRecord);
              notifyListeners();
            }
          }
        }
      }

      // Persist partial chunks in case integrity check fails or gets paused next
      await idbPut<PartialChunkEntry>(STORE_CHUNKS, {
        postId,
        chunks,
        bytesReceived,
        totalBytes,
        mimeType,
      });
    }

    const finalTotal = totalBytes || bytesReceived;
    const videoBlob = new Blob(chunks, { type: mimeType });
    if (!validateCompletedDownload(videoBlob.size, totalBytes)) {
      throw new Error('Download was interrupted or incomplete. Tap Retry to resume.');
    }

    // Download thumbnail locally so offline view works without network
    let thumbnailBlob: Blob | undefined;
    if (currentRecord.thumbnailUrl) {
      try {
        const thumbRes = await fetch(resolveMediaUrl(currentRecord.thumbnailUrl), {
          credentials: fetchCredentials,
          signal: controller.signal,
        });
        if (thumbRes.ok) {
          thumbnailBlob = await thumbRes.blob();
        }
      } catch {
        // Optional thumbnail failure doesn't invalidate video
      }
    }

    await idbPut<StoredBlobEntry>(STORE_FILES, {
      postId,
      videoBlob,
      thumbnailBlob,
    });
    await idbDelete(STORE_CHUNKS, postId);

    const completedRecord: OfflineDownloadRecord = {
      ...currentRecord,
      status: 'completed',
      paused: false,
      sizeBytes: videoBlob.size,
      downloadedBytes: videoBlob.size,
      mimeType,
      errorMessage: undefined,
      downloadedAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };
    await idbPut(STORE_RECORDS, completedRecord);
    syncServerDownloadPatch(postId, {
      status: 'completed',
      sizeBytes: videoBlob.size,
      downloadedBytes: videoBlob.size,
      mimeType,
    });
    notifyListeners();
  } catch (err: any) {
    const latest = await getOfflineDownloadRecord(postId);
    if (err?.name === 'AbortError') {
      // If user paused, keep paused state & partial chunks intact
      if (latest?.paused) {
        const partial = await idbGet<PartialChunkEntry>(STORE_CHUNKS, postId);
        await idbPut(STORE_RECORDS, {
          ...latest,
          status: 'downloading',
          paused: true,
          downloadedBytes: partial?.bytesReceived ?? latest.downloadedBytes,
          updatedAt: new Date().toISOString(),
        });
        notifyListeners();
      }
      return;
    }

    const isQuota =
      err?.name === 'QuotaExceededError' ||
      /quota|storage/i.test(String(err?.message || ''));
    const errorMessage = isQuota
      ? 'Insufficient device storage for offline video.'
      : err?.message || 'Network interruption during download.';

    const failedRecord: OfflineDownloadRecord = {
      ...(latest || currentRecord),
      status: 'failed',
      paused: false,
      errorMessage,
      updatedAt: new Date().toISOString(),
    };
    await idbPut(STORE_RECORDS, failedRecord).catch(() => {});
    syncServerDownloadPatch(postId, {
      status: 'failed',
      sizeBytes: failedRecord.sizeBytes,
      downloadedBytes: failedRecord.downloadedBytes,
    });
    notifyListeners();
  } finally {
    activeControllers.delete(postId);
  }
}

export async function startOfflineDownload(post: PostItem): Promise<void> {
  const videoMedia = post.media.find((m) => m.mediaType === 'video');
  if (!videoMedia) throw new Error('No downloadable video found');
  if (videoMedia.allowDownloads === false) {
    throw new Error('Creator has disabled offline downloads for this video');
  }

  // Server-side authorization + metadata registration
  const authRes = await apiFetch<{
    authorized: boolean;
    media: { url: string; thumbnailUrl: string; durationSec: number; allowDownloads: boolean };
  }>('/api/downloads/authorize', {
    method: 'POST',
    body: JSON.stringify({ postId: post.id }),
  });

  if (!authRes.authorized || !authRes.media.allowDownloads) {
    throw new Error('Offline download is not permitted for this video');
  }

  const title = post.content.trim().split('\n')[0] || `Video by ${post.author.fullName}`;
  const existing = await getOfflineDownloadRecord(post.id);
  const record: OfflineDownloadRecord = {
    postId: post.id,
    mediaId: videoMedia.id,
    mediaUrl: authRes.media.url || videoMedia.url,
    thumbnailUrl: authRes.media.thumbnailUrl || videoMedia.thumbnailUrl || '',
    title,
    creatorName: post.author.fullName,
    creatorUsername: post.author.username,
    creatorAvatar: post.author.avatarUrl,
    durationSec: authRes.media.durationSec || videoMedia.durationSec || 0,
    sizeBytes: existing?.sizeBytes || 0,
    downloadedBytes: existing?.downloadedBytes || 0,
    mimeType: existing?.mimeType || 'video/mp4',
    status: 'downloading',
    paused: false,
    lastPositionSec: existing?.lastPositionSec || 0,
    width: videoMedia.width,
    height: videoMedia.height,
    subtitles: videoMedia.subtitles,
    updatedAt: new Date().toISOString(),
  };

  await idbPut(STORE_RECORDS, record);
  notifyListeners();
  void runChunkedDownload(record, false);
}

export async function pauseOfflineDownload(postId: number): Promise<void> {
  const rec = await getOfflineDownloadRecord(postId);
  if (!rec) return;
  await idbPut(STORE_RECORDS, {
    ...rec,
    status: 'downloading',
    paused: true,
    updatedAt: new Date().toISOString(),
  });
  const ctrl = activeControllers.get(postId);
  if (ctrl) ctrl.abort();
  notifyListeners();
}

export async function resumeOfflineDownload(postId: number): Promise<void> {
  const rec = await getOfflineDownloadRecord(postId);
  if (!rec) return;
  void runChunkedDownload(rec, true);
}

export async function deleteOfflineDownload(postId: number): Promise<void> {
  const ctrl = activeControllers.get(postId);
  if (ctrl) ctrl.abort();
  await Promise.all([
    idbDelete(STORE_RECORDS, postId).catch(() => {}),
    idbDelete(STORE_FILES, postId).catch(() => {}),
    idbDelete(STORE_CHUNKS, postId).catch(() => {}),
  ]);
  const token = useAppStore.getState().token;
  if (token) {
    apiFetch(`/api/downloads/${postId}`, { method: 'DELETE' }).catch(() => {});
  }
  notifyListeners();
}

export async function clearAllOfflineDownloads(): Promise<void> {
  for (const [, ctrl] of activeControllers) {
    ctrl.abort();
  }
  activeControllers.clear();
  await idbClearAll();
  const token = useAppStore.getState().token;
  if (token) {
    apiFetch('/api/downloads', { method: 'DELETE' }).catch(() => {});
  }
  notifyListeners();
}

export function subscribeOfflineDownloads(cb: () => void): () => void {
  listeners.add(cb);
  return () => {
    listeners.delete(cb);
  };
}

export function useOfflineDownloads() {
  const [records, setRecords] = useState<OfflineDownloadRecord[]>(cachedRecordsSnapshot);

  useEffect(() => {
    let active = true;
    const refresh = () => {
      listOfflineDownloads().then((list) => {
        if (active) setRecords(list);
      });
    };
    refresh();
    const unsub = subscribeOfflineDownloads(refresh);
    return () => {
      active = false;
      unsub();
    };
  }, []);

  return records;
}

export function useOnlineStatus(): boolean {
  const [online, setOnline] = useState<boolean>(() =>
    typeof navigator !== 'undefined' ? navigator.onLine : true
  );

  useEffect(() => {
    const onOnline = () => setOnline(true);
    const onOffline = () => setOnline(false);
    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);
    return () => {
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
    };
  }, []);

  return online;
}
