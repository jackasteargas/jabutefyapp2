import type { QueryClient } from '@tanstack/react-query';
import { apiFetch } from './api';
import { getSessionFeedSeed, type FeedPagePayload } from './feedCache';
import type { HomeFeedFilter, NavSection } from '../store/useAppStore';

export const loadReelsView = () =>
  import('../components/ReelsView').then((m) => ({ default: m.ReelsView }));
export const loadCreateView = () =>
  import('../components/CreateView').then((m) => ({ default: m.CreateView }));
export const loadProfileView = () =>
  import('../components/ProfileView').then((m) => ({ default: m.ProfileView }));
export const loadMessagingView = () =>
  import('../components/MessagingView').then((m) => ({ default: m.MessagingView }));
export const loadEventsView = () =>
  import('../components/CommunityModules').then((m) => ({ default: m.EventsView }));
export const loadSearchResultsView = () =>
  import('../components/SearchResultsView').then((m) => ({ default: m.SearchResultsView }));
export const loadSettingsView = () =>
  import('../components/SettingsView').then((m) => ({ default: m.SettingsView }));
export const loadDownloadsView = () =>
  import('../components/DownloadsView').then((m) => ({ default: m.DownloadsView }));
export const loadCreatorDashboardView = () =>
  import('../components/CreatorDashboardView').then((m) => ({ default: m.CreatorDashboardView }));
export const loadAdminDashboardView = () =>
  import('../components/AdminDashboardView').then((m) => ({ default: m.AdminDashboardView }));

const prefetchedChunks = new Set<NavSection>();

const chunkLoaders: Partial<Record<NavSection, () => Promise<unknown>>> = {
  reels: loadReelsView,
  video: loadReelsView,
  create: loadCreateView,
  profile: loadProfileView,
  messages: loadMessagingView,
  events: loadEventsView,
  search: loadSearchResultsView,
  settings: loadSettingsView,
  downloads: loadDownloadsView,
  dashboard: loadCreatorDashboardView,
  admin: loadAdminDashboardView,
};

export const VIDEOS_FEED_QUERY_KEY = ['feed', 'videos'] as const;
export const VIDEOS_ONLY_FEED_QUERY_KEY = ['feed', 'videos', 'only'] as const;
export const REELS_ONLY_FEED_QUERY_KEY = ['feed', 'reels', 'only'] as const;

export function fetchVideosFeed<T = unknown>(seed?: string, mediaFormat?: 'video' | 'reel') {
  const params = new URLSearchParams({ filter: 'videos', limit: '30' });
  if (seed) params.set('seed', seed);
  if (mediaFormat) params.set('mediaFormat', mediaFormat);
  return apiFetch<{ posts: T[]; hasMore: boolean; itemScores?: Record<number, number> }>(
    `/api/posts/feed?${params.toString()}`
  );
}

interface MediaBearingPost {
  id: number;
  media?: Array<{ mediaType?: string; url?: string; caption?: string }>;
}

/** Synchronously extract already-loaded video/reel posts from cached homepage feeds so views never block behind a cold spinner. */
export function getSeededVideosFromCache<T extends MediaBearingPost>(
  queryClient: QueryClient,
  opts?: { mediaFormat?: 'video' | 'reel' }
): { posts: T[]; hasMore: boolean } | undefined {
  const entries = queryClient.getQueriesData<{
    posts?: T[];
    pages?: Array<{ posts?: T[] }>;
  }>({ queryKey: ['feed'] });
  const byId = new Map<number, T>();
  const collect = (list?: T[]) => {
    if (!Array.isArray(list)) return;
    for (const post of list) {
      if (byId.has(post.id)) continue;
      const hasMatchingVideo = post.media?.some((m) => {
        if (m.mediaType !== 'video' || !m.url) return false;
        const cap = (m.caption || '').trim().toLowerCase();
        if (opts?.mediaFormat === 'video') return cap !== 'reel';
        if (opts?.mediaFormat === 'reel') return cap === 'reel';
        return true;
      });
      if (hasMatchingVideo) {
        byId.set(post.id, post);
      }
    }
  };
  for (const [, cached] of entries) {
    if (!cached) continue;
    collect(cached.posts);
    if (Array.isArray(cached.pages)) {
      for (const page of cached.pages) collect(page?.posts);
    }
  }
  if (byId.size === 0) return undefined;
  return { posts: Array.from(byId.values()), hasMore: true };
}

let reelsIdleWarmStarted = false;

/** Pre-warm the lazy Reels/Videos module once browser idle time is available after initial homepage paint. */
export function warmReelsViewIdle(): () => void {
  if (typeof window === 'undefined' || reelsIdleWarmStarted || prefetchedChunks.has('reels')) {
    return () => {};
  }
  const trigger = () => {
    if (reelsIdleWarmStarted) return;
    reelsIdleWarmStarted = true;
    prefetchedChunks.add('reels');
    prefetchedChunks.add('video');
    prefetchedChunks.add('messages');
    prefetchedChunks.add('profile');
    void Promise.allSettled([
      loadReelsView(),
      loadMessagingView(),
      loadProfileView(),
    ]).then((results) => {
      if (results[0].status === 'rejected') {
        reelsIdleWarmStarted = false;
        prefetchedChunks.delete('reels');
        prefetchedChunks.delete('video');
      }
      if (results[1].status === 'rejected') prefetchedChunks.delete('messages');
      if (results[2].status === 'rejected') prefetchedChunks.delete('profile');
    });
  };

  const idleWindow = window as Window & {
    requestIdleCallback?: (cb: () => void, opts?: { timeout: number }) => number;
    cancelIdleCallback?: (handle: number) => void;
  };
  if (typeof idleWindow.requestIdleCallback === 'function') {
    const id = idleWindow.requestIdleCallback(trigger, { timeout: 1500 });
    return () => idleWindow.cancelIdleCallback?.(id);
  }
  const timer = window.setTimeout(trigger, 900);
  return () => window.clearTimeout(timer);
}

export function normalizeHashtag(raw: string): string {
  const cleaned = raw.trim().replace(/^#+/, '');
  return cleaned ? `#${cleaned}` : '';
}

export function prefetchRoute(
  nav: NavSection,
  queryClient: QueryClient,
  opts?: {
    username?: string | null;
    isAuthenticated?: boolean;
    homeFilter?: HomeFeedFilter;
    viewerId?: number | null;
  }
) {
  const loader = chunkLoaders[nav];
  if (loader && !prefetchedChunks.has(nav)) {
    prefetchedChunks.add(nav);
    if (nav === 'reels' || nav === 'video') {
      prefetchedChunks.add('reels');
      prefetchedChunks.add('video');
    }
    loader().catch(() => {
      prefetchedChunks.delete(nav);
      if (nav === 'reels' || nav === 'video') {
        prefetchedChunks.delete('reels');
        prefetchedChunks.delete('video');
      }
    });
  }

  const authed = opts?.isAuthenticated ?? true;
  const staleTime = 60_000;

  // Public feeds stay eligible for prefetch even when signed out
  if (nav === 'home') {
    const activeFilter = opts?.homeFilter ?? 'for_you';
    const isRanked = activeFilter === 'for_you';
    const seed = isRanked ? getSessionFeedSeed(opts?.viewerId ?? null, activeFilter, '') : 'static';
    queryClient
      .prefetchInfiniteQuery({
        queryKey: isRanked ? ['feed', activeFilter, '', seed] : ['feed', activeFilter, ''],
        initialPageParam: 0,
        queryFn: ({ pageParam }) =>
          apiFetch<FeedPagePayload>(
            `/api/posts/feed?filter=${encodeURIComponent(activeFilter)}&limit=8&offset=${pageParam}${
              isRanked ? `&seed=${encodeURIComponent(seed)}` : ''
            }`
          ),
        getNextPageParam: (lastPage: FeedPagePayload) =>
          lastPage.hasMore ? (lastPage.nextOffset ?? undefined) : undefined,
        staleTime,
      })
      .catch(() => {});
    return;
  }
  if (nav === 'video') {
    queryClient
      .prefetchQuery({
        queryKey: VIDEOS_ONLY_FEED_QUERY_KEY,
        queryFn: () => fetchVideosFeed(undefined, 'video'),
        staleTime,
      })
      .catch(() => {});
    return;
  }
  if (nav === 'reels') {
    queryClient
      .prefetchQuery({
        queryKey: REELS_ONLY_FEED_QUERY_KEY,
        queryFn: () => fetchVideosFeed(undefined, 'reel'),
        staleTime,
      })
      .catch(() => {});
    return;
  }
  if (nav === 'search') {
    queryClient
      .prefetchQuery({
        queryKey: ['trending-hashtags'],
        queryFn: () => apiFetch('/api/hashtags/trending'),
        staleTime,
      })
      .catch(() => {});
    return;
  }

  if (!authed) return;

  if (nav === 'notifications') {
    queryClient
      .prefetchQuery({
        queryKey: ['notifications'],
        queryFn: () => apiFetch('/api/notifications'),
        staleTime: 25_000,
      })
      .catch(() => {});
  } else if (nav === 'messages') {
    queryClient
      .prefetchQuery({
        queryKey: ['conversations'],
        queryFn: () => apiFetch('/api/conversations'),
        staleTime: 25_000,
      })
      .catch(() => {});
  } else if (nav === 'profile' && opts?.username) {
    const uname = opts.username;
    queryClient
      .prefetchQuery({
        queryKey: ['profile', uname],
        queryFn: () => apiFetch(`/api/users/${encodeURIComponent(uname)}`),
        staleTime,
      })
      .catch(() => {});
  }
}
