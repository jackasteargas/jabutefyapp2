import React, { useEffect, useRef, useState } from 'react';
import { triggerHapticLight } from '../../lib/haptics';

const TRIGGER_PX = 62;
const MAX_PULL_PX = 94;
const RING_RADIUS = 10;
const RING_CIRCUMFERENCE = 2 * Math.PI * RING_RADIUS;

function shouldIgnoreTarget(target: EventTarget | null): boolean {
  let el = target as HTMLElement | null;
  while (el && el !== document.body) {
    const tag = el.tagName;
    if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || tag === 'OPTION') {
      return true;
    }
    if (el.getAttribute('role') === 'dialog' || el.dataset.noPullRefresh === 'true') {
      return true;
    }
    if (el.scrollTop > 0 && el.scrollHeight > el.clientHeight + 4) {
      const style = window.getComputedStyle(el);
      if (style.overflowY === 'auto' || style.overflowY === 'scroll') {
        return true;
      }
    }
    el = el.parentElement;
  }
  return false;
}

export function PullToRefresh({
  onRefresh,
  externalRefreshing = false,
  enabled = true,
  children,
}: {
  onRefresh: () => Promise<unknown>;
  externalRefreshing?: boolean;
  enabled?: boolean;
  children: React.ReactNode;
}) {
  const [pullY, setPullY] = useState(0);
  const [dragging, setDragging] = useState(false);
  const [internalRefreshing, setInternalRefreshing] = useState(false);

  const startRef = useRef<{ x: number; y: number; locked: 'none' | 'pull' | 'reject'; thresholdHaptic?: boolean } | null>(null);
  const pullRef = useRef(0);
  const rafRef = useRef<number | null>(null);
  const refreshing = internalRefreshing || externalRefreshing;

  useEffect(() => {
    return () => {
      if (rafRef.current !== null) window.cancelAnimationFrame(rafRef.current);
    };
  }, []);

  const schedulePullUpdate = (next: number) => {
    pullRef.current = next;
    if (rafRef.current !== null) return;
    rafRef.current = window.requestAnimationFrame(() => {
      rafRef.current = null;
      setPullY(pullRef.current);
    });
  };

  const handleTouchStart = (e: React.TouchEvent<HTMLDivElement>) => {
    if (!enabled || refreshing || e.touches.length !== 1) return;
    if (window.scrollY > 1) return;
    if (shouldIgnoreTarget(e.target)) return;
    const t = e.touches[0];
    startRef.current = { x: t.clientX, y: t.clientY, locked: 'none' };
  };

  const handleTouchMove = (e: React.TouchEvent<HTMLDivElement>) => {
    const start = startRef.current;
    if (!start || !enabled || refreshing || e.touches.length !== 1) return;
    const t = e.touches[0];
    const dx = t.clientX - start.x;
    const dy = t.clientY - start.y;

    if (start.locked === 'none') {
      if (dy < -4 || Math.abs(dx) > Math.abs(dy) * 1.15 || window.scrollY > 1) {
        start.locked = 'reject';
        return;
      }
      if (dy > 8 && dy > Math.abs(dx) * 1.45) {
        start.locked = 'pull';
        setDragging(true);
      } else {
        return;
      }
    }

    if (start.locked !== 'pull') return;

    if (dy <= 0) {
      schedulePullUpdate(0);
      return;
    }

    // Smooth rubber-band damping easing past trigger distance
    const damped =
      dy <= TRIGGER_PX * 2
        ? dy * 0.48
        : TRIGGER_PX * 0.96 + (dy - TRIGGER_PX * 2) * 0.18;
    const clamped = Math.min(MAX_PULL_PX, damped);
    if (clamped >= TRIGGER_PX && !start.thresholdHaptic) {
      start.thresholdHaptic = true;
      triggerHapticLight();
    }
    schedulePullUpdate(clamped);
  };

  const finishDrag = async () => {
    const start = startRef.current;
    startRef.current = null;
    if (!start || start.locked !== 'pull') {
      setDragging(false);
      return;
    }
    const releasedAt = pullRef.current;
    setDragging(false);

    if (releasedAt >= TRIGGER_PX) {
      setInternalRefreshing(true);
      pullRef.current = 52;
      setPullY(52);
      try {
        await onRefresh();
      } finally {
        setInternalRefreshing(false);
        pullRef.current = 0;
        setPullY(0);
      }
    } else {
      pullRef.current = 0;
      setPullY(0);
    }
  };

  const displayOffset = externalRefreshing && pullY < 50 ? 50 : pullY;
  const progress = Math.min(1, displayOffset / TRIGGER_PX);
  const strokeOffset = RING_CIRCUMFERENCE * (1 - Math.max(0.14, progress * 0.86));
  const showIndicator = displayOffset > 3 || refreshing;

  return (
    <div
      onTouchStart={handleTouchStart}
      onTouchMove={handleTouchMove}
      onTouchEnd={finishDrag}
      onTouchCancel={finishDrag}
      className="relative"
    >
      {/* Floating circular progress arc revealed on top overscroll */}
      <div
        aria-live="polite"
        aria-label={refreshing ? 'Refreshing feed' : undefined}
        style={{
          opacity: showIndicator ? Math.min(1, progress * 1.35) : 0,
          transform: `translate3d(-50%, ${Math.max(-18, displayOffset - 40)}px, 0) scale(${
            refreshing ? 1 : 0.72 + progress * 0.28
          })`,
          transition: dragging
            ? 'none'
            : 'transform 220ms cubic-bezier(0.22, 1, 0.36, 1), opacity 180ms ease-out',
        }}
        className="pointer-events-none absolute left-1/2 top-0 z-20 flex h-9 w-9 items-center justify-center rounded-full bg-[var(--fb-surface)] shadow-[0_3px_12px_rgba(15,36,74,0.16)] ring-1 ring-[var(--fb-border)] dark:shadow-[0_4px_14px_rgba(0,0,0,0.45)]"
      >
        <svg
          viewBox="0 0 26 26"
          className={`h-5 w-5 ${refreshing ? 'animate-spin' : ''}`}
          style={
            refreshing
              ? undefined
              : { transform: `rotate(${Math.round(progress * 270 - 90)}deg)` }
          }
          aria-hidden="true"
        >
          <circle
            cx="13"
            cy="13"
            r={RING_RADIUS}
            fill="none"
            stroke="currentColor"
            strokeWidth="2.4"
            className="text-black/10 dark:text-white/15"
          />
          <circle
            cx="13"
            cy="13"
            r={RING_RADIUS}
            fill="none"
            stroke="currentColor"
            strokeWidth="2.4"
            strokeLinecap="round"
            strokeDasharray={RING_CIRCUMFERENCE}
            strokeDashoffset={refreshing ? RING_CIRCUMFERENCE * 0.28 : strokeOffset}
            className={
              progress >= 1 || refreshing
                ? 'text-[#0866FF] dark:text-[#5AA7FF]'
                : 'text-[#65676B] dark:text-[#B0B3B8]'
            }
          />
        </svg>
      </div>

      <div
        style={{
          transform: displayOffset > 0 ? `translate3d(0, ${displayOffset}px, 0)` : undefined,
          transition: dragging ? 'none' : 'transform 230ms cubic-bezier(0.22, 1, 0.36, 1)',
        }}
      >
        {children}
      </div>
    </div>
  );
}
