import React, { useEffect } from 'react';
import { ThumbsUp, Heart, X } from 'lucide-react';
import { clsx, type ClassValue } from 'clsx';
import { twMerge } from 'tailwind-merge';
import { resolveMediaUrl } from '../../lib/mobileRuntime';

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
  const ring = 'ring-2 ring-[var(--fb-surface)]';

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
        'inline-flex items-center justify-center rounded-full text-[0.75rem] leading-none',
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

export function VerifiedBadge({
  size = 'sm',
  className = '',
}: {
  size?: 'xs' | 'sm' | 'md' | 'lg';
  className?: string;
}) {
  const dim = {
    xs: 'h-3.5 w-3.5',
    sm: 'h-4 w-4',
    md: 'h-[18px] w-[18px]',
    lg: 'h-5 w-5',
  }[size];

  return (
    <span
      title="Verified account"
      aria-label="Verified account"
      className={cn('inline-flex shrink-0 items-center justify-center align-middle', dim, className)}
    >
      <svg viewBox="0 0 24 24" className="h-full w-full" aria-hidden="true">
        <path
          fill="#1D9BF0"
          d="M22.25 12c0-1.43-.88-2.67-2.19-3.34.46-1.39.2-2.9-.81-3.91s-2.52-1.27-3.91-.81c-.66-1.31-1.91-2.19-3.34-2.19s-2.67.88-3.33 2.19c-1.4-.46-2.91-.2-3.92.81s-1.26 2.52-.8 3.91c-1.31.67-2.2 1.91-2.2 3.34s.89 2.67 2.2 3.34c-.46 1.39-.21 2.9.8 3.91s2.52 1.26 3.91.81c.67 1.31 1.91 2.19 3.34 2.19s2.68-.88 3.34-2.19c1.39.45 2.9.2 3.91-.81s1.27-2.52.81-3.91c1.31-.67 2.19-1.91 2.19-3.34z"
        />
        <path
          fill="#FFFFFF"
          d="M10.54 16.2L6.8 12.46l1.41-1.42 2.33 2.33 5.29-5.3 1.41 1.42-6.7 6.71z"
        />
      </svg>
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
    xs: 'h-7 w-7 text-[0.75rem]',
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

  const resolvedSrc = resolveMediaUrl(src);

  return (
    <div
      className={cn(
        'relative inline-flex shrink-0 items-center justify-center rounded-full',
        storyRing && 'p-[3px] ring-[3px] ring-[var(--fb-blue)] bg-[var(--fb-surface)]',
        dims,
        className
      )}
    >
      {resolvedSrc ? (
        <img
          src={resolvedSrc}
          alt={name}
          referrerPolicy="no-referrer"
          className="h-full w-full rounded-full object-cover bg-[var(--fb-button)]"
        />
      ) : (
        <div className="flex h-full w-full items-center justify-center rounded-full bg-[var(--fb-blue)] font-bold text-white">
          {initials || 'K'}
        </div>
      )}
      {isOnline && (
        <span
          aria-label="Active now"
          className={cn(
            'absolute bottom-0 right-0 rounded-full border-[var(--fb-surface)] bg-[#22C55E]',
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
        'bg-[var(--fb-surface)] text-[var(--fb-ink)] fb-card-shadow',
        flushMobile
          ? 'rounded-none sm:rounded-xl'
          : 'rounded-xl',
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
      className="fixed inset-0 z-50 flex items-center justify-center bg-[var(--fb-canvas)]/80 p-3 backdrop-blur-[2px] dark:bg-black/75 sm:p-4"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label={title}
        className={cn(
          'w-full overflow-hidden rounded-xl border border-[var(--fb-border)] bg-[var(--fb-surface)] text-[var(--fb-ink)] shadow-[0_12px_28px_rgba(7,19,48,0.22)] dark:shadow-[0_16px_36px_rgba(0,0,0,0.65)]',
          maxWidth
        )}
      >
        <div className="relative flex items-center justify-center border-b border-[var(--fb-border)] px-12 py-3.5">
          <h2 className="text-[1.0625rem] font-semibold tracking-[-0.015em] text-[var(--fb-ink)]">{title}</h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close dialog"
            className="absolute right-3 flex h-9 w-9 items-center justify-center rounded-full bg-[var(--fb-button)] text-[var(--fb-ink-muted)] transition-colors hover:bg-[var(--fb-button-hover)]"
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
        <div className="h-10 w-10 rounded-full bg-[var(--fb-button)]" />
        <div className="space-y-2 flex-1">
          <div className="h-3.5 w-36 rounded bg-[var(--fb-button)]" />
          <div className="h-3 w-24 rounded bg-[var(--fb-button)]" />
        </div>
      </div>
      <div className="mt-4 space-y-2">
        <div className="h-3.5 w-full rounded bg-[var(--fb-button)]" />
        <div className="h-3.5 w-4/5 rounded bg-[var(--fb-button)]" />
      </div>
      <div className="mt-4 h-56 w-full rounded-xl bg-[var(--fb-button)]" />
    </Card>
  );
}

export function ListRowsSkeleton({ rows = 5 }: { rows?: number }) {
  return (
    <div className="divide-y divide-[var(--fb-border)]/70 animate-pulse" aria-hidden="true">
      {Array.from({ length: rows }).map((_, i) => (
        <div key={i} className="flex items-center gap-3 px-4 py-3">
          <div className="h-11 w-11 shrink-0 rounded-full bg-[var(--fb-button)]" />
          <div className="flex-1 space-y-2">
            <div className="h-3.5 w-3/4 rounded bg-[var(--fb-button)]" />
            <div className="h-3 w-1/3 rounded bg-[var(--fb-button)]" />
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
      <div className="flex h-[calc(100dvh-44px)] w-full items-center justify-center bg-[#080C16] md:h-[calc(100dvh-56px)]">
        <div className="h-9 w-9 animate-spin rounded-full border-[3px] border-white/20 border-t-white" />
      </div>
    );
  }
  if (variant === 'create') {
    return (
      <div className="min-h-[100dvh] bg-[var(--fb-surface)] p-4 animate-pulse">
        <div className="mx-auto max-w-3xl space-y-4">
          <div className="flex items-center justify-between border-b border-[var(--fb-border)] pb-3">
            <div className="h-8 w-24 rounded-full bg-[var(--fb-button)]" />
            <div className="h-8 w-20 rounded-full bg-[var(--fb-blue)]/25" />
          </div>
          <div className="h-10 w-64 rounded-xl bg-[var(--fb-button)]" />
          <div className="h-44 w-full rounded-2xl bg-[var(--fb-button)]" />
        </div>
      </div>
    );
  }
  if (variant === 'profile') {
    return (
      <Card flushMobile className="overflow-hidden animate-pulse">
        <div className="h-44 w-full bg-[var(--fb-button)] sm:h-60" />
        <div className="px-4 pb-5">
          <div className="-mt-12 h-24 w-24 rounded-full border-4 border-[var(--fb-surface)] bg-[var(--fb-button-hover)]" />
          <div className="mt-3 h-5 w-44 rounded bg-[var(--fb-button)]" />
          <div className="mt-2 h-3.5 w-28 rounded bg-[var(--fb-button)]" />
        </div>
      </Card>
    );
  }
  if (variant === 'list') {
    return (
      <Card flushMobile className="overflow-hidden">
        <div className="px-4 py-3.5 animate-pulse">
          <div className="h-5 w-36 rounded bg-[var(--fb-button)]" />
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
  blurDataUrl,
  className = '',
  wrapperClassName = '',
  wrapperStyle,
  imgStyle,
  loading = 'lazy',
  draggable = false,
  onDimensions,
}: {
  src: string;
  alt: string;
  blurDataUrl?: string;
  className?: string;
  wrapperClassName?: string;
  wrapperStyle?: React.CSSProperties;
  imgStyle?: React.CSSProperties;
  loading?: 'lazy' | 'eager';
  draggable?: boolean;
  onDimensions?: (width: number, height: number) => void;
}) {
  const resolvedSrc = resolveMediaUrl(src);
  const imgRef = React.useRef<HTMLImageElement | null>(null);
  const [loaded, setLoaded] = React.useState(false);
  const [failed, setFailed] = React.useState(false);

  React.useEffect(() => {
    setFailed(false);
    if (imgRef.current && imgRef.current.complete && imgRef.current.naturalWidth > 0) {
      setLoaded(true);
      onDimensions?.(imgRef.current.naturalWidth, imgRef.current.naturalHeight);
    } else {
      setLoaded(false);
    }
  }, [resolvedSrc, onDimensions]);

  if (failed || !resolvedSrc) {
    return (
      <div
        role="img"
        aria-label={alt}
        style={wrapperStyle}
        className={`flex min-h-[220px] w-full items-center justify-center bg-[#E9ECEF] text-[0.8125rem] font-medium text-[#65676B] dark:bg-[#2F3032] dark:text-[#B0B3B8] ${wrapperClassName}`}
      >
        Image unavailable
      </div>
    );
  }

  return (
    <div
      style={wrapperStyle}
      className={`relative w-full overflow-hidden bg-[#E9ECEF] dark:bg-[#2C2D2F] ${wrapperClassName}`}
    >
      {!loaded && blurDataUrl ? (
        <img
          src={blurDataUrl}
          alt=""
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 h-full w-full scale-110 object-cover blur-xl transition-opacity duration-200"
        />
      ) : !loaded ? (
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 min-h-[240px] animate-pulse bg-[#E4E6EB] dark:bg-[#323436]"
        />
      ) : null}
      <img
        ref={imgRef}
        src={resolvedSrc}
        alt={alt}
        referrerPolicy="no-referrer"
        loading={loading}
        decoding="async"
        draggable={draggable}
        style={imgStyle}
        onLoad={(e) => {
          setLoaded(true);
          const img = e.currentTarget;
          if (img.naturalWidth > 0 && img.naturalHeight > 0) {
            onDimensions?.(img.naturalWidth, img.naturalHeight);
          }
        }}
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

export function SocialHandshakeIcon({
  filled = false,
  className = 'h-[18px] w-[18px]',
}: {
  filled?: boolean;
  className?: string;
}) {
  return (
    <svg
      viewBox="0 0 24 24"
      className={className}
      fill="none"
      stroke="currentColor"
      strokeWidth={1.75}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      {/* Left & right sleeve cuffs */}
      <path
        d="M2.2 10.2 7.8 4.6a1.1 1.1 0 0 1 1.55 0l1.15 1.15a1.1 1.1 0 0 1 0 1.55l-5.6 5.6a1.1 1.1 0 0 1-1.55 0L2.2 11.75a1.1 1.1 0 0 1 0-1.55Z"
        fill={filled ? 'currentColor' : 'none'}
        fillOpacity={filled ? 0.22 : 0}
      />
      <path
        d="M13.5 5.75 14.65 4.6a1.1 1.1 0 0 1 1.55 0l5.6 5.6a1.1 1.1 0 0 1 0 1.55l-1.15 1.15a1.1 1.1 0 0 1-1.55 0l-5.6-5.6a1.1 1.1 0 0 1 0-1.55Z"
        fill={filled ? 'currentColor' : 'none'}
        fillOpacity={filled ? 0.22 : 0}
      />
      {/* Upper clasp & thumb across center */}
      <path d="M10.1 6.7 12.1 8.5" />
      <path
        d="M14.7 7.9 8.7 12.2c-.85.6-1.4-.15-1.15-.95.2-.65 1.25-1.45 2.35-2.15l4.2-2.7"
        fill={filled ? 'currentColor' : 'none'}
        fillOpacity={filled ? 0.14 : 0}
      />
      <path d="M10.9 10.9c1.1.75 2.4.75 3.6.05l4.3 4.3a1.45 1.45 0 0 1-2.05 2.05l-1.45-1.45" />
      <path d="M16.75 17.3a1.45 1.45 0 0 1-2.05 2.05l-1.6-1.6" />
      <path d="M14.7 19.35a1.45 1.45 0 0 1-2.05 2.05l-2.05-2.05" />
      <path d="M19.8 12.2c.65.9.55 2-.15 2.75l-1.05 1.05" />
      {/* Left palm & bottom-left tucked fingers */}
      <path d="M4.6 12.6 11.4 19.5c.65.65 1.6.7 2.25.15" />
      <path d="M6.3 14.3 5.1 15.5a1.3 1.3 0 0 0 0 1.85l4.15 4.15a1.3 1.3 0 0 0 1.85 0l1.1-1.1" />
      <path d="M7.1 18.8 8.4 17.5" />
      <path d="M9.1 20.8 10.4 19.5" />
    </svg>
  );
}

export function AnimatedHandshakeIcon({
  filled = false,
  burstKey = 0,
  className = 'h-[18px] w-[18px]',
}: {
  filled?: boolean;
  burstKey?: number;
  className?: string;
}) {
  return (
    <span className="relative inline-flex items-center justify-center overflow-visible">
      {burstKey > 0 && (
        <span
          key={`hs-fx-${burstKey}`}
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 flex items-center justify-center overflow-visible"
        >
          <span className="animate-like-ring absolute h-full w-full rounded-full border-2 border-[#0866FF]" />
          <span className="animate-like-spark-1 absolute h-1.5 w-1.5 rounded-full bg-[#0866FF]" />
          <span className="animate-like-spark-2 absolute h-1.5 w-1.5 rounded-full bg-[#4D94FF]" />
          <span className="animate-like-spark-3 absolute h-1.5 w-1.5 rounded-full bg-[#F7B125]" />
          <span className="animate-like-spark-4 absolute h-1.5 w-1.5 rounded-full bg-[#0866FF]" />
          <span className="animate-like-spark-5 absolute h-1.5 w-1.5 rounded-full bg-[#4D94FF]" />
          <span className="animate-like-spark-6 absolute h-1.5 w-1.5 rounded-full bg-[#F7B125]" />
        </span>
      )}
      <span
        key={burstKey > 0 ? `hs-pop-${burstKey}` : 'idle'}
        className={cn('inline-flex items-center justify-center', burstKey > 0 && 'animate-like-pop')}
      >
        <SocialHandshakeIcon filled={filled} className={className} />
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
  const maskId = React.useId();
  const bubblePath =
    'M7.4 3.5h9.1c3.2 0 5 1.8 5 5.1 0 4.9-1.2 8.6-3.1 11.9-.3.5-.95.45-1.15-.05l-1.6-3.2c-.35-.68-.9-.9-1.7-.9H7.4c-3.1 0-4.9-1.8-4.9-4.9V8.6c0-3.3 1.8-5.1 4.9-5.1Z';

  if (filled) {
    return (
      <svg viewBox="0 0 24 24" className={className} fill="none" aria-hidden="true">
        <defs>
          <mask id={maskId}>
            <rect width="24" height="24" fill="black" />
            <path d={bubblePath} fill="white" />
            <circle cx="8.2" cy="9.9" r="1.4" fill="black" />
            <circle cx="12" cy="9.9" r="1.4" fill="black" />
            <circle cx="15.8" cy="9.9" r="1.4" fill="black" />
          </mask>
        </defs>
        <path d={bubblePath} fill="currentColor" mask={`url(#${maskId})`} />
      </svg>
    );
  }

  return (
    <svg viewBox="0 0 24 24" className={className} fill="none" aria-hidden="true">
      <path
        d={bubblePath}
        stroke="currentColor"
        strokeWidth={1.9}
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <circle cx="8.2" cy="9.9" r="1.35" fill="currentColor" />
      <circle cx="12" cy="9.9" r="1.35" fill="currentColor" />
      <circle cx="15.8" cy="9.9" r="1.35" fill="currentColor" />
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

export function WatchVideoIcon({ className = 'h-[22px] w-[22px]' }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 24 24"
      className={className}
      fill="none"
      stroke="currentColor"
      strokeWidth={1.95}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <rect x="2.75" y="4" width="18.5" height="13.2" rx="3" />
      <path
        d="M10.1 8.15a.45.45 0 0 1 .69-.38l4.1 2.45a.45.45 0 0 1 0 .77l-4.1 2.45a.45.45 0 0 1-.69-.38V8.15Z"
        fill="currentColor"
        stroke="none"
      />
      <line x1="12" y1="17.2" x2="12" y2="20" />
      <line x1="7.5" y1="20" x2="16.5" y2="20" />
    </svg>
  );
}

export function FacebookReelsIcon({ className = 'h-[26px] w-[26px]' }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 24 24"
      className={className}
      fill="none"
      stroke="currentColor"
      strokeWidth={1.9}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <rect x="3" y="3.5" width="18" height="17" rx="4.2" />
      <line x1="3.3" y1="8.6" x2="20.7" y2="8.6" />
      <line x1="8.2" y1="3.7" x2="10.8" y2="8.5" />
      <line x1="13.8" y1="3.7" x2="16.4" y2="8.5" />
      <path
        d="M10.15 11.8a.5.5 0 0 1 .76-.43l4.15 2.48a.5.5 0 0 1 0 .86l-4.15 2.48a.5.5 0 0 1-.76-.43V11.8Z"
        fill="currentColor"
        stroke="none"
      />
    </svg>
  );
}
