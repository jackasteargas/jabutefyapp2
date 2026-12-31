import React, { useEffect, useRef, useState } from 'react';
import { BarChart3, Gift, MessageCircle, Repeat2, Send } from 'lucide-react';
import { formatCompactCount } from './ui/Primitives';
import { StarGlyph } from './StarRating';

export interface PostActionBarProps {
  ratingCount: number;
  myRating: number | null;
  commentCount: number;
  repostCount: number;
  isReposted: boolean;
  isRepostPending?: boolean;
  commentsActive?: boolean;
  isAuthor?: boolean;
  starBurstKey?: number;
  /** Opens the full rating sheet with per-star breakdown (long-press or breakdown button) */
  onRate: () => void;
  /** Quick tap handler: increments rating (1..5, capped at 5) */
  onTapRate?: () => void;
  /** Direct rating picker handler (desktop hover pill) */
  onSelectRating?: (rating: number) => void;
  onComment: () => void;
  onRepost: () => void;
  onShare: () => void;
  onGift?: () => void;
  showGift?: boolean;
  giftCount?: number;
  className?: string;
}

const LONG_PRESS_MS = 400;

export function PostActionBar({
  ratingCount,
  myRating,
  commentCount,
  repostCount,
  isReposted,
  isRepostPending = false,
  commentsActive = false,
  isAuthor = false,
  starBurstKey = 0,
  onRate,
  onTapRate,
  onSelectRating,
  onComment,
  onRepost,
  onShare,
  onGift,
  showGift = false,
  giftCount = 0,
  className = '',
}: PostActionBarProps) {
  const hasRated = myRating !== null && myRating >= 1 && myRating <= 5;

  const longPressTimerRef = useRef<number | null>(null);
  const pointerStartRef = useRef<{ x: number; y: number } | null>(null);
  const longPressTriggeredRef = useRef(false);
  const hoverCloseTimerRef = useRef<number | null>(null);
  const badgeTimerRef = useRef<number | null>(null);

  const [hoverPickerOpen, setHoverPickerOpen] = useState(false);
  const [hoveredStar, setHoveredStar] = useState<number | null>(null);
  const [showTapBadge, setShowTapBadge] = useState(false);
  const [localPopKey, setLocalPopKey] = useState(0);

  useEffect(() => {
    if (starBurstKey > 0) {
      setLocalPopKey((k) => k + 1);
      setShowTapBadge(true);
      if (badgeTimerRef.current) window.clearTimeout(badgeTimerRef.current);
      badgeTimerRef.current = window.setTimeout(() => setShowTapBadge(false), 950);
    }
  }, [starBurstKey]);

  useEffect(() => {
    return () => {
      if (longPressTimerRef.current) window.clearTimeout(longPressTimerRef.current);
      if (hoverCloseTimerRef.current) window.clearTimeout(hoverCloseTimerRef.current);
      if (badgeTimerRef.current) window.clearTimeout(badgeTimerRef.current);
    };
  }, []);

  const clearLongPress = () => {
    if (longPressTimerRef.current) {
      window.clearTimeout(longPressTimerRef.current);
      longPressTimerRef.current = null;
    }
    pointerStartRef.current = null;
  };

  const handleStarPointerDown = (e: React.PointerEvent<HTMLButtonElement>) => {
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    longPressTriggeredRef.current = false;
    pointerStartRef.current = { x: e.clientX, y: e.clientY };
    clearLongPress();
    longPressTimerRef.current = window.setTimeout(() => {
      longPressTriggeredRef.current = true;
      setHoverPickerOpen(false);
      onRate();
    }, LONG_PRESS_MS);
  };

  const handleStarPointerMove = (e: React.PointerEvent<HTMLButtonElement>) => {
    if (!pointerStartRef.current) return;
    const dx = Math.abs(e.clientX - pointerStartRef.current.x);
    const dy = Math.abs(e.clientY - pointerStartRef.current.y);
    if (dx > 12 || dy > 12) {
      clearLongPress();
    }
  };

  const handleStarPointerUp = () => {
    clearLongPress();
  };

  const handleStarClick = () => {
    if (longPressTriggeredRef.current) {
      longPressTriggeredRef.current = false;
      return;
    }
    if (isAuthor) {
      onRate();
      return;
    }
    if (onTapRate) {
      setLocalPopKey((k) => k + 1);
      setShowTapBadge(true);
      if (badgeTimerRef.current) window.clearTimeout(badgeTimerRef.current);
      badgeTimerRef.current = window.setTimeout(() => setShowTapBadge(false), 950);
      onTapRate();
    } else {
      onRate();
    }
  };

  const openHoverPicker = () => {
    if (hoverCloseTimerRef.current) {
      window.clearTimeout(hoverCloseTimerRef.current);
      hoverCloseTimerRef.current = null;
    }
    setHoverPickerOpen(true);
  };

  const scheduleCloseHoverPicker = () => {
    if (hoverCloseTimerRef.current) window.clearTimeout(hoverCloseTimerRef.current);
    hoverCloseTimerRef.current = window.setTimeout(() => {
      setHoverPickerOpen(false);
      setHoveredStar(null);
    }, 180);
  };

  const baseButton =
    'group flex min-h-[44px] w-full flex-row items-center justify-center gap-1.5 bg-transparent px-1 py-1.5 transition-all duration-150 active:scale-95 focus-visible:outline-none';

  const iconChip =
    'flex h-8 w-8 shrink-0 items-center justify-center rounded-full transition-colors duration-150';

  const previewValue = hoveredStar ?? myRating ?? 0;

  return (
    <div
      role="group"
      aria-label="Post actions"
      className={`mx-1 grid ${showGift ? 'grid-cols-5' : 'grid-cols-4'} items-start bg-transparent sm:mx-2 ${className}`}
    >
      {/* 1. Star Rating — tap to increment (1..5), long-press or hover pill for full picker/breakdown */}
      <div
        className="relative flex w-full flex-col items-center"
        onMouseEnter={openHoverPicker}
        onMouseLeave={scheduleCloseHoverPicker}
      >
        {/* Desktop Hover Quick-Rating Preview Pill */}
        {hoverPickerOpen && (
          <div
            onMouseEnter={openHoverPicker}
            onMouseLeave={scheduleCloseHoverPicker}
            className="absolute bottom-full left-0 z-30 mb-1.5 hidden items-center gap-0.5 rounded-full border border-[var(--fb-border)] bg-[var(--fb-surface)] px-2 py-1 shadow-[0_6px_24px_rgba(0,0,0,0.22)] dark:border-white/[0.1] dark:bg-[#14141D] sm:flex"
          >
            {!isAuthor &&
              [1, 2, 3, 4, 5].map((star) => (
                <button
                  key={star}
                  type="button"
                  title={`Rate ${star} / 5`}
                  aria-label={`Rate ${star} out of 5 stars`}
                  onMouseEnter={() => setHoveredStar(star)}
                  onClick={() => {
                    setHoverPickerOpen(false);
                    setHoveredStar(null);
                    setLocalPopKey((k) => k + 1);
                    setShowTapBadge(true);
                    if (badgeTimerRef.current) window.clearTimeout(badgeTimerRef.current);
                    badgeTimerRef.current = window.setTimeout(() => setShowTapBadge(false), 950);
                    if (onSelectRating) onSelectRating(star);
                    else onRate();
                  }}
                  className="flex h-8 w-8 items-center justify-center rounded-full transition-transform duration-150 hover:-translate-y-0.5 hover:scale-125"
                >
                  <StarGlyph
                    filled={star <= previewValue}
                    className="h-[19px] w-[19px]"
                    strokeColor={star <= previewValue ? '#A78BFA' : 'rgba(167,139,250,0.45)'}
                  />
                </button>
              ))}
            <button
              type="button"
              title="See rating breakdown"
              aria-label="Open rating breakdown"
              onClick={() => {
                setHoverPickerOpen(false);
                onRate();
              }}
              className={`flex h-8 w-8 items-center justify-center rounded-full text-[var(--fb-ink-muted)] transition-colors hover:text-[#A78BFA] ${
                !isAuthor ? 'ml-0.5 border-l border-[var(--fb-border)]/70 pl-1 dark:border-white/[0.08]' : ''
              }`}
            >
              <BarChart3 className="h-4 w-4" />
            </button>
          </div>
        )}

        {/* Temporary floating tap-count badge (1/5 .. 5/5) */}
        {showTapBadge && hasRated && (
          <span
            aria-hidden="true"
            className="pointer-events-none absolute -top-3 left-1/2 z-20 -translate-x-1/2 rounded-full bg-[#8B5CF6] px-1.5 py-0.5 text-[0.65rem] font-bold leading-none text-white shadow-sm font-mono-tabular"
          >
            {myRating}/5
          </span>
        )}

        <button
          type="button"
          onPointerDown={handleStarPointerDown}
          onPointerMove={handleStarPointerMove}
          onPointerUp={handleStarPointerUp}
          onPointerCancel={handleStarPointerUp}
          onContextMenu={(e) => e.preventDefault()}
          onClick={handleStarClick}
          aria-label={
            isAuthor
              ? 'View post ratings'
              : hasRated
                ? `Rated ${myRating} out of 5. Tap to add star or hold for details`
                : 'Tap to rate post, or hold for all rating options'
          }
          title={isAuthor ? 'View ratings' : hasRated ? `Rated ${myRating}/5 — hold for breakdown` : 'Tap to rate — hold for breakdown'}
          className={`${baseButton} select-none text-[#A78BFA] hover:opacity-85`}
        >
          <span
            key={localPopKey > 0 ? `star-pop-${localPopKey}` : 'star-idle'}
            className={`${iconChip} bg-[#A78BFA]/12 dark:bg-[#A78BFA]/16 ${
              localPopKey > 0 ? 'animate-like-pop' : ''
            }`}
          >
            <StarGlyph
              filled={hasRated}
              className={`h-[18px] w-[18px] transition-transform duration-150 group-hover:scale-110 ${
                hasRated ? 'drop-shadow-[0_0_6px_rgba(167,139,250,0.45)]' : ''
              }`}
              strokeColor="#A78BFA"
            />
          </span>
          {ratingCount > 0 && (
            <span className="text-[0.75rem] font-semibold leading-none font-mono-tabular text-[#A78BFA]">
              {formatCompactCount(ratingCount)}
            </span>
          )}
        </button>
      </div>

      {/* 2. Comments */}
      <button
        type="button"
        onClick={onComment}
        aria-label="Open comments"
        title="Comments"
        className={`${baseButton} ${
          commentsActive
            ? 'text-[var(--fb-blue)]'
            : 'text-[var(--fb-ink-muted)] hover:text-[var(--fb-ink)]'
        }`}
      >
        <span
          className={`${iconChip} ${
            commentsActive
              ? 'bg-[var(--fb-blue)]/14'
              : 'bg-black/[0.06] group-hover:bg-black/[0.1] dark:bg-white/[0.09] dark:group-hover:bg-white/[0.14]'
          }`}
        >
          <MessageCircle
            className="h-[17px] w-[17px] transition-transform duration-150 group-hover:scale-110"
            strokeWidth={1.9}
            aria-hidden="true"
          />
        </span>
        {commentCount > 0 && (
          <span className="text-[0.75rem] font-semibold leading-none font-mono-tabular">
            {formatCompactCount(commentCount)}
          </span>
        )}
      </button>

      {/* 3. Repost */}
      <button
        type="button"
        onClick={onRepost}
        disabled={isRepostPending}
        aria-label={isReposted ? 'Undo repost' : 'Repost'}
        title={isReposted ? 'Undo repost' : 'Repost'}
        className={`${baseButton} disabled:opacity-50 ${
          isReposted
            ? 'text-[#22C55E]'
            : 'text-[var(--fb-ink-muted)] hover:text-[var(--fb-ink)]'
        }`}
      >
        <span
          className={`${iconChip} ${
            isReposted
              ? 'bg-[#22C55E]/15'
              : 'bg-black/[0.06] group-hover:bg-black/[0.1] dark:bg-white/[0.09] dark:group-hover:bg-white/[0.14]'
          }`}
        >
          <Repeat2
            className="h-[18px] w-[18px] transition-transform duration-150 group-hover:scale-110"
            strokeWidth={isReposted ? 2.25 : 1.9}
            aria-hidden="true"
          />
        </span>
        {repostCount > 0 && (
          <span className="text-[0.75rem] font-semibold leading-none font-mono-tabular">
            {formatCompactCount(repostCount)}
          </span>
        )}
      </button>

      {/* 4. Share */}
      <button
        type="button"
        onClick={onShare}
        aria-label="Share post"
        title="Share"
        className={`${baseButton} text-[var(--fb-ink-muted)] hover:text-[var(--fb-ink)]`}
      >
        <span
          className={`${iconChip} bg-black/[0.06] group-hover:bg-black/[0.1] dark:bg-white/[0.09] dark:group-hover:bg-white/[0.14]`}
        >
          <Send
            className="h-[16px] w-[16px] transition-transform duration-150 group-hover:scale-110"
            strokeWidth={1.9}
            aria-hidden="true"
          />
        </span>
      </button>

      {/* 5. Gift Creator (only shown for approved creators) */}
      {showGift && (
        <button
          type="button"
          aria-label="Send a gift to creator"
          title="Send Gift"
          onClick={() => {
            if (onGift) onGift();
          }}
          className={`${baseButton} cursor-pointer text-[#EC4899] hover:opacity-85 dark:text-[#F472B6]`}
        >
          <span className={`${iconChip} bg-[#EC4899]/12 transition-colors group-hover:bg-[#EC4899]/20 dark:bg-[#F472B6]/14 dark:group-hover:bg-[#F472B6]/24`}>
            <Gift className="h-[17px] w-[17px] transition-transform duration-150 group-hover:scale-110" strokeWidth={1.9} aria-hidden="true" />
          </span>
          {giftCount > 0 && (
            <span className="text-[0.75rem] font-semibold leading-none font-mono-tabular text-[#EC4899] dark:text-[#F472B6]">
              {formatCompactCount(giftCount)}
            </span>
          )}
        </button>
      )}
    </div>
  );
}
