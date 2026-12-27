import { useEffect, useRef } from 'react';
import { buildAppUrl, parseAppUrl } from '../lib/appRoutes';
import { useAppStore } from '../store/useAppStore';

function hasPendingOAuthCallback(): boolean {
  if (typeof window === 'undefined') return false;
  return (
    window.location.search.includes('code=') ||
    window.location.hash.includes('access_token=')
  );
}

/**
 * Keeps browser URL, Back/Forward history (`popstate`), and Zustand navigation state in sync.
 */
export function useUrlSync() {
  const authReady = useAppStore((s) => s.authReady);
  const activeNav = useAppStore((s) => s.activeNav);
  const homeFeedFilter = useAppStore((s) => s.homeFeedFilter);
  const profileUsername = useAppStore((s) => s.profileUsername);
  const selectedEventId = useAppStore((s) => s.selectedEventId);
  const selectedConversationId = useAppStore((s) => s.selectedConversationId);
  const searchQuery = useAppStore((s) => s.searchQuery);
  const pendingWatchPostId = useAppStore((s) => s.pendingWatchPostId);
  const pendingWatchFormat = useAppStore((s) => s.pendingWatchFormat);
  const pendingPostId = useAppStore((s) => s.pendingPostId);
  const pendingPostOpenComments = useAppStore((s) => s.pendingPostOpenComments);
  const inspectPostId = useAppStore((s) => s.inspectPostId);
  const applyUrlRoute = useAppStore((s) => s.applyUrlRoute);

  const applyingPopStateRef = useRef(false);
  const initializedRef = useRef(false);

  // Listen for browser Back / Forward navigation
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const onPopState = () => {
      const parsed = parseAppUrl(window.location.pathname + window.location.search);
      applyingPopStateRef.current = true;
      try {
        applyUrlRoute(parsed ?? { nav: 'home' });
      } finally {
        window.setTimeout(() => {
          applyingPopStateRef.current = false;
        }, 0);
      }
    };
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, [applyUrlRoute]);

  // Sync store changes to window.history
  useEffect(() => {
    if (typeof window === 'undefined' || !authReady) return;
    if (hasPendingOAuthCallback()) return;

    const targetUrl = buildAppUrl({
      activeNav,
      homeFeedFilter,
      profileUsername,
      selectedEventId,
      selectedConversationId,
      searchQuery,
      pendingWatchPostId,
      pendingWatchFormat,
      pendingPostId,
      pendingPostOpenComments,
      inspectPostId,
    });
    const currentUrl = `${window.location.pathname}${window.location.search}`;

    if (applyingPopStateRef.current) {
      applyingPopStateRef.current = false;
      return;
    }

    if (!initializedRef.current) {
      initializedRef.current = true;
      if (currentUrl !== targetUrl) {
        window.history.replaceState({}, document.title, targetUrl);
      }
      return;
    }

    if (currentUrl !== targetUrl) {
      window.history.pushState({}, document.title, targetUrl);
    }
  }, [
    authReady,
    activeNav,
    homeFeedFilter,
    profileUsername,
    selectedEventId,
    selectedConversationId,
    searchQuery,
    pendingWatchPostId,
    pendingWatchFormat,
    pendingPostId,
    pendingPostOpenComments,
    inspectPostId,
  ]);
}

