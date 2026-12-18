import React, { useRef, useState } from 'react';
import { X } from 'lucide-react';
import type { SelfUser } from '../../store/useAppStore';
import { CommentThread, type CommentMediaPayload, type ThreadComment } from '../ui/CommentThread';
import { formatCompactCount } from '../ui/Primitives';

/**
 * Draggable mobile bottom sheet (and desktop modal overlay) for full video comments.
 */
export function WatchCommentsSheet({
  open,
  postId,
  postAuthorId,
  postAuthorUsername,
  comments,
  isLoading,
  currentUser,
  isSubmitting,
  onNavigateProfile,
  onAddComment,
  onReactComment,
  onUpdateComment,
  onDeleteComment,
  onClose,
}: {
  open: boolean;
  postId: number;
  postAuthorId: number;
  postAuthorUsername: string;
  comments: ThreadComment[];
  isLoading: boolean;
  currentUser: SelfUser | null;
  isSubmitting: boolean;
  onNavigateProfile: (username: string) => void;
  onAddComment: (content: string, parentId: number | null, media?: CommentMediaPayload) => void;
  onReactComment: (commentId: number) => void;
  onUpdateComment: (id: number, content: string) => void;
  onDeleteComment: (id: number) => void;
  onClose: () => void;
}) {
  const [dragOffsetY, setDragOffsetY] = useState(0);
  const [expandedFull, setExpandedFull] = useState(false);
  const dragStartYRef = useRef<number | null>(null);

  if (!open) return null;

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    dragStartYRef.current = e.clientY;
    e.currentTarget.setPointerCapture(e.pointerId);
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (dragStartYRef.current === null) return;
    const dy = e.clientY - dragStartYRef.current;
    if (dy > 0) {
      setDragOffsetY(dy);
    } else if (dy < -40) {
      setExpandedFull(true);
    }
  };

  const handlePointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    if (dragStartYRef.current === null) return;
    try {
      e.currentTarget.releasePointerCapture(e.pointerId);
    } catch {
      // Ignore
    }
    const offset = dragOffsetY;
    dragStartYRef.current = null;
    setDragOffsetY(0);
    if (offset >= 96) {
      onClose();
    }
  };

  return (
    <div
      className="pointer-events-none fixed inset-0 z-50 flex items-end justify-center sm:pointer-events-auto sm:items-center sm:bg-black/55 sm:p-4"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Comments"
        data-no-swipe="true"
        data-no-pull-refresh="true"
        style={{
          transform: dragOffsetY > 0 ? `translateY(${dragOffsetY}px)` : undefined,
          transition: dragStartYRef.current !== null ? 'none' : 'transform 200ms ease-out',
        }}
        className={`pointer-events-auto flex w-full max-w-xl flex-col overflow-hidden rounded-t-3xl bg-white text-[#0F0F0F] shadow-[0_-8px_30px_rgba(0,0,0,0.22)] dark:bg-[#18191A] dark:text-[#F1F1F1] sm:rounded-2xl sm:shadow-2xl ${
          expandedFull
            ? 'h-[86dvh] sm:h-[82dvh]'
            : 'h-[calc(100dvh-56.25vw)] min-h-[62dvh] sm:h-[76dvh]'
        }`}
      >
        {/* Draggable handle + header */}
        <div
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={handlePointerUp}
          onPointerCancel={handlePointerUp}
          className="relative flex shrink-0 cursor-grab flex-col items-center border-b border-[#EFEFEF] pb-2.5 pt-2 touch-none active:cursor-grabbing dark:border-[#2F3336]"
        >
          <span className="mb-2 h-1 w-10 rounded-full bg-[#CED0D4] dark:bg-[#3E4042]" />
          <div className="flex w-full items-center justify-between px-4">
            <div className="flex items-center gap-2">
              <h2 className="text-[1rem] font-bold">Comments</h2>
              <span className="font-mono-tabular text-[0.8125rem] font-medium text-[#606060] dark:text-[#AAAAAA]">
                {formatCompactCount(comments.length)}
              </span>
            </div>
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => setExpandedFull((v) => !v)}
                className="rounded-full px-2.5 py-1 text-[0.75rem] font-semibold text-[#606060] hover:bg-[#F2F2F2] dark:text-[#AAAAAA] dark:hover:bg-[#2F3336] sm:hidden"
              >
                {expandedFull ? 'Half' : 'Full'}
              </button>
              <button
                type="button"
                onClick={onClose}
                aria-label="Close comments"
                className="flex h-8 w-8 items-center justify-center rounded-full bg-[#F2F2F2] text-[#0F0F0F] hover:bg-[#E5E5E5] dark:bg-[#2F3336] dark:text-[#E7E9EA]"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
          </div>
        </div>

        <div className="flex min-h-0 flex-1 flex-col">
          <CommentThread
            comments={comments}
            isLoading={isLoading}
            postAuthorId={postAuthorId}
            postAuthorUsername={postAuthorUsername}
            currentUser={currentUser}
            onNavigateProfile={onNavigateProfile}
            onAddComment={onAddComment}
            isSubmitting={isSubmitting}
            onReactComment={onReactComment}
            onUpdateComment={onUpdateComment}
            onDeleteComment={onDeleteComment}
            inputId={`watch-comment-${postId}`}
            separateScroll
          />
        </div>
      </div>
    </div>
  );
}
