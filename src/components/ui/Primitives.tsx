import React, { useEffect } from 'react';
import { ThumbsUp, Heart, X } from 'lucide-react';
import { clsx, type ClassValue } from 'clsx';
import { twMerge } from 'tailwind-merge';

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

export function formatRelativeTime(iso: string): string {
  const diffSec = Math.max(0, Math.floor((Date.now() - new Date(iso).getTime()) / 1000));
  if (diffSec < 60) return 'Just now';
  const mins = Math.floor(diffSec / 60);
  if (mins < 60) return `${mins}m`;
  const hrs = Math.floor(mins / 60);
  if (hrs < 24) return `${hrs}h`;
  const days = Math.floor(hrs / 24);
  if (days < 7) return `${days}d`;
  return new Date(iso).toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
}

export function formatCompactCount(n: number): string {
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(1).replace(/\.0$/, '')}M`;
  if (n >= 1_000) return `${(n / 1_000).toFixed(1).replace(/\.0$/, '')}K`;
  return String(n);
}

export function ReactionBadge({
  type,
  size = 'sm',
}: {
  type: string;
  size?: 'xs' | 'sm';
}) {
  const dim = size === 'xs' ? 'h-[18px] w-[18px]' : 'h-5 w-5';
  const ring = 'ring-2 ring-white dark:ring-[#242526]';

  if (type === 'like') {
    return (
      <span
        className={cn(
          'inline-flex items-center justify-center rounded-full bg-[#0866FF] text-white',
          dim,
          ring
        )}
        aria-label="Like"
      >
        <ThumbsUp className="h-2.5 w-2.5 fill-white stroke-[2.2]" />
      </span>
    );
  }
  if (type === 'love') {
    return (
      <span
        className={cn(
          'inline-flex items-center justify-center rounded-full bg-[#F33E58] text-white',
          dim,
          ring
        )}
        aria-label="Love"
      >
        <Heart className="h-2.5 w-2.5 fill-white stroke-[2.2]" />
      </span>
    );
  }

  const emojiMap: Record<string, { emoji: string; bg: string }> = {
    care: { emoji: '🤗', bg: 'bg-[#F7B125]' },
    haha: { emoji: '😆', bg: 'bg-[#F7B125]' },
    wow: { emoji: '😮', bg: 'bg-[#F7B125]' },
    sad: { emoji: '😢', bg: 'bg-[#F7B125]' },
    angry: { emoji: '😡', bg: 'bg-[#E9710F]' },
  };
  const meta = emojiMap[type] || { emoji: '👍', bg: 'bg-[#0866FF]' };
  return (
    <span
      className={cn(
        'inline-flex items-center justify-center rounded-full text-[11px] leading-none',
        meta.bg,
        dim,
        ring
      )}
      aria-label={type}
    >
      {meta.emoji}
    </span>
  );
}

export function Avatar({
  src,
  name,
  size = 'md',
  isOnline = false,
  storyRing = false,
  className = '',
}: {
  src?: string;
  name: string;
  size?: 'xs' | 'sm' | 'md' | 'lg' | 'xl' | 'profile';
  isOnline?: boolean;
  storyRing?: boolean;
  className?: string;
}) {
  const dims = {
    xs: 'h-7 w-7 text-[11px]',
    sm: 'h-9 w-9 text-xs',
    md: 'h-10 w-10 text-sm',
    lg: 'h-12 w-12 text-base',
    xl: 'h-24 w-24 text-2xl sm:h-36 sm:w-36 sm:text-4xl',
    profile: 'h-[98px] w-[98px] text-2xl sm:h-[136px] sm:w-[136px] sm:text-4xl',
  }[size];

  const dotDims =
    size === 'xs'
      ? 'h-2.5 w-2.5 border-[1.5px]'
      : size === 'sm' || size === 'md'
        ? 'h-3 w-3 border-2'
        : 'h-3.5 w-3.5 border-2';

  const initials = (name || 'K')
    .split(/\s+/)
    .slice(0, 2)
    .map((p) => p[0]?.toUpperCase() || '')
    .join('');

  return (
    <div
      className={cn(
        'relative inline-flex shrink-0 items-center justify-center rounded-full',
        storyRing && 'p-[3px] ring-[3px] ring-[#0866FF] bg-white dark:bg-[#1C1D1E]',
        dims,
        className
      )}
    >
      {src ? (
        <img
          src={src}
          alt={name}
          referrerPolicy="no-referrer"
          className="h-full w-full rounded-full object-cover bg-[#E4E6EB] dark:bg-[#3A3B3C]"
        />
      ) : (
        <div className="flex h-full w-full items-center justify-center rounded-full bg-[#0866FF] font-bold text-white">
          {initials || 'K'}
        </div>
      )}
      {isOnline && (
        <span
          aria-label="Active now"
          className={cn(
            'absolute bottom-0 right-0 rounded-full border-white bg-[#31A24C] dark:border-[#242526]',
            dotDims
          )}
        />
      )}
    </div>
  );
}

export function Card({
  children,
  className = '',
  flushMobile = false,
}: {
  children: React.ReactNode;
  className?: string;
  flushMobile?: boolean;
}) {
  return (
    <div
      className={cn(
        'bg-white fb-card-shadow dark:bg-[#242526]',
        flushMobile
          ? 'rounded-none sm:rounded-lg'
          : 'rounded-lg',
        className
      )}
    >
      {children}
    </div>
  );
}

export function Modal({
  open,
  onClose,
  title,
  children,
  maxWidth = 'max-w-lg',
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  children: React.ReactNode;
  maxWidth?: string;
}) {
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-[#F0F2F5]/80 p-3 backdrop-blur-[1px] dark:bg-black/70 sm:p-4"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label={title}
        className={cn(
          'w-full overflow-hidden rounded-lg bg-white shadow-[0_12px_28px_rgba(0,0,0,0.2),0_2px_4px_rgba(0,0,0,0.1)] dark:bg-[#242526] dark:border dark:border-[#3E4042]',
          maxWidth
        )}
      >
        <div className="relative flex items-center justify-center border-b border-[#E4E6EB] px-12 py-3.5 dark:border-[#3E4042]">
          <h2 className="text-[17px] font-semibold tracking-[-0.015em] text-[#050505] dark:text-[#E4E6EB]">{title}</h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close dialog"
            className="absolute right-3 flex h-9 w-9 items-center justify-center rounded-full bg-[#E4E6EB] text-[#606770] transition-colors hover:bg-[#D8DADF] dark:bg-[#3A3B3C] dark:text-[#B0B3B8] dark:hover:bg-[#4E4F50]"
          >
            <X className="h-5 w-5" />
          </button>
        </div>
        <div className="max-h-[82vh] overflow-y-auto p-4">{children}</div>
      </div>
    </div>
  );
}

export function PostSkeleton() {
  return (
    <Card flushMobile className="p-4 animate-pulse">
      <div className="flex items-center gap-3">
        <div className="h-10 w-10 rounded-full bg-[#E4E6EB] dark:bg-[#3A3B3C]" />
        <div className="space-y-2 flex-1">
          <div className="h-3.5 w-36 rounded bg-[#E4E6EB] dark:bg-[#3A3B3C]" />
          <div className="h-3 w-24 rounded bg-[#E4E6EB] dark:bg-[#3A3B3C]" />
        </div>
      </div>
      <div className="mt-4 space-y-2">
        <div className="h-3.5 w-full rounded bg-[#E4E6EB] dark:bg-[#3A3B3C]" />
        <div className="h-3.5 w-4/5 rounded bg-[#E4E6EB] dark:bg-[#3A3B3C]" />
      </div>
      <div className="mt-4 h-56 w-full rounded-lg bg-[#E4E6EB] dark:bg-[#3A3B3C]" />
    </Card>
  );
}

export function ListRowsSkeleton({ rows = 5 }: { rows?: number }) {
  return (
    <div className="divide-y divide-[#E4E6EB]/60 dark:divide-[#3E4042] animate-pulse" aria-hidden="true">
      {Array.from({ length: rows }).map((_, i) => (
        <div key={i} className="flex items-center gap-3 px-4 py-3">
          <div className="h-11 w-11 shrink-0 rounded-full bg-[#E4E6EB] dark:bg-[#3A3B3C]" />
          <div className="flex-1 space-y-2">
            <div className="h-3.5 w-3/4 rounded bg-[#E4E6EB] dark:bg-[#3A3B3C]" />
            <div className="h-3 w-1/3 rounded bg-[#E4E6EB] dark:bg-[#3A3B3C]" />
          </div>
        </div>
      ))}
    </div>
  );
}

export function RouteFallback({
  variant = 'feed',
}: {
  variant?: 'feed' | 'list' | 'profile' | 'dark' | 'create';
}) {
  if (variant === 'dark') {
    return (
      <div className="flex h-[calc(100dvh-44px)] w-full items-center justify-center bg-[#0F0F0F] md:h-[calc(100dvh-56px)]">
        <div className="h-9 w-9 animate-spin rounded-full border-[3px] border-white/20 border-t-white" />
      </div>
    );
  }
  if (variant === 'create') {
    return (
      <div className="min-h-[100dvh] bg-white p-4 animate-pulse dark:bg-[#242526]">
        <div className="mx-auto max-w-3xl space-y-4">
          <div className="flex items-center justify-between border-b border-[#E4E6EB] pb-3 dark:border-[#3E4042]">
            <div className="h-8 w-24 rounded-full bg-[#E4E6EB] dark:bg-[#3A3B3C]" />
            <div className="h-8 w-20 rounded-full bg-[#0866FF]/25" />
          </div>
          <div className="h-10 w-64 rounded-xl bg-[#E4E6EB] dark:bg-[#3A3B3C]" />
          <div className="h-44 w-full rounded-2xl bg-[#E4E6EB] dark:bg-[#3A3B3C]" />
        </div>
      </div>
    );
  }
  if (variant === 'profile') {
    return (
      <Card flushMobile className="overflow-hidden animate-pulse">
        <div className="h-44 w-full bg-[#E4E6EB] dark:bg-[#3A3B3C] sm:h-60" />
        <div className="px-4 pb-5">
          <div className="-mt-12 h-24 w-24 rounded-full border-4 border-white bg-[#D8DADF] dark:border-[#242526] dark:bg-[#4E4F50]" />
          <div className="mt-3 h-5 w-44 rounded bg-[#E4E6EB] dark:bg-[#3A3B3C]" />
          <div className="mt-2 h-3.5 w-28 rounded bg-[#E4E6EB] dark:bg-[#3A3B3C]" />
        </div>
      </Card>
    );
  }
  if (variant === 'list') {
    return (
      <Card flushMobile className="overflow-hidden">
        <div className="px-4 py-3.5 animate-pulse">
          <div className="h-5 w-36 rounded bg-[#E4E6EB] dark:bg-[#3A3B3C]" />
        </div>
        <ListRowsSkeleton rows={5} />
      </Card>
    );
  }
  return (
    <div className="space-y-2.5">
      <PostSkeleton />
      <PostSkeleton />
    </div>
  );
}

export function SmoothImage({
  src,
  alt,
  className = '',
  wrapperClassName = '',
  loading = 'lazy',
  draggable = false,
}: {
  src: string;
  alt: string;
  className?: string;
  wrapperClassName?: string;
  loading?: 'lazy' | 'eager';
  draggable?: boolean;
}) {
  const imgRef = React.useRef<HTMLImageElement | null>(null);
  const [loaded, setLoaded] = React.useState(false);
  const [failed, setFailed] = React.useState(false);

  React.useEffect(() => {
    setFailed(false);
    if (imgRef.current && imgRef.current.complete && imgRef.current.naturalWidth > 0) {
      setLoaded(true);
    } else {
      setLoaded(false);
    }
  }, [src]);

  if (failed || !src) {
    return (
      <div
        role="img"
        aria-label={alt}
        className={`flex min-h-[220px] w-full items-center justify-center bg-[#E9ECEF] text-[13px] font-medium text-[#65676B] dark:bg-[#2F3032] dark:text-[#B0B3B8] ${wrapperClassName}`}
      >
        Image unavailable
      </div>
    );
  }

  return (
    <div className={`relative w-full overflow-hidden bg-[#E9ECEF] dark:bg-[#2C2D2F] ${wrapperClassName}`}>
      {!loaded && (
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 min-h-[240px] animate-pulse bg-[#E4E6EB] dark:bg-[#323436]"
        />
      )}
      <img
        ref={imgRef}
        src={src}
        alt={alt}
        referrerPolicy="no-referrer"
        loading={loading}
        decoding="async"
        draggable={draggable}
        onLoad={() => setLoaded(true)}
        onError={() => setFailed(true)}
        className={`transition-opacity duration-200 ease-out ${
          loaded ? 'opacity-100' : 'opacity-0'
        } ${className}`}
      />
    </div>
  );
}

export function SocialHeartIcon({
  filled = false,
  className = 'h-[22px] w-[22px]',
}: {
  filled?: boolean;
  className?: string;
}) {
  if (filled) {
    return (
      <svg viewBox="0 0 24 24" className={className} fill="currentColor" aria-hidden="true">
        <path d="M12 21.35l-1.45-1.32C5.4 15.36 2 12.28 2 8.5 2 5.42 4.42 3 7.5 3c1.74 0 3.41.81 4.5 2.09C13.09 3.81 14.76 3 16.5 3 19.58 3 22 5.42 22 8.5c0 3.78-3.4 6.86-8.55 11.54L12 21.35z" />
      </svg>
    );
  }
  return (
    <svg
      viewBox="0 0 24 24"
      className={className}
      fill="none"
      stroke="currentColor"
      strokeWidth={2}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d="M12 20.6C6.9 16.05 3 12.75 3 8.6 3 5.75 5.2 3.6 7.9 3.6c1.6 0 3.15.8 4.1 2.1.95-1.3 2.5-2.1 4.1-2.1 2.7 0 4.9 2.15 4.9 5 0 4.15-3.9 7.45-9 12z" />
    </svg>
  );
}

export function AnimatedHeartIcon({
  filled = false,
  burstKey = 0,
  className = 'h-[20px] w-[20px]',
}: {
  filled?: boolean;
  burstKey?: number;
  className?: string;
}) {
  return (
    <span className="relative inline-flex items-center justify-center overflow-visible">
      {burstKey > 0 && (
        <span
          key={`fx-${burstKey}`}
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 flex items-center justify-center overflow-visible"
        >
          <span className="animate-like-ring absolute h-full w-full rounded-full border-2 border-[#F33E58]" />
          <span className="animate-like-spark-1 absolute h-1.5 w-1.5 rounded-full bg-[#FE2C55]" />
          <span className="animate-like-spark-2 absolute h-1.5 w-1.5 rounded-full bg-[#FF6B8B]" />
          <span className="animate-like-spark-3 absolute h-1.5 w-1.5 rounded-full bg-[#F7B125]" />
          <span className="animate-like-spark-4 absolute h-1.5 w-1.5 rounded-full bg-[#FE2C55]" />
          <span className="animate-like-spark-5 absolute h-1.5 w-1.5 rounded-full bg-[#FF6B8B]" />
          <span className="animate-like-spark-6 absolute h-1.5 w-1.5 rounded-full bg-[#F7B125]" />
        </span>
      )}
      <span
        key={burstKey > 0 ? `pop-${burstKey}` : 'idle'}
        className={cn('inline-flex items-center justify-center', burstKey > 0 && 'animate-like-pop')}
      >
        <SocialHeartIcon filled={filled} className={className} />
      </span>
    </span>
  );
}

export function SocialCommentIcon({
  filled = false,
  className = 'h-[22px] w-[22px]',
}: {
  filled?: boolean;
  className?: string;
}) {
  if (filled) {
    return (
      <svg viewBox="0 0 24 24" className={className} fill="currentColor" aria-hidden="true">
        <path d="M12 3C6.9 3 3 6.9 3 12c0 5.1 3.9 9 9 9 1.65 0 3.2-.45 4.55-1.2L21 21l-1.2-4.45C20.55 15.2 21 13.65 21 12c0-5.1-3.9-9-9-9z" />
      </svg>
    );
  }
  return (
    <svg
      viewBox="0 0 24 24"
      className={className}
      fill="none"
      stroke="currentColor"
      strokeWidth={2}
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d="M20.656 17.008a9.993 9.993 0 1 0-3.59 3.615L22 22Z" />
    </svg>
  );
}

export function SocialShareIcon({
  filled = false,
  className = 'h-[22px] w-[22px]',
}: {
  filled?: boolean;
  className?: string;
}) {
  if (filled) {
    return (
      <svg viewBox="0 0 24 24" className={className} fill="currentColor" aria-hidden="true">
        <path d="M22 3.2H2l7.45 7.45L11.65 21.5 22 3.2z" />
      </svg>
    );
  }
  return (
    <svg
      viewBox="0 0 24 24"
      className={className}
      fill="none"
      stroke="currentColor"
      strokeWidth={2}
      strokeLinejoin="miter"
      strokeLinecap="square"
      aria-hidden="true"
    >
      <polygon points="22 3.5 2 3.5 9.5 11 11.6 21 22 3.5" />
      <line x1="21.5" y1="3.8" x2="9.5" y2="11" />
    </svg>
  );
}

export function SocialBookmarkIcon({
  filled = false,
  className = 'h-[22px] w-[22px]',
}: {
  filled?: boolean;
  className?: string;
}) {
  if (filled) {
    return (
      <svg viewBox="0 0 24 24" className={className} fill="currentColor" aria-hidden="true">
        <path d="M4.5 2.5h15v19L12 14.3 4.5 21.5v-19z" />
      </svg>
    );
  }
  return (
    <svg
      viewBox="0 0 24 24"
      className={className}
      fill="none"
      stroke="currentColor"
      strokeWidth={2}
      strokeLinejoin="miter"
      aria-hidden="true"
    >
      <polygon points="19.5 21 12 13.9 4.5 21 4.5 3 19.5 3 19.5 21" />
    </svg>
  );
}
