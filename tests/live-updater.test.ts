import { describe, expect, it, vi } from 'vitest';
import {
  applyLiveUpdateReload,
  canTriggerUpdateReload,
  fetchLatestServerBuildId,
  isLiveUpdateAvailable,
  isUserActivelyBusy,
  markUpdateReloadTriggered,
  shouldCheckLiveUpdates,
} from '../src/lib/liveUpdater.ts';

function createMemoryStorage(): Storage {
  const map = new Map<string, string>();
  return {
    get length() {
      return map.size;
    },
    clear: () => map.clear(),
    getItem: (key: string) => map.get(key) ?? null,
    key: (index: number) => Array.from(map.keys())[index] ?? null,
    removeItem: (key: string) => {
      map.delete(key);
    },
    setItem: (key: string, value: string) => {
      map.set(key, value);
    },
  };
}

describe('Live Website Auto-Updater', () => {
  it('detects new build IDs and ignores matching or empty ones', () => {
    expect(isLiveUpdateAvailable('build-1', 'build-2')).toBe(true);
    expect(isLiveUpdateAvailable('build-1', 'build-1')).toBe(false);
    expect(isLiveUpdateAvailable('build-1', '  build-1  ')).toBe(false);
    expect(isLiveUpdateAvailable('', 'build-2')).toBe(false);
    expect(isLiveUpdateAvailable('build-1', null)).toBe(false);
    expect(isLiveUpdateAvailable('build-1', '   ')).toBe(false);
  });

  it('fetches /version.json safely and rejects non-JSON or error responses', async () => {
    const okFetch = vi.fn().mockResolvedValue({
      ok: true,
      headers: new Headers({ 'content-type': 'application/json; charset=utf-8' }),
      json: async () => ({ buildId: 'dpl_12345' }),
    } as Response);
    expect(await fetchLatestServerBuildId(okFetch as unknown as typeof fetch)).toBe('dpl_12345');

    const htmlFetch = vi.fn().mockResolvedValue({
      ok: true,
      headers: new Headers({ 'content-type': 'text/html' }),
      json: async () => ({ buildId: 'dpl_12345' }),
    } as Response);
    expect(await fetchLatestServerBuildId(htmlFetch as unknown as typeof fetch)).toBeNull();

    const failFetch = vi.fn().mockRejectedValue(new Error('Offline'));
    expect(await fetchLatestServerBuildId(failFetch as unknown as typeof fetch)).toBeNull();
  });

  it('detects busy vs idle user state before triggering an automatic reload', () => {
    const idleDoc = {
      activeElement: { tagName: 'BODY', isContentEditable: false },
      querySelector: () => null,
      querySelectorAll: () => [],
    } as unknown as Document;

    expect(
      isUserActivelyBusy(
        {
          activeNav: 'home',
          authModalOpen: false,
          inspectPostId: null,
          isWatchPlayerOpen: false,
        },
        idleDoc
      )
    ).toBe(false);

    expect(
      isUserActivelyBusy(
        {
          activeNav: 'create',
          authModalOpen: false,
          inspectPostId: null,
          isWatchPlayerOpen: false,
        },
        idleDoc
      )
    ).toBe(true);

    expect(
      isUserActivelyBusy(
        {
          activeNav: 'home',
          authModalOpen: true,
          inspectPostId: null,
          isWatchPlayerOpen: false,
        },
        idleDoc
      )
    ).toBe(true);

    const typingDoc = {
      activeElement: { tagName: 'TEXTAREA', isContentEditable: false },
      querySelector: () => null,
      querySelectorAll: () => [],
    } as unknown as Document;

    expect(
      isUserActivelyBusy(
        {
          activeNav: 'home',
          authModalOpen: false,
          inspectPostId: null,
          isWatchPlayerOpen: false,
        },
        typingDoc
      )
    ).toBe(true);

    const modalDoc = {
      activeElement: { tagName: 'DIV', isContentEditable: false },
      querySelector: (sel: string) => (sel.includes('dialog') ? {} : null),
      querySelectorAll: () => [],
    } as unknown as Document;

    expect(
      isUserActivelyBusy(
        {
          activeNav: 'home',
          authModalOpen: false,
          inspectPostId: null,
          isWatchPlayerOpen: false,
        },
        modalDoc
      )
    ).toBe(true);
  });

  it('prevents reload loops for the same buildId unless forced', async () => {
    const storage = createMemoryStorage();
    const reload = vi.fn();

    expect(canTriggerUpdateReload('dpl_v2', storage)).toBe(true);
    expect(await applyLiveUpdateReload('dpl_v2', { storage, reload })).toBe(true);
    expect(reload).toHaveBeenCalledTimes(1);

    // Same buildId is blocked on subsequent automatic checks
    expect(canTriggerUpdateReload('dpl_v2', storage)).toBe(false);
    expect(await applyLiveUpdateReload('dpl_v2', { storage, reload })).toBe(false);
    expect(reload).toHaveBeenCalledTimes(1);

    // Manual button click with force=true still reloads
    expect(await applyLiveUpdateReload('dpl_v2', { storage, reload, force: true })).toBe(true);
    expect(reload).toHaveBeenCalledTimes(2);

    // A newer buildId can reload cleanly
    markUpdateReloadTriggered('dpl_v2', storage);
    expect(canTriggerUpdateReload('dpl_v3', storage)).toBe(true);
  });

  it('enables live update polling only in production on non-bundled origins', () => {
    expect(shouldCheckLiveUpdates(false, 'https://jabutefy.vercel.app')).toBe(false);
    expect(shouldCheckLiveUpdates(true, 'https://localhost')).toBe(false);
    expect(shouldCheckLiveUpdates(true, 'capacitor://localhost')).toBe(false);
  });
});

