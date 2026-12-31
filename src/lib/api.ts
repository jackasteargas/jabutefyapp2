import { useAppStore } from '../store/useAppStore';
import { extractMediaPreviewsForUpload } from './videoKeyframes';
import {
  getFetchCredentials,
  isMissingNativeApiBaseUrl,
  resolveApiMediaTree,
  resolveApiUrl,
} from './mobileRuntime';

function sanitizeUserErrorMessage(raw: string): string {
  if (!raw) return 'Something went wrong. Please try again.';
  if (
    /\b(supabase|postgres|postgresql|drizzle|cloudflare|r2|vercel|render|railway|capacitor|vite_api_base_url|database_url|postgres_url|backend|server url|api_base_url|paystack)\b/i.test(
      raw
    )
  ) {
    return 'Unable to connect right now. Please try again in a moment.';
  }
  return raw;
}

export class ApiError extends Error {
  status: number;
  code?: string;
  data?: any;
  constructor(message: string, status: number, code?: string, data?: any) {
    super(sanitizeUserErrorMessage(message));
    this.status = status;
    this.code = code;
    this.data = data;
  }
}

export async function apiFetch<T = unknown>(
  path: string,
  options: RequestInit & { tokenOverride?: string; timeoutMs?: number } = {}
): Promise<T> {
  if (path.startsWith('/api/') && isMissingNativeApiBaseUrl()) {
    throw new ApiError(
      'Unable to connect right now. Check your internet connection and try again.',
      0,
      'CONNECTION_UNAVAILABLE'
    );
  }

  const token = options.tokenOverride ?? useAppStore.getState().token;
  const headers = new Headers(options.headers);

  if (token) {
    headers.set('Authorization', `Bearer ${token}`);
  }
  if (!headers.has('X-Requested-With')) {
    headers.set('X-Requested-With', 'XMLHttpRequest');
  }
  if (options.body && !(options.body instanceof FormData) && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }

  const method = (options.method || 'GET').toUpperCase();
  const isRead = method === 'GET' || method === 'HEAD';
  const controller = isRead ? new AbortController() : null;
  let timedOut = false;
  let timeoutId: number | null = null;
  const externalSignal = options.signal;
  const handleExternalAbort = () => controller?.abort();

  if (controller) {
    if (externalSignal) {
      if (externalSignal.aborted) {
        controller.abort();
      } else {
        externalSignal.addEventListener('abort', handleExternalAbort, { once: true });
      }
    }
    timeoutId = window.setTimeout(() => {
      timedOut = true;
      controller.abort();
    }, options.timeoutMs ?? 12_000);
  }

  let res: Response;
  let text: string;
  const resolvedUrl = resolveApiUrl(path);
  const fetchCredentials = options.credentials ?? getFetchCredentials();
  try {
    res = await fetch(resolvedUrl, {
      ...options,
      credentials: fetchCredentials,
      cache: options.cache ?? (isRead ? 'no-store' : undefined),
      headers,
      signal: controller ? controller.signal : options.signal,
    });
    text = await res.text();
  } catch (err) {
    if (timedOut) {
      throw new ApiError('Request timed out. Please try again.', 408);
    }
    if (typeof navigator !== 'undefined' && !navigator.onLine) {
      throw new ApiError('You are offline. Connect to the internet and try again.', 0, 'OFFLINE');
    }
    throw new ApiError(
      'Unable to connect right now. Check your internet connection and try again.',
      0,
      'NETWORK_ERROR'
    );
  } finally {
    if (timeoutId !== null) window.clearTimeout(timeoutId);
    if (externalSignal && controller) {
      externalSignal.removeEventListener('abort', handleExternalAbort);
    }
  }
  let parsed: any = null;
  if (text) {
    try {
      parsed = JSON.parse(text);
    } catch {
      const trimmed = text.trim();
      const looksLikeHtml =
        /^<!doctype/i.test(trimmed) || /^<html/i.test(trimmed) || /<\/[a-z]+>/i.test(trimmed);
      parsed = {
        error: looksLikeHtml
          ? res.status >= 500
            ? 'The server encountered a temporary error. Please try again.'
            : `Request failed (${res.status})`
          : trimmed.slice(0, 220),
      };
    }
  }

  if (!res.ok) {
    if (res.status === 401 && !path.startsWith('/api/auth/')) {
      const store = useAppStore.getState();
      if (store.token || store.user) {
        store.signOutState();
        store.openAuthModal('Your session expired. Please sign in again.');
      } else {
        store.openAuthModal('Sign in to continue');
      }
    }
    throw new ApiError(
      parsed?.error || `Request failed (${res.status})`,
      res.status,
      parsed?.code,
      parsed
    );
  }
  return resolveApiMediaTree(parsed) as T;
}

export type MediaUploadPurpose = 'post' | 'reel' | 'video' | 'avatar' | 'cover' | 'comment' | 'message';

export interface UploadedMediaResult {
  id: number;
  kind: 'image' | 'video' | 'file';
  url: string;
  mimeType: string;
  processingStatus?: string;
  visibility?: string;
  scanId?: number | null;
  aiVerdict?: string;
  aiConfidence?: number;
}

export async function uploadMediaWithProgress(
  file: File,
  onProgress?: (pct: number) => void,
  signal?: AbortSignal,
  options?: { purpose?: MediaUploadPurpose }
): Promise<UploadedMediaResult> {
  if (signal?.aborted) {
    throw new DOMException('Upload cancelled', 'AbortError');
  }

  const purpose: MediaUploadPurpose = options?.purpose || 'post';
  const shouldExtractPreviews =
    ['post', 'reel', 'video'].includes(purpose) &&
    (file.type.startsWith('video/') || file.type.startsWith('image/'));
  const previews = shouldExtractPreviews
    ? await extractMediaPreviewsForUpload(file).catch(() => ({ keyframes: [], previewDataUrl: '' }))
    : { keyframes: [], previewDataUrl: '' };

  // Try direct Cloudflare R2 presigned upload first (required for >4.5MB files on Vercel)
  try {
    const presign = await apiFetch<{
      mode: 'r2_presigned' | 'direct';
      uploadUrl?: string;
      objectKey?: string;
      publicUrl?: string;
      resolvedMime?: string;
    }>('/api/media/presign', {
      method: 'POST',
      body: JSON.stringify({
        filename: file.name,
        mimeType: file.type,
        sizeBytes: file.size,
      }),
      signal,
    });

    if (presign.mode === 'r2_presigned' && presign.uploadUrl && presign.objectKey && presign.publicUrl && presign.resolvedMime) {
      await new Promise<void>((resolve, reject) => {
        const xhr = new XMLHttpRequest();
        const cleanup = () => {
          if (signal) signal.removeEventListener('abort', onAbort);
        };
        const onAbort = () => {
          xhr.abort();
          cleanup();
          reject(new DOMException('Upload cancelled', 'AbortError'));
        };
        if (signal) {
          signal.addEventListener('abort', onAbort, { once: true });
        }
        xhr.open('PUT', presign.uploadUrl!);
        xhr.timeout = 300_000;
        xhr.setRequestHeader('Content-Type', presign.resolvedMime!);
        xhr.upload.onprogress = (ev) => {
          if (ev.lengthComputable && onProgress) {
            onProgress(Math.min(96, Math.round((ev.loaded / ev.total) * 100)));
          }
        };
        xhr.onload = () => {
          cleanup();
          if (xhr.status >= 200 && xhr.status < 300) {
            resolve();
          } else {
            reject(new Error(`Media upload failed (${xhr.status})`));
          }
        };
        xhr.ontimeout = () => {
          cleanup();
          reject(new Error('Upload timed out. Check your connection and try again.'));
        };
        xhr.onerror = () => {
          cleanup();
          reject(new Error('Network error while uploading media. Please try again.'));
        };
        xhr.send(file);
      });

      const completed = await apiFetch<UploadedMediaResult>('/api/media/complete', {
        method: 'POST',
        body: JSON.stringify({
          objectKey: presign.objectKey,
          mimeType: presign.resolvedMime,
          sizeBytes: file.size,
          purpose,
          ...(previews.keyframes.length > 0 ? { keyframes: previews.keyframes } : {}),
          ...(previews.previewDataUrl ? { previewDataUrl: previews.previewDataUrl } : {}),
        }),
        signal,
      });
      if (onProgress) onProgress(100);
      return completed;
    }
  } catch (err) {
    if ((err as DOMException)?.name === 'AbortError') throw err;
    // Never fall back to multipart upload if server intentionally blocked the file for AI detection
    if (err instanceof ApiError && err.code === 'AI_MEDIA_BLOCKED') throw err;
    // Fall back to direct server upload if presign is unavailable
  }

  return new Promise((resolve, reject) => {
    if (signal?.aborted) {
      reject(new DOMException('Upload cancelled', 'AbortError'));
      return;
    }
    const token = useAppStore.getState().token;
    const xhr = new XMLHttpRequest();
    const cleanup = () => {
      if (signal) signal.removeEventListener('abort', onAbort);
    };
    const onAbort = () => {
      xhr.abort();
      cleanup();
      reject(new DOMException('Upload cancelled', 'AbortError'));
    };
    if (signal) {
      signal.addEventListener('abort', onAbort, { once: true });
    }
    xhr.open('POST', resolveApiUrl('/api/media/upload'));
    xhr.withCredentials = getFetchCredentials() !== 'omit';
    xhr.timeout = 300_000;
    xhr.setRequestHeader('X-Requested-With', 'XMLHttpRequest');
    if (token) {
      xhr.setRequestHeader('Authorization', `Bearer ${token}`);
    }
    xhr.upload.onprogress = (ev) => {
      if (ev.lengthComputable && onProgress) {
        onProgress(Math.round((ev.loaded / ev.total) * 100));
      }
    };
    xhr.onload = () => {
      cleanup();
      if (xhr.status === 413) {
        reject(new Error('File is too large. Please keep uploads under 150MB.'));
        return;
      }
      try {
        const data = JSON.parse(xhr.responseText || '{}');
        if (xhr.status >= 200 && xhr.status < 300) {
          resolve(data);
        } else {
          reject(new ApiError(data.error || `Upload failed (${xhr.status})`, xhr.status, data.code, data));
        }
      } catch {
        reject(new Error(`Upload failed (${xhr.status || 'server error'})`));
      }
    };
    xhr.ontimeout = () => {
      cleanup();
      reject(new Error('Upload timed out. Check your connection and try a smaller file.'));
    };
    xhr.onerror = () => {
      cleanup();
      reject(new Error('Network error during upload'));
    };
    xhr.onabort = () => {
      cleanup();
    };
    const form = new FormData();
    form.append('file', file);
    form.append('purpose', purpose);
    if (previews.keyframes.length > 0) {
      form.append('keyframesJson', JSON.stringify(previews.keyframes));
    }
    if (previews.previewDataUrl) {
      form.append('previewDataUrl', previews.previewDataUrl);
    }
    xhr.send(form);
  });
}
