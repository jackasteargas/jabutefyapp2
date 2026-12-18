import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  Captions,
  Check,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Loader2,
  Maximize2,
  Minimize2,
  Pause,
  PictureInPicture2,
  Play,
  RotateCcw,
  RotateCw,
  Settings,
  SkipBack,
  SkipForward,
  Sliders,
  Sparkles,
  Volume1,
  Volume2,
  VolumeX,
  WifiOff,
  X,
} from 'lucide-react';
import {
  getCachedMediaUrl,
  getMemoryCachedUrl,
  prefetchMediaToCache,
} from '../../lib/mediaCache';
import {
  PLAYBACK_SPEEDS,
  getSupportedQualityOptions,
  loadVideoPrefs,
  resolveAutoQualityLabel,
  saveVideoPrefs,
  type PlaybackSpeed,
  type QualityOptionId,
  type VideoPlaybackPrefs,
} from '../../lib/videoPrefs';
import type { SubtitleTrackItem } from '../PostCard';
import { cn } from './Primitives';

export function formatVideoTime(sec: number): string {
  if (!Number.isFinite(sec) || sec < 0) return '0:00';
  const total = Math.floor(sec);
  const hrs = Math.floor(total / 3600);
  const mins = Math.floor((total % 3600) / 60);
  const rem = total % 60;
  if (hrs > 0) {
    return `${hrs}:${mins < 10 ? '0' : ''}${mins}:${rem < 10 ? '0' : ''}${rem}`;
  }
  return `${mins}:${rem < 10 ? '0' : ''}${rem}`;
}

type SettingsPanel = 'main' | 'quality' | 'speed' | 'subtitles';

export function SmoothVideoPlayer({
  src,
  poster,
  initialTime = 0,
  subtitles = [],
  nativeHeightHint = 0,
  isOfflineLocal = false,
  hasPrev = false,
  hasNext = false,
  isTransitioning = false,
  portraitFocus = false,
  playbackSnapshotRef,
  onPrev,
  onNext,
  onBack,
  onEnterPortraitFocus,
  onExitPortraitFocus,
  onTogglePortraitFocus,
  onMinimize,
  onEnded,
  onProgressTick,
  onAutoplayChange,
  onRealView,
  className = '',
}: {
  src: string;
  poster?: string;
  initialTime?: number;
  subtitles?: SubtitleTrackItem[];
  nativeHeightHint?: number;
  isOfflineLocal?: boolean;
  hasPrev?: boolean;
  hasNext?: boolean;
  isTransitioning?: boolean;
  portraitFocus?: boolean;
  playbackSnapshotRef?: React.MutableRefObject<{ currentTime: number; muted: boolean }>;
  onPrev?: () => void;
  onNext?: () => void;
  onBack?: () => void;
  onEnterPortraitFocus?: () => void;
  onExitPortraitFocus?: () => void;
  onTogglePortraitFocus?: () => void;
  onMinimize?: (snapshot: { currentTime: number; muted: boolean }) => void;
  onEnded?: (autoplayEnabled: boolean) => void;
  onProgressTick?: (currentTime: number, duration: number, completed?: boolean) => void;
  onAutoplayChange?: (enabled: boolean) => void;
  onRealView?: () => void;
  className?: string;
}) {
  const stageRef = useRef<HTMLDivElement>(null);
  const wrapperRef = useRef<HTMLDivElement>(null);
  const videoRef = useRef<HTMLVideoElement>(null);
  const ambientCanvasRef = useRef<HTMLCanvasElement>(null);
  const progressFillRef = useRef<HTMLDivElement>(null);
  const passiveProgressRef = useRef<HTMLDivElement>(null);
  const progressThumbRef = useRef<HTMLDivElement>(null);
  const bufferedFillRef = useRef<HTMLDivElement>(null);
  const currentTimeRef = useRef<HTMLSpanElement>(null);
  const totalTimeRef = useRef<HTMLSpanElement>(null);
  const scrubTrackRef = useRef<HTMLDivElement>(null);

  const hideTimerRef = useRef<number | null>(null);
  const bufferTimerRef = useRef<number | null>(null);
  const lastTapRef = useRef<{ time: number; side: 'left' | 'right' | 'center' }>({
    time: 0,
    side: 'center',
  });
  const tapTimerRef = useRef<number | null>(null);
  const lastTouchTimeRef = useRef(0);
  const lastGestureExitAtRef = useRef(0);
  const focusEnteredAtRef = useRef(0);
  const settingsOpenRef = useRef(false);
  const swipeStartRef = useRef<{ x: number; y: number; time: number } | null>(null);
  const verticalExitActiveRef = useRef(false);
  const wheelUpAccumRef = useRef(0);
  const wheelUpTimerRef = useRef<number | null>(null);
  const scrubbingRef = useRef(false);
  const lastRenderedSecRef = useRef(-1);
  const lastProgressReportRef = useRef(0);
  const realViewFiredRef = useRef(false);
  const playedMsRef = useRef(0);
  const lastTickMsRef = useRef<number | null>(null);

  const [prefs, setPrefs] = useState<VideoPlaybackPrefs>(() => loadVideoPrefs());
  const updatePrefs = useCallback(
    (patch: Partial<VideoPlaybackPrefs>) => {
      setPrefs((prev) => {
        const next = { ...prev, ...patch };
        saveVideoPrefs(next);
        if (typeof patch.autoplay === 'boolean') {
          onAutoplayChange?.(patch.autoplay);
        }
        return next;
      });
    },
    [onAutoplayChange]
  );

  // Instant 0ms start if already in RAM blob cache or already a blob: URL
  const [resolvedSrc, setResolvedSrc] = useState<string>(() => {
    if (src.startsWith('blob:')) return src;
    return getMemoryCachedUrl(src) || src;
  });
  const [isPlaying, setIsPlaying] = useState(false);
  const [buffering, setBuffering] = useState(false);
  const [playbackError, setPlaybackError] = useState<string | null>(null);
  const [controlsVisible, setControlsVisible] = useState(true);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [isPiP, setIsPiP] = useState(false);
  const [volumeOpen, setVolumeOpen] = useState(false);
  const [skipFeedback, setSkipFeedback] = useState<'back' | 'fwd' | null>(null);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [settingsPanel, setSettingsPanel] = useState<SettingsPanel>('main');
  const [nativeHeight, setNativeHeight] = useState<number>(nativeHeightHint || 0);
  const [activeCueText, setActiveCueText] = useState<string>('');
  const [qualityBadgeToast, setQualityBadgeToast] = useState<string | null>(null);

  const pipSupported =
    typeof document !== 'undefined' &&
    Boolean((document as any).pictureInPictureEnabled) &&
    typeof HTMLVideoElement !== 'undefined';

  // Resolve cached URL smoothly without resetting mid-playback
  useEffect(() => {
    let cancelled = false;
    setPlaybackError(null);
    setNativeHeight(nativeHeightHint || 0);

    if (src.startsWith('blob:')) {
      setResolvedSrc(src);
      return;
    }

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

    const warmTimer = window.setTimeout(() => {
      if (!cancelled) {
        prefetchMediaToCache(src).catch(() => {});
      }
    }, 800);

    return () => {
      cancelled = true;
      window.clearTimeout(warmTimer);
    };
  }, [src, nativeHeightHint]);

  settingsOpenRef.current = settingsOpen;

  const scheduleHideControls = useCallback((delayMs = 800) => {
    if (hideTimerRef.current) window.clearTimeout(hideTimerRef.current);
    hideTimerRef.current = window.setTimeout(() => {
      if (
        videoRef.current &&
        !videoRef.current.paused &&
        !scrubbingRef.current &&
        !settingsOpenRef.current
      ) {
        setControlsVisible(false);
        setVolumeOpen(false);
      }
    }, delayMs);
  }, []);

  const revealControls = useCallback(
    (delayMs = 950) => {
      setControlsVisible(true);
      scheduleHideControls(delayMs);
    },
    [scheduleHideControls]
  );

  useEffect(() => {
    if (!settingsOpen && videoRef.current && !videoRef.current.paused) {
      scheduleHideControls(450);
    }
  }, [settingsOpen, scheduleHideControls]);

  // Enter/exit upright distraction-free video-only mode smoothly without interrupting playback
  useEffect(() => {
    const stage = stageRef.current;
    if (stage) {
      stage.style.transform = '';
      stage.style.opacity = '';
      stage.style.transition = '';
    }
    verticalExitActiveRef.current = false;
    swipeStartRef.current = null;
    wheelUpAccumRef.current = 0;

    if (portraitFocus) {
      focusEnteredAtRef.current = Date.now();
      if (hideTimerRef.current) window.clearTimeout(hideTimerRef.current);
      setControlsVisible(false);
      setVolumeOpen(false);
    } else {
      setControlsVisible(true);
      if (videoRef.current && !videoRef.current.paused) {
        scheduleHideControls(650);
      }
    }
  }, [portraitFocus, scheduleHideControls]);

  useEffect(() => {
    if (!portraitFocus) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      if (settingsOpenRef.current) {
        setSettingsOpen(false);
        setSettingsPanel('main');
        return;
      }
      onExitPortraitFocus?.();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [portraitFocus, onExitPortraitFocus]);

  useEffect(() => {
    return () => {
      if (hideTimerRef.current) window.clearTimeout(hideTimerRef.current);
      if (bufferTimerRef.current) window.clearTimeout(bufferTimerRef.current);
      if (tapTimerRef.current) window.clearTimeout(tapTimerRef.current);
      if (wheelUpTimerRef.current) window.clearTimeout(wheelUpTimerRef.current);
    };
  }, []);

  // Sync volume, mute, playbackRate, and subtitle tracks on video element
  useEffect(() => {
    const v = videoRef.current;
    if (!v) return;
    v.volume = prefs.volume;
    v.muted = prefs.muted;
    v.playbackRate = prefs.speed;
  }, [prefs.volume, prefs.muted, prefs.speed, resolvedSrc]);

  // Autoplay when source changes (with graceful muted fallback if browser blocks audio)
  useEffect(() => {
    const v = videoRef.current;
    if (!v) return;
    lastRenderedSecRef.current = -1;
    v.playbackRate = prefs.speed;
    v.volume = prefs.volume;
    v.muted = prefs.muted;
    const p = v.play();
    if (p && typeof p.catch === 'function') {
      p.catch(() => {
        v.muted = true;
        updatePrefs({ muted: true });
        v.play().catch(() => {
          setIsPlaying(false);
          setControlsVisible(true);
        });
      });
    }
  }, [resolvedSrc]);

  // Ambient glow sampler when ambient mode is enabled (suppressed in pure black upright focus mode)
  useEffect(() => {
    if (!prefs.ambientMode || isFullscreen || portraitFocus) return;
    const timer = window.setInterval(() => {
      const v = videoRef.current;
      const c = ambientCanvasRef.current;
      if (!v || !c || v.readyState < 2 || v.paused) return;
      try {
        const ctx = c.getContext('2d');
        if (!ctx) return;
        ctx.drawImage(v, 0, 0, c.width, c.height);
      } catch {
        // Cross-origin frame safety fallback
      }
    }, 1100);
    return () => window.clearInterval(timer);
  }, [prefs.ambientMode, isFullscreen, portraitFocus]);

  // 60fps progress & buffered painting
  const paintProgress = useCallback((current: number, total: number) => {
    const ratio = total > 0 ? Math.max(0, Math.min(1, current / total)) : 0;
    if (progressFillRef.current) {
      progressFillRef.current.style.transform = `scaleX(${ratio})`;
    }
    if (passiveProgressRef.current) {
      passiveProgressRef.current.style.transform = `scaleX(${ratio})`;
    }
    if (progressThumbRef.current) {
      progressThumbRef.current.style.left = `${ratio * 100}%`;
    }
    const whole = Math.floor(current);
    if (whole !== lastRenderedSecRef.current || scrubbingRef.current) {
      lastRenderedSecRef.current = whole;
      if (currentTimeRef.current) currentTimeRef.current.textContent = formatVideoTime(current);
      if (totalTimeRef.current) totalTimeRef.current.textContent = formatVideoTime(total);
    }
  }, []);

  const paintBuffered = useCallback(() => {
    const v = videoRef.current;
    if (!v || !bufferedFillRef.current || !v.duration) return;
    let maxEnd = 0;
    for (let i = 0; i < v.buffered.length; i++) {
      const end = v.buffered.end(i);
      if (end > maxEnd) maxEnd = end;
    }
    const ratio = Math.max(0, Math.min(1, maxEnd / v.duration));
    bufferedFillRef.current.style.transform = `scaleX(${ratio})`;
  }, []);

  useEffect(() => {
    let raf = 0;
    const tick = () => {
      const v = videoRef.current;
      if (v) {
        if (playbackSnapshotRef) {
          playbackSnapshotRef.current = { currentTime: v.currentTime || 0, muted: v.muted };
        }
        if (!v.paused && !scrubbingRef.current && v.duration > 0) {
          paintProgress(v.currentTime, v.duration);
          paintBuffered();
          const now = Date.now();
          if (now - lastProgressReportRef.current >= 5000) {
            lastProgressReportRef.current = now;
            onProgressTick?.(v.currentTime, v.duration, false);
          }
        }
      }
      raf = window.requestAnimationFrame(tick);
    };
    if (isPlaying) {
      raf = window.requestAnimationFrame(tick);
    }
    return () => {
      if (raf) window.cancelAnimationFrame(raf);
    };
  }, [isPlaying, paintProgress, paintBuffered, playbackSnapshotRef, onProgressTick]);

  // Track fullscreen without forcing screen rotation
  useEffect(() => {
    const onFs = () => {
      setIsFullscreen(Boolean(document.fullscreenElement));
    };
    document.addEventListener('fullscreenchange', onFs);
    return () => document.removeEventListener('fullscreenchange', onFs);
  }, []);

  // Track Picture-in-Picture state
  useEffect(() => {
    const v = videoRef.current;
    if (!v) return;
    const onEnter = () => setIsPiP(true);
    const onLeave = () => setIsPiP(false);
    v.addEventListener('enterpictureinpicture', onEnter);
    v.addEventListener('leavepictureinpicture', onLeave);
    return () => {
      v.removeEventListener('enterpictureinpicture', onEnter);
      v.removeEventListener('leavepictureinpicture', onLeave);
    };
  }, [resolvedSrc]);

  // Sync active subtitle TextTrack cues
  const activeSubtitleLang = useMemo(() => {
    if (subtitles.length === 0) return '';
    if (prefs.subtitleLang && subtitles.some((s) => s.lang === prefs.subtitleLang)) {
      return prefs.subtitleLang;
    }
    return subtitles[0].lang;
  }, [subtitles, prefs.subtitleLang]);

  useEffect(() => {
    const v = videoRef.current;
    if (!v) return;
    const tracks = Array.from(v.textTracks || []);
    const cleanups: Array<() => void> = [];
    for (const track of tracks) {
      const isSelected = prefs.subtitlesEnabled && track.language === activeSubtitleLang;
      track.mode = isSelected ? 'hidden' : 'disabled';
      if (isSelected) {
        const updateCue = () => {
          const active = track.activeCues && track.activeCues[0];
          const text = active && 'text' in active ? String((active as VTTCue).text || '') : '';
          setActiveCueText(text);
        };
        updateCue();
        track.addEventListener('cuechange', updateCue);
        cleanups.push(() => track.removeEventListener('cuechange', updateCue));
      }
    }
    if (!prefs.subtitlesEnabled || subtitles.length === 0) {
      setActiveCueText('');
    }
    return () => {
      cleanups.forEach((fn) => fn());
    };
  }, [prefs.subtitlesEnabled, activeSubtitleLang, subtitles.length, resolvedSrc]);

  const supportedQualities = useMemo(
    () => getSupportedQualityOptions(nativeHeight),
    [nativeHeight]
  );

  const selectedQualityValid = useMemo(() => {
    if (prefs.preferredQuality === 'auto') return 'auto';
    if (supportedQualities.some((q) => q.id === prefs.preferredQuality)) {
      return prefs.preferredQuality;
    }
    // Fallback gracefully to highest supported quality if chosen tier exceeds video resolution
    const nonAuto = supportedQualities.filter((q) => q.id !== 'auto');
    return nonAuto.length > 0 ? nonAuto[nonAuto.length - 1].id : 'auto';
  }, [prefs.preferredQuality, supportedQualities]);

  const effectiveQualityLabel = useMemo(() => {
    if (selectedQualityValid !== 'auto') return selectedQualityValid;
    const conn = (navigator as any)?.connection as
      | { effectiveType?: string; downlink?: number }
      | undefined;
    const autoTier = resolveAutoQualityLabel(nativeHeight, conn?.effectiveType, conn?.downlink);
    return nativeHeight > 0 ? `Auto (${autoTier})` : 'Auto';
  }, [selectedQualityValid, nativeHeight]);

  const togglePlay = useCallback(() => {
    const v = videoRef.current;
    if (!v) return;
    if (v.paused) {
      v.play().catch(() => {});
      revealControls(420);
    } else {
      v.pause();
      setControlsVisible(true);
      if (hideTimerRef.current) window.clearTimeout(hideTimerRef.current);
    }
  }, [revealControls]);

  const toggleMute = (e: React.MouseEvent) => {
    e.stopPropagation();
    const v = videoRef.current;
    if (!v) return;
    const nextMuted = !v.muted;
    v.muted = nextMuted;
    updatePrefs({ muted: nextMuted });
    revealControls(520);
  };

  const handleVolumeChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    e.stopPropagation();
    const vol = Math.max(0, Math.min(1, Number(e.target.value)));
    if (videoRef.current) {
      videoRef.current.volume = vol;
      videoRef.current.muted = vol === 0;
    }
    updatePrefs({ volume: vol, muted: vol === 0 });
    revealControls(520);
  };

  const toggleFullscreen = (e: React.MouseEvent) => {
    e.stopPropagation();
    if (onTogglePortraitFocus) {
      onTogglePortraitFocus();
      return;
    }
    const el = wrapperRef.current;
    const v = videoRef.current as (HTMLVideoElement & { webkitEnterFullscreen?: () => void }) | null;
    if (!document.fullscreenElement) {
      if (el?.requestFullscreen) {
        el.requestFullscreen().catch(() => v?.webkitEnterFullscreen?.());
      } else {
        v?.webkitEnterFullscreen?.();
      }
    } else {
      document.exitFullscreen().catch(() => {});
    }
    revealControls(520);
  };

  const togglePiP = async (e?: React.MouseEvent) => {
    e?.stopPropagation();
    const v = videoRef.current as
      | (HTMLVideoElement & { requestPictureInPicture?: () => Promise<unknown> })
      | null;
    if (!v) return;
    try {
      if ((document as any).pictureInPictureElement) {
        await (document as any).exitPictureInPicture();
      } else if (v.requestPictureInPicture) {
        await v.requestPictureInPicture();
      }
    } catch {
      // Browser blocked PiP
    }
    revealControls(520);
  };

  const triggerSkip = (delta: number) => {
    const v = videoRef.current;
    if (!v || !v.duration) return;
    v.currentTime = Math.max(0, Math.min(v.duration, v.currentTime + delta));
    paintProgress(v.currentTime, v.duration);
    setSkipFeedback(delta < 0 ? 'back' : 'fwd');
    window.setTimeout(() => setSkipFeedback(null), 500);
    revealControls(650);
  };

  const handleSurfaceClick = (e: React.MouseEvent<HTMLDivElement>) => {
    if (Date.now() - lastGestureExitAtRef.current < 320) {
      return;
    }
    if (settingsOpen) {
      setSettingsOpen(false);
      setSettingsPanel('main');
      return;
    }
    const rect = e.currentTarget.getBoundingClientRect();
    const relX = (e.clientX - rect.left) / rect.width;
    const side: 'left' | 'right' | 'center' =
      relX < 0.3 ? 'left' : relX > 0.7 ? 'right' : 'center';
    const now = Date.now();

    const toggleVisibility = () => {
      setControlsVisible((vis) => {
        const next = !vis;
        if (hideTimerRef.current) window.clearTimeout(hideTimerRef.current);
        if (next) {
          scheduleHideControls(portraitFocus ? 2200 : 1200);
        } else {
          setVolumeOpen(false);
        }
        return next;
      });
    };

    if (side === 'center') {
      if (tapTimerRef.current) window.clearTimeout(tapTimerRef.current);
      lastTapRef.current = { time: 0, side: 'center' };
      toggleVisibility();
      return;
    }

    if (now - lastTapRef.current.time < 250 && lastTapRef.current.side === side) {
      if (tapTimerRef.current) window.clearTimeout(tapTimerRef.current);
      lastTapRef.current.time = 0;
      triggerSkip(side === 'left' ? -10 : 10);
      return;
    }

    lastTapRef.current = { time: now, side };
    if (tapTimerRef.current) window.clearTimeout(tapTimerRef.current);
    tapTimerRef.current = window.setTimeout(toggleVisibility, 210);
  };

  const resetStageDragStyle = (smoothSpringBack = false) => {
    const stage = stageRef.current;
    if (!stage) return;
    if (smoothSpringBack) {
      stage.style.transition = 'transform 200ms cubic-bezier(0.16, 1, 0.3, 1), opacity 200ms ease-out';
      stage.style.transform = 'translate3d(0, 0, 0)';
      stage.style.opacity = '1';
      window.setTimeout(() => {
        if (stageRef.current) {
          stageRef.current.style.transition = '';
          stageRef.current.style.transform = '';
          stageRef.current.style.opacity = '';
        }
      }, 210);
    } else {
      stage.style.transition = '';
      stage.style.transform = '';
      stage.style.opacity = '';
    }
  };

  // Player-surface gestures like YouTube mobile:
  // - Normal 16:9 player: swipe up on video to enter upright fullscreen; swipe left/right for Prev/Next
  // - Fullscreen upright player: swipe down or up to smoothly exit back to watch page
  const handleTouchStart = (e: React.TouchEvent<HTMLDivElement>) => {
    lastTouchTimeRef.current = Date.now();
    verticalExitActiveRef.current = false;
    if (e.touches.length !== 1 || scrubbingRef.current || settingsOpen) {
      swipeStartRef.current = null;
      return;
    }
    swipeStartRef.current = {
      x: e.touches[0].clientX,
      y: e.touches[0].clientY,
      time: Date.now(),
    };
  };

  const handleTouchMove = (e: React.TouchEvent<HTMLDivElement>) => {
    if (!portraitFocus || !swipeStartRef.current || e.touches.length !== 1 || scrubbingRef.current || settingsOpen) {
      return;
    }
    const dx = e.touches[0].clientX - swipeStartRef.current.x;
    const dy = e.touches[0].clientY - swipeStartRef.current.y;

    if (!verticalExitActiveRef.current && Math.abs(dy) > 10 && Math.abs(dy) > Math.abs(dx) * 1.15) {
      verticalExitActiveRef.current = true;
    }

    if (verticalExitActiveRef.current) {
      if (e.cancelable) e.preventDefault();
      const stage = stageRef.current;
      if (stage) {
        const clamped = Math.max(-140, Math.min(140, dy * 0.55));
        stage.style.transition = 'none';
        stage.style.transform = `translate3d(0, ${clamped}px, 0)`;
        stage.style.opacity = String(Math.max(0.65, 1 - Math.abs(clamped) / 380));
      }
    }
  };

  const handleTouchEnd = (e: React.TouchEvent<HTMLDivElement>) => {
    lastTouchTimeRef.current = Date.now();
    const start = swipeStartRef.current;
    const wasVerticalExit = verticalExitActiveRef.current;
    swipeStartRef.current = null;
    verticalExitActiveRef.current = false;

    if (!start || e.changedTouches.length !== 1 || scrubbingRef.current) {
      resetStageDragStyle(wasVerticalExit);
      return;
    }
    const dx = e.changedTouches[0].clientX - start.x;
    const dy = e.changedTouches[0].clientY - start.y;
    const elapsed = Date.now() - start.time;
    const isVertical = Math.abs(dy) > Math.abs(dx) * 1.25;

    if (portraitFocus && onExitPortraitFocus && (wasVerticalExit || isVertical)) {
      if (Math.abs(dy) >= 52 || (Math.abs(dy) >= 32 && elapsed < 260)) {
        lastGestureExitAtRef.current = Date.now();
        onExitPortraitFocus();
        return;
      }
      resetStageDragStyle(true);
      return;
    }

    resetStageDragStyle(wasVerticalExit);

    // Swipe up directly on 16:9 video player box -> enter upright YouTube-style fullscreen
    if (!portraitFocus && onEnterPortraitFocus && isVertical && dy <= -44) {
      lastGestureExitAtRef.current = Date.now();
      onEnterPortraitFocus();
      return;
    }

    if (Math.abs(dx) < 76 || Math.abs(dx) < Math.abs(dy) * 1.85) return;
    if (dx < 0 && hasNext && onNext) {
      onNext();
    } else if (dx > 0 && hasPrev && onPrev) {
      onPrev();
    }
  };

  const handleTouchCancel = () => {
    const wasVertical = verticalExitActiveRef.current;
    swipeStartRef.current = null;
    verticalExitActiveRef.current = false;
    resetStageDragStyle(wasVertical);
  };

  const handleFocusWheel = (e: React.WheelEvent<HTMLDivElement>) => {
    if (!portraitFocus || settingsOpen || !onExitPortraitFocus) return;
    if (e.deltaY >= -8) {
      if (e.deltaY > 8) wheelUpAccumRef.current = 0;
      return;
    }
    wheelUpAccumRef.current += Math.abs(e.deltaY);
    if (wheelUpTimerRef.current) window.clearTimeout(wheelUpTimerRef.current);
    wheelUpTimerRef.current = window.setTimeout(() => {
      wheelUpAccumRef.current = 0;
    }, 240);

    if (wheelUpAccumRef.current >= 48) {
      wheelUpAccumRef.current = 0;
      onExitPortraitFocus();
    }
  };

  // Smooth pointer-captured dragging scrub bar
  const seekFromClientX = (clientX: number) => {
    const track = scrubTrackRef.current;
    const v = videoRef.current;
    if (!track || !v || !v.duration) return;
    const rect = track.getBoundingClientRect();
    const ratio = Math.max(0, Math.min(1, (clientX - rect.left) / rect.width));
    const target = ratio * v.duration;
    v.currentTime = target;
    paintProgress(target, v.duration);
  };

  const handleScrubDown = (e: React.PointerEvent<HTMLDivElement>) => {
    e.stopPropagation();
    scrubbingRef.current = true;
    e.currentTarget.setPointerCapture(e.pointerId);
    setControlsVisible(true);
    if (hideTimerRef.current) window.clearTimeout(hideTimerRef.current);
    seekFromClientX(e.clientX);
  };

  const handleScrubMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!scrubbingRef.current) return;
    e.stopPropagation();
    seekFromClientX(e.clientX);
  };

  const handleScrubUp = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!scrubbingRef.current) return;
    e.stopPropagation();
    scrubbingRef.current = false;
    try {
      e.currentTarget.releasePointerCapture(e.pointerId);
    } catch {
      // Ignore if pointer already released
    }
    if (videoRef.current && videoRef.current.duration) {
      onProgressTick?.(videoRef.current.currentTime, videoRef.current.duration, false);
    }
    scheduleHideControls(500);
  };

  const handleRetryStream = (e: React.MouseEvent) => {
    e.stopPropagation();
    const v = videoRef.current;
    const resumeTime = v?.currentTime || initialTime || 0;
    setPlaybackError(null);
    setBuffering(true);
    if (v) {
      v.load();
      v.addEventListener(
        'loadedmetadata',
        () => {
          if (resumeTime > 0 && v.duration > resumeTime) {
            v.currentTime = resumeTime;
          }
          v.play().catch(() => {});
        },
        { once: true }
      );
    }
  };

  const selectQuality = (qId: QualityOptionId) => {
    const v = videoRef.current;
    const prevTime = v?.currentTime || 0;
    const wasPlaying = v ? !v.paused : false;
    updatePrefs({ preferredQuality: qId });
    // Keep playback smooth at exact timestamp without resetting
    if (v && Math.abs(v.currentTime - prevTime) > 0.2) {
      v.currentTime = prevTime;
    }
    if (wasPlaying && v?.paused) {
      v.play().catch(() => {});
    }
    setQualityBadgeToast(qId === 'auto' ? effectiveQualityLabel : qId);
    window.setTimeout(() => setQualityBadgeToast(null), 1600);
    setSettingsOpen(false);
    setSettingsPanel('main');
  };

  return (
    <div
      ref={stageRef}
      onWheel={handleFocusWheel}
      className={cn(
        portraitFocus
          ? 'fixed inset-0 z-50 flex h-[100dvh] w-full flex-col items-center justify-center bg-black pt-[env(safe-area-inset-top,0px)] pb-[env(safe-area-inset-bottom,0px)] md:pt-0 md:pb-0 touch-none select-none transition-[opacity,transform] duration-200 ease-out motion-reduce:transition-none'
          : 'relative h-full w-full bg-black',
        className
      )}
    >
      {/* Ambient Mode subtle color glow behind 16:9 frame */}
      {prefs.ambientMode && !isFullscreen && !portraitFocus && (
        <div
          aria-hidden="true"
          className="pointer-events-none absolute -inset-x-4 -bottom-7 top-2 z-0 overflow-hidden opacity-45 blur-3xl transition-opacity duration-500"
        >
          <canvas
            ref={ambientCanvasRef}
            width={32}
            height={18}
            className="h-full w-full scale-110 object-cover"
          />
        </div>
      )}

      <div
        ref={wrapperRef}
        onClick={handleSurfaceClick}
        onTouchStart={handleTouchStart}
        onTouchMove={handleTouchMove}
        onTouchEnd={handleTouchEnd}
        onTouchCancel={handleTouchCancel}
        onPointerMove={(e) => {
          if (
            e.pointerType === 'mouse' &&
            Date.now() - lastTouchTimeRef.current > 600 &&
            (!portraitFocus || Date.now() - focusEnteredAtRef.current > 550)
          ) {
            revealControls(portraitFocus ? 2000 : 1200);
          }
        }}
        className={
          portraitFocus
            ? 'group relative z-10 flex h-full w-full items-center justify-center overflow-hidden bg-black select-none touch-none'
            : 'group relative z-10 flex h-full w-full items-center justify-center overflow-hidden bg-black select-none touch-manipulation'
        }
      >
        <video
          ref={videoRef}
          src={resolvedSrc}
          poster={poster}
          playsInline
          preload="auto"
          crossOrigin={
            resolvedSrc.startsWith('/') ||
            (typeof window !== 'undefined' && resolvedSrc.startsWith(window.location.origin))
              ? 'anonymous'
              : undefined
          }
          onPlay={() => {
            setIsPlaying(true);
            setPlaybackError(null);
            lastTickMsRef.current = Date.now();
            scheduleHideControls(450);
          }}
          onPlaying={() => {
            if (bufferTimerRef.current) window.clearTimeout(bufferTimerRef.current);
            setBuffering(false);
            setPlaybackError(null);
            setIsPlaying(true);
            lastTickMsRef.current = Date.now();
            scheduleHideControls(450);
          }}
          onTimeUpdate={() => {
            const v = videoRef.current;
            if (!v || v.paused || v.ended || realViewFiredRef.current) return;
            const now = Date.now();
            if (lastTickMsRef.current !== null) {
              const delta = Math.min(1000, Math.max(0, now - lastTickMsRef.current));
              playedMsRef.current += delta;
            }
            lastTickMsRef.current = now;
            if (playedMsRef.current >= 2000) {
              realViewFiredRef.current = true;
              onRealView?.();
            }
          }}
          onPause={() => {
            lastTickMsRef.current = null;
            setIsPlaying(false);
            setControlsVisible(true);
            if (hideTimerRef.current) window.clearTimeout(hideTimerRef.current);
            if (videoRef.current) {
              if (playbackSnapshotRef) {
                playbackSnapshotRef.current = {
                  currentTime: videoRef.current.currentTime || 0,
                  muted: videoRef.current.muted,
                };
              }
              if (videoRef.current.duration > 0) {
                onProgressTick?.(videoRef.current.currentTime, videoRef.current.duration, false);
              }
            }
          }}
          onWaiting={() => {
            if (bufferTimerRef.current) window.clearTimeout(bufferTimerRef.current);
            bufferTimerRef.current = window.setTimeout(() => setBuffering(true), 180);
          }}
          onStalled={() => {
            if (bufferTimerRef.current) window.clearTimeout(bufferTimerRef.current);
            bufferTimerRef.current = window.setTimeout(() => setBuffering(true), 250);
          }}
          onCanPlay={() => {
            if (bufferTimerRef.current) window.clearTimeout(bufferTimerRef.current);
            setBuffering(false);
            paintBuffered();
          }}
          onError={() => {
            setBuffering(false);
            setIsPlaying(false);
            setPlaybackError('Network interrupted while loading video');
          }}
          onProgress={paintBuffered}
          onLoadedMetadata={(e) => {
            const v = e.currentTarget;
            if (v.videoHeight > 0) {
              setNativeHeight(v.videoHeight);
            }
            if (initialTime > 0 && v.duration > 0 && initialTime < v.duration - 1) {
              v.currentTime = initialTime;
            }
            paintProgress(v.currentTime || 0, v.duration || 0);
            paintBuffered();
          }}
          onEnded={() => {
            setIsPlaying(false);
            setControlsVisible(true);
            if (videoRef.current && videoRef.current.duration > 0) {
              onProgressTick?.(videoRef.current.duration, videoRef.current.duration, true);
            }
            onEnded?.(prefs.autoplay);
          }}
          className="h-full w-full transform-gpu bg-black object-contain will-change-transform"
        >
          {subtitles.map((track) => (
            <track
              key={`${track.lang}-${track.url}`}
              kind="subtitles"
              srcLang={track.lang}
              label={track.label}
              src={track.url}
              default={track.lang === activeSubtitleLang}
            />
          ))}
        </video>

        {/* Active WebVTT Caption Overlay */}
        {prefs.subtitlesEnabled && activeCueText && (
          <div className="pointer-events-none absolute inset-x-4 bottom-14 z-20 flex justify-center text-center">
            <span className="max-w-[90%] rounded-md bg-black/78 px-2.5 py-1 text-[0.8125rem] font-medium leading-snug text-white shadow backdrop-blur-xs sm:text-[0.9375rem]">
              {activeCueText}
            </span>
          </div>
        )}

        {/* Double-tap skip indicators */}
        {skipFeedback === 'back' && (
          <div className="pointer-events-none absolute inset-y-0 left-0 flex w-1/3 items-center justify-center bg-white/10 backdrop-blur-[1px]">
            <div className="flex flex-col items-center text-white">
              <RotateCcw className="h-7 w-7" />
              <span className="mt-1 text-xs font-bold">-10s</span>
            </div>
          </div>
        )}
        {skipFeedback === 'fwd' && (
          <div className="pointer-events-none absolute inset-y-0 right-0 flex w-1/3 items-center justify-center bg-white/10 backdrop-blur-[1px]">
            <div className="flex flex-col items-center text-white">
              <RotateCw className="h-7 w-7" />
              <span className="mt-1 text-xs font-bold">+10s</span>
            </div>
          </div>
        )}

        {/* Quality Switch Confirmation Pill */}
        {qualityBadgeToast && (
          <div className="pointer-events-none absolute left-1/2 top-3 z-30 -translate-x-1/2 rounded-full bg-black/75 px-3 py-1 text-[0.75rem] font-semibold text-white backdrop-blur-sm">
            Quality: {qualityBadgeToast}
          </div>
        )}

        {/* Network Error Recovery Banner */}
        {playbackError && (
          <div className="absolute inset-0 z-30 flex flex-col items-center justify-center gap-2 bg-black/75 px-4 text-center text-white">
            <p className="text-[0.8125rem] font-medium text-white/90">{playbackError}</p>
            <button
              type="button"
              onClick={handleRetryStream}
              className="rounded-full bg-[#FF0033] px-4 py-1.5 text-[0.8125rem] font-bold text-white shadow hover:bg-[#E0002D]"
            >
              Tap to retry
            </button>
          </div>
        )}

        {/* Debounced buffering / transition spinner */}
        {(buffering || isTransitioning) && !playbackError && (
          <div className="pointer-events-none absolute inset-0 z-20 flex items-center justify-center bg-black/25">
            <Loader2 className="h-10 w-10 animate-spin text-white drop-shadow" />
          </div>
        )}

        {/* Controls Overlay (fades in on tap and fades out ASAP like YouTube) */}
        <div
          className={`absolute inset-0 z-20 flex flex-col justify-between bg-gradient-to-t from-black/80 via-transparent to-black/45 transition-opacity duration-150 ease-out ${
            controlsVisible || settingsOpen
              ? 'opacity-100'
              : 'opacity-0 pointer-events-none'
          }`}
        >
          {/* Top Bar: Exit Focus / Back, Minimize, Offline badge, Captions, Settings */}
          <div
            onClick={(e) => e.stopPropagation()}
            className={
              portraitFocus
                ? 'flex items-center justify-between px-3.5 pt-3'
                : 'flex items-center justify-between px-2.5 pt-2'
            }
          >
            <div className="flex items-center gap-1.5">
              {portraitFocus && onExitPortraitFocus ? (
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    onExitPortraitFocus();
                  }}
                  aria-label="Exit full video view"
                  title="Return to video details"
                  className="flex h-11 w-11 items-center justify-center rounded-full bg-black/55 text-white backdrop-blur-sm transition-colors hover:bg-black/75 active:scale-95"
                >
                  <X className="h-5 w-5 stroke-[2.2]" />
                </button>
              ) : (
                <>
                  {onBack && (
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        onBack();
                      }}
                      aria-label="Back to Videos"
                      className="flex h-7 w-7 items-center justify-center rounded-full bg-black/50 text-white backdrop-blur-sm hover:bg-black/75"
                    >
                      <ArrowLeft className="h-3.5 w-3.5" />
                    </button>
                  )}
                  {onMinimize && (
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        onMinimize({
                          currentTime: videoRef.current?.currentTime || 0,
                          muted: videoRef.current?.muted ?? prefs.muted,
                        });
                      }}
                      aria-label="Minimize to mini-player"
                      title="Minimize to mini-player"
                      className="flex h-7 w-7 items-center justify-center rounded-full bg-black/50 text-white backdrop-blur-sm hover:bg-black/75"
                    >
                      <ChevronDown className="h-3.5 w-3.5" />
                    </button>
                  )}
                </>
              )}
              {isOfflineLocal && (
                <span className="inline-flex items-center gap-1 rounded-full bg-[#31A24C]/90 px-2 py-0.5 text-[0.6875rem] font-bold text-white shadow">
                  <WifiOff className="h-2.5 w-2.5" />
                  <span>Offline</span>
                </span>
              )}
            </div>

            <div className="flex items-center gap-1.5">
              {/* Captions / Subtitles toggle */}
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  updatePrefs({ subtitlesEnabled: !prefs.subtitlesEnabled });
                  revealControls(520);
                }}
                aria-label={prefs.subtitlesEnabled ? 'Disable subtitles' : 'Enable subtitles'}
                title={
                  subtitles.length === 0
                    ? 'Subtitles (none uploaded)'
                    : prefs.subtitlesEnabled
                      ? 'Subtitles on'
                      : 'Subtitles off'
                }
                className={`flex h-7 w-7 items-center justify-center rounded-full transition-colors ${
                  prefs.subtitlesEnabled
                    ? 'bg-white text-[#0F0F0F]'
                    : 'bg-black/45 text-white hover:bg-black/70'
                }`}
              >
                <Captions className="h-3.5 w-3.5" />
              </button>

              {/* Settings gear button */}
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  setSettingsPanel('main');
                  setSettingsOpen((v) => !v);
                  setControlsVisible(true);
                }}
                aria-label="Video settings"
                title="Playback settings"
                className="flex h-7 w-7 items-center justify-center rounded-full bg-black/45 text-white backdrop-blur-sm transition-transform hover:bg-black/75"
              >
                <Settings
                  className={cn('h-3.5 w-3.5 transition-transform', settingsOpen && 'rotate-45')}
                />
              </button>
            </div>
          </div>

          {/* Center Transport Row: Prev · Play/Pause · Next */}
          <div className="flex items-center justify-center gap-4 sm:gap-6">
            <button
              type="button"
              disabled={!hasPrev || isTransitioning}
              onClick={(e) => {
                e.stopPropagation();
                onPrev?.();
              }}
              aria-label="Previous video"
              title="Previous video"
              className="flex h-8 w-8 items-center justify-center rounded-full bg-black/45 text-white backdrop-blur-sm transition-all hover:bg-black/70 active:scale-90 disabled:opacity-30 disabled:pointer-events-none"
            >
              <SkipBack className="h-3.5 w-3.5 fill-white" />
            </button>

            {!buffering && !isTransitioning && !playbackError ? (
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  togglePlay();
                }}
                aria-label={isPlaying ? 'Pause video' : 'Play video'}
                className="flex h-10 w-10 items-center justify-center rounded-full bg-black/55 text-white backdrop-blur-sm transition-transform hover:bg-black/75 active:scale-90"
              >
                {isPlaying ? (
                  <Pause className="h-4.5 w-4.5 fill-white" />
                ) : (
                  <Play className="ml-0.5 h-4.5 w-4.5 fill-white" />
                )}
              </button>
            ) : (
              <div className="h-10 w-10" />
            )}

            <button
              type="button"
              disabled={!hasNext || isTransitioning}
              onClick={(e) => {
                e.stopPropagation();
                onNext?.();
              }}
              aria-label="Next video"
              title="Next video"
              className="flex h-8 w-8 items-center justify-center rounded-full bg-black/45 text-white backdrop-blur-sm transition-all hover:bg-black/70 active:scale-90 disabled:opacity-30 disabled:pointer-events-none"
            >
              <SkipForward className="h-3.5 w-3.5 fill-white" />
            </button>
          </div>

          {/* Bottom Time + Volume + Speed/Quality Badges + PiP + Fullscreen + 60fps Scrub Bar */}
          <div
            onClick={(e) => e.stopPropagation()}
            className={
              portraitFocus
                ? 'px-3.5 pb-[max(0.75rem,env(safe-area-inset-bottom))]'
                : 'px-3 pb-1.5'
            }
          >
            <div className="-mb-0.5 flex items-center justify-between text-white">
              <div className="flex items-center gap-1 text-[0.6875rem] font-semibold leading-none font-mono-tabular drop-shadow">
                <span ref={currentTimeRef}>0:00</span>
                <span className="text-white/60">/</span>
                <span ref={totalTimeRef} className="text-white/85">
                  0:00
                </span>
              </div>

              <div className="flex items-center gap-0.5">
                {/* Volume & Mute with inline slider */}
                <div
                  className="flex items-center gap-1 rounded-full bg-black/40 px-0.5 py-0.5 backdrop-blur-xs"
                  onClick={(e) => e.stopPropagation()}
                >
                  <button
                    type="button"
                    onClick={toggleMute}
                    onMouseEnter={() => setVolumeOpen(true)}
                    aria-label={prefs.muted ? 'Unmute video' : 'Mute video'}
                    className="flex h-6 w-6 items-center justify-center rounded-full hover:bg-white/15"
                  >
                    {prefs.muted || prefs.volume === 0 ? (
                      <VolumeX className="h-3.5 w-3.5" />
                    ) : prefs.volume < 0.5 ? (
                      <Volume1 className="h-3.5 w-3.5" />
                    ) : (
                      <Volume2 className="h-3.5 w-3.5" />
                    )}
                  </button>
                  {volumeOpen && (
                    <input
                      type="range"
                      min={0}
                      max={1}
                      step={0.05}
                      value={prefs.muted ? 0 : prefs.volume}
                      onChange={handleVolumeChange}
                      aria-label="Volume"
                      className="mr-1.5 h-1 w-14 cursor-pointer accent-white"
                    />
                  )}
                </div>

                {/* Quick Speed pill */}
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    setSettingsPanel('speed');
                    setSettingsOpen(true);
                  }}
                  aria-label="Playback speed"
                  className="rounded-full bg-black/45 px-1.5 py-0.5 text-[0.6875rem] font-bold font-mono-tabular text-white backdrop-blur-xs hover:bg-black/70"
                >
                  {prefs.speed}x
                </button>

                {/* Quick Quality badge */}
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    setSettingsPanel('quality');
                    setSettingsOpen(true);
                  }}
                  aria-label="Video quality"
                  className="hidden rounded-full bg-black/45 px-1.5 py-0.5 text-[0.6875rem] font-semibold text-white backdrop-blur-xs hover:bg-black/70 sm:inline-flex"
                >
                  {selectedQualityValid === 'auto' ? 'Auto' : selectedQualityValid}
                </button>

                {/* Picture-in-Picture */}
                {pipSupported && (
                  <button
                    type="button"
                    onClick={togglePiP}
                    aria-label={isPiP ? 'Exit Picture-in-Picture' : 'Picture-in-Picture'}
                    title="Picture-in-Picture"
                    className="flex h-6 w-6 items-center justify-center rounded-full hover:bg-white/15"
                  >
                    <PictureInPicture2 className="h-3.5 w-3.5" />
                  </button>
                )}

                {/* Fullscreen (upright YouTube-mobile player without screen rotation) */}
                <button
                  type="button"
                  onClick={toggleFullscreen}
                  aria-label={portraitFocus || isFullscreen ? 'Exit fullscreen' : 'Fullscreen'}
                  className="flex h-6 w-6 items-center justify-center rounded-full hover:bg-white/15"
                >
                  {portraitFocus || isFullscreen ? (
                    <Minimize2 className="h-3.5 w-3.5" />
                  ) : (
                    <Maximize2 className="h-3.5 w-3.5" />
                  )}
                </button>
              </div>
            </div>

            {/* Interactive Drag-to-Scrub Progress Bar hugging time counter */}
            <div
              ref={scrubTrackRef}
              onPointerDown={handleScrubDown}
              onPointerMove={handleScrubMove}
              onPointerUp={handleScrubUp}
              onPointerCancel={handleScrubUp}
              onClick={(e) => e.stopPropagation()}
              className="relative flex h-3 cursor-pointer items-end pb-0.5 touch-none"
            >
              <div className="relative h-[3px] w-full overflow-hidden rounded-full bg-white/30">
                <div
                  ref={bufferedFillRef}
                  className="absolute inset-0 origin-left bg-white/45"
                  style={{ transform: 'scaleX(0)' }}
                />
                <div
                  ref={progressFillRef}
                  className="absolute inset-0 origin-left bg-[#FF0033]"
                  style={{ transform: 'scaleX(0)' }}
                />
              </div>
              <div
                ref={progressThumbRef}
                className="pointer-events-none absolute bottom-[2.5px] h-2.5 w-2.5 -translate-x-1/2 translate-y-1/2 rounded-full bg-[#FF0033] shadow"
                style={{ left: '0%' }}
              />
            </div>
          </div>
        </div>

        {/* Ultra-slim 60fps passive progress line when controls are auto-hidden (disabled in video-only focus mode) */}
        <div
          className={`pointer-events-none absolute inset-x-0 bottom-0 z-10 h-[2.5px] bg-white/20 transition-opacity duration-200 ${
            !portraitFocus && !controlsVisible && isPlaying ? 'opacity-100' : 'opacity-0'
          }`}
        >
          <div
            ref={passiveProgressRef}
            className="h-full w-full origin-left bg-[#FF0033]"
            style={{ transform: 'scaleX(0)' }}
          />
        </div>
      </div>

      {/* Modern Settings Bottom Sheet (Mobile) / Popover (Desktop) */}
      {settingsOpen && (
        <div
          className="fixed inset-0 z-50 flex items-end justify-center bg-black/55 sm:items-center sm:p-4"
          onClick={(e) => {
            e.stopPropagation();
            if (e.target === e.currentTarget) {
              setSettingsOpen(false);
              setSettingsPanel('main');
            }
          }}
        >
          <div
            role="dialog"
            aria-label="Playback settings"
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-md overflow-hidden rounded-t-3xl bg-[#18191A] text-white shadow-2xl sm:rounded-2xl"
          >
            {/* Header */}
            <div className="flex items-center justify-between border-b border-white/10 px-4 py-3">
              {settingsPanel === 'main' ? (
                <div className="flex items-center gap-2 text-[0.9375rem] font-bold">
                  <Sliders className="h-4 w-4 text-white/80" />
                  <span>Playback settings</span>
                </div>
              ) : (
                <button
                  type="button"
                  onClick={() => setSettingsPanel('main')}
                  className="flex items-center gap-1.5 text-[0.875rem] font-bold text-white hover:text-white/80"
                >
                  <ChevronLeft className="h-4 w-4" />
                  <span>
                    {settingsPanel === 'quality'
                      ? 'Video quality'
                      : settingsPanel === 'speed'
                        ? 'Playback speed'
                        : 'Subtitles & captions'}
                  </span>
                </button>
              )}
              <button
                type="button"
                onClick={() => {
                  setSettingsOpen(false);
                  setSettingsPanel('main');
                }}
                aria-label="Close settings"
                className="flex h-8 w-8 items-center justify-center rounded-full bg-white/10 hover:bg-white/20"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="max-h-[65dvh] overflow-y-auto p-2">
              {settingsPanel === 'main' && (
                <div className="space-y-1">
                  <button
                    type="button"
                    onClick={() => setSettingsPanel('quality')}
                    className="flex w-full items-center justify-between rounded-xl px-3.5 py-3 text-left hover:bg-white/8"
                  >
                    <span className="text-[0.875rem] font-semibold">Quality</span>
                    <span className="flex items-center gap-1 text-[0.8125rem] text-white/70">
                      <span>{effectiveQualityLabel}</span>
                      <ChevronRight className="h-4 w-4" />
                    </span>
                  </button>

                  <button
                    type="button"
                    onClick={() => setSettingsPanel('speed')}
                    className="flex w-full items-center justify-between rounded-xl px-3.5 py-3 text-left hover:bg-white/8"
                  >
                    <span className="text-[0.875rem] font-semibold">Playback speed</span>
                    <span className="flex items-center gap-1 text-[0.8125rem] text-white/70">
                      <span>{prefs.speed === 1 ? 'Normal (1x)' : `${prefs.speed}x`}</span>
                      <ChevronRight className="h-4 w-4" />
                    </span>
                  </button>

                  <button
                    type="button"
                    onClick={() => setSettingsPanel('subtitles')}
                    className="flex w-full items-center justify-between rounded-xl px-3.5 py-3 text-left hover:bg-white/8"
                  >
                    <span className="text-[0.875rem] font-semibold">Subtitles</span>
                    <span className="flex items-center gap-1 text-[0.8125rem] text-white/70">
                      <span>
                        {subtitles.length === 0
                          ? 'Unavailable'
                          : prefs.subtitlesEnabled
                            ? subtitles.find((s) => s.lang === activeSubtitleLang)?.label || 'On'
                            : 'Off'}
                      </span>
                      <ChevronRight className="h-4 w-4" />
                    </span>
                  </button>

                  <button
                    type="button"
                    onClick={() => updatePrefs({ autoplay: !prefs.autoplay })}
                    className="flex w-full items-center justify-between rounded-xl px-3.5 py-3 text-left hover:bg-white/8"
                  >
                    <div>
                      <p className="text-[0.875rem] font-semibold">Autoplay next video</p>
                      <p className="text-[0.75rem] text-white/55">
                        Automatically play the next queued video
                      </p>
                    </div>
                    <span
                      className={`flex h-5 w-9 items-center rounded-full p-0.5 transition-colors ${
                        prefs.autoplay ? 'bg-[#0866FF]' : 'bg-white/25'
                      }`}
                    >
                      <span
                        className={`h-4 w-4 rounded-full bg-white transition-transform ${
                          prefs.autoplay ? 'translate-x-4' : 'translate-x-0'
                        }`}
                      />
                    </span>
                  </button>

                  <button
                    type="button"
                    onClick={() => updatePrefs({ ambientMode: !prefs.ambientMode })}
                    className="flex w-full items-center justify-between rounded-xl px-3.5 py-3 text-left hover:bg-white/8"
                  >
                    <div className="flex items-center gap-2.5">
                      <Sparkles className="h-4 w-4 text-white/70" />
                      <div>
                        <p className="text-[0.875rem] font-semibold">Ambient mode</p>
                        <p className="text-[0.75rem] text-white/55">
                          Softly blends video colors behind the player
                        </p>
                      </div>
                    </div>
                    <span
                      className={`flex h-5 w-9 items-center rounded-full p-0.5 transition-colors ${
                        prefs.ambientMode ? 'bg-[#0866FF]' : 'bg-white/25'
                      }`}
                    >
                      <span
                        className={`h-4 w-4 rounded-full bg-white transition-transform ${
                          prefs.ambientMode ? 'translate-x-4' : 'translate-x-0'
                        }`}
                      />
                    </span>
                  </button>

                  {pipSupported && (
                    <button
                      type="button"
                      onClick={() => {
                        setSettingsOpen(false);
                        void togglePiP();
                      }}
                      className="flex w-full items-center justify-between rounded-xl px-3.5 py-3 text-left hover:bg-white/8"
                    >
                      <div className="flex items-center gap-2.5">
                        <PictureInPicture2 className="h-4 w-4 text-white/70" />
                        <span className="text-[0.875rem] font-semibold">Picture-in-Picture</span>
                      </div>
                      <span className="text-[0.75rem] text-white/60">
                        {isPiP ? 'Active' : 'Pop out'}
                      </span>
                    </button>
                  )}
                </div>
              )}

              {settingsPanel === 'quality' && (
                <div className="space-y-1">
                  {supportedQualities.map((q) => {
                    const active = selectedQualityValid === q.id;
                    return (
                      <button
                        key={q.id}
                        type="button"
                        onClick={() => selectQuality(q.id)}
                        className="flex w-full items-center justify-between rounded-xl px-3.5 py-3 text-left hover:bg-white/8"
                      >
                        <div>
                          <p className="text-[0.875rem] font-semibold">
                            {q.id === 'auto' ? effectiveQualityLabel : q.label}
                          </p>
                          {q.id === 'auto' && (
                            <p className="text-[0.75rem] text-white/55">
                              Adjusts automatically for your network and screen
                            </p>
                          )}
                        </div>
                        {active && <Check className="h-4 w-4 text-[#0866FF]" />}
                      </button>
                    );
                  })}
                </div>
              )}

              {settingsPanel === 'speed' && (
                <div className="space-y-1">
                  {PLAYBACK_SPEEDS.map((spd) => {
                    const active = prefs.speed === spd;
                    return (
                      <button
                        key={spd}
                        type="button"
                        onClick={() => {
                          updatePrefs({ speed: spd });
                          if (videoRef.current) videoRef.current.playbackRate = spd;
                          setSettingsOpen(false);
                          setSettingsPanel('main');
                        }}
                        className="flex w-full items-center justify-between rounded-xl px-3.5 py-2.5 text-left hover:bg-white/8"
                      >
                        <span className="text-[0.875rem] font-semibold">
                          {spd === 1 ? 'Normal (1x)' : `${spd}x`}
                        </span>
                        {active && <Check className="h-4 w-4 text-[#0866FF]" />}
                      </button>
                    );
                  })}
                </div>
              )}

              {settingsPanel === 'subtitles' && (
                <div className="space-y-1 p-1">
                  <button
                    type="button"
                    onClick={() => {
                      updatePrefs({ subtitlesEnabled: false });
                      setSettingsOpen(false);
                      setSettingsPanel('main');
                    }}
                    className="flex w-full items-center justify-between rounded-xl px-3.5 py-3 text-left hover:bg-white/8"
                  >
                    <span className="text-[0.875rem] font-semibold">Off</span>
                    {!prefs.subtitlesEnabled && <Check className="h-4 w-4 text-[#0866FF]" />}
                  </button>

                  {subtitles.length === 0 ? (
                    <p className="px-3.5 py-3 text-[0.8125rem] text-white/55">
                      No subtitle tracks were uploaded for this video.
                    </p>
                  ) : (
                    subtitles.map((track) => {
                      const active = prefs.subtitlesEnabled && activeSubtitleLang === track.lang;
                      return (
                        <button
                          key={`${track.lang}-${track.url}`}
                          type="button"
                          onClick={() => {
                            updatePrefs({ subtitlesEnabled: true, subtitleLang: track.lang });
                            setSettingsOpen(false);
                            setSettingsPanel('main');
                          }}
                          className="flex w-full items-center justify-between rounded-xl px-3.5 py-3 text-left hover:bg-white/8"
                        >
                          <span className="text-[0.875rem] font-semibold">{track.label}</span>
                          {active && <Check className="h-4 w-4 text-[#0866FF]" />}
                        </button>
                      );
                    })
                  )}
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
