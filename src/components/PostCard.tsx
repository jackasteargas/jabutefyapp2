import React, { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  ArrowLeft,
  Bookmark,
  Check,
  Copy,
  ExternalLink,
  EyeOff,
  Flag,
  Globe,
  Lock,
  MoreHorizontal,
  Pencil,
  Trash2,
  Users,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import { apiFetch } from '../lib/api';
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
  formatCompactCount,
  formatRelativeTime,
} from './ui/Primitives';
import { AutoPlayVideo } from './ui/AutoPlayVideo';
import { CommentThread, type ThreadComment } from './ui/CommentThread';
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
    friendshipStatus?: 'self' | 'friends' | 'outgoing' | 'incoming' | 'none';
    followerCount?: number;
  };
  groupId: number | null;
  groupName: string | null;
  pageId: number | null;
  pageName: string | null;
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
}: {
  post: PostItem;
  initialDetailOpen?: boolean;
  modalOnly?: boolean;
  onDetailClose?: () => void;
}) {
  const user = useAppStore((s) => s.user);
  const navigate = useAppStore((s) => s.navigate);
  const openAuthModal = useAppStore((s) => s.openAuthModal);
  const queryClient = useQueryClient();

  const requireUser = (reason: string) => {
    if (!user) {
      openAuthModal(reason);
      return false;
    }
    return true;
  };

  const [menuOpen, setMenuOpen] = useState(false);
  const [pickerOpen, setPickerOpen] = useState(false);
  const [commentsOpen, setCommentsOpen] = useState(false);
  const [detailOpen, setDetailOpen] = useState(initialDetailOpen);
  const [lightboxIndex, setLightboxIndex] = useState<number | null>(null);
  const [expandedText, setExpandedText] = useState(false);

  const closeDetail = () => {
    setDetailOpen(false);
    onDetailClose?.();
  };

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
        queryClient.setQueriesData({ queryKey: ['feed'] }, (old: any) => {
          if (!old || !Array.isArray(old.posts)) return old;
          return {
            ...old,
            posts: old.posts.map((p: any) =>
              p.id === post.id ? { ...p, viewCount: res.viewCount } : p
            ),
          };
        });
        queryClient.invalidateQueries({ queryKey: ['video-recommendations'] });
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

  const followMutation = useMutation({
    mutationFn: async () => {
      const current = localFollowStatus;
      if (current === 'friends' || current === 'outgoing') {
        return apiFetch<{ status: 'none' }>(`/api/friends/${post.authorId}`, { method: 'DELETE' });
      }
      if (current === 'incoming') {
        return apiFetch<{ status: 'friends' | 'none' }>('/api/friends/respond', {
          method: 'POST',
          body: JSON.stringify({ requesterId: post.authorId, action: 'accept' }),
        });
      }
      return apiFetch<{ status: 'friends' | 'outgoing' }>('/api/friends/request', {
        method: 'POST',
        body: JSON.stringify({ targetUserId: post.authorId }),
      });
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
      return { prev };
    },
    onError: (_err, _vars, ctx) => {
      if (ctx?.prev) setLocalFollowStatus(ctx.prev);
    },
    onSuccess: (res) => {
      if (res?.status) setLocalFollowStatus(res.status);
      queryClient.invalidateQueries({ queryKey: ['feed'] });
      queryClient.invalidateQueries({ queryKey: ['friends'] });
      queryClient.invalidateQueries({ queryKey: ['friend-suggestions'] });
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
      return { prevReaction, prevTotal, prevCounts };
    },
    onError: (_err, _vars, ctx) => {
      if (ctx) {
        setLocalReaction(ctx.prevReaction);
        setLocalTotal(ctx.prevTotal);
        setLocalCounts(ctx.prevCounts);
      }
    },
    onSuccess: (data) => {
      setLocalReaction(data.myReaction);
      setLocalCounts(data.reactionCounts);
      setLocalTotal(data.totalReactions);
      setPickerOpen(false);
    },
  });

  const saveMutation = useMutation({
    mutationFn: () => apiFetch<{ isSaved: boolean }>(`/api/posts/${post.id}/save`, { method: 'POST' }),
    onSuccess: (d) => {
      setLocalSaved(d.isSaved);
      queryClient.invalidateQueries({ queryKey: ['feed'] });
    },
  });

  const hideMutation = useMutation({
    mutationFn: () => apiFetch(`/api/posts/${post.id}/hide`, { method: 'POST' }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['feed'] }),
  });

  const editPostMutation = useMutation({
    mutationFn: () =>
      apiFetch(`/api/posts/${post.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ content: editContent, audience: editAudience }),
      }),
    onSuccess: () => {
      setEditPostOpen(false);
      queryClient.invalidateQueries({ queryKey: ['feed'] });
    },
  });

  const deletePostMutation = useMutation({
    mutationFn: () => apiFetch(`/api/posts/${post.id}`, { method: 'DELETE' }),
    onSuccess: () => {
      closeDetail();
      queryClient.invalidateQueries({ queryKey: ['feed'] });
    },
  });

  const shareMutation = useMutation({
    mutationFn: () =>
      apiFetch('/api/posts', {
        method: 'POST',
        body: JSON.stringify({
          content: shareText,
          sharedPostId: post.sharedPostId || post.id,
          audience: 'public',
        }),
      }),
    onSuccess: () => {
      setShareOpen(false);
      setShareText('');
      queryClient.invalidateQueries({ queryKey: ['feed'] });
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
    mutationFn: ({ content, parentId }: { content: string; parentId: number | null }) =>
      apiFetch(`/api/posts/${post.id}/comments`, {
        method: 'POST',
        body: JSON.stringify({ content, parentId }),
      }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['comments', post.id] });
      queryClient.invalidateQueries({ queryKey: ['feed'] });
    },
  });

  const reactCommentMutation = useMutation({
    mutationFn: (commentId: number) =>
      apiFetch(`/api/comments/${commentId}/react`, { method: 'POST' }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['comments', post.id] }),
  });

  const updateCommentMutation = useMutation({
    mutationFn: ({ id, content }: { id: number; content: string }) =>
      apiFetch(`/api/comments/${id}`, {
        method: 'PATCH',
        body: JSON.stringify({ content }),
      }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['comments', post.id] });
    },
  });

  const deleteCommentMutation = useMutation({
    mutationFn: (id: number) => apiFetch(`/api/comments/${id}`, { method: 'DELETE' }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['comments', post.id] });
      queryClient.invalidateQueries({ queryKey: ['feed'] });
    },
  });

  const activeReactionMeta = REACTIONS.find((r) => r.type === localReaction);
  const topReactions = Object.entries(localCounts)
    .filter(([, count]) => count > 0)
    .sort((a, b) => b[1] - a[1])
    .slice(0, 3);

  const isAuthor = user?.id === post.authorId;
  const canModerate = isAuthor || user?.role === 'admin' || user?.role === 'moderator';
  const isLongText = post.content.length > 320;
  const visibleContent =
    isLongText && !expandedText ? `${post.content.slice(0, 320).trimEnd()}...` : post.content;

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

  const feedCardBody = modalOnly ? null : (
    <>
      {/* Compact single-line header: proportional avatar, Name, truncating @username, Follow, time, ••• */}
      <div className="flex items-center justify-between gap-1.5 px-3 pt-2.5 sm:px-3.5">
        <div className="flex min-w-0 flex-1 items-center gap-2">
          <button
            type="button"
            onClick={() => navigate('profile', { username: post.author.username })}
            className="-my-1 inline-flex shrink-0 items-center justify-center"
          >
            <Avatar
              src={post.author.avatarUrl}
              name={post.author.fullName}
              size="sm"
              isOnline={post.author.isOnline}
            />
          </button>

          <div className="flex min-w-0 flex-1 items-center gap-1 text-[14px] leading-tight">
            <button
              type="button"
              title={post.author.fullName}
              onClick={() => navigate('profile', { username: post.author.username })}
              className="min-w-[48px] flex-[0_1_auto] truncate font-bold text-[#050505] hover:underline dark:text-[#E4E6EB]"
            >
              {post.author.fullName}
            </button>
            <button
              type="button"
              title={`@${post.author.username}`}
              onClick={() => navigate('profile', { username: post.author.username })}
              className="min-w-[40px] flex-[0_9999_auto] truncate text-[13.5px] text-[#65676B] dark:text-[#B0B3B8]"
            >
              @{post.author.username}
            </button>
            {!isAuthor && localFollowStatus !== 'self' && (
              <>
                <span className="shrink-0 text-[#65676B] dark:text-[#B0B3B8]" aria-hidden="true">
                  ·
                </span>
                <button
                  type="button"
                  disabled={followMutation.isPending}
                  onClick={() => {
                    if (!requireUser('Sign in to follow people')) return;
                    followMutation.mutate();
                  }}
                  className={`shrink-0 whitespace-nowrap text-[13px] font-semibold transition-colors ${
                    localFollowStatus === 'friends' || localFollowStatus === 'outgoing'
                      ? 'text-[#65676B] hover:text-[#050505] dark:text-[#B0B3B8] dark:hover:text-[#E4E6EB]'
                      : 'text-[#0866FF] hover:text-[#075CE6] hover:underline dark:text-[#5AA7FF]'
                  }`}
                >
                  {localFollowStatus === 'friends' || localFollowStatus === 'outgoing'
                    ? 'Following'
                    : localFollowStatus === 'incoming'
                      ? 'Follow back'
                      : 'Follow'}
                </button>
              </>
            )}
            <span className="shrink-0 text-[#65676B] dark:text-[#B0B3B8]" aria-hidden="true">
              ·
            </span>
            <span
              title={new Date(post.createdAt).toLocaleString()}
              className="shrink-0 whitespace-nowrap text-[13px] text-[#65676B] dark:text-[#B0B3B8]"
            >
              {formatRelativeTime(post.createdAt)}
            </span>
            {post.audience !== 'public' && (
              <span
                title={`Audience: ${post.audience}`}
                className="shrink-0 text-[#65676B] dark:text-[#B0B3B8]"
              >
                {post.audience === 'friends' ? (
                  <Users className="inline h-3 w-3" />
                ) : (
                  <Lock className="inline h-3 w-3" />
                )}
              </span>
            )}
          </div>
        </div>

        {/* Right options menu trigger */}
        <div className="relative flex shrink-0 items-center">
          <button
            type="button"
            onClick={() => setMenuOpen((v) => !v)}
            aria-label="Post options"
            className="-mr-1.5 flex h-7 w-7 items-center justify-center rounded-full text-[#65676B] transition-colors hover:bg-[#F0F2F5] dark:text-[#B0B3B8] dark:hover:bg-[#3A3B3C]"
          >
            <MoreHorizontal className="h-[18px] w-[18px]" />
          </button>

          {menuOpen && (
            <div className="absolute right-0 top-8 z-20 w-56 rounded-xl bg-white py-1.5 shadow-[0_12px_28px_rgba(0,0,0,0.2)] dark:border dark:border-[#3E4042] dark:bg-[#242526]">
              <button
                type="button"
                onClick={() => {
                  if (!requireUser('Sign in to save posts')) return;
                  saveMutation.mutate();
                  setMenuOpen(false);
                }}
                className="flex w-full items-center gap-3 px-3.5 py-2.5 text-left text-[14px] font-semibold text-[#050505] hover:bg-[#F0F2F5] dark:text-[#E4E6EB] dark:hover:bg-[#3A3B3C]"
              >
                <Bookmark className="h-4 w-4" />
                <span>{localSaved ? 'Unsave post' : 'Save post'}</span>
              </button>
              <button
                type="button"
                onClick={handleCopyLink}
                className="flex w-full items-center gap-3 px-3.5 py-2.5 text-left text-[14px] font-semibold text-[#050505] hover:bg-[#F0F2F5] dark:text-[#E4E6EB] dark:hover:bg-[#3A3B3C]"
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
                  className="flex w-full items-center gap-3 px-3.5 py-2.5 text-left text-[14px] font-semibold text-[#050505] hover:bg-[#F0F2F5] dark:text-[#E4E6EB] dark:hover:bg-[#3A3B3C]"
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
                  className="flex w-full items-center gap-3 px-3.5 py-2.5 text-left text-[14px] font-semibold text-[#050505] hover:bg-[#F0F2F5] dark:text-[#E4E6EB] dark:hover:bg-[#3A3B3C]"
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
                  className="flex w-full items-center gap-3 px-3.5 py-2.5 text-left text-[14px] font-semibold text-[#E41E3F] hover:bg-[#FFF0F2] dark:hover:bg-red-950/30"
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
                  className="flex w-full items-center gap-3 px-3.5 py-2.5 text-left text-[14px] font-semibold text-[#E41E3F] hover:bg-[#FFF0F2] dark:hover:bg-red-950/30"
                >
                  <Flag className="h-4 w-4" />
                  <span>Report post</span>
                </button>
              )}
            </div>
          )}
        </div>
      </div>

      {/* Full-width Text Content directly below header */}
      {post.content && (
        <p className="mt-1.5 whitespace-pre-wrap break-words px-3 text-[14.5px] leading-[1.42] text-[#050505] dark:text-[#E4E6EB] sm:px-3.5 sm:text-[15px]">
          <RichText text={visibleContent} />
          {isLongText && !expandedText && (
            <button
              type="button"
              onClick={() => setExpandedText(true)}
              className="ml-1 font-medium text-[#65676B] hover:underline dark:text-[#B0B3B8]"
            >
              See more
            </button>
          )}
        </p>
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
            <p className="truncate text-[12px] text-[#65676B] dark:text-[#B0B3B8]">{post.linkUrl}</p>
            <p className="truncate text-[14.5px] font-bold text-[#050505] dark:text-[#E4E6EB]">
              {post.linkTitle || post.linkUrl}
            </p>
          </div>
          <ExternalLink className="h-4 w-4 shrink-0 text-[#65676B]" />
        </a>
      )}

      {/* Edge-to-edge full-width Media */}
      {post.media.length > 0 && (
        <div className="mt-1.5 w-full overflow-hidden rounded-xl [&>div]:mt-0">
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

      {/* Shared Post Embed */}
      {post.sharedPost && (
        <div className="mx-3 mt-2 rounded-xl border border-[#CED0D4] p-3 dark:border-[#3E4042] sm:mx-3.5">
          <div className="flex items-center gap-1.5 text-[13.5px]">
            <Avatar
              src={post.sharedPost.author.avatarUrl}
              name={post.sharedPost.author.fullName}
              size="xs"
            />
            <button
              type="button"
              onClick={() =>
                navigate('profile', { username: post.sharedPost!.author.username })
              }
              className="min-w-[44px] flex-[0_1_auto] truncate font-bold text-[#050505] hover:underline dark:text-[#E4E6EB]"
            >
              {post.sharedPost.author.fullName}
            </button>
            <span className="min-w-[36px] flex-[0_9999_auto] truncate text-[#65676B] dark:text-[#B0B3B8]">
              @{post.sharedPost.author.username}
            </span>
            <span className="shrink-0 text-[#65676B] dark:text-[#B0B3B8]">·</span>
            <span className="shrink-0 text-[12.5px] text-[#65676B] dark:text-[#B0B3B8]">
              {formatRelativeTime(post.sharedPost.createdAt)}
            </span>
          </div>
          {post.sharedPost.content && (
            <p className="mt-1 text-[14px] text-[#050505] dark:text-[#E4E6EB]">
              <RichText text={post.sharedPost.content} />
            </p>
          )}
          {post.sharedPost.media[0] &&
            (post.sharedPost.media[0].mediaType === 'video' ? (
              <div className="mt-2 overflow-hidden rounded-lg bg-black">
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
          post.media.length > 0 ? 'mt-0' : 'mt-1.5'
        } grid grid-cols-4 gap-1 border-t border-[#F0F2F5] px-2 py-1 dark:border-[#3A3B3C]/70 sm:px-3`}
      >
        <div
          className="relative flex"
          onMouseEnter={() => setPickerOpen(true)}
          onMouseLeave={() => setPickerOpen(false)}
        >
          {pickerOpen && user && (
            <div className="absolute bottom-full left-0 z-20 mb-2 hidden sm:flex items-center gap-1 rounded-full border border-[#E4E6EB] bg-white px-2 py-1 shadow-[0_4px_16px_rgba(0,0,0,0.18)] dark:border-[#3E4042] dark:bg-[#242526]">
              {REACTIONS.map((r) => (
                <button
                  key={r.type}
                  type="button"
                  title={r.label}
                  onClick={() => {
                    if (!requireUser('Sign in to react to posts')) return;
                    reactMutation.mutate(r.type);
                  }}
                  className="flex h-9 w-9 items-center justify-center rounded-full text-[22px] transition-transform duration-150 hover:-translate-y-1 hover:scale-125"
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
            className={`flex min-h-[42px] w-full items-center justify-center gap-1.5 rounded-lg px-2 py-1.5 transition-transform duration-100 active:scale-95 hover:bg-[#F0F2F5] dark:hover:bg-[#3A3B3C]/60 ${
              localReaction
                ? 'text-[#F33E58]'
                : 'text-[#4B5563] hover:text-[#050505] dark:text-[#B0B3B8] dark:hover:text-[#E4E6EB]'
            }`}
          >
            <AnimatedHeartIcon
              filled={Boolean(localReaction)}
              burstKey={likeBurstKey}
              className="h-[20px] w-[20px]"
            />
            {localTotal > 0 && (
              <span className="text-[13px] font-semibold font-mono-tabular">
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
          className={`flex min-h-[42px] w-full items-center justify-center gap-1.5 rounded-lg px-2 py-1.5 transition-colors active:scale-95 hover:bg-[#F0F2F5] dark:hover:bg-[#3A3B3C]/60 ${
            commentsOpen || detailOpen
              ? 'text-[#0866FF] dark:text-[#5AA7FF]'
              : 'text-[#4B5563] hover:text-[#050505] dark:text-[#B0B3B8] dark:hover:text-[#E4E6EB]'
          }`}
        >
          <SocialCommentIcon filled={commentsOpen || detailOpen} className="h-[20px] w-[20px]" />
          {post.commentCount > 0 && (
            <span className="text-[13px] font-semibold font-mono-tabular">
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
          className="flex min-h-[42px] w-full items-center justify-center rounded-lg px-2 py-1.5 text-[#4B5563] transition-colors active:scale-95 hover:bg-[#F0F2F5] hover:text-[#050505] dark:text-[#B0B3B8] dark:hover:bg-[#3A3B3C]/60 dark:hover:text-[#E4E6EB]"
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
          className={`flex min-h-[42px] w-full items-center justify-center rounded-lg px-2 py-1.5 transition-colors active:scale-95 hover:bg-[#F0F2F5] dark:hover:bg-[#3A3B3C]/60 ${
            localSaved
              ? 'text-[#0866FF] dark:text-[#5AA7FF]'
              : 'text-[#4B5563] hover:text-[#050505] dark:text-[#B0B3B8] dark:hover:text-[#E4E6EB]'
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
      {/* REFRAMED POST + LARGE COMMENTS SHEET */}
      {detailOpen && (
        <div
          className="fixed inset-0 z-50 flex flex-col bg-white dark:bg-[#242526] sm:items-center sm:justify-center sm:bg-black/70 sm:p-4"
          onMouseDown={(e) => {
            if (e.target === e.currentTarget) closeDetail();
          }}
        >
          <div className="flex h-[100dvh] w-full flex-col overflow-hidden bg-white dark:bg-[#242526] sm:h-[92dvh] sm:max-w-[600px] sm:rounded-xl sm:shadow-2xl">
            {/* Compact Top Bar: Back arrow + Author avatar/name/time + Close */}
            <div className="flex shrink-0 items-center justify-between border-b border-[#E4E6EB] px-3 py-2 dark:border-[#3E4042]">
              <div className="flex items-center gap-2.5 min-w-0">
                <button
                  type="button"
                  onClick={closeDetail}
                  aria-label="Back"
                  className="flex h-8 w-8 items-center justify-center rounded-full text-[#050505] hover:bg-[#F0F2F5] dark:text-[#E4E6EB] dark:hover:bg-[#3A3B3C]"
                >
                  <ArrowLeft className="h-4.5 w-4.5" />
                </button>
                <Avatar src={post.author.avatarUrl} name={post.author.fullName} size="sm" />
                <div className="min-w-0">
                  <div className="flex items-center gap-1.5">
                    <p className="truncate text-[13.5px] font-semibold text-[#050505] dark:text-[#E4E6EB]">
                      {post.author.fullName}
                    </p>
                    {user && !isAuthor && localFollowStatus !== 'self' && (
                      <>
                        <span className="text-[#65676B] dark:text-[#B0B3B8]" aria-hidden="true">
                          ·
                        </span>
                        <button
                          type="button"
                          disabled={followMutation.isPending}
                          onClick={() => {
                      if (!requireUser('Sign in to follow people')) return;
                      followMutation.mutate();
                    }}
                          className={`shrink-0 text-[12.5px] font-semibold ${
                            localFollowStatus === 'friends' || localFollowStatus === 'outgoing'
                              ? 'text-[#65676B] dark:text-[#B0B3B8]'
                              : 'text-[#0866FF] hover:underline dark:text-[#5AA7FF]'
                          }`}
                        >
                          {localFollowStatus === 'friends' || localFollowStatus === 'outgoing'
                            ? 'Following'
                            : localFollowStatus === 'incoming'
                              ? 'Follow back'
                              : 'Follow'}
                        </button>
                      </>
                    )}
                  </div>
                  <p className="flex items-center gap-1 text-[11px] text-[#65676B] dark:text-[#B0B3B8]">
                    <span>{formatRelativeTime(post.createdAt)}</span>
                    <span>·</span>
                    <Globe className="h-2.5 w-2.5" />
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={closeDetail}
                aria-label="Close detail view"
                className="flex h-8 w-8 items-center justify-center rounded-full bg-[#F0F2F5] text-[#050505] dark:bg-[#3A3B3C] dark:text-[#E4E6EB]"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            {/* Compact Reframed Post/Video Stage above Comments (always smaller than comments area) */}
            <div className="shrink-0 border-b-[4px] border-[#F0F2F5] bg-white dark:border-[#18191A] dark:bg-[#242526]">
              {post.media[0] && (
                <div className="w-full bg-black">
                  {post.media[0].mediaType === 'video' ? (
                    <ReframedPostVideo
                      src={post.media[0].url}
                      poster={post.media[0].thumbnailUrl || undefined}
                      initialTime={feedVideoStateRef.current.currentTime}
                      initialPaused={feedVideoStateRef.current.paused}
                      initialMuted={feedVideoStateRef.current.muted}
                    />
                  ) : (
                    <img
                      src={post.media[0].url}
                      alt={post.media[0].caption || 'Post photo'}
                      referrerPolicy="no-referrer"
                      className="h-[22dvh] w-full object-contain sm:h-[25dvh]"
                    />
                  )}
                </div>
              )}

              {post.content && (
                <p className="line-clamp-2 whitespace-pre-wrap px-3.5 pt-2 text-[13px] leading-snug text-[#050505] dark:text-[#E4E6EB]">
                  <RichText
                    text={post.content}
                    onHashtagClick={(tag) => {
                      closeDetail();
                      navigate('search', { searchQuery: tag });
                    }}
                  />
                </p>
              )}

              {/* Compact 4-icon strip + reaction summary */}
              <div className="mt-1 flex items-center justify-between border-t border-[#EFEFEF] px-2 py-0.5 dark:border-[#3E4042]">
                <div className="grid flex-1 grid-cols-4 gap-1">
                  <button
                    type="button"
                    onClick={() => {
                      if (!requireUser('Sign in to react to posts')) return;
                      reactMutation.mutate(localReaction || 'love');
                    }}
                    aria-label={localReaction ? 'Unlike' : 'Like'}
                    title={localReaction ? 'Unlike' : 'Like'}
                    className={`flex h-9 items-center justify-center gap-1.5 rounded-lg transition-transform duration-100 active:scale-95 hover:bg-[#F0F2F5] dark:hover:bg-[#3A3B3C]/60 ${
                      localReaction ? 'text-[#F33E58]' : 'text-[#4B5563] dark:text-[#B0B3B8]'
                    }`}
                  >
                    <AnimatedHeartIcon
                      filled={Boolean(localReaction)}
                      burstKey={likeBurstKey}
                      className="h-[19px] w-[19px]"
                    />
                    {localTotal > 0 && (
                      <span className="text-[12.5px] font-semibold font-mono-tabular">
                        {formatCompactCount(localTotal)}
                      </span>
                    )}
                  </button>
                  <button
                    type="button"
                    onClick={() => document.getElementById(`detail-comment-${post.id}`)?.focus()}
                    aria-label="Comment"
                    title="Comment"
                    className="flex h-9 items-center justify-center rounded-lg text-[#0866FF] hover:bg-[#F0F2F5] dark:text-[#5AA7FF] dark:hover:bg-[#3A3B3C]/60"
                  >
                    <SocialCommentIcon filled className="h-[19px] w-[19px]" />
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      if (!requireUser('Sign in to share posts')) return;
                      setShareOpen(true);
                    }}
                    aria-label="Share"
                    title="Share"
                    className="flex h-9 items-center justify-center rounded-lg text-[#4B5563] hover:bg-[#F0F2F5] dark:text-[#B0B3B8] dark:hover:bg-[#3A3B3C]/60"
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
                    className={`flex h-9 items-center justify-center rounded-lg hover:bg-[#F0F2F5] dark:hover:bg-[#3A3B3C]/60 ${
                      localSaved ? 'text-[#0866FF] dark:text-[#5AA7FF]' : 'text-[#4B5563] dark:text-[#B0B3B8]'
                    }`}
                  >
                    <SocialBookmarkIcon filled={localSaved} className="h-[19px] w-[19px]" />
                  </button>
                </div>
              </div>
            </div>

            {/* Large Scrollable Comments Section (occupies the majority of space below) */}
            <div className="min-h-0 flex-1 overflow-y-auto px-4 py-3 no-scrollbar">
              <div className="mb-2.5 flex items-center justify-between">
                <span className="text-[13.5px] font-bold text-[#050505] dark:text-[#E4E6EB]">
                  Comments{' '}
                  <span className="font-mono-tabular text-[12px] font-semibold text-[#65676B] dark:text-[#B0B3B8]">
                    ({formatCompactCount(commentsList.length)})
                  </span>
                </span>
                {localTotal > 0 && (
                  <div className="flex items-center gap-1.5 text-[12px] text-[#65676B] dark:text-[#B0B3B8]">
                    <span className="flex items-center -space-x-1">
                      {topReactions.map(([type]) => (
                        <ReactionBadge key={type} type={type} size="xs" />
                      ))}
                    </span>
                    <span className="font-mono-tabular">{formatCompactCount(localTotal)}</span>
                  </div>
                )}
              </div>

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
                onAddComment={(content, parentId) =>
                  addCommentMutation.mutate({ content, parentId })
                }
                isSubmitting={addCommentMutation.isPending}
                onReactComment={(id) => reactCommentMutation.mutate(id)}
                onUpdateComment={(id, content) =>
                  updateCommentMutation.mutate({ id, content })
                }
                onDeleteComment={(id) => deleteCommentMutation.mutate(id)}
                inputId={`detail-comment-${post.id}`}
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
        onAddComment={(content, parentId) => addCommentMutation.mutate({ content, parentId })}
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
              textStyleClass="text-[15px] leading-[1.48]"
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
              textStyleClass="text-[15px] leading-[1.48]"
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
