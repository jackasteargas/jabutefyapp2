import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Clock, Flame, Hash, Loader2, Users, X } from 'lucide-react';
import { apiFetch } from '../lib/api';
import {
  getConfiguredApiBaseUrl,
  isNativeMobileApp,
  loadNativeApiBaseUrlOverride,
  normalizeApiBaseUrl,
  saveNativeApiBaseUrlOverride,
} from '../lib/mobileRuntime';
import { patchPostInCaches } from '../lib/realtimeCache';
import {
  VIDEOS_FEED_QUERY_KEY,
  fetchVideosFeed,
  normalizeHashtag,
  warmReelsViewIdle,
} from '../lib/routePrefetch';
import { useMediaQuery } from '../hooks/useMediaQuery';
import { useAppStore } from '../store/useAppStore';
import { StoriesStrip } from './StoriesStrip';
import { PostCard, type PostItem } from './PostCard';
import {
  HomeMediaActionSheet,
  HomeMediaShelf,
  buildHomeFeedTimeline,
  getPostMediaKind,
  type HomeMediaKind,
} from './HomeMediaShelf';
import { HomeCreatorsShelf, type SuggestedCreator } from './HomeCreatorsShelf';
import { Avatar, Card, PostSkeleton, WatchVideoIcon } from './ui/Primitives';
import { PullToRefresh } from './ui/PullToRefresh';

function MobileBand() {
  return <div className="h-[2px] w-full bg-[var(--fb-divider-band)] sm:hidden" aria-hidden="true" />;
}

function createRefreshSeed(): string {
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 9)}`;
}

export function FeedView({ mode }: { mode: 'home' | 'saved' | 'memories' | 'video' }) {
  const user = useAppStore((s) => s.user);
  const navigate = useAppStore((s) => s.navigate);
  const openAuthModal = useAppStore((s) => s.openAuthModal);
  const pushToast = useAppStore((s) => s.pushToast);
  const pendingPostId = useAppStore((s) => s.pendingPostId);
  const clearPendingPost = useAppStore((s) => s.clearPendingPost);
  const homeTapNonce = useAppStore((s) => s.homeTapNonce);
  const filter = useAppStore((s) => s.homeFeedFilter);
  const setFilter = useAppStore((s) => s.setHomeFeedFilter);
  const queryClient = useQueryClient();
  const isSmUp = useMediaQuery('(min-width: 640px)');

  const [selectedTag, setSelectedTag] = useState<string>('');
  const [selectedCreatorId, setSelectedCreatorId] = useState<number | null>(null);
  const [limit, setLimit] = useState(15);
  const [refreshSeed, setRefreshSeed] = useState<string>(() => createRefreshSeed());
  const [homeRefreshing, setHomeRefreshing] = useState(false);
  const [feedBarFaded, setFeedBarFaded] = useState(false);
  const [hiddenShelves, setHiddenShelves] = useState<Set<string>>(() => new Set());
  const [dismissedShelfBanners, setDismissedShelfBanners] = useState<Set<string>>(() => new Set());
  const [dismissedMediaIds, setDismissedMediaIds] = useState<Set<number>>(() => new Set());
  const [dismissedCreatorIds, setDismissedCreatorIds] = useState<Set<number>>(() => new Set());
  const [savedOverrides, setSavedOverrides] = useState<Record<number, boolean>>({});
  const [shelfMenuTarget, setShelfMenuTarget] = useState<{ post: PostItem; kind: HomeMediaKind } | null>(null);
  const [nativeUrlInput, setNativeUrlInput] = useState<string>(() =>
    isNativeMobileApp() ? getConfiguredApiBaseUrl() : ''
  );
  const [nativeUrlError, setNativeUrlError] = useState<string | null>(null);

  const showInlineMediaShelves = mode === 'home' && filter === 'for_you' && !selectedTag;

  const loadMoreRef = useRef<HTMLDivElement | null>(null);
  const lastHomeTapRef = useRef(homeTapNonce);
  const lastScrollYRef = useRef(0);
  const isFetchingMoreRef = useRef(false);

  const effectiveFilter =
    mode === 'saved'
      ? 'saved'
      : mode === 'memories'
        ? 'memories'
        : mode === 'video'
          ? 'videos'
          : filter;

  const isRankedFeed = effectiveFilter === 'for_you' || effectiveFilter === 'videos';

  const { data, isLoading, isFetching, isError, error, refetch } = useQuery({
    queryKey: isRankedFeed
      ? ['feed', effectiveFilter, selectedTag, limit, refreshSeed]
      : ['feed', effectiveFilter, selectedTag, limit],
    queryFn: () =>
      apiFetch<{
        posts: PostItem[];
        hasMore: boolean;
        itemScores?: Record<number, number>;
        followingCreators?: Array<{
          id: number;
          username: string;
          fullName: string;
          avatarUrl: string;
          isOnline?: boolean;
        }>;
      }>(
        `/api/posts/feed?filter=${encodeURIComponent(effectiveFilter)}&limit=${limit}${
          selectedTag ? `&tag=${encodeURIComponent(selectedTag)}` : ''
        }${isRankedFeed ? `&seed=${encodeURIComponent(refreshSeed)}` : ''}`
      ),
    placeholderData: keepPreviousData,
  });

  const shelfMediaQuery = useQuery({
    queryKey: [...VIDEOS_FEED_QUERY_KEY, refreshSeed],
    queryFn: () => fetchVideosFeed<PostItem>(refreshSeed),
    enabled: showInlineMediaShelves,
    placeholderData: keepPreviousData,
    retry: 1,
    retryDelay: 800,
  });

  const creatorSuggestionsQuery = useQuery({
    queryKey: ['creator-suggestions', user?.id ?? 'guest', refreshSeed],
    queryFn: () =>
      apiFetch<{ suggestions: SuggestedCreator[]; shelfScore?: number }>(
        `/api/users/suggestions?seed=${encodeURIComponent(refreshSeed)}`
      ),
    enabled: showInlineMediaShelves,
    placeholderData: keepPreviousData,
  });

  useEffect(() => {
    if (mode !== 'home') return;
    return warmReelsViewIdle();
  }, [mode]);

  const trendingTagsQuery = useQuery({
    queryKey: ['trending-hashtags'],
    queryFn: () =>
      apiFetch<{ hashtags: Array<{ tag: string; count: number }> }>('/api/hashtags/trending'),
    enabled: mode === 'home',
  });

  // Only fetch contacts strip on sm+ For you viewports where the room strip is displayed
  const friendsQuery = useQuery({
    queryKey: ['friends'],
    queryFn: () =>
      apiFetch<{
        friends: Array<{
          id: number;
          username: string;
          fullName: string;
          avatarUrl: string;
          isOnline: boolean;
        }>;
      }>('/api/friends'),
    enabled: Boolean(user && mode === 'home' && filter === 'for_you' && isSmUp),
  });

  const openChatMutation = useMutation({
    mutationFn: (participantId: number) =>
      apiFetch<{ conversationId: number }>('/api/conversations', {
        method: 'POST',
        body: JSON.stringify({ participantIds: [participantId] }),
      }),
    onSuccess: (d) => navigate('messages', { conversationId: d.conversationId }),
  });

  const toggleShelfSaveMutation = useMutation({
    mutationFn: (postId: number) =>
      apiFetch<{ isSaved: boolean }>(`/api/posts/${postId}/save`, { method: 'POST' }),
    onSuccess: (res, postId) => {
      setSavedOverrides((prev) => ({ ...prev, [postId]: res.isSaved }));
      patchPostInCaches(queryClient, postId, (p) => ({ ...p, isSaved: res.isSaved }));
    },
    onError: (_err, postId) => {
      setSavedOverrides((prev) => {
        const next = { ...prev };
        delete next[postId];
        return next;
      });
      pushToast({
        title: 'Could not update saved state',
        body: 'Please try again in a moment.',
        navTarget: 'home',
      });
    },
  });

  const handleToggleShelfSave = useCallback(
    (post: PostItem) => {
      if (!user) {
        setShelfMenuTarget(null);
        openAuthModal('Sign in to save posts');
        return;
      }
      const currentSaved = savedOverrides[post.id] ?? post.isSaved;
      setSavedOverrides((prev) => ({ ...prev, [post.id]: !currentSaved }));
      toggleShelfSaveMutation.mutate(post.id);
    },
    [user, openAuthModal, savedOverrides, toggleShelfSaveMutation]
  );

  const handleOpenShelfItem = useCallback(
    (post: PostItem, kind: HomeMediaKind) => {
      navigate(kind === 'reel' ? 'reels' : 'video', {
        watchPostId: post.id,
        watchFormat: kind,
      });
    },
    [navigate]
  );

  const handleSeeAllShelf = useCallback(
    (kind: HomeMediaKind) => {
      navigate(kind === 'reel' ? 'reels' : 'video');
    },
    [navigate]
  );

  const handleHideShelf = useCallback((shelfId: string) => {
    setHiddenShelves((prev) => {
      const next = new Set(prev);
      next.add(shelfId);
      return next;
    });
  }, []);

  const handleUndoHideShelf = useCallback((shelfId: string) => {
    setHiddenShelves((prev) => {
      const next = new Set(prev);
      next.delete(shelfId);
      return next;
    });
    setDismissedShelfBanners((prev) => {
      const next = new Set(prev);
      next.delete(shelfId);
      return next;
    });
  }, []);

  const handleDismissHiddenBanner = useCallback((shelfId: string) => {
    setDismissedShelfBanners((prev) => {
      const next = new Set(prev);
      next.add(shelfId);
      return next;
    });
  }, []);

  const handleNotInterestedMedia = useCallback((postId: number) => {
    setDismissedMediaIds((prev) => {
      const next = new Set(prev);
      next.add(postId);
      return next;
    });
  }, []);

  const handleDismissCreator = useCallback((creatorId: number) => {
    setDismissedCreatorIds((prev) => {
      const next = new Set(prev);
      next.add(creatorId);
      return next;
    });
  }, []);

  const handleRefresh = useCallback(async () => {
    const refreshLimit = 15;
    const nextSeed = createRefreshSeed();
    setRefreshSeed(nextSeed);
    if (mode === 'home') {
      setHiddenShelves(new Set());
      setDismissedShelfBanners(new Set());
      setDismissedMediaIds(new Set());
      setDismissedCreatorIds(new Set());
    }
    if (limit !== refreshLimit) {
      setLimit(refreshLimit);
    }

    if (mode === 'home') {
      void queryClient.invalidateQueries({ queryKey: ['stories'] });
      void trendingTagsQuery.refetch({ cancelRefetch: true });
    }

    await queryClient.cancelQueries({ queryKey: ['feed', effectiveFilter, selectedTag] });
    try {
      const fresh = await apiFetch<{
        posts: PostItem[];
        hasMore: boolean;
        itemScores?: Record<number, number>;
      }>(
        `/api/posts/feed?filter=${encodeURIComponent(effectiveFilter)}&limit=${refreshLimit}${
          selectedTag ? `&tag=${encodeURIComponent(selectedTag)}` : ''
        }${isRankedFeed ? `&seed=${encodeURIComponent(nextSeed)}` : ''}`
      );
      queryClient.setQueryData(
        isRankedFeed
          ? ['feed', effectiveFilter, selectedTag, refreshLimit, nextSeed]
          : ['feed', effectiveFilter, selectedTag, refreshLimit],
        fresh
      );
    } catch {
      await refetch({ cancelRefetch: true });
    }
  }, [
    mode,
    limit,
    effectiveFilter,
    selectedTag,
    isRankedFeed,
    queryClient,
    trendingTagsQuery,
    refetch,
  ]);

  // Tap already-active Home tab to scroll to top and immediately fetch fresh posts
  useEffect(() => {
    if (mode !== 'home') return;
    if (homeTapNonce === lastHomeTapRef.current) return;
    lastHomeTapRef.current = homeTapNonce;

    if (window.scrollY > 40) {
      window.scrollTo({ top: 0, behavior: 'smooth' });
    }

    let cancelled = false;
    setHomeRefreshing(true);
    handleRefresh().finally(() => {
      if (!cancelled) setHomeRefreshing(false);
    });
    return () => {
      cancelled = true;
    };
  }, [homeTapNonce, mode, handleRefresh]);

  // Smooth 2-second fade out on scroll down and fade back in on scroll up for feed discovery tabs
  useEffect(() => {
    if (mode !== 'home') {
      setFeedBarFaded(false);
      return;
    }

    lastScrollYRef.current = typeof window !== 'undefined' ? window.scrollY : 0;

    const handleScroll = () => {
      const y = Math.max(0, window.scrollY);
      const delta = y - lastScrollYRef.current;

      if (y <= 16) {
        setFeedBarFaded(false);
        lastScrollYRef.current = y;
        return;
      }

      if (delta > 8 && y > 44) {
        setFeedBarFaded(true);
        lastScrollYRef.current = y;
      } else if (delta < -8) {
        setFeedBarFaded(false);
        lastScrollYRef.current = y;
      }
    };

    window.addEventListener('scroll', handleScroll, { passive: true });
    return () => window.removeEventListener('scroll', handleScroll);
  }, [mode]);

  const posts = useMemo(() => data?.posts || [], [data?.posts]);
  const shelfSupplementPosts = shelfMediaQuery.data?.posts || [];
  const hasMore = Boolean(data?.hasMore);
  const friends = friendsQuery.data?.friends || [];
  const cachedTargetPost =
    mode === 'home' && pendingPostId ? posts.find((p) => p.id === pendingPostId) : undefined;

  const followedCreatorsList = useMemo(() => {
    const map = new Map<
      number,
      { id: number; username: string; fullName: string; avatarUrl: string; isOnline?: boolean }
    >();
    for (const c of data?.followingCreators || []) {
      map.set(c.id, c);
    }
    for (const p of posts) {
      if (p.author && !map.has(p.author.id) && p.author.id !== user?.id) {
        map.set(p.author.id, {
          id: p.author.id,
          username: p.author.username,
          fullName: p.author.fullName,
          avatarUrl: p.author.avatarUrl,
          isOnline: p.author.isOnline,
        });
      }
    }
    return Array.from(map.values());
  }, [data?.followingCreators, posts, user?.id]);

  const selectedCreator = useMemo(
    () =>
      selectedCreatorId !== null
        ? followedCreatorsList.find((c) => c.id === selectedCreatorId) || null
        : null,
    [followedCreatorsList, selectedCreatorId]
  );

  const visibleCreators = useMemo(
    () =>
      (creatorSuggestionsQuery.data?.suggestions || []).filter(
        (c) => !dismissedCreatorIds.has(c.id)
      ),
    [creatorSuggestionsQuery.data?.suggestions, dismissedCreatorIds]
  );

  const homeTimeline = useMemo(() => {
    if (!showInlineMediaShelves) {
      const sourcePosts =
        mode === 'home' && filter === 'following' && selectedCreatorId !== null
          ? posts.filter((p) => p.authorId === selectedCreatorId)
          : posts;
      return sourcePosts.map((post) => ({ type: 'post' as const, key: `post-${post.id}`, post }));
    }

    const regularPosts: PostItem[] = [];
    const reelMap = new Map<number, PostItem>();
    const videoMap = new Map<number, PostItem>();

    for (const post of posts) {
      if (dismissedMediaIds.has(post.id)) continue;
      regularPosts.push(post);
      const kind = getPostMediaKind(post);
      if (kind === 'reel') {
        reelMap.set(post.id, post);
      } else if (kind === 'video') {
        videoMap.set(post.id, post);
      }
    }

    for (const post of shelfSupplementPosts) {
      if (dismissedMediaIds.has(post.id)) continue;
      const kind = getPostMediaKind(post);
      if (kind === 'reel' && !reelMap.has(post.id)) {
        reelMap.set(post.id, post);
      } else if (kind === 'video' && !videoMap.has(post.id)) {
        videoMap.set(post.id, post);
      }
    }

    const creatorsHidden = hiddenShelves.has('creators');
    const creatorsBannerDismissed = dismissedShelfBanners.has('creators');
    const shouldShowCreators =
      (!creatorsHidden && visibleCreators.length > 0) ||
      (creatorsHidden && !creatorsBannerDismissed);

    return buildHomeFeedTimeline({
      regularPosts,
      reelPosts: Array.from(reelMap.values()),
      videoPosts: Array.from(videoMap.values()),
      creatorsShelf: shouldShowCreators
        ? { isHidden: creatorsHidden, score: creatorSuggestionsQuery.data?.shelfScore }
        : null,
      itemScores: data?.itemScores,
      mediaScores: shelfMediaQuery.data?.itemScores,
      hiddenShelves,
      dismissedShelfBanners,
      refreshSeed,
      viewerId: user?.id ?? null,
    });
  }, [
    showInlineMediaShelves,
    mode,
    filter,
    selectedCreatorId,
    posts,
    shelfSupplementPosts,
    dismissedMediaIds,
    hiddenShelves,
    dismissedShelfBanners,
    visibleCreators.length,
    creatorSuggestionsQuery.data?.shelfScore,
    data?.itemScores,
    shelfMediaQuery.data?.itemScores,
    refreshSeed,
    user?.id,
  ]);

  useEffect(() => {
    isFetchingMoreRef.current = isFetching;
  }, [isFetching]);

  // Automatically prefetch the next batch slightly before scrolling to the bottom
  useEffect(() => {
    const sentinel = loadMoreRef.current;
    if (!sentinel || !hasMore || isError) return;
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries[0]?.isIntersecting && !isFetchingMoreRef.current) {
          isFetchingMoreRef.current = true;
          setLimit((l) => l + 15);
        }
      },
      { rootMargin: '420px 0px' }
    );
    observer.observe(sentinel);
    return () => observer.disconnect();
  }, [hasMore, isError, posts.length]);

  const deepPostQuery = useQuery({
    queryKey: ['post', pendingPostId],
    queryFn: () => apiFetch<{ post: PostItem }>(`/api/posts/${pendingPostId}`),
    enabled: Boolean(mode === 'home' && pendingPostId && !cachedTargetPost),
  });

  const deepPost = cachedTargetPost || deepPostQuery.data?.post || null;

  const content = (
    <div className="sm:space-y-2.5">
      {mode === 'home' && (
        <>
          {/* 0. Scrollable "For you · Trending · Following" bar above Stories with smooth 2s scroll fade */}
          <div
            aria-hidden={feedBarFaded}
            className={`feed-tabs-fade sticky top-[calc(var(--mobile-header-h)+env(safe-area-inset-top,0px))] z-30 border-b border-[var(--fb-border)] bg-[var(--fb-surface)]/95 backdrop-blur-md md:top-14 sm:rounded-xl sm:border sm:fb-card-shadow ${
              feedBarFaded
                ? 'pointer-events-none -translate-y-2 opacity-0'
                : 'translate-y-0 opacity-100'
            }`}
          >
            <nav
              aria-label="Feed feeds"
              className="flex items-center gap-1 overflow-x-auto px-2 no-scrollbar sm:px-3"
            >
              {(
                [
                  ['for_you', 'For you'],
                  ['trending', 'Trending'],
                  ['following', 'Following'],
                ] as const
              ).map(([key, label]) => {
                const isActive = filter === key;
                return (
                  <button
                    key={key}
                    type="button"
                    aria-current={isActive ? 'page' : undefined}
                    onClick={() => {
                      setFilter(key);
                      setSelectedCreatorId(null);
                      setLimit(15);
                      setFeedBarFaded(false);
                    }}
                    className={`relative flex min-h-[44px] flex-1 shrink-0 items-center justify-center whitespace-nowrap px-4 text-[length:var(--apk-post-author-sm-size)] tracking-[-0.01em] transition-colors active:opacity-75 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--fb-blue)] sm:min-h-[42px] ${
                      isActive
                        ? 'font-bold text-[var(--fb-blue)]'
                        : 'font-semibold text-[var(--fb-ink-muted)] hover:text-[var(--fb-ink)]'
                    }`}
                  >
                    <span>{label}</span>
                    {isActive && (
                      <span
                        aria-hidden="true"
                        className="absolute bottom-0 left-4 right-4 h-[2.5px] rounded-full bg-[var(--fb-blue)]"
                      />
                    )}
                  </button>
                );
              })}
            </nav>
          </div>

          {/* 1. Stories Bar — Strictly ONLY on For you tab */}
          {filter === 'for_you' && (
            <>
              <StoriesStrip />
              <div className="h-[2px] w-full bg-[var(--fb-divider-band)] sm:hidden" aria-hidden="true" />
            </>
          )}

          {/* TRENDING UNIQUE UI: Ranked Velocity Header & Clickable Topic Bar */}
          {filter === 'trending' && (
            <>
              <div className="border-b border-[var(--fb-border)] bg-[var(--fb-surface)] px-3.5 py-3 sm:rounded-xl sm:border sm:fb-card-shadow">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-[#FF5A1F]/12 text-[#FF5A1F]">
                      <Flame className="h-4.5 w-4.5 fill-current" />
                    </span>
                    <div>
                      <h2 className="text-[1rem] font-bold tracking-[-0.015em] text-[var(--fb-ink)]">
                        Trending right now
                      </h2>
                      <p className="text-[0.75rem] text-[var(--fb-ink-muted)]">
                        Ranked by live engagement velocity &amp; discussion
                      </p>
                    </div>
                  </div>
                  {selectedTag && (
                    <button
                      type="button"
                      onClick={() => {
                        setSelectedTag('');
                        setLimit(15);
                      }}
                      className="inline-flex shrink-0 items-center gap-1 rounded-full bg-[var(--fb-blue)] px-2.5 py-1 text-[0.75rem] font-semibold text-white transition-transform active:scale-95"
                    >
                      <span>{normalizeHashtag(selectedTag)}</span>
                      <X className="h-3 w-3" />
                    </button>
                  )}
                </div>

                {(trendingTagsQuery.data?.hashtags || []).length > 0 && (
                  <div className="mt-2.5 flex items-center gap-1.5 overflow-x-auto no-scrollbar">
                    {(trendingTagsQuery.data?.hashtags || []).map((h) => {
                      const active = selectedTag === h.tag;
                      return (
                        <button
                          key={h.tag}
                          type="button"
                          onClick={() => {
                            setSelectedTag(active ? '' : h.tag);
                            setLimit(15);
                          }}
                          className={`inline-flex shrink-0 items-center gap-1.5 rounded-full px-3 py-1 text-[0.8125rem] font-semibold transition-[background-color,color,transform] duration-150 active:scale-95 ${
                            active
                              ? 'bg-[var(--fb-blue)] text-white'
                              : 'border border-[var(--fb-border)] bg-[var(--fb-surface-alt)] text-[#0866FF] hover:border-[var(--fb-blue)]/40 hover:bg-[var(--fb-blue-soft)] dark:text-[#5AA7FF]'
                          }`}
                        >
                          <span>{normalizeHashtag(h.tag)}</span>
                          <span
                            className={`text-[0.75rem] font-mono-tabular ${
                              active ? 'text-white/85' : 'text-[var(--fb-ink-muted)]'
                            }`}
                          >
                            {h.count}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>
              <MobileBand />
            </>
          )}

          {/* FOLLOWING UNIQUE UI: Clean Chronological Stream with Followed Creator Avatar Strip */}
          {filter === 'following' && (
            <>
              <div className="border-b border-[var(--fb-border)] bg-[var(--fb-surface)] px-3.5 py-3 sm:rounded-xl sm:border sm:fb-card-shadow">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2 min-w-0">
                    <Clock className="h-4 w-4 shrink-0 text-[var(--fb-blue)]" />
                    <span className="truncate text-[0.875rem] font-bold tracking-[-0.01em] text-[var(--fb-ink)]">
                      {selectedCreator
                        ? `${selectedCreator.fullName}'s latest posts`
                        : 'Following · Latest chronological'}
                    </span>
                  </div>
                  {selectedCreator && (
                    <div className="flex shrink-0 items-center gap-2">
                      <button
                        type="button"
                        onClick={() => navigate('profile', { username: selectedCreator.username })}
                        className="text-[0.8125rem] font-semibold text-[var(--fb-blue)] hover:underline"
                      >
                        View profile
                      </button>
                      <button
                        type="button"
                        onClick={() => setSelectedCreatorId(null)}
                        className="rounded-full bg-[var(--fb-surface-alt)] px-2.5 py-0.5 text-[0.75rem] font-semibold text-[var(--fb-ink-muted)] hover:text-[var(--fb-ink)]"
                      >
                        All
                      </button>
                    </div>
                  )}
                </div>

                {followedCreatorsList.length > 0 && (
                  <div className="mt-2.5 flex items-center gap-3 overflow-x-auto pb-0.5 no-scrollbar">
                    <button
                      type="button"
                      onClick={() => setSelectedCreatorId(null)}
                      className="flex shrink-0 flex-col items-center gap-1"
                    >
                      <span
                        className={`flex h-11 w-11 items-center justify-center rounded-full border transition-colors ${
                          selectedCreatorId === null
                            ? 'border-[var(--fb-blue)] bg-[var(--fb-blue-soft)] text-[var(--fb-blue)]'
                            : 'border-[var(--fb-border)] bg-[var(--fb-surface-alt)] text-[var(--fb-ink-muted)] hover:text-[var(--fb-ink)]'
                        }`}
                      >
                        <Users className="h-5 w-5" />
                      </span>
                      <span
                        className={`max-w-[54px] truncate text-[0.75rem] font-semibold ${
                          selectedCreatorId === null
                            ? 'text-[var(--fb-blue)]'
                            : 'text-[var(--fb-ink-muted)]'
                        }`}
                      >
                        All
                      </span>
                    </button>

                    {followedCreatorsList.map((creator) => {
                      const active = selectedCreatorId === creator.id;
                      const firstLabel = creator.fullName.split(' ')[0] || creator.username;
                      return (
                        <button
                          key={creator.id}
                          type="button"
                          onClick={() =>
                            setSelectedCreatorId((prev) => (prev === creator.id ? null : creator.id))
                          }
                          title={`${creator.fullName} (@${creator.username})`}
                          className="flex shrink-0 flex-col items-center gap-1 transition-transform active:scale-95"
                        >
                          <span
                            className={`rounded-full p-[2px] transition-colors ${
                              active
                                ? 'ring-2 ring-[var(--fb-blue)]'
                                : 'ring-1 ring-[var(--fb-border)]'
                            }`}
                          >
                            <Avatar
                              src={creator.avatarUrl}
                              name={creator.fullName}
                              size="md"
                              isOnline={creator.isOnline}
                            />
                          </span>
                          <span
                            className={`max-w-[56px] truncate text-[0.75rem] font-semibold ${
                              active ? 'text-[var(--fb-blue)]' : 'text-[var(--fb-ink-muted)]'
                            }`}
                          >
                            {firstLabel}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>
              <MobileBand />
            </>
          )}

          {/* 2. Create Room & Active Contacts strip (desktop/tablet For you only) */}
          {filter === 'for_you' && user && friends.length > 0 && (
            <Card className="hidden sm:block px-4 py-3">
              <div className="flex items-center gap-3 overflow-x-auto no-scrollbar">
                <button
                  type="button"
                  onClick={() => navigate('messages')}
                  className="inline-flex h-10 shrink-0 items-center gap-2 rounded-full border border-[var(--fb-border)] bg-[var(--fb-surface)] px-3.5 text-[0.8125rem] font-semibold text-[var(--fb-blue)] transition-colors hover:bg-[var(--fb-surface-alt)]"
                >
                  <WatchVideoIcon className="h-5 w-5 text-[#A033FF]" />
                  <span className="leading-tight whitespace-nowrap">Create room</span>
                </button>

                {friends.map((f) => (
                  <button
                    key={f.id}
                    type="button"
                    title={`Message ${f.fullName}`}
                    onClick={() => openChatMutation.mutate(f.id)}
                    className="shrink-0 transition-transform active:scale-95"
                  >
                    <Avatar
                      src={f.avatarUrl}
                      name={f.fullName}
                      size="md"
                      isOnline={f.isOnline}
                    />
                  </button>
                ))}
              </div>
            </Card>
          )}

          {/* 5. For you Hashtags Bar (shown on For you when real hashtags exist in posts) */}
          {filter === 'for_you' && (trendingTagsQuery.data?.hashtags || []).length > 0 && (
            <div className="flex items-center gap-1.5 overflow-x-auto bg-[var(--fb-surface)] px-3 py-2 no-scrollbar sm:rounded-xl sm:fb-card-shadow">
              <span className="inline-flex shrink-0 items-center gap-1 text-[0.75rem] font-semibold text-[var(--fb-ink-muted)]">
                <Hash className="h-3.5 w-3.5 text-[var(--fb-blue)]" />
                <span>Topics</span>
              </span>
              {selectedTag && (
                <button
                  type="button"
                  onClick={() => {
                    setSelectedTag('');
                    setLimit(15);
                  }}
                  className="inline-flex shrink-0 items-center gap-1 rounded-full bg-[var(--fb-blue)] px-2.5 py-1 text-[0.75rem] font-semibold text-white transition-transform active:scale-95"
                >
                  <span>{normalizeHashtag(selectedTag)}</span>
                  <X className="h-3 w-3" />
                </button>
              )}
              {(trendingTagsQuery.data?.hashtags || [])
                .filter((h) => h.tag !== selectedTag)
                .map((h) => (
                  <button
                    key={h.tag}
                    type="button"
                    onClick={() => {
                      setSelectedTag(h.tag);
                      setLimit(15);
                    }}
                    className="shrink-0 rounded-full bg-[var(--fb-surface-alt)] px-2.5 py-1 text-[0.75rem] font-semibold text-[var(--fb-blue)] transition-[background-color,transform] duration-150 active:scale-95 hover:bg-[var(--fb-button)]"
                  >
                    {normalizeHashtag(h.tag)}
                  </button>
                ))}
            </div>
          )}
        </>
      )}

      {mode !== 'home' && (
        <>
          <Card flushMobile className="px-4 py-3.5">
            <h1 className="text-[1.25rem] font-bold tracking-[-0.02em] text-[var(--fb-ink)]">
              {mode === 'saved'
                ? 'Saved'
                : mode === 'memories'
                  ? 'Memories'
                  : 'Reels & Video'}
            </h1>
            <p className="mt-0.5 text-[0.875rem] text-[var(--fb-ink-muted)]">
              {mode === 'saved'
                ? 'Posts you bookmarked for later.'
                : mode === 'memories'
                  ? 'Your previous posts from earlier days.'
                  : 'Videos shared across the community.'}
            </p>
          </Card>
          <MobileBand />
        </>
      )}

      {isLoading && posts.length === 0 ? (
        <div className="divide-y-[6px] divide-[var(--fb-divider-band)] sm:divide-y-0 sm:space-y-4">
          <PostSkeleton />
          <PostSkeleton />
        </div>
      ) : isError && posts.length === 0 ? (
        <Card flushMobile className="p-6 text-center">
          <p className="text-sm font-medium text-[var(--fb-ink)]">
            Unable to load posts right now.
          </p>
          {isNativeMobileApp() ? (
            <div className="mx-auto mt-3 max-w-sm space-y-2.5 text-left">
              <p className="text-center text-xs text-[var(--fb-ink-muted)]">
                {(error as Error)?.message ||
                  'Make sure your backend server is running and reachable from this device.'}
              </p>
              <div className="rounded-lg border border-[var(--fb-border)] bg-[var(--fb-surface-alt)] p-3">
                <label className="block text-[0.75rem] font-semibold uppercase tracking-wide text-[var(--fb-ink-muted)]">
                  Backend Server URL
                </label>
                <input
                  type="url"
                  value={nativeUrlInput}
                  onChange={(e) => {
                    setNativeUrlInput(e.target.value);
                    setNativeUrlError(null);
                  }}
                  placeholder="https://your-backend.com or http://10.0.2.2:3000"
                  className="mt-1.5 w-full rounded-md border border-[var(--fb-border)] bg-[var(--fb-surface)] px-3 py-2 text-xs text-[var(--fb-ink)] outline-none focus:border-[var(--fb-blue)]"
                />
                {nativeUrlError && (
                  <p className="mt-1 text-[0.75rem] text-[#E41E3F]">{nativeUrlError}</p>
                )}
                <div className="mt-2.5 flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      const clean = normalizeApiBaseUrl(nativeUrlInput);
                      if (!clean) {
                        setNativeUrlError('Enter a valid http:// or https:// backend URL.');
                        return;
                      }
                      saveNativeApiBaseUrlOverride(clean);
                      setNativeUrlInput(clean);
                      void queryClient.invalidateQueries();
                      void refetch();
                    }}
                    className="flex-1 rounded-md bg-[var(--fb-blue)] px-3 py-2 text-xs font-semibold text-white hover:bg-[var(--fb-blue-hover)]"
                  >
                    Save &amp; Retry
                  </button>
                  {loadNativeApiBaseUrlOverride() && (
                    <button
                      type="button"
                      onClick={() => {
                        saveNativeApiBaseUrlOverride(null);
                        setNativeUrlInput(getConfiguredApiBaseUrl());
                        void queryClient.invalidateQueries();
                        void refetch();
                      }}
                      className="rounded-md border border-[var(--fb-border)] px-3 py-2 text-xs font-medium text-[var(--fb-ink-muted)]"
                    >
                      Reset
                    </button>
                  )}
                </div>
              </div>
            </div>
          ) : (
            <button
              type="button"
              onClick={() => refetch()}
              className="mt-3 rounded-md bg-[var(--fb-blue)] px-4 py-2 text-sm font-semibold text-white hover:bg-[var(--fb-blue-hover)]"
            >
              Try again
            </button>
          )}
        </Card>
      ) : homeTimeline.length === 0 ? (
        <Card flushMobile className="p-8 text-center">
          <h3 className="text-[1rem] font-bold text-[var(--fb-ink)]">
            {mode === 'home' && filter === 'following' && selectedCreator
              ? `No posts from ${selectedCreator.fullName} yet`
              : mode === 'home' && filter === 'following'
                ? 'Nothing in Following yet'
                : mode === 'home' && filter === 'trending'
                  ? 'No trending posts yet'
                  : 'No posts yet'}
          </h3>
          <p className="mt-1 text-[0.875rem] text-[var(--fb-ink-muted)]">
            {mode === 'home' && filter === 'following' && selectedCreator
              ? 'Try another creator from the strip above or view all following updates.'
              : mode === 'home' && filter === 'following'
                ? user
                  ? 'Follow creators or add friends to see their latest posts here.'
                  : 'Sign in and follow creators to see their posts here.'
                : mode === 'home' && filter === 'trending'
                  ? 'Popular posts with reactions and active discussions will appear here.'
                  : mode === 'home' && user
                    ? 'Share your first update above or follow creators to see their posts here.'
                    : 'Posts matching this view will appear here once shared.'}
          </p>
          {mode === 'home' && filter === 'following' && selectedCreator && (
            <button
              type="button"
              onClick={() => setSelectedCreatorId(null)}
              className="mt-4 rounded-lg bg-[var(--fb-blue)] px-4 py-2 text-[0.875rem] font-semibold text-white hover:bg-[var(--fb-blue-hover)]"
            >
              Show all following
            </button>
          )}
        </Card>
      ) : (
        <div className="sm:space-y-2.5">
          {homeTimeline.map((entry, idx) => (
            <React.Fragment key={entry.key}>
              {entry.type === 'post' ? (
                <PostCard
                  post={entry.post}
                  trendingRank={mode === 'home' && filter === 'trending' ? idx + 1 : undefined}
                />
              ) : entry.type === 'creators' ? (
                <HomeCreatorsShelf
                  creators={visibleCreators}
                  isHidden={entry.isHidden}
                  onDismissCreator={handleDismissCreator}
                  onHideShelf={() => handleHideShelf('creators')}
                  onUndoHideShelf={() => handleUndoHideShelf('creators')}
                  onDismissHiddenBanner={() => handleDismissHiddenBanner('creators')}
                  onOpenProfile={(username) => navigate('profile', { username })}
                  onSeeAll={() => navigate('search', { searchQuery: '' })}
                />
              ) : (
                <HomeMediaShelf
                  shelfId={entry.id}
                  kind={entry.kind}
                  items={entry.items}
                  isHidden={entry.isHidden}
                  onOpenItem={handleOpenShelfItem}
                  onSeeAll={handleSeeAllShelf}
                  onHideShelf={handleHideShelf}
                  onUndoHideShelf={handleUndoHideShelf}
                  onDismissHiddenBanner={handleDismissHiddenBanner}
                  onOpenAuthor={(username) => navigate('profile', { username })}
                  onOpenCardMenu={(post, kind) => setShelfMenuTarget({ post, kind })}
                />
              )}
              {idx < homeTimeline.length - 1 && <MobileBand />}
            </React.Fragment>
          ))}

          {hasMore && (
            <div ref={loadMoreRef} className="flex items-center justify-center py-5">
              {isError ? (
                <button
                  type="button"
                  onClick={() => refetch()}
                  className="rounded-full bg-white px-4 py-2 text-[0.875rem] font-semibold text-[#0866FF] fb-card-shadow active:scale-95 dark:bg-[#242526] dark:text-[#5AA7FF]"
                >
                  Tap to load more
                </button>
              ) : (
                <Loader2
                  className={`h-5 w-5 text-[#0866FF] dark:text-[#5AA7FF] ${
                    isFetching ? 'animate-spin opacity-100' : 'opacity-40'
                  }`}
                  aria-label="Loading more posts"
                />
              )}
            </div>
          )}
        </div>
      )}

      {mode === 'home' && pendingPostId && deepPost && (
        <PostCard
          key={`notif-post-${deepPost.id}`}
          post={deepPost}
          initialDetailOpen
          modalOnly
          onDetailClose={clearPendingPost}
        />
      )}

      {mode === 'home' && pendingPostId && !deepPost && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/65 p-4"
          onMouseDown={(e) => {
            if (e.target === e.currentTarget) clearPendingPost();
          }}
        >
          <div className="w-full max-w-sm rounded-xl bg-white p-6 text-center shadow-2xl dark:bg-[#242526]">
            {deepPostQuery.isError ? (
              <>
                <p className="text-[0.9375rem] font-semibold text-[#050505] dark:text-[#E4E6EB]">
                  Post unavailable
                </p>
                <p className="mt-1 text-[0.8125rem] text-[#65676B] dark:text-[#B0B3B8]">
                  This post may have been deleted or its privacy changed.
                </p>
                <button
                  type="button"
                  onClick={clearPendingPost}
                  className="mt-4 rounded-lg bg-[#0866FF] px-4 py-2 text-[0.8125rem] font-semibold text-white hover:bg-[#075CE6]"
                >
                  Close
                </button>
              </>
            ) : (
              <p className="text-[0.875rem] font-medium text-[#65676B] dark:text-[#B0B3B8]">
                Opening post...
              </p>
            )}
          </div>
        </div>
      )}
      <HomeMediaActionSheet
        target={shelfMenuTarget}
        isSaved={
          shelfMenuTarget
            ? (savedOverrides[shelfMenuTarget.post.id] ?? shelfMenuTarget.post.isSaved)
            : false
        }
        saving={toggleShelfSaveMutation.isPending}
        onClose={() => setShelfMenuTarget(null)}
        onWatch={handleOpenShelfItem}
        onToggleSave={handleToggleShelfSave}
        onOpenAuthor={(username) => navigate('profile', { username })}
        onNotInterested={handleNotInterestedMedia}
      />
    </div>
  );

  if (mode === 'home') {
    return (
      <PullToRefresh onRefresh={handleRefresh} externalRefreshing={homeRefreshing}>
        {content}
      </PullToRefresh>
    );
  }

  return content;
}
