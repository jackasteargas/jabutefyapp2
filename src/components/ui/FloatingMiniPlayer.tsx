import React, { useEffect, useRef, useState } from 'react';
import { Maximize2, Pause, Play, Volume2, VolumeX, X } from 'lucide-react';
import { useAppStore } from '../../store/useAppStore';
import { getMemoryCachedUrl } from '../../lib/mediaCache';

export function FloatingMiniPlayer() {
  const miniPlayer = useAppStore((s) => s.miniPlayer);
  const activeNav = useAppStore((s) => s.activeNav);
  const updateMiniPlayer = useAppStore((s) => s.updateMiniPlayer);
  const setMiniPlayer = useAppStore((s) => s.setMiniPlayer);
  const navigate = useAppStore((s) => s.navigate);

  const videoRef = useRef<HTMLVideoElement>(null);
  const progressRef = useRef<HTMLDivElement>(null);
  const [isPlaying, setIsPlaying] = useState(true);
  const appliedInitialTimeRef = useRef<string>('');

  useEffect(() => {
    if (!miniPlayer) {
      appliedInitialTimeRef.current = '';
      return;
    }
    const v = videoRef.current;
    if (!v) return;
    v.muted = miniPlayer.muted;
    const key = `${miniPlayer.postId}:${miniPlayer.mediaUrl}`;
    if (appliedInitialTimeRef.current !== key) {
      appliedInitialTimeRef.current = key;
      const startAt = miniPlayer.currentTime || 0;
      const applyStart = () => {
        if (startAt > 0 && Number.isFinite(v.duration) && startAt < v.duration) {
          v.currentTime = startAt;
        }
        v.play().catch(() => {
          v.muted = true;
          updateMiniPlayer({ muted: true });
          v.play().catch(() => setIsPlaying(false));
        });
      };
      if (v.readyState >= 1) {
        applyStart();
      } else {
        v.addEventListener('loadedmetadata', applyStart, { once: true });
      }
    }
  }, [miniPlayer?.postId, miniPlayer?.mediaUrl]);

  useEffect(() => {
    if (!miniPlayer || !isPlaying) return;
    let frame = 0;
    const tick = () => {
      const v = videoRef.current;
      if (v && v.duration > 0 && progressRef.current) {
        const ratio = Math.max(0, Math.min(1, v.currentTime / v.duration));
        progressRef.current.style.transform = `scaleX(${ratio})`;
      }
      frame = window.requestAnimationFrame(tick);
    };
    frame = window.requestAnimationFrame(tick);
    return () => window.cancelAnimationFrame(frame);
  }, [miniPlayer, isPlaying]);

  if (!miniPlayer || activeNav === 'video') return null;

  const src = getMemoryCachedUrl(miniPlayer.mediaUrl) || miniPlayer.mediaUrl;

  const handleExpand = () => {
    const t = videoRef.current?.currentTime ?? miniPlayer.currentTime;
    updateMiniPlayer({ currentTime: t });
    navigate('video', { watchPostId: miniPlayer.postId });
  };

  return (
    <div
      data-no-swipe="true"
      className="fixed bottom-[62px] right-2.5 z-40 w-[224px] overflow-hidden rounded-2xl border border-black/10 bg-[#18191A] text-white shadow-[0_12px_32px_rgba(0,0,0,0.38)] sm:w-[288px] md:bottom-5 md:right-5 dark:border-white/15"
    >
      <div
        onClick={handleExpand}
        className="relative aspect-video w-full cursor-pointer bg-black"
      >
        <video
          ref={videoRef}
          src={src}
          poster={miniPlayer.thumbnailUrl || undefined}
          playsInline
          muted={miniPlayer.muted}
          onPlay={() => setIsPlaying(true)}
          onPause={() => setIsPlaying(false)}
          onEnded={() => setIsPlaying(false)}
          className="h-full w-full object-contain"
        />

        {/* Top-right quick expand & close */}
        <div className="absolute right-1.5 top-1.5 flex items-center gap-1">
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              handleExpand();
            }}
            aria-label="Expand video"
            className="flex h-7 w-7 items-center justify-center rounded-full bg-black/65 text-white backdrop-blur-xs hover:bg-black"
          >
            <Maximize2 className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              setMiniPlayer(null);
            }}
            aria-label="Close mini-player"
            className="flex h-7 w-7 items-center justify-center rounded-full bg-black/65 text-white backdrop-blur-xs hover:bg-black"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>

        {/* 60fps Red progress bar */}
        <div className="pointer-events-none absolute inset-x-0 bottom-0 h-[2.5px] bg-white/25">
          <div
            ref={progressRef}
            className="h-full w-full origin-left bg-[#FF0033]"
            style={{ transform: 'scaleX(0)' }}
          />
        </div>
      </div>

      {/* Bottom Mini Info + Play/Mute */}
      <div className="flex items-center justify-between gap-2 px-2.5 py-2">
        <button
          type="button"
          onClick={handleExpand}
          className="min-w-0 flex-1 text-left focus:outline-none"
        >
          <p className="truncate text-[0.75rem] font-bold leading-tight text-white">
            {miniPlayer.title}
          </p>
          <p className="truncate text-[0.6875rem] text-white/65">{miniPlayer.authorName}</p>
        </button>

        <div className="flex shrink-0 items-center gap-1">
          <button
            type="button"
            onClick={() => {
              const v = videoRef.current;
              if (!v) return;
              if (v.paused) v.play().catch(() => {});
              else v.pause();
            }}
            aria-label={isPlaying ? 'Pause' : 'Play'}
            className="flex h-8 w-8 items-center justify-center rounded-full hover:bg-white/15"
          >
            {isPlaying ? (
              <Pause className="h-4 w-4 fill-white" />
            ) : (
              <Play className="ml-0.5 h-4 w-4 fill-white" />
            )}
          </button>
          <button
            type="button"
            onClick={() => {
              const nextMuted = !miniPlayer.muted;
              if (videoRef.current) videoRef.current.muted = nextMuted;
              updateMiniPlayer({ muted: nextMuted });
            }}
            aria-label={miniPlayer.muted ? 'Unmute' : 'Mute'}
            className="flex h-8 w-8 items-center justify-center rounded-full hover:bg-white/15"
          >
            {miniPlayer.muted ? <VolumeX className="h-4 w-4" /> : <Volume2 className="h-4 w-4" />}
          </button>
        </div>
      </div>
    </div>
  );
}
