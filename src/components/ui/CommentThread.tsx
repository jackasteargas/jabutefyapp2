import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useAppStore } from '../../store/useAppStore';
import { apiFetch, uploadMediaWithProgress } from '../../lib/api';
import {
  Check,
  Copy,
  CornerDownRight,
  Flag,
  Image as ImageIcon,
  Loader2,
  MoreHorizontal,
  Pencil,
  Reply,
  SendHorizontal,
  Smile,
  Trash2,
  X,
} from 'lucide-react';
import {
  AnimatedHeartIcon,
  Avatar,
  SocialCommentIcon,
  VerifiedBadge,
  formatCompactCount,
  formatRelativeTime,
} from './Primitives';
import { RichText } from './RichText';
import { MentionDropdown, useMentionAutocomplete } from './MentionPicker';
import { CommentMediaPicker, CommentStickerGraphic } from './CommentMediaAssets';

export type CommentMediaType = '' | 'photo' | 'sticker' | 'gif';

export interface CommentMediaPayload {
  mediaUrl: string;
  mediaType: 'photo' | 'sticker' | 'gif';
}

export interface ThreadComment {
  id: number;
  postId: number;
  parentId: number | null;
  content: string;
  mediaUrl?: string;
  mediaType?: string;
  createdAt: string;
  author: {
    id: number;
    username: string;
    fullName: string;
    avatarUrl: string;
    isVerified?: boolean;
    role?: string;
  };
  reactionCount?: number;
  myReaction?: boolean;
}

const REPLIES_PAGE_SIZE = 6;

const REPLY_HANDLE_COLORS = [
  'text-[#1D9BF0] dark:text-[#4AB3F4]',
  'text-[#8B5CF6] dark:text-[#A78BFA]',
  'text-[#EC4899] dark:text-[#F472B6]',
  'text-[#10B981] dark:text-[#34D399]',
  'text-[#F59E0B] dark:text-[#FBBF24]',
];

function getHandleColor(username: string): string {
  let hash = 0;
  for (let i = 0; i < username.length; i++) {
    hash = (hash * 31 + username.charCodeAt(i)) % 997;
  }
  return REPLY_HANDLE_COLORS[Math.abs(hash) % REPLY_HANDLE_COLORS.length];
}

export function CommentThread({
  comments,
  isLoading,
  postAuthorId,
  postAuthorUsername: _postAuthorUsername,
  currentUser,
  onNavigateProfile,
  onAddComment,
  isSubmitting = false,
  onReactComment,
  onUpdateComment,
  onDeleteComment,
  inputId,
  showComposer = true,
  compact = false,
  separateScroll = false,
  topSlot,
}: {
  comments: ThreadComment[];
  isLoading?: boolean;
  postAuthorId?: number;
  postAuthorUsername?: string;
  currentUser?: {
    id: number;
    fullName: string;
    username: string;
    avatarUrl: string;
    role?: string;
  } | null;
  onNavigateProfile: (username: string) => void;
  onAddComment: (content: string, parentId: number | null, media?: CommentMediaPayload) => void;
  isSubmitting?: boolean;
  onReactComment?: (commentId: number) => void;
  onUpdateComment?: (id: number, content: string) => void;
  onDeleteComment?: (id: number) => void;
  inputId?: string;
  showComposer?: boolean;
  compact?: boolean;
  separateScroll?: boolean;
  topSlot?: React.ReactNode;
}) {
  const [replyTo, setReplyTo] = useState<ThreadComment | null>(null);
  const [text, setText] = useState('');
  const [editingId, setEditingId] = useState<number | null>(null);
  const [editingText, setEditingText] = useState('');
  const [openMenuId, setOpenMenuId] = useState<number | null>(null);
  const [copiedCommentId, setCopiedCommentId] = useState<number | null>(null);
  const [reportingId, setReportingId] = useState<number | null>(null);
  const [expandedReplyCounts, setExpandedReplyCounts] = useState<Record<number, number>>({});
  const [burstKeys, setBurstKeys] = useState<Record<number, number>>({});

  // Attachment state for photo, sticker, or GIF
  const [pendingMedia, setPendingMedia] = useState<CommentMediaPayload | null>(null);
  const [uploadingMedia, setUploadingMedia] = useState(false);
  const [uploadError, setUploadError] = useState('');
  const [pickerTab, setPickerTab] = useState<'sticker' | 'gif' | null>(null);
  const photoInputRef = useRef<HTMLInputElement>(null);
  const gifInputRef = useRef<HTMLInputElement>(null);
  const commentInputRef = useRef<HTMLInputElement>(null);
  const mention = useMentionAutocomplete(text, setText, commentInputRef);

  useEffect(() => {
    if (openMenuId === null) return;
    const onPointerDown = (e: PointerEvent) => {
      if (!(e.target as HTMLElement | null)?.closest('[data-comment-menu="true"]')) {
        setOpenMenuId(null);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpenMenuId(null);
    };
    document.addEventListener('pointerdown', onPointerDown);
    window.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('pointerdown', onPointerDown);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [openMenuId]);

  const { byId, childrenByParent, roots } = useMemo(() => {
    const map = new Map<number, ThreadComment>();
    const children = new Map<number, ThreadComment[]>();
    const rootList: ThreadComment[] = [];

    for (const c of comments) {
      map.set(c.id, c);
    }
    for (const c of comments) {
      if (c.parentId && map.has(c.parentId)) {
        const list = children.get(c.parentId) || [];
        list.push(c);
        children.set(c.parentId, list);
      } else {
        rootList.push(c);
      }
    }

    rootList.sort(
      (a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()
    );
    children.forEach((list) =>
      list.sort(
        (a, b) => new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime()
      )
    );

    return { byId: map, childrenByParent: children, roots: rootList };
  }, [comments]);

  const findRootId = (commentId: number): number => {
    let curr = byId.get(commentId);
    const seen = new Set<number>();
    while (curr && curr.parentId && byId.has(curr.parentId) && !seen.has(curr.id)) {
      seen.add(curr.id);
      curr = byId.get(curr.parentId);
    }
    return curr?.id ?? commentId;
  };

  // Flatten all replies of a root thread chronologically like Twitter conversations
  const getThreadReplies = (rootId: number): ThreadComment[] => {
    const result: ThreadComment[] = [];
    const queue = [...(childrenByParent.get(rootId) || [])];
    while (queue.length > 0) {
      const next = queue.shift()!;
      result.push(next);
      const kids = childrenByParent.get(next.id);
      if (kids && kids.length > 0) {
        queue.push(...kids);
      }
    }
    result.sort(
      (a, b) => new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime()
    );
    return result;
  };

  const handleFileUpload = async (file: File, preferredType: 'photo' | 'gif') => {
    setUploadError('');
    setUploadingMedia(true);
    setPickerTab(null);
    try {
      const res = await uploadMediaWithProgress(file);
      const isGif = file.type === 'image/gif' || file.name.toLowerCase().endsWith('.gif');
      setPendingMedia({
        mediaUrl: res.url,
        mediaType: isGif ? 'gif' : preferredType,
      });
    } catch (err) {
      setUploadError((err as Error)?.message || 'Upload failed');
    } finally {
      setUploadingMedia(false);
    }
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = text.trim();
    if ((!trimmed && !pendingMedia) || uploadingMedia) return;
    if (replyTo) {
      const rootId = findRootId(replyTo.id);
      const existingRepliesCount = getThreadReplies(rootId).length;
      setExpandedReplyCounts((prev) => ({
        ...prev,
        [rootId]: Math.max(prev[rootId] || REPLIES_PAGE_SIZE, existingRepliesCount + 1),
      }));
    }
    onAddComment(trimmed, replyTo?.id ?? null, pendingMedia ?? undefined);
    setText('');
    setPendingMedia(null);
    setPickerTab(null);
    setReplyTo(null);
  };

  const renderCommentAttachment = (comment: ThreadComment, isReply = false) => {
    if (!comment.mediaUrl) return null;
    if (comment.mediaType === 'sticker' || comment.mediaUrl.startsWith('sticker:')) {
      return (
        <div className="mt-1.5">
          <CommentStickerGraphic
            stickerId={comment.mediaUrl}
            sizeClass={isReply ? 'h-14 w-14' : 'h-20 w-20'}
          />
        </div>
      );
    }
    return (
      <div className="mt-1.5 inline-block overflow-hidden rounded-2xl border border-[#EFF3F4] bg-black/5 dark:border-[#2F3336]">
        <img
          src={comment.mediaUrl}
          alt={comment.mediaType === 'gif' ? 'Comment GIF' : 'Comment photo'}
          referrerPolicy="no-referrer"
          className={
            isReply
              ? 'max-h-36 max-w-[180px] object-cover'
              : 'max-h-48 max-w-[230px] object-cover'
          }
        />
      </div>
    );
  };

  const renderTweetRow = (
    comment: ThreadComment,
    options: { showConnectorBelow: boolean; replyCount?: number; isReply?: boolean }
  ) => {
    const isReply = Boolean(options.isReply);
    const parentComment = comment.parentId ? byId.get(comment.parentId) : null;
    const replyingTarget = parentComment ? parentComment.author.username : null;
    const isOwner = currentUser?.id === comment.author.id;
    const isPostAuthor = Boolean(postAuthorId && comment.author.id === postAuthorId);
    const canDelete =
      isOwner || currentUser?.role === 'admin' || currentUser?.role === 'moderator';
    const handleColor = replyingTarget ? getHandleColor(replyingTarget) : '';
    const likeCount = comment.reactionCount || 0;
    const replyCount = options.replyCount ?? (childrenByParent.get(comment.id)?.length || 0);

    return (
      <div
        key={comment.id}
        className={`group/comment flex items-stretch ${isReply ? 'gap-2' : 'gap-2.5'} ${
          options.showConnectorBelow ? 'pb-2' : 'pb-0'
        }`}
      >
        {/* Left Avatar + optional thread connector line */}
        <div className={`flex shrink-0 flex-col items-center ${isReply ? 'w-6' : 'w-10'}`}>
          <button
            type="button"
            onClick={() => onNavigateProfile(comment.author.username)}
            className="shrink-0 rounded-full transition-transform duration-150 hover:opacity-90 active:scale-95"
          >
            <Avatar
              src={comment.author.avatarUrl}
              name={comment.author.fullName}
              size={isReply ? 'xs' : 'md'}
              className={isReply ? 'h-6 w-6' : 'h-9 w-9'}
            />
          </button>
          {options.showConnectorBelow && (
            <span
              aria-hidden="true"
              className="mt-1.5 w-[2px] flex-1 rounded-full bg-[var(--fb-border)]"
            />
          )}
        </div>

        {/* Right comment content column */}
        <div className="min-w-0 flex-1">
          {/* Header: Single-line Name + optional Author label · @handle · time + options (...) */}
          <div className="flex items-center justify-between gap-1.5">
            <div className="flex min-w-0 flex-1 flex-nowrap items-center gap-1 overflow-hidden leading-[1.2]">
              <button
                type="button"
                onClick={() => onNavigateProfile(comment.author.username)}
                className={`inline-flex min-w-0 flex-[0_1_auto] items-center gap-1 truncate text-[var(--fb-ink)] hover:underline ${
                  isReply
                    ? 'text-[0.78rem] font-semibold tracking-[-0.005em]'
                    : 'text-[0.84rem] font-bold tracking-[-0.01em]'
                }`}
              >
                <span className="truncate">{comment.author.fullName}</span>
                {comment.author.isVerified && <VerifiedBadge size={isReply ? 'xs' : 'sm'} />}
              </button>
              {isPostAuthor && (
                <span
                  className="shrink-0 rounded-md bg-[var(--fb-blue-soft)] px-1.5 py-[1px] text-[0.65rem] font-bold tracking-wide text-[var(--fb-blue)]"
                >
                  Author
                </span>
              )}
              <span
                className={`min-w-0 flex-[0_9999_auto] truncate text-[var(--fb-ink-muted)] ${
                  isReply ? 'text-[0.7rem]' : 'text-[0.74rem]'
                }`}
              >
                @{comment.author.username}
              </span>
              <span
                aria-hidden="true"
                className="shrink-0 text-[0.72rem] text-[var(--fb-ink-muted)]"
              >
                ·
              </span>
              <span
                className="shrink-0 whitespace-nowrap text-[0.72rem] text-[var(--fb-ink-muted)]"
              >
                {formatRelativeTime(comment.createdAt)}
              </span>
            </div>

            <div className="relative shrink-0" data-comment-menu="true">
              <button
                type="button"
                aria-label={isReply ? 'Reply options' : 'Comment options'}
                aria-expanded={openMenuId === comment.id}
                onClick={(e) => {
                  e.stopPropagation();
                  setOpenMenuId((prev) => (prev === comment.id ? null : comment.id));
                }}
                className={`-my-1 -mr-1 flex items-center justify-center rounded-full text-[var(--fb-ink-muted)] transition-colors hover:bg-[var(--fb-button)] hover:text-[var(--fb-ink)] active:scale-95 ${
                  isReply ? 'h-5 w-5' : 'h-6 w-6'
                }`}
              >
                <MoreHorizontal className={isReply ? 'h-3.5 w-3.5' : 'h-4 w-4'} />
              </button>

              {openMenuId === comment.id && (
                <div
                  role="menu"
                  className="animate-popover-in absolute right-0 top-full z-40 mt-1 w-44 overflow-hidden rounded-xl border border-[var(--fb-border)] bg-[var(--fb-surface)] py-1 shadow-[0_10px_24px_rgba(7,19,48,0.18)] dark:shadow-[0_14px_30px_rgba(0,0,0,0.65)]"
                >
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      setOpenMenuId(null);
                      if (!currentUser) {
                        useAppStore.getState().openAuthModal('Sign in to reply to comments');
                        return;
                      }
                      setReplyTo(comment);
                      if (inputId) {
                        setTimeout(() => document.getElementById(inputId)?.focus(), 30);
                      }
                    }}
                    className="flex w-full items-center gap-2.5 px-3 py-2 text-left text-[0.8125rem] font-medium text-[var(--fb-ink)] hover:bg-[var(--fb-surface-alt)]"
                  >
                    <Reply className="h-3.5 w-3.5 text-[var(--fb-ink-muted)]" />
                    <span>Reply</span>
                  </button>

                  {comment.content && (
                    <button
                      type="button"
                      role="menuitem"
                      onClick={async () => {
                        try {
                          await navigator.clipboard.writeText(comment.content);
                          setCopiedCommentId(comment.id);
                          setTimeout(() => {
                            setCopiedCommentId((prev) => (prev === comment.id ? null : prev));
                          }, 1600);
                        } catch {
                          // Ignore clipboard errors
                        }
                        setOpenMenuId(null);
                      }}
                      className="flex w-full items-center gap-2.5 px-3 py-2 text-left text-[0.8125rem] font-medium text-[var(--fb-ink)] hover:bg-[var(--fb-surface-alt)]"
                    >
                      {copiedCommentId === comment.id ? (
                        <Check className="h-3.5 w-3.5 text-[#31A24C]" />
                      ) : (
                        <Copy className="h-3.5 w-3.5 text-[var(--fb-ink-muted)]" />
                      )}
                      <span>{copiedCommentId === comment.id ? 'Copied' : 'Copy text'}</span>
                    </button>
                  )}

                  {isOwner && onUpdateComment && (
                    <button
                      type="button"
                      role="menuitem"
                      onClick={() => {
                        setOpenMenuId(null);
                        setEditingId(comment.id);
                        setEditingText(comment.content);
                      }}
                      className="flex w-full items-center gap-2.5 px-3 py-2 text-left text-[0.8125rem] font-medium text-[var(--fb-ink)] hover:bg-[var(--fb-surface-alt)]"
                    >
                      <Pencil className="h-3.5 w-3.5 text-[var(--fb-ink-muted)]" />
                      <span>Edit</span>
                    </button>
                  )}

                  {canDelete && onDeleteComment && (
                    <button
                      type="button"
                      role="menuitem"
                      onClick={() => {
                        setOpenMenuId(null);
                        onDeleteComment(comment.id);
                      }}
                      className="flex w-full items-center gap-2.5 px-3 py-2 text-left text-[0.8125rem] font-medium text-[#F4212E] hover:bg-[#F4212E]/10"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                      <span>Delete</span>
                    </button>
                  )}

                  {!isOwner && (
                    <button
                      type="button"
                      role="menuitem"
                      disabled={reportingId === comment.id}
                      onClick={async () => {
                        setOpenMenuId(null);
                        if (!currentUser) {
                          useAppStore.getState().openAuthModal('Sign in to report comments');
                          return;
                        }
                        setReportingId(comment.id);
                        try {
                          await apiFetch('/api/reports', {
                            method: 'POST',
                            body: JSON.stringify({
                              targetType: 'comment',
                              targetId: comment.id,
                              reason: 'Inappropriate comment',
                            }),
                          });
                          useAppStore.getState().pushToast({
                            title: 'Report submitted',
                            body: 'Thanks for letting us know. We will review this comment.',
                            navTarget: 'home',
                          });
                        } catch {
                          // Handled silently if unavailable
                        } finally {
                          setReportingId((prev) => (prev === comment.id ? null : prev));
                        }
                      }}
                      className="flex w-full items-center gap-2.5 px-3 py-2 text-left text-[0.8125rem] font-medium text-[var(--fb-ink)] hover:bg-[var(--fb-surface-alt)] disabled:opacity-50"
                    >
                      <Flag className="h-3.5 w-3.5 text-[var(--fb-ink-muted)]" />
                      <span>Report</span>
                    </button>
                  )}
                </div>
              )}
            </div>
          </div>

          {/* Small, colorful "Replying to @handle" */}
          {replyingTarget && (
            <p
              className={`mt-0.5 leading-tight text-[#536471] dark:text-[#71767B] ${
                isReply ? 'text-[0.75rem]' : 'text-[0.75rem]'
              }`}
            >
              <span>Replying to </span>
              <button
                type="button"
                onClick={() => onNavigateProfile(replyingTarget)}
                className={`font-semibold hover:underline ${handleColor}`}
              >
                @{replyingTarget}
              </button>
            </p>
          )}

          {/* Body or inline edit */}
          {editingId === comment.id ? (
            <div className="mt-1.5 flex items-center gap-2">
              <input
                type="text"
                autoFocus
                value={editingText}
                onChange={(e) => setEditingText(e.target.value)}
                className="flex-1 rounded-full border border-[#CFD9DE] bg-white px-3 py-1 text-[0.875rem] text-[#0F1419] focus:border-[#1D9BF0] focus:outline-none dark:border-[#333639] dark:bg-[#16181C] dark:text-[#E7E9EA]"
              />
              <button
                type="button"
                onClick={() => {
                  if (editingText.trim() && onUpdateComment) {
                    onUpdateComment(comment.id, editingText.trim());
                  }
                  setEditingId(null);
                }}
                className="rounded-full bg-[#0F1419] px-3 py-1 text-[0.75rem] font-bold text-white dark:bg-[#EFF3F4] dark:text-[#0F1419]"
              >
                Save
              </button>
              <button
                type="button"
                onClick={() => setEditingId(null)}
                className="text-[0.75rem] text-[#536471] hover:underline dark:text-[#71767B]"
              >
                Cancel
              </button>
            </div>
          ) : (
            comment.content && (
              <p
                className={`mt-1 whitespace-pre-wrap break-words font-sans font-normal ${
                  isReply
                    ? 'text-[0.81rem] leading-[1.42] text-[var(--fb-ink)]/90'
                    : 'text-[0.86rem] leading-[1.46] text-[var(--fb-ink)]'
                }`}
              >
                <RichText text={comment.content} />
              </p>
            )
          )}

          {renderCommentAttachment(comment, isReply)}

          {/* Clean, compact comment action row */}
          <div
            className="mt-1 flex items-center gap-2 text-[0.74rem] font-medium text-[var(--fb-ink-muted)]"
          >
            <button
              type="button"
              onClick={() => {
                if (!currentUser) {
                  useAppStore.getState().openAuthModal('Sign in to reply to comments');
                  return;
                }
                setReplyTo(comment);
                if (inputId) {
                  setTimeout(() => document.getElementById(inputId)?.focus(), 30);
                }
              }}
              aria-label={`Reply to ${comment.author.fullName}`}
              className="-ml-1.5 inline-flex min-h-[28px] items-center gap-1 rounded-full px-2 py-0.5 transition-colors hover:bg-[var(--fb-blue-soft)] hover:text-[var(--fb-blue)] active:scale-95"
            >
              <SocialCommentIcon className={isReply ? 'h-3.5 w-3.5' : 'h-[15px] w-[15px]'} />
              {replyCount > 0 && (
                <span className="font-mono-tabular text-[0.72rem]">
                  {formatCompactCount(replyCount)}
                </span>
              )}
            </button>

            {onReactComment && (
              <button
                type="button"
                onClick={() => {
                  if (!currentUser) {
                    useAppStore.getState().openAuthModal('Sign in to like comments');
                    return;
                  }
                  if (!comment.myReaction) {
                    setBurstKeys((prev) => ({
                      ...prev,
                      [comment.id]: (prev[comment.id] || 0) + 1,
                    }));
                  }
                  onReactComment(comment.id);
                }}
                aria-label={comment.myReaction ? 'Unlike comment' : 'Like comment'}
                className={`inline-flex min-h-[28px] items-center gap-1 rounded-full px-2 py-0.5 transition-colors active:scale-95 ${
                  comment.myReaction
                    ? 'text-[#F33E58] hover:bg-[#F33E58]/10'
                    : 'hover:bg-[#F33E58]/10 hover:text-[#F33E58]'
                }`}
              >
                <AnimatedHeartIcon
                  filled={Boolean(comment.myReaction)}
                  burstKey={burstKeys[comment.id] || 0}
                  className={isReply ? 'h-3.5 w-3.5' : 'h-[15px] w-[15px]'}
                />
                {likeCount > 0 && (
                  <span className="font-mono-tabular text-[0.72rem]">
                    {formatCompactCount(likeCount)}
                  </span>
                )}
              </button>
            )}
          </div>
        </div>
      </div>
    );
  };

  const commentsListContent = isLoading ? (
    <div className="space-y-3 py-3" aria-label="Loading comments">
      {Array.from({ length: 3 }).map((_, idx) => (
        <div key={idx} className="flex items-start gap-2.5 animate-pulse">
          <div className="h-8 w-8 shrink-0 rounded-full bg-[var(--fb-button)]" />
          <div className="flex-1 space-y-2 pt-0.5">
            <div className="h-3 w-36 rounded bg-[var(--fb-button)]" />
            <div className="h-3.5 w-5/6 rounded bg-[var(--fb-button)]" />
          </div>
        </div>
      ))}
    </div>
  ) : roots.length === 0 ? (
    <div className="py-7 text-center">
      <SocialCommentIcon className="mx-auto h-7 w-7 text-[var(--fb-ink-muted)]/60" />
      <p className="mt-2 text-[0.875rem] font-semibold text-[var(--fb-ink)]">No comments yet</p>
      <p className="mt-0.5 text-[0.8125rem] text-[var(--fb-ink-muted)]">
        Start the conversation below.
      </p>
    </div>
  ) : (
    <div className="divide-y divide-[var(--fb-border)]/70">
      {roots.map((root) => {
        const replies = getThreadReplies(root.id);
        const shownCount = expandedReplyCounts[root.id] ?? 0;
        const visibleReplies = replies.slice(0, shownCount);
        const remainingReplies = Math.max(0, replies.length - visibleReplies.length);

        return (
          <div key={root.id} className={compact ? 'py-1.5' : 'py-1.5'}>
            {renderTweetRow(root, {
              showConnectorBelow: false,
              replyCount: replies.length,
              isReply: false,
            })}
            {visibleReplies.length > 0 && (
              <div className="animate-view-fade ml-9 mt-1 space-y-1.5 border-l border-[var(--fb-border)]/75 pl-2.5 sm:ml-10">
                {visibleReplies.map((rep) =>
                  renderTweetRow(rep, {
                    showConnectorBelow: false,
                    isReply: true,
                  })
                )}
              </div>
            )}
            {replies.length > 0 && (
              <div className="mt-1 flex items-center gap-3 pl-9 text-[0.75rem] font-semibold sm:pl-11">
                {shownCount === 0 ? (
                  <button
                    type="button"
                    onClick={() =>
                      setExpandedReplyCounts((prev) => ({
                        ...prev,
                        [root.id]: Math.min(REPLIES_PAGE_SIZE, replies.length),
                      }))
                    }
                    className="inline-flex items-center gap-1.5 rounded-full py-0.5 text-[var(--fb-ink-muted)] transition-colors hover:text-[var(--fb-blue)]"
                  >
                    <CornerDownRight className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>
                      View {replies.length} {replies.length === 1 ? 'reply' : 'replies'}
                    </span>
                  </button>
                ) : (
                  <>
                    {remainingReplies > 0 && (
                      <button
                        type="button"
                        onClick={() =>
                          setExpandedReplyCounts((prev) => ({
                            ...prev,
                            [root.id]: Math.min(
                              replies.length,
                              (prev[root.id] || 0) + REPLIES_PAGE_SIZE
                            ),
                          }))
                        }
                        className="inline-flex items-center gap-1.5 text-[var(--fb-blue)] hover:underline"
                      >
                        <CornerDownRight className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>
                          View {Math.min(REPLIES_PAGE_SIZE, remainingReplies)} more{' '}
                          {remainingReplies === 1 ? 'reply' : 'replies'}
                        </span>
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() =>
                        setExpandedReplyCounts((prev) => ({
                          ...prev,
                          [root.id]: 0,
                        }))
                      }
                      className="text-[var(--fb-ink-muted)] transition-colors hover:text-[var(--fb-ink)]"
                    >
                      Hide replies
                    </button>
                  </>
                )}
              </div>
            )}
          </div>
        );
      })}
    </div>
  );

  const composerBlock = !showComposer ? null : !currentUser ? (
    <button
      type="button"
      onClick={() => useAppStore.getState().openAuthModal('Sign in to comment on posts')}
      className="flex w-full items-center gap-2.5 rounded-full border border-[#CED0D4] bg-[#F0F2F5] px-3.5 py-2 text-left text-[0.875rem] text-[#65676B] transition-colors hover:bg-[#E4E6EB] dark:border-[#3E4042] dark:bg-[#3A3B3C] dark:text-[#B0B3B8] dark:hover:bg-[#4E4F50]"
    >
      <span>Write a comment... Sign in to continue</span>
    </button>
  ) : (
    <form onSubmit={handleSubmit} className="w-full">
      <input
        ref={photoInputRef}
        type="file"
        accept="image/*"
        className="hidden"
        onChange={(e) => {
          const f = e.target.files?.[0];
          e.target.value = '';
          if (f) handleFileUpload(f, 'photo');
        }}
      />
      <input
        ref={gifInputRef}
        type="file"
        accept="image/gif,.gif"
        className="hidden"
        onChange={(e) => {
          const f = e.target.files?.[0];
          e.target.value = '';
          if (f) handleFileUpload(f, 'gif');
        }}
      />

      {pickerTab && (
        <CommentMediaPicker
          activeTab={pickerTab}
          onTabChange={setPickerTab}
          onSelectSticker={(stickerId) => {
            setPendingMedia({ mediaUrl: stickerId, mediaType: 'sticker' });
            setPickerTab(null);
          }}
          onSelectGif={(gifUrl) => {
            setPendingMedia({ mediaUrl: gifUrl, mediaType: 'gif' });
            setPickerTab(null);
          }}
          onUploadGifClick={() => gifInputRef.current?.click()}
        />
      )}

      {replyTo && (
        <div className="mb-1.5 flex items-center justify-between px-1 text-[0.75rem]">
          <span className="text-[#536471] dark:text-[#71767B]">
            Replying to{' '}
            <span className={`font-semibold ${getHandleColor(replyTo.author.username)}`}>
              @{replyTo.author.username}
            </span>
          </span>
          <button
            type="button"
            onClick={() => setReplyTo(null)}
            aria-label="Cancel reply"
            className="inline-flex items-center gap-0.5 text-[#536471] hover:text-[#0F1419] dark:text-[#71767B] dark:hover:text-[#E7E9EA]"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      )}

      {uploadError && (
        <p className="mb-1.5 px-1 text-[0.75rem] font-medium text-[#F4212E]">{uploadError}</p>
      )}

      {(pendingMedia || uploadingMedia) && (
        <div className="mb-2 flex items-center gap-2 pl-10">
          {uploadingMedia ? (
            <div className="inline-flex items-center gap-1.5 rounded-xl border border-[#CFD9DE] bg-[#F7F9F9] px-3 py-1.5 text-[0.75rem] text-[#536471] dark:border-[#2F3336] dark:bg-[#16181C] dark:text-[#71767B]">
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
              <span>Uploading...</span>
            </div>
          ) : pendingMedia ? (
            <div className="relative inline-flex items-center rounded-xl border border-[#CFD9DE] bg-[#F7F9F9] p-1 dark:border-[#2F3336] dark:bg-[#16181C]">
              {pendingMedia.mediaType === 'sticker' ? (
                <CommentStickerGraphic stickerId={pendingMedia.mediaUrl} sizeClass="h-14 w-14" />
              ) : (
                <img
                  src={pendingMedia.mediaUrl}
                  alt="Attachment preview"
                  className="h-16 w-20 rounded-lg object-cover"
                />
              )}
              <button
                type="button"
                onClick={() => setPendingMedia(null)}
                aria-label="Remove attachment"
                className="absolute -right-1.5 -top-1.5 flex h-5 w-5 items-center justify-center rounded-full bg-[#0F1419] text-white shadow hover:bg-black dark:bg-[#EFF3F4] dark:text-[#0F1419]"
              >
                <X className="h-3 w-3" />
              </button>
            </div>
          ) : null}
        </div>
      )}

      <div className="flex items-center gap-2.5">
        <Avatar
          src={currentUser.avatarUrl}
          name={currentUser.fullName}
          size="sm"
          className="h-8 w-8 shrink-0"
        />
        <div className="relative min-w-0 flex-1 flex items-center rounded-2xl border border-[var(--fb-border)] bg-[var(--fb-surface-alt)] pl-3.5 pr-1.5 py-1.5 transition-[border-color,box-shadow,background-color] duration-150 focus-within:border-[var(--fb-blue)] focus-within:bg-[var(--fb-surface)] focus-within:ring-2 focus-within:ring-[var(--fb-blue)]/15">
          <MentionDropdown
            isOpen={mention.isOpen}
            items={mention.items}
            loading={mention.loading}
            activeIndex={mention.activeIndex}
            onSelect={mention.selectCandidate}
            onHover={mention.setActiveIndex}
            placement="top"
          />
          <input
            ref={commentInputRef}
            id={inputId}
            type="text"
            value={text}
            onClick={mention.syncFromInput}
            onKeyUp={mention.syncFromInput}
            onKeyDown={(e) => {
              mention.handleKeyDown(e);
            }}
            onChange={(e) => setText(e.target.value)}
            placeholder={
              replyTo ? `Reply to @${replyTo.author.username}` : 'Write a reply...'
            }
            className="min-w-0 flex-1 bg-transparent text-[0.875rem] text-[var(--fb-ink)] placeholder:text-[var(--fb-ink-muted)] focus:outline-none"
          />
          <div className="flex shrink-0 items-center gap-0.5">
            <button
              type="button"
              title="Add photo"
              aria-label="Add photo to comment"
              onClick={() => photoInputRef.current?.click()}
              className="flex h-7 w-7 items-center justify-center rounded-full text-[var(--fb-ink-muted)] transition-colors hover:bg-[var(--fb-button)] hover:text-[var(--fb-blue)]"
            >
              <ImageIcon className="h-4 w-4" />
            </button>
            <button
              type="button"
              title="Add sticker"
              aria-label="Add sticker to comment"
              onClick={() => setPickerTab((t) => (t === 'sticker' ? null : 'sticker'))}
              className={`flex h-7 w-7 items-center justify-center rounded-full transition-colors hover:bg-[var(--fb-button)] ${
                pickerTab === 'sticker'
                  ? 'text-[var(--fb-blue)]'
                  : 'text-[var(--fb-ink-muted)] hover:text-[var(--fb-blue)]'
              }`}
            >
              <Smile className="h-4 w-4" />
            </button>
            <button
              type="button"
              title="Add GIF"
              aria-label="Add GIF to comment"
              onClick={() => setPickerTab((t) => (t === 'gif' ? null : 'gif'))}
              className={`flex h-6 items-center justify-center rounded px-1.5 text-[0.6875rem] font-extrabold tracking-tight transition-colors hover:bg-[var(--fb-button)] ${
                pickerTab === 'gif'
                  ? 'text-[var(--fb-blue)]'
                  : 'text-[var(--fb-ink-muted)] hover:text-[var(--fb-blue)]'
              }`}
            >
              GIF
            </button>
          </div>
          <button
            type="submit"
            disabled={isSubmitting || uploadingMedia || (!text.trim() && !pendingMedia)}
            aria-label="Send reply"
            className="ml-1.5 inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-[var(--fb-blue)] text-white transition-[opacity,transform,background-color] duration-150 hover:bg-[var(--fb-blue-hover)] active:scale-95 disabled:opacity-35"
          >
            <SendHorizontal className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>
    </form>
  );

  if (separateScroll) {
    return (
      <div className="flex min-h-0 w-full flex-1 flex-col overflow-hidden">
        <div className="min-h-0 flex-1 overflow-y-auto overscroll-y-contain touch-pan-y bg-[var(--fb-surface)] no-scrollbar [-webkit-overflow-scrolling:touch]">
          {topSlot && (
            <div className="border-b border-[var(--fb-border)]/70 bg-[var(--fb-surface)]">
              {topSlot}
            </div>
          )}
          <div className="px-3 pb-4 pt-1.5 sm:px-3.5">
            {topSlot && (
              <div className="mb-1 flex items-center justify-between py-1">
                <span className="text-[0.7rem] font-bold uppercase tracking-wider text-[var(--fb-ink-muted)]">
                  Comments
                  {comments.length > 0 && (
                    <span className="ml-1.5 font-mono-tabular text-[var(--fb-ink)]">
                      {comments.length}
                    </span>
                  )}
                </span>
                <span className="ml-2.5 h-px flex-1 bg-[var(--fb-border)]/45" aria-hidden="true" />
              </div>
            )}
            {commentsListContent}
          </div>
        </div>
        {showComposer && (
          <div className="shrink-0 border-t border-[var(--fb-border)]/70 bg-[var(--fb-surface)] px-3 py-1.5 pb-[max(0.45rem,env(safe-area-inset-bottom))] sm:px-3.5">
            {composerBlock}
          </div>
        )}
      </div>
    );
  }

  return (
    <div className="w-full">
      {commentsListContent}
      {showComposer && (
        <div className={currentUser ? 'mt-2 border-t border-[var(--fb-border)] pt-2.5' : 'mt-3'}>
          {composerBlock}
        </div>
      )}
    </div>
  );
}
