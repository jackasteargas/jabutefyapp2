import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useInfiniteQuery, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  ArrowLeft,
  Check,
  ChevronDown,
  ChevronUp,
  Disc3,
  Download,
  Film,
  HardDriveDownload,
  ListPlus,
  ListVideo,
  Loader2,
  MoreVertical,
  Music,
  Pause,
  Play,
  Plus,
  RotateCcw,
  Share2,
  Upload,
  User,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import { apiFetch } from '../lib/api';
import { buildShareReelUrl } from '../lib/appRoutes';
import { triggerHapticLight } from '../lib/haptics';
import { shareContentNativeOrWeb } from '../lib/nativeShare';
import {
  patchAuthorFollowInCaches,
  patchCommentReactionInCache,
  patchPostInCaches,
  patchUserCountsInCaches,
  removeCommentFromCache,
  updateCommentInCache,
  upsertCommentInCache,
  type UserFollowCountsPatch,
} from '../lib/realtimeCache';
import {
  REELS_ONLY_FEED_QUERY_KEY,
  VIDEOS_ONLY_FEED_QUERY_KEY,
  fetchVideosFeed,
  getSeededVideosFromCache,
} from '../lib/routePrefetch';
import { useAppStore } from '../store/useAppStore';
import type { PostItem, SubtitleTrackItem } from './PostCard';
import {
  AnimatedHeartIcon,
  Avatar,
  SocialBookmarkIcon,
  SocialCommentIcon,
  SocialHeartIcon,
  SocialShareIcon,
  VerifiedBadge,
  WatchVideoIcon,
  formatCompactCount,
  formatRelativeTime,
} from './ui/Primitives';
import { AutoPlayVideo } from './ui/AutoPlayVideo';
import { SmoothVideoPlayer } from './ui/SmoothVideoPlayer';
import { CommentThread, type CommentMediaPayload, type ThreadComment } from './ui/CommentThread';
import { SaveToPlaylistModal, type UserPlaylistSummary } from './video/SaveToPlaylistModal';
import { WatchCommentsSheet } from './video/WatchCommentsSheet';
import { QueueDrawerModal } from './video/QueueDrawerModal';

const viewedVideoIdsInSession = new Set<number>();
import { prefetchMediaToCache } from '../lib/mediaCache';
import {
  deleteOfflineDownload,
  getOfflinePlaybackAssets,
  pauseOfflineDownload,
  resumeOfflineDownload,
  startOfflineDownload,
  updateOfflinePlaybackPosition,
  useOfflineDownloads,
  useOnlineStatus,
} from '../lib/offlineDownloads';
import { RichText } from './ui/RichText';

type MediaTab = 'videos' | 'reels';

interface VideoEntry {
  post: PostItem;
  mediaUrl: string;
  thumbnailUrl: string;
  mediaId: number;
  mediaCaption: string; // 'video' | 'reel' | ''
  durationSec?: number;
  width?: number;
  height?: number;
  allowDownloads?: boolean;
  subtitles?: SubtitleTrackItem[];
}

function postToVideoEntry(post: PostItem): VideoEntry | null {
  const vid = post.media.find((m) => m.mediaType === 'video' && Boolean(m.url));
  if (!vid) return null;
  return {
    post,
    mediaUrl: vid.url,
    thumbnailUrl: vid.thumbnailUrl || '',
    mediaId: vid.id,
    mediaCaption: (vid.caption || '').trim().toLowerCase(),
    durationSec: vid.durationSec,
    width: vid.width,
    height: vid.height,
    allowDownloads: vid.allowDownloads ?? true,
    subtitles: vid.subtitles || [],
  };
}

function getRealViewsCount(post: PostItem): number {
  return post.viewCount ?? 0;
}

function getVideoTitle(post: PostItem): string {
  return post.content.trim().split('\n')[0] || `Video by ${post.author.fullName}`;
}

function getVideoDescription(post: PostItem): string {
  return post.content.trim().split('\n').slice(1).join('\n').trim();
}

function getReelSoundMeta(post: PostItem): {
  title: string;
  isCustom: boolean;
  creatorName: string;
  creatorUsername: string;
  creatorAvatar: string;
} {
  const customTitle = !post.linkUrl && post.linkTitle ? post.linkTitle.trim() : '';
  const defaultTitle = `Original sound - ${post.author.fullName}`;
  return {
    title: customTitle || defaultTitle,
    isCustom: Boolean(customTitle),
    creatorName: post.author.fullName,
    creatorUsername: post.author.username,
    creatorAvatar: post.author.avatarUrl,
  };
}

function formatDurationClock(sec: number): string {
  if (!Number.isFinite(sec) || sec <= 0) return '0:00';
  const total = Math.floor(sec);
  const m = Math.floor(total / 60);
  const s = total % 60;
  return `${m}:${s.toString().padStart(2, '0')}`;
}

// ==================== PURE YOUTUBE-STYLE VIDEO CARD (NO LIKE/COMMENT/SHARE) ====================
function YouTubeVideoCard({
  entry,
  muted,
  onToggleMute,
  onOpenWatch,
}: {
  entry: VideoEntry;
  muted: boolean;
  onToggleMute: () => void;
  onOpenWatch: (entry: VideoEntry) => void;
}) {
  const { post, mediaUrl, thumbnailUrl } = entry;
  const navigate = useAppStore((s) => s.navigate);
  const views = getRealViewsCount(post);
  const titleText = getVideoTitle(post);

  return (
    <article className="bg-[var(--fb-surface)] sm:rounded-2xl sm:overflow-hidden sm:fb-card-shadow">
      {/* 16:9 Widescreen Autoplay-on-Scroll Thumbnail — full-width on mobile with smooth rounded edges */}
      <div className="relative w-full overflow-hidden rounded-2xl bg-black">
        <AutoPlayVideo
          src={mediaUrl}
          poster={thumbnailUrl || undefined}
          muted={muted}
          onToggleMute={onToggleMute}
          accent="youtube"
          onClickVideo={() => onOpenWatch(entry)}
          className="aspect-video w-full bg-black"
          videoClassName="h-full w-full object-cover"
        />
        {entry.durationSec && entry.durationSec > 0 ? (
          <span className="pointer-events-none absolute bottom-2 left-2 rounded bg-black/80 px-1.5 py-0.5 text-[0.75rem] font-bold font-mono-tabular text-white">
            {formatDurationClock(entry.durationSec)}
          </span>
        ) : null}
      </div>

      {/* Clean YouTube Metadata Row ONLY: Owner Avatar + Single-line Truncated Title + Owner · Views · Period */}
      <div className="flex items-start gap-2.5 px-3 pb-3 pt-2.5 sm:px-2.5">
        <button
          type="button"
          onClick={() => navigate('profile', { username: post.author.username })}
          className="mt-0.5 shrink-0"
        >
          <Avatar src={post.author.avatarUrl} name={post.author.fullName} size="sm" />
        </button>

        <button
          type="button"
          onClick={() => onOpenWatch(entry)}
          className="min-w-0 flex-1 overflow-hidden text-left focus:outline-none"
        >
          <h2 className="truncate text-[0.9375rem] font-bold leading-[1.28] text-[var(--fb-ink)]">
            {titleText}
          </h2>
          <p className="mt-0.5 flex items-center truncate text-[0.75rem] text-[var(--fb-ink-muted)]">
            <span className="inline-flex max-w-[140px] items-center gap-1 truncate">
              <span className="truncate">{post.author.fullName}</span>
              {post.author.isVerified && <VerifiedBadge size="xs" />}
            </span>
            <span className="mx-1 shrink-0">·</span>
            <span className="font-mono-tabular">
              {formatCompactCount(views)} {views === 1 ? 'view' : 'views'}
            </span>
            <span className="mx-1">·</span>
            <span>{formatRelativeTime(post.createdAt)}</span>
          </p>
        </button>
      </div>
    </article>
  );
}

// ==================== JABUTE SOCIAL VIDEO WATCH EXPERIENCE ====================
function YouTubeWatchView({
  entry,
  suggestions,
  initialTime = 0,
  playbackSnapshotRef,
  onSelectSuggestion,
  onSelectPostId,
  onMinimize,
  onBack,
}: {
  entry: VideoEntry;
  suggestions: VideoEntry[];
  initialTime?: number;
  playbackSnapshotRef: React.MutableRefObject<{ currentTime: number; muted: boolean }>;
  onSelectSuggestion: (next: VideoEntry) => void;
  onSelectPostId: (postId: number) => void;
  onMinimize: (snapshot: { currentTime: number; muted: boolean }) => void;
  onBack: () => void;
}) {
  const { post, mediaUrl, thumbnailUrl } = entry;
  const user = useAppStore((s) => s.user);
  const navigate = useAppStore((s) => s.navigate);
  const videoQueue = useAppStore((s) => s.videoQueue);
  const setVideoQueue = useAppStore((s) => s.setVideoQueue);
  const addToQueue = useAppStore((s) => s.addToQueue);
  const queryClient = useQueryClient();

  const watchScrollRef = useRef<HTMLDivElement>(null);
  const loadMoreSentinelRef = useRef<HTMLDivElement>(null);
  const lastHistoryTickRef = useRef(0);

  const isOnline = useOnlineStatus();
  const offlineRecords = useOfflineDownloads();
  const downloadRec = useMemo(
    () => offlineRecords.find((r) => r.postId === post.id),
    [offlineRecords, post.id]
  );

  // Offline local asset override (plays locally from IndexedDB Blob with zero network requests)
  const [offlineAsset, setOfflineAsset] = useState<{
    videoUrl: string;
    thumbnailUrl?: string;
    lastPositionSec: number;
  } | null>(null);

  useEffect(() => {
    let cancelled = false;
    let createdVideoUrl: string | undefined;
    let createdThumbUrl: string | undefined;

    setOfflineAsset(null);
    getOfflinePlaybackAssets(post.id).then((asset) => {
      if (cancelled) {
        if (asset?.videoUrl) URL.revokeObjectURL(asset.videoUrl);
        if (asset?.thumbnailUrl) URL.revokeObjectURL(asset.thumbnailUrl);
        return;
      }
      if (asset) {
        createdVideoUrl = asset.videoUrl;
        createdThumbUrl = asset.thumbnailUrl;
        setOfflineAsset({
          videoUrl: asset.videoUrl,
          thumbnailUrl: asset.thumbnailUrl,
          lastPositionSec: asset.record.lastPositionSec || 0,
        });
      }
    });

    return () => {
      cancelled = true;
      if (createdVideoUrl) URL.revokeObjectURL(createdVideoUrl);
      if (createdThumbUrl) URL.revokeObjectURL(createdThumbUrl);
    };
  }, [post.id, downloadRec?.status]);

  const [descOpen, setDescOpen] = useState(false);
  const [commentsOpen, setCommentsOpen] = useState(false);
  const [saveModalOpen, setSaveModalOpen] = useState(false);
  const [moreMenuOpen, setMoreMenuOpen] = useState(false);
  const [queueOpen, setQueueOpen] = useState(false);
  const [portraitFocus, setPortraitFocus] = useState(false);
  const [copied, setCopied] = useState(false);
  const [loveBurstKey, setLoveBurstKey] = useState(0);
  const [downloadNotice, setDownloadNotice] = useState<string | null>(null);
  const [isTransitioning, setIsTransitioning] = useState(false);
  const [probedDurations, setProbedDurations] = useState<Record<number, number>>({});

  const [localReaction, setLocalReaction] = useState(post.myReaction);
  const [localTotal, setLocalTotal] = useState(post.totalReactions);
  const [localSaved, setLocalSaved] = useState(post.isSaved);
  const [localViews, setLocalViews] = useState(getRealViewsCount(post));

  const modalOrSheetOpen = commentsOpen || saveModalOpen || moreMenuOpen || queueOpen;

  const togglePortraitFocus = useCallback(() => {
    if (modalOrSheetOpen) return;
    setPortraitFocus((prev) => !prev);
  }, [modalOrSheetOpen]);

  const enterPortraitFocus = useCallback(() => {
    if (modalOrSheetOpen) return;
    setPortraitFocus(true);
  }, [modalOrSheetOpen]);

  const exitPortraitFocus = useCallback(() => {
    setPortraitFocus(false);
  }, []);

  useEffect(() => {
    setDescOpen(false);
    setCommentsOpen(false);
    setMoreMenuOpen(false);
    setDownloadNotice(null);
    setIsTransitioning(false);
    watchScrollRef.current?.scrollTo({ top: 0, behavior: 'smooth' });
  }, [post.id]);

  useEffect(() => {
    setLocalReaction(post.myReaction);
  }, [post.id, post.myReaction]);

  useEffect(() => {
    setLocalTotal(post.totalReactions);
  }, [post.id, post.totalReactions]);

  useEffect(() => {
    setLocalSaved(post.isSaved);
  }, [post.id, post.isSaved]);

  useEffect(() => {
    setLocalViews(getRealViewsCount(post));
  }, [post.id, post.viewCount]);

  // Record a genuine view only after 2s of active playback
  const recordRealView = useCallback(() => {
    if (!isOnline) return;
    if (viewedVideoIdsInSession.has(post.id)) {
      return;
    }
    viewedVideoIdsInSession.add(post.id);
    apiFetch<{ viewCount: number }>(`/api/posts/${post.id}/view`, { method: 'POST' })
      .then((res) => {
        setLocalViews(res.viewCount);
        patchPostInCaches(queryClient, post.id, (p) => ({
          ...p,
          viewCount: res.viewCount,
        }));
      })
      .catch(() => {
        viewedVideoIdsInSession.delete(post.id);
      });
  }, [post.id, isOnline, queryClient]);

  // Backend recommendation query with infinite pagination
  const recsQuery = useInfiniteQuery({
    queryKey: ['video-recommendations', post.id],
    initialPageParam: 0,
    queryFn: ({ pageParam }) =>
      apiFetch<{ videos: PostItem[]; hasMore: boolean; nextOffset: number }>(
        `/api/videos/recommendations?excludePostId=${post.id}&limit=12&offset=${pageParam}`
      ),
    getNextPageParam: (lastPage) => (lastPage.hasMore ? lastPage.nextOffset : undefined),
    enabled: isOnline,
  });

  const recommendedEntries: VideoEntry[] = useMemo(() => {
    const backendEntries: VideoEntry[] = [];
    const seen = new Set<number>([post.id]);
    for (const page of recsQuery.data?.pages || []) {
      for (const p of page.videos || []) {
        if (seen.has(p.id)) continue;
        const converted = postToVideoEntry(p);
        if (converted && converted.mediaCaption !== 'reel') {
          seen.add(p.id);
          backendEntries.push(converted);
        }
      }
    }
    if (backendEntries.length > 0) return backendEntries;
    return suggestions.filter((s) => s.post.id !== post.id && s.mediaCaption !== 'reel');
  }, [recsQuery.data?.pages, suggestions, post.id]);

  // Infinite scroll observer for recommended videos
  useEffect(() => {
    const sentinel = loadMoreSentinelRef.current;
    if (!sentinel || !recsQuery.hasNextPage) return;
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries[0]?.isIntersecting && recsQuery.hasNextPage && !recsQuery.isFetchingNextPage) {
          void recsQuery.fetchNextPage();
        }
      },
      { threshold: 0.1 }
    );
    observer.observe(sentinel);
    return () => observer.disconnect();
  }, [recsQuery.hasNextPage, recsQuery.isFetchingNextPage, recsQuery.fetchNextPage]);

  // Build effective ordered queue (user-created queue or ordered recommendations)
  const effectiveQueue = useMemo(() => {
    const currentItem = {
      postId: post.id,
      mediaId: entry.mediaId,
      mediaUrl,
      thumbnailUrl: thumbnailUrl || undefined,
      title: getVideoTitle(post),
      authorName: post.author.fullName,
      durationSec: entry.durationSec,
    };

    if (videoQueue.length > 0 && videoQueue.some((q) => q.postId === post.id)) {
      return videoQueue;
    }

    const fromRecs = recommendedEntries.map((r) => ({
      postId: r.post.id,
      mediaId: r.mediaId,
      mediaUrl: r.mediaUrl,
      thumbnailUrl: r.thumbnailUrl || undefined,
      title: getVideoTitle(r.post),
      authorName: r.post.author.fullName,
      durationSec: r.durationSec,
    }));
    return [currentItem, ...fromRecs];
  }, [videoQueue, post, entry.mediaId, entry.durationSec, mediaUrl, thumbnailUrl, recommendedEntries]);

  // Keep store queue synced when opening fresh recommendations
  useEffect(() => {
    if (effectiveQueue.length > 0 && videoQueue.length === 0) {
      setVideoQueue(effectiveQueue, 0);
    }
  }, [effectiveQueue, videoQueue.length, setVideoQueue]);

  const currentQueuePos = useMemo(
    () => effectiveQueue.findIndex((q) => q.postId === post.id),
    [effectiveQueue, post.id]
  );
  const hasPrev = currentQueuePos > 0;
  const hasNext = currentQueuePos >= 0 && currentQueuePos < effectiveQueue.length - 1;

  const jumpToQueueOffset = useCallback(
    (delta: -1 | 1) => {
      if (currentQueuePos < 0) return;
      const target = effectiveQueue[currentQueuePos + delta];
      if (!target || target.postId === post.id) return;
      setIsTransitioning(true);
      const localMatch =
        recommendedEntries.find((r) => r.post.id === target.postId) ||
        suggestions.find((s) => s.post.id === target.postId);
      if (localMatch) {
        onSelectSuggestion(localMatch);
      } else {
        onSelectPostId(target.postId);
      }
    },
    [currentQueuePos, effectiveQueue, post.id, recommendedEntries, suggestions, onSelectSuggestion, onSelectPostId]
  );

  // Background prefetch the next 2 videos so switching is fast
  useEffect(() => {
    if (!isOnline || recommendedEntries.length === 0) return;
    const t = window.setTimeout(() => {
      recommendedEntries.slice(0, 2).forEach((s) => {
        prefetchMediaToCache(s.mediaUrl).catch(() => {});
      });
    }, 1200);
    return () => window.clearTimeout(t);
  }, [post.id, isOnline, recommendedEntries]);

  const isOwnVideo = user?.id === post.authorId;

  const authorProfileQuery = useQuery({
    queryKey: ['profile-follow-status', post.author.username],
    queryFn: () =>
      apiFetch<{
        profile?: {
          id?: number;
          followerCount?: number;
          followingCount?: number;
          friendsCount?: number;
          friendshipStatus?: 'self' | 'friends' | 'outgoing' | 'incoming' | 'none';
        };
      }>(`/api/users/${encodeURIComponent(post.author.username)}`),
    enabled: Boolean(isOnline),
  });

  const friendshipStatus =
    authorProfileQuery.data?.profile?.friendshipStatus ?? post.author.friendshipStatus ?? 'none';
  const followerCount =
    authorProfileQuery.data?.profile?.followerCount ?? post.author.followerCount ?? 0;
  const isFollowing = friendshipStatus === 'friends' || friendshipStatus === 'outgoing';

  const followMutation = useMutation({
    mutationFn: async () => {
      if (isFollowing) {
        return apiFetch<{ status: 'none'; counts?: UserFollowCountsPatch[] }>(
          `/api/friends/${post.authorId}`,
          { method: 'DELETE' }
        );
      }
      if (friendshipStatus === 'incoming') {
        return apiFetch<{ status: 'friends' | 'none'; counts?: UserFollowCountsPatch[] }>(
          '/api/friends/respond',
          {
            method: 'POST',
            body: JSON.stringify({ requesterId: post.authorId, action: 'accept' }),
          }
        );
      }
      return apiFetch<{ status: 'friends' | 'outgoing'; counts?: UserFollowCountsPatch[] }>(
        '/api/friends/request',
        {
          method: 'POST',
          body: JSON.stringify({ targetUserId: post.authorId }),
        }
      );
    },
    onMutate: () => {
      const prev = friendshipStatus;
      const next =
        prev === 'friends' || prev === 'outgoing'
          ? 'none'
          : prev === 'incoming'
            ? 'friends'
            : 'outgoing';
      patchAuthorFollowInCaches(queryClient, post.authorId, next);
      return { prev };
    },
    onError: (_err, _vars, ctx) => {
      if (ctx?.prev) {
        patchAuthorFollowInCaches(queryClient, post.authorId, ctx.prev);
      }
    },
    onSuccess: (res) => {
      if (res?.status) {
        patchAuthorFollowInCaches(queryClient, post.authorId, res.status);
      }
      if (Array.isArray(res?.counts)) {
        patchUserCountsInCaches(queryClient, res.counts, user?.id);
      }
      queryClient.invalidateQueries({
        queryKey: ['profile-follow-status', post.author.username],
      });
      queryClient.invalidateQueries({ queryKey: ['profile', post.author.username] });
      queryClient.invalidateQueries({ queryKey: ['friends'] });
      queryClient.invalidateQueries({ queryKey: ['creator-suggestions'] });
      queryClient.invalidateQueries({ queryKey: ['creator-insights'] });
    },
  });

  const reactMutation = useMutation({
    mutationFn: () =>
      apiFetch<{ myReaction: string | null; reactionCounts: Record<string, number>; totalReactions: number }>(
        `/api/posts/${post.id}/react`,
        { method: 'POST', body: JSON.stringify({ type: 'love' }) }
      ),
    onMutate: () => {
      const prevReaction = localReaction;
      const prevTotal = localTotal;
      const wasLoved = Boolean(prevReaction);
      const nextReaction = wasLoved ? null : 'love';
      const nextTotal = Math.max(0, prevTotal + (wasLoved ? -1 : 1));
      setLocalReaction(nextReaction);
      setLocalTotal(nextTotal);
      if (!wasLoved) {
        triggerHapticLight();
        setLoveBurstKey((k) => k + 1);
      }
      patchPostInCaches(queryClient, post.id, (p) => ({
        ...p,
        myReaction: nextReaction,
        totalReactions: nextTotal,
      }));
      return { prevReaction, prevTotal };
    },
    onError: (_err, _vars, ctx) => {
      if (ctx) {
        setLocalReaction(ctx.prevReaction);
        setLocalTotal(ctx.prevTotal);
        patchPostInCaches(queryClient, post.id, (p) => ({
          ...p,
          myReaction: ctx.prevReaction,
          totalReactions: ctx.prevTotal,
        }));
      }
    },
    onSuccess: (d) => {
      setLocalReaction(d.myReaction);
      setLocalTotal(d.totalReactions);
      patchPostInCaches(queryClient, post.id, (p) => ({
        ...p,
        myReaction: d.myReaction,
        totalReactions: d.totalReactions,
        reactionCounts: d.reactionCounts ?? p.reactionCounts,
      }));
    },
  });

  const saveMutation = useMutation({
    mutationFn: () =>
      apiFetch<{ isSaved: boolean }>(`/api/posts/${post.id}/save`, { method: 'POST' }),
    onMutate: () => {
      const prev = localSaved;
      const next = !prev;
      setLocalSaved(next);
      patchPostInCaches(queryClient, post.id, (p) => ({ ...p, isSaved: next }));
      return { prev };
    },
    onError: (_err, _vars, ctx) => {
      if (ctx) {
        setLocalSaved(ctx.prev);
        patchPostInCaches(queryClient, post.id, (p) => ({ ...p, isSaved: ctx.prev }));
      }
    },
    onSuccess: (d) => {
      setLocalSaved(d.isSaved);
      patchPostInCaches(queryClient, post.id, (p) => ({ ...p, isSaved: d.isSaved }));
    },
  });

  const playlistsQuery = useQuery({
    queryKey: ['video-playlists'],
    queryFn: () => apiFetch<{ playlists: UserPlaylistSummary[] }>('/api/playlists'),
    enabled: Boolean(user && isOnline),
  });

  const inAnyPlaylist = Boolean(
    (playlistsQuery.data?.playlists || []).some((pl) => pl.postIds.includes(post.id))
  );

  const commentsQuery = useQuery({
    queryKey: ['comments', post.id],
    queryFn: () => apiFetch<{ comments: ThreadComment[] }>(`/api/posts/${post.id}/comments`),
  });

  const addCommentMutation = useMutation({
    mutationFn: ({
      content,
      parentId,
      media,
    }: {
      content: string;
      parentId: number | null;
      media?: CommentMediaPayload;
    }) =>
      apiFetch<{ comment: ThreadComment }>(`/api/posts/${post.id}/comments`, {
        method: 'POST',
        body: JSON.stringify({
          content,
          parentId,
          ...(media ? { mediaUrl: media.mediaUrl, mediaType: media.mediaType } : {}),
        }),
      }),
    onSuccess: (res) => {
      if (res?.comment) {
        const existing = queryClient.getQueryData<{ comments?: ThreadComment[] }>([
          'comments',
          post.id,
        ])?.comments;
        const alreadyPresent = Boolean(existing?.some((c) => c.id === res.comment.id));
        upsertCommentInCache(queryClient, post.id, res.comment);
        if (!alreadyPresent) {
          patchPostInCaches(queryClient, post.id, (p) => ({
            ...p,
            commentCount: p.commentCount + 1,
          }));
        }
      }
    },
  });

  const reactCommentMutation = useMutation({
    mutationFn: (commentId: number) =>
      apiFetch<{ reactionCount: number; myReaction: boolean }>(
        `/api/comments/${commentId}/react`,
        { method: 'POST' }
      ),
    onSuccess: (data, commentId) => {
      patchCommentReactionInCache(
        queryClient,
        post.id,
        commentId,
        data.reactionCount,
        data.myReaction
      );
    },
  });

  const updateCommentMutation = useMutation({
    mutationFn: ({ id, content }: { id: number; content: string }) =>
      apiFetch(`/api/comments/${id}`, {
        method: 'PATCH',
        body: JSON.stringify({ content }),
      }),
    onSuccess: (_data, vars) => {
      updateCommentInCache(queryClient, post.id, vars.id, vars.content);
    },
  });

  const deleteCommentMutation = useMutation({
    mutationFn: (id: number) => apiFetch(`/api/comments/${id}`, { method: 'DELETE' }),
    onSuccess: (_data, id) => {
      const existing = queryClient.getQueryData<{ comments?: ThreadComment[] }>([
        'comments',
        post.id,
      ])?.comments;
      const wasPresent = Boolean(existing?.some((c) => c.id === id));
      removeCommentFromCache(queryClient, post.id, id);
      if (wasPresent) {
        patchPostInCaches(queryClient, post.id, (p) => ({
          ...p,
          commentCount: Math.max(0, p.commentCount - 1),
        }));
      }
    },
  });

  const titleText = getVideoTitle(post);
  const description = getVideoDescription(post);
  const views = localViews;
  const commentsList = commentsQuery.data?.comments || [];
  const topPreviewComment = commentsList[0];

  const handleShare = async () => {
    const shareUrl = buildShareReelUrl(post.id);
    const result = await shareContentNativeOrWeb({
      title: titleText,
      text: description ? description.slice(0, 140) : titleText,
      url: shareUrl,
    });
    if (result === 'copied') {
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    }
  };

  const allowDownloads = entry.allowDownloads !== false;
  const downloadPct =
    downloadRec && downloadRec.sizeBytes > 0
      ? Math.min(100, Math.round((downloadRec.downloadedBytes / downloadRec.sizeBytes) * 100))
      : 0;

  const handleDownloadAction = async () => {
    setDownloadNotice(null);
    if (!allowDownloads) {
      setDownloadNotice('Creator turned off downloads for this video.');
      return;
    }
    if (!user) {
      setDownloadNotice('Sign in to download videos for offline viewing.');
      return;
    }
    try {
      if (!downloadRec) {
        await startOfflineDownload(post);
      } else if (downloadRec.status === 'downloading') {
        if (downloadRec.paused) {
          await resumeOfflineDownload(post.id);
        } else {
          await pauseOfflineDownload(post.id);
        }
      } else if (downloadRec.status === 'failed') {
        await resumeOfflineDownload(post.id);
      } else if (downloadRec.status === 'completed') {
        navigate('downloads');
      }
    } catch (err: any) {
      setDownloadNotice(err?.message || 'Unable to start offline download');
    }
  };

  const handleProgressTick = useCallback(
    (currentTime: number, duration: number, completed?: boolean) => {
      if (offlineAsset) {
        const pos = completed || (duration > 0 && currentTime >= duration - 2) ? 0 : currentTime;
        void updateOfflinePlaybackPosition(post.id, pos);
      }
      if (!user || !isOnline) return;
      const now = Date.now();
      if (!completed && now - lastHistoryTickRef.current < 5000) return;
      lastHistoryTickRef.current = now;
      apiFetch(`/api/videos/${post.id}/history`, {
        method: 'POST',
        body: JSON.stringify({
          positionSec: Math.floor(currentTime),
          durationSec: Math.floor(duration || 0),
          completed: Boolean(completed),
        }),
      }).catch(() => {});
    },
    [offlineAsset, post.id, user, isOnline]
  );

  const playerSrc = offlineAsset ? offlineAsset.videoUrl : mediaUrl;
  const playerPoster = offlineAsset?.thumbnailUrl || thumbnailUrl || undefined;
  const effectiveInitialTime =
    initialTime > 0 ? initialTime : offlineAsset?.lastPositionSec || 0;

  const renderSuggestionsList = () => {
    return (
      <div className="space-y-2.5 px-3 pb-4 pt-2 lg:px-0 lg:py-0">
        {recommendedEntries.length === 0 ? (
          <p className="rounded-xl border border-[var(--fb-border)] bg-[var(--fb-surface)] p-3.5 text-[0.8125rem] text-[var(--fb-ink-muted)]">
            {recsQuery.isLoading ? 'Finding related videos...' : 'No other videos uploaded yet.'}
          </p>
        ) : (
          <div className="flex flex-col gap-2">
            {recommendedEntries.map((sug) => {
              const sugViews = getRealViewsCount(sug.post);
              const sugTitle = getVideoTitle(sug.post);
              const inQueue = videoQueue.some((q) => q.postId === sug.post.id);

              return (
                <div
                  key={`sug-${sug.post.id}-${sug.mediaId}`}
                  className="group flex w-full items-start gap-2.5 rounded-xl p-1 transition-colors hover:bg-[var(--fb-surface-alt)]/70"
                >
                  <button
                    type="button"
                    onClick={() => onSelectSuggestion(sug)}
                    className="flex min-w-0 flex-1 items-start gap-2.5 text-left focus:outline-none"
                  >
                    {/* 16:9 static thumbnail + duration badge only (no play button) */}
                    <div className="relative aspect-video w-[142px] shrink-0 overflow-hidden rounded-xl bg-black sm:w-[156px]">
                      {sug.thumbnailUrl ? (
                        <>
                          <img
                            src={sug.thumbnailUrl}
                            alt={sugTitle}
                            loading="lazy"
                            referrerPolicy="no-referrer"
                            className="h-full w-full object-cover transition-transform duration-300 group-hover:scale-[1.03]"
                          />
                          {!(sug.durationSec && sug.durationSec > 0) &&
                            !probedDurations[sug.post.id] && (
                              <video
                                src={sug.mediaUrl}
                                muted
                                playsInline
                                preload="metadata"
                                onLoadedMetadata={(e) => {
                                  const dur = e.currentTarget.duration;
                                  if (Number.isFinite(dur) && dur > 0) {
                                    setProbedDurations((prev) => ({
                                      ...prev,
                                      [sug.post.id]: Math.round(dur),
                                    }));
                                  }
                                }}
                                className="hidden"
                              />
                            )}
                        </>
                      ) : (
                        <video
                          src={sug.mediaUrl}
                          muted
                          playsInline
                          preload="metadata"
                          onLoadedMetadata={(e) => {
                            const dur = e.currentTarget.duration;
                            if (Number.isFinite(dur) && dur > 0) {
                              setProbedDurations((prev) =>
                                prev[sug.post.id]
                                  ? prev
                                  : { ...prev, [sug.post.id]: Math.round(dur) }
                              );
                            }
                          }}
                          className="pointer-events-none h-full w-full object-cover transition-transform duration-300 group-hover:scale-[1.03]"
                        />
                      )}
                      {(() => {
                        const dur =
                          sug.durationSec && sug.durationSec > 0
                            ? sug.durationSec
                            : probedDurations[sug.post.id];
                        return dur && dur > 0 ? (
                          <span className="pointer-events-none absolute bottom-1 right-1 rounded bg-black/80 px-1 py-0.5 text-[0.6875rem] font-bold font-mono-tabular text-white">
                            {formatDurationClock(dur)}
                          </span>
                        ) : null;
                      })()}
                    </div>

                    {/* Title, creator name, views, upload date */}
                    <div className="min-w-0 flex-1 overflow-hidden py-0.5">
                      <h3 className="truncate text-[0.8125rem] font-bold leading-[1.3] text-[var(--fb-ink)]">
                        {sugTitle}
                      </h3>
                      <p className="mt-1 inline-flex max-w-full items-center gap-1 truncate text-[0.75rem] font-medium text-[var(--fb-ink-muted)]">
                        <span className="truncate">{sug.post.author.fullName}</span>
                        {sug.post.author.isVerified && <VerifiedBadge size="xs" />}
                      </p>
                      <p className="mt-0.5 truncate text-[0.75rem] text-[var(--fb-ink-muted)]">
                        <span className="font-mono-tabular">
                          {formatCompactCount(sugViews)} {sugViews === 1 ? 'view' : 'views'}
                        </span>
                        <span className="mx-1">·</span>
                        <span>{formatRelativeTime(sug.post.createdAt)}</span>
                      </p>
                    </div>
                  </button>

                  <button
                    type="button"
                    title={inQueue ? 'In queue' : 'Add to watch queue'}
                    aria-label={inQueue ? 'In queue' : 'Add to queue'}
                    onClick={() =>
                      addToQueue({
                        postId: sug.post.id,
                        mediaId: sug.mediaId,
                        mediaUrl: sug.mediaUrl,
                        thumbnailUrl: sug.thumbnailUrl || undefined,
                        title: sugTitle,
                        authorName: sug.post.author.fullName,
                        durationSec: sug.durationSec,
                      })
                    }
                    className={`mt-1 flex h-8 w-8 shrink-0 items-center justify-center rounded-full transition-colors ${
                      inQueue
                        ? 'bg-[var(--fb-blue-soft)] text-[var(--fb-blue)]'
                        : 'text-[var(--fb-ink-muted)] hover:bg-[var(--fb-button-hover)] hover:text-[var(--fb-ink)]'
                    }`}
                  >
                    {inQueue ? <Check className="h-4 w-4" /> : <ListPlus className="h-4 w-4" />}
                  </button>
                </div>
              );
            })}

            {recsQuery.hasNextPage && (
              <div ref={loadMoreSentinelRef} className="pt-1 text-center">
                <button
                  type="button"
                  disabled={recsQuery.isFetchingNextPage}
                  onClick={() => void recsQuery.fetchNextPage()}
                  className="rounded-full bg-[var(--fb-button)] px-4 py-1.5 text-[0.75rem] font-bold text-[var(--fb-ink)] hover:bg-[var(--fb-button-hover)]"
                >
                  {recsQuery.isFetchingNextPage ? 'Loading more...' : 'Show more videos'}
                </button>
              </div>
            )}
          </div>
        )}
      </div>
    );
  };

  return (
    <div
      data-no-swipe="true"
      className="flex h-[100dvh] w-full flex-col overflow-hidden bg-[var(--fb-canvas)] text-[var(--fb-ink)] md:h-[calc(100dvh-56px)] lg:grid lg:grid-cols-[minmax(0,1fr)_360px] xl:grid-cols-[minmax(0,1fr)_400px]"
    >
      {/* LEFT / TOP COLUMN: Crisp 16:9 edge-to-edge on mobile; spacious scrolling theater column on desktop */}
      <div className="flex min-h-0 flex-1 flex-col overflow-hidden lg:block lg:overflow-y-auto lg:px-6 lg:py-5 xl:px-8 no-scrollbar">
        {/* Video Player Frame */}
        <div className="w-full shrink-0 bg-black pt-[env(safe-area-inset-top,0px)] md:pt-0 lg:bg-transparent">
          <div className="aspect-video w-full bg-black lg:aspect-auto lg:h-[min(56dvh,520px)] lg:overflow-hidden lg:rounded-2xl lg:ring-1 lg:ring-[var(--fb-border)]/70 lg:shadow-[0_14px_38px_rgba(0,0,0,0.42)]">
            <SmoothVideoPlayer
              key={`${post.id}-${playerSrc}`}
              src={playerSrc}
              poster={playerPoster}
              initialTime={effectiveInitialTime}
              subtitles={entry.subtitles || []}
              nativeHeightHint={entry.height || 0}
              isOfflineLocal={Boolean(offlineAsset)}
              hasPrev={hasPrev}
              hasNext={hasNext}
              isTransitioning={isTransitioning}
              portraitFocus={portraitFocus}
              playbackSnapshotRef={playbackSnapshotRef}
              onPrev={() => jumpToQueueOffset(-1)}
              onNext={() => jumpToQueueOffset(1)}
              onBack={onBack}
              onEnterPortraitFocus={enterPortraitFocus}
              onExitPortraitFocus={exitPortraitFocus}
              onTogglePortraitFocus={togglePortraitFocus}
              onMinimize={(snap) => {
                setPortraitFocus(false);
                onMinimize(snap);
              }}
              onRealView={recordRealView}
              onProgressTick={handleProgressTick}
              onEnded={(autoplayEnabled) => {
                if (autoplayEnabled && hasNext) {
                  jumpToQueueOffset(1);
                }
              }}
            />
          </div>
        </div>

        {/* Video Details, Creator + Actions, Description & Comments */}
        <div
          ref={watchScrollRef}
          className="min-h-0 flex-1 overflow-y-auto bg-[var(--fb-surface)] lg:mt-4 lg:flex-none lg:overflow-visible lg:bg-transparent no-scrollbar"
        >
          <div className="bg-[var(--fb-surface)] pb-3 lg:bg-transparent lg:pb-6">
            {/* Title */}
            <div className="px-3 pt-2.5 sm:px-4 lg:px-0 lg:pt-0">
              <h1 className="text-[1.0625rem] font-bold leading-snug tracking-[-0.015em] text-[var(--fb-ink)] sm:text-[1.1875rem] lg:text-[1.25rem]">
                <RichText text={titleText} />
              </h1>
            </div>

            {/* Creator Info + Follow + Desktop Action Pills */}
            <div className="mt-2.5 flex flex-col gap-2 px-3 sm:px-4 lg:mt-3 lg:flex-row lg:items-center lg:justify-between lg:gap-4 lg:px-0">
              <div className="flex min-w-0 items-center justify-between gap-3 lg:justify-start">
                <button
                  type="button"
                  onClick={() => navigate('profile', { username: post.author.username })}
                  className="flex min-w-0 items-center gap-2.5 text-left group"
                >
                  <Avatar
                    src={post.author.avatarUrl}
                    name={post.author.fullName}
                    size="sm"
                    className="h-9 w-9 shrink-0 lg:h-10 lg:w-10"
                  />
                  <div className="min-w-0">
                    <p className="inline-flex max-w-full items-center gap-1 truncate text-[0.875rem] font-bold text-[var(--fb-ink)] group-hover:underline lg:text-[0.9375rem]">
                      <span className="truncate">{post.author.fullName}</span>
                      {post.author.isVerified && <VerifiedBadge size="sm" />}
                    </p>
                    <p className="truncate text-[0.8125rem] text-[var(--fb-ink-muted)] lg:text-[0.8125rem]">
                      <span className="font-display-script">@{post.author.username}</span>
                      <span className="mx-1.5" aria-hidden="true">·</span>
                      <span className="font-mono-tabular">
                        {formatCompactCount(followerCount)}{' '}
                        {followerCount === 1 ? 'follower' : 'followers'}
                      </span>
                    </p>
                  </div>
                </button>

                <button
                  type="button"
                  disabled={isOwnVideo || followMutation.isPending}
                  onClick={() => {
                    if (!user) {
                      useAppStore.getState().openAuthModal('Sign in to follow creators');
                      return;
                    }
                    if (!isOwnVideo) {
                      followMutation.mutate();
                    }
                  }}
                  title={isOwnVideo ? 'Your own channel' : undefined}
                  className={`shrink-0 rounded-full px-4 py-1.5 text-[0.8125rem] font-bold transition-all active:scale-95 disabled:cursor-not-allowed disabled:opacity-50 lg:ml-1 lg:px-4.5 lg:py-2 lg:text-[0.8125rem] ${
                    isFollowing && !isOwnVideo
                      ? 'bg-[var(--fb-button)] text-[var(--fb-ink)] hover:bg-[var(--fb-button-hover)]'
                      : 'bg-[var(--fb-ink)] text-[var(--fb-canvas)] hover:opacity-90'
                  }`}
                >
                  {isFollowing && !isOwnVideo ? 'Following' : 'Follow'}
                </button>
              </div>

              {/* Action Toolbar: sleek pills on desktop, compact row on mobile */}
              <div className="flex items-center justify-between gap-1 bg-transparent lg:shrink-0 lg:justify-end lg:gap-2">
                {/* 1. LOVE + count */}
                <button
                  type="button"
                  onClick={() => {
                    if (!user) {
                      useAppStore.getState().openAuthModal('Sign in to like videos');
                      return;
                    }
                    reactMutation.mutate();
                  }}
                  aria-label={localReaction ? 'Remove love' : 'Love video'}
                  title={localReaction ? 'Loved' : 'Love'}
                  className={`flex flex-1 items-center justify-center gap-1.5 rounded-full py-2 transition-all active:scale-95 hover:bg-[var(--fb-surface-alt)] lg:flex-none lg:border lg:border-[var(--fb-border)]/80 lg:bg-[var(--fb-surface)] lg:px-3.5 lg:py-1.5 ${
                    localReaction ? 'text-[#F33E58]' : 'text-[var(--fb-ink)]'
                  }`}
                >
                  <AnimatedHeartIcon
                    filled={Boolean(localReaction)}
                    burstKey={loveBurstKey}
                    className="h-[18px] w-[18px]"
                  />
                  <span className="font-mono-tabular text-[0.8125rem] font-semibold">
                    {formatCompactCount(localTotal)}
                  </span>
                </button>

                {/* 2. SHARE */}
                <button
                  type="button"
                  onClick={() => void handleShare()}
                  aria-label={copied ? 'Link copied' : 'Share video'}
                  title={copied ? 'Link copied' : 'Share'}
                  className="flex flex-1 items-center justify-center gap-1.5 rounded-full py-2 text-[var(--fb-ink)] transition-colors active:scale-95 hover:bg-[var(--fb-surface-alt)] lg:flex-none lg:border lg:border-[var(--fb-border)]/80 lg:bg-[var(--fb-surface)] lg:px-3.5 lg:py-1.5"
                >
                  {copied ? (
                    <Check className="h-[18px] w-[18px] text-[#31A24C]" />
                  ) : (
                    <SocialShareIcon className="h-[18px] w-[18px]" />
                  )}
                  <span className="hidden text-[0.8125rem] font-semibold lg:inline">
                    {copied ? 'Copied' : 'Share'}
                  </span>
                </button>

                {/* 3. DOWNLOAD */}
                <div className="flex flex-1 items-center justify-center gap-0.5 lg:flex-none">
                  <button
                    type="button"
                    disabled={!allowDownloads}
                    onClick={() => void handleDownloadAction()}
                    aria-label={
                      !allowDownloads
                        ? 'Downloads disabled by creator'
                        : downloadRec?.status === 'completed'
                          ? 'Downloaded for offline viewing'
                          : downloadRec?.status === 'downloading'
                            ? `Downloading ${downloadPct}%`
                            : downloadRec?.status === 'failed'
                              ? 'Retry offline download'
                              : 'Download for offline viewing'
                    }
                    title={
                      !allowDownloads
                        ? 'Creator disabled offline downloads'
                        : downloadRec?.status === 'completed'
                          ? 'Saved offline — tap to view Downloads'
                          : downloadRec?.status === 'downloading'
                            ? `Downloading (${downloadPct}%)`
                            : 'Download for offline viewing'
                    }
                    className={`flex flex-1 items-center justify-center gap-1.5 rounded-full py-2 transition-colors active:scale-95 hover:bg-[var(--fb-surface-alt)] disabled:opacity-45 lg:flex-none lg:border lg:border-[var(--fb-border)]/80 lg:bg-[var(--fb-surface)] lg:px-3.5 lg:py-1.5 ${
                      downloadRec?.status === 'completed'
                        ? 'text-[#31A24C]'
                        : downloadRec?.status === 'failed'
                          ? 'text-[#E41E3F]'
                          : 'text-[var(--fb-ink)]'
                    }`}
                  >
                    {downloadRec?.status === 'downloading' ? (
                      downloadRec.paused ? (
                        <Play className="h-[18px] w-[18px] fill-current" />
                      ) : (
                        <Pause className="h-[18px] w-[18px]" />
                      )
                    ) : downloadRec?.status === 'completed' ? (
                      <Check className="h-[18px] w-[18px]" />
                    ) : downloadRec?.status === 'failed' ? (
                      <RotateCcw className="h-[18px] w-[18px]" />
                    ) : (
                      <Download className="h-[18px] w-[18px]" />
                    )}
                    <span className="hidden text-[0.8125rem] font-semibold lg:inline">
                      {downloadRec?.status === 'completed'
                        ? 'Saved'
                        : downloadRec?.status === 'downloading'
                          ? `${downloadPct}%`
                          : 'Download'}
                    </span>
                  </button>
                  {downloadRec?.status === 'downloading' && (
                    <button
                      type="button"
                      onClick={() => void deleteOfflineDownload(post.id)}
                      aria-label="Cancel download"
                      className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-[var(--fb-ink-muted)] hover:bg-[var(--fb-button-hover)]"
                    >
                      <X className="h-3.5 w-3.5" />
                    </button>
                  )}
                </div>

                {/* 4. SAVE */}
                <button
                  type="button"
                  onClick={() => {
                    if (!user) {
                      useAppStore.getState().openAuthModal('Sign in to save videos');
                      return;
                    }
                    setSaveModalOpen(true);
                  }}
                  aria-label="Save video to playlist"
                  title="Save to playlist"
                  className={`flex flex-1 items-center justify-center gap-1.5 rounded-full py-2 transition-colors active:scale-95 hover:bg-[var(--fb-surface-alt)] lg:flex-none lg:border lg:border-[var(--fb-border)]/80 lg:bg-[var(--fb-surface)] lg:px-3.5 lg:py-1.5 ${
                    localSaved || inAnyPlaylist ? 'text-[var(--fb-blue)]' : 'text-[var(--fb-ink)]'
                  }`}
                >
                  <SocialBookmarkIcon
                    filled={localSaved || inAnyPlaylist}
                    className="h-[18px] w-[18px]"
                  />
                  <span className="hidden text-[0.8125rem] font-semibold lg:inline">
                    {localSaved || inAnyPlaylist ? 'Saved' : 'Save'}
                  </span>
                </button>

                {/* 5. MORE OPTIONS */}
                <button
                  type="button"
                  onClick={() => setMoreMenuOpen(true)}
                  aria-label="More options"
                  title="More options"
                  className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-[var(--fb-ink)] transition-colors active:scale-95 hover:bg-[var(--fb-surface-alt)] lg:border lg:border-[var(--fb-border)]/80 lg:bg-[var(--fb-surface)]"
                >
                  <MoreVertical className="h-[18px] w-[18px]" />
                </button>
              </div>
            </div>

            {downloadNotice && (
              <p className="mt-1.5 px-3 text-[0.75rem] font-medium text-[#E41E3F] sm:px-4 lg:px-0">
                {downloadNotice}
              </p>
            )}

            {/* Views · Date · Description Card */}
            <div className="mt-2.5 px-3 sm:px-4 lg:mt-3.5 lg:px-0">
              <div className="rounded-xl border border-[var(--fb-border)]/65 bg-[var(--fb-surface-alt)]/75 px-3.5 py-2.5 lg:bg-[var(--fb-surface)]">
                <button
                  type="button"
                  onClick={() => setDescOpen((v) => !v)}
                  className="flex w-full flex-wrap items-center gap-1.5 text-left text-[0.8125rem] font-semibold text-[var(--fb-ink)]"
                >
                  <span className="font-mono-tabular">
                    {formatCompactCount(views)} {views === 1 ? 'view' : 'views'}
                  </span>
                  <span className="text-[var(--fb-ink-muted)]">·</span>
                  <span className="text-[var(--fb-ink-muted)]">{formatRelativeTime(post.createdAt)}</span>
                  {description && (
                    <span className="ml-auto text-[0.75rem] font-bold text-[var(--fb-blue)]">
                      {descOpen ? 'Show less' : 'Show description'}
                    </span>
                  )}
                </button>

                {descOpen && description && (
                  <div
                    data-desc-scroll="true"
                    className="mt-2 max-h-36 overflow-y-auto border-t border-[var(--fb-border)]/50 pt-2 text-[0.8125rem] leading-relaxed whitespace-pre-wrap text-[var(--fb-ink)]"
                  >
                    <RichText text={description} />
                  </div>
                )}
              </div>
            </div>

            {/* Mobile Comments Preview Card (opens draggable WatchCommentsSheet) */}
            <div className="mt-2 px-3 sm:px-4 lg:hidden">
              <button
                type="button"
                onClick={() => setCommentsOpen(true)}
                className="w-full rounded-xl border border-[var(--fb-border)]/65 bg-[var(--fb-surface-alt)] px-3 py-2 text-left transition-colors hover:bg-[var(--fb-button-hover)]"
              >
                <div className="flex items-center gap-2">
                  <span className="text-[0.8125rem] font-bold text-[var(--fb-ink)]">Comments</span>
                  <span className="font-mono-tabular text-[0.75rem] font-semibold text-[var(--fb-ink-muted)]">
                    {formatCompactCount(commentsList.length)}
                  </span>
                </div>

                {topPreviewComment ? (
                  <div className="mt-1.5 flex items-center gap-2">
                    <Avatar
                      src={topPreviewComment.author.avatarUrl}
                      name={topPreviewComment.author.fullName}
                      size="xs"
                      className="h-6 w-6 shrink-0 text-[0.6875rem]"
                    />
                    <p className="min-w-0 flex-1 truncate text-[0.8125rem] text-[var(--fb-ink)]">
                      <span className="mr-1.5 font-semibold">
                        @{topPreviewComment.author.username}
                      </span>
                      <span className="text-[var(--fb-ink-muted)]">
                        {topPreviewComment.content}
                      </span>
                    </p>
                  </div>
                ) : (
                  <p className="mt-1 text-[0.75rem] text-[var(--fb-ink-muted)]">
                    Be the first to share a comment on this video.
                  </p>
                )}
              </button>
            </div>

            {/* Desktop Inline Comments Section */}
            <div className="mt-4 hidden rounded-2xl border border-[var(--fb-border)]/70 bg-[var(--fb-surface)] p-4 lg:block">
              <div className="mb-3 flex items-center gap-2">
                <h2 className="text-[0.9375rem] font-bold text-[var(--fb-ink)]">Comments</h2>
                <span className="font-mono-tabular text-[0.8125rem] font-semibold text-[var(--fb-ink-muted)]">
                  {formatCompactCount(commentsList.length)}
                </span>
              </div>
              <CommentThread
                comments={commentsList}
                isLoading={commentsQuery.isLoading}
                postAuthorId={post.authorId}
                postAuthorUsername={post.author.username}
                currentUser={user}
                onNavigateProfile={(username) => navigate('profile', { username })}
                onAddComment={(content, parentId, media) =>
                  addCommentMutation.mutate({ content, parentId, media })
                }
                isSubmitting={addCommentMutation.isPending}
                onReactComment={(id) => reactCommentMutation.mutate(id)}
                onUpdateComment={(id, content) => updateCommentMutation.mutate({ id, content })}
                onDeleteComment={(id) => deleteCommentMutation.mutate(id)}
                inputId={`desktop-watch-comment-${post.id}`}
                compact
              />
            </div>
          </div>

          {/* SECTION 8 (Mobile): Recommended Videos seamlessly below details in the same scroll feed */}
          <div className="border-t border-[var(--fb-border)]/70 lg:hidden">
            {renderSuggestionsList()}
          </div>
        </div>
      </div>

      {/* SECTION 8 (Desktop Right Sidebar): Up Next Recommended Videos */}
      <aside className="hidden h-full overflow-y-auto border-l border-[var(--fb-border)]/75 bg-[var(--fb-surface)]/45 p-4 no-scrollbar lg:block">
        <h2 className="mb-3 px-1 text-[0.875rem] font-bold tracking-tight text-[var(--fb-ink)]">
          Up next
        </h2>
        {renderSuggestionsList()}
      </aside>

      {/* Draggable Comments Bottom Sheet */}
      <WatchCommentsSheet
        open={commentsOpen}
        postId={post.id}
        postAuthorId={post.authorId}
        postAuthorUsername={post.author.username}
        comments={commentsList}
        isLoading={commentsQuery.isLoading}
        currentUser={user}
        isSubmitting={addCommentMutation.isPending}
        onNavigateProfile={(uname) => navigate('profile', { username: uname })}
        onAddComment={(content, parentId, media) =>
          addCommentMutation.mutate({ content, parentId, media })
        }
        onReactComment={(cid) => reactCommentMutation.mutate(cid)}
        onUpdateComment={(id, content) => updateCommentMutation.mutate({ id, content })}
        onDeleteComment={(id) => deleteCommentMutation.mutate(id)}
        onClose={() => setCommentsOpen(false)}
      />

      {/* Save to Playlist / Collection Modal */}
      <SaveToPlaylistModal
        open={saveModalOpen}
        postId={post.id}
        isBookmarked={localSaved}
        onToggleBookmark={() => saveMutation.mutate()}
        onClose={() => setSaveModalOpen(false)}
      />

      {/* More Options Bottom Sheet */}
      {moreMenuOpen && (
        <div
          className="fixed inset-0 z-50 flex items-end justify-center bg-black/50 sm:items-center sm:p-4"
          onClick={(e) => {
            if (e.target === e.currentTarget) setMoreMenuOpen(false);
          }}
        >
          <div
            role="dialog"
            aria-label="More video options"
            className="w-full max-w-md overflow-hidden rounded-t-3xl bg-white p-2 pb-4 text-[#0F0F0F] shadow-2xl dark:bg-[#1C1E21] dark:text-[#E4E6EB] sm:rounded-2xl sm:pb-2"
          >
            <div className="mx-auto mb-2 mt-1.5 h-1 w-10 rounded-full bg-black/15 dark:bg-white/20 sm:hidden" />

            <button
              type="button"
              onClick={() => {
                setMoreMenuOpen(false);
                setQueueOpen(true);
              }}
              className="flex w-full items-center gap-3 rounded-xl px-4 py-3 text-left text-[0.875rem] font-semibold hover:bg-black/5 dark:hover:bg-white/10"
            >
              <ListVideo className="h-4.5 w-4.5 text-[#0866FF]" />
              <span>Watch queue ({effectiveQueue.length})</span>
            </button>

            <button
              type="button"
              onClick={() => {
                addToQueue({
                  postId: post.id,
                  mediaId: entry.mediaId,
                  mediaUrl,
                  thumbnailUrl: thumbnailUrl || undefined,
                  title: titleText,
                  authorName: post.author.fullName,
                  durationSec: entry.durationSec,
                });
                setMoreMenuOpen(false);
              }}
              className="flex w-full items-center gap-3 rounded-xl px-4 py-3 text-left text-[0.875rem] font-semibold hover:bg-black/5 dark:hover:bg-white/10"
            >
              <ListPlus className="h-4.5 w-4.5" />
              <span>Add to watch queue</span>
            </button>

            <button
              type="button"
              onClick={() => {
                setMoreMenuOpen(false);
                navigate('downloads');
              }}
              className="flex w-full items-center gap-3 rounded-xl px-4 py-3 text-left text-[0.875rem] font-semibold hover:bg-black/5 dark:hover:bg-white/10"
            >
              <HardDriveDownload className="h-4.5 w-4.5" />
              <span>Offline downloads</span>
            </button>

            <button
              type="button"
              onClick={() => {
                setMoreMenuOpen(false);
                void handleShare();
              }}
              className="flex w-full items-center gap-3 rounded-xl px-4 py-3 text-left text-[0.875rem] font-semibold hover:bg-black/5 dark:hover:bg-white/10"
            >
              <Share2 className="h-4.5 w-4.5" />
              <span>Share or copy link</span>
            </button>

            <button
              type="button"
              onClick={() => {
                setMoreMenuOpen(false);
                navigate('profile', { username: post.author.username });
              }}
              className="flex w-full items-center gap-3 rounded-xl px-4 py-3 text-left text-[0.875rem] font-semibold hover:bg-black/5 dark:hover:bg-white/10"
            >
              <User className="h-4.5 w-4.5" />
              <span>View @{post.author.username}</span>
            </button>

            <button
              type="button"
              onClick={() => setMoreMenuOpen(false)}
              className="mt-1 flex w-full items-center justify-center rounded-xl bg-[#F2F2F2] px-4 py-2.5 text-[0.875rem] font-bold hover:bg-[#E5E5E5] dark:bg-[#2A2D31] dark:hover:bg-[#363A3F]"
            >
              Cancel
            </button>
          </div>
        </div>
      )}

      {/* Watch Queue Drawer Modal (accessible via 3-dots menu) */}
      <QueueDrawerModal
        open={queueOpen}
        currentPostId={post.id}
        onSelectPostId={onSelectPostId}
        onClose={() => setQueueOpen(false)}
      />
    </div>
  );
}

// ==================== AUTHENTIC TIKTOK-STYLE VERTICAL REEL SLIDE ====================
function ReelSlide({
  entry,
  isActive,
  commentsProgress = 0,
  isCommentsDragging = false,
  shouldPreload,
  muted,
  onToggleMute,
  onOpenComments,
  onCloseComments,
  onOpenSound,
}: {
  entry: VideoEntry;
  isActive: boolean;
  commentsProgress?: number;
  isCommentsDragging?: boolean;
  shouldPreload: boolean;
  muted: boolean;
  onToggleMute: () => void;
  onOpenComments: (post: PostItem) => void;
  onCloseComments: () => void;
  onOpenSound: (entry: VideoEntry) => void;
}) {
  const { post, mediaUrl, thumbnailUrl } = entry;
  const user = useAppStore((s) => s.user);
  const navigate = useAppStore((s) => s.navigate);
  const queryClient = useQueryClient();

  const videoRef = useRef<HTMLVideoElement>(null);
  const lastTapRef = useRef<number>(0);
  const singleTapTimerRef = useRef<number | null>(null);
  const holdTimerRef = useRef<number | null>(null);
  const holdOriginRef = useRef<{ x: number; y: number } | null>(null);
  const wasHoldRef = useRef(false);

  const [paused, setPaused] = useState(false);
  const [buffering, setBuffering] = useState(false);
  const [speed2x, setSpeed2x] = useState(false);
  const [progress, setProgress] = useState(0);
  const [currentTimeSec, setCurrentTimeSec] = useState(0);
  const [duration, setDuration] = useState(0);
  const [scrubbing, setScrubbing] = useState(false);
  const [captionExpanded, setCaptionExpanded] = useState(false);
  const [copied, setCopied] = useState(false);
  const [loveBurstKey, setLoveBurstKey] = useState(0);
  const [heartBursts, setHeartBursts] = useState<Array<{ id: number; xPct: number; yPct: number; rot: number }>>([]);

  const [localReaction, setLocalReaction] = useState(post.myReaction);
  const [localTotal, setLocalTotal] = useState(post.totalReactions);
  const [localSaved, setLocalSaved] = useState(post.isSaved);
  const [localFollowStatus, setLocalFollowStatus] = useState<
    'self' | 'friends' | 'outgoing' | 'incoming' | 'none'
  >(post.author.friendshipStatus ?? 'none');

  const isOwnReel = user?.id === post.authorId;
  const isFollowing = localFollowStatus === 'friends' || localFollowStatus === 'outgoing';
  const soundMeta = useMemo(() => getReelSoundMeta(post), [post]);

  useEffect(() => {
    setLocalReaction(post.myReaction);
    setLocalTotal(post.totalReactions);
    setLocalSaved(post.isSaved);
    setLocalFollowStatus(post.author.friendshipStatus ?? 'none');
  }, [post.myReaction, post.totalReactions, post.isSaved, post.author.friendshipStatus]);

  useEffect(() => {
    return () => {
      if (singleTapTimerRef.current) window.clearTimeout(singleTapTimerRef.current);
      if (holdTimerRef.current) window.clearTimeout(holdTimerRef.current);
    };
  }, []);

  const reactMutation = useMutation({
    mutationFn: (type: string) =>
      apiFetch<{ myReaction: string | null; reactionCounts: Record<string, number>; totalReactions: number }>(
        `/api/posts/${post.id}/react`,
        { method: 'POST', body: JSON.stringify({ type }) }
      ),
    onMutate: () => {
      const prevReaction = localReaction;
      const prevTotal = localTotal;
      const wasLoved = Boolean(prevReaction);
      const nextReaction = wasLoved ? null : 'love';
      const nextTotal = Math.max(0, prevTotal + (wasLoved ? -1 : 1));
      setLocalReaction(nextReaction);
      setLocalTotal(nextTotal);
      if (!wasLoved) {
        triggerHapticLight();
        setLoveBurstKey((k) => k + 1);
      }
      patchPostInCaches(queryClient, post.id, (p) => ({
        ...p,
        myReaction: nextReaction,
        totalReactions: nextTotal,
      }));
      return { prevReaction, prevTotal };
    },
    onError: (_err, _vars, ctx) => {
      if (ctx) {
        setLocalReaction(ctx.prevReaction);
        setLocalTotal(ctx.prevTotal);
        patchPostInCaches(queryClient, post.id, (p) => ({
          ...p,
          myReaction: ctx.prevReaction,
          totalReactions: ctx.prevTotal,
        }));
      }
    },
    onSuccess: (d) => {
      setLocalReaction(d.myReaction);
      setLocalTotal(d.totalReactions);
      patchPostInCaches(queryClient, post.id, (p) => ({
        ...p,
        myReaction: d.myReaction,
        totalReactions: d.totalReactions,
        reactionCounts: d.reactionCounts ?? p.reactionCounts,
      }));
    },
  });

  const saveMutation = useMutation({
    mutationFn: () =>
      apiFetch<{ isSaved: boolean }>(`/api/posts/${post.id}/save`, { method: 'POST' }),
    onMutate: () => {
      const prev = localSaved;
      const next = !prev;
      setLocalSaved(next);
      patchPostInCaches(queryClient, post.id, (p) => ({ ...p, isSaved: next }));
      return { prev };
    },
    onError: (_err, _vars, ctx) => {
      if (ctx) {
        setLocalSaved(ctx.prev);
        patchPostInCaches(queryClient, post.id, (p) => ({ ...p, isSaved: ctx.prev }));
      }
    },
    onSuccess: (d) => {
      setLocalSaved(d.isSaved);
      patchPostInCaches(queryClient, post.id, (p) => ({ ...p, isSaved: d.isSaved }));
    },
  });

  const followMutation = useMutation({
    mutationFn: async () => {
      if (isFollowing) {
        return apiFetch<{ status: 'none'; counts?: UserFollowCountsPatch[] }>(
          `/api/friends/${post.authorId}`,
          { method: 'DELETE' }
        );
      }
      if (localFollowStatus === 'incoming') {
        return apiFetch<{ status: 'friends' | 'none'; counts?: UserFollowCountsPatch[] }>(
          '/api/friends/respond',
          {
            method: 'POST',
            body: JSON.stringify({ requesterId: post.authorId, action: 'accept' }),
          }
        );
      }
      return apiFetch<{ status: 'friends' | 'outgoing'; counts?: UserFollowCountsPatch[] }>(
        '/api/friends/request',
        {
          method: 'POST',
          body: JSON.stringify({ targetUserId: post.authorId }),
        }
      );
    },
    onMutate: () => {
      const prev = localFollowStatus;
      const next =
        prev === 'friends' || prev === 'outgoing'
          ? 'none'
          : prev === 'incoming'
            ? 'friends'
            : 'outgoing';
      setLocalFollowStatus(next);
      patchAuthorFollowInCaches(queryClient, post.authorId, next);
      return { prev };
    },
    onError: (_err, _vars, ctx) => {
      if (ctx?.prev) {
        setLocalFollowStatus(ctx.prev);
        patchAuthorFollowInCaches(queryClient, post.authorId, ctx.prev);
      }
    },
    onSuccess: (res) => {
      if (res?.status) {
        setLocalFollowStatus(res.status);
        patchAuthorFollowInCaches(queryClient, post.authorId, res.status);
      }
      if (Array.isArray(res?.counts)) {
        patchUserCountsInCaches(queryClient, res.counts, user?.id);
      }
      queryClient.invalidateQueries({ queryKey: ['friends'] });
      queryClient.invalidateQueries({ queryKey: ['profile', post.author.username] });
      queryClient.invalidateQueries({
        queryKey: ['profile-follow-status', post.author.username],
      });
      queryClient.invalidateQueries({ queryKey: ['creator-suggestions'] });
      queryClient.invalidateQueries({ queryKey: ['creator-insights'] });
    },
  });

  useEffect(() => {
    const v = videoRef.current;
    if (v) v.muted = muted;
  }, [muted]);

  // Warm persistent Cache Storage for active & next reel so swiping is instant
  useEffect(() => {
    if (!shouldPreload) return;
    const t = window.setTimeout(() => {
      prefetchMediaToCache(mediaUrl).catch(() => {});
    }, isActive ? 500 : 1100);
    return () => window.clearTimeout(t);
  }, [shouldPreload, isActive, mediaUrl]);

  // Record a genuine view only after active reel playback reaches 1.5s
  const reelViewRecordedRef = useRef(false);
  useEffect(() => {
    reelViewRecordedRef.current = false;
  }, [post.id]);

  useEffect(() => {
    const v = videoRef.current;
    if (!v) return;
    if (isActive) {
      setPaused(false);
      v.muted = muted;
      v.playbackRate = 1;
      const playPromise = v.play();
      if (playPromise && typeof playPromise.catch === 'function') {
        playPromise.catch(() => {
          if (!v.muted) {
            v.muted = true;
            onToggleMute();
            v.play().catch(() => setPaused(true));
          } else {
            setPaused(true);
          }
        });
      }
    } else {
      v.pause();
      v.playbackRate = 1;
      setSpeed2x(false);
      if (v.currentTime > 0) {
        v.currentTime = 0;
      }
      setProgress(0);
      setCurrentTimeSec(0);
      setPaused(false);
    }
  }, [isActive]);

  const spawnTapHeart = (clientX: number, clientY: number, container: HTMLElement) => {
    const rect = container.getBoundingClientRect();
    const xPct =
      rect.width > 0 ? Math.max(12, Math.min(88, ((clientX - rect.left) / rect.width) * 100)) : 50;
    const yPct =
      rect.height > 0 ? Math.max(15, Math.min(82, ((clientY - rect.top) / rect.height) * 100)) : 50;
    const id = Date.now() + Math.random();
    const rot = Math.round((Math.random() - 0.5) * 28);
    setHeartBursts((prev) => [...prev.slice(-4), { id, xPct, yPct, rot }]);
    window.setTimeout(() => {
      setHeartBursts((prev) => prev.filter((b) => b.id !== id));
    }, 780);
  };

  const handleVideoPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    const target = e.target as HTMLElement | null;
    if (target?.closest('button, a, [role="slider"]')) return;
    wasHoldRef.current = false;
    holdOriginRef.current = { x: e.clientX, y: e.clientY };
    if (holdTimerRef.current) window.clearTimeout(holdTimerRef.current);
    holdTimerRef.current = window.setTimeout(() => {
      const v = videoRef.current;
      if (v && !v.paused) {
        wasHoldRef.current = true;
        v.playbackRate = 2;
        setSpeed2x(true);
      }
    }, 380);
  };

  const handleVideoPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!holdOriginRef.current || !holdTimerRef.current) return;
    const dx = Math.abs(e.clientX - holdOriginRef.current.x);
    const dy = Math.abs(e.clientY - holdOriginRef.current.y);
    if (dx > 8 || dy > 8) {
      window.clearTimeout(holdTimerRef.current);
      holdTimerRef.current = null;
      holdOriginRef.current = null;
    }
  };

  const releaseHoldSpeed = () => {
    holdOriginRef.current = null;
    if (holdTimerRef.current) {
      window.clearTimeout(holdTimerRef.current);
      holdTimerRef.current = null;
    }
    if (speed2x) {
      const v = videoRef.current;
      if (v) v.playbackRate = 1;
      setSpeed2x(false);
    }
  };

  const handleVideoClick = (e: React.MouseEvent<HTMLDivElement>) => {
    if (wasHoldRef.current) {
      wasHoldRef.current = false;
      return;
    }
    const now = Date.now();
    const el = e.currentTarget;
    const cx = e.clientX;
    const cy = e.clientY;
    if (now - lastTapRef.current < 275) {
      if (singleTapTimerRef.current) {
        window.clearTimeout(singleTapTimerRef.current);
        singleTapTimerRef.current = null;
      }
      lastTapRef.current = 0;
      spawnTapHeart(cx, cy, el);
      setLoveBurstKey((k) => k + 1);
      if (user && !localReaction) {
        reactMutation.mutate('love');
      }
      return;
    }
    lastTapRef.current = now;
    singleTapTimerRef.current = window.setTimeout(() => {
      const v = videoRef.current;
      if (!v) return;
      if (v.paused) {
        v.play().catch(() => {});
        setPaused(false);
      } else {
        v.pause();
        setPaused(true);
      }
    }, 240);
  };

  const seekToClientX = (clientX: number, barEl: HTMLDivElement) => {
    const v = videoRef.current;
    if (!v || !duration) return;
    const rect = barEl.getBoundingClientRect();
    const ratio = Math.max(0, Math.min(1, (clientX - rect.left) / rect.width));
    const nextSec = ratio * duration;
    v.currentTime = nextSec;
    setCurrentTimeSec(nextSec);
    setProgress(ratio * 100);
  };

  const handleShare = async () => {
    try {
      await navigator.clipboard.writeText(`${window.location.origin}/?post=${post.id}`);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      // Ignore clipboard failure
    }
  };

  const isLongCaption = post.content.length > 95;
  const vinylPlaying = isActive && !paused;
  const isCommentsActive = commentsProgress > 0.01;
  const stageScale = 1 - commentsProgress * 0.69;
  const stageTranslateY = commentsProgress * 10;
  const chromeOpacity = Math.max(0, Math.min(1, 1 - commentsProgress * 2.15));
  const stageTransition = isCommentsDragging
    ? 'none'
    : 'transform 360ms cubic-bezier(0.32, 0.72, 0, 1), border-radius 360ms cubic-bezier(0.32, 0.72, 0, 1)';
  const chromeTransition = isCommentsDragging
    ? 'none'
    : isCommentsActive
      ? 'opacity 180ms ease-out'
      : 'opacity 260ms ease-out 90ms';

  return (
    <div
      onClick={() => {
        if (isCommentsActive) onCloseComments();
      }}
      className="relative flex h-full w-full shrink-0 snap-start snap-always items-center justify-center overflow-hidden bg-black select-none"
    >
      <div
        onPointerDown={handleVideoPointerDown}
        onPointerMove={handleVideoPointerMove}
        onPointerUp={releaseHoldSpeed}
        onPointerCancel={releaseHoldSpeed}
        onPointerLeave={releaseHoldSpeed}
        onClick={(e) => {
          e.stopPropagation();
          handleVideoClick(e);
        }}
        style={{
          transform: `translate3d(0, ${stageTranslateY}px, 0) scale(${stageScale})`,
          transformOrigin: 'center top',
          borderRadius: isCommentsActive ? `${Math.round(28 * commentsProgress)}px` : undefined,
          transition: stageTransition,
          willChange: 'transform',
        }}
        className="relative flex h-full w-full items-center justify-center overflow-hidden bg-black md:h-[calc(100%-24px)] md:aspect-[9/16] md:max-w-[440px] md:rounded-2xl md:shadow-[0_0_60px_rgba(0,0,0,0.85)]"
      >
        <video
          ref={videoRef}
          src={mediaUrl}
          poster={thumbnailUrl || undefined}
          loop
          playsInline
          muted={muted}
          preload={shouldPreload ? 'auto' : 'metadata'}
          onWaiting={() => setBuffering(true)}
          onPlaying={() => {
            setBuffering(false);
            setPaused(false);
          }}
          onCanPlay={() => setBuffering(false)}
          onLoadedMetadata={(e) => setDuration(e.currentTarget.duration || 0)}
          onTimeUpdate={(e) => {
            const v = e.currentTarget;
            if (v.duration > 0) {
              setCurrentTimeSec(v.currentTime);
              setProgress((v.currentTime / v.duration) * 100);
            }
            if (isActive && !v.paused && !v.ended && v.currentTime >= 1.5 && !reelViewRecordedRef.current) {
              reelViewRecordedRef.current = true;
              if (!viewedVideoIdsInSession.has(post.id)) {
                viewedVideoIdsInSession.add(post.id);
                apiFetch<{ viewCount: number }>(`/api/posts/${post.id}/view`, { method: 'POST' })
                  .then((res) => {
                    patchPostInCaches(queryClient, post.id, (p) => ({
                      ...p,
                      viewCount: res.viewCount,
                    }));
                  })
                  .catch(() => {
                    viewedVideoIdsInSession.delete(post.id);
                  });
              }
            }
          }}
          className="h-full w-full bg-black object-cover"
        />

        {/* Subtle TikTok-style top & bottom luminance scrims (crossfade cleanly with transition) */}
        <div
          style={{ opacity: chromeOpacity, transition: chromeTransition }}
          className="pointer-events-none absolute inset-x-0 top-0 h-28 bg-gradient-to-b from-black/60 via-black/25 to-transparent"
          aria-hidden="true"
        />
        <div
          style={{ opacity: chromeOpacity, transition: chromeTransition }}
          className="pointer-events-none absolute inset-x-0 bottom-0 h-64 bg-gradient-to-t from-black/85 via-black/40 to-transparent"
          aria-hidden="true"
        />

        {/* Center Play indicator when paused */}
        {paused && !buffering && (
          <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
            <div className="flex h-16 w-16 items-center justify-center rounded-full bg-black/45 text-white/95 backdrop-blur-xs">
              <Play className="ml-1 h-8 w-8 fill-white" />
            </div>
          </div>
        )}

        {/* Hold-for-2x Speed indicator */}
        {speed2x && (
          <div className="pointer-events-none absolute bottom-24 left-1/2 z-20 -translate-x-1/2 rounded-full bg-black/65 px-3 py-1 text-[0.75rem] font-bold tracking-wide text-white backdrop-blur-sm">
            2x speed »
          </div>
        )}

        {buffering && isActive && (
          <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
            <Loader2 className="h-10 w-10 animate-spin text-white/90" />
          </div>
        )}

        {/* Double-tap heart bursts at tap coordinates */}
        {heartBursts.map((b) => (
          <span
            key={b.id}
            style={{ left: `${b.xPct}%`, top: `${b.yPct}%` }}
            className="animate-heart-burst pointer-events-none absolute z-20 drop-shadow-[0_6px_22px_rgba(254,44,85,0.7)]"
          >
            <span style={{ display: 'inline-block', transform: `rotate(${b.rot}deg)` }}>
              <SocialHeartIcon filled className="h-20 w-20 text-[#FE2C55]" />
            </span>
          </span>
        ))}

        {/* Scrubbing timestamp pill */}
        {scrubbing && duration > 0 && (
          <div className="pointer-events-none absolute bottom-10 left-1/2 z-30 -translate-x-1/2 rounded-full bg-black/75 px-3 py-1 font-mono-tabular text-[0.8125rem] font-bold text-white backdrop-blur-sm">
            {formatDurationClock(currentTimeSec)} / {formatDurationClock(duration)}
          </div>
        )}

        {/* ==================== TIKTOK BOTTOM-LEFT CREATOR, CAPTION & ORIGINAL SOUND ==================== */}
        <div
          style={{ opacity: chromeOpacity, transition: chromeTransition }}
          className={`absolute bottom-5 left-3.5 right-[76px] z-10 text-white ${
            isCommentsActive ? 'pointer-events-none' : ''
          }`}
          onClick={(e) => e.stopPropagation()}
        >
          {/* @username + Follow + timestamp */}
          <div className="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              onClick={() => navigate('profile', { username: post.author.username })}
              className="inline-flex max-w-full items-center gap-1 truncate text-[1rem] text-white drop-shadow hover:underline"
            >
              <span className="font-display-script truncate">@{post.author.username}</span>
              {post.author.isVerified && <VerifiedBadge size="sm" />}
            </button>
            <span className="text-[0.75rem] text-white/75 drop-shadow">
              · {formatRelativeTime(post.createdAt)}
            </span>
          </div>

          {/* Caption with clickable blue hashtags + expand */}
          {post.content && (
            <div className="mt-1.5">
              <p
                className={`whitespace-pre-wrap text-[0.875rem] leading-[1.38] text-white/95 drop-shadow ${
                  captionExpanded ? 'max-h-36 overflow-y-auto no-scrollbar' : 'line-clamp-2'
                }`}
              >
                <RichText
                  text={post.content}
                  hashtagClassName="font-semibold text-[#60A5FA] hover:underline"
                />
              </p>
              {isLongCaption && (
                <button
                  type="button"
                  onClick={() => setCaptionExpanded((v) => !v)}
                  className="mt-0.5 text-[0.75rem] font-bold text-white/80 hover:text-white"
                >
                  {captionExpanded ? 'less' : 'more'}
                </button>
              )}
            </div>
          )}

          {/* TikTok-style Sound / Original Sound Attribution Marquee */}
          <button
            type="button"
            onClick={() => onOpenSound(entry)}
            aria-label={`Open sound: ${soundMeta.title}`}
            className="mt-2.5 flex max-w-full items-center gap-2 text-left text-white/95 hover:opacity-90"
          >
            <Music className="h-3.5 w-3.5 shrink-0 text-white drop-shadow" />
            <div className="min-w-0 flex-1 overflow-hidden">
              <div
                className="animate-sound-marquee whitespace-nowrap text-[0.8125rem] font-medium drop-shadow"
                style={{ animationPlayState: vinylPlaying ? 'running' : 'paused' }}
              >
                <span className="pr-8">{soundMeta.title}</span>
                <span className="pr-8" aria-hidden="true">
                  {soundMeta.title}
                </span>
              </div>
            </div>
          </button>
        </div>

        {/* ==================== TIKTOK RIGHT-SIDE VERTICAL ACTION RAIL ==================== */}
        <div
          style={{ opacity: chromeOpacity, transition: chromeTransition }}
          className={`absolute bottom-5 right-2.5 z-10 flex flex-col items-center gap-4 text-white ${
            isCommentsActive ? 'pointer-events-none' : ''
          }`}
          onClick={(e) => e.stopPropagation()}
        >
          {/* 1. Creator Avatar + Overlapping Pink-Red '+' Follow Badge */}
          <div className="relative mb-1.5">
            <button
              type="button"
              onClick={() => navigate('profile', { username: post.author.username })}
              aria-label={`View ${post.author.fullName}'s profile`}
              className="block rounded-full ring-2 ring-white shadow-md transition-transform active:scale-95"
            >
              <Avatar
                src={post.author.avatarUrl}
                name={post.author.fullName}
                size="md"
                className="h-11 w-11"
              />
            </button>
            {!isOwnReel && (
              <button
                type="button"
                disabled={followMutation.isPending}
                onClick={() => {
                  if (!user) {
                    useAppStore.getState().openAuthModal('Sign in to follow creators');
                    return;
                  }
                  followMutation.mutate();
                }}
                aria-label={isFollowing ? `Following ${post.author.fullName}` : `Follow ${post.author.fullName}`}
                title={isFollowing ? 'Following' : 'Follow'}
                className={`absolute -bottom-2 left-1/2 flex h-5 w-5 -translate-x-1/2 items-center justify-center rounded-full shadow-md transition-transform active:scale-90 ${
                  isFollowing
                    ? 'bg-white text-[#050505]'
                    : 'bg-[#FE2C55] text-white'
                }`}
              >
                {isFollowing ? (
                  <Check className="h-3 w-3 stroke-[3]" />
                ) : (
                  <Plus className="h-3.5 w-3.5 stroke-[3]" />
                )}
              </button>
            )}
          </div>

          {/* 2. Heart Like + Count */}
          <button
            type="button"
            onClick={() => {
              if (!user) {
                useAppStore.getState().openAuthModal('Sign in to like reels');
                return;
              }
              reactMutation.mutate(localReaction || 'love');
            }}
            aria-label={localReaction ? 'Unlike reel' : 'Like reel'}
            className="flex flex-col items-center gap-0.5 transition-transform active:scale-90"
          >
            <span className={localReaction ? 'text-[#FE2C55] drop-shadow' : 'text-white drop-shadow'}>
              <AnimatedHeartIcon
                filled={Boolean(localReaction)}
                burstKey={loveBurstKey}
                className="h-[30px] w-[30px]"
              />
            </span>
            <span className="text-[0.75rem] font-semibold font-mono-tabular drop-shadow">
              {formatCompactCount(localTotal)}
            </span>
          </button>

          {/* 3. Comment + Count */}
          <button
            type="button"
            onClick={() => onOpenComments(post)}
            aria-label="Comments"
            className="flex flex-col items-center gap-0.5 transition-transform active:scale-90"
          >
            <SocialCommentIcon filled className="h-[29px] w-[29px] drop-shadow" />
            <span className="text-[0.75rem] font-semibold font-mono-tabular drop-shadow">
              {formatCompactCount(post.commentCount)}
            </span>
          </button>

          {/* 4. Bookmark / Save (Icon-only) */}
          <button
            type="button"
            onClick={() => {
              if (!user) {
                useAppStore.getState().openAuthModal('Sign in to save reels');
                return;
              }
              saveMutation.mutate();
            }}
            aria-label={localSaved ? 'Remove bookmark' : 'Save reel'}
            title={localSaved ? 'Saved' : 'Save'}
            className={`flex flex-col items-center transition-transform active:scale-90 ${
              localSaved ? 'text-[#FACE15]' : 'text-white'
            }`}
          >
            <SocialBookmarkIcon filled={localSaved} className="h-[28px] w-[28px] drop-shadow" />
          </button>

          {/* 5. Share (Icon-only) */}
          <button
            type="button"
            onClick={handleShare}
            aria-label={copied ? 'Link copied' : 'Share reel'}
            title={copied ? 'Link copied' : 'Share'}
            className="flex flex-col items-center transition-transform active:scale-90"
          >
            {copied ? (
              <Check className="h-[27px] w-[27px] text-[#45BD62] drop-shadow" />
            ) : (
              <SocialShareIcon filled className="h-[27px] w-[27px] drop-shadow" />
            )}
          </button>

          {/* 6. Spinning TikTok Vinyl Audio Disc + Floating Music Notes */}
          <button
            type="button"
            onClick={() => onOpenSound(entry)}
            aria-label={`Sound: ${soundMeta.title}`}
            title={soundMeta.title}
            className="relative mt-1 flex h-11 w-11 items-center justify-center transition-transform active:scale-95"
          >
            {vinylPlaying && (
              <>
                <span
                  aria-hidden="true"
                  className="animate-music-note-1 pointer-events-none absolute -top-1 left-0 text-[0.8125rem] font-bold text-white/90 drop-shadow"
                >
                  ♪
                </span>
                <span
                  aria-hidden="true"
                  className="animate-music-note-2 pointer-events-none absolute top-1 -left-1.5 text-[0.75rem] font-bold text-white/80 drop-shadow"
                >
                  ♫
                </span>
              </>
            )}
            <span
              className="animate-vinyl-spin flex h-11 w-11 items-center justify-center rounded-full bg-[radial-gradient(circle_at_center,#111_0%,#2d2d2d_38%,#141414_62%,#383838_80%,#111_100%)] p-[9px] ring-1 ring-white/25 shadow-[0_2px_10px_rgba(0,0,0,0.65)]"
              style={{ animationPlayState: vinylPlaying ? 'running' : 'paused' }}
            >
              <Avatar
                src={soundMeta.creatorAvatar}
                name={soundMeta.creatorName}
                size="xs"
                className="h-[24px] w-[24px] ring-1 ring-black/60"
              />
            </span>
          </button>
        </div>

        {/* Interactive bottom TikTok progress scrubber */}
        <div
          role="slider"
          aria-label="Video progress"
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={Math.round(progress)}
          onClick={(e) => {
            e.stopPropagation();
            seekToClientX(e.clientX, e.currentTarget);
          }}
          onPointerDown={(e) => {
            e.stopPropagation();
            setScrubbing(true);
            e.currentTarget.setPointerCapture(e.pointerId);
            seekToClientX(e.clientX, e.currentTarget);
          }}
          onPointerMove={(e) => {
            if (!scrubbing) return;
            e.stopPropagation();
            seekToClientX(e.clientX, e.currentTarget);
          }}
          onPointerUp={(e) => {
            if (scrubbing) {
              e.stopPropagation();
              setScrubbing(false);
            }
          }}
          className="group absolute inset-x-0 bottom-0 z-20 flex h-5 cursor-pointer items-end touch-none"
        >
          <div
            className={`relative w-full bg-white/30 transition-all ${
              scrubbing ? 'h-[5px]' : 'h-[2.5px] group-hover:h-[5px]'
            }`}
          >
            <div
              className="relative h-full bg-white transition-[width] duration-75"
              style={{ width: `${progress}%` }}
            >
              <span
                className={`absolute right-0 top-1/2 h-2.5 w-2.5 -translate-y-1/2 translate-x-1/2 rounded-full bg-white shadow transition-opacity ${
                  scrubbing ? 'opacity-100' : 'opacity-0 group-hover:opacity-100'
                }`}
              />
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

// ==================== MAIN YOUTUBE-FORMAT WATCH / REELS VIEW ====================
export function ReelsView({ section = 'videos' }: { section?: MediaTab }) {
  const user = useAppStore((s) => s.user);
  const navigate = useAppStore((s) => s.navigate);
  const leaveReels = useAppStore((s) => s.leaveReels);
  const openCreate = useAppStore((s) => s.openCreate);
  const miniPlayer = useAppStore((s) => s.miniPlayer);
  const setMiniPlayer = useAppStore((s) => s.setMiniPlayer);
  const pendingWatchPostId = useAppStore((s) => s.pendingWatchPostId);
  const pendingWatchFormat = useAppStore((s) => s.pendingWatchFormat);
  const pendingVideoTab = useAppStore((s) => s.pendingVideoTab);
  const clearPendingWatchPostId = useAppStore((s) => s.clearPendingWatchPostId);
  const clearPendingVideoTab = useAppStore((s) => s.clearPendingVideoTab);
  const setWatchPlayerOpen = useAppStore((s) => s.setWatchPlayerOpen);
  const queryClient = useQueryClient();

  const reelContainerRef = useRef<HTMLDivElement>(null);
  const slideRefs = useRef<Array<HTMLDivElement | null>>([]);
  const commentsSheetRef = useRef<HTMLDivElement>(null);
  const sheetDragStartRef = useRef<{ y: number; time: number } | null>(null);
  const closeTimerRef = useRef<number | null>(null);
  const openRafRef = useRef<number | null>(null);
  const playbackSnapshotRef = useRef<{ currentTime: number; muted: boolean }>({
    currentTime: 0,
    muted: false,
  });

  const activeTab: MediaTab = section;
  const [watchingEntry, setWatchingEntry] = useState<VideoEntry | null>(null);
  const [watchInitialTime, setWatchInitialTime] = useState(0);
  const [activeReelIdx, setActiveReelIdx] = useState(0);
  const [muted, setMuted] = useState(true);

  // Reels Comments (paired mounted post + animated expanded flag + interactive drag offset) & Sound sheet
  const [commentPost, setCommentPost] = useState<PostItem | null>(null);
  const [commentsExpanded, setCommentsExpanded] = useState(false);
  const [sheetDragY, setSheetDragY] = useState(0);
  const [sheetDragging, setSheetDragging] = useState(false);
  const [soundDrawerEntry, setSoundDrawerEntry] = useState<VideoEntry | null>(null);

  const openReelComments = useCallback((post: PostItem) => {
    if (closeTimerRef.current) {
      window.clearTimeout(closeTimerRef.current);
      closeTimerRef.current = null;
    }
    if (openRafRef.current) {
      window.cancelAnimationFrame(openRafRef.current);
      openRafRef.current = null;
    }
    setSheetDragY(0);
    setSheetDragging(false);
    setCommentPost(post);
    openRafRef.current = window.requestAnimationFrame(() => {
      openRafRef.current = window.requestAnimationFrame(() => {
        setCommentsExpanded(true);
        openRafRef.current = null;
      });
    });
  }, []);

  const closeReelComments = useCallback(() => {
    if (openRafRef.current) {
      window.cancelAnimationFrame(openRafRef.current);
      openRafRef.current = null;
    }
    setSheetDragY(0);
    setSheetDragging(false);
    setCommentsExpanded(false);
    if (closeTimerRef.current) {
      window.clearTimeout(closeTimerRef.current);
    }
    closeTimerRef.current = window.setTimeout(() => {
      setCommentPost(null);
      closeTimerRef.current = null;
    }, 380);
  }, []);

  useEffect(() => {
    return () => {
      if (closeTimerRef.current) window.clearTimeout(closeTimerRef.current);
      if (openRafRef.current) window.cancelAnimationFrame(openRafRef.current);
    };
  }, []);

  // Honor pending Videos/Reels sub-tab navigation
  useEffect(() => {
    if (!pendingVideoTab) return;
    setWatchingEntry(null);
    if (pendingVideoTab !== section) {
      clearPendingVideoTab();
      navigate(pendingVideoTab === 'reels' ? 'reels' : 'video');
      return;
    }
    if (pendingVideoTab === 'reels') {
      setActiveReelIdx(0);
      window.setTimeout(() => {
        reelContainerRef.current?.scrollTo({ top: 0, behavior: 'instant' as ScrollBehavior });
      }, 40);
    }
    clearPendingVideoTab();
  }, [pendingVideoTab, section, navigate, clearPendingVideoTab]);

  // Dismiss Reels comments smoothly on Escape key
  useEffect(() => {
    if (!commentsExpanded) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') closeReelComments();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [commentsExpanded, closeReelComments]);

  const targetMediaFormat = section === 'reels' ? 'reel' : 'video';
  const { data, isLoading, isError, refetch } = useQuery({
    queryKey: section === 'reels' ? REELS_ONLY_FEED_QUERY_KEY : VIDEOS_ONLY_FEED_QUERY_KEY,
    queryFn: () => fetchVideosFeed<PostItem>(undefined, targetMediaFormat),
    placeholderData: (previousData) =>
      previousData ?? getSeededVideosFromCache<PostItem>(queryClient, { mediaFormat: targetMediaFormat }),
    retry: 1,
    retryDelay: 800,
  });

  const allEntries: VideoEntry[] = useMemo(() => {
    const items: VideoEntry[] = [];
    for (const post of data?.posts || []) {
      const vids = post.media.filter((m) => m.mediaType === 'video');
      for (const v of vids) {
        items.push({
          post,
          mediaUrl: v.url,
          thumbnailUrl: v.thumbnailUrl || '',
          mediaId: v.id,
          mediaCaption: (v.caption || '').trim().toLowerCase(),
          durationSec: v.durationSec,
          width: v.width,
          height: v.height,
          allowDownloads: v.allowDownloads ?? true,
          subtitles: v.subtitles || [],
        });
      }
    }
    return items;
  }, [data?.posts]);

  const videoEntries = useMemo(
    () => allEntries.filter((e) => e.mediaCaption !== 'reel'),
    [allEntries]
  );

  const reelEntries = useMemo(
    () => allEntries.filter((e) => e.mediaCaption === 'reel'),
    [allEntries]
  );

  // Keep IntersectionObserver active in Reels snap mode (paused when reframed for comments)
  useEffect(() => {
    if (activeTab !== 'reels' || watchingEntry || commentPost) return;
    const root = reelContainerRef.current;
    if (!root || reelEntries.length === 0) return;

    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (entry.isIntersecting && entry.intersectionRatio >= 0.6) {
            const idxAttr = entry.target.getAttribute('data-reel-index');
            if (idxAttr !== null) {
              setActiveReelIdx(Number(idxAttr));
            }
          }
        }
      },
      { root, threshold: [0.6, 0.85] }
    );

    slideRefs.current.forEach((el) => {
      if (el) observer.observe(el);
    });

    return () => observer.disconnect();
  }, [activeTab, watchingEntry, commentPost, reelEntries.length]);

  const jumpToReelIndex = useCallback(
    (nextIdx: number) => {
      const clamped = Math.max(0, Math.min(reelEntries.length - 1, nextIdx));
      setActiveReelIdx(clamped);
      slideRefs.current[clamped]?.scrollIntoView({ behavior: 'smooth' });
    },
    [reelEntries.length]
  );

  // Desktop ArrowUp / ArrowDown navigation in TikTok Reels mode
  useEffect(() => {
    if (activeTab !== 'reels' || watchingEntry || commentPost || soundDrawerEntry) {
      return;
    }
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'ArrowDown') {
        e.preventDefault();
        jumpToReelIndex(activeReelIdx + 1);
      } else if (e.key === 'ArrowUp') {
        e.preventDefault();
        jumpToReelIndex(activeReelIdx - 1);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [activeTab, watchingEntry, commentPost, soundDrawerEntry, activeReelIdx, jumpToReelIndex]);

  // Sync full-screen Watch player visibility so mobile bottom navigation hides while watching
  useEffect(() => {
    setWatchPlayerOpen(Boolean(watchingEntry));
    return () => setWatchPlayerOpen(false);
  }, [watchingEntry, setWatchPlayerOpen]);

  // Open target Video or Reel when navigating from Home feed or Mini-Player
  useEffect(() => {
    if (!pendingWatchPostId) return;

    const openMatchedEntry = (match: VideoEntry) => {
      const fromMini = Boolean(miniPlayer && miniPlayer.postId === match.post.id);
      const isReel =
        !fromMini &&
        (match.mediaCaption === 'reel' ||
          (match.mediaCaption === '' && pendingWatchFormat === 'reel'));

      if (isReel) {
        if (section !== 'reels') {
          navigate('reels', { watchPostId: match.post.id, watchFormat: 'reel' });
          return;
        }
        const reelIdx = Math.max(
          0,
          reelEntries.findIndex((r) => r.post.id === match.post.id && r.mediaId === match.mediaId)
        );
        setWatchingEntry(null);
        setActiveReelIdx(reelIdx);
        setMiniPlayer(null);
        clearPendingWatchPostId();
        window.setTimeout(() => {
          slideRefs.current[reelIdx]?.scrollIntoView({ behavior: 'instant' as ScrollBehavior });
        }, 50);
        return;
      }

      if (section !== 'videos') {
        navigate('video', { watchPostId: match.post.id, watchFormat: 'video' });
        return;
      }

      const resumeAt = fromMini && miniPlayer ? miniPlayer.currentTime : 0;
      setWatchInitialTime(resumeAt);
      setWatchingEntry(match);
      setMiniPlayer(null);
      clearPendingWatchPostId();
    };

    const match = allEntries.find((e) => e.post.id === pendingWatchPostId);
    if (match) {
      openMatchedEntry(match);
      return;
    }

    if (isLoading) return;

    let cancelled = false;
    apiFetch<{ post: PostItem }>(`/api/posts/${pendingWatchPostId}`)
      .then((res) => {
        if (cancelled) return;
        const vid = res.post.media.find((m) => m.mediaType === 'video');
        if (!vid) {
          clearPendingWatchPostId();
          return;
        }
        openMatchedEntry({
          post: res.post,
          mediaUrl: vid.url,
          thumbnailUrl: vid.thumbnailUrl || '',
          mediaId: vid.id,
          mediaCaption: (vid.caption || '').trim().toLowerCase(),
          durationSec: vid.durationSec,
          width: vid.width,
          height: vid.height,
          allowDownloads: vid.allowDownloads ?? true,
          subtitles: vid.subtitles || [],
        });
      })
      .catch(() => {
        if (!cancelled) clearPendingWatchPostId();
      });

    return () => {
      cancelled = true;
    };
  }, [
    pendingWatchPostId,
    pendingWatchFormat,
    allEntries,
    reelEntries,
    isLoading,
    miniPlayer,
    setMiniPlayer,
    clearPendingWatchPostId,
  ]);

  // Keep latest active watching entry in a ref so switching tabs docks into Mini-Player
  const latestWatchRef = useRef<VideoEntry | null>(null);
  latestWatchRef.current = watchingEntry;
  useEffect(() => {
    return () => {
      const active = latestWatchRef.current;
      if (!active) return;
      const snap = playbackSnapshotRef.current;
      setMiniPlayer({
        postId: active.post.id,
        mediaId: active.mediaId,
        mediaUrl: active.mediaUrl,
        thumbnailUrl: active.thumbnailUrl || undefined,
        title: getVideoTitle(active.post),
        authorName: active.post.author.fullName,
        authorUsername: active.post.author.username,
        authorAvatar: active.post.author.avatarUrl,
        currentTime: snap.currentTime,
        muted: snap.muted,
      });
    };
  }, [setMiniPlayer]);

  // Reels Comments Drawer Queries & Mutations
  const drawerCommentsQuery = useQuery({
    queryKey: ['comments', commentPost?.id],
    queryFn: () =>
      apiFetch<{ comments: ThreadComment[] }>(`/api/posts/${commentPost!.id}/comments`),
    enabled: Boolean(commentPost),
  });

  const drawerAddComment = useMutation({
    mutationFn: ({
      content,
      parentId,
      media,
    }: {
      content: string;
      parentId: number | null;
      media?: CommentMediaPayload;
    }) =>
      apiFetch<{ comment: ThreadComment }>(`/api/posts/${commentPost!.id}/comments`, {
        method: 'POST',
        body: JSON.stringify({
          content,
          parentId,
          ...(media ? { mediaUrl: media.mediaUrl, mediaType: media.mediaType } : {}),
        }),
      }),
    onSuccess: (res) => {
      if (!commentPost || !res?.comment) return;
      const pid = commentPost.id;
      const existing = queryClient.getQueryData<{ comments?: ThreadComment[] }>([
        'comments',
        pid,
      ])?.comments;
      const alreadyPresent = Boolean(existing?.some((c) => c.id === res.comment.id));
      upsertCommentInCache(queryClient, pid, res.comment);
      if (!alreadyPresent) {
        setCommentPost((prev) => (prev ? { ...prev, commentCount: prev.commentCount + 1 } : prev));
        patchPostInCaches(queryClient, pid, (p) => ({
          ...p,
          commentCount: p.commentCount + 1,
        }));
      }
    },
  });

  const drawerReactComment = useMutation({
    mutationFn: (commentId: number) =>
      apiFetch<{ reactionCount: number; myReaction: boolean }>(
        `/api/comments/${commentId}/react`,
        { method: 'POST' }
      ),
    onSuccess: (data, commentId) => {
      patchCommentReactionInCache(
        queryClient,
        commentPost?.id,
        commentId,
        data.reactionCount,
        data.myReaction
      );
    },
  });

  const drawerUpdateComment = useMutation({
    mutationFn: ({ id, content }: { id: number; content: string }) =>
      apiFetch(`/api/comments/${id}`, {
        method: 'PATCH',
        body: JSON.stringify({ content }),
      }),
    onSuccess: (_data, vars) => {
      if (commentPost?.id) {
        updateCommentInCache(queryClient, commentPost.id, vars.id, vars.content);
      }
    },
  });

  const drawerDeleteComment = useMutation({
    mutationFn: (id: number) => apiFetch(`/api/comments/${id}`, { method: 'DELETE' }),
    onSuccess: (_data, id) => {
      if (!commentPost?.id) return;
      const pid = commentPost.id;
      const existing = queryClient.getQueryData<{ comments?: ThreadComment[] }>([
        'comments',
        pid,
      ])?.comments;
      const wasPresent = Boolean(existing?.some((c) => c.id === id));
      removeCommentFromCache(queryClient, pid, id);
      if (wasPresent) {
        setCommentPost((prev) =>
          prev ? { ...prev, commentCount: Math.max(0, prev.commentCount - 1) } : prev
        );
        patchPostInCaches(queryClient, pid, (p) => ({
          ...p,
          commentCount: Math.max(0, p.commentCount - 1),
        }));
      }
    },
  });

  const openUploadFor = (fmt: 'video' | 'reel', presetSound = '') => {
    openCreate({ mode: fmt, presetSound });
  };

  const handleToggleMute = useCallback(() => setMuted((m) => !m), []);

  const openWatchByPostId = useCallback(
    (targetPostId: number) => {
      const match = videoEntries.find((e) => e.post.id === targetPostId);
      if (match) {
        setWatchInitialTime(0);
        setWatchingEntry(match);
        return;
      }
      apiFetch<{ post: PostItem }>(`/api/posts/${targetPostId}`)
        .then((res) => {
          const converted = postToVideoEntry(res.post);
          if (converted && converted.mediaCaption !== 'reel') {
            setWatchInitialTime(0);
            setWatchingEntry(converted);
          }
        })
        .catch(() => {});
    },
    [videoEntries]
  );

  // Full Watch Page when a video is clicked
  if (watchingEntry) {
    const suggestions = videoEntries.filter(
      (e) => !(e.post.id === watchingEntry.post.id && e.mediaId === watchingEntry.mediaId)
    );
    return (
      <YouTubeWatchView
        entry={watchingEntry}
        suggestions={suggestions}
        initialTime={watchInitialTime}
        playbackSnapshotRef={playbackSnapshotRef}
        onSelectSuggestion={(next) => {
          setWatchInitialTime(0);
          setWatchingEntry(next);
        }}
        onSelectPostId={openWatchByPostId}
        onMinimize={(snapshot) => {
          setMiniPlayer({
            postId: watchingEntry.post.id,
            mediaId: watchingEntry.mediaId,
            mediaUrl: watchingEntry.mediaUrl,
            thumbnailUrl: watchingEntry.thumbnailUrl || undefined,
            title: getVideoTitle(watchingEntry.post),
            authorName: watchingEntry.post.author.fullName,
            authorUsername: watchingEntry.post.author.username,
            authorAvatar: watchingEntry.post.author.avatarUrl,
            currentTime: snapshot.currentTime,
            muted: snapshot.muted,
          });
          latestWatchRef.current = null;
          setWatchingEntry(null);
        }}
        onBack={() => {
          latestWatchRef.current = null;
          setMiniPlayer(null);
          setWatchingEntry(null);
        }}
      />
    );
  }

  const isReelsMode = activeTab === 'reels';

  return (
    <div
      className={`relative flex w-full flex-col ${
        isReelsMode
          ? 'h-[100dvh] overflow-hidden bg-black md:h-[calc(100dvh-56px)]'
          : 'min-h-[100dvh] bg-[var(--fb-canvas)] text-[var(--fb-ink)] md:min-h-[calc(100dvh-56px)]'
      }`}
    >
      {/* TOP NAVIGATION BAR: Full-bleed transparent TikTok overlay in Reels mode (fades seamlessly with comments), clean bar in Videos mode */}
      <header
        style={
          isReelsMode
            ? {
                opacity: commentsExpanded
                  ? Math.max(
                      0,
                      1 -
                        (1 - sheetDragY / Math.max(1, commentsSheetRef.current?.offsetHeight || 480)) *
                          2.15
                    )
                  : 1,
                transition: sheetDragging
                  ? 'none'
                  : commentsExpanded
                    ? 'opacity 180ms ease-out'
                    : 'opacity 260ms ease-out 90ms',
              }
            : undefined
        }
        className={
          isReelsMode
            ? 'pointer-events-none absolute inset-x-0 top-0 z-30 flex h-[calc(54px+env(safe-area-inset-top,0px))] items-center justify-between px-3.5 pt-[env(safe-area-inset-top,0px)] text-white sm:px-6 md:h-[54px] md:pt-0'
            : 'sticky top-0 z-30 flex h-[52px] w-full shrink-0 items-center justify-between border-b border-[var(--fb-border)] bg-[var(--fb-surface)] px-3 text-[var(--fb-ink)] transition-colors sm:px-6 md:top-14'
        }
      >
        {isReelsMode ? (
          <>
            <div
              aria-hidden={Boolean(commentPost)}
              className={`${commentPost ? 'pointer-events-none' : 'pointer-events-auto'} flex w-20 items-center`}
            >
              <button
                type="button"
                tabIndex={commentPost ? -1 : 0}
                onClick={leaveReels}
                aria-label="Go back"
                title="Back"
                className="flex h-9 w-9 items-center justify-center rounded-full bg-black/40 text-white backdrop-blur-sm transition-[background-color,transform] duration-150 hover:bg-black/65 active:scale-90"
              >
                <ArrowLeft className="h-5 w-5" />
              </button>
            </div>
            <div
              aria-hidden={Boolean(commentPost)}
              className={`${commentPost ? 'pointer-events-none' : 'pointer-events-auto'} flex items-center`}
            >
              <button
                type="button"
                tabIndex={commentPost ? -1 : 0}
                onClick={() => {
                  setActiveReelIdx(0);
                  reelContainerRef.current?.scrollTo({ top: 0, behavior: 'smooth' });
                }}
                className="relative py-1 text-[1rem] font-bold text-white drop-shadow"
              >
                Reels
              </button>
            </div>
            <div
              aria-hidden={Boolean(commentPost)}
              className={`${commentPost ? 'pointer-events-none' : 'pointer-events-auto'} flex w-20 items-center justify-end gap-2`}
            >
              <button
                type="button"
                onClick={handleToggleMute}
                aria-label={muted ? 'Unmute playback' : 'Mute playback'}
                className="flex h-9 w-9 items-center justify-center rounded-full bg-black/40 text-white backdrop-blur-sm transition-colors hover:bg-black/65"
              >
                {muted ? <VolumeX className="h-4 w-4" /> : <Volume2 className="h-4 w-4" />}
              </button>
              {user && (
                <button
                  type="button"
                  onClick={() => openUploadFor('reel')}
                  aria-label="Upload reel"
                  title="Upload reel"
                  className="flex h-9 w-9 items-center justify-center rounded-full bg-white text-[#050505] shadow transition-transform active:scale-95 hover:bg-white/90"
                >
                  <Plus className="h-5 w-5 stroke-[2.5]" />
                </button>
              )}
            </div>
          </>
        ) : (
          <>
            <div className="flex items-center gap-2">
              <WatchVideoIcon className="h-[22px] w-[22px] text-[var(--fb-ink)]" />
              <h1 className="text-[1.0625rem] font-bold tracking-[-0.015em]">Videos</h1>
            </div>

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => navigate('downloads')}
                aria-label="Offline downloads"
                title="Offline downloads"
                className="flex h-9 w-9 items-center justify-center rounded-full bg-[var(--fb-button)] text-[var(--fb-ink)] transition-colors hover:bg-[var(--fb-button-hover)]"
              >
                <HardDriveDownload className="h-4 w-4 text-[#22C55E]" />
              </button>

              <button
                type="button"
                onClick={handleToggleMute}
                aria-label={muted ? 'Unmute playback' : 'Mute playback'}
                className="flex h-9 w-9 items-center justify-center rounded-full bg-[var(--fb-button)] text-[var(--fb-ink)] transition-colors hover:bg-[var(--fb-button-hover)]"
              >
                {muted ? <VolumeX className="h-4 w-4" /> : <Volume2 className="h-4 w-4" />}
              </button>

              {user && (
                <button
                  type="button"
                  onClick={() => openUploadFor('video')}
                  className="inline-flex items-center gap-1.5 rounded-full bg-[var(--fb-blue)] px-3.5 py-1.5 text-[0.8125rem] font-bold text-white transition-colors active:scale-95 hover:bg-[var(--fb-blue-hover)]"
                >
                  <Plus className="h-4 w-4 stroke-[2.6]" />
                  <span>Upload</span>
                </button>
              )}
            </div>
          </>
        )}
      </header>

      {/* BODY CONTENT */}
      {isLoading ? (
        <div
          className={`flex flex-1 flex-col items-center justify-center gap-3 py-20 ${
            isReelsMode ? 'text-white/80' : 'text-[var(--fb-ink-muted)]'
          }`}
        >
          <Loader2 className="h-8 w-8 animate-spin" />
          <p className="text-sm font-medium">
            Loading {isReelsMode ? 'reels' : 'videos'}...
          </p>
        </div>
      ) : isError ? (
        <div
          className={`flex flex-1 flex-col items-center justify-center gap-3 px-6 py-20 text-center ${
            isReelsMode ? 'text-white' : 'text-[var(--fb-ink)]'
          }`}
        >
          <p className="text-sm opacity-80">Unable to load right now.</p>
          <button
            type="button"
            onClick={() => refetch()}
            className="rounded-full bg-[var(--fb-blue)] px-5 py-2 text-sm font-bold text-white hover:bg-[var(--fb-blue-hover)]"
          >
            Try again
          </button>
        </div>
      ) : activeTab === 'videos' ? (
        /* ==================== FULL-SCREEN YOUTUBE VIDEOS FEED ==================== */
        <div className="w-full pb-4 sm:px-3 sm:pt-3">
          {videoEntries.length === 0 ? (
            <div className="mx-3 mt-6 flex flex-col items-center justify-center gap-4 rounded-2xl border border-[var(--fb-border)] bg-[var(--fb-surface)] px-6 py-14 text-center sm:mx-auto sm:max-w-lg">
              <div className="flex h-16 w-16 items-center justify-center rounded-full bg-[var(--fb-button)] text-[var(--fb-ink)]">
                <WatchVideoIcon className="h-8 w-8" />
              </div>
              <div>
                <h2 className="text-[1.1875rem] font-bold">No videos yet</h2>
                <p className="mt-1 max-w-sm text-[0.875rem] text-[#606060] dark:text-[#AAAAAA]">
                  Upload a video (MP4, MOV, WebM up to 150MB) to watch it autoplay as you scroll.
                </p>
              </div>
              {user && (
                <button
                  type="button"
                  onClick={() => openUploadFor('video')}
                  className="inline-flex items-center gap-2 rounded-full bg-[#0866FF] px-5 py-2.5 text-[0.875rem] font-bold text-white hover:bg-[#075CE6]"
                >
                  <Upload className="h-4 w-4" />
                  <span>Upload Video</span>
                </button>
              )}
            </div>
          ) : (
            <div className="grid grid-cols-1 gap-0 sm:grid-cols-2 sm:gap-3 lg:grid-cols-3 xl:grid-cols-4">
              {videoEntries.map((entry) => (
                <YouTubeVideoCard
                  key={`vid-${entry.post.id}-${entry.mediaId}`}
                  entry={entry}
                  muted={muted}
                  onToggleMute={handleToggleMute}
                  onOpenWatch={(selected) => {
                    setWatchInitialTime(0);
                    setMiniPlayer(null);
                    setWatchingEntry(selected);
                  }}
                />
              ))}
            </div>
          )}

        </div>
      ) : reelEntries.length === 0 ? (
        <div className="flex flex-1 flex-col items-center justify-center gap-4 px-6 text-center text-white">
          <div className="flex h-16 w-16 items-center justify-center rounded-full bg-white/10">
            <Film className="h-8 w-8 text-white" />
          </div>
          <div>
            <h2 className="text-[1.25rem] font-bold">No reels yet</h2>
            <p className="mt-1 max-w-xs text-[0.875rem] text-white/75">
              Upload your first vertical reel (MP4, MOV, WebM up to 150MB) and swipe smoothly.
            </p>
          </div>
          {user && (
            <button
              type="button"
              onClick={() => openUploadFor('reel')}
              className="inline-flex items-center gap-2 rounded-full bg-[#FF0033] px-6 py-2.5 text-[0.9375rem] font-bold text-white transition-colors hover:bg-[#E0002D]"
            >
              <Upload className="h-4 w-4" />
              <span>Upload Reel</span>
            </button>
          )}
        </div>
      ) : (() => {
        const sheetHeight = commentsSheetRef.current?.offsetHeight || 480;
        const reframeProgress = commentsExpanded
          ? Math.max(0, Math.min(1, 1 - sheetDragY / Math.max(1, sheetHeight)))
          : 0;
        return (
        <div className="relative flex-1 overflow-hidden bg-black">
          <div
            ref={reelContainerRef}
            className={`h-full w-full no-scrollbar ${
              commentPost
                ? 'overflow-y-hidden'
                : 'snap-y snap-mandatory overflow-y-scroll'
            }`}
            style={{ scrollBehavior: commentPost ? 'auto' : 'smooth', WebkitOverflowScrolling: 'touch' }}
          >
            {reelEntries.map((entry, idx) => (
              <div
                key={`reel-${entry.post.id}-${entry.mediaId}`}
                ref={(el) => {
                  slideRefs.current[idx] = el;
                }}
                data-reel-index={idx}
                className="h-full w-full snap-start snap-always"
              >
                <ReelSlide
                  entry={entry}
                  isActive={idx === activeReelIdx}
                  commentsProgress={idx === activeReelIdx ? reframeProgress : 0}
                  isCommentsDragging={sheetDragging && idx === activeReelIdx}
                  shouldPreload={idx === activeReelIdx || idx === activeReelIdx + 1}
                  muted={muted}
                  onToggleMute={handleToggleMute}
                  onOpenComments={openReelComments}
                  onCloseComments={closeReelComments}
                  onOpenSound={(item) => setSoundDrawerEntry(item)}
                />
              </div>
            ))}
          </div>

          {/* Desktop TikTok Up / Down Reel Switcher */}
          {reelEntries.length > 1 && (
            <div
              style={{
                opacity: Math.max(0, 1 - reframeProgress * 2.2),
                transition: sheetDragging
                  ? 'none'
                  : commentsExpanded
                    ? 'opacity 180ms ease-out'
                    : 'opacity 260ms ease-out 90ms',
              }}
              className="pointer-events-none absolute right-6 top-1/2 z-20 hidden -translate-y-1/2 flex-col gap-3 md:flex"
            >
              <button
                type="button"
                disabled={activeReelIdx === 0 || Boolean(commentPost)}
                onClick={() => jumpToReelIndex(activeReelIdx - 1)}
                aria-label="Previous reel"
                className={`flex h-11 w-11 items-center justify-center rounded-full bg-white/15 text-white backdrop-blur-md transition-colors hover:bg-white/25 disabled:opacity-30 ${
                  commentPost ? 'pointer-events-none' : 'pointer-events-auto'
                }`}
              >
                <ChevronUp className="h-5 w-5" />
              </button>
              <button
                type="button"
                disabled={activeReelIdx >= reelEntries.length - 1 || Boolean(commentPost)}
                onClick={() => jumpToReelIndex(activeReelIdx + 1)}
                aria-label="Next reel"
                className={`flex h-11 w-11 items-center justify-center rounded-full bg-white/15 text-white backdrop-blur-md transition-colors hover:bg-white/25 disabled:opacity-30 ${
                  commentPost ? 'pointer-events-none' : 'pointer-events-auto'
                }`}
              >
                <ChevronDown className="h-5 w-5" />
              </button>
            </div>
          )}

          {/* Synchronized GPU Slide-Up / Slide-Down Comments Sheet with Swipe-Down Dismissal */}
          {commentPost && (
            <div
              ref={commentsSheetRef}
              data-no-swipe="true"
              style={{
                transform: commentsExpanded
                  ? `translate3d(0, ${sheetDragY}px, 0)`
                  : 'translate3d(0, 100%, 0)',
                transition: sheetDragging
                  ? 'none'
                  : 'transform 360ms cubic-bezier(0.32, 0.72, 0, 1)',
                willChange: 'transform',
              }}
              className="absolute inset-x-0 bottom-0 z-30 mx-auto flex h-[66.5%] w-full max-w-2xl flex-col overflow-hidden rounded-t-3xl bg-white shadow-[0_-10px_35px_rgba(0,0,0,0.45)] dark:bg-[#18191A]"
            >
              <div
                onPointerDown={(e) => {
                  if ((e.target as HTMLElement)?.closest('button')) return;
                  sheetDragStartRef.current = { y: e.clientY, time: Date.now() };
                  setSheetDragging(true);
                  e.currentTarget.setPointerCapture(e.pointerId);
                }}
                onPointerMove={(e) => {
                  if (!sheetDragging || !sheetDragStartRef.current) return;
                  const dy = Math.max(0, e.clientY - sheetDragStartRef.current.y);
                  setSheetDragY(dy);
                }}
                onPointerUp={(e) => {
                  if (!sheetDragging || !sheetDragStartRef.current) return;
                  const dy = Math.max(0, e.clientY - sheetDragStartRef.current.y);
                  const dt = Math.max(1, Date.now() - sheetDragStartRef.current.time);
                  const velocity = dy / dt;
                  sheetDragStartRef.current = null;
                  if (dy > 85 || velocity > 0.45) {
                    closeReelComments();
                  } else {
                    setSheetDragging(false);
                    setSheetDragY(0);
                  }
                }}
                onPointerCancel={() => {
                  sheetDragStartRef.current = null;
                  setSheetDragging(false);
                  setSheetDragY(0);
                }}
                className="relative flex shrink-0 cursor-grab touch-none flex-col items-center border-b border-[#EFF3F4] pb-2.5 pt-2 active:cursor-grabbing dark:border-[#2F3336]"
              >
                <span className="mb-1.5 h-1 w-10 rounded-full bg-[#CED0D4] dark:bg-[#3E4042]" />
                <h3 className="text-[0.9375rem] font-bold text-[#0F1419] dark:text-[#E7E9EA]">
                  {formatCompactCount(commentPost.commentCount)}{' '}
                  {commentPost.commentCount === 1 ? 'comment' : 'comments'}
                </h3>
                <button
                  type="button"
                  onClick={closeReelComments}
                  aria-label="Close comments"
                  className="absolute right-3 top-2 flex h-9 w-9 items-center justify-center rounded-full bg-[#F0F2F5] text-[#0F1419] transition-colors hover:bg-[#E4E6EB] active:scale-95 dark:bg-[#2F3336] dark:text-[#E7E9EA]"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>

              <div className="flex min-h-0 flex-1 flex-col">
                <CommentThread
                  comments={drawerCommentsQuery.data?.comments || []}
                  isLoading={drawerCommentsQuery.isLoading}
                  postAuthorId={commentPost.authorId}
                  postAuthorUsername={commentPost.author.username}
                  currentUser={user}
                  onNavigateProfile={(uname) => {
                    closeReelComments();
                    navigate('profile', { username: uname });
                  }}
                  onAddComment={(content, parentId, media) =>
                    drawerAddComment.mutate({ content, parentId, media })
                  }
                  isSubmitting={drawerAddComment.isPending}
                  onReactComment={(cid) => drawerReactComment.mutate(cid)}
                  onUpdateComment={(id, content) => drawerUpdateComment.mutate({ id, content })}
                  onDeleteComment={(id) => drawerDeleteComment.mutate(id)}
                  inputId={`reel-reply-input-${commentPost.id}`}
                  separateScroll
                />
              </div>
            </div>
          )}
        </div>
        );
      })()}

      {/* TikTok-style Original Sound / Audio Source Sheet */}
      {soundDrawerEntry && (() => {
        const meta = getReelSoundMeta(soundDrawerEntry.post);
        const matchingReels = reelEntries.filter(
          (r) => getReelSoundMeta(r.post).title.toLowerCase() === meta.title.toLowerCase()
        );
        return (
          <div
            className="fixed inset-0 z-50 flex items-end justify-center bg-black/65 sm:items-center sm:p-4"
            onMouseDown={(e) => {
              if (e.target === e.currentTarget) setSoundDrawerEntry(null);
            }}
          >
            <div className="flex max-h-[82dvh] w-full max-w-md flex-col overflow-hidden rounded-t-3xl bg-white text-[#050505] shadow-2xl dark:bg-[#18191A] dark:text-[#E4E6EB] sm:rounded-2xl">
              <div className="flex items-center justify-between border-b border-[#E4E6EB] px-4 py-3 dark:border-[#3E4042]">
                <div className="flex items-center gap-2 text-[0.875rem] font-bold">
                  <Music className="h-4 w-4 text-[#FE2C55]" />
                  <span>Sound</span>
                </div>
                <button
                  type="button"
                  onClick={() => setSoundDrawerEntry(null)}
                  aria-label="Close sound info"
                  className="flex h-8 w-8 items-center justify-center rounded-full bg-[#F0F2F5] text-[#050505] dark:bg-[#3A3B3C] dark:text-[#E4E6EB]"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>

              <div className="flex-1 space-y-4 overflow-y-auto p-4">
                <div className="flex items-center gap-3.5">
                  <div className="relative flex h-16 w-16 shrink-0 items-center justify-center rounded-2xl bg-[radial-gradient(circle_at_center,#1a1a1a_0%,#2b2b2b_55%,#121212_100%)] shadow-md">
                    <Avatar
                      src={meta.creatorAvatar}
                      name={meta.creatorName}
                      size="md"
                      className="h-11 w-11 ring-2 ring-white/25"
                    />
                    <span className="absolute -bottom-1 -right-1 flex h-6 w-6 items-center justify-center rounded-full bg-[#FE2C55] text-white shadow">
                      <Disc3 className="h-3.5 w-3.5" />
                    </span>
                  </div>
                  <div className="min-w-0 flex-1">
                    <h3 className="line-clamp-2 text-[1rem] font-bold leading-snug">
                      {meta.title}
                    </h3>
                    <button
                      type="button"
                      onClick={() => {
                        setSoundDrawerEntry(null);
                        navigate('profile', { username: meta.creatorUsername });
                      }}
                      className="mt-0.5 text-[0.8125rem] font-medium text-[#65676B] hover:underline dark:text-[#B0B3B8]"
                    >
                      {meta.creatorName} · @{meta.creatorUsername}
                    </button>
                    <p className="mt-0.5 text-[0.75rem] text-[#65676B] dark:text-[#B0B3B8]">
                      Original audio · {matchingReels.length}{' '}
                      {matchingReels.length === 1 ? 'reel' : 'reels'}
                    </p>
                  </div>
                </div>

                {matchingReels.length > 0 && (
                  <div>
                    <p className="mb-2 text-[0.8125rem] font-bold text-[#65676B] dark:text-[#B0B3B8]">
                      Reels using this sound
                    </p>
                    <div className="grid grid-cols-3 gap-1.5">
                      {matchingReels.slice(0, 6).map((item) => {
                        const targetIdx = reelEntries.findIndex(
                          (r) => r.post.id === item.post.id && r.mediaId === item.mediaId
                        );
                        return (
                          <button
                            key={`snd-${item.post.id}-${item.mediaId}`}
                            type="button"
                            onClick={() => {
                              setSoundDrawerEntry(null);
                              if (targetIdx >= 0) jumpToReelIndex(targetIdx);
                            }}
                            className="relative aspect-[9/14] overflow-hidden rounded-lg bg-black"
                          >
                            {item.thumbnailUrl ? (
                              <img
                                src={item.thumbnailUrl}
                                alt={getVideoTitle(item.post)}
                                referrerPolicy="no-referrer"
                                className="h-full w-full object-cover"
                              />
                            ) : (
                              <video
                                src={item.mediaUrl}
                                muted
                                playsInline
                                preload="metadata"
                                className="h-full w-full object-cover"
                              />
                            )}
                            <span className="absolute bottom-1 left-1.5 text-[0.6875rem] font-bold text-white drop-shadow">
                              {formatCompactCount(getRealViewsCount(item.post))} views
                            </span>
                          </button>
                        );
                      })}
                    </div>
                  </div>
                )}

                <div className="flex gap-2 pt-1">
                  <button
                    type="button"
                    onClick={() => {
                      setSoundDrawerEntry(null);
                      navigate('profile', { username: meta.creatorUsername });
                    }}
                    className="flex-1 rounded-xl bg-[#F0F2F5] py-2.5 text-[0.875rem] font-bold text-[#050505] hover:bg-[#E4E6EB] dark:bg-[#3A3B3C] dark:text-[#E4E6EB]"
                  >
                    View creator
                  </button>
                  {user && (
                    <button
                      type="button"
                      onClick={() => {
                        const soundLabel = meta.title;
                        setSoundDrawerEntry(null);
                        openUploadFor('reel', soundLabel);
                      }}
                      className="flex flex-1 items-center justify-center gap-1.5 rounded-xl bg-[#FE2C55] py-2.5 text-[0.875rem] font-bold text-white hover:bg-[#E8254B]"
                    >
                      <Music className="h-4 w-4" />
                      <span>Use this sound</span>
                    </button>
                  )}
                </div>
              </div>
            </div>
          </div>
        );
      })()}

    </div>
  );
}
