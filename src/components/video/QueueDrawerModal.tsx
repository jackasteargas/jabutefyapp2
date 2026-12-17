import React from 'react';
import { ListVideo, Play, Trash2, X } from 'lucide-react';
import { useAppStore } from '../../store/useAppStore';

export function QueueDrawerModal({
  open,
  currentPostId,
  onSelectPostId,
  onClose,
}: {
  open: boolean;
  currentPostId: number;
  onSelectPostId: (postId: number) => void;
  onClose: () => void;
}) {
  const videoQueue = useAppStore((s) => s.videoQueue);
  const removeFromQueue = useAppStore((s) => s.removeFromQueue);
  const clearQueue = useAppStore((s) => s.clearQueue);

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-black/60 sm:items-center sm:p-4"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Playback queue"
        className="flex max-h-[78dvh] w-full max-w-md flex-col overflow-hidden rounded-t-3xl bg-white text-[#0F0F0F] shadow-2xl dark:bg-[#18191A] dark:text-[#F1F1F1] sm:rounded-2xl"
      >
        <div className="flex items-center justify-between border-b border-[#E5E5E5] px-4 py-3 dark:border-[#2F3336]">
          <div className="flex items-center gap-2">
            <ListVideo className="h-4 w-4 text-[#0866FF]" />
            <h3 className="text-[1rem] font-bold">Up next queue</h3>
            <span className="font-mono-tabular text-[0.75rem] text-[#606060] dark:text-[#AAAAAA]">
              ({videoQueue.length})
            </span>
          </div>
          <div className="flex items-center gap-2">
            {videoQueue.length > 0 && (
              <button
                type="button"
                onClick={clearQueue}
                className="rounded-lg px-2 py-1 text-[0.75rem] font-semibold text-[#E41E3F] hover:bg-[#FFF0F2] dark:hover:bg-red-950/30"
              >
                Clear
              </button>
            )}
            <button
              type="button"
              onClick={onClose}
              aria-label="Close queue"
              className="flex h-8 w-8 items-center justify-center rounded-full bg-[#F2F2F2] dark:bg-[#2F3336]"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        <div className="flex-1 space-y-1.5 overflow-y-auto p-3 no-scrollbar">
          {videoQueue.length === 0 ? (
            <p className="py-10 text-center text-[0.8125rem] text-[#606060] dark:text-[#AAAAAA]">
              Your playback queue is empty. Tap + Queue on any recommended video.
            </p>
          ) : (
            videoQueue.map((item, idx) => {
              const isCurrent = item.postId === currentPostId;
              return (
                <div
                  key={`q-${item.postId}-${idx}`}
                  className={`flex items-center gap-2.5 rounded-xl p-2 transition-colors ${
                    isCurrent
                      ? 'bg-[#EBF5FF] dark:bg-[#263951]/60'
                      : 'hover:bg-[#F2F2F2] dark:hover:bg-[#272727]'
                  }`}
                >
                  <button
                    type="button"
                    onClick={() => {
                      onSelectPostId(item.postId);
                      onClose();
                    }}
                    className="flex min-w-0 flex-1 items-center gap-2.5 text-left"
                  >
                    <div className="relative aspect-video w-24 shrink-0 overflow-hidden rounded-lg bg-black">
                      {item.thumbnailUrl ? (
                        <img
                          src={item.thumbnailUrl}
                          alt={item.title}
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
                      {isCurrent && (
                        <span className="absolute inset-0 flex items-center justify-center bg-black/45 text-white">
                          <Play className="h-4 w-4 fill-white" />
                        </span>
                      )}
                    </div>
                    <div className="min-w-0 flex-1">
                      <p className="line-clamp-2 text-[0.8125rem] font-bold leading-snug">
                        {item.title}
                      </p>
                      <p className="mt-0.5 truncate text-[0.75rem] text-[#606060] dark:text-[#AAAAAA]">
                        {item.authorName}
                      </p>
                    </div>
                  </button>
                  <button
                    type="button"
                    onClick={() => removeFromQueue(item.postId)}
                    aria-label="Remove from queue"
                    className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-[#606060] hover:bg-black/10 dark:text-[#AAAAAA] dark:hover:bg-white/10"
                  >
                    <Trash2 className="h-4 w-4" />
                  </button>
                </div>
              );
            })
          )}
        </div>
      </div>
    </div>
  );
}
