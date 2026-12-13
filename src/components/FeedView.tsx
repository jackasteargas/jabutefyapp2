import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Hash, Loader2, X } from 'lucide-react';
import { apiFetch } from '../lib/api';
import {
  VIDEOS_FEED_QUERY_KEY,
  fetchVideosFeed,
  normalizeHashtag,
  warmReelsViewIdle,
} from '../lib/routePrefetch';
import { useMediaQuery } from '../hooks/useMediaQuery';
import { useAppStore } from '../store/useAppStore';
import { StoriesStrip } from './StoriesStrip';
import { PostComposer } from './PostComposer';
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

export function FeedView({ mode }: { mode: 'home' | 'saved' | 'memories' | 'video' }) {
  const user = useAppStore((s) => s.user);
  const navigate = useAppStore((s) => s.navigate);
  const openAuthModal = useAppStore((s) => s.openAuthModal);
  const pushToast = useAppStore((s) => s.pushToast);
  const pendingPostId = useAppStore((s) => s.pendingPostId);
  const clearPendingPost = useAppStore((s) => s.clearPendingPost);
  const homeTapNonce = useAppStore((s) => s.homeTapNonce);
  const queryClient = useQueryClient();
  const isSmUp = useMediaQuery('(min-width: 640px)');

  const [filter, setFilter] = useState<'home' | 'friends' | 'recent' | 'suggested'>('home');
  const [selectedTag, setSelectedTag] = useState<string>('');
  const [limit, setLimit] = useState(15);
  const [homeRefreshing, setHomeRefreshing] = useState(false);
  const [hiddenShelves, setHiddenShelves] = useState<Set<string>>(() => new Set());
  const [dismissedShelfBanners, setDismissedShelfBanners] = useState<Set<string>>(() => new Set());
  const [dismissedMediaIds, setDismissedMediaIds] = useState<Set<number>>(() => new Set());
  const [dismissedCreatorIds, setDismissedCreatorIds] = useState<Set<number>>(() => new Set());
  const [savedOverrides, setSavedOverrides] = useState<Record<number, boolean>>({});
  const [shelfMenuTarget, setShelfMenuTarget] = useState<{ post: PostItem; kind: HomeMediaKind } | null>(null);

  const showInlineMediaShelves = mode === 'home' && filter === 'home' && !selectedTag;

  const loadMoreRef = useRef<HTMLDivElement | null>(null);
  const lastHomeTapRef = useRef(homeTapNonce);
  const isFetchingMoreRef = useRef(false);

  const effectiveFilter =
    mode === 'saved'
      ? 'saved'
      : mode === 'memories'
        ? 'memories'
        : mode === 'video'
          ? 'videos'
          : filter;

  const { data, isLoading, isFetching, isError, refetch } = useQuery({
    queryKey: ['feed', effectiveFilter, selectedTag, limit],
    queryFn: () =>
      apiFetch<{ posts: PostItem[]; hasMore: boolean }>(
        `/api/posts/feed?filter=${encodeURIComponent(effectiveFilter)}&limit=${limit}${
          selectedTag ? `&tag=${encodeURIComponent(selectedTag)}` : ''
        }`
      ),
    placeholderData: keepPreviousData,
  });

  const shelfMediaQuery = useQuery({
    queryKey: VIDEOS_FEED_QUERY_KEY,
    queryFn: () => fetchVideosFeed<PostItem>(),
    enabled: showInlineMediaShelves,
    placeholderData: keepPreviousData,
    retry: 1,
    retryDelay: 800,
  });

  const creatorSuggestionsQuery = useQuery({
    queryKey: ['creator-suggestions', user?.id ?? 'guest'],
    queryFn: () => apiFetch<{ suggestions: SuggestedCreator[] }>('/api/users/suggestions'),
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

  // Only fetch contacts strip on sm+ viewports where the room strip is displayed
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
    enabled: Boolean(user && mode === 'home' && isSmUp),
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
      queryClient.invalidateQueries({ queryKey: ['feed'] });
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
    if (mode === 'home') {
      setHiddenShelves(new Set());
      setDismissedShelfBanners(new Set());
      setDismissedMediaIds(new Set());
      setDismissedCreatorIds(new Set());
    }
    if (limit !== refreshLimit) {
      setLimit(refreshLimit);
    }

    // Fire secondary shelf/stories/hashtags refreshes non-blocking so feed refresh settles immediately
    if (showInlineMediaShelves) {
      void shelfMediaQuery.refetch({ cancelRefetch: true });
      void creatorSuggestionsQuery.refetch({ cancelRefetch: true });
    }
    if (mode === 'home') {
      void queryClient.invalidateQueries({ queryKey: ['stories'] });
      void trendingTagsQuery.refetch({ cancelRefetch: true });
    }

    await queryClient.cancelQueries({ queryKey: ['feed', effectiveFilter, selectedTag] });
    try {
      const fresh = await apiFetch<{ posts: PostItem[]; hasMore: boolean }>(
        `/api/posts/feed?filter=${encodeURIComponent(effectiveFilter)}&limit=${refreshLimit}${
          selectedTag ? `&tag=${encodeURIComponent(selectedTag)}` : ''
        }`
      );
      queryClient.setQueryData(['feed', effectiveFilter, selectedTag, refreshLimit], fresh);
    } catch {
      await refetch({ cancelRefetch: true });
    }
  }, [
    mode,
    limit,
    effectiveFilter,
    selectedTag,
    showInlineMediaShelves,
    shelfMediaQuery,
    creatorSuggestionsQuery,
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

  const posts = data?.posts || [];
  const shelfSupplementPosts = shelfMediaQuery.data?.posts || [];
  const hasMore = Boolean(data?.hasMore);
  const friends = friendsQuery.data?.friends || [];
  const cachedTargetPost =
    mode === 'home' && pendingPostId ? posts.find((p) => p.id === pendingPostId) : undefined;

  const visibleCreators = useMemo(
    () =>
      (creatorSuggestionsQuery.data?.suggestions || []).filter(
        (c) => !dismissedCreatorIds.has(c.id)
      ),
    [creatorSuggestionsQuery.data?.suggestions, dismissedCreatorIds]
  );

  const homeTimeline = useMemo(() => {
    if (!showInlineMediaShelves) {
      return posts.map((post) => ({ type: 'post' as const, key: `post-${post.id}`, post }));
    }

    const regularPosts: PostItem[] = [];
    const reelMap = new Map<number, PostItem>();
    const videoMap = new Map<number, PostItem>();

    for (const post of posts) {
      const kind = getPostMediaKind(post);
      if (kind === 'reel') {
        if (!dismissedMediaIds.has(post.id)) reelMap.set(post.id, post);
      } else if (kind === 'video') {
        if (!dismissedMediaIds.has(post.id)) videoMap.set(post.id, post);
      } else {
        regularPosts.push(post);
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

    const baseTimeline = buildHomeFeedTimeline({
      regularPosts,
      reelPosts: Array.from(reelMap.values()),
      videoPosts: Array.from(videoMap.values()),
      hiddenShelves,
      dismissedShelfBanners,
    });

    const creatorsHidden = hiddenShelves.has('creators');
    const creatorsBannerDismissed = dismissedShelfBanners.has('creators');
    const shouldShowCreators =
      (!creatorsHidden && visibleCreators.length > 0) ||
      (creatorsHidden && !creatorsBannerDismissed);

    if (!shouldShowCreators) {
      return baseTimeline;
    }

    const creatorsEntry = {
      type: 'creators' as const,
      key: 'shelf-creators',
      isHidden: creatorsHidden,
    };
    const firstPostIdx = baseTimeline.findIndex((item) => item.type === 'post');
    if (firstPostIdx === -1) {
      return [...baseTimeline, creatorsEntry];
    }
    return [
      ...baseTimeline.slice(0, firstPostIdx + 1),
      creatorsEntry,
      ...baseTimeline.slice(firstPostIdx + 1),
    ];
  }, [
    showInlineMediaShelves,
    posts,
    shelfSupplementPosts,
    dismissedMediaIds,
    hiddenShelves,
    dismissedShelfBanners,
    visibleCreators.length,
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
          {/* 1. Composer first */}
          <PostComposer />
          <div className="h-[1px] w-full bg-[var(--fb-divider-band)] sm:hidden" aria-hidden="true" />

          {/* 2. Stories Carousel directly below composer on mobile */}
          <div className="bg-[var(--fb-surface)] px-2 py-2 sm:bg-transparent sm:p-0">
            <StoriesStrip />
          </div>
          <div className="h-[2px] w-full bg-[var(--fb-divider-band)] sm:hidden" aria-hidden="true" />

          {/* 3. Create Room & Active Contacts strip (desktop/tablet only for clean mobile feed) */}
          {user && friends.length > 0 && (
            <Card className="hidden sm:block px-4 py-3">
              <div className="flex items-center gap-3 overflow-x-auto no-scrollbar">
                <button
                  type="button"
                  onClick={() => navigate('messages')}
                  className="inline-flex h-10 shrink-0 items-center gap-2 rounded-full border border-[var(--fb-border)] bg-[var(--fb-surface)] px-3.5 text-[13px] font-semibold text-[var(--fb-blue)] transition-colors hover:bg-[var(--fb-surface-alt)]"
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

          {/* 4. Compact Feed Filter Tabs (desktop & larger screens) */}
          <Card className="hidden sm:flex items-center gap-1 p-1.5">
            {(
              [
                ['home', 'All'],
                ['friends', 'Friends'],
                ['recent', 'Recent'],
                ['suggested', 'Explore'],
              ] as const
            ).map(([key, label]) => (
              <button
                key={key}
                type="button"
                onClick={() => {
                  setFilter(key);
                  setLimit(15);
                }}
                className={`flex-1 rounded-full px-3 py-1.5 text-[13px] font-semibold whitespace-nowrap transition-colors ${
                  filter === key
                    ? 'bg-[var(--fb-blue-soft)] text-[var(--fb-blue)]'
                    : 'text-[var(--fb-ink-muted)] hover:bg-[var(--fb-surface-alt)]'
                }`}
              >
                {label}
              </button>
            ))}
          </Card>

          {/* 5. Trending Hashtags Bar (shown only when real hashtags exist in posts) */}
          {(trendingTagsQuery.data?.hashtags || []).length > 0 && (
            <div className="flex items-center gap-1.5 overflow-x-auto bg-[var(--fb-surface)] px-3 py-2 no-scrollbar sm:rounded-xl sm:fb-card-shadow">
              <span className="inline-flex shrink-0 items-center gap-1 text-[12px] font-semibold text-[var(--fb-ink-muted)]">
                <Hash className="h-3.5 w-3.5 text-[var(--fb-blue)]" />
                <span>Trending</span>
              </span>
              {selectedTag && (
                <button
                  type="button"
                  onClick={() => {
                    setSelectedTag('');
                    setLimit(15);
                  }}
                  className="inline-flex shrink-0 items-center gap-1 rounded-full bg-[var(--fb-blue)] px-2.5 py-1 text-[12px] font-semibold text-white transition-transform active:scale-95"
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
                    className="shrink-0 rounded-full bg-[var(--fb-surface-alt)] px-2.5 py-1 text-[12px] font-semibold text-[var(--fb-blue)] transition-[background-color,transform] duration-150 active:scale-95 hover:bg-[var(--fb-button)]"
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
            <h1 className="text-[20px] font-bold tracking-[-0.02em] text-[var(--fb-ink)]">
              {mode === 'saved'
                ? 'Saved'
                : mode === 'memories'
                  ? 'Memories'
                  : 'Reels & Video'}
            </h1>
            <p className="mt-0.5 text-[14px] text-[var(--fb-ink-muted)]">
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
          <p className="text-sm text-[var(--fb-ink-muted)]">
            Unable to load posts right now.
          </p>
          <button
            type="button"
            onClick={() => refetch()}
            className="mt-3 rounded-md bg-[var(--fb-blue)] px-4 py-2 text-sm font-semibold text-white hover:bg-[var(--fb-blue-hover)]"
          >
            Try again
          </button>
        </Card>
      ) : homeTimeline.length === 0 ? (
        <Card flushMobile className="p-8 text-center">
          <h3 className="text-[16px] font-bold text-[var(--fb-ink)]">
            No posts yet
          </h3>
          <p className="mt-1 text-[14px] text-[var(--fb-ink-muted)]">
            {mode === 'home' && user
              ? 'Share your first update above or follow creators to see their posts here.'
              : 'Posts matching this view will appear here once shared.'}
          </p>
        </Card>
      ) : (
        <div className="sm:space-y-2.5">
          {homeTimeline.map((entry, idx) => (
            <React.Fragment key={entry.key}>
              {entry.type === 'post' ? (
                <PostCard post={entry.post} />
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
                  className="rounded-full bg-white px-4 py-2 text-[13.5px] font-semibold text-[#0866FF] fb-card-shadow active:scale-95 dark:bg-[#242526] dark:text-[#5AA7FF]"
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
                <p className="text-[15px] font-semibold text-[#050505] dark:text-[#E4E6EB]">
                  Post unavailable
                </p>
                <p className="mt-1 text-[13px] text-[#65676B] dark:text-[#B0B3B8]">
                  This post may have been deleted or its privacy changed.
                </p>
                <button
                  type="button"
                  onClick={clearPendingPost}
                  className="mt-4 rounded-lg bg-[#0866FF] px-4 py-2 text-[13px] font-semibold text-white hover:bg-[#075CE6]"
                >
                  Close
                </button>
              </>
            ) : (
              <p className="text-[14px] font-medium text-[#65676B] dark:text-[#B0B3B8]">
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
