import { isBundledCapacitorOrigin } from './mobileRuntime';

declare const __APP_BUILD_ID__: string | undefined;

const RELOAD_GUARD_KEY = 'jabutefy_reloaded_build_id';
const PRELOAD_RELOAD_GUARD_KEY = 'jabutefy_preload_reloaded_build_id';

export interface BusyCheckState {
  activeNav: string;
  authModalOpen: boolean;
  inspectPostId: number | null;
  isWatchPlayerOpen: boolean;
}

/** Returns the build identifier embedded in the running client bundle. */
export function getCurrentAppBuildId(): string {
  try {
    return typeof __APP_BUILD_ID__ !== 'undefined' ? String(__APP_BUILD_ID__).trim() : '';
  } catch {
    return '';
  }
}

/** Returns true when a remote deployment buildId differs from the active client bundle. */
export function isLiveUpdateAvailable(
  currentBuildId: string,
  remoteBuildId: string | null | undefined
): boolean {
  const current = (currentBuildId || '').trim();
  const remote = (remoteBuildId || '').trim();
  return Boolean(current && remote && current !== remote);
}

/** Fetches `/version.json` bypassing HTTP/SW caches to detect new website deployments. */
export async function fetchLatestServerBuildId(
  fetchImpl: typeof fetch = fetch
): Promise<string | null> {
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    return null;
  }
  try {
    const res = await fetchImpl(`/version.json?t=${Date.now()}`, {
      method: 'GET',
      cache: 'no-store',
      headers: { Accept: 'application/json' },
    });
    if (!res.ok) return null;
    const ct = (res.headers.get('content-type') || '').toLowerCase();
    if (ct && !ct.includes('application/json')) return null;
    const data = (await res.json()) as { buildId?: unknown } | null;
    if (!data || typeof data.buildId !== 'string') return null;
    const trimmed = data.buildId.trim();
    return trimmed || null;
  } catch {
    return null;
  }
}

/** Detects active typing, modals, post creation, or video playback to avoid interrupting the user. */
export function isUserActivelyBusy(
  state: BusyCheckState,
  doc: Document | null = typeof document !== 'undefined' ? document : null
): boolean {
  if (
    state.authModalOpen ||
    state.inspectPostId !== null ||
    state.isWatchPlayerOpen ||
    state.activeNav === 'create'
  ) {
    return true;
  }
  if (!doc) return false;

  const activeEl = doc.activeElement as HTMLElement | null;
  if (activeEl) {
    const tag = activeEl.tagName;
    if (
      tag === 'INPUT' ||
      tag === 'TEXTAREA' ||
      tag === 'SELECT' ||
      activeEl.isContentEditable
    ) {
      return true;
    }
  }

  if (doc.querySelector('[role="dialog"], [aria-modal="true"]')) {
    return true;
  }

  const videos = doc.querySelectorAll('video');
  for (let i = 0; i < videos.length; i += 1) {
    const video = videos[i] as HTMLVideoElement;
    if (!video.paused && !video.ended && video.readyState >= 2) {
      return true;
    }
  }

  return false;
}

function getSafeSessionStorage(): Storage | null {
  try {
    return typeof window !== 'undefined' ? window.sessionStorage : null;
  } catch {
    return null;
  }
}

/** Guards against reload loops if the CDN temporarily serves a mismatched HTML/version pair. */
export function canTriggerUpdateReload(
  targetBuildId: string,
  storage: Pick<Storage, 'getItem'> | null = getSafeSessionStorage(),
  guardKey: string = RELOAD_GUARD_KEY
): boolean {
  const cleanId = (targetBuildId || '').trim();
  if (!cleanId) return false;
  if (!storage) return true;
  try {
    return storage.getItem(guardKey) !== cleanId;
  } catch {
    return true;
  }
}

export function markUpdateReloadTriggered(
  targetBuildId: string,
  storage: Pick<Storage, 'setItem'> | null = getSafeSessionStorage(),
  guardKey: string = RELOAD_GUARD_KEY
): void {
  const cleanId = (targetBuildId || '').trim();
  if (!cleanId || !storage) return;
  try {
    storage.setItem(guardKey, cleanId);
  } catch {
    // Ignore sessionStorage restrictions
  }
}

/** Returns true when live update polling should run for the current runtime origin. */
export function shouldCheckLiveUpdates(
  isProd: boolean = import.meta.env.PROD,
  currentOrigin: string = typeof window !== 'undefined' ? window.location.origin : ''
): boolean {
  if (!isProd) return false;
  if (isBundledCapacitorOrigin(currentOrigin)) return false;
  return Boolean(getCurrentAppBuildId());
}

/** Nudges any registered Service Worker to check for updates and reloads the web shell. */
export async function applyLiveUpdateReload(
  targetBuildId: string,
  options: {
    force?: boolean;
    guardKey?: string;
    storage?: Storage | null;
    reload?: () => void;
  } = {}
): Promise<boolean> {
  const guardKey = options.guardKey ?? RELOAD_GUARD_KEY;
  const storage = options.storage !== undefined ? options.storage : getSafeSessionStorage();
  if (!options.force && !canTriggerUpdateReload(targetBuildId, storage, guardKey)) {
    return false;
  }
  markUpdateReloadTriggered(targetBuildId, storage, guardKey);

  try {
    if (typeof navigator !== 'undefined' && 'serviceWorker' in navigator) {
      const reg = await navigator.serviceWorker.getRegistration();
      if (reg) {
        await Promise.race([
          reg.update().catch(() => undefined),
          new Promise<void>((resolve) => setTimeout(resolve, 350)),
        ]);
      }
    }
  } catch {
    // Ignore Service Worker update errors before reload
  }

  if (options.reload) {
    options.reload();
  } else if (typeof window !== 'undefined') {
    window.location.reload();
  }
  return true;
}

/** Recovers cleanly when a lazy-loaded JS chunk 404s right after a new deployment. */
export async function recoverFromStaleChunk(): Promise<boolean> {
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    return false;
  }
  const latest = await fetchLatestServerBuildId();
  const marker = latest || getCurrentAppBuildId() || 'stale-chunk';
  return applyLiveUpdateReload(marker, { guardKey: PRELOAD_RELOAD_GUARD_KEY });
}

