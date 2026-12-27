import { useCallback, useEffect, useRef, useState } from 'react';
import { App as CapApp } from '@capacitor/app';
import {
  applyLiveUpdateReload,
  canTriggerUpdateReload,
  fetchLatestServerBuildId,
  getCurrentAppBuildId,
  isLiveUpdateAvailable,
  isUserActivelyBusy,
  shouldCheckLiveUpdates,
} from '../lib/liveUpdater';
import { isNativeMobileApp } from '../lib/mobileRuntime';
import { useAppStore } from '../store/useAppStore';

const MIN_CHECK_INTERVAL_MS = 20_000;
const BACKGROUND_POLL_INTERVAL_MS = 3 * 60_000;

/**
 * Watches `/version.json` on launch, resume, visibility restore, reconnect, and foreground intervals.
 * Applies live website updates silently when the user is idle, or surfaces a subtle refresh banner when active.
 */
export function useLiveAppUpdater() {
  const [updateReadyBuildId, setUpdateReadyBuildId] = useState<string | null>(null);
  const [dismissedBuildId, setDismissedBuildId] = useState<string | null>(null);

  const activeNav = useAppStore((s) => s.activeNav);
  const authModalOpen = useAppStore((s) => s.authModalOpen);
  const inspectPostId = useAppStore((s) => s.inspectPostId);
  const isWatchPlayerOpen = useAppStore((s) => s.isWatchPlayerOpen);

  const lastCheckedAtRef = useRef(0);
  const checkInFlightRef = useRef(false);
  const dismissedRef = useRef<string | null>(null);
  dismissedRef.current = dismissedBuildId;

  const checkForUpdate = useCallback(async (force = false) => {
    if (!shouldCheckLiveUpdates()) return;
    if (checkInFlightRef.current) return;

    const now = Date.now();
    if (!force && now - lastCheckedAtRef.current < MIN_CHECK_INTERVAL_MS) {
      return;
    }

    checkInFlightRef.current = true;
    lastCheckedAtRef.current = now;
    try {
      const currentBuildId = getCurrentAppBuildId();
      const remoteBuildId = await fetchLatestServerBuildId();
      if (!isLiveUpdateAvailable(currentBuildId, remoteBuildId) || !remoteBuildId) {
        return;
      }

      const storeState = useAppStore.getState();
      const busy = isUserActivelyBusy({
        activeNav: storeState.activeNav,
        authModalOpen: storeState.authModalOpen,
        inspectPostId: storeState.inspectPostId,
        isWatchPlayerOpen: storeState.isWatchPlayerOpen,
      });

      if (!busy && canTriggerUpdateReload(remoteBuildId)) {
        await applyLiveUpdateReload(remoteBuildId);
        return;
      }

      if (dismissedRef.current !== remoteBuildId) {
        setUpdateReadyBuildId(remoteBuildId);
      }
    } finally {
      checkInFlightRef.current = false;
    }
  }, []);

  useEffect(() => {
    if (!shouldCheckLiveUpdates()) return;

    const initialTimer = window.setTimeout(() => {
      void checkForUpdate(true);
    }, 2500);

    const pollTimer = window.setInterval(() => {
      if (document.visibilityState === 'visible') {
        void checkForUpdate(false);
      }
    }, BACKGROUND_POLL_INTERVAL_MS);

    const onVisibilityChange = () => {
      if (document.visibilityState === 'visible') {
        void checkForUpdate(false);
      }
    };

    const onOnline = () => {
      void checkForUpdate(true);
    };

    document.addEventListener('visibilitychange', onVisibilityChange);
    window.addEventListener('online', onOnline);

    let disposed = false;
    let stateHandle: { remove: () => Promise<void> } | null = null;
    let resumeHandle: { remove: () => Promise<void> } | null = null;

    if (isNativeMobileApp()) {
      CapApp.addListener('appStateChange', ({ isActive }) => {
        if (isActive) void checkForUpdate(false);
      })
        .then((handle) => {
          if (disposed) void handle.remove().catch(() => {});
          else stateHandle = handle;
        })
        .catch(() => {});

      CapApp.addListener('resume', () => {
        void checkForUpdate(false);
      })
        .then((handle) => {
          if (disposed) void handle.remove().catch(() => {});
          else resumeHandle = handle;
        })
        .catch(() => {});
    }

    return () => {
      disposed = true;
      window.clearTimeout(initialTimer);
      window.clearInterval(pollTimer);
      document.removeEventListener('visibilitychange', onVisibilityChange);
      window.removeEventListener('online', onOnline);
      if (stateHandle) void stateHandle.remove().catch(() => {});
      if (resumeHandle) void resumeHandle.remove().catch(() => {});
    };
  }, [checkForUpdate]);

  // If an update arrived while the user was busy, silently apply it once they return to idle
  useEffect(() => {
    if (!updateReadyBuildId || dismissedBuildId === updateReadyBuildId) return;

    let idleTimer: number | null = null;
    const scheduleIdleApply = () => {
      if (idleTimer !== null) window.clearTimeout(idleTimer);
      const snapshot = useAppStore.getState();
      if (
        isUserActivelyBusy({
          activeNav: snapshot.activeNav,
          authModalOpen: snapshot.authModalOpen,
          inspectPostId: snapshot.inspectPostId,
          isWatchPlayerOpen: snapshot.isWatchPlayerOpen,
        })
      ) {
        return;
      }
      idleTimer = window.setTimeout(() => {
        const latest = useAppStore.getState();
        const stillBusy = isUserActivelyBusy({
          activeNav: latest.activeNav,
          authModalOpen: latest.authModalOpen,
          inspectPostId: latest.inspectPostId,
          isWatchPlayerOpen: latest.isWatchPlayerOpen,
        });
        if (!stillBusy) {
          void applyLiveUpdateReload(updateReadyBuildId);
        }
      }, 1200);
    };

    scheduleIdleApply();
    document.addEventListener('focusout', scheduleIdleApply);
    return () => {
      if (idleTimer !== null) window.clearTimeout(idleTimer);
      document.removeEventListener('focusout', scheduleIdleApply);
    };
  }, [
    updateReadyBuildId,
    dismissedBuildId,
    activeNav,
    authModalOpen,
    inspectPostId,
    isWatchPlayerOpen,
  ]);

  const applyPendingUpdate = useCallback(() => {
    if (!updateReadyBuildId) return;
    void applyLiveUpdateReload(updateReadyBuildId, { force: true });
  }, [updateReadyBuildId]);

  const dismissPendingUpdate = useCallback(() => {
    if (updateReadyBuildId) {
      setDismissedBuildId(updateReadyBuildId);
    }
  }, [updateReadyBuildId]);

  const visibleBuildId =
    updateReadyBuildId && updateReadyBuildId !== dismissedBuildId ? updateReadyBuildId : null;

  return {
    updateReadyBuildId: visibleBuildId,
    applyPendingUpdate,
    dismissPendingUpdate,
  };
}
