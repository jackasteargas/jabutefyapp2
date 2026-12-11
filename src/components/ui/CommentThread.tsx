import React, { useMemo, useState } from 'react';
import { useAppStore } from '../../store/useAppStore';
import {
  Heart,
  MessageCircle,
  Pencil,
  Trash2,
  X,
} from 'lucide-react';
import { Avatar, formatCompactCount, formatRelativeTime } from './Primitives';
import { RichText } from './RichText';

export interface ThreadComment {
  id: number;
  postId: number;
  parentId: number | null;
  content: string;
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
  postAuthorUsername,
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
  onAddComment: (content: string, parentId: number | null) => void;
  isSubmitting?: boolean;
  onReactComment?: (commentId: number) => void;
  onUpdateComment?: (id: number, content: string) => void;
  onDeleteComment?: (id: number) => void;
  inputId?: string;
  showComposer?: boolean;
  compact?: boolean;
}) {
  const [replyTo, setReplyTo] = useState<ThreadComment | null>(null);
  const [text, setText] = useState('');
  const [editingId, setEditingId] = useState<number | null>(null);
  const [editingText, setEditingText] = useState('');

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

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = text.trim();
    if (!trimmed) return;
    onAddComment(trimmed, replyTo?.id ?? null);
    setText('');
    setReplyTo(null);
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
            <p className="mt-1 whitespace-pre-wrap break-words text-[14px] leading-[1.45] text-[#0F1419] dark:text-[#E7E9EA]">
              <RichText text={comment.content} />
            </p>
          )}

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

  return (
    <div className="w-full">
      {/* Clean ordered Twitter replies list */}
      {isLoading ? (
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
            return (
              <div key={root.id} className={compact ? 'py-2.5 first:pt-0.5' : 'py-3 first:pt-1'}>
                {renderTweetRow(root, {
                  showConnectorBelow: replies.length > 0,
                  replyCount: replies.length,
                  isReply: false,
                })}
                {replies.map((rep, idx) =>
                  renderTweetRow(rep, {
                    showConnectorBelow: idx < replies.length - 1,
                    isReply: true,
                  })
                )}
              </div>
            );
          })}
        </div>
      )}

      {/* Clean Twitter Reply Composer */}
      {showComposer && !currentUser && (
        <button
          type="button"
          onClick={() => useAppStore.getState().openAuthModal('Sign in to comment on posts')}
          className="mt-3 flex w-full items-center gap-2.5 rounded-full border border-[#CED0D4] bg-[#F0F2F5] px-3.5 py-2 text-left text-[13.5px] text-[#65676B] transition-colors hover:bg-[#E4E6EB] dark:border-[#3E4042] dark:bg-[#3A3B3C] dark:text-[#B0B3B8] dark:hover:bg-[#4E4F50]"
        >
          <span>Write a comment... Sign in to continue</span>
        </button>
      )}
      {showComposer && currentUser && (
        <form
          onSubmit={handleSubmit}
          className="mt-2 border-t border-[#EFF3F4] pt-2.5 dark:border-[#2F3336]"
        >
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
          <div className="flex items-center gap-2.5">
            <Avatar
              src={currentUser.avatarUrl}
              name={currentUser.fullName}
              size="sm"
              className="h-8 w-8"
            />
            <div className="flex flex-1 items-center rounded-full border border-[#EFF3F4] bg-[#F7F9F9] pl-3.5 pr-1.5 py-1 focus-within:border-[#1D9BF0] focus-within:bg-white dark:border-[#2F3336] dark:bg-[#16181C] dark:focus-within:bg-[#0F0F0F]">
              <input
                id={inputId}
                type="text"
                value={text}
                onChange={(e) => setText(e.target.value)}
                placeholder={
                  replyTo ? `Reply to @${replyTo.author.username}` : 'Post your reply'
                }
                className="flex-1 bg-transparent text-[14px] text-[#0F1419] placeholder:text-[#536471] focus:outline-none dark:text-[#E7E9EA] dark:placeholder:text-[#71767B]"
              />
              <button
                type="submit"
                disabled={isSubmitting || !text.trim()}
                className="ml-2 rounded-full bg-[#1D9BF0] px-3.5 py-1 text-[12.5px] font-bold text-white transition-opacity hover:bg-[#1A8CD8] disabled:opacity-40"
              >
                Reply
              </button>
            </div>
          </div>
        </form>
      )}
    </div>
  );
}
