import { Capacitor } from '@capacitor/core';

export const NATIVE_OAUTH_CALLBACK_URL = 'com.jabutefy.app://auth';
const NATIVE_SESSION_STORAGE_KEY = 'jabutefy_native_session_token';
const NATIVE_USER_STORAGE_KEY = 'jabutefy_native_session_user';
const NATIVE_API_OVERRIDE_KEY = 'jabutefy_native_api_base_url';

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

export function isNativeMobileApp(): boolean {
  try {
    return Capacitor.isNativePlatform();
  } catch {
    return false;
  }
}

export function getNativePlatformName(): string {
  try {
    return Capacitor.getPlatform();
  } catch {
    return 'web';
  }
}

export function isAndroidNativeApp(
  native = isNativeMobileApp(),
  platform = getNativePlatformName()
): boolean {
  return native && platform === 'android';
}

export function syncNativeRootClasses(
  doc: Document | null = typeof document !== 'undefined' ? document : null,
  native = isNativeMobileApp(),
  platform = getNativePlatformName()
): void {
  if (!doc?.documentElement) return;
  const { classList } = doc.documentElement;
  classList.toggle('capacitor-native', native);
  classList.toggle('capacitor-android', isAndroidNativeApp(native, platform));
}

export type UiScalePreset = 'small' | 'medium' | 'large' | 'xlarge';

const UI_SCALE_STORAGE_KEY = 'jabutefy_ui_scale';

export const UI_SCALE_OPTIONS: ReadonlyArray<{
  value: UiScalePreset;
  label: string;
  shortLabel: string;
  hint: string;
}> = [
  { value: 'small', label: 'Small', shortLabel: 'S', hint: 'Compact (85%)' },
  { value: 'medium', label: 'Medium', shortLabel: 'M', hint: 'Default balanced size' },
  { value: 'large', label: 'Large', shortLabel: 'L', hint: 'Larger reading (120%)' },
  { value: 'xlarge', label: 'Extra Large', shortLabel: 'XL', hint: 'Maximum size (140%)' },
];

export function isValidUiScalePreset(value: string | null | undefined): value is UiScalePreset {
  return value === 'small' || value === 'medium' || value === 'large' || value === 'xlarge';
}

export function loadUiScalePreset(
  storage: Pick<Storage, 'getItem'> | null = typeof window !== 'undefined'
    ? window.localStorage
    : null
): UiScalePreset {
  if (!storage) return 'medium';
  try {
    const saved = storage.getItem(UI_SCALE_STORAGE_KEY);
    return isValidUiScalePreset(saved) ? saved : 'medium';
  } catch {
    return 'medium';
  }
}

export function syncUiScaleAttribute(
  doc: Document | null = typeof document !== 'undefined' ? document : null,
  scale: UiScalePreset = loadUiScalePreset()
): void {
  if (!doc?.documentElement) return;
  doc.documentElement.dataset.uiScale = scale;
}

export function saveUiScalePreset(
  scale: UiScalePreset,
  storage: Pick<Storage, 'setItem'> | null = typeof window !== 'undefined'
    ? window.localStorage
    : null,
  doc: Document | null = typeof document !== 'undefined' ? document : null
): UiScalePreset {
  const safeScale: UiScalePreset = isValidUiScalePreset(scale) ? scale : 'medium';
  if (storage) {
    try {
      storage.setItem(UI_SCALE_STORAGE_KEY, safeScale);
    } catch {
      // Ignore storage write errors
    }
  }
  syncUiScaleAttribute(doc, safeScale);
  return safeScale;
}

export function loadNativeApiBaseUrlOverride(native = isNativeMobileApp()): string {
  if (!native || typeof window === 'undefined') return '';
  try {
    window.localStorage.removeItem(NATIVE_API_OVERRIDE_KEY);
  } catch {
    // Ignore storage cleanup errors
  }
  return '';
}

export function saveNativeApiBaseUrlOverride(
  rawUrl: string | null,
  native = isNativeMobileApp()
): string {
  const normalized = normalizeApiBaseUrl(rawUrl);
  if (!native || typeof window === 'undefined') return normalized;
  try {
    if (normalized) {
      window.localStorage.setItem(NATIVE_API_OVERRIDE_KEY, normalized);
    } else {
      window.localStorage.removeItem(NATIVE_API_OVERRIDE_KEY);
    }
  } catch {
    // Ignore native storage errors
  }
  return normalized;
}

declare const __CAPACITOR_SERVER_URL__: string | undefined;

export function isBundledCapacitorOrigin(
  currentOrigin = typeof window !== 'undefined' ? window.location.origin : ''
): boolean {
  if (!currentOrigin || currentOrigin === 'null') return true;
  return (
    currentOrigin.startsWith('capacitor://') ||
    currentOrigin.startsWith('ionic://') ||
    currentOrigin.startsWith('file://') ||
    currentOrigin === 'https://localhost' ||
    currentOrigin === 'http://localhost'
  );
}

export function getBuildTimeApiBaseUrl(): string {
  try {
    return normalizeApiBaseUrl(import.meta.env?.VITE_API_BASE_URL);
  } catch {
    return '';
  }
}

export function getBuildTimeLiveServerUrl(): string {
  try {
    const defined =
      typeof __CAPACITOR_SERVER_URL__ !== 'undefined' ? __CAPACITOR_SERVER_URL__ : '';
    return normalizeApiBaseUrl(defined);
  } catch {
    return '';
  }
}

export function getConfiguredApiBaseUrl(): string {
  const nativeOverride = loadNativeApiBaseUrlOverride();
  if (nativeOverride) return nativeOverride;
  return getBuildTimeApiBaseUrl();
}

export function isMissingNativeApiBaseUrl(
  configuredBase = getConfiguredApiBaseUrl(),
  native = isNativeMobileApp(),
  currentOrigin = typeof window !== 'undefined' ? window.location.origin : ''
): boolean {
  if (!native) return false;
  if (!isBundledCapacitorOrigin(currentOrigin)) return false;
  return !configuredBase;
}

export function shouldUseRemoteApiOrigin(
  configuredBase = getConfiguredApiBaseUrl(),
  native = isNativeMobileApp(),
  currentOrigin = typeof window !== 'undefined' ? window.location.origin : ''
): boolean {
  if (!configuredBase) return false;
  if (native) {
    if (!isBundledCapacitorOrigin(currentOrigin) && configuredBase === currentOrigin) {
      return false;
    }
    return true;
  }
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
  if (
    shouldUseRemoteApiOrigin(
      configuredBase,
      native,
      locationLike ? `${locationLike.protocol}//${locationLike.host}` : undefined
    )
  ) {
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
  native = isNativeMobileApp(),
  currentOrigin = typeof window !== 'undefined' ? window.location.origin : ''
): RequestCredentials {
  if (native) {
    if (
      !isBundledCapacitorOrigin(currentOrigin) &&
      !shouldUseRemoteApiOrigin(configuredBase, native, currentOrigin)
    ) {
      return 'same-origin';
    }
    return 'omit';
  }
  if (shouldUseRemoteApiOrigin(configuredBase, native, currentOrigin)) return 'include';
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

export function loadNativeCachedUser<T>(native = isNativeMobileApp()): T | null {
  if (!native || typeof window === 'undefined') return null;
  try {
    const raw = window.localStorage.getItem(NATIVE_USER_STORAGE_KEY);
    if (!raw) return null;
    return JSON.parse(raw) as T;
  } catch {
    return null;
  }
}

export function saveNativeCachedUser<T>(
  user: T | null,
  native = isNativeMobileApp()
): void {
  if (!native || typeof window === 'undefined') return;
  try {
    if (user) {
      window.localStorage.setItem(NATIVE_USER_STORAGE_KEY, JSON.stringify(user));
    } else {
      window.localStorage.removeItem(NATIVE_USER_STORAGE_KEY);
    }
  } catch {
    // Ignore native storage write errors
  }
}
