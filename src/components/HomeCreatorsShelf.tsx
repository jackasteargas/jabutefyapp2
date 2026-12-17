import React, { useCallback, useEffect, useRef, useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import {
  Check,
  ChevronLeft,
  ChevronRight,
  EyeOff,
  MoreHorizontal,
  UserPlus,
  Users,
  X,
} from 'lucide-react';
import { apiFetch } from '../lib/api';
import {
  patchAuthorFollowInCaches,
  patchUserCountsInCaches,
  type UserFollowCountsPatch,
} from '../lib/realtimeCache';
import { useAppStore } from '../store/useAppStore';
import { Card, VerifiedBadge, formatCompactCount } from './ui/Primitives';

export interface SuggestedCreator {
  id: number;
  username: string;
  fullName: string;
  avatarUrl: string;
  isVerified?: boolean;
  coverUrl?: string;
  bio?: string;
  mutualCount?: number;
  mutualAvatars?: Array<{ id: number; fullName: string; avatarUrl: string }>;
  followerCount?: number;
  friendshipStatus?: FollowState;
}

type FollowState = 'none' | 'outgoing' | 'friends' | 'incoming';

const FALLBACK_GRADIENTS = [
  'from-[#1E3A8A] via-[#2563EB] to-[#60A5FA]',
  'from-[#0F766E] via-[#0D9488] to-[#2DD4BF]',
  'from-[#4338CA] via-[#6366F1] to-[#93C5FD]',
  'from-[#9D174D] via-[#DB2777] to-[#F472B6]',
  'from-[#92400E] via-[#D97706] to-[#FBBF24]',
];

function CreatorPhoto({
  src,
  name,
  id,
}: {
  src: string;
  name: string;
  id: number;
}) {
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    setFailed(false);
  }, [src]);

  const initials = (name || 'C')
    .split(/\s+/)
    .slice(0, 2)
    .map((p) => p[0]?.toUpperCase() || '')
    .join('');

  if (src && !failed) {
    return (
      <img
        src={src}
        alt={name}
        loading="lazy"
        decoding="async"
        referrerPolicy="no-referrer"
        onError={() => setFailed(true)}
        className="h-full w-full object-cover transition-transform duration-200 ease-out group-hover:scale-[1.03] motion-reduce:transition-none motion-reduce:group-hover:scale-100"
      />
    );
  }

  const grad = FALLBACK_GRADIENTS[Math.abs(id) % FALLBACK_GRADIENTS.length];
  return (
    <div
      className={`flex h-full w-full items-center justify-center bg-gradient-to-br ${grad} text-3xl font-bold tracking-tight text-white`}
    >
      {initials || 'C'}
    </div>
  );
}

export function HomeCreatorsShelf({
  creators,
  isHidden,
  onDismissCreator,
  onHideShelf,
  onUndoHideShelf,
  onDismissHiddenBanner,
  onOpenProfile,
  onSeeAll,
}: {
  creators: SuggestedCreator[];
  isHidden: boolean;
  onDismissCreator: (creatorId: number) => void;
  onHideShelf: () => void;
  onUndoHideShelf: () => void;
  onDismissHiddenBanner: () => void;
  onOpenProfile: (username: string) => void;
  onSeeAll: () => void;
}) {
  const user = useAppStore((s) => s.user);
  const openAuthModal = useAppStore((s) => s.openAuthModal);
  const pushToast = useAppStore((s) => s.pushToast);
  const queryClient = useQueryClient();

  const railRef = useRef<HTMLDivElement | null>(null);
  const headerMenuRef = useRef<HTMLDivElement | null>(null);
  const [canScrollLeft, setCanScrollLeft] = useState(false);
  const [canScrollRight, setCanScrollRight] = useState(false);
  const [headerMenuOpen, setHeaderMenuOpen] = useState(false);
  const [followStatusById, setFollowStatusById] = useState<Record<number, FollowState>>({});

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
  }, [isHidden, creators.length, updateScrollEdges]);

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

  const followMutation = useMutation({
    mutationFn: async ({ creatorId, current }: { creatorId: number; current: FollowState }) => {
      if (current === 'friends' || current === 'outgoing') {
        return apiFetch<{ status: FollowState; counts?: UserFollowCountsPatch[] }>(
          `/api/friends/${creatorId}`,
          { method: 'DELETE' }
        );
      }
      if (current === 'incoming') {
        return apiFetch<{ status: FollowState; counts?: UserFollowCountsPatch[] }>(
          '/api/friends/respond',
          {
            method: 'POST',
            body: JSON.stringify({ requesterId: creatorId, action: 'accept' }),
          }
        );
      }
      return apiFetch<{ status: FollowState; counts?: UserFollowCountsPatch[] }>(
        '/api/friends/request',
        {
          method: 'POST',
          body: JSON.stringify({ targetUserId: creatorId }),
        }
      );
    },
    onMutate: ({ creatorId, current }) => {
      const next: FollowState =
        current === 'friends' || current === 'outgoing'
          ? 'none'
          : current === 'incoming'
            ? 'friends'
            : 'outgoing';
      setFollowStatusById((prev) => ({ ...prev, [creatorId]: next }));
      patchAuthorFollowInCaches(queryClient, creatorId, next);
      return { creatorId, prevStatus: current };
    },
    onSuccess: (res, vars) => {
      if (res?.status) {
        setFollowStatusById((prev) => ({ ...prev, [vars.creatorId]: res.status }));
        patchAuthorFollowInCaches(queryClient, vars.creatorId, res.status);
      }
      if (Array.isArray(res?.counts)) {
        patchUserCountsInCaches(queryClient, res.counts, user?.id);
      }
      queryClient.invalidateQueries({ queryKey: ['friends'] });
      queryClient.invalidateQueries({ queryKey: ['feed'] });
      queryClient.invalidateQueries({ queryKey: ['profile'] });
      queryClient.invalidateQueries({ queryKey: ['creator-insights'] });
    },
    onError: (_err, _vars, ctx) => {
      if (ctx) {
        setFollowStatusById((prev) => ({ ...prev, [ctx.creatorId]: ctx.prevStatus }));
        patchAuthorFollowInCaches(queryClient, ctx.creatorId, ctx.prevStatus);
      }
      pushToast({
        title: 'Could not update follow status',
        body: 'Please try again in a moment.',
        navTarget: 'home',
      });
    },
  });

  const scrollRail = (direction: -1 | 1) => {
    const el = railRef.current;
    if (!el) return;
    const distance = Math.max(220, Math.round(el.clientWidth * 0.8));
    el.scrollBy({ left: direction * distance, behavior: 'smooth' });
  };

  if (isHidden) {
    return (
      <Card flushMobile className="flex items-center justify-between gap-3 px-3.5 py-2.5 sm:rounded-xl sm:px-4">
        <p className="min-w-0 truncate text-[0.875rem] font-medium text-[#65676B] dark:text-[#B0B3B8]">
          Creators to follow hidden for now
        </p>
        <div className="flex shrink-0 items-center gap-1">
          <button
            type="button"
            onClick={onUndoHideShelf}
            className="min-h-[36px] rounded-lg px-2.5 text-[0.875rem] font-semibold text-[#0866FF] transition-colors hover:bg-[#EBF5FF] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0866FF] dark:text-[#5AA7FF] dark:hover:bg-[#263951]"
          >
            Undo
          </button>
          <button
            type="button"
            onClick={onDismissHiddenBanner}
            aria-label="Dismiss hidden creators message"
            className="flex h-9 w-9 items-center justify-center rounded-full text-[#65676B] transition-colors hover:bg-[#F0F2F5] hover:text-[#050505] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0866FF] dark:text-[#B0B3B8] dark:hover:bg-[#3A3B3C] dark:hover:text-[#E4E6EB]"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      </Card>
    );
  }

  if (creators.length === 0) return null;

  return (
    <Card flushMobile className="relative overflow-visible pb-4 pt-3 sm:rounded-xl sm:pb-4 sm:pt-3">
      {/* Shelf Header */}
      <div className="flex items-center justify-between px-[var(--apk-card-px)] pb-2.5 sm:px-4 sm:pb-2.5">
        <h2 className="m-0">
          <button
            type="button"
            onClick={onSeeAll}
            className="inline-flex min-h-[40px] items-center gap-2 rounded-lg pr-2 text-left transition-opacity hover:opacity-80 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0866FF]"
          >
            <Users className="h-[20px] w-[20px] shrink-0 text-[var(--fb-ink)]" />
            <span className="whitespace-nowrap text-[length:var(--apk-shelf-title-size)] font-bold tracking-[-0.02em] text-[var(--fb-ink)]">
              Creators to follow
            </span>
          </button>
        </h2>

        <div ref={headerMenuRef} className="relative">
          <button
            type="button"
            aria-label="Creators to follow options"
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
              className="absolute right-0 top-full z-30 mt-1 w-52 overflow-hidden rounded-xl border border-[#E4E6EB] bg-white p-1 shadow-lg dark:border-[#3E4042] dark:bg-[#242526]"
            >
              <button
                type="button"
                role="menuitem"
                onClick={() => {
                  setHeaderMenuOpen(false);
                  onSeeAll();
                }}
                className="flex min-h-[42px] w-full items-center gap-2.5 rounded-lg px-3 py-2 text-left text-[0.875rem] font-semibold text-[#050505] transition-colors hover:bg-[#F0F2F5] dark:text-[#E4E6EB] dark:hover:bg-[#3A3B3C]"
              >
                <Users className="h-4 w-4 shrink-0 text-[#65676B] dark:text-[#B0B3B8]" />
                <span>See all creators</span>
              </button>
              <button
                type="button"
                role="menuitem"
                onClick={() => {
                  setHeaderMenuOpen(false);
                  onHideShelf();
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
          {creators.map((creator) => {
            const status: FollowState =
              followStatusById[creator.id] ?? creator.friendshipStatus ?? 'none';
            const isFollowing = status === 'friends' || status === 'outgoing';
            const photoSrc = creator.avatarUrl || creator.coverUrl || '';
            const mutualAvatar = creator.mutualAvatars?.[0];
            const followerCount = creator.followerCount ?? 0;

            return (
              <article
                key={creator.id}
                className="group relative flex w-[11.25rem] shrink-0 snap-start flex-col overflow-hidden rounded-xl border border-[var(--fb-border)] bg-[var(--fb-surface)] shadow-[0_1px_2px_rgba(0,0,0,0.06)] sm:w-[11.75rem]"
              >
                {/* Top Photo + Dismiss X */}
                <div className="relative aspect-square w-full overflow-hidden bg-[var(--fb-surface-alt)]">
                  <button
                    type="button"
                    onClick={() => onOpenProfile(creator.username)}
                    aria-label={`View ${creator.fullName}'s profile`}
                    className="block h-full w-full focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[var(--fb-blue)]"
                  >
                    <CreatorPhoto src={photoSrc} name={creator.fullName} id={creator.id} />
                  </button>

                  <button
                    type="button"
                    onClick={() => onDismissCreator(creator.id)}
                    aria-label={`Remove ${creator.fullName} from suggestions`}
                    className="absolute right-2 top-2 z-10 flex h-8 w-8 items-center justify-center rounded-full bg-black/55 text-white backdrop-blur-[2px] transition-colors hover:bg-black/75 active:scale-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white"
                  >
                    <X className="h-4 w-4 stroke-[2.4]" />
                  </button>
                </div>

                {/* Details + Follow Button */}
                <div className="flex flex-1 flex-col justify-between p-3 sm:p-2.5">
                  <div className="min-w-0">
                    <button
                      type="button"
                      onClick={() => onOpenProfile(creator.username)}
                      className="inline-flex w-full items-center gap-1 truncate text-left text-[length:var(--apk-post-author-sm-size)] font-bold leading-snug text-[var(--fb-ink)] hover:underline focus-visible:outline-none"
                    >
                      <span className="truncate">{creator.fullName}</span>
                      {creator.isVerified && <VerifiedBadge size="xs" />}
                    </button>

                    <div className="mt-0.5 flex min-h-[1.375rem] items-center gap-1.5 text-[length:var(--apk-post-meta-sm-size)] text-[var(--fb-ink-muted)]">
                      {creator.mutualCount && creator.mutualCount > 0 ? (
                        <>
                          {mutualAvatar?.avatarUrl ? (
                            <img
                              src={mutualAvatar.avatarUrl}
                              alt=""
                              referrerPolicy="no-referrer"
                              className="h-4 w-4 shrink-0 rounded-full object-cover"
                            />
                          ) : (
                            <span className="inline-flex h-4 w-4 shrink-0 items-center justify-center rounded-full bg-[var(--fb-blue-soft)] text-[0.6875rem] font-bold text-[var(--fb-blue)]">
                              {(mutualAvatar?.fullName || 'M')[0]}
                            </span>
                          )}
                          <span className="truncate font-mono-tabular">
                            {creator.mutualCount} mutual{' '}
                            {creator.mutualCount === 1 ? 'friend' : 'friends'}
                          </span>
                        </>
                      ) : followerCount > 0 ? (
                        <span className="truncate font-mono-tabular">
                          {formatCompactCount(followerCount)}{' '}
                          {followerCount === 1 ? 'follower' : 'followers'}
                        </span>
                      ) : (
                        <span className="font-display-script truncate">@{creator.username}</span>
                      )}
                    </div>
                  </div>

                  <button
                    type="button"
                    onClick={() => {
                      if (!user) {
                        openAuthModal('Sign in to follow creators');
                        return;
                      }
                      followMutation.mutate({ creatorId: creator.id, current: status });
                    }}
                    className={`mt-3 flex min-h-[40px] w-full items-center justify-center gap-1.5 rounded-lg px-3 py-2 text-[length:var(--apk-post-meta-md-size)] font-semibold whitespace-nowrap transition-colors active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--fb-blue)] sm:mt-2.5 sm:min-h-[36px] sm:py-1.5 ${
                      isFollowing
                        ? 'bg-[var(--fb-button)] text-[var(--fb-ink-muted)] hover:bg-[var(--fb-button-hover)]'
                        : 'bg-[#E7F3FF] text-[#0866FF] hover:bg-[#D8EBFF] dark:bg-[#263951] dark:text-[#5AA7FF] dark:hover:bg-[#2F4663]'
                    }`}
                  >
                    {isFollowing ? (
                      <>
                        <Check className="h-4 w-4 shrink-0" />
                        <span>Following</span>
                      </>
                    ) : (
                      <>
                        <UserPlus className="h-4 w-4 shrink-0" />
                        <span>{status === 'incoming' ? 'Follow back' : 'Follow'}</span>
                      </>
                    )}
                  </button>
                </div>
              </article>
            );
          })}
        </div>

        {/* Floating Edge Scroll Arrows (desktop / tablet) */}
        <button
          type="button"
          aria-label="Scroll creators left"
          tabIndex={canScrollLeft ? 0 : -1}
          onClick={() => scrollRail(-1)}
          className={`absolute left-2.5 top-[96px] z-20 hidden h-11 w-11 items-center justify-center rounded-full border border-black/[0.08] bg-white text-[#65676B] shadow-md transition-[opacity,transform] duration-200 ease-out hover:bg-[#F5F6F7] hover:text-[#050505] active:[transform:translate3d(0,-50%,0)_scale(0.94)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0866FF] motion-reduce:transition-none dark:border-white/[0.12] dark:bg-[#2F3031] dark:text-[#E4E6EB] dark:hover:bg-[#3E4042] sm:flex ${
            canScrollLeft
              ? 'opacity-100 [transform:translate3d(0,-50%,0)_scale(1)]'
              : 'pointer-events-none opacity-0 [transform:translate3d(0,-50%,0)_scale(0.9)]'
          }`}
        >
          <ChevronLeft className="h-5 w-5 stroke-[2.2]" />
        </button>

        <button
          type="button"
          aria-label="Scroll creators right"
          tabIndex={canScrollRight ? 0 : -1}
          onClick={() => scrollRail(1)}
          className={`absolute right-2.5 top-[96px] z-20 hidden h-11 w-11 items-center justify-center rounded-full border border-black/[0.08] bg-white text-[#65676B] shadow-md transition-[opacity,transform] duration-200 ease-out hover:bg-[#F5F6F7] hover:text-[#050505] active:[transform:translate3d(0,-50%,0)_scale(0.94)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0866FF] motion-reduce:transition-none dark:border-white/[0.12] dark:bg-[#2F3031] dark:text-[#E4E6EB] dark:hover:bg-[#3E4042] sm:flex ${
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
