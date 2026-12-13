import React, { useMemo, useRef, useState } from 'react';
import { useAppStore } from '../../store/useAppStore';
import { uploadMediaWithProgress } from '../../lib/api';
import {
  Heart,
  Image as ImageIcon,
  Loader2,
  MessageCircle,
  Pencil,
  Smile,
  Trash2,
  X,
} from 'lucide-react';
import { Avatar, formatCompactCount, formatRelativeTime } from './Primitives';
import { RichText } from './RichText';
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
}) {
  const [replyTo, setReplyTo] = useState<ThreadComment | null>(null);
  const [text, setText] = useState('');
  const [editingId, setEditingId] = useState<number | null>(null);
  const [editingText, setEditingText] = useState('');
  const [expandedReplyCounts, setExpandedReplyCounts] = useState<Record<number, number>>({});

  // Attachment state for photo, sticker, or GIF
  const [pendingMedia, setPendingMedia] = useState<CommentMediaPayload | null>(null);
  const [uploadingMedia, setUploadingMedia] = useState(false);
  const [uploadError, setUploadError] = useState('');
  const [pickerTab, setPickerTab] = useState<'sticker' | 'gif' | null>(null);
  const photoInputRef = useRef<HTMLInputElement>(null);
  const gifInputRef = useRef<HTMLInputElement>(null);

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

  const renderCommentAttachment = (comment: ThreadComment) => {
    if (!comment.mediaUrl) return null;
    if (comment.mediaType === 'sticker' || comment.mediaUrl.startsWith('sticker:')) {
      return (
        <div className="mt-1.5">
          <CommentStickerGraphic stickerId={comment.mediaUrl} sizeClass="h-20 w-20" />
        </div>
      );
    }
    return (
      <div className="mt-1.5 inline-block overflow-hidden rounded-2xl border border-[#EFF3F4] bg-black/5 dark:border-[#2F3336]">
        <img
          src={comment.mediaUrl}
          alt={comment.mediaType === 'gif' ? 'Comment GIF' : 'Comment photo'}
          referrerPolicy="no-referrer"
          className="max-h-48 max-w-[230px] object-cover"
        />
      </div>
    );
  };

  const renderTweetRow = (
    comment: ThreadComment,
    options: { showConnectorBelow: boolean; replyCount?: number; isReply?: boolean }
  ) => {
    const parentComment = comment.parentId ? byId.get(comment.parentId) : null;
    const replyingTarget = parentComment ? parentComment.author.username : null;
    const isOwner = currentUser?.id === comment.author.id;
    const canDelete =
      isOwner || currentUser?.role === 'admin' || currentUser?.role === 'moderator';
    const handleColor = replyingTarget ? getHandleColor(replyingTarget) : '';
    const likeCount = comment.reactionCount || 0;
    const replyCount = options.replyCount ?? (childrenByParent.get(comment.id)?.length || 0);

    return (
      <div
        key={comment.id}
        className={`flex items-stretch gap-2.5 ${options.showConnectorBelow ? 'pb-2' : 'pb-0'}`}
      >
        {/* Left Avatar + subtle Twitter conversation line */}
        <div className="flex w-8 shrink-0 flex-col items-center">
          <button
            type="button"
            onClick={() => onNavigateProfile(comment.author.username)}
            className="shrink-0 transition-opacity hover:opacity-85"
          >
            <Avatar
              src={comment.author.avatarUrl}
              name={comment.author.fullName}
              size={options.isReply ? 'xs' : 'sm'}
              className={options.isReply ? 'h-7 w-7' : 'h-8 w-8'}
            />
          </button>
          {options.showConnectorBelow && (
            <span
              aria-hidden="true"
              className="mt-1.5 w-[1.5px] flex-1 rounded-full bg-[#CFD9DE] dark:bg-[#333639]"
            />
          )}
        </div>

        {/* Right clean Twitter content column */}
        <div className="min-w-0 flex-1">
          {/* Header: Name @handle · time */}
          <div className="flex items-center gap-1 leading-tight">
            <button
              type="button"
              onClick={() => onNavigateProfile(comment.author.username)}
              className="truncate text-[13.5px] font-bold text-[#0F1419] hover:underline dark:text-[#E7E9EA]"
            >
              {comment.author.fullName}
            </button>
            <span className="truncate text-[12.5px] text-[#536471] dark:text-[#71767B]">
              @{comment.author.username}
            </span>
            <span className="text-[12px] text-[#536471] dark:text-[#71767B]">·</span>
            <span className="shrink-0 text-[12px] text-[#536471] dark:text-[#71767B]">
              {formatRelativeTime(comment.createdAt)}
            </span>
          </div>

          {/* Small, colorful Twitter "Replying to @handle" */}
          {replyingTarget && (
            <p className="mt-0.5 text-[11.5px] leading-tight text-[#536471] dark:text-[#71767B]">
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
                className="flex-1 rounded-full border border-[#CFD9DE] bg-white px-3 py-1 text-[13.5px] text-[#0F1419] focus:border-[#1D9BF0] focus:outline-none dark:border-[#333639] dark:bg-[#16181C] dark:text-[#E7E9EA]"
              />
              <button
                type="button"
                onClick={() => {
                  if (editingText.trim() && onUpdateComment) {
                    onUpdateComment(comment.id, editingText.trim());
                  }
                  setEditingId(null);
                }}
                className="rounded-full bg-[#0F1419] px-3 py-1 text-[12px] font-bold text-white dark:bg-[#EFF3F4] dark:text-[#0F1419]"
              >
                Save
              </button>
              <button
                type="button"
                onClick={() => setEditingId(null)}
                className="text-[12px] text-[#536471] hover:underline dark:text-[#71767B]"
              >
                Cancel
              </button>
            </div>
          ) : (
            comment.content && (
              <p className="mt-1 whitespace-pre-wrap break-words text-[14px] leading-[1.45] text-[#0F1419] dark:text-[#E7E9EA]">
                <RichText text={comment.content} />
              </p>
            )
          )}

          {renderCommentAttachment(comment)}

          {/* Clean, orderly Twitter action row */}
          <div className="mt-1.5 flex items-center gap-5 text-[12px] text-[#536471] dark:text-[#71767B]">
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
              className="group inline-flex items-center gap-1.5 transition-colors hover:text-[#1D9BF0]"
            >
              <MessageCircle className="h-[15px] w-[15px] stroke-[1.75]" />
              {replyCount > 0 && (
                <span className="font-mono-tabular text-[11.5px]">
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
                  onReactComment(comment.id);
                }}
                aria-label={comment.myReaction ? 'Unlike reply' : 'Like reply'}
                className={`inline-flex items-center gap-1.5 transition-colors ${
                  comment.myReaction
                    ? 'text-[#F91880]'
                    : 'hover:text-[#F91880]'
                }`}
              >
                <Heart
                  className={`h-[15px] w-[15px] ${
                    comment.myReaction ? 'fill-current' : 'stroke-[1.75]'
                  }`}
                />
                {likeCount > 0 && (
                  <span className="font-mono-tabular text-[11.5px]">
                    {formatCompactCount(likeCount)}
                  </span>
                )}
              </button>
            )}

            {isOwner && onUpdateComment && (
              <button
                type="button"
                onClick={() => {
                  setEditingId(comment.id);
                  setEditingText(comment.content);
                }}
                aria-label="Edit reply"
                className="inline-flex items-center gap-1 transition-colors hover:text-[#0F1419] dark:hover:text-[#E7E9EA]"
              >
                <Pencil className="h-3.5 w-3.5 stroke-[1.75]" />
              </button>
            )}

            {canDelete && onDeleteComment && (
              <button
                type="button"
                onClick={() => onDeleteComment(comment.id)}
                aria-label="Delete reply"
                className="inline-flex items-center gap-1 transition-colors hover:text-[#F4212E]"
              >
                <Trash2 className="h-3.5 w-3.5 stroke-[1.75]" />
              </button>
            )}
          </div>
        </div>
      </div>
    );
  };

  const commentsListContent = isLoading ? (
    <p className="py-5 text-center text-[13px] text-[#536471] dark:text-[#71767B]">
      Loading replies...
    </p>
  ) : roots.length === 0 ? (
    <p className="py-5 text-center text-[13px] text-[#536471] dark:text-[#71767B]">
      No replies yet. Be the first to reply.
    </p>
  ) : (
    <div className="divide-y divide-[#EFF3F4] dark:divide-[#2F3336]">
      {roots.map((root) => {
        const replies = getThreadReplies(root.id);
        const shownCount = expandedReplyCounts[root.id] ?? 0;
        const visibleReplies = replies.slice(0, shownCount);
        const remainingReplies = Math.max(0, replies.length - visibleReplies.length);

        return (
          <div key={root.id} className={compact ? 'py-2.5 first:pt-0.5' : 'py-3 first:pt-1'}>
            {renderTweetRow(root, {
              showConnectorBelow: visibleReplies.length > 0,
              replyCount: replies.length,
              isReply: false,
            })}
            {visibleReplies.map((rep, idx) =>
              renderTweetRow(rep, {
                showConnectorBelow: idx < visibleReplies.length - 1,
                isReply: true,
              })
            )}
            {replies.length > 0 && (
              <div className="mt-1.5 flex items-center gap-3 pl-[42px] text-[12px] font-semibold">
                {shownCount === 0 ? (
                  <button
                    type="button"
                    onClick={() =>
                      setExpandedReplyCounts((prev) => ({
                        ...prev,
                        [root.id]: Math.min(REPLIES_PAGE_SIZE, replies.length),
                      }))
                    }
                    className="inline-flex items-center gap-2 text-[#536471] hover:text-[#1D9BF0] dark:text-[#71767B] dark:hover:text-[#4AB3F4]"
                  >
                    <span className="h-[1px] w-5 bg-[#CFD9DE] dark:bg-[#333639]" aria-hidden="true" />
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
                        className="inline-flex items-center gap-2 text-[#1D9BF0] hover:underline"
                      >
                        <span className="h-[1px] w-5 bg-[#CFD9DE] dark:bg-[#333639]" aria-hidden="true" />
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
                      className="text-[#536471] hover:text-[#0F1419] dark:text-[#71767B] dark:hover:text-[#E7E9EA]"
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
      className="flex w-full items-center gap-2.5 rounded-full border border-[#CED0D4] bg-[#F0F2F5] px-3.5 py-2 text-left text-[13.5px] text-[#65676B] transition-colors hover:bg-[#E4E6EB] dark:border-[#3E4042] dark:bg-[#3A3B3C] dark:text-[#B0B3B8] dark:hover:bg-[#4E4F50]"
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
        <div className="mb-1.5 flex items-center justify-between px-1 text-[11.5px]">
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
        <p className="mb-1.5 px-1 text-[11.5px] font-medium text-[#F4212E]">{uploadError}</p>
      )}

      {(pendingMedia || uploadingMedia) && (
        <div className="mb-2 flex items-center gap-2 pl-10">
          {uploadingMedia ? (
            <div className="inline-flex items-center gap-1.5 rounded-xl border border-[#CFD9DE] bg-[#F7F9F9] px-3 py-1.5 text-[12px] text-[#536471] dark:border-[#2F3336] dark:bg-[#16181C] dark:text-[#71767B]">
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

      <div className="flex items-center gap-2">
        <Avatar
          src={currentUser.avatarUrl}
          name={currentUser.fullName}
          size="sm"
          className="h-8 w-8 shrink-0"
        />
        <div className="flex min-w-0 flex-1 items-center rounded-full border border-[#EFF3F4] bg-[#F7F9F9] pl-3 pr-1.5 py-1 focus-within:border-[#1D9BF0] focus-within:bg-white dark:border-[#2F3336] dark:bg-[#16181C] dark:focus-within:bg-[#0F0F0F]">
          <input
            id={inputId}
            type="text"
            value={text}
            onChange={(e) => setText(e.target.value)}
            placeholder={
              replyTo ? `Reply to @${replyTo.author.username}` : 'Post your reply'
            }
            className="min-w-0 flex-1 bg-transparent text-[14px] text-[#0F1419] placeholder:text-[#536471] focus:outline-none dark:text-[#E7E9EA] dark:placeholder:text-[#71767B]"
          />
          <div className="flex shrink-0 items-center gap-0.5">
            <button
              type="button"
              title="Add photo"
              aria-label="Add photo to comment"
              onClick={() => photoInputRef.current?.click()}
              className="flex h-7 w-7 items-center justify-center rounded-full text-[#536471] transition-colors hover:bg-[#EFF3F4] hover:text-[#1D9BF0] dark:text-[#71767B] dark:hover:bg-[#2F3336]"
            >
              <ImageIcon className="h-4 w-4" />
            </button>
            <button
              type="button"
              title="Add sticker"
              aria-label="Add sticker to comment"
              onClick={() => setPickerTab((t) => (t === 'sticker' ? null : 'sticker'))}
              className={`flex h-7 w-7 items-center justify-center rounded-full transition-colors hover:bg-[#EFF3F4] dark:hover:bg-[#2F3336] ${
                pickerTab === 'sticker'
                  ? 'text-[#1D9BF0]'
                  : 'text-[#536471] hover:text-[#1D9BF0] dark:text-[#71767B]'
              }`}
            >
              <Smile className="h-4 w-4" />
            </button>
            <button
              type="button"
              title="Add GIF"
              aria-label="Add GIF to comment"
              onClick={() => setPickerTab((t) => (t === 'gif' ? null : 'gif'))}
              className={`flex h-6 items-center justify-center rounded px-1.5 text-[10px] font-extrabold tracking-tight transition-colors hover:bg-[#EFF3F4] dark:hover:bg-[#2F3336] ${
                pickerTab === 'gif'
                  ? 'text-[#1D9BF0]'
                  : 'text-[#536471] hover:text-[#1D9BF0] dark:text-[#71767B]'
              }`}
            >
              GIF
            </button>
          </div>
          <button
            type="submit"
            disabled={isSubmitting || uploadingMedia || (!text.trim() && !pendingMedia)}
            className="ml-1.5 shrink-0 rounded-full bg-[#1D9BF0] px-3 py-1 text-[12.5px] font-bold text-white transition-opacity hover:bg-[#1A8CD8] disabled:opacity-40"
          >
            Reply
          </button>
        </div>
      </div>
    </form>
  );

  if (separateScroll) {
    return (
      <div className="flex h-full min-h-0 w-full flex-col">
        <div className="min-h-0 flex-1 overflow-y-auto px-4 py-3 no-scrollbar">
          {commentsListContent}
        </div>
        {showComposer && (
          <div className="shrink-0 border-t border-[#EFF3F4] bg-white px-4 py-2.5 dark:border-[#2F3336] dark:bg-[#1C1D1E]">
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
        <div className={currentUser ? 'mt-2 border-t border-[#EFF3F4] pt-2.5 dark:border-[#2F3336]' : 'mt-3'}>
          {composerBlock}
        </div>
      )}
    </div>
  );
}
