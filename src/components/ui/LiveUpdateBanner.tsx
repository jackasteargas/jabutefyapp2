import React from 'react';
import { RefreshCw, X } from 'lucide-react';

interface LiveUpdateBannerProps {
  buildId: string | null;
  onApply: () => void;
  onDismiss: () => void;
}

/** Non-intrusive banner shown only when a live update arrives while the user is actively busy. */
export function LiveUpdateBanner({ buildId, onApply, onDismiss }: LiveUpdateBannerProps) {
  if (!buildId) return null;

  return (
    <div
      role="status"
      aria-live="polite"
      data-no-swipe="true"
      className="pointer-events-none fixed bottom-[calc(4.25rem+env(safe-area-inset-bottom,0px))] left-3 right-3 z-50 flex justify-center md:bottom-5 md:left-auto md:right-5"
    >
      <div className="animate-toast-in pointer-events-auto flex w-full max-w-[360px] items-center justify-between gap-2.5 rounded-2xl border border-black/10 bg-white/95 px-3.5 py-2.5 shadow-[0_10px_28px_rgba(0,0,0,0.18)] backdrop-blur-md dark:border-white/12 dark:bg-[#242526]/95">
        <div className="min-w-0 flex-1">
          <p className="truncate text-[0.8125rem] font-bold text-[#050505] dark:text-[#E4E6EB]">
            New jabutefy update ready
          </p>
          <p className="truncate text-[0.75rem] text-[#65676B] dark:text-[#B0B3B8]">
            Refresh to load the latest changes.
          </p>
        </div>
        <div className="flex shrink-0 items-center gap-1.5">
          <button
            type="button"
            onClick={onApply}
            className="inline-flex items-center gap-1.5 rounded-xl bg-[var(--fb-blue)] px-3 py-1.5 text-[0.75rem] font-semibold text-white transition-colors hover:bg-[var(--fb-blue-hover)] active:scale-95"
          >
            <RefreshCw className="h-3.5 w-3.5" />
            <span>Update</span>
          </button>
          <button
            type="button"
            onClick={onDismiss}
            aria-label="Dismiss update banner"
            className="flex h-7 w-7 items-center justify-center rounded-full text-[#65676B] hover:bg-[#F0F2F5] dark:text-[#B0B3B8] dark:hover:bg-[#3A3B3C]"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>
    </div>
  );
}

