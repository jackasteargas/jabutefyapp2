import React, { useEffect, useRef, useState } from 'react';
import { Loader2, Volume2, VolumeX } from 'lucide-react';
import {
  getCachedMediaUrl,
  getMemoryCachedUrl,
  prefetchMediaToCache,
} from '../../lib/mediaCache';
import { cn } from './Primitives';

function formatDuration(sec: number): string {
  if (!Number.isFinite(sec) || sec <= 0) return '0:00';
  const total = Math.floor(sec);
  const mins = Math.floor(total / 60);
  const rem = total % 60;
  return `${mins}:${rem < 10 ? '0' : ''}${rem}`;
}

// Global coordinator ensuring strictly ONE AutoPlayVideo plays at a time:
// hovered video on desktop mouse, or whichever sufficiently visible video is closest to screen middle.
interface VideoSlot {
  id: number;
  getElement: () => HTMLDivElement | null;
  setActive: (active: boolean) => void;
}

const slots = new Map<number, VideoSlot>();
let nextSlotId = 1;
let activeSlotId: number | null = null;
let hoveredSlotId: number | null = null;
let rafId: number | null = null;
let listenersAttached = false;

function evaluateCenteredVideo() {
  rafId = null;
  if (typeof window === 'undefined') return;
  if (hoveredSlotId !== null && slots.has(hoveredSlotId)) {
    if (activeSlotId !== hoveredSlotId) {
      activeSlotId = hoveredSlotId;
      slots.forEach((slot) => slot.setActive(slot.id === hoveredSlotId));
    }
    return;
  }
  const vh = window.innerHeight || document.documentElement.clientHeight;
  const vw = window.innerWidth || document.documentElement.clientWidth;
  if (vh <= 0) return;

  const screenMidY = vh / 2;
  const screenMidX = vw / 2;
  let bestId: number | null = null;
  let bestScore = Number.POSITIVE_INFINITY;

  slots.forEach((slot) => {
    const el = slot.getElement();
    if (!el) return;
    const rect = el.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return;

    const visibleTop = Math.max(0, rect.top);
    const visibleBottom = Math.min(vh, rect.bottom);
    const visibleHeight = Math.max(0, visibleBottom - visibleTop);
    const visibleRatio = visibleHeight / rect.height;
    if (visibleRatio < 0.35) return;
    if (rect.right <= 0 || rect.left >= vw) return;

    const elMidY = rect.top + rect.height / 2;
    const elMidX = rect.left + rect.width / 2;
    const score = Math.abs(elMidY - screenMidY) + Math.abs(elMidX - screenMidX) * 0.25;

    if (score < bestScore) {
      bestScore = score;
      bestId = slot.id;
    }
  });

  if (bestId !== activeSlotId) {
    activeSlotId = bestId;
    slots.forEach((slot) => {
      slot.setActive(slot.id === bestId);
    });
  }
}

function scheduleEvaluation() {
  if (typeof window === 'undefined') return;
  if (rafId !== null) return;
  rafId = window.requestAnimationFrame(evaluateCenteredVideo);
}

function attachGlobalListeners() {
  if (listenersAttached || typeof window === 'undefined') return;
  listenersAttached = true;
  window.addEventListener('scroll', scheduleEvaluation, { passive: true, capture: true });
  window.addEventListener('resize', scheduleEvaluation, { passive: true });
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) {
      activeSlotId = null;
      slots.forEach((s) => s.setActive(false));
    } else {
      scheduleEvaluation();
    }
  });
}

function registerVideoSlot(slot: VideoSlot): () => void {
  attachGlobalListeners();
  slots.set(slot.id, slot);
  scheduleEvaluation();
  return () => {
    slots.delete(slot.id);
    if (hoveredSlotId === slot.id) hoveredSlotId = null;
    if (activeSlotId === slot.id) activeSlotId = null;
    scheduleEvaluation();
  };
}

function setHoveredVideoSlot(id: number | null) {
  hoveredSlotId = id;
  if (id !== null && slots.has(id)) {
    activeSlotId = id;
    slots.forEach((slot) => slot.setActive(slot.id === id));
  } else {
    scheduleEvaluation();
  }
}

function promoteVideoSlot(id: number) {
  activeSlotId = id;
  slots.forEach((slot) => {
    slot.setActive(slot.id === id);
  });
}

export function AutoPlayVideo({
  src,
  poster,
  className = '',
  videoClassName = '',
  muted,
  onToggleMute,
  accent = 'blue',
  showDuration = true,
  loop = true,
  onClickVideo,
  onMetadataRatio,
  onRealView,
  videoStateRef,
}: {
  src: string;
  poster?: string;
  className?: string;
  videoClassName?: string;
  muted?: boolean;
  onToggleMute?: () => void;
  accent?: 'blue' | 'youtube' | 'white';
  showDuration?: boolean;
  loop?: boolean;
  onClickVideo?: () => void;
  onMetadataRatio?: (ratio: number) => void;
  onRealView?: () => void;
  videoStateRef?: React.MutableRefObject<{ currentTime: number; paused: boolean; muted: boolean }>;
}) {
  const containerRef = useRef<HTMLDivElement>(null);
  const videoRef = useRef<HTMLVideoElement>(null);
  const progressBarRef = useRef<HTMLDivElement>(null);
  const durationLabelRef = useRef<HTMLSpanElement>(null);
  const bufferTimerRef = useRef<number | null>(null);
  const lastSecRef = useRef(-1);
  const realViewFiredRef = useRef(false);
  const playedMsRef = useRef(0);
  const lastFrameTimeRef = useRef<number | null>(null);
  const onRealViewRef = useRef(onRealView);
  onRealViewRef.current = onRealView;
  const slotIdRef = useRef<number>(0);
  if (slotIdRef.current === 0) {
    slotIdRef.current = nextSlotId++;
  }

  const [resolvedSrc, setResolvedSrc] = useState<string>(() => getMemoryCachedUrl(src) || src);
  const [internalMuted, setInternalMuted] = useState(true);
  const [isCenterActive, setIsCenterActive] = useState(false);
  const [userPaused, setUserPaused] = useState(false);
  const [isPaused, setIsPaused] = useState(true);
  const [buffering, setBuffering] = useState(false);
  const [hasDuration, setHasDuration] = useState(false);

  const isControlledMute = typeof muted === 'boolean' && typeof onToggleMute === 'function';
  const effectiveMuted = isControlledMute ? muted : internalMuted;

  // Check persistent disk cache on mount (no network cost)
  useEffect(() => {
    let cancelled = false;
    const mem = getMemoryCachedUrl(src);
    if (mem) {
      setResolvedSrc(mem);
      return;
    }
    setResolvedSrc(src);
    getCachedMediaUrl(src).then((cached) => {
      if (cancelled || !cached) return;
      const v = videoRef.current;
      if (!v || v.currentTime < 0.25) {
        setResolvedSrc(cached);
      }
    });
    return () => {
      cancelled = true;
    };
  }, [src]);

  // Register with the global center-of-screen coordinator
  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;

    const unregister = registerVideoSlot({
      id: slotIdRef.current,
      getElement: () => containerRef.current,
      setActive: (active) => {
        setIsCenterActive(active);
        if (!active) {
          setUserPaused(false);
        }
      },
    });

    const observer = new IntersectionObserver(
      () => scheduleEvaluation(),
      { threshold: [0, 0.35, 0.6, 0.85, 1] }
    );
    observer.observe(el);

    return () => {
      observer.disconnect();
      unregister();
      if (bufferTimerRef.current) window.clearTimeout(bufferTimerRef.current);
    };
  }, []);

  // Sync muted flag onto video element
  useEffect(() => {
    const v = videoRef.current;
    if (v) v.muted = effectiveMuted;
  }, [effectiveMuted]);

  // Play ONLY when active (and warm disk cache so reopening / tapping into Watch is instant!)
  useEffect(() => {
    const v = videoRef.current;
    if (!v) return;
    let warmTimer: number | null = null;

    if (isCenterActive && !userPaused) {
      v.muted = effectiveMuted;
      const promise = v.play();
      if (promise && typeof promise.catch === 'function') {
        promise.catch(() => {
          if (!v.muted) {
            v.muted = true;
            if (isControlledMute) onToggleMute?.();
            else setInternalMuted(true);
            v.play().catch(() => setIsPaused(true));
          } else {
            setIsPaused(true);
          }
        });
      }
      // Cache active video into persistent Cache Storage after 900ms of playback
      warmTimer = window.setTimeout(() => {
        prefetchMediaToCache(src).catch(() => {});
      }, 900);
    } else {
      v.pause();
      setIsPaused(true);
      if (bufferTimerRef.current) window.clearTimeout(bufferTimerRef.current);
      setBuffering(false);
    }

    return () => {
      if (warmTimer) window.clearTimeout(warmTimer);
    };
  }, [isCenterActive, userPaused, src]);

  // Smooth 60fps GPU-composited progress bar loop (zero React re-renders!)
  useEffect(() => {
    if (!isCenterActive || isPaused) {
      lastFrameTimeRef.current = null;
      return;
    }
    let frame = 0;
    const tick = () => {
      const v = videoRef.current;
      if (v) {
        if (!v.paused && !v.ended && !realViewFiredRef.current) {
          const now = Date.now();
          if (lastFrameTimeRef.current !== null) {
            playedMsRef.current += Math.min(250, Math.max(0, now - lastFrameTimeRef.current));
          }
          lastFrameTimeRef.current = now;
          if (playedMsRef.current >= 2000) {
            realViewFiredRef.current = true;
            onRealViewRef.current?.();
          }
        } else {
          lastFrameTimeRef.current = null;
        }
        if (videoStateRef) {
          videoStateRef.current = {
            currentTime: v.currentTime || 0,
            paused: v.paused,
            muted: v.muted,
          };
        }
        if (v.duration > 0) {
          const ratio = Math.max(0, Math.min(1, v.currentTime / v.duration));
          if (progressBarRef.current) {
            progressBarRef.current.style.transform = `scaleX(${ratio})`;
          }
          const rem = Math.max(0, Math.floor(v.duration - v.currentTime));
          if (durationLabelRef.current && rem !== lastSecRef.current) {
            lastSecRef.current = rem;
            durationLabelRef.current.textContent = formatDuration(rem);
          }
        }
      }
      frame = window.requestAnimationFrame(tick);
    };
    frame = window.requestAnimationFrame(tick);
    return () => window.cancelAnimationFrame(frame);
  }, [isCenterActive, isPaused, videoStateRef]);

  const handleTogglePlay = (e: React.MouseEvent) => {
    e.stopPropagation();
    if (onClickVideo) {
      onClickVideo();
      return;
    }
    const v = videoRef.current;
    if (!v) return;
    if (v.paused) {
      setUserPaused(false);
      promoteVideoSlot(slotIdRef.current);
      v.play().catch(() => {});
      setIsPaused(false);
    } else {
      setUserPaused(true);
      v.pause();
      setIsPaused(true);
    }
  };

  const handleMuteClick = (e: React.MouseEvent) => {
    e.stopPropagation();
    if (isControlledMute) onToggleMute?.();
    else setInternalMuted((m) => !m);
  };

  const handleSeek = (e: React.MouseEvent<HTMLDivElement>) => {
    e.stopPropagation();
    const v = videoRef.current;
    if (!v || !v.duration) return;
    const rect = e.currentTarget.getBoundingClientRect();
    const ratio = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
    v.currentTime = ratio * v.duration;
    if (progressBarRef.current) {
      progressBarRef.current.style.transform = `scaleX(${ratio})`;
    }
  };

  const barColor =
    accent === 'youtube' ? 'bg-[#FF0033]' : accent === 'white' ? 'bg-white' : 'bg-[#0866FF]';

  return (
    <div
      ref={containerRef}
      onClick={handleTogglePlay}
      onPointerEnter={(e) => {
        if (e.pointerType === 'mouse') {
          setUserPaused(false);
          setHoveredVideoSlot(slotIdRef.current);
        }
      }}
      onPointerLeave={(e) => {
        if (e.pointerType === 'mouse' && hoveredSlotId === slotIdRef.current) {
          setHoveredVideoSlot(null);
        }
      }}
      className={cn(
        'group relative w-full cursor-pointer overflow-hidden bg-black select-none',
        className
      )}
    >
      <video
        ref={videoRef}
        src={resolvedSrc}
        poster={poster}
        loop={loop}
        playsInline
        muted={effectiveMuted}
        preload={isCenterActive ? 'auto' : 'metadata'}
        onWaiting={() => {
          if (bufferTimerRef.current) window.clearTimeout(bufferTimerRef.current);
          bufferTimerRef.current = window.setTimeout(() => setBuffering(true), 180);
        }}
        onPlaying={() => {
          if (bufferTimerRef.current) window.clearTimeout(bufferTimerRef.current);
          setBuffering(false);
          setIsPaused(false);
          if (videoStateRef && videoRef.current) {
            videoStateRef.current = {
              currentTime: videoRef.current.currentTime || 0,
              paused: false,
              muted: videoRef.current.muted,
            };
          }
        }}
        onPause={() => {
          setIsPaused(true);
          const v = videoRef.current;
          if (videoStateRef && v) {
            videoStateRef.current = {
              currentTime: v.currentTime || 0,
              paused: true,
              muted: v.muted,
            };
          }
          if (v && v.duration > 0 && durationLabelRef.current) {
            durationLabelRef.current.textContent = formatDuration(v.duration);
            lastSecRef.current = -1;
          }
        }}
        onCanPlay={() => {
          if (bufferTimerRef.current) window.clearTimeout(bufferTimerRef.current);
          setBuffering(false);
        }}
        onLoadedMetadata={(e) => {
          const v = e.currentTarget;
          if (v.duration > 0) {
            setHasDuration(true);
            if (durationLabelRef.current) {
              durationLabelRef.current.textContent = formatDuration(v.duration);
            }
          }
          if (onMetadataRatio && v.videoWidth && v.videoHeight) {
            onMetadataRatio(v.videoWidth / v.videoHeight);
          }
          scheduleEvaluation();
        }}
        className={cn(
          'block h-full w-full transform-gpu bg-black object-contain will-change-transform',
          videoClassName
        )}
      />

      {/* Debounced buffering spinner */}
      {buffering && isCenterActive && !isPaused && (
        <div className="pointer-events-none absolute inset-0 flex items-center justify-center bg-black/15">
          <Loader2 className="h-9 w-9 animate-spin text-white/90" />
        </div>
      )}

      {/* Bottom-right duration pill + mute/unmute toggle */}
      <div className="absolute bottom-2.5 right-2.5 z-10 flex items-center gap-1.5">
        {showDuration && (
          <span
            ref={durationLabelRef}
            className={cn(
              'rounded bg-black/75 px-1.5 py-0.5 text-[0.75rem] font-semibold font-mono-tabular text-white backdrop-blur-sm',
              !hasDuration && 'hidden'
            )}
          />
        )}
        <button
          type="button"
          onClick={handleMuteClick}
          aria-label={effectiveMuted ? 'Unmute video' : 'Mute video'}
          className="flex h-7 w-7 items-center justify-center rounded-full bg-black/70 text-white backdrop-blur-sm transition-transform hover:bg-black/85 active:scale-90"
        >
          {effectiveMuted ? <VolumeX className="h-3.5 w-3.5" /> : <Volume2 className="h-3.5 w-3.5" />}
        </button>
      </div>

      {/* 60fps GPU-composited progress scrubber */}
      <div
        role="slider"
        aria-label="Seek video"
        aria-valuemin={0}
        aria-valuemax={100}
        onClick={handleSeek}
        className="absolute inset-x-0 bottom-0 z-20 flex h-3.5 cursor-pointer items-end"
      >
        <div className="h-[3px] w-full overflow-hidden bg-white/30 transition-all group-hover:h-[5px]">
          <div
            ref={progressBarRef}
            className={cn('h-full w-full origin-left', barColor)}
            style={{ transform: 'scaleX(0)' }}
          />
        </div>
      </div>
    </div>
  );
}
