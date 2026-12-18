import React, { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  ArrowLeft,
  ArrowUpRight,
  Bookmark,
  Check,
  Copy,
  ExternalLink,
  EyeOff,
  Flame,
  Flag,
  Globe,
  Lock,
  MoreHorizontal,
  PenLine,
  Pencil,
  Repeat2,
  Trash2,
  Users,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import { apiFetch } from '../lib/api';
import {
  patchAuthorFollowInCaches,
  patchCommentReactionInCache,
  patchPostInCaches,
  patchUserCountsInCaches,
  prependPublicPostToFeeds,
  removeCommentFromCache,
  removePostFromCaches,
  updateCommentInCache,
  upsertCommentInCache,
  type UserFollowCountsPatch,
} from '../lib/realtimeCache';
import { useAppStore } from '../store/useAppStore';
import {
  AnimatedHeartIcon,
  Avatar,
  Card,
  Modal,
  ReactionBadge,
  SocialBookmarkIcon,
  SocialCommentIcon,
  SocialShareIcon,
  VerifiedBadge,
  formatCompactCount,
  formatRelativeTime,
} from './ui/Primitives';
import { AutoPlayVideo } from './ui/AutoPlayVideo';
import { CommentThread, type CommentMediaPayload, type ThreadComment } from './ui/CommentThread';
import { FeedMediaCarousel, MediaLightboxModal } from './ui/MediaCarouselLightbox';
import { HashtagTextarea, RichText } from './ui/RichText';

export interface SubtitleTrackItem {
  lang: string;
  label: string;
  url: string;
}

export interface PostItem {
  id: number;
  authorId: number;
  author: {
    id: number;
    username: string;
    fullName: string;
    avatarUrl: string;
    isOnline?: boolean;
    isVerified?: boolean;
    role?: string;
    friendshipStatus?: 'self' | 'friends' | 'outgoing' | 'incoming' | 'none';
    followerCount?: number;
  };
  sharedPostId: number | null;
  sharedPost: PostItem | null;
  postType: string;
  content: string;
  linkUrl: string;
  linkTitle: string;
  location: string;
  audience: string;
  viewCount?: number;
  createdAt: string;
  media: Array<{
    id: number;
    url: string;
    thumbnailUrl?: string;
    mediaType: string;
    caption: string;
    durationSec?: number;
    width?: number;
    height?: number;
    allowDownloads?: boolean;
    subtitles?: SubtitleTrackItem[];
  }>;
  reactionCounts: Record<string, number>;
  totalReactions: number;
  myReaction: string | null;
  commentCount: number;
  isSaved: boolean;
}


const viewedPostIdsInSession = new Set<number>();

const REACTIONS: Array<{
  type: 'like' | 'love' | 'care' | 'haha' | 'wow' | 'sad' | 'angry';
  label: string;
  emoji: string;
  color: string;
}> = [
  { type: 'like', label: 'Like', emoji: '👍', color: 'text-[#0866FF]' },
  { type: 'love', label: 'Love', emoji: '❤️', color: 'text-[#F33E58]' },
  { type: 'care', label: 'Care', emoji: '🤗', color: 'text-[#F7B125]' },
  { type: 'haha', label: 'Haha', emoji: '😆', color: 'text-[#F7B125]' },
  { type: 'wow', label: 'Wow', emoji: '😮', color: 'text-[#F7B125]' },
  { type: 'sad', label: 'Sad', emoji: '😢', color: 'text-[#F7B125]' },
  { type: 'angry', label: 'Angry', emoji: '😡', color: 'text-[#E9710F]' },
];

function ReframedPostVideo({
  src,
  poster,
  initialTime,
  initialPaused,
  initialMuted,
}: {
  src: string;
  poster?: string;
  initialTime: number;
  initialPaused: boolean;
  initialMuted: boolean;
}) {
  const videoRef = React.useRef<HTMLVideoElement>(null);
  const [muted, setMuted] = useState(initialMuted);

  React.useEffect(() => {
    const v = videoRef.current;
    if (!v) return;
    v.muted = initialMuted;
    if (!initialPaused) {
      v.play().catch(() => {
        v.muted = true;
        setMuted(true);
        v.play().catch(() => {});
      });
    }
  }, [initialPaused, initialMuted]);

  const togglePlay = () => {
    const v = videoRef.current;
    if (!v) return;
    if (v.paused) {
      v.play().catch(() => {});
    } else {
      v.pause();
    }
  };

  return (
    <div
      onClick={togglePlay}
      className="relative flex h-[24dvh] w-full cursor-pointer items-center justify-center bg-black sm:h-[26dvh]"
    >
      <video
        ref={videoRef}
        src={src}
        poster={poster}
        loop
        playsInline
        muted={muted}
        onLoadedMetadata={(e) => {
          const v = e.currentTarget;
          if (initialTime > 0 && v.duration > initialTime) {
            v.currentTime = initialTime;
          }
          if (!initialPaused && v.paused) {
            v.play().catch(() => {});
          }
        }}
        className="h-full w-full object-contain"
      />
      <button
        type="button"
        onClick={(e) => {
          e.stopPropagation();
          const next = !muted;
          setMuted(next);
          if (videoRef.current) videoRef.current.muted = next;
        }}
        aria-label={muted ? 'Unmute video' : 'Mute video'}
        className="absolute bottom-2 right-2 flex h-7 w-7 items-center justify-center rounded-full bg-black/65 text-white backdrop-blur-sm hover:bg-black/85"
      >
        {muted ? <VolumeX className="h-3.5 w-3.5" /> : <Volume2 className="h-3.5 w-3.5" />}
      </button>
    </div>
  );
}

export function PostCard({
  post,
  initialDetailOpen = false,
  modalOnly = false,
  onDetailClose,
  trendingRank,
}: {
  post: PostItem;
  initialDetailOpen?: boolean;
  modalOnly?: boolean;
  onDetailClose?: () => void;
  trendingRank?: number;
}) {
  const user = useAppStore((s) => s.user);
  const navigate = useAppStore((s) => s.navigate);
  const openPostInspector = useAppStore((s) => s.openPostInspector);
  const openAuthModal = useAppStore((s) => s.openAuthModal);
  const pushToast = useAppStore((s) => s.pushToast);
  const queryClient = useQueryClient();

  const requireUser = (reason: string) => {
    if (!user) {
      openAuthModal(reason);
      return false;
    }
    return true;
  };

  const [menuOpen, setMenuOpen] = useState(false);
  const menuRef = React.useRef<HTMLDivElement | null>(null);
  const [pickerOpen, setPickerOpen] = useState(false);

  React.useEffect(() => {
    if (!menuOpen) return;
    const onPointerDown = (e: PointerEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
        setMenuOpen(false);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setMenuOpen(false);
    };
    document.addEventListener('pointerdown', onPointerDown);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('pointerdown', onPointerDown);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [menuOpen]);
  const [commentsOpen, setCommentsOpen] = useState(false);
  const [detailOpen, setDetailOpen] = useState(initialDetailOpen);
  const [lightboxIndex, setLightboxIndex] = useState<number | null>(null);
  const [expandedText, setExpandedText] = useState(false);

  const detailAuthorRef = React.useRef<HTMLDivElement | null>(null);
  const [detailAuthorH, setDetailAuthorH] = useState(56);

  const closeDetail = () => {
    setDetailOpen(false);
    onDetailClose?.();
  };

  React.useEffect(() => {
    if (!detailOpen) return;
    const prevBodyOverflow = document.body.style.overflow;
    const prevHtmlOverscroll = document.documentElement.style.overscrollBehaviorY;
    document.body.style.overflow = 'hidden';
    document.documentElement.style.overscrollBehaviorY = 'none';
    return () => {
      document.body.style.overflow = prevBodyOverflow;
      document.documentElement.style.overscrollBehaviorY = prevHtmlOverscroll;
    };
  }, [detailOpen]);

  const [editPostOpen, setEditPostOpen] = useState(false);
  const [editContent, setEditContent] = useState(post.content);
  const [editAudience, setEditAudience] = useState(post.audience);

  const [shareOpen, setShareOpen] = useState(false);
  const [shareText, setShareText] = useState('');
  const [reportOpen, setReportOpen] = useState(false);
  const [reportReason, setReportReason] = useState('Spam or misleading');
  const [reportDetails, setReportDetails] = useState('');
  const [copiedNotice, setCopiedNotice] = useState(false);

  const [localReaction, setLocalReaction] = useState(post.myReaction);
  const [localTotal, setLocalTotal] = useState(post.totalReactions);
  const [localCounts, setLocalCounts] = useState(post.reactionCounts);
  const [localSaved, setLocalSaved] = useState(post.isSaved);
  const [localViews, setLocalViews] = useState(post.viewCount ?? 0);

  React.useEffect(() => {
    setLocalReaction(post.myReaction);
  }, [post.myReaction]);

  React.useEffect(() => {
    setLocalTotal(post.totalReactions);
  }, [post.totalReactions]);

  React.useEffect(() => {
    setLocalCounts(post.reactionCounts);
  }, [post.reactionCounts]);

  React.useEffect(() => {
    setLocalSaved(post.isSaved);
  }, [post.isSaved]);

  React.useEffect(() => {
    setLocalViews(post.viewCount ?? 0);
  }, [post.viewCount]);

  const recordRealView = () => {
    if (viewedPostIdsInSession.has(post.id)) {
      return;
    }
    viewedPostIdsInSession.add(post.id);
    apiFetch<{ viewCount: number }>(`/api/posts/${post.id}/view`, { method: 'POST' })
      .then((res) => {
        setLocalViews(res.viewCount);
        patchPostInCaches(queryClient, post.id, (p) => ({
          ...p,
          viewCount: res.viewCount,
        }));
      })
      .catch(() => {
        viewedPostIdsInSession.delete(post.id);
      });
  };
  const [likeBurstKey, setLikeBurstKey] = useState(0);
  const feedVideoStateRef = React.useRef<{ currentTime: number; paused: boolean; muted: boolean }>({
    currentTime: 0,
    paused: false,
    muted: true,
  });
  const [localFollowStatus, setLocalFollowStatus] = useState<
    'self' | 'friends' | 'outgoing' | 'incoming' | 'none'
  >(post.author.friendshipStatus ?? 'none');

  React.useEffect(() => {
    setLocalFollowStatus(post.author.friendshipStatus ?? 'none');
  }, [post.author.friendshipStatus]);

  React.useLayoutEffect(() => {
    if (!detailOpen) return;
    const el = detailAuthorRef.current;
    if (!el) return;
    const updateH = () => {
      const h = Math.floor(el.getBoundingClientRect().height);
      if (h > 0) setDetailAuthorH(h);
    };
    updateH();
    if (typeof ResizeObserver !== 'undefined') {
      const ro = new ResizeObserver(updateH);
      ro.observe(el);
      return () => ro.disconnect();
    }
  }, [detailOpen, localFollowStatus]);

  const followMutation = useMutation({
    mutationFn: async () => {
      const current = localFollowStatus;
      if (current === 'friends' || current === 'outgoing') {
        return apiFetch<{ status: 'none'; counts?: UserFollowCountsPatch[] }>(
          `/api/friends/${post.authorId}`,
          { method: 'DELETE' }
        );
      }
      if (current === 'incoming') {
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
      queryClient.invalidateQueries({ queryKey: ['friend-suggestions'] });
      queryClient.invalidateQueries({ queryKey: ['creator-suggestions'] });
      queryClient.invalidateQueries({ queryKey: ['creator-insights'] });
      queryClient.invalidateQueries({ queryKey: ['profile', post.author.username] });
      queryClient.invalidateQueries({
        queryKey: ['profile-follow-status', post.author.username],
      });
    },
  });

  const reactMutation = useMutation({
    mutationFn: (type: string) =>
      apiFetch<{ myReaction: string | null; reactionCounts: Record<string, number>; totalReactions: number }>(
        `/api/posts/${post.id}/react`,
        { method: 'POST', body: JSON.stringify({ type }) }
      ),
    onMutate: (type: string) => {
      const prevReaction = localReaction;
      const prevTotal = localTotal;
      const prevCounts = { ...localCounts };
      const togglingOff = prevReaction === type;
      const nextReaction = togglingOff ? null : type;
      const nextCounts = { ...prevCounts };
      if (prevReaction) {
        nextCounts[prevReaction] = Math.max(0, (nextCounts[prevReaction] || 1) - 1);
      }
      if (!togglingOff) {
        nextCounts[type] = (nextCounts[type] || 0) + 1;
        setLikeBurstKey((k) => k + 1);
      }
      const nextTotal = togglingOff
        ? Math.max(0, prevTotal - 1)
        : prevReaction
          ? prevTotal
          : prevTotal + 1;

      setLocalReaction(nextReaction);
      setLocalTotal(nextTotal);
      setLocalCounts(nextCounts);
      setPickerOpen(false);
      patchPostInCaches(queryClient, post.id, (p) => ({
        ...p,
        myReaction: nextReaction,
        totalReactions: nextTotal,
        reactionCounts: nextCounts,
      }));
      return { prevReaction, prevTotal, prevCounts };
    },
    onError: (_err, _vars, ctx) => {
      if (ctx) {
        setLocalReaction(ctx.prevReaction);
        setLocalTotal(ctx.prevTotal);
        setLocalCounts(ctx.prevCounts);
        patchPostInCaches(queryClient, post.id, (p) => ({
          ...p,
          myReaction: ctx.prevReaction,
          totalReactions: ctx.prevTotal,
          reactionCounts: ctx.prevCounts,
        }));
      }
    },
    onSuccess: (data) => {
      setLocalReaction(data.myReaction);
      setLocalCounts(data.reactionCounts);
      setLocalTotal(data.totalReactions);
      setPickerOpen(false);
      patchPostInCaches(queryClient, post.id, (p) => ({
        ...p,
        myReaction: data.myReaction,
        totalReactions: data.totalReactions,
        reactionCounts: data.reactionCounts,
      }));
    },
  });

  const saveMutation = useMutation({
    mutationFn: () => apiFetch<{ isSaved: boolean }>(`/api/posts/${post.id}/save`, { method: 'POST' }),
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

  const hideMutation = useMutation({
    mutationFn: () => apiFetch(`/api/posts/${post.id}/hide`, { method: 'POST' }),
    onSuccess: () => removePostFromCaches(queryClient, post.id),
  });

  const editPostMutation = useMutation({
    mutationFn: () =>
      apiFetch(`/api/posts/${post.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ content: editContent, audience: editAudience }),
      }),
    onSuccess: () => {
      setEditPostOpen(false);
      patchPostInCaches(queryClient, post.id, (p) => ({
        ...p,
        content: editContent,
        audience: editAudience,
      }));
    },
  });

  const deletePostMutation = useMutation({
    mutationFn: () => apiFetch(`/api/posts/${post.id}`, { method: 'DELETE' }),
    onSuccess: () => {
      closeDetail();
      removePostFromCaches(queryClient, post.id);
    },
  });

  const shareMutation = useMutation({
    mutationFn: () =>
      apiFetch<{ post?: PostItem }>('/api/posts', {
        method: 'POST',
        body: JSON.stringify({
          content: shareText,
          sharedPostId: post.sharedPostId || post.id,
          audience: 'public',
        }),
      }),
    onSuccess: (res) => {
      setShareOpen(false);
      setShareText('');
      if (res?.post) {
        prependPublicPostToFeeds(queryClient, res.post);
      }
      pushToast({
        title: 'Reposted to your feed',
        body: 'Your quote repost is now live.',
        navTarget: 'home',
      });
    },
  });

  const repostMutation = useMutation({
    mutationFn: () =>
      apiFetch<{ post?: PostItem }>('/api/posts', {
        method: 'POST',
        body: JSON.stringify({
          content: '',
          sharedPostId: post.sharedPostId || post.id,
          audience: 'public',
        }),
      }),
    onSuccess: (res) => {
      if (res?.post) {
        prependPublicPostToFeeds(queryClient, res.post);
      }
      pushToast({
        title: 'Reposted',
        body: `Shared ${post.author.fullName}'s post to your feed.`,
        navTarget: 'home',
      });
    },
    onError: () => {
      pushToast({
        title: 'Could not repost',
        body: 'Please try again in a moment.',
        navTarget: 'home',
      });
    },
  });

  const reportMutation = useMutation({
    mutationFn: () =>
      apiFetch('/api/reports', {
        method: 'POST',
        body: JSON.stringify({
          targetType: 'post',
          targetId: post.id,
          reason: reportReason,
          details: reportDetails,
        }),
      }),
    onSuccess: () => {
      setReportOpen(false);
      setReportDetails('');
    },
  });

  const commentsQuery = useQuery({
    queryKey: ['comments', post.id],
    queryFn: () => apiFetch<{ comments: ThreadComment[] }>(`/api/posts/${post.id}/comments`),
    enabled: commentsOpen || detailOpen || lightboxIndex !== null,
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

  const activeReactionMeta = REACTIONS.find((r) => r.type === localReaction);
  const topReactions = Object.entries(localCounts)
    .filter(([, count]) => count > 0)
    .sort((a, b) => b[1] - a[1])
    .slice(0, 3);

  const isAuthor = user?.id === post.authorId;
  const canModerate = isAuthor || user?.role === 'admin' || user?.role === 'moderator';
  const contentRef = React.useRef<HTMLParagraphElement>(null);
  const [isContentOverflowing, setIsContentOverflowing] = useState(false);

  React.useLayoutEffect(() => {
    const el = contentRef.current;
    if (!el || expandedText) return;
    const measure = () => {
      setIsContentOverflowing(el.scrollHeight > el.clientHeight + 2);
    };
    measure();
    if (typeof ResizeObserver !== 'undefined') {
      const ro = new ResizeObserver(measure);
      ro.observe(el);
      return () => ro.disconnect();
    }
  }, [post.content, expandedText, post.media.length]);

  const handleCopyLink = async () => {
    try {
      await navigator.clipboard.writeText(`${window.location.origin}/?post=${post.id}`);
      setCopiedNotice(true);
      setTimeout(() => setCopiedNotice(false), 1800);
    } catch {
      // Clipboard blocked
    }
    setMenuOpen(false);
  };

  const commentsList = commentsQuery.data?.comments || [];

  const isInstantRepost = Boolean(post.sharedPost && !post.content);

  const feedCardBody = modalOnly ? null : (
    <>
      {typeof trendingRank === 'number' && (
        <div className="flex items-center justify-between border-b border-[var(--fb-border)]/50 px-3 py-1.5 sm:px-3.5">
          <div className="flex items-center gap-1.5">
            <Flame
              className={`h-3.5 w-3.5 shrink-0 ${
                trendingRank === 1
                  ? 'fill-[#FF5A1F] text-[#FF5A1F]'
                  : trendingRank === 2
                    ? 'fill-[#F59E0B] text-[#F59E0B]'
                    : trendingRank === 3
                      ? 'text-[var(--fb-blue)]'
                      : 'text-[var(--fb-ink-muted)]'
              }`}
              aria-hidden="true"
            />
            <span
              className={`text-[0.75rem] font-bold font-mono-tabular ${
                trendingRank <= 3
                  ? 'text-[var(--fb-ink)]'
                  : 'text-[var(--fb-ink-muted)]'
              }`}
            >
              #{trendingRank}
            </span>
            <span className="text-[0.75rem] font-medium text-[var(--fb-ink-muted)]">
              {trendingRank <= 3 ? 'Hot right now' : 'Trending'}
            </span>
          </div>
          <span className="text-[0.75rem] font-medium text-[var(--fb-ink-muted)] font-mono-tabular">
            {formatCompactCount(
              Math.max(localTotal + post.commentCount, post.viewCount ?? 0)
            )}{' '}
            {post.viewCount && post.viewCount > localTotal + post.commentCount
              ? 'views'
              : 'activity'}
          </span>
        </div>
      )}

      {isInstantRepost && (
        <div className="flex items-center gap-1.5 px-3 pt-2 text-[0.75rem] font-semibold text-[var(--fb-ink-muted)] sm:px-3.5">
          <Repeat2 className="h-3.5 w-3.5 shrink-0" />
          <span className="truncate">{post.author.fullName} reposted</span>
        </div>
      )}

      {/* Header Row */}
      <div
        className={`flex items-start justify-between gap-2 px-[var(--apk-card-px)] sm:px-3.5 ${
          isInstantRepost || typeof trendingRank === 'number' ? 'pt-2' : 'pt-3 sm:pt-3'
        }`}
      >
        <div className="flex min-w-0 flex-1 items-center gap-2.5">
          <button
            type="button"
            onClick={() => navigate('profile', { username: post.author.username })}
            className="inline-flex shrink-0 items-center justify-center"
          >
            <Avatar
              src={post.author.avatarUrl}
              name={post.author.fullName}
              isOnline={post.author.isOnline}
              size="md"
            />
          </button>

          <div className="min-w-0 flex-1">
            {/* Top line: Author Name + Verified badge + · time uploaded (+ audience icon) */}
            <div className="flex min-w-0 items-center gap-1.5 leading-tight">
              <button
                type="button"
                title={post.author.fullName}
                onClick={() => navigate('profile', { username: post.author.username })}
                className="inline-flex min-w-0 items-center gap-1 truncate text-[length:var(--apk-post-author-size)] font-bold text-[var(--fb-ink)] hover:underline"
              >
                <span className="truncate">{post.author.fullName}</span>
                {post.author.isVerified && <VerifiedBadge size="sm" />}
              </button>
              <span className="shrink-0 text-[var(--fb-ink-muted)]" aria-hidden="true">
                ·
              </span>
              <span
                title={new Date(post.createdAt).toLocaleString()}
                className="shrink-0 whitespace-nowrap text-[length:var(--apk-post-meta-size)] font-normal text-[var(--fb-ink-muted)]"
              >
                {formatRelativeTime(post.createdAt)}
              </span>
              {post.audience !== 'public' && (
                <span
                  title={`Audience: ${post.audience}`}
                  className="shrink-0 text-[var(--fb-ink-muted)]"
                >
                  {post.audience === 'friends' ? (
                    <Users className="inline h-3 w-3" />
                  ) : (
                    <Lock className="inline h-3 w-3" />
                  )}
                </span>
              )}
            </div>

            {/* Second line: @username */}
            <div className="mt-0.5 flex min-w-0 items-center leading-tight">
              <button
                type="button"
                title={`@${post.author.username}`}
                onClick={() => navigate('profile', { username: post.author.username })}
                className="font-display-script min-w-0 truncate text-[length:var(--apk-post-meta-size)] leading-tight text-[var(--fb-ink-muted)] hover:text-[var(--fb-ink)]"
              >
                @{post.author.username}
              </button>
            </div>
          </div>
        </div>

        {/* Right: Follow (aligned horizontally with author name; hidden if already following or own post) + spacing + 3 dots options menu */}
        <div ref={menuRef} className="relative flex h-5 shrink-0 items-center gap-3">
          {!isAuthor &&
            localFollowStatus !== 'self' &&
            localFollowStatus !== 'friends' &&
            localFollowStatus !== 'outgoing' && (
              <button
                type="button"
                disabled={followMutation.isPending}
                onClick={() => {
                  if (!requireUser('Sign in to follow people')) return;
                  followMutation.mutate();
                }}
                className="shrink-0 whitespace-nowrap text-[length:var(--apk-post-meta-size)] font-semibold text-[var(--fb-blue)] transition-colors hover:underline"
              >
                {localFollowStatus === 'incoming' ? 'Follow back' : 'Follow'}
              </button>
            )}
          <button
            type="button"
            onClick={() => setMenuOpen((v) => !v)}
            aria-label="Post options"
            aria-haspopup="menu"
            aria-expanded={menuOpen}
            className="-mr-1 flex h-8 w-8 items-center justify-center rounded-full text-[var(--fb-ink-muted)] transition-colors hover:bg-[var(--fb-surface-alt)]"
          >
            <MoreHorizontal className="h-[18px] w-[18px]" />
          </button>

          {menuOpen && (
            <div
              role="menu"
              className="absolute right-0 top-9 z-20 w-56 rounded-xl border border-[var(--fb-border)] bg-[var(--fb-surface)] py-1.5 shadow-[0_12px_28px_rgba(7,19,48,0.22)] dark:shadow-[0_16px_36px_rgba(0,0,0,0.65)]"
            >
              <button
                type="button"
                role="menuitem"
                disabled={repostMutation.isPending}
                onClick={() => {
                  setMenuOpen(false);
                  if (!requireUser('Sign in to repost')) return;
                  repostMutation.mutate();
                }}
                className="flex w-full items-center gap-3 px-3.5 py-2.5 text-left text-[0.875rem] font-semibold text-[var(--fb-ink)] hover:bg-[var(--fb-surface-alt)] disabled:opacity-60"
              >
                <Repeat2 className="h-4 w-4 shrink-0" />
                <span>Repost</span>
              </button>
              <button
                type="button"
                role="menuitem"
                onClick={() => {
                  setMenuOpen(false);
                  if (!requireUser('Sign in to repost')) return;
                  setShareOpen(true);
                }}
                className="flex w-full items-center gap-3 px-3.5 py-2.5 text-left text-[0.875rem] font-semibold text-[var(--fb-ink)] hover:bg-[var(--fb-surface-alt)]"
              >
                <PenLine className="h-4 w-4 shrink-0" />
                <span>Quote repost</span>
              </button>
              <button
                type="button"
                role="menuitem"
                onClick={() => {
                  if (!requireUser('Sign in to save posts')) return;
                  saveMutation.mutate();
                  setMenuOpen(false);
                }}
                className="flex w-full items-center gap-3 px-3.5 py-2.5 text-left text-[0.875rem] font-semibold text-[var(--fb-ink)] hover:bg-[var(--fb-surface-alt)]"
              >
                <Bookmark className="h-4 w-4" />
                <span>{localSaved ? 'Unsave post' : 'Save post'}</span>
              </button>
              <button
                type="button"
                onClick={handleCopyLink}
                className="flex w-full items-center gap-3 px-3.5 py-2.5 text-left text-[0.875rem] font-semibold text-[var(--fb-ink)] hover:bg-[var(--fb-surface-alt)]"
              >
                {copiedNotice ? (
                  <Check className="h-4 w-4 text-[#31A24C]" />
                ) : (
                  <Copy className="h-4 w-4" />
                )}
                <span>{copiedNotice ? 'Link copied' : 'Copy link'}</span>
              </button>
              {!isAuthor && (
                <button
                  type="button"
                  onClick={() => {
                    if (!requireUser('Sign in to hide posts')) return;
                    hideMutation.mutate();
                    setMenuOpen(false);
                  }}
                  className="flex w-full items-center gap-3 px-3.5 py-2.5 text-left text-[0.875rem] font-semibold text-[var(--fb-ink)] hover:bg-[var(--fb-surface-alt)]"
                >
                  <EyeOff className="h-4 w-4" />
                  <span>Hide post</span>
                </button>
              )}
              {isAuthor && (
                <button
                  type="button"
                  onClick={() => {
                    setEditPostOpen(true);
                    setMenuOpen(false);
                  }}
                  className="flex w-full items-center gap-3 px-3.5 py-2.5 text-left text-[0.875rem] font-semibold text-[var(--fb-ink)] hover:bg-[var(--fb-surface-alt)]"
                >
                  <Pencil className="h-4 w-4" />
                  <span>Edit post</span>
                </button>
              )}
              {canModerate && (
                <button
                  type="button"
                  onClick={() => {
                    deletePostMutation.mutate();
                    setMenuOpen(false);
                  }}
                  className="flex w-full items-center gap-3 px-3.5 py-2.5 text-left text-[0.875rem] font-semibold text-[#E41E3F] hover:bg-[#FFF0F2] dark:hover:bg-red-950/30"
                >
                  <Trash2 className="h-4 w-4" />
                  <span>Delete post</span>
                </button>
              )}
              {!isAuthor && (
                <button
                  type="button"
                  onClick={() => {
                    if (!requireUser('Sign in to report posts')) return;
                    setReportOpen(true);
                    setMenuOpen(false);
                  }}
                  className="flex w-full items-center gap-3 px-3.5 py-2.5 text-left text-[0.875rem] font-semibold text-[#E41E3F] hover:bg-[#FFF0F2] dark:hover:bg-red-950/30"
                >
                  <Flag className="h-4 w-4" />
                  <span>Report post</span>
                </button>
              )}
            </div>
          )}
        </div>
      </div>

      {/* Post Content: 2 lines for photo/video posts, 4 lines for plain text posts with ...more */}
      {post.content && (
        <div className="px-[var(--apk-card-px)] pt-1.5 sm:px-3.5 sm:pt-2">
          <div className="relative">
            <p
              ref={contentRef}
              className={`whitespace-pre-wrap break-words font-sans text-[length:var(--apk-post-text-size)] font-normal leading-[1.48] tracking-normal text-[var(--fb-ink)] ${
                expandedText
                  ? ''
                  : post.media.length > 0
                    ? 'line-clamp-2'
                    : 'line-clamp-4'
              }`}
            >
              <RichText text={post.content} />
            </p>
            {isContentOverflowing && !expandedText && (
              <button
                type="button"
                onClick={() => setExpandedText(true)}
                className="absolute bottom-0 right-0 bg-gradient-to-l from-[var(--fb-surface)] via-[var(--fb-surface)] via-75% to-transparent pl-8 text-[length:var(--apk-post-text-size)] font-semibold leading-[1.45] text-[var(--fb-blue)] hover:underline"
              >
                ...more
              </button>
            )}
          </div>
          {expandedText && isContentOverflowing && (
            <button
              type="button"
              onClick={() => setExpandedText(false)}
              className="mt-0.5 text-[length:var(--apk-post-meta-size)] font-semibold text-[var(--fb-ink-muted)] hover:underline"
            >
              Show less
            </button>
          )}
        </div>
      )}

      {/* Full-width Link Attachment */}
      {post.linkUrl && (
        <a
          href={post.linkUrl}
          target="_blank"
          rel="noopener noreferrer"
          className="mx-3 mt-2 flex items-center justify-between overflow-hidden rounded-xl border border-[#CED0D4] bg-[#F0F2F5] px-3 py-2 transition-colors hover:bg-[#E4E6EB] dark:border-[#3E4042] dark:bg-[#3A3B3C]/60 sm:mx-3.5"
        >
          <div className="min-w-0 pr-3">
            <p className="truncate text-[0.75rem] text-[#65676B] dark:text-[#B0B3B8]">{post.linkUrl}</p>
            <p className="truncate text-[0.9375rem] font-bold text-[#050505] dark:text-[#E4E6EB]">
              {post.linkTitle || post.linkUrl}
            </p>
          </div>
          <ExternalLink className="h-4 w-4 shrink-0 text-[#65676B]" />
        </a>
      )}

      {/* X.com-style inset rounded Media */}
      {post.media.length > 0 && (
        <div className="mx-[var(--apk-card-px)] mt-2 sm:mx-3.5">
          <FeedMediaCarousel
            media={post.media}
            videoStateRef={feedVideoStateRef}
            onVideoRealView={recordRealView}
            onOpenLightbox={(idx) => setLightboxIndex(idx)}
            onOpenVideo={(item) => {
              const isReel = item.caption?.trim().toLowerCase() === 'reel';
              navigate(isReel ? 'reels' : 'video', {
                watchPostId: post.id,
                watchFormat: isReel ? 'reel' : 'video',
              });
            }}
            onDoubleTapHeart={() => {
              if (user) {
                setLikeBurstKey((k) => k + 1);
                if (localReaction !== 'love') {
                  if (!requireUser('Sign in to react to posts')) return;
                  reactMutation.mutate('love');
                }
              }
            }}
          />
        </div>
      )}

      {/* Shared Post Embed — clickable like X.com quote posts to inspect original post */}
      {post.sharedPost && (
        <div
          role="button"
          tabIndex={0}
          aria-label={`Open original post by ${post.sharedPost.author.fullName}`}
          onClick={(e) => {
            if ((e.target as HTMLElement).closest('a, button')) return;
            openPostInspector(post.sharedPost!.id);
          }}
          onKeyDown={(e) => {
            if (e.key === 'Enter' || e.key === ' ') {
              e.preventDefault();
              openPostInspector(post.sharedPost!.id);
            }
          }}
          className="group/repost mx-[var(--apk-card-px)] mt-2.5 cursor-pointer rounded-xl border border-[#CED0D4] p-3.5 transition-colors hover:bg-[var(--fb-surface-alt)]/75 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--fb-blue)] dark:border-[#3E4042] sm:mx-3.5 sm:mt-2 sm:p-3"
        >
          <div className="flex items-center justify-between gap-2">
            <div className="flex min-w-0 flex-1 items-center gap-1.5 text-[length:var(--apk-post-meta-size)]">
              <Avatar
                src={post.sharedPost.author.avatarUrl}
                name={post.sharedPost.author.fullName}
                size="xs"
              />
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  navigate('profile', { username: post.sharedPost!.author.username });
                }}
                className="inline-flex min-w-[44px] flex-[0_1_auto] items-center gap-1 truncate text-[length:var(--apk-post-author-sm-size)] font-bold text-[var(--fb-ink)] hover:underline"
              >
                <span className="truncate">{post.sharedPost.author.fullName}</span>
                {post.sharedPost.author.isVerified && <VerifiedBadge size="xs" />}
              </button>
              <span className="font-display-script min-w-[36px] flex-[0_9999_auto] truncate text-[length:var(--apk-post-meta-md-size)] leading-tight text-[var(--fb-ink-muted)]">
                @{post.sharedPost.author.username}
              </span>
              <span className="shrink-0 text-[var(--fb-ink-muted)]">·</span>
              <span className="shrink-0 text-[length:var(--apk-post-meta-size)] text-[var(--fb-ink-muted)]">
                {formatRelativeTime(post.sharedPost.createdAt)}
              </span>
            </div>
            <ArrowUpRight
              aria-hidden="true"
              className="h-3.5 w-3.5 shrink-0 text-[var(--fb-ink-muted)] opacity-65 transition-transform group-hover/repost:translate-x-0.5 group-hover/repost:-translate-y-0.5 group-hover/repost:text-[var(--fb-blue)] group-hover/repost:opacity-100"
            />
          </div>
          {post.sharedPost.content && (
            <p className="mt-1.5 font-sans text-[length:var(--apk-post-text-sm-size)] font-normal leading-[1.46] tracking-normal text-[var(--fb-ink)]">
              <RichText text={post.sharedPost.content} />
            </p>
          )}
          {post.sharedPost.media[0] &&
            (post.sharedPost.media[0].mediaType === 'video' ? (
              <div
                onClick={(e) => e.stopPropagation()}
                className="mt-2 overflow-hidden rounded-2xl bg-black"
              >
                <AutoPlayVideo
                  src={post.sharedPost.media[0].url}
                  poster={post.sharedPost.media[0].thumbnailUrl || undefined}
                  accent="blue"
                  onClickVideo={() => {
                    const isReel =
                      post.sharedPost!.media[0].caption?.trim().toLowerCase() === 'reel';
                    navigate(isReel ? 'reels' : 'video', {
                      watchPostId: post.sharedPost!.id,
                      watchFormat: isReel ? 'reel' : 'video',
                    });
                  }}
                  className="max-h-72"
                  videoClassName="max-h-72 object-contain"
                />
              </div>
            ) : (
              <img
                src={post.sharedPost.media[0].url}
                alt="Shared media"
                referrerPolicy="no-referrer"
                className="mt-2 max-h-64 w-full rounded-lg object-cover"
              />
            ))}
        </div>
      )}

      {/* EVENLY DISTRIBUTED ACTION BAR — Like, Comment, Share, Save */}
      <div
        className={`${
          post.media.length > 0 ? 'mt-0.5 border-t-0 py-0.5' : 'mt-1.5 border-t border-[var(--fb-border)]/50 py-1'
        } grid grid-cols-4 gap-1.5 px-2 sm:px-3 sm:py-1`}
      >
        <div
          className="relative flex"
          onMouseEnter={() => setPickerOpen(true)}
          onMouseLeave={() => setPickerOpen(false)}
        >
          {pickerOpen && user && (
            <div className="absolute bottom-full left-0 z-20 mb-2 hidden sm:flex items-center gap-1 rounded-full border border-[var(--fb-border)] bg-[var(--fb-surface)] px-2 py-1 shadow-[0_4px_16px_rgba(7,19,48,0.18)]">
              {REACTIONS.map((r) => (
                <button
                  key={r.type}
                  type="button"
                  title={r.label}
                  onClick={() => {
                    if (!requireUser('Sign in to react to posts')) return;
                    reactMutation.mutate(r.type);
                  }}
                  className="flex h-9 w-9 items-center justify-center rounded-full text-[1.375rem] transition-transform duration-150 hover:-translate-y-1 hover:scale-125"
                >
                  {r.emoji}
                </button>
              ))}
            </div>
          )}
          <button
            type="button"
            onClick={() => {
              if (!requireUser('Sign in to react to posts')) return;
              reactMutation.mutate(localReaction || 'love');
            }}
            aria-label={localReaction ? 'Unlike post' : 'Like post'}
            title={localReaction ? 'Unlike' : 'Like'}
            className={`flex min-h-[44px] w-full items-center justify-center gap-1.5 rounded-lg px-2 py-1.5 transition-transform duration-100 active:scale-95 hover:bg-[var(--fb-surface-alt)] ${
              localReaction
                ? 'text-[#F33E58]'
                : 'text-[var(--fb-ink-muted)] hover:text-[var(--fb-ink)]'
            }`}
          >
            <AnimatedHeartIcon
              filled={Boolean(localReaction)}
              burstKey={likeBurstKey}
              className="h-[20px] w-[20px]"
            />
            {localTotal > 0 && (
              <span className="text-[length:var(--apk-post-action-size)] font-semibold font-mono-tabular">
                {formatCompactCount(localTotal)}
              </span>
            )}
          </button>
        </div>

        <button
          type="button"
          onClick={() => setDetailOpen(true)}
          aria-label="Comment on post"
          title="Comment"
          className={`flex min-h-[44px] w-full items-center justify-center gap-1.5 rounded-lg px-2 py-1.5 transition-colors active:scale-95 hover:bg-[var(--fb-surface-alt)] ${
            commentsOpen || detailOpen
              ? 'text-[var(--fb-blue)]'
              : 'text-[var(--fb-ink-muted)] hover:text-[var(--fb-ink)]'
          }`}
        >
          <SocialCommentIcon filled={commentsOpen || detailOpen} className="h-[20px] w-[20px]" />
          {post.commentCount > 0 && (
            <span className="text-[length:var(--apk-post-action-size)] font-semibold font-mono-tabular">
              {formatCompactCount(post.commentCount)}
            </span>
          )}
        </button>

        <button
          type="button"
          onClick={() => {
            if (!requireUser('Sign in to share posts')) return;
            setShareOpen(true);
          }}
          aria-label="Share post"
          title="Share"
          className="flex min-h-[44px] w-full items-center justify-center rounded-lg px-2 py-1.5 text-[var(--fb-ink-muted)] transition-colors active:scale-95 hover:bg-[var(--fb-surface-alt)] hover:text-[var(--fb-ink)]"
        >
          <SocialShareIcon filled={shareOpen} className="h-[20px] w-[20px]" />
        </button>

        <button
          type="button"
          onClick={() => {
            if (!requireUser('Sign in to save posts')) return;
            saveMutation.mutate();
          }}
          aria-label={localSaved ? 'Remove bookmark' : 'Save post'}
          title={localSaved ? 'Saved' : 'Save'}
          className={`flex min-h-[44px] w-full items-center justify-center rounded-lg px-2 py-1.5 transition-colors active:scale-95 hover:bg-[var(--fb-surface-alt)] ${
            localSaved
              ? 'text-[var(--fb-blue)]'
              : 'text-[var(--fb-ink-muted)] hover:text-[var(--fb-ink)]'
          }`}
        >
          <SocialBookmarkIcon filled={localSaved} className="h-[20px] w-[20px]" />
        </button>
      </div>

      {/* Inline Comments Section (Twitter + Reddit hybrid thread) */}
      {commentsOpen && (
        <div className="border-t border-[#E4E6EB] px-4 py-3 dark:border-[#3E4042]">
          <CommentThread
            comments={commentsList}
            isLoading={commentsQuery.isLoading}
            postAuthorId={post.authorId}
            postAuthorUsername={post.author.username}
            currentUser={user}
            onNavigateProfile={(username) => navigate('profile', { username })}
            onAddComment={(content, parentId) =>
              addCommentMutation.mutate({ content, parentId })
            }
            isSubmitting={addCommentMutation.isPending}
            onReactComment={(id) => reactCommentMutation.mutate(id)}
            onUpdateComment={(id, content) =>
              updateCommentMutation.mutate({ id, content })
            }
            onDeleteComment={(id) => deleteCommentMutation.mutate(id)}
            inputId={`inline-comment-${post.id}`}
            compact
          />
        </div>
      )}

    </>
  );

  const modalsBlock = (
    <>
      {/* X.COM-STYLE POST DETAIL + ZERO-WASTE COMMENTS MODAL */}
      {detailOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Post and comments"
          data-no-swipe="true"
          data-no-pull-refresh="true"
          className="fixed inset-0 z-50 flex flex-col bg-[var(--fb-surface)] sm:items-center sm:justify-center sm:bg-black/70 sm:p-4"
          onMouseDown={(e) => {
            if (e.target === e.currentTarget) closeDetail();
          }}
        >
          <div className="flex h-full w-full flex-col overflow-hidden bg-[var(--fb-surface)] sm:h-[92dvh] sm:max-w-[600px] sm:rounded-xl sm:border sm:border-[var(--fb-border)] sm:shadow-2xl">
            {/* Clean Top Bar: Back arrow + "Post" title + Close */}
            <div className="flex shrink-0 items-center justify-between border-b border-[var(--fb-border)] px-3 py-2">
              <div className="flex items-center gap-3">
                <button
                  type="button"
                  onClick={closeDetail}
                  aria-label="Back"
                  className="flex h-8 w-8 items-center justify-center rounded-full text-[var(--fb-ink)] transition-colors hover:bg-[var(--fb-surface-alt)]"
                >
                  <ArrowLeft className="h-[18px] w-[18px]" />
                </button>
                <h2 className="text-[1.0625rem] font-bold tracking-[-0.015em] text-[var(--fb-ink)]">
                  Post
                </h2>
              </div>
              <button
                type="button"
                onClick={closeDetail}
                aria-label="Close detail view"
                className="flex h-8 w-8 items-center justify-center rounded-full bg-[var(--fb-button)] text-[var(--fb-ink)] transition-colors hover:bg-[var(--fb-button-hover)]"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            {/* Unified Scrollable Focal Post + Sticky Post Dock on Scroll + Comments + Pinned Composer */}
            <div className="flex min-h-0 flex-1 flex-col">
              <CommentThread
                comments={commentsList}
                isLoading={commentsQuery.isLoading}
                postAuthorId={post.authorId}
                postAuthorUsername={post.author.username}
                currentUser={user}
                onNavigateProfile={(username) => {
                  closeDetail();
                  navigate('profile', { username });
                }}
                onAddComment={(content, parentId, media) =>
                  addCommentMutation.mutate({ content, parentId, media })
                }
                isSubmitting={addCommentMutation.isPending}
                onReactComment={(id) => reactCommentMutation.mutate(id)}
                onUpdateComment={(id, content) =>
                  updateCommentMutation.mutate({ id, content })
                }
                onDeleteComment={(id) => deleteCommentMutation.mutate(id)}
                inputId={`detail-comment-${post.id}`}
                separateScroll
                topSlot={
                  <article className="contents bg-[var(--fb-surface)]">
                    {/* Author Row sticks smoothly at top=0 as post content scrolls up */}
                    <div
                      ref={detailAuthorRef}
                      className="sticky top-0 z-20 flex items-center justify-between gap-2.5 bg-[var(--fb-surface)]/95 px-4 pb-2 pt-3 backdrop-blur-md"
                    >
                      <button
                        type="button"
                        onClick={() => {
                          closeDetail();
                          navigate('profile', { username: post.author.username });
                        }}
                        className="flex min-w-0 items-center gap-2.5 text-left group"
                      >
                        <Avatar
                          src={post.author.avatarUrl}
                          name={post.author.fullName}
                          isOnline={post.author.isOnline}
                          size="md"
                        />
                        <div className="min-w-0">
                          <div className="flex min-w-0 items-center gap-1.5 leading-tight">
                            <p className="inline-flex min-w-0 items-center gap-1 truncate text-[0.9375rem] font-bold leading-tight text-[var(--fb-ink)] group-hover:underline">
                              <span className="truncate">{post.author.fullName}</span>
                              {post.author.isVerified && <VerifiedBadge size="sm" />}
                            </p>
                            <span className="shrink-0 text-[var(--fb-ink-muted)]" aria-hidden="true">
                              ·
                            </span>
                            <span
                              title={new Date(post.createdAt).toLocaleString()}
                              className="shrink-0 whitespace-nowrap text-[0.8125rem] font-normal text-[var(--fb-ink-muted)]"
                            >
                              {formatRelativeTime(post.createdAt)}
                            </span>
                          </div>
                          <p className="font-display-script truncate text-[0.875rem] leading-tight text-[var(--fb-ink-muted)]">
                            @{post.author.username}
                          </p>
                        </div>
                      </button>

                      {!isAuthor && localFollowStatus !== 'self' && (
                        <button
                          type="button"
                          disabled={followMutation.isPending}
                          onClick={() => {
                            if (!requireUser('Sign in to follow people')) return;
                            followMutation.mutate();
                          }}
                          className={`shrink-0 rounded-full px-3.5 py-1.5 text-[0.8125rem] font-bold transition-colors ${
                            localFollowStatus === 'friends' || localFollowStatus === 'outgoing'
                              ? 'border border-[var(--fb-border)] bg-transparent text-[var(--fb-ink)] hover:bg-[var(--fb-surface-alt)]'
                              : 'bg-[var(--fb-ink)] text-[var(--fb-canvas)] hover:opacity-90'
                          }`}
                        >
                          {localFollowStatus === 'friends' || localFollowStatus === 'outgoing'
                            ? 'Following'
                            : localFollowStatus === 'incoming'
                              ? 'Follow back'
                              : 'Follow'}
                        </button>
                      )}
                    </div>

                    {/* Focal Post Text (Always ABOVE media, generous X.com typography & space) */}
                    {post.content && (
                      <div className="px-4 pt-3 pb-1">
                        <p className="whitespace-pre-wrap break-words font-sans text-[1.0625rem] font-normal leading-[1.46] tracking-[-0.005em] text-[var(--fb-ink)] sm:text-[1.125rem]">
                          <RichText
                            text={post.content}
                            onHashtagClick={(tag) => {
                              closeDetail();
                              navigate('search', { searchQuery: tag });
                            }}
                          />
                        </p>
                      </div>
                    )}

                    {/* Post Media BELOW Text */}
                    {post.media.length > 0 && (
                      <div className="px-4 pt-2.5">
                        {post.media[0].mediaType === 'video' && post.media.length === 1 ? (
                          <div className="overflow-hidden rounded-2xl border border-[var(--fb-border)]/70 bg-black">
                            <ReframedPostVideo
                              src={post.media[0].url}
                              poster={post.media[0].thumbnailUrl || undefined}
                              initialTime={feedVideoStateRef.current.currentTime}
                              initialPaused={feedVideoStateRef.current.paused}
                              initialMuted={feedVideoStateRef.current.muted}
                            />
                          </div>
                        ) : (
                            <FeedMediaCarousel
                              media={post.media}
                              compact
                              videoStateRef={feedVideoStateRef}
                              onVideoRealView={recordRealView}
                              onOpenLightbox={(idx) => setLightboxIndex(idx)}
                              onOpenVideo={(item) => {
                                closeDetail();
                                const isReel = item.caption?.trim().toLowerCase() === 'reel';
                                navigate(isReel ? 'reels' : 'video', {
                                  watchPostId: post.id,
                                  watchFormat: isReel ? 'reel' : 'video',
                                });
                              }}
                              onDoubleTapHeart={() => {
                                if (user) {
                                  setLikeBurstKey((k) => k + 1);
                                  if (localReaction !== 'love') {
                                    if (!requireUser('Sign in to react to posts')) return;
                                    reactMutation.mutate('love');
                                  }
                                }
                              }}
                            />
                        )}
                      </div>
                    )}

                    {/* Link Attachment BELOW Text */}
                    {post.linkUrl && (
                      <a
                        href={post.linkUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="mx-4 mt-2.5 flex items-center justify-between overflow-hidden rounded-xl border border-[var(--fb-border)] bg-[var(--fb-surface-alt)] px-3 py-2 transition-colors hover:bg-[var(--fb-button)]"
                      >
                        <div className="min-w-0 pr-3">
                          <p className="truncate text-[0.75rem] text-[var(--fb-ink-muted)]">
                            {post.linkUrl}
                          </p>
                          <p className="truncate text-[0.875rem] font-bold text-[var(--fb-ink)]">
                            {post.linkTitle || post.linkUrl}
                          </p>
                        </div>
                        <ExternalLink className="h-4 w-4 shrink-0 text-[var(--fb-ink-muted)]" />
                      </a>
                    )}

                    {/* Quoted Repost BELOW Text */}
                    {post.sharedPost && (
                      <button
                        type="button"
                        onClick={() => openPostInspector(post.sharedPost!.id)}
                        className="mx-4 mt-2.5 block w-[calc(100%-2rem)] rounded-xl border border-[var(--fb-border)] p-3 text-left transition-colors hover:bg-[var(--fb-surface-alt)]/75"
                      >
                        <div className="flex items-center gap-1.5 text-[0.8125rem]">
                          <Avatar
                            src={post.sharedPost.author.avatarUrl}
                            name={post.sharedPost.author.fullName}
                            size="xs"
                          />
                          <span className="truncate font-bold text-[var(--fb-ink)]">
                            {post.sharedPost.author.fullName}
                          </span>
                          {post.sharedPost.author.isVerified && <VerifiedBadge size="xs" />}
                          <span className="truncate text-[var(--fb-ink-muted)]">
                            @{post.sharedPost.author.username}
                          </span>
                        </div>
                        {post.sharedPost.content && (
                          <p className="mt-1 line-clamp-3 text-[0.875rem] leading-snug text-[var(--fb-ink)]">
                            {post.sharedPost.content}
                          </p>
                        )}
                      </button>
                    )}

                    {/* Quiet Views & Audience Metadata Line (timestamp moved next to author name) */}
                    {((post.viewCount ?? 0) > 0 || post.audience !== 'public') && (
                      <div className="flex flex-wrap items-center gap-1.5 px-4 pb-2.5 pt-2.5 text-[0.8125rem] text-[var(--fb-ink-muted)]">
                        {(post.viewCount ?? 0) > 0 && (
                          <span>
                            <strong className="font-semibold text-[var(--fb-ink)] font-mono-tabular">
                              {formatCompactCount(post.viewCount ?? 0)}
                            </strong>{' '}
                            {(post.viewCount ?? 0) === 1 ? 'view' : 'views'}
                          </span>
                        )}
                        {(post.viewCount ?? 0) > 0 && post.audience !== 'public' && (
                          <span aria-hidden="true">·</span>
                        )}
                        {post.audience !== 'public' && (
                          <span className="inline-flex items-center gap-1">
                            {post.audience === 'friends' ? (
                              <Users className="h-3 w-3" />
                            ) : (
                              <Lock className="h-3 w-3" />
                            )}
                            <span className="capitalize">{post.audience.replace('_', ' ')}</span>
                          </span>
                        )}
                      </div>
                    )}

                    {/* Reactions Action Bar docks right beneath Author Row once post reaches top, so only comments scroll below */}
                    <div
                      style={{ top: `${detailAuthorH}px` }}
                      className={`sticky z-10 grid grid-cols-4 gap-1 border-y border-[var(--fb-border)] bg-[var(--fb-surface)]/95 px-2 py-0.5 backdrop-blur-md ${
                        (post.viewCount ?? 0) > 0 || post.audience !== 'public' ? '' : 'mt-2.5'
                      }`}
                    >
                      <button
                        type="button"
                        onClick={() => {
                          if (!requireUser('Sign in to react to posts')) return;
                          reactMutation.mutate(localReaction || 'love');
                        }}
                        aria-label={localReaction ? 'Unlike' : 'Like'}
                        title={localReaction ? 'Unlike' : 'Like'}
                        className={`flex h-9 items-center justify-center gap-1.5 rounded-lg transition-transform duration-100 active:scale-95 hover:bg-[var(--fb-surface-alt)] ${
                          localReaction ? 'text-[#F33E58]' : 'text-[var(--fb-ink-muted)]'
                        }`}
                      >
                        <AnimatedHeartIcon
                          filled={Boolean(localReaction)}
                          burstKey={likeBurstKey}
                          className="h-[19px] w-[19px]"
                        />
                        {localTotal > 0 && (
                          <span className="text-[0.8125rem] font-semibold font-mono-tabular">
                            {formatCompactCount(localTotal)}
                          </span>
                        )}
                      </button>
                      <button
                        type="button"
                        onClick={() => document.getElementById(`detail-comment-${post.id}`)?.focus()}
                        aria-label="Comment"
                        title="Comment"
                        className="flex h-9 items-center justify-center gap-1.5 rounded-lg text-[var(--fb-blue)] hover:bg-[var(--fb-surface-alt)]"
                      >
                        <SocialCommentIcon filled className="h-[19px] w-[19px]" />
                        {commentsList.length > 0 && (
                          <span className="text-[0.8125rem] font-semibold font-mono-tabular">
                            {formatCompactCount(commentsList.length)}
                          </span>
                        )}
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          if (!requireUser('Sign in to share posts')) return;
                          setShareOpen(true);
                        }}
                        aria-label="Share"
                        title="Share"
                        className="flex h-9 items-center justify-center rounded-lg text-[var(--fb-ink-muted)] hover:bg-[var(--fb-surface-alt)]"
                      >
                        <SocialShareIcon filled={shareOpen} className="h-[19px] w-[19px]" />
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          if (!requireUser('Sign in to save posts')) return;
                          saveMutation.mutate();
                        }}
                        aria-label={localSaved ? 'Remove bookmark' : 'Save post'}
                        title={localSaved ? 'Saved' : 'Save'}
                        className={`flex h-9 items-center justify-center rounded-lg hover:bg-[var(--fb-surface-alt)] ${
                          localSaved ? 'text-[var(--fb-blue)]' : 'text-[var(--fb-ink-muted)]'
                        }`}
                      >
                        <SocialBookmarkIcon filled={localSaved} className="h-[19px] w-[19px]" />
                      </button>
                    </div>
                  </article>
                }
              />
            </div>
          </div>
        </div>
      )}

      <MediaLightboxModal
        open={lightboxIndex !== null}
        onClose={() => setLightboxIndex(null)}
        media={post.media}
        initialIndex={lightboxIndex ?? 0}
        author={post.author}
        createdAt={post.createdAt}
        content={post.content}
        localReaction={localReaction}
        localTotal={localTotal}
        localSaved={localSaved}
        commentCount={post.commentCount}
        commentsList={commentsList}
        commentsLoading={commentsQuery.isLoading}
        isSubmittingComment={addCommentMutation.isPending}
        currentUser={user}
        onToggleLove={() => {
          if (!requireUser('Sign in to react to posts')) return;
          reactMutation.mutate(localReaction || 'love');
        }}
        onToggleSave={() => {
          if (!requireUser('Sign in to save posts')) return;
          saveMutation.mutate();
        }}
        onOpenShare={() => setShareOpen(true)}
        onNavigateProfile={(uname) => navigate('profile', { username: uname })}
        onAddComment={(content, parentId, media) =>
          addCommentMutation.mutate({ content, parentId, media })
        }
        onReactComment={(id) => reactCommentMutation.mutate(id)}
        onUpdateComment={(id, content) => updateCommentMutation.mutate({ id, content })}
        onDeleteComment={(id) => deleteCommentMutation.mutate(id)}
        postId={post.id}
        postAuthorId={post.authorId}
      />

      {/* Edit Post Modal */}
      <Modal open={editPostOpen} onClose={() => setEditPostOpen(false)} title="Edit post">
        <div className="space-y-4">
          <div className="rounded-md border border-[#CED0D4] bg-white p-3 dark:border-[#3E4042] dark:bg-[#3A3B3C]">
            <HashtagTextarea
              rows={4}
              value={editContent}
              onChange={setEditContent}
              textStyleClass="text-[0.9375rem] leading-[1.48]"
            />
          </div>
          <select
            value={editAudience}
            onChange={(e) => setEditAudience(e.target.value)}
            className="w-full rounded-md border border-[#CED0D4] bg-white px-3 py-2 text-sm dark:border-[#3E4042] dark:bg-[#3A3B3C] dark:text-[#E4E6EB]"
          >
            <option value="public">Public</option>
            <option value="friends">Friends</option>
            <option value="only_me">Only me</option>
          </select>
          <button
            type="button"
            onClick={() => editPostMutation.mutate()}
            disabled={editPostMutation.isPending}
            className="w-full rounded-md bg-[#0866FF] py-2.5 text-sm font-semibold text-white hover:bg-[#075CE6]"
          >
            Save
          </button>
        </div>
      </Modal>

      {/* Share Post Modal */}
      <Modal open={shareOpen} onClose={() => setShareOpen(false)} title="Share post">
        <div className="space-y-4">
          <div className="rounded-md border border-[#CED0D4] bg-white p-3 dark:border-[#3E4042] dark:bg-[#3A3B3C]">
            <HashtagTextarea
              rows={3}
              placeholder="Say something about this..."
              value={shareText}
              onChange={setShareText}
              textStyleClass="text-[0.9375rem] leading-[1.48]"
            />
          </div>
          <button
            type="button"
            onClick={() => shareMutation.mutate()}
            disabled={shareMutation.isPending}
            className="w-full rounded-md bg-[#0866FF] py-2.5 text-sm font-semibold text-white hover:bg-[#075CE6]"
          >
            {shareMutation.isPending ? 'Sharing...' : 'Share now'}
          </button>
        </div>
      </Modal>

      {/* Report Modal */}
      <Modal open={reportOpen} onClose={() => setReportOpen(false)} title="Report post">
        <div className="space-y-4">
          <select
            value={reportReason}
            onChange={(e) => setReportReason(e.target.value)}
            className="w-full rounded-md border border-[#CED0D4] bg-white px-3 py-2 text-sm dark:border-[#3E4042] dark:bg-[#3A3B3C] dark:text-[#E4E6EB]"
          >
            <option value="Spam or misleading">Spam or misleading</option>
            <option value="Harassment or hate speech">Harassment or hate speech</option>
            <option value="Inappropriate or unsafe media">Inappropriate or unsafe media</option>
            <option value="Impersonation or fraud">Impersonation or fraud</option>
          </select>
          <textarea
            rows={3}
            placeholder="Additional details for moderators..."
            value={reportDetails}
            onChange={(e) => setReportDetails(e.target.value)}
            className="w-full rounded-md border border-[#CED0D4] bg-white p-3 text-sm dark:border-[#3E4042] dark:bg-[#3A3B3C] dark:text-[#E4E6EB]"
          />
          <button
            type="button"
            onClick={() => reportMutation.mutate()}
            disabled={reportMutation.isPending}
            className="w-full rounded-md bg-[#E41E3F] py-2.5 text-sm font-semibold text-white hover:bg-[#C91836]"
          >
            Submit report
          </button>
        </div>
      </Modal>
    </>
  );

  if (modalOnly) {
    return modalsBlock;
  }

  return (
    <Card flushMobile className="overflow-visible">
      {feedCardBody}
      {modalsBlock}
    </Card>
  );
}
