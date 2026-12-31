import React, { useCallback, useEffect, useRef, useState } from 'react';
import { ChevronLeft, ChevronRight, X } from 'lucide-react';
import {
  AnimatedHeartIcon,
  Avatar,
  SmoothImage,
  SocialBookmarkIcon,
  SocialCommentIcon,
  SocialHeartIcon,
  SocialShareIcon,
  formatCompactCount,
  formatRelativeTime,
} from './Primitives';
import { AutoPlayVideo } from './AutoPlayVideo';
import { CommentThread, type CommentMediaPayload, type ThreadComment } from './CommentThread';
import type { SelfUser } from '../../store/useAppStore';
import { useAppStore } from '../../store/useAppStore';
import { RichText } from './RichText';

export interface MediaFramingItem {
  crop?: 'original' | '4:5' | '1:1' | '16:9';
  focusX?: number;
  focusY?: number;
  zoom?: number;
}

export interface MediaSlideItem {
  id: number;
  url: string;
  thumbnailUrl?: string;
  mediaType: string;
  caption: string;
  width?: number;
  height?: number;
  blurDataUrl?: string;
  framing?: MediaFramingItem | null;
}

function getFramingImgStyle(framing?: MediaFramingItem | null): React.CSSProperties | undefined {
  if (!framing) return undefined;
  const x = typeof framing.focusX === 'number' && Number.isFinite(framing.focusX) ? Math.max(0, Math.min(100, framing.focusX)) : 50;
  const y = typeof framing.focusY === 'number' && Number.isFinite(framing.focusY) ? Math.max(0, Math.min(100, framing.focusY)) : 50;
  const z = typeof framing.zoom === 'number' && Number.isFinite(framing.zoom) ? Math.max(1, Math.min(2.5, framing.zoom)) : 1;
  const style: React.CSSProperties = {
    objectPosition: `${x}% ${y}%`,
  };
  if (z > 1.001) {
    style.transform = `scale(${z})`;
    style.transformOrigin = `${x}% ${y}%`;
  }
  return style;
}

function getPresetRatio(crop?: MediaFramingItem['crop']): number | null {
  if (crop === '4:5') return 4 / 5;
  if (crop === '1:1') return 1;
  if (crop === '16:9') return 16 / 9;
  return null;
}

export interface HeartBurstPoint {
  id: number;
  xPct: number;
  yPct: number;
  rotDeg: number;
}

export function DoubleTapHeartOverlay({ bursts }: { bursts: HeartBurstPoint[] }) {
  if (bursts.length === 0) return null;
  return (
    <div className="pointer-events-none absolute inset-0 z-20 overflow-hidden">
      {bursts.map((b) => (
        <React.Fragment key={b.id}>
          <span
            style={{ left: `${b.xPct}%`, top: `${b.yPct}%` }}
            className="animate-heart-burst-ring absolute h-16 w-16 rounded-full border-[3px] border-[#A78BFA]/85"
            aria-hidden="true"
          />
          <span
            style={
              {
                left: `${b.xPct}%`,
                top: `${b.yPct}%`,
                '--burst-rot': `${b.rotDeg}deg`,
              } as React.CSSProperties
            }
            className="animate-heart-burst absolute drop-shadow-[0_6px_22px_rgba(139,92,246,0.68)]"
          >
            <svg className="h-[82px] w-[82px]" viewBox="0 0 24 24" aria-hidden="true">
              <defs>
                <linearGradient id={`star-burst-grad-${b.id}`} x1="0%" y1="0%" x2="100%" y2="100%">
                  <stop offset="0%" stopColor="#C4B5FD" />
                  <stop offset="50%" stopColor="#8B5CF6" />
                  <stop offset="100%" stopColor="#60A5FA" />
                </linearGradient>
              </defs>
              <path
                fill={`url(#star-burst-grad-${b.id})`}
                stroke="#FFFFFF"
                strokeOpacity="0.45"
                strokeWidth="0.6"
                strokeLinejoin="round"
                d="M12 2.4l2.9 5.88 6.49.94-4.7 4.58 1.11 6.46L12 17.21l-5.8 3.05 1.11-6.46-4.7-4.58 6.49-.94L12 2.4z"
              />
            </svg>
          </span>
        </React.Fragment>
      ))}
    </div>
  );
}

const DOUBLE_TAP_WINDOW_MS = 250;
const SINGLE_TAP_DELAY_MS = 215;
const STREAK_WINDOW_MS = 380;
const MAX_TAP_DRIFT_PX = 42;

export function useDoubleTapHeart(onHeart: () => void) {
  const [bursts, setBursts] = useState<HeartBurstPoint[]>([]);
  const lastTapRef = useRef<{ time: number; x: number; y: number } | null>(null);
  const streakUntilRef = useRef(0);
  const singleTapTimerRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (singleTapTimerRef.current) window.clearTimeout(singleTapTimerRef.current);
    };
  }, []);

  const triggerBurst = useCallback(
    (clientX?: number, clientY?: number, target?: HTMLElement | null) => {
      let xPct = 50;
      let yPct = 50;
      if (clientX !== undefined && clientY !== undefined && target) {
        const rect = target.getBoundingClientRect();
        if (rect.width > 0 && rect.height > 0) {
          xPct = Math.max(14, Math.min(86, ((clientX - rect.left) / rect.width) * 100));
          yPct = Math.max(14, Math.min(86, ((clientY - rect.top) / rect.height) * 100));
        }
      }
      const rotDeg = Math.round((Math.random() - 0.5) * 26);
      const id = Date.now() + Math.random();
      setBursts((prev) => [...prev.slice(-4), { id, xPct, yPct, rotDeg }]);
      window.setTimeout(() => {
        setBursts((prev) => prev.filter((b) => b.id !== id));
      }, 760);
      onHeart();
    },
    [onHeart]
  );

  // Supports touch double-tap, desktop double-click, and rapid 3+ tap love streaks
  // without colliding with opposite-edge taps or single-tap lightbox open.
  const handleMediaClick = useCallback(
    (e: React.MouseEvent<HTMLElement>, onSingleTap: () => void) => {
      const now = Date.now();
      const targetEl = e.currentTarget;
      const cx = e.clientX;
      const cy = e.clientY;

      if (now < streakUntilRef.current) {
        if (singleTapTimerRef.current) {
          window.clearTimeout(singleTapTimerRef.current);
          singleTapTimerRef.current = null;
        }
        streakUntilRef.current = now + STREAK_WINDOW_MS;
        lastTapRef.current = null;
        triggerBurst(cx, cy, targetEl);
        return;
      }

      const prev = lastTapRef.current;
      const isCloseTap =
        prev !== null &&
        now - prev.time < DOUBLE_TAP_WINDOW_MS &&
        Math.hypot(cx - prev.x, cy - prev.y) <= MAX_TAP_DRIFT_PX;

      if (isCloseTap) {
        if (singleTapTimerRef.current) {
          window.clearTimeout(singleTapTimerRef.current);
          singleTapTimerRef.current = null;
        }
        lastTapRef.current = null;
        streakUntilRef.current = now + STREAK_WINDOW_MS;
        triggerBurst(cx, cy, targetEl);
        return;
      }

      lastTapRef.current = { time: now, x: cx, y: cy };
      if (singleTapTimerRef.current) window.clearTimeout(singleTapTimerRef.current);
      singleTapTimerRef.current = window.setTimeout(() => {
        singleTapTimerRef.current = null;
        onSingleTap();
      }, SINGLE_TAP_DELAY_MS);
    },
    [triggerBurst]
  );

  return { bursts, triggerBurst, handleMediaClick };
}

export function FeedMediaCarousel({
  media,
  onOpenLightbox,
  onOpenVideo,
  onDoubleTapHeart,
  onVideoRealView,
  videoStateRef,
  compact = false,
}: {
  media: MediaSlideItem[];
  onOpenLightbox: (startIndex: number) => void;
  onOpenVideo?: (item: MediaSlideItem) => void;
  onDoubleTapHeart: () => void;
  onVideoRealView?: () => void;
  videoStateRef?: React.MutableRefObject<{ currentTime: number; paused: boolean; muted: boolean }>;
  compact?: boolean;
}) {
  const [activeIdx, setActiveIdx] = useState(0);
  const [singleDimensions, setSingleDimensions] = useState<{ width: number; height: number } | null>(null);
  const handleSingleDimensions = useCallback((width: number, height: number) => {
    setSingleDimensions((prev) =>
      prev && prev.width === width && prev.height === height ? prev : { width, height }
    );
  }, []);
  const trackRef = useRef<HTMLDivElement>(null);
  const touchStartRef = useRef<{ x: number; y: number } | null>(null);
  const mouseStartRef = useRef<{ x: number; y: number } | null>(null);
  const didDragRef = useRef(false);
  const { bursts, handleMediaClick } = useDoubleTapHeart(onDoubleTapHeart);

  const count = media.length;
  const safeIdx = Math.min(activeIdx, Math.max(0, count - 1));

  const goTo = (nextIdx: number) => {
    const clamped = Math.max(0, Math.min(count - 1, nextIdx));
    setActiveIdx(clamped);
    if (trackRef.current) {
      trackRef.current.scrollTo({
        left: clamped * trackRef.current.clientWidth,
        behavior: 'smooth',
      });
    }
  };

  const handleScrollSync = () => {
    const el = trackRef.current;
    if (!el || el.clientWidth <= 0) return;
    const idx = Math.round(el.scrollLeft / el.clientWidth);
    if (idx !== activeIdx && idx >= 0 && idx < count) {
      setActiveIdx(idx);
    }
  };

  const [singleVideoRatio, setSingleVideoRatio] = useState<number | null>(() => {
    const first = media[0];
    if (first && first.mediaType === 'video' && first.width && first.height) {
      return first.width / first.height;
    }
    return null;
  });

  if (count === 1) {
    const item = media[0];
    if (item.mediaType === 'video') {
      const resolvedVideoRatio =
        item.width && item.height
          ? item.width / item.height
          : singleVideoRatio;
      const frameStyle: React.CSSProperties | undefined =
        resolvedVideoRatio && Number.isFinite(resolvedVideoRatio) && resolvedVideoRatio > 0
          ? {
              aspectRatio: String(resolvedVideoRatio),
              width:
                resolvedVideoRatio < 1.1
                  ? `min(100%, calc(min(540px, 70dvh) * ${resolvedVideoRatio}))`
                  : '100%',
            }
          : undefined;

      return (
        <div className="flex w-full justify-center">
          <div
            style={
              compact && frameStyle
                ? { ...frameStyle, maxHeight: '34dvh', width: 'auto', maxWidth: '100%' }
                : frameStyle
            }
            className={`w-full overflow-hidden rounded-2xl border border-[var(--fb-border)]/70 bg-black ${
              compact && !frameStyle ? 'max-h-[34dvh]' : ''
            }`}
          >
            <AutoPlayVideo
              src={item.url}
              poster={item.thumbnailUrl || undefined}
              accent="blue"
              videoStateRef={videoStateRef}
              onRealView={onVideoRealView}
              onClickVideo={onOpenVideo ? () => onOpenVideo(item) : undefined}
              onMetadataRatio={(ratio) => {
                if (!Number.isFinite(ratio) || ratio <= 0) return;
                setSingleVideoRatio((prev) =>
                  prev && Math.abs(prev - ratio) < 0.01 ? prev : ratio
                );
              }}
              className={
                frameStyle
                  ? 'h-full w-full'
                  : compact
                    ? 'max-h-[34dvh] w-full'
                    : 'max-h-[540px] w-full'
              }
              videoClassName={
                frameStyle
                  ? 'h-full w-full object-cover'
                  : compact
                    ? 'max-h-[34dvh] w-full object-contain'
                    : 'max-h-[540px] w-full object-contain'
              }
            />
          </div>
        </div>
      );
    }

    const knownWidth = item.width && item.width > 0 ? item.width : singleDimensions?.width;
    const knownHeight = item.height && item.height > 0 ? item.height : singleDimensions?.height;
    const naturalRatio = knownWidth && knownHeight ? knownWidth / knownHeight : null;
    const presetRatio = getPresetRatio(item.framing?.crop);
    // Soft adaptive aspect ratio clamped between 4:5 (0.8) and 1.91:1 so portrait photos
    // zoom out naturally with zero dark bars while preserving each photo's relative size.
    const clampedPhotoRatio =
      presetRatio !== null
        ? presetRatio
        : naturalRatio !== null && Number.isFinite(naturalRatio) && naturalRatio > 0
          ? Math.max(0.8, Math.min(1.91, naturalRatio))
          : null;
    const framingImgStyle = getFramingImgStyle(item.framing);

    if (compact) {
      return (
        <div className="flex w-full justify-center">
          <div
            style={
              clampedPhotoRatio !== null
                ? {
                    aspectRatio: String(clampedPhotoRatio),
                    maxHeight: '34dvh',
                    width: clampedPhotoRatio < 1.25 ? 'auto' : '100%',
                    maxWidth: '100%',
                  }
                : undefined
            }
            className="relative w-full cursor-pointer touch-manipulation overflow-hidden rounded-2xl border border-[var(--fb-border)]/70 select-none"
            onClick={(e) => handleMediaClick(e, () => onOpenLightbox(0))}
          >
            <SmoothImage
              src={item.url}
              alt={item.caption || 'Post photo'}
              onDimensions={handleSingleDimensions}
              wrapperStyle={
                clampedPhotoRatio !== null
                  ? { aspectRatio: String(clampedPhotoRatio), maxHeight: '34dvh' }
                  : undefined
              }
              imgStyle={framingImgStyle}
              wrapperClassName="bg-transparent dark:bg-transparent"
              className={
                clampedPhotoRatio !== null
                  ? 'h-full w-full object-cover object-center'
                  : 'block w-full max-h-[34dvh] object-cover object-center'
              }
            />
            <DoubleTapHeartOverlay bursts={bursts} />
          </div>
        </div>
      );
    }

    return (
      <div
        className="relative w-full cursor-pointer touch-manipulation overflow-hidden rounded-2xl border border-[var(--fb-border)]/70 select-none"
        style={
          clampedPhotoRatio !== null
            ? {
                aspectRatio: String(clampedPhotoRatio),
                maxHeight: '72svh',
              }
            : undefined
        }
        onClick={(e) => handleMediaClick(e, () => onOpenLightbox(0))}
      >
        <SmoothImage
          src={item.url}
          blurDataUrl={item.blurDataUrl}
          alt={item.caption || 'Post photo'}
          onDimensions={handleSingleDimensions}
          wrapperClassName="h-full w-full bg-transparent dark:bg-transparent"
          imgStyle={framingImgStyle}
          className={
            clampedPhotoRatio !== null
              ? 'h-full w-full object-cover object-center'
              : 'block w-full max-h-[72svh] object-cover object-center'
          }
        />
        <DoubleTapHeartOverlay bursts={bursts} />
      </div>
    );
  }

  // Multi-media Instagram-style swipeable horizontal carousel
  return (
    <div
      data-no-swipe="true"
      className="group relative overflow-hidden rounded-2xl border border-[var(--fb-border)]/70 bg-black select-none"
      onMouseDown={(e) => {
        if (e.button !== 0) return;
        mouseStartRef.current = { x: e.clientX, y: e.clientY };
        didDragRef.current = false;
      }}
      onMouseUp={(e) => {
        if (!mouseStartRef.current) return;
        const dx = e.clientX - mouseStartRef.current.x;
        const dy = e.clientY - mouseStartRef.current.y;
        mouseStartRef.current = null;
        if (Math.abs(dx) > 40 && Math.abs(dx) > Math.abs(dy) * 1.1) {
          didDragRef.current = true;
          if (dx < 0 && safeIdx < count - 1) goTo(safeIdx + 1);
          else if (dx > 0 && safeIdx > 0) goTo(safeIdx - 1);
          window.setTimeout(() => {
            didDragRef.current = false;
          }, 80);
        }
      }}
      onMouseLeave={() => {
        mouseStartRef.current = null;
      }}
      onTouchStart={(e) => {
        const t = e.touches[0];
        touchStartRef.current = { x: t.clientX, y: t.clientY };
      }}
      onTouchEnd={(e) => {
        if (!touchStartRef.current) return;
        const t = e.changedTouches[0];
        const dx = t.clientX - touchStartRef.current.x;
        const dy = t.clientY - touchStartRef.current.y;
        touchStartRef.current = null;
        if (Math.abs(dx) > 40 && Math.abs(dx) > Math.abs(dy) * 1.2) {
          if (dx < 0 && safeIdx < count - 1) goTo(safeIdx + 1);
          else if (dx > 0 && safeIdx > 0) goTo(safeIdx - 1);
        }
      }}
    >
      {/* Top-right slide counter (e.g. 1 / 4) */}
      <span className="pointer-events-none absolute right-3 top-3 z-20 rounded-full bg-black/65 px-2.5 py-0.5 text-[0.75rem] font-bold font-mono-tabular text-white backdrop-blur-xs">
        {safeIdx + 1} / {count}
      </span>

      <div
        ref={trackRef}
        onScroll={handleScrollSync}
        className="flex snap-x snap-mandatory overflow-x-auto no-scrollbar"
      >
        {media.map((m, idx) => {
          const slideImgStyle = getFramingImgStyle(m.framing);
          return (
          <div
            key={m.id}
            className={`relative aspect-[4/4.5] w-full shrink-0 snap-center overflow-hidden bg-black ${
              compact ? 'max-h-[34dvh]' : 'max-h-[72svh] md:max-h-[600px]'
            }`}
          >
            {m.mediaType === 'image' ? (
              <div
                onClick={(e) => {
                  if (didDragRef.current) return;
                  handleMediaClick(e, () => onOpenLightbox(idx));
                }}
                className="relative h-full w-full cursor-pointer touch-manipulation"
              >
                <SmoothImage
                  src={m.url}
                  blurDataUrl={m.blurDataUrl}
                  alt={m.caption || `Photo ${idx + 1}`}
                  imgStyle={slideImgStyle}
                  wrapperClassName="h-full bg-black"
                  className="h-full w-full object-cover object-center"
                />
              </div>
            ) : (
              <AutoPlayVideo
                src={m.url}
                poster={m.thumbnailUrl || undefined}
                accent="blue"
                videoStateRef={videoStateRef}
                onRealView={onVideoRealView}
                onClickVideo={onOpenVideo ? () => onOpenVideo(m) : undefined}
                className="h-full w-full"
                videoClassName="h-full w-full object-contain"
              />
            )}
          </div>
          );
        })}
      </div>

      <DoubleTapHeartOverlay bursts={bursts} />

      {/* Desktop prev / next carousel buttons (always visible on desktop for easy navigation) */}
      {safeIdx > 0 && (
        <button
          type="button"
          aria-label="Previous photo"
          onClick={(e) => {
            e.stopPropagation();
            goTo(safeIdx - 1);
          }}
          className="absolute left-2.5 top-1/2 z-20 hidden h-9 w-9 -translate-y-1/2 items-center justify-center rounded-full border border-black/10 bg-white/90 text-[#050505] shadow-[0_2px_10px_rgba(0,0,0,0.35)] backdrop-blur-xs transition-[transform,background-color] duration-150 hover:scale-105 hover:bg-white active:scale-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0866FF] dark:border-white/15 dark:bg-[#242526]/90 dark:text-white dark:hover:bg-[#3A3B3C] sm:flex"
        >
          <ChevronLeft className="h-5 w-5 stroke-[2.4]" />
        </button>
      )}
      {safeIdx < count - 1 && (
        <button
          type="button"
          aria-label="Next photo"
          onClick={(e) => {
            e.stopPropagation();
            goTo(safeIdx + 1);
          }}
          className="absolute right-2.5 top-1/2 z-20 hidden h-9 w-9 -translate-y-1/2 items-center justify-center rounded-full border border-black/10 bg-white/90 text-[#050505] shadow-[0_2px_10px_rgba(0,0,0,0.35)] backdrop-blur-xs transition-[transform,background-color] duration-150 hover:scale-105 hover:bg-white active:scale-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0866FF] dark:border-white/15 dark:bg-[#242526]/90 dark:text-white dark:hover:bg-[#3A3B3C] sm:flex"
        >
          <ChevronRight className="h-5 w-5 stroke-[2.4]" />
        </button>
      )}

      {/* Pagination dots */}
      <div className="pointer-events-none absolute inset-x-0 bottom-3 z-20 flex items-center justify-center gap-1.5">
        {media.map((m, idx) => (
          <button
            key={m.id}
            type="button"
            aria-label={`Go to slide ${idx + 1}`}
            onClick={(e) => {
              e.stopPropagation();
              goTo(idx);
            }}
            className={`pointer-events-auto h-1.5 rounded-full transition-all ${
              idx === safeIdx ? 'w-4 bg-white shadow' : 'w-1.5 bg-white/55'
            }`}
          />
        ))}
      </div>
    </div>
  );
}

export function MediaLightboxModal({
  open,
  onClose,
  media,
  initialIndex = 0,
  author,
  createdAt,
  content,
  localReaction,
  localTotal,
  localSaved,
  commentCount,
  commentsList,
  commentsLoading,
  isSubmittingComment,
  currentUser,
  onToggleLove,
  onToggleSave,
  onOpenShare,
  onNavigateProfile,
  onAddComment,
  onReactComment,
  onUpdateComment,
  onDeleteComment,
  postId,
  postAuthorId,
}: {
  open: boolean;
  onClose: () => void;
  media: MediaSlideItem[];
  initialIndex?: number;
  author: { id: number; username: string; fullName: string; avatarUrl: string };
  createdAt: string;
  content: string;
  localReaction: string | null;
  localTotal: number;
  localSaved: boolean;
  commentCount: number;
  commentsList: ThreadComment[];
  commentsLoading: boolean;
  isSubmittingComment: boolean;
  currentUser: SelfUser | null;
  onToggleLove: () => void;
  onToggleSave: () => void;
  onOpenShare: () => void;
  onNavigateProfile: (username: string) => void;
  onAddComment: (content: string, parentId: number | null, media?: CommentMediaPayload) => void;
  onReactComment: (commentId: number) => void;
  onUpdateComment: (id: number, content: string) => void;
  onDeleteComment: (id: number) => void;
  postId: number;
  postAuthorId: number;
}) {
  const navigate = useAppStore((s) => s.navigate);
  const [idx, setIdx] = useState(initialIndex);
  const [commentsDrawer, setCommentsDrawer] = useState(false);
  const [likeBurstKey, setLikeBurstKey] = useState(0);
  const touchStartRef = useRef<{ x: number; y: number } | null>(null);

  const ensureLove = useCallback(() => {
    if (currentUser) {
      setLikeBurstKey((k) => k + 1);
      if (localReaction !== 'love') {
        onToggleLove();
      }
    }
  }, [currentUser, localReaction, onToggleLove]);

  const { bursts, triggerBurst } = useDoubleTapHeart(ensureLove);
  const lastTapRef = useRef(0);

  useEffect(() => {
    if (open) {
      setIdx(Math.max(0, Math.min(media.length - 1, initialIndex)));
      setCommentsDrawer(false);
    }
  }, [open, initialIndex, media.length]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
      else if (e.key === 'ArrowRight') setIdx((v) => Math.min(media.length - 1, v + 1));
      else if (e.key === 'ArrowLeft') setIdx((v) => Math.max(0, v - 1));
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, media.length, onClose]);

  if (!open || media.length === 0) return null;
  const active = media[idx] || media[0];

  return (
    <div
      data-no-swipe="true"
      className="fixed inset-0 z-50 flex flex-col bg-black text-white lg:flex-row"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      {/* Left / Main Fullscreen Photo & Video Stage */}
      <div
        className={`relative flex min-h-0 flex-col justify-between bg-black ${
          commentsDrawer ? 'h-[34dvh] shrink-0 lg:h-auto lg:flex-1' : 'flex-1'
        }`}
        onTouchStart={(e) => {
          const t = e.touches[0];
          touchStartRef.current = { x: t.clientX, y: t.clientY };
        }}
        onTouchEnd={(e) => {
          if (!touchStartRef.current) return;
          const t = e.changedTouches[0];
          const dx = t.clientX - touchStartRef.current.x;
          const dy = t.clientY - touchStartRef.current.y;
          touchStartRef.current = null;
          if (Math.abs(dx) > 48 && Math.abs(dx) > Math.abs(dy) * 1.2) {
            if (dx < 0) setIdx((v) => Math.min(media.length - 1, v + 1));
            else setIdx((v) => Math.max(0, v - 1));
          }
        }}
      >
        {/* Top Overlay Bar */}
        <div
          className={`z-20 flex items-center justify-between bg-gradient-to-b from-black/80 via-black/35 to-transparent px-3 py-3 sm:px-5 ${
            commentsDrawer ? 'absolute inset-x-0 top-0 lg:static' : ''
          }`}
        >
          <div className="flex items-center gap-2.5 min-w-0">
            <button
              type="button"
              onClick={onClose}
              aria-label="Close lightbox"
              className="flex h-10 w-10 items-center justify-center rounded-full bg-black/45 text-white backdrop-blur-xs hover:bg-black/65"
            >
              <X className="h-5 w-5" />
            </button>
            <button
              type="button"
              onClick={() => {
                onClose();
                onNavigateProfile(author.username);
              }}
              className="flex items-center gap-2.5 text-left min-w-0 drop-shadow"
            >
              <Avatar src={author.avatarUrl} name={author.fullName} size="sm" />
              <div className="min-w-0">
                <p className="truncate text-[0.875rem] font-bold text-white">{author.fullName}</p>
                <p className="text-[0.75rem] text-white/80">{formatRelativeTime(createdAt)}</p>
              </div>
            </button>
          </div>

          {media.length > 1 && (
            <span className="rounded-full bg-black/45 px-3 py-1 text-[0.75rem] font-bold font-mono-tabular backdrop-blur-xs">
              {idx + 1} / {media.length}
            </span>
          )}
        </div>

        {/* Centered Slide (covers full top space on mobile when comments drawer is open) */}
        <div
          className={`relative flex min-h-0 flex-1 items-center justify-center overflow-hidden ${
            commentsDrawer ? 'px-0 lg:px-2' : 'px-2'
          }`}
          onClick={(e) => {
            if (active.mediaType !== 'image') return;
            const now = Date.now();
            if (now - lastTapRef.current < 280) {
              lastTapRef.current = 0;
              triggerBurst(e.clientX, e.clientY, e.currentTarget);
            } else {
              lastTapRef.current = now;
            }
          }}
        >
          {active.mediaType === 'image' ? (
            <img
              key={active.id}
              src={active.url}
              alt={active.caption || 'Photo'}
              referrerPolicy="no-referrer"
              draggable={false}
              className={`select-none ${
                commentsDrawer
                  ? 'h-full w-full rounded-none object-cover lg:h-auto lg:w-auto lg:max-h-full lg:max-w-full lg:rounded-2xl lg:object-contain'
                  : 'h-auto w-auto max-h-full max-w-full rounded-2xl object-contain'
              }`}
            />
          ) : (
            <video
              key={active.id}
              src={active.url}
              poster={active.thumbnailUrl || undefined}
              controls
              autoPlay
              playsInline
              className={
                commentsDrawer
                  ? 'h-full w-full rounded-none object-cover lg:h-auto lg:w-auto lg:max-h-full lg:max-w-full lg:rounded-2xl lg:object-contain'
                  : 'h-auto w-auto max-h-full max-w-full rounded-2xl object-contain'
              }
            />
          )}

          <DoubleTapHeartOverlay bursts={bursts} />

          {media.length > 1 && idx > 0 && (
            <button
              type="button"
              aria-label="Previous photo"
              onClick={(e) => {
                e.stopPropagation();
                setIdx((v) => Math.max(0, v - 1));
              }}
              className="absolute left-3 top-1/2 z-20 flex h-11 w-11 -translate-y-1/2 items-center justify-center rounded-full bg-black/55 text-white backdrop-blur-xs hover:bg-black/80"
            >
              <ChevronLeft className="h-6 w-6" />
            </button>
          )}
          {media.length > 1 && idx < media.length - 1 && (
            <button
              type="button"
              aria-label="Next photo"
              onClick={(e) => {
                e.stopPropagation();
                setIdx((v) => Math.min(media.length - 1, v + 1));
              }}
              className="absolute right-3 top-1/2 z-20 flex h-11 w-11 -translate-y-1/2 items-center justify-center rounded-full bg-black/55 text-white backdrop-blur-xs hover:bg-black/80"
            >
              <ChevronRight className="h-6 w-6" />
            </button>
          )}
        </div>

        {/* Bottom Scrim: Caption + Action Strip */}
        <div
          className={`z-20 bg-gradient-to-t from-black/85 via-black/55 to-transparent px-4 pb-4 pt-6 ${
            commentsDrawer ? 'hidden lg:block' : ''
          }`}
        >
          {content && (
            <p className="mb-3 line-clamp-2 max-w-2xl text-[0.875rem] leading-snug text-white/95">
              <RichText
                text={content}
                hashtagClassName="font-medium text-[#60A5FA] hover:underline"
                onHashtagClick={(tag) => {
                  onClose();
                  navigate('search', { searchQuery: tag });
                }}
              />
            </p>
          )}

          {media.length > 1 && (
            <div className="mb-3 flex items-center justify-center gap-1.5">
              {media.map((m, i) => (
                <button
                  key={m.id}
                  type="button"
                  aria-label={`Slide ${i + 1}`}
                  onClick={() => setIdx(i)}
                  className={`h-1.5 rounded-full transition-all ${
                    i === idx ? 'w-4 bg-white' : 'w-1.5 bg-white/40'
                  }`}
                />
              ))}
            </div>
          )}

          <div className="flex items-center justify-between border-t border-white/15 pt-3">
            <div className="flex items-center gap-6">
              <button
                type="button"
                onClick={() => {
                  if (!currentUser) {
                    useAppStore.getState().openAuthModal('Sign in to react to posts');
                    return;
                  }
                  if (!localReaction) setLikeBurstKey((k) => k + 1);
                  onToggleLove();
                }}
                aria-label={localReaction ? 'Unlike post' : 'Like post'}
                title={localTotal > 0 ? `${formatCompactCount(localTotal)} likes` : 'Like'}
                className={`inline-flex items-center justify-center gap-1.5 transition-transform active:scale-90 ${
                  localReaction ? 'text-[#F33E58]' : 'text-white'
                }`}
              >
                <AnimatedHeartIcon
                  filled={Boolean(localReaction)}
                  burstKey={likeBurstKey}
                  className="h-[23px] w-[23px]"
                />
                {localTotal > 0 && (
                  <span className="text-[0.8125rem] font-semibold font-mono-tabular">
                    {formatCompactCount(localTotal)}
                  </span>
                )}
              </button>

              <button
                type="button"
                onClick={() => setCommentsDrawer((v) => !v)}
                aria-label="Comments"
                title={commentCount > 0 ? `${formatCompactCount(commentCount)} comments` : 'Comment'}
                className="inline-flex items-center justify-center text-white transition-transform active:scale-90 lg:hidden"
              >
                <SocialCommentIcon filled={commentsDrawer} className="h-[22px] w-[22px]" />
              </button>

              <button
                type="button"
                onClick={() => {
                  if (!currentUser) {
                    useAppStore.getState().openAuthModal('Sign in to share posts');
                    return;
                  }
                  onOpenShare();
                }}
                aria-label="Share post"
                title="Share"
                className="inline-flex items-center justify-center text-white transition-transform active:scale-90"
              >
                <SocialShareIcon className="h-[22px] w-[22px]" />
              </button>
            </div>

            <button
              type="button"
              onClick={() => {
                if (!currentUser) {
                  useAppStore.getState().openAuthModal('Sign in to save posts');
                  return;
                }
                onToggleSave();
              }}
              aria-label={localSaved ? 'Remove bookmark' : 'Save post'}
              title={localSaved ? 'Saved' : 'Save'}
              className="text-white transition-transform active:scale-90"
            >
              <SocialBookmarkIcon filled={localSaved} className="h-[22px] w-[22px]" />
            </button>
          </div>
        </div>
      </div>

      {/* Desktop Right Comments Rail OR Mobile Slide-up Drawer with separate comment scrolling */}
      <aside
        className={`${
          commentsDrawer
            ? 'relative z-30 -mt-3 flex min-h-0 flex-1 flex-col rounded-t-2xl'
            : 'hidden'
        } overflow-hidden border-l border-white/10 bg-white text-[#050505] dark:bg-[#1C1D1E] dark:text-[#E4E6EB] lg:static lg:mt-0 lg:flex lg:h-full lg:w-[370px] lg:flex-none lg:rounded-none`}
      >
        <div className="flex shrink-0 items-center justify-between border-b border-[#E4E6EB] px-4 py-3 dark:border-[#3E4042]">
          <h3 className="text-[0.9375rem] font-bold">
            Comments{' '}
            <span className="font-normal font-mono-tabular text-[#65676B] dark:text-[#B0B3B8]">
              {formatCompactCount(commentsList.length)}
            </span>
          </h3>
          <button
            type="button"
            onClick={() => setCommentsDrawer(false)}
            className="flex h-8 w-8 items-center justify-center rounded-full bg-[#F0F2F5] lg:hidden dark:bg-[#3A3B3C]"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
        <div className="flex min-h-0 flex-1 flex-col">
          <CommentThread
            comments={commentsList}
            isLoading={commentsLoading}
            postAuthorId={postAuthorId}
            postAuthorUsername={author.username}
            currentUser={currentUser}
            onNavigateProfile={(uname) => {
              onClose();
              onNavigateProfile(uname);
            }}
            onAddComment={onAddComment}
            isSubmitting={isSubmittingComment}
            onReactComment={onReactComment}
            onUpdateComment={onUpdateComment}
            onDeleteComment={onDeleteComment}
            inputId={`lightbox-comment-${postId}`}
            compact
            separateScroll
          />
        </div>
      </aside>
    </div>
  );
}
