import { Capacitor } from '@capacitor/core';

export const NATIVE_OAUTH_CALLBACK_URL = 'com.jabutefy.app://auth';
const NATIVE_SESSION_STORAGE_KEY = 'jabutefy_native_session_token';

export function normalizeApiBaseUrl(raw?: string | null): string {
  const trimmed = (raw || '').trim();
  if (!trimmed) return '';
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      return '';
    }
    return parsed.origin + parsed.pathname.replace(/\/+$/, '');
  } catch {
    return '';
  }
}

export function getConfiguredApiBaseUrl(): string {
  try {
    return normalizeApiBaseUrl(import.meta.env?.VITE_API_BASE_URL);
  } catch {
    return '';
  }
}

export function isNativeMobileApp(): boolean {
  try {
    return Capacitor.isNativePlatform();
  } catch {
    return false;
  }
}

export function shouldUseRemoteApiOrigin(
  configuredBase = getConfiguredApiBaseUrl(),
  native = isNativeMobileApp(),
  currentOrigin = typeof window !== 'undefined' ? window.location.origin : ''
): boolean {
  if (!configuredBase) return false;
  if (native) return true;
  return Boolean(currentOrigin) && configuredBase !== currentOrigin;
}

export function resolveApiUrl(
  path: string,
  configuredBase = getConfiguredApiBaseUrl(),
  native = isNativeMobileApp()
): string {
  if (!path) return path;
  if (
    /^https?:\/\//i.test(path) ||
    path.startsWith('blob:') ||
    path.startsWith('data:')
  ) {
    return path;
  }
  if (!shouldUseRemoteApiOrigin(configuredBase, native)) {
    return path;
  }
  if (path === '/api' || path.startsWith('/api/')) {
    return `${configuredBase}${path}`;
  }
  return path;
}

export function resolveMediaUrl(
  url?: string | null,
  configuredBase = getConfiguredApiBaseUrl(),
  native = isNativeMobileApp()
): string {
  if (!url) return '';
  if (url.startsWith('/api/')) {
    return resolveApiUrl(url, configuredBase, native);
  }
  return url;
}

export function resolveApiMediaTree<T>(
  value: T,
  configuredBase = getConfiguredApiBaseUrl(),
  native = isNativeMobileApp()
): T {
  if (!shouldUseRemoteApiOrigin(configuredBase, native)) {
    return value;
  }
  if (value === null || value === undefined) {
    return value;
  }
  if (typeof value === 'string') {
    return (value.startsWith('/api/media/') ? `${configuredBase}${value}` : value) as T;
  }
  if (Array.isArray(value)) {
    let changed = false;
    const mapped = value.map((item) => {
      const next = resolveApiMediaTree(item, configuredBase, native);
      if (next !== item) changed = true;
      return next;
    });
    return (changed ? mapped : value) as T;
  }
  if (typeof value === 'object') {
    const record = value as Record<string, unknown>;
    let changed = false;
    const out: Record<string, unknown> = {};
    for (const [key, val] of Object.entries(record)) {
      const next = resolveApiMediaTree(val, configuredBase, native);
      if (next !== val) changed = true;
      out[key] = next;
    }
    return (changed ? out : value) as T;
  }
  return value;
}

export function resolveWsUrl(
  token?: string | null,
  configuredBase = getConfiguredApiBaseUrl(),
  native = isNativeMobileApp(),
  locationLike?: { protocol: string; host: string }
): string {
  let wsBase: string;
  if (shouldUseRemoteApiOrigin(configuredBase, native, locationLike ? `${locationLike.protocol}//${locationLike.host}` : undefined)) {
    const parsed = new URL(configuredBase);
    const wsProto = parsed.protocol === 'https:' ? 'wss:' : 'ws:';
    const basePath = parsed.pathname.replace(/\/+$/, '');
    wsBase = `${wsProto}//${parsed.host}${basePath}/ws`;
  } else {
    const loc =
      locationLike ??
      (typeof window !== 'undefined'
        ? { protocol: window.location.protocol, host: window.location.host }
        : { protocol: 'http:', host: 'localhost:3000' });
    const proto = loc.protocol === 'https:' ? 'wss:' : 'ws:';
    wsBase = `${proto}//${loc.host}/ws`;
  }

  return token ? `${wsBase}?token=${encodeURIComponent(token)}` : wsBase;
}

export function getFetchCredentials(
  configuredBase = getConfiguredApiBaseUrl(),
  native = isNativeMobileApp()
): RequestCredentials {
  if (native) return 'omit';
  if (shouldUseRemoteApiOrigin(configuredBase, native)) return 'include';
  return 'same-origin';
}

export function getOAuthRedirectUrl(
  native = isNativeMobileApp(),
  currentOrigin = typeof window !== 'undefined' ? window.location.origin : ''
): string {
  if (native) return NATIVE_OAUTH_CALLBACK_URL;
  return currentOrigin;
}

export function loadNativeSessionToken(native = isNativeMobileApp()): string | null {
  if (!native || typeof window === 'undefined') return null;
  try {
    const saved = window.localStorage.getItem(NATIVE_SESSION_STORAGE_KEY);
    return saved && saved.trim() ? saved.trim() : null;
  } catch {
    return null;
  }
}

export function saveNativeSessionToken(
  token: string | null,
  native = isNativeMobileApp()
): void {
  if (!native || typeof window === 'undefined') return;
  try {
    if (token && token.trim()) {
      window.localStorage.setItem(NATIVE_SESSION_STORAGE_KEY, token.trim());
    } else {
      window.localStorage.removeItem(NATIVE_SESSION_STORAGE_KEY);
    }
  } catch {
    // Ignore native storage write errors
  }
}
