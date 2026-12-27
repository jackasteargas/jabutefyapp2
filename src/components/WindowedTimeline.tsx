import React, { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { getCachedItemHeight, setCachedItemHeight } from '../lib/feedCache';
import { prefetchMediaToCache } from '../lib/mediaCache';
import { resolveMediaUrl } from '../lib/mobileRuntime';
import type { PostItem } from './PostCard';
import type { HomeTimelineEntry } from './HomeMediaShelf';

export const FEED_ABOVE_OVERSCAN = 1;
export const FEED_BELOW_OVERSCAN = 2;

export interface WindowRange {
  start: number;
  end: number;
}

export function computeFeedWindowRange({
  itemCount,
  firstVisible,
  lastVisible,
  aboveOverscan = FEED_ABOVE_OVERSCAN,
  belowOverscan = FEED_BELOW_OVERSCAN,
}: {
  itemCount: number;
  firstVisible: number;
  lastVisible: number;
  aboveOverscan?: number;
  belowOverscan?: number;
}): WindowRange {
  if (itemCount <= 0) return { start: 0, end: -1 };
  const clampedFirst = Math.max(0, Math.min(itemCount - 1, firstVisible));
  const clampedLast = Math.max(clampedFirst, Math.min(itemCount - 1, lastVisible));
  return {
    start: Math.max(0, clampedFirst - Math.max(0, aboveOverscan)),
    end: Math.min(itemCount - 1, clampedLast + Math.max(0, belowOverscan)),
  };
}

export function estimateTimelineItemHeight(entry: HomeTimelineEntry): number {
  if (entry.type === 'creators') return entry.isHidden ? 68 : 265;
  if (entry.type === 'shelf') return entry.isHidden ? 68 : 315;
  const p = entry.post;
  if (p.media && p.media.length > 0) return 520;
  if (p.sharedPost || p.linkUrl) return 340;
  return 210;
}

const warmedImageUrls = new Set<string>();
const MAX_WARMED_IMAGES = 200;

function warmImageUrl(rawUrl: string | undefined) {
  if (!rawUrl || typeof window === 'undefined') return;
  const conn = (navigator as Navigator & { connection?: { saveData?: boolean } }).connection;
  if (conn?.saveData) return;

  const resolved = resolveMediaUrl(rawUrl);
  if (!resolved || warmedImageUrls.has(resolved)) return;
  if (warmedImageUrls.size >= MAX_WARMED_IMAGES) {
    const oldest = warmedImageUrls.values().next().value;
    if (oldest) warmedImageUrls.delete(oldest);
  }
  warmedImageUrls.add(resolved);
  const img = new Image();
  img.decoding = 'async';
  img.referrerPolicy = 'no-referrer';
  img.src = resolved;
}

function warmPostMediaLookahead(post: PostItem) {
  const firstMedia = post.media?.[0];
  if (firstMedia) {
    if (firstMedia.mediaType === 'video' && firstMedia.url) {
      if (firstMedia.thumbnailUrl) warmImageUrl(firstMedia.thumbnailUrl);
      void prefetchMediaToCache(firstMedia.url);
    } else if (firstMedia.url) {
      warmImageUrl(firstMedia.url);
    }
  }
  if (post.sharedPost?.media?.[0]) {
    const shared = post.sharedPost.media[0];
    if (shared.mediaType === 'video' && shared.url) {
      if (shared.thumbnailUrl) warmImageUrl(shared.thumbnailUrl);
    } else if (shared.url) {
      warmImageUrl(shared.url);
    }
  }
}

function TimelineSlot({
  entry,
  index,
  isMounted,
  showDivider,
  renderDivider,
  registerSlotRef,
  onMeasuredHeight,
  children,
}: {
  entry: HomeTimelineEntry;
  index: number;
  isMounted: boolean;
  showDivider: boolean;
  renderDivider: () => React.ReactNode;
  registerSlotRef: (index: number, el: HTMLDivElement | null) => void;
  onMeasuredHeight: (key: string, height: number) => void;
  children: React.ReactNode;
}) {
  const localRef = useRef<HTMLDivElement | null>(null);

  const setRef = useCallback(
    (node: HTMLDivElement | null) => {
      localRef.current = node;
      registerSlotRef(index, node);
    },
    [index, registerSlotRef]
  );

  useLayoutEffect(() => {
    const node = localRef.current;
    if (!node || !isMounted) return;

    let lastRecorded = getCachedItemHeight(entry.key) ?? 0;
    const record = () => {
      const h = Math.round(node.getBoundingClientRect().height);
      if (h > 0 && Math.abs(h - lastRecorded) > 2) {
        lastRecorded = h;
        setCachedItemHeight(entry.key, h);
        onMeasuredHeight(entry.key, h);
      }
    };

    record();

    if (typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(() => record());
    ro.observe(node);
    return () => ro.disconnect();
  }, [entry.key, isMounted, onMeasuredHeight]);

  if (isMounted) {
    return (
      <div ref={setRef} data-timeline-idx={index}>
        {children}
        {showDivider && renderDivider()}
      </div>
    );
  }

  const fallbackHeight = getCachedItemHeight(entry.key) ?? estimateTimelineItemHeight(entry);
  return (
    <div
      ref={setRef}
      data-timeline-idx={index}
      data-window-placeholder="true"
      aria-hidden="true"
      style={{ height: `${fallbackHeight}px` }}
      className="w-full bg-[var(--fb-surface)]/30 sm:rounded-xl"
    />
  );
}

/**
 * Bidirectional viewport windowing for the homepage timeline.
 * Renders only currently visible items, 1 item above for smooth upward scroll,
 * and strictly 2 items below the screen (with lookahead media warming).
 */
export function WindowedTimeline({
  entries,
  renderEntry,
  renderDivider,
}: {
  entries: HomeTimelineEntry[];
  renderEntry: (entry: HomeTimelineEntry, idx: number) => React.ReactNode;
  renderDivider: () => React.ReactNode;
}) {
  const slotRefs = useRef<Map<number, HTMLDivElement>>(new Map());
  const rafRef = useRef<number | null>(null);

  const [windowState, setWindowState] = useState<{
    range: WindowRange;
    lastVisible: number;
  }>(() => ({
    range: {
      start: 0,
      end: Math.min(Math.max(0, entries.length - 1), FEED_BELOW_OVERSCAN),
    },
    lastVisible: 0,
  }));

  const registerSlotRef = useCallback((index: number, el: HTMLDivElement | null) => {
    if (el) {
      slotRefs.current.set(index, el);
    } else {
      slotRefs.current.delete(index);
    }
  }, []);

  const evaluateWindow = useCallback(() => {
    rafRef.current = null;
    const count = entries.length;
    if (count === 0) {
      setWindowState((prev) =>
        prev.range.end === -1 ? prev : { range: { start: 0, end: -1 }, lastVisible: 0 }
      );
      return;
    }

    const vh =
      typeof window !== 'undefined'
        ? window.innerHeight || document.documentElement.clientHeight || 800
        : 800;

    let firstVisible = -1;
    let lastVisible = -1;

    for (let i = 0; i < count; i++) {
      const el = slotRefs.current.get(i);
      if (!el) continue;
      const rect = el.getBoundingClientRect();
      if (rect.bottom > 0 && rect.top < vh) {
        if (firstVisible === -1) firstVisible = i;
        lastVisible = i;
      } else if (firstVisible !== -1 && rect.top >= vh) {
        break;
      }
    }

    if (firstVisible === -1) {
      // Pick the slot closest to the viewport vertical center so a rapid resize/reflow
      // never jumps back to slot 0 and leaves the visible screen empty.
      const centerY = vh * 0.5;
      let closestIdx = 0;
      let closestDist = Number.POSITIVE_INFINITY;
      for (let i = 0; i < count; i++) {
        const el = slotRefs.current.get(i);
        if (!el) continue;
        const rect = el.getBoundingClientRect();
        const midY = (rect.top + rect.bottom) * 0.5;
        const dist = Math.abs(midY - centerY);
        if (dist < closestDist) {
          closestDist = dist;
          closestIdx = i;
        }
      }
      firstVisible = closestIdx;
      lastVisible = closestIdx;
    }

    const nextRange = computeFeedWindowRange({
      itemCount: count,
      firstVisible,
      lastVisible,
    });

    setWindowState((prev) => {
      if (
        prev.range.start === nextRange.start &&
        prev.range.end === nextRange.end &&
        prev.lastVisible === lastVisible
      ) {
        return prev;
      }
      return { range: nextRange, lastVisible };
    });
  }, [entries.length]);

  const scheduleEvaluation = useCallback(() => {
    if (typeof window === 'undefined') return;
    if (rafRef.current !== null) return;
    rafRef.current = window.requestAnimationFrame(evaluateWindow);
  }, [evaluateWindow]);

  const handleMeasuredHeight = useCallback(() => {
    scheduleEvaluation();
  }, [scheduleEvaluation]);

  useLayoutEffect(() => {
    evaluateWindow();
  }, [entries, evaluateWindow]);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const onScrollOrResize = () => scheduleEvaluation();
    window.addEventListener('scroll', onScrollOrResize, { passive: true });
    document.addEventListener('scroll', onScrollOrResize, { passive: true, capture: true });
    window.addEventListener('resize', onScrollOrResize, { passive: true });
    window.addEventListener('pageshow', onScrollOrResize, { passive: true });
    return () => {
      window.removeEventListener('scroll', onScrollOrResize);
      document.removeEventListener('scroll', onScrollOrResize, true);
      window.removeEventListener('resize', onScrollOrResize);
      window.removeEventListener('pageshow', onScrollOrResize);
      if (rafRef.current !== null) {
        window.cancelAnimationFrame(rafRef.current);
        rafRef.current = null;
      }
    };
  }, [scheduleEvaluation]);

  // Pre-warm media strictly for the 2 entries below the user's current screen
  useEffect(() => {
    const startIdx = Math.max(0, windowState.lastVisible + 1);
    const endIdx = Math.min(entries.length - 1, windowState.lastVisible + FEED_BELOW_OVERSCAN);
    for (let i = startIdx; i <= endIdx; i++) {
      const entry = entries[i];
      if (!entry) continue;
      if (entry.type === 'post') {
        warmPostMediaLookahead(entry.post);
      } else if (entry.type === 'shelf') {
        for (const item of entry.items.slice(0, 2)) {
          const thumb = item.media?.[0]?.thumbnailUrl;
          if (thumb) warmImageUrl(thumb);
        }
      }
    }
  }, [entries, windowState.lastVisible]);

  const { start, end } = windowState.range;

  return (
    <div className="sm:space-y-2.5">
      {entries.map((entry, idx) => {
        const isMounted = idx >= start && idx <= end;
        return (
          <TimelineSlot
            key={entry.key}
            entry={entry}
            index={idx}
            isMounted={isMounted}
            showDivider={idx < entries.length - 1}
            renderDivider={renderDivider}
            registerSlotRef={registerSlotRef}
            onMeasuredHeight={handleMeasuredHeight}
          >
            {isMounted ? renderEntry(entry, idx) : null}
          </TimelineSlot>
        );
      })}
    </div>
  );
}
