import React, { Suspense, lazy, useEffect, useState } from 'react';
import { QueryClient, QueryClientProvider, useQuery } from '@tanstack/react-query';
import { getOrCreateSupabaseClient } from './lib/supabase';
import { ApiError, apiFetch } from './lib/api';
import { getFetchCredentials, resolveApiUrl } from './lib/mobileRuntime';
import {
  loadAdminDashboardView,
  loadCreateView,
  loadCreatorDashboardView,
  loadDownloadsView,
  loadEventsView,
  loadMessagingView,
  loadProfileView,
  loadReelsView,
  loadSearchResultsView,
  loadSettingsView,
} from './lib/routePrefetch';
import { initPushNotificationListeners, syncGrantedPushSubscription } from './lib/pushClient';
import { useAppStore, type SelfUser } from './store/useAppStore';
import { useCapacitorNative } from './hooks/useCapacitorNative';
import { useLiveAppUpdater } from './hooks/useLiveAppUpdater';
import { useUrlSync } from './hooks/useUrlSync';
import { useWebSocket } from './hooks/useWebSocket';
import { AuthModal, CompleteNewAccountModal, KithWordmark } from './components/AuthGate';
import { Layout, MobileMenuView, MobileNotificationsView } from './components/Layout';
import { FeedView } from './components/FeedView';
import { PostCard, type PostItem } from './components/PostCard';
import { PrivacyCenterModal } from './components/PrivacyCenter';
import { ErrorBoundary } from './components/ui/ErrorBoundary';
import { LiveUpdateBanner } from './components/ui/LiveUpdateBanner';
import { RouteFallback } from './components/ui/Primitives';

const ReelsView = lazy(loadReelsView);
const CreateView = lazy(loadCreateView);
const ProfileView = lazy(loadProfileView);
const MessagingView = lazy(loadMessagingView);
const EventsView = lazy(loadEventsView);
const SearchResultsView = lazy(loadSearchResultsView);
const SettingsView = lazy(loadSettingsView);
const DownloadsView = lazy(loadDownloadsView);
const CreatorDashboardView = lazy(loadCreatorDashboardView);
const AdminDashboardView = lazy(loadAdminDashboardView);

function PostInspectorModal() {
  const inspectPostId = useAppStore((s) => s.inspectPostId);
  const closePostInspector = useAppStore((s) => s.closePostInspector);

  const postQuery = useQuery({
    queryKey: ['post', inspectPostId],
    queryFn: () => apiFetch<{ post: PostItem }>(`/api/posts/${inspectPostId}`),
    enabled: Boolean(inspectPostId),
  });

  if (!inspectPostId) return null;

  if (postQuery.data?.post) {
    return (
      <PostCard
        key={`inspect-post-${postQuery.data.post.id}`}
        post={postQuery.data.post}
        initialDetailOpen
        modalOnly
        onDetailClose={closePostInspector}
      />
    );
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/65 p-4"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) closePostInspector();
      }}
    >
      <div className="w-full max-w-sm rounded-xl bg-[var(--fb-surface)] p-6 text-center shadow-2xl">
        {postQuery.isError ? (
          <>
            <p className="text-[0.9375rem] font-semibold text-[var(--fb-ink)]">Post unavailable</p>
            <p className="mt-1 text-[0.8125rem] text-[var(--fb-ink-muted)]">
              This post may have been deleted or its privacy changed.
            </p>
            <button
              type="button"
              onClick={closePostInspector}
              className="mt-4 rounded-lg bg-[var(--fb-blue)] px-4 py-2 text-[0.8125rem] font-semibold text-white hover:bg-[var(--fb-blue-hover)]"
            >
              Close
            </button>
          </>
        ) : (
          <p className="text-[0.875rem] font-medium text-[var(--fb-ink-muted)]">
            Opening original post...
          </p>
        )}
      </div>
    </div>
  );
}

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 2 * 60_000,
      gcTime: 60 * 60_000,
      refetchOnWindowFocus: false,
      refetchOnReconnect: true,
      retry: (failureCount, error) => {
        if (error instanceof ApiError && error.code === 'MOBILE_API_URL_MISSING') {
          return false;
        }
        return failureCount < 2;
      },
      retryDelay: (attempt) => Math.min(1000 * (attempt + 1), 3000),
    },
  },
});

function AuthenticatedShell() {
  const user = useAppStore((s) => s.user);
  const authReady = useAppStore((s) => s.authReady);
  const activeNav = useAppStore((s) => s.activeNav);
  const profileUsername = useAppStore((s) => s.profileUsername);
  const setSession = useAppStore((s) => s.setSession);
  const setAuthReady = useAppStore((s) => s.setAuthReady);
  const openAuthModal = useAppStore((s) => s.openAuthModal);

  useCapacitorNative();
  useUrlSync();
  const { updateReadyBuildId, applyPendingUpdate, dismissPendingUpdate } = useLiveAppUpdater();

  useEffect(() => {
    initPushNotificationListeners();
  }, []);

  useEffect(() => {
    if (authReady && user) {
      void syncGrantedPushSubscription();
    }
  }, [authReady, user]);

  const [typingUsers, setTypingUsers] = useState<Record<number, number[]>>({});

  const { sendTyping } = useWebSocket((payload) => {
    setTypingUsers((prev) => {
      const current = prev[payload.conversationId] || [];
      const next = payload.isTyping
        ? Array.from(new Set([...current, payload.userId]))
        : current.filter((id) => id !== payload.userId);
      return { ...prev, [payload.conversationId]: next };
    });
  });

  const signOutState = useAppStore((s) => s.signOutState);

  useEffect(() => {
    let active = true;
    let lastSyncedToken: string | null = null;
    let authSubscription: { unsubscribe: () => void } | null = null;

    const searchParams = new URLSearchParams(window.location.search);
    const hashParams = new URLSearchParams(window.location.hash.replace(/^#/, ''));
    const oauthError =
      searchParams.get('error_description') ||
      hashParams.get('error_description') ||
      searchParams.get('error') ||
      hashParams.get('error');
    if (oauthError) {
      openAuthModal(`Sign-in error: ${oauthError}`);
      const cleanUrl = window.location.pathname;
      window.history.replaceState({}, document.title, cleanUrl);
    }

    const restoreCookieSession = async () => {
      try {
        const res = await apiFetch<{
          authenticated: boolean;
          token: string | null;
          user: SelfUser | null;
        }>('/api/auth/session', { timeoutMs: 5000 });
        if (active && res.authenticated && res.token && res.user) {
          setSession(res.token, res.user);
        }
      } catch {
        // Ignore session check failures and continue as guest
      }
    };

    const syncSupabaseSession = async (accessToken: string | undefined) => {
      if (!accessToken || accessToken === lastSyncedToken) return;
      lastSyncedToken = accessToken;
      try {
        const data = await apiFetch<{ token?: string; user: SelfUser; isNewUser?: boolean }>(
          '/api/auth/supabase-sync',
          {
            method: 'POST',
            tokenOverride: accessToken,
          }
        );
        if (active) {
          setSession(data.token || accessToken, data.user);
          if (data.isNewUser) {
            try {
              const alreadyDone = window.localStorage.getItem(`jabutefy_onboarded_${data.user.id}`);
              if (!alreadyDone) {
                useAppStore.getState().setOnboardingNewUser(true);
              }
            } catch {
              useAppStore.getState().setOnboardingNewUser(true);
            }
          }
          queryClient.invalidateQueries();
          if (
            window.location.search.includes('code=') ||
            window.location.hash.includes('access_token=')
          ) {
            window.history.replaceState({}, document.title, window.location.pathname);
          }
        }
      } catch (err: any) {
        lastSyncedToken = null;
        if (active) {
          openAuthModal(err?.message || 'Unable to finish sign-in. Please try again.');
        }
      }
    };

    const initAuth = async () => {
      const hasOAuthParams =
        window.location.search.includes('code=') ||
        window.location.hash.includes('access_token=');
      const hasStoredToken = Boolean(useAppStore.getState().token);
      const hasCachedUser = Boolean(useAppStore.getState().user);

      // Start session restore immediately; don't block first paint waiting on OAuth provider metadata
      const sessionPromise = hasStoredToken || !hasOAuthParams ? restoreCookieSession() : Promise.resolve();

      if (!hasOAuthParams && (!hasStoredToken || hasCachedUser) && active) {
        setAuthReady(true);
      }

      const supabaseSetup = async () => {
        let client = getOrCreateSupabaseClient();
        if (!client) {
          client = await apiFetch<{
            supabaseUrl?: string;
            supabaseAnonKey?: string;
          }>('/api/auth/providers', { timeoutMs: 4000 })
            .then((providers) =>
              getOrCreateSupabaseClient(providers.supabaseUrl, providers.supabaseAnonKey)
            )
            .catch(() => null);
        }

        if (client && active) {
          const {
            data: { subscription },
          } = client.auth.onAuthStateChange((event, session) => {
            if (event === 'SIGNED_OUT') {
              lastSyncedToken = null;
              fetch(resolveApiUrl('/api/auth/logout'), {
                method: 'POST',
                credentials: getFetchCredentials(),
                headers: { 'X-Requested-With': 'XMLHttpRequest' },
              }).catch(() => { });
              signOutState();
              queryClient.clear();
              return;
            }
            if (session?.access_token) {
              void syncSupabaseSession(session.access_token);
            }
            if (active) setAuthReady(true);
          });
          authSubscription = subscription;

          try {
            const { data } = await client.auth.getSession();
            if (data.session?.access_token) {
              await syncSupabaseSession(data.session.access_token);
            }
          } catch {
            // Ignore Supabase session fetch errors
          }
        }
      };

      const supabasePromise = supabaseSetup();

      if (hasOAuthParams) {
        await Promise.all([sessionPromise, supabasePromise]);
        if (active) setAuthReady(true);
      } else {
        await sessionPromise;
        if (active) setAuthReady(true);
        void supabasePromise;
      }
    };

    const handleOnlineRecover = () => {
      if (!active) return;
      void initAuth();
      queryClient.invalidateQueries();
    };

    if (typeof navigator !== 'undefined' && navigator.onLine === false) {
      setAuthReady(true);
      window.addEventListener('online', handleOnlineRecover, { once: true });
    } else {
      void initAuth();
    }

    return () => {
      active = false;
      window.removeEventListener('online', handleOnlineRecover);
      authSubscription?.unsubscribe();
    };
  }, [setSession, setAuthReady, signOutState, openAuthModal]);

  const requiresAuthRoute =
    !user &&
    (activeNav === 'messages' ||
      activeNav === 'saved' ||
      activeNav === 'notifications' ||
      activeNav === 'settings' ||
      activeNav === 'create' ||
      activeNav === 'dashboard' ||
      activeNav === 'admin' ||
      (activeNav === 'profile' && !profileUsername));

  useEffect(() => {
    if (authReady && requiresAuthRoute) {
      openAuthModal('Sign in to continue');
    }
  }, [authReady, requiresAuthRoute, openAuthModal]);

  if (!authReady) {
    return (
      <div className="flex min-h-[100dvh] flex-col items-center justify-center gap-3 bg-[var(--fb-canvas)]">
        <div className="animate-view-fade flex flex-col items-center">
          <KithWordmark className="h-[58px]" />
        </div>
        <div
          aria-label="Loading jabutefy"
          className="mt-2 h-1 w-24 overflow-hidden rounded-full bg-[#E4E6EB] dark:bg-[#3A3B3C]"
        >
          <div className="h-full w-1/2 animate-pulse rounded-full bg-[#0866FF]" />
        </div>
      </div>
    );
  }

  const fallbackVariant =
    activeNav === 'video' || activeNav === 'reels'
      ? 'dark'
      : activeNav === 'create'
        ? 'create'
        : activeNav === 'profile'
          ? 'profile'
          : activeNav === 'messages' ||
            activeNav === 'settings' ||
            activeNav === 'downloads'
            ? 'list'
            : 'feed';

  const canAccessAdmin =
    user?.role === 'super_admin' || user?.role === 'admin' || user?.role === 'moderator';

  if (activeNav === 'admin' && canAccessAdmin) {
    return (
      <>
        <Suspense fallback={<RouteFallback variant={fallbackVariant} />}>
          <AdminDashboardView />
        </Suspense>
        <PostInspectorModal />
        <AuthModal />
        <PrivacyCenterModal />
        <LiveUpdateBanner
          buildId={updateReadyBuildId}
          onApply={applyPendingUpdate}
          onDismiss={dismissPendingUpdate}
        />
      </>
    );
  }

  return (
    <Layout>
      {(activeNav === 'home' || requiresAuthRoute) && <FeedView mode="home" />}
      {!requiresAuthRoute && activeNav === 'saved' && <FeedView mode="saved" />}
      {activeNav === 'menu' && <MobileMenuView />}
      {!requiresAuthRoute && activeNav === 'notifications' && <MobileNotificationsView />}
      <Suspense fallback={<RouteFallback variant={fallbackVariant} />}>
        {activeNav === 'video' && <ReelsView key="videos" section="videos" />}
        {activeNav === 'reels' && <ReelsView key="reels" section="reels" />}
        {!requiresAuthRoute && activeNav === 'profile' && (
          <ProfileView username={profileUsername || user?.username || ''} />
        )}
        {!requiresAuthRoute && activeNav === 'messages' && (
          <MessagingView typingUsers={typingUsers} sendTyping={sendTyping} />
        )}
        {activeNav === 'search' && <SearchResultsView />}
        {!requiresAuthRoute && activeNav === 'settings' && <SettingsView />}
        {activeNav === 'downloads' && <DownloadsView />}
        {!requiresAuthRoute &&
          (activeNav === 'dashboard' || (activeNav === 'admin' && !canAccessAdmin)) && (
            <CreatorDashboardView />
          )}
        {!requiresAuthRoute && activeNav === 'create' && <CreateView />}
      </Suspense>
      <PostInspectorModal />
      <AuthModal />
      <CompleteNewAccountModal />
      <PrivacyCenterModal />
      <LiveUpdateBanner
        buildId={updateReadyBuildId}
        onApply={applyPendingUpdate}
        onDismiss={dismissPendingUpdate}
      />
    </Layout>
  );
}

export default function App() {
  return (
    <ErrorBoundary>
      <QueryClientProvider client={queryClient}>
        <AuthenticatedShell />
      </QueryClientProvider>
    </ErrorBoundary>
  );
}
