import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  Bookmark,
  ChevronLeft,
  ChevronRight,
  EyeOff,
  MoreHorizontal,
  MoreVertical,
  Play,
  User,
  X,
} from 'lucide-react';
import type { PostItem } from './PostCard';
import { Avatar, Card, VerifiedBadge, WatchVideoIcon, formatCompactCount, formatRelativeTime } from './ui/Primitives';

export type HomeMediaKind = 'reel' | 'video';

export type HomeTimelineEntry =
  | { type: 'post'; key: string; post: PostItem }
  | { type: 'shelf'; key: string; id: string; kind: HomeMediaKind; items: PostItem[]; isHidden: boolean }
  | { type: 'creators'; key: string; isHidden: boolean };

function seededUnitFloat(seed: string): number {
  let h = 2166136261 >>> 0;
  for (let i = 0; i < seed.length; i++) {
    h ^= seed.charCodeAt(i);
    h = Math.imul(h, 16777619) >>> 0;
  }
  h ^= h >>> 16;
  h = Math.imul(h, 0x85ebca6b) >>> 0;
  h ^= h >>> 13;
  h = Math.imul(h, 0xc2b2ae35) >>> 0;
  h ^= h >>> 16;
  return Math.min(1 - 1e-7, Math.max(1e-7, (h >>> 0) / 4294967296));
}

export function getPrimaryVideoMedia(post: PostItem) {
  return post.media.find((m) => m.mediaType === 'video' && Boolean(m.url)) || null;
}

export function getPostMediaKind(post: PostItem): HomeMediaKind | null {
  const vid = getPrimaryVideoMedia(post);
  if (!vid) return null;
  return (vid.caption || '').trim().toLowerCase() === 'reel' ? 'reel' : 'video';
}

function getClipTitle(post: PostItem, kind: HomeMediaKind): string {
  const firstLine = post.content.trim().split('\n')[0]?.trim();
  if (firstLine) return firstLine;
  return kind === 'reel' ? `Reel by ${post.author.fullName}` : `Video by ${post.author.fullName}`;
}

function formatDurationClock(sec: number): string {
  if (!Number.isFinite(sec) || sec <= 0) return '0:00';
  const total = Math.floor(sec);
  const hours = Math.floor(total / 3600);
  const minutes = Math.floor((total % 3600) / 60);
  const seconds = total % 60;
  if (hours > 0) {
    return `${hours}:${minutes.toString().padStart(2, '0')}:${seconds.toString().padStart(2, '0')}`;
  }
  return `${minutes}:${seconds.toString().padStart(2, '0')}`;
}

function chunkItemsLiquid<T>(items: T[], seedPrefix: string): T[][] {
  const out: T[][] = [];
  let cursor = 0;
  let idx = 0;
  while (cursor < items.length) {
    // Liquid shelf size between 4 and 8 cards driven by refresh seed (never a fixed constant)
    const size = 4 + Math.floor(seededUnitFloat(`${seedPrefix}:size:${idx}`) * 5);
    out.push(items.slice(cursor, cursor + size));
    cursor += size;
    idx += 1;
  }
  return out;
}

function averageTopScore(items: PostItem[], scoreMap?: Record<number, number>, fallback = 50): number {
  if (!scoreMap || items.length === 0) return fallback;
  const top = items
    .slice(0, 3)
    .map((p) => scoreMap[p.id])
    .filter((v): v is number => typeof v === 'number' && Number.isFinite(v));
  if (top.length === 0) return fallback;
  return top.reduce((sum, v) => sum + v, 0) / top.length;
}

/**
 * Fully liquid, recommendation-driven homepage timeline builder.
 * No fixed positions (no hardcoded "after 2 posts, then 4, then creators after 1"):
 * reel shelves, video shelves, and creator suggestions compete with posts based on
 * recommendation score + per-viewer/per-refresh seed.
 */
export function buildHomeFeedTimeline({
  regularPosts,
  reelPosts,
  videoPosts,
  creatorsShelf,
  itemScores,
  mediaScores,
  hiddenShelves,
  dismissedShelfBanners,
  refreshSeed = 'default',
  viewerId = null,
}: {
  regularPosts: PostItem[];
  reelPosts: PostItem[];
  videoPosts: PostItem[];
  creatorsShelf?: { isHidden: boolean; score?: number } | null;
  itemScores?: Record<number, number>;
  mediaScores?: Record<number, number>;
  hiddenShelves: Set<string>;
  dismissedShelfBanners: Set<string>;
  refreshSeed?: string;
  viewerId?: number | null;
}): HomeTimelineEntry[] {
  const seedBase = `${viewerId ?? 'guest'}:${refreshSeed}`;

  const reelChunks = chunkItemsLiquid(reelPosts, `${seedBase}:reels`);
  const videoChunks = chunkItemsLiquid(videoPosts, `${seedBase}:videos`);

  type ShelfCandidate = {
    entry: HomeTimelineEntry;
    id: string;
    score: number;
  };

  const shelfCandidates: ShelfCandidate[] = [];

  reelChunks.forEach((reels, i) => {
    if (reels.length === 0) return;
    const id = `reels-${i}`;
    const isHidden = hiddenShelves.has(id);
    if (isHidden && dismissedShelfBanners.has(id)) return;
    shelfCandidates.push({
      id,
      score: averageTopScore(reels, mediaScores ?? itemScores, 48),
      entry: { type: 'shelf', key: `shelf-${id}`, id, kind: 'reel', items: reels, isHidden },
    });
  });

  videoChunks.forEach((videos, i) => {
    if (videos.length === 0) return;
    const id = `videos-${i}`;
    const isHidden = hiddenShelves.has(id);
    if (isHidden && dismissedShelfBanners.has(id)) return;
    shelfCandidates.push({
      id,
      score: averageTopScore(videos, mediaScores ?? itemScores, 46),
      entry: { type: 'shelf', key: `shelf-${id}`, id, kind: 'video', items: videos, isHidden },
    });
  });

  if (creatorsShelf) {
    shelfCandidates.push({
      id: 'creators',
      score: typeof creatorsShelf.score === 'number' && Number.isFinite(creatorsShelf.score)
        ? creatorsShelf.score
        : 44,
      entry: { type: 'creators', key: 'shelf-creators', isHidden: creatorsShelf.isHidden },
    });
  }

  // Weighted random ordering of shelves by recommendation strength + refresh seed
  const maxShelfScore = shelfCandidates.reduce((m, s) => Math.max(m, s.score), 0);
  const orderedShelves = shelfCandidates
    .map((cand) => {
      const shifted = Math.max(-4, Math.min(0, (cand.score - maxShelfScore) / 35));
      const weight = Math.max(0.05, Math.exp(shifted));
      const u = seededUnitFloat(`${seedBase}:shelf-order:${cand.id}`);
      const priority = Math.log(u) / weight;
      return { cand, priority };
    })
    .sort((a, b) => b.priority - a.priority || a.cand.id.localeCompare(b.cand.id))
    .map((x) => x.cand);

  // Average post score to calibrate liquid gaps between shelves (stronger shelf pulls closer)
  const avgPostScore = averageTopScore(regularPosts.slice(0, 8), itemScores, 45);

  const timeline: HomeTimelineEntry[] = [];
  let postCursor = 0;
  let shelfCursor = 0;

  while (postCursor < regularPosts.length && shelfCursor < orderedShelves.length) {
    const nextShelf = orderedShelves[shelfCursor];
    const remainingPosts = regularPosts.length - postCursor;
    const scoreBias = Math.max(-1.5, Math.min(1.5, (avgPostScore - nextShelf.score) / 25));
    const draw = seededUnitFloat(`${seedBase}:gap:${shelfCursor}:${nextShelf.id}`);
    // Liquid post run length between shelves: naturally 1 to 6 posts (e.g., 5 posts -> reel -> 2 posts -> video)
    const rawGap = Math.round(1 + draw * 4 + scoreBias);
    const gap = Math.max(1, Math.min(6, rawGap));
    const emitCount = Math.min(gap, remainingPosts);

    for (let k = 0; k < emitCount; k++) {
      const post = regularPosts[postCursor];
      timeline.push({ type: 'post', key: `post-${post.id}`, post });
      postCursor += 1;
    }

    timeline.push(nextShelf.entry);
    shelfCursor += 1;
  }

  while (postCursor < regularPosts.length) {
    const post = regularPosts[postCursor];
    timeline.push({ type: 'post', key: `post-${post.id}`, post });
    postCursor += 1;
  }

  while (shelfCursor < orderedShelves.length) {
    timeline.push(orderedShelves[shelfCursor].entry);
    shelfCursor += 1;
  }

  return timeline;
}

function ReelsShelfGlyph() {
  return (
    <svg
      viewBox="0 0 24 24"
      className="h-[22px] w-[22px] shrink-0 text-[var(--fb-ink)]"
      fill="none"
      aria-hidden="true"
    >
      <rect x="2.5" y="3.5" width="19" height="17" rx="4.2" fill="currentColor" />
      <path
        d="M2.5 8.6h19"
        stroke="var(--fb-surface)"
        strokeWidth="1.7"
      />
      <path
        d="M8.3 3.5l2.2 5.1M13.9 3.5l2.2 5.1"
        stroke="var(--fb-surface)"
        strokeWidth="1.7"
        strokeLinecap="round"
      />
      <path
        d="M10.2 11.45v5.3a.55.55 0 0 0 .84.47l4.38-2.65a.55.55 0 0 0 0-.94l-4.38-2.65a.55.55 0 0 0-.84.47Z"
        fill="var(--fb-surface)"
      />
    </svg>
  );
}

function VideosShelfGlyph() {
  return <WatchVideoIcon className="h-[22px] w-[22px] shrink-0 text-[var(--fb-ink)]" />;
}

function StaticMediaPoster({
  thumbnailUrl,
  mediaUrl,
  alt,
}: {
  thumbnailUrl?: string;
  mediaUrl: string;
  alt: string;
}) {
  const [imgFailed, setImgFailed] = useState(false);

  useEffect(() => {
    setImgFailed(false);
  }, [thumbnailUrl]);

  if (thumbnailUrl && !imgFailed) {
    return (
      <img
        src={thumbnailUrl}
        alt={alt}
        loading="lazy"
        decoding="async"
        referrerPolicy="no-referrer"
        onError={() => setImgFailed(true)}
        className="h-full w-full object-cover transition-transform duration-200 ease-out group-hover:scale-[1.02] motion-reduce:transition-none motion-reduce:group-hover:scale-100"
      />
    );
  }

  return (
    <video
      src={`${mediaUrl}#t=0.1`}
      muted
      playsInline
      preload="metadata"
      aria-label={alt}
      className="pointer-events-none h-full w-full object-cover transition-transform duration-200 ease-out group-hover:scale-[1.02] motion-reduce:transition-none motion-reduce:group-hover:scale-100"
    />
  );
}

export function HomeMediaShelf({
  shelfId,
  kind,
  items,
  isHidden,
  onOpenItem,
  onSeeAll,
  onHideShelf,
  onUndoHideShelf,
  onDismissHiddenBanner,
  onOpenAuthor,
  onOpenCardMenu,
}: {
  shelfId: string;
  kind: HomeMediaKind;
  items: PostItem[];
  isHidden: boolean;
  onOpenItem: (post: PostItem, kind: HomeMediaKind) => void;
  onSeeAll: (kind: HomeMediaKind) => void;
  onHideShelf: (shelfId: string) => void;
  onUndoHideShelf: (shelfId: string) => void;
  onDismissHiddenBanner: (shelfId: string) => void;
  onOpenAuthor: (username: string) => void;
  onOpenCardMenu: (post: PostItem, kind: HomeMediaKind) => void;
}) {
  const railRef = useRef<HTMLDivElement | null>(null);
  const headerMenuRef = useRef<HTMLDivElement | null>(null);
  const [canScrollLeft, setCanScrollLeft] = useState(false);
  const [canScrollRight, setCanScrollRight] = useState(false);
  const [headerMenuOpen, setHeaderMenuOpen] = useState(false);

  const updateScrollEdges = useCallback(() => {
    const el = railRef.current;
    if (!el) return;
    const maxScroll = el.scrollWidth - el.clientWidth;
    setCanScrollLeft(el.scrollLeft > 8);
    setCanScrollRight(maxScroll - el.scrollLeft > 8);
  }, []);

  useEffect(() => {
    if (isHidden) return;
    updateScrollEdges();
    const el = railRef.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(updateScrollEdges);
    observer.observe(el);
    return () => observer.disconnect();
  }, [isHidden, items.length, updateScrollEdges]);

  useEffect(() => {
    if (!headerMenuOpen) return;
    const handlePointerDown = (event: PointerEvent) => {
      if (headerMenuRef.current && !headerMenuRef.current.contains(event.target as Node)) {
        setHeaderMenuOpen(false);
      }
    };
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setHeaderMenuOpen(false);
    };
    document.addEventListener('pointerdown', handlePointerDown);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('pointerdown', handlePointerDown);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [headerMenuOpen]);

  const scrollRail = (direction: -1 | 1) => {
    const el = railRef.current;
    if (!el) return;
    const distance = Math.max(220, Math.round(el.clientWidth * 0.8));
    el.scrollBy({ left: direction * distance, behavior: 'smooth' });
  };

  const titleLabel = kind === 'reel' ? 'Reels' : 'Videos';
  const seeAllLabel = kind === 'reel' ? 'See all reels' : 'See all videos';

  if (isHidden) {
    return (
      <Card flushMobile className="flex items-center justify-between gap-3 px-3.5 py-2.5 sm:rounded-xl sm:px-4">
        <p className="min-w-0 truncate text-[0.875rem] font-medium text-[#65676B] dark:text-[#B0B3B8]">
          {titleLabel} hidden for now
        </p>
        <div className="flex shrink-0 items-center gap-1">
          <button
            type="button"
            onClick={() => onUndoHideShelf(shelfId)}
            className="min-h-[36px] rounded-lg px-2.5 text-[0.875rem] font-semibold text-[#0866FF] transition-colors hover:bg-[#EBF5FF] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0866FF] dark:text-[#5AA7FF] dark:hover:bg-[#263951]"
          >
            Undo
          </button>
          <button
            type="button"
            onClick={() => onDismissHiddenBanner(shelfId)}
            aria-label={`Dismiss hidden ${titleLabel.toLowerCase()} message`}
            className="flex h-9 w-9 items-center justify-center rounded-full text-[#65676B] transition-colors hover:bg-[#F0F2F5] hover:text-[#050505] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0866FF] dark:text-[#B0B3B8] dark:hover:bg-[#3A3B3C] dark:hover:text-[#E4E6EB]"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      </Card>
    );
  }

  const arrowVerticalPos =
    kind === 'reel' ? 'top-1/2' : 'top-[71px] sm:top-[78px]';

  return (
    <Card flushMobile className="relative overflow-visible pb-4 pt-3 sm:rounded-xl sm:pb-4 sm:pt-3">
      {/* Shelf Header */}
      <div className="flex items-center justify-between px-[var(--apk-card-px)] pb-2.5 sm:px-4 sm:pb-2.5">
        <h2 className="m-0">
          <button
            type="button"
            onClick={() => onSeeAll(kind)}
            className="inline-flex min-h-[40px] items-center gap-2 rounded-lg pr-2 text-left transition-opacity hover:opacity-80 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0866FF]"
          >
            {kind === 'reel' ? <ReelsShelfGlyph /> : <VideosShelfGlyph />}
            <span className="whitespace-nowrap text-[length:var(--apk-shelf-title-size)] font-bold tracking-[-0.02em] text-[var(--fb-ink)]">
              {titleLabel}
            </span>
          </button>
        </h2>

        <div ref={headerMenuRef} className="relative">
          <button
            type="button"
            aria-label={`${titleLabel} section options`}
            aria-haspopup="menu"
            aria-expanded={headerMenuOpen}
            onClick={() => setHeaderMenuOpen((open) => !open)}
            className="-mr-1.5 flex h-10 w-10 items-center justify-center rounded-full text-[#65676B] transition-colors hover:bg-[#F0F2F5] hover:text-[#050505] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0866FF] dark:text-[#B0B3B8] dark:hover:bg-[#3A3B3C] dark:hover:text-[#E4E6EB]"
          >
            <MoreHorizontal className="h-5 w-5" />
          </button>

          {headerMenuOpen && (
            <div
              role="menu"
              className="absolute right-0 top-full z-30 mt-1 w-48 overflow-hidden rounded-xl border border-[#E4E6EB] bg-white p-1 shadow-lg dark:border-[#3E4042] dark:bg-[#242526]"
            >
              <button
                type="button"
                role="menuitem"
                onClick={() => {
                  setHeaderMenuOpen(false);
                  onSeeAll(kind);
                }}
                className="flex min-h-[42px] w-full items-center gap-2.5 rounded-lg px-3 py-2 text-left text-[0.875rem] font-semibold text-[#050505] transition-colors hover:bg-[#F0F2F5] dark:text-[#E4E6EB] dark:hover:bg-[#3A3B3C]"
              >
                <Play className="h-4 w-4 shrink-0 text-[#65676B] dark:text-[#B0B3B8]" />
                <span>{seeAllLabel}</span>
              </button>
              <button
                type="button"
                role="menuitem"
                onClick={() => {
                  setHeaderMenuOpen(false);
                  onHideShelf(shelfId);
                }}
                className="flex min-h-[42px] w-full items-center gap-2.5 rounded-lg px-3 py-2 text-left text-[0.875rem] font-semibold text-[#050505] transition-colors hover:bg-[#F0F2F5] dark:text-[#E4E6EB] dark:hover:bg-[#3A3B3C]"
              >
                <EyeOff className="h-4 w-4 shrink-0 text-[#65676B] dark:text-[#B0B3B8]" />
                <span>Hide for now</span>
              </button>
            </div>
          )}
        </div>
      </div>

      {/* Horizontal Carousel Rail */}
      <div className="relative">
        <div
          ref={railRef}
          onScroll={updateScrollEdges}
          className="flex snap-x snap-mandatory gap-3 overflow-x-auto scroll-smooth px-[var(--apk-card-px)] no-scrollbar sm:gap-2.5 sm:px-4"
        >
          {items.map((post) => {
            const video = getPrimaryVideoMedia(post);
            if (!video) return null;
            const title = getClipTitle(post, kind);
            const views = post.viewCount ?? 0;

            if (kind === 'reel') {
              return (
                <article
                  key={post.id}
                  className="group relative w-[9.5rem] shrink-0 snap-start sm:w-[10.5rem]"
                >
                  <button
                    type="button"
                    onClick={() => onOpenItem(post, 'reel')}
                    aria-label={`Watch reel: ${title}`}
                    className="relative block aspect-[9/16] w-full overflow-hidden rounded-2xl bg-[#0B1120] ring-1 ring-black/[0.06] transition-transform duration-150 active:scale-[0.985] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--fb-blue)] dark:ring-white/[0.08]"
                  >
                    <StaticMediaPoster
                      thumbnailUrl={video.thumbnailUrl}
                      mediaUrl={video.url}
                      alt={title}
                    />
                    <div
                      className="pointer-events-none absolute inset-x-0 top-0 h-14 bg-gradient-to-b from-black/35 via-black/10 to-transparent"
                      aria-hidden="true"
                    />
                    <div
                      className="pointer-events-none absolute inset-x-0 bottom-0 h-20 bg-gradient-to-t from-black/75 via-black/28 to-transparent"
                      aria-hidden="true"
                    />
                    <div className="pointer-events-none absolute inset-x-0 bottom-0 px-2.5 pb-2.5 pt-2 text-left text-white">
                      <p className="inline-flex max-w-full items-center gap-1 truncate text-[0.8125rem] font-semibold leading-tight drop-shadow-[0_1px_2px_rgba(0,0,0,0.65)]">
                        <span className="truncate">{post.author.fullName}</span>
                        {post.author.isVerified && <VerifiedBadge size="xs" />}
                      </p>
                      <p className="mt-0.5 flex items-center gap-1 text-[0.75rem] font-medium text-white/90 font-mono-tabular drop-shadow-[0_1px_2px_rgba(0,0,0,0.65)]">
                        <Play className="h-3 w-3 shrink-0 fill-white stroke-white" aria-hidden="true" />
                        <span>{formatCompactCount(views)}</span>
                      </p>
                    </div>
                  </button>

                  <button
                    type="button"
                    aria-label={`More options for ${title}`}
                    onClick={(event) => {
                      event.stopPropagation();
                      onOpenCardMenu(post, 'reel');
                    }}
                    className="absolute right-0.5 top-0.5 z-10 flex h-10 w-10 items-center justify-center rounded-full text-white transition-colors hover:bg-black/25 active:scale-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white"
                  >
                    <MoreVertical className="h-[19px] w-[19px] stroke-[2.4] drop-shadow-[0_1px_3px_rgba(0,0,0,0.9)]" />
                  </button>
                </article>
              );
            }

            return (
              <article
                key={post.id}
                className="group w-[16.5rem] shrink-0 snap-start sm:w-[18rem]"
              >
                <button
                  type="button"
                  onClick={() => onOpenItem(post, 'video')}
                  aria-label={`Watch video: ${title}`}
                  className="relative block aspect-video w-full overflow-hidden rounded-2xl bg-[#0B1120] ring-1 ring-black/[0.06] transition-transform duration-150 active:scale-[0.985] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--fb-blue)] dark:ring-white/[0.08]"
                >
                  <StaticMediaPoster
                    thumbnailUrl={video.thumbnailUrl}
                    mediaUrl={video.url}
                    alt={title}
                  />
                  {video.durationSec && video.durationSec > 0 ? (
                    <span className="pointer-events-none absolute bottom-1.5 right-1.5 rounded bg-black/80 px-1.5 py-0.5 text-[0.75rem] font-semibold leading-none tracking-tight text-white font-mono-tabular">
                      {formatDurationClock(video.durationSec)}
                    </span>
                  ) : null}
                </button>

                <div className="mt-2 flex items-start gap-2.5">
                  <button
                    type="button"
                    onClick={() => onOpenAuthor(post.author.username)}
                    aria-label={`View ${post.author.fullName}'s profile`}
                    className="mt-0.5 shrink-0 rounded-full focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--fb-blue)]"
                  >
                    <Avatar src={post.author.avatarUrl} name={post.author.fullName} size="sm" />
                  </button>

                  <button
                    type="button"
                    onClick={() => onOpenItem(post, 'video')}
                    className="min-w-0 flex-1 overflow-hidden text-left focus-visible:outline-none"
                  >
                    <h3 className="truncate text-[length:var(--apk-post-author-sm-size)] font-bold leading-[1.3] text-[var(--fb-ink)]">
                      {title}
                    </h3>
                    <p className="mt-0.5 flex items-center truncate text-[length:var(--apk-post-meta-sm-size)] leading-snug text-[var(--fb-ink-muted)]">
                      <span className="inline-flex max-w-[8.5rem] items-center gap-1 truncate">
                        <span className="truncate">{post.author.fullName}</span>
                        {post.author.isVerified && <VerifiedBadge size="xs" />}
                      </span>
                      <span className="mx-1 shrink-0" aria-hidden="true">·</span>
                      <span className="font-mono-tabular">
                        {formatCompactCount(views)} {views === 1 ? 'view' : 'views'}
                      </span>
                      <span className="mx-1" aria-hidden="true">·</span>
                      <span>{formatRelativeTime(post.createdAt)}</span>
                    </p>
                  </button>

                  <button
                    type="button"
                    aria-label={`More options for ${title}`}
                    onClick={() => onOpenCardMenu(post, 'video')}
                    className="-mr-2 -mt-1 flex h-10 w-10 shrink-0 items-center justify-center rounded-full text-[#65676B] transition-colors hover:bg-[#F0F2F5] hover:text-[#050505] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0866FF] dark:text-[#B0B3B8] dark:hover:bg-[#3A3B3C] dark:hover:text-[#E4E6EB]"
                  >
                    <MoreVertical className="h-[18px] w-[18px]" />
                  </button>
                </div>
              </article>
            );
          })}
        </div>

        {/* Floating Edge Scroll Arrows (tablet & desktop) */}
        <button
          type="button"
          aria-label={`Scroll ${titleLabel.toLowerCase()} left`}
          tabIndex={canScrollLeft ? 0 : -1}
          onClick={() => scrollRail(-1)}
          className={`absolute left-2.5 z-20 hidden h-11 w-11 items-center justify-center rounded-full border border-black/[0.08] bg-white text-[#65676B] shadow-md transition-[opacity,transform] duration-200 ease-out hover:bg-[#F5F6F7] hover:text-[#050505] active:[transform:translate3d(0,-50%,0)_scale(0.94)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0866FF] motion-reduce:transition-none dark:border-white/[0.12] dark:bg-[#2F3031] dark:text-[#E4E6EB] dark:hover:bg-[#3E4042] sm:flex ${arrowVerticalPos} ${
            canScrollLeft
              ? 'opacity-100 [transform:translate3d(0,-50%,0)_scale(1)]'
              : 'pointer-events-none opacity-0 [transform:translate3d(0,-50%,0)_scale(0.9)]'
          }`}
        >
          <ChevronLeft className="h-5 w-5 stroke-[2.2]" />
        </button>

        <button
          type="button"
          aria-label={`Scroll ${titleLabel.toLowerCase()} right`}
          tabIndex={canScrollRight ? 0 : -1}
          onClick={() => scrollRail(1)}
          className={`absolute right-2.5 z-20 hidden h-11 w-11 items-center justify-center rounded-full border border-black/[0.08] bg-white text-[#65676B] shadow-md transition-[opacity,transform] duration-200 ease-out hover:bg-[#F5F6F7] hover:text-[#050505] active:[transform:translate3d(0,-50%,0)_scale(0.94)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0866FF] motion-reduce:transition-none dark:border-white/[0.12] dark:bg-[#2F3031] dark:text-[#E4E6EB] dark:hover:bg-[#3E4042] sm:flex ${arrowVerticalPos} ${
            canScrollRight
              ? 'opacity-100 [transform:translate3d(0,-50%,0)_scale(1)]'
              : 'pointer-events-none opacity-0 [transform:translate3d(0,-50%,0)_scale(0.9)]'
          }`}
        >
          <ChevronRight className="h-5 w-5 stroke-[2.2]" />
        </button>
      </div>
    </Card>
  );
}

export function HomeMediaActionSheet({
  target,
  isSaved,
  saving,
  onClose,
  onWatch,
  onToggleSave,
  onOpenAuthor,
  onNotInterested,
}: {
  target: { post: PostItem; kind: HomeMediaKind } | null;
  isSaved: boolean;
  saving: boolean;
  onClose: () => void;
  onWatch: (post: PostItem, kind: HomeMediaKind) => void;
  onToggleSave: (post: PostItem) => void;
  onOpenAuthor: (username: string) => void;
  onNotInterested: (postId: number) => void;
}) {
  useEffect(() => {
    if (!target) return;
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose();
    };
    document.addEventListener('keydown', handleKeyDown);
    return () => document.removeEventListener('keydown', handleKeyDown);
  }, [target, onClose]);

  if (!target) return null;
  const { post, kind } = target;
  const video = getPrimaryVideoMedia(post);
  const title = getClipTitle(post, kind);
  const formatWord = kind === 'reel' ? 'reel' : 'video';

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={`Options for ${title}`}
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
      className="fixed inset-0 z-50 flex items-end justify-center bg-black/45 p-0 backdrop-blur-[1px] sm:items-center sm:p-4"
    >
      <div className="w-full overflow-hidden rounded-t-2xl bg-white pb-[max(0.75rem,env(safe-area-inset-bottom))] shadow-2xl dark:bg-[#242526] sm:max-w-[360px] sm:rounded-2xl sm:pb-2">
        <div className="mx-auto mt-2.5 h-1 w-10 rounded-full bg-[#CED0D4] dark:bg-[#4E4F50] sm:hidden" aria-hidden="true" />

        <div className="flex items-center gap-3 border-b border-[#E4E6EB] px-4 py-3 dark:border-[#3E4042]">
          {video && (
            <div
              className={`shrink-0 overflow-hidden rounded-lg bg-[#18191A] ${
                kind === 'reel' ? 'aspect-[9/16] w-9' : 'aspect-video w-16'
              }`}
            >
              <StaticMediaPoster
                thumbnailUrl={video.thumbnailUrl}
                mediaUrl={video.url}
                alt={title}
              />
            </div>
          )}
          <div className="min-w-0 flex-1">
            <p className="truncate text-[0.875rem] font-bold text-[#050505] dark:text-[#E4E6EB]">
              {title}
            </p>
            <p className="inline-flex max-w-full items-center gap-1 truncate text-[0.8125rem] text-[#65676B] dark:text-[#B0B3B8]">
              <span className="truncate">{post.author.fullName}</span>
              {post.author.isVerified && <VerifiedBadge size="xs" />}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close options"
            className="-mr-1.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-[#65676B] transition-colors hover:bg-[#F0F2F5] hover:text-[#050505] dark:text-[#B0B3B8] dark:hover:bg-[#3A3B3C] dark:hover:text-[#E4E6EB]"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="p-2">
          <button
            type="button"
            onClick={() => {
              onClose();
              onWatch(post, kind);
            }}
            className="flex min-h-[48px] w-full items-center gap-3 rounded-xl px-3 text-left text-[0.9375rem] font-semibold text-[#050505] transition-colors hover:bg-[#F0F2F5] dark:text-[#E4E6EB] dark:hover:bg-[#3A3B3C]"
          >
            <Play className="h-5 w-5 shrink-0 text-[#65676B] dark:text-[#B0B3B8]" />
            <span>Watch now</span>
          </button>

          <button
            type="button"
            disabled={saving}
            onClick={() => onToggleSave(post)}
            className="flex min-h-[48px] w-full items-center gap-3 rounded-xl px-3 text-left text-[0.9375rem] font-semibold text-[#050505] transition-colors hover:bg-[#F0F2F5] disabled:opacity-60 dark:text-[#E4E6EB] dark:hover:bg-[#3A3B3C]"
          >
            <Bookmark
              className={`h-5 w-5 shrink-0 ${
                isSaved
                  ? 'fill-[#0866FF] text-[#0866FF] dark:fill-[#5AA7FF] dark:text-[#5AA7FF]'
                  : 'text-[#65676B] dark:text-[#B0B3B8]'
              }`}
            />
            <span>{isSaved ? `Remove saved ${formatWord}` : `Save ${formatWord}`}</span>
          </button>

          <button
            type="button"
            onClick={() => {
              onClose();
              onOpenAuthor(post.author.username);
            }}
            className="flex min-h-[48px] w-full items-center gap-3 rounded-xl px-3 text-left text-[0.9375rem] font-semibold text-[#050505] transition-colors hover:bg-[#F0F2F5] dark:text-[#E4E6EB] dark:hover:bg-[#3A3B3C]"
          >
            <User className="h-5 w-5 shrink-0 text-[#65676B] dark:text-[#B0B3B8]" />
            <span>View creator profile</span>
          </button>

          <button
            type="button"
            onClick={() => {
              onClose();
              onNotInterested(post.id);
            }}
            className="flex min-h-[48px] w-full items-center gap-3 rounded-xl px-3 text-left text-[0.9375rem] font-semibold text-[#050505] transition-colors hover:bg-[#F0F2F5] dark:text-[#E4E6EB] dark:hover:bg-[#3A3B3C]"
          >
            <EyeOff className="h-5 w-5 shrink-0 text-[#65676B] dark:text-[#B0B3B8]" />
            <span>Not interested</span>
          </button>
        </div>
      </div>
    </div>
  );
}
