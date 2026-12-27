import React, { useEffect, useState } from 'react';
import { Loader2, Trash2, X } from 'lucide-react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { apiFetch } from '../lib/api';
import { patchPostInCaches } from '../lib/realtimeCache';
import { triggerHapticLight } from '../lib/haptics';
import { StarGlyph, StarRating } from './StarRating';

export type RatingDistribution = Record<1 | 2 | 3 | 4 | 5, number>;

const EMPTY_DISTRIBUTION: RatingDistribution = { 1: 0, 2: 0, 3: 0, 4: 0, 5: 0 };

interface RatingSummaryResponse {
  postId: number;
  ratingCount: number;
  averageRating: number;
  distribution?: Partial<RatingDistribution>;
  myRating: number | null;
  canRate: boolean;
}

interface PostRatingSheetProps {
  open: boolean;
  onClose: () => void;
  postId: number;
  isAuthor: boolean;
  isAuthenticated: boolean;
  onRequireAuth: (reason: string) => void;
  initialAverageRating: number;
  initialRatingCount: number;
  initialMyRating: number | null;
  onRatingSaved?: (data: {
    ratingCount: number;
    averageRating: number;
    myRating: number | null;
  }) => void;
}

export function PostRatingSheet({
  open,
  onClose,
  postId,
  isAuthor,
  isAuthenticated,
  onRequireAuth,
  initialAverageRating,
  initialRatingCount,
  initialMyRating,
  onRatingSaved,
}: PostRatingSheetProps) {
  const queryClient = useQueryClient();
  const [rendered, setRendered] = useState(open);
  const [visible, setVisible] = useState(false);
  const [selectedRating, setSelectedRating] = useState<number | null>(initialMyRating);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  useEffect(() => {
    if (open) {
      setRendered(true);
      setErrorMessage(null);
      setSelectedRating(initialMyRating);
      const raf = requestAnimationFrame(() => {
        requestAnimationFrame(() => setVisible(true));
      });
      return () => cancelAnimationFrame(raf);
    }
    setVisible(false);
    const timer = window.setTimeout(() => setRendered(false), 240);
    return () => window.clearTimeout(timer);
  }, [open, initialMyRating]);

  useEffect(() => {
    if (!open) return;
    document.body.style.overflow = 'hidden';
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => {
      const stillHasModal = document.querySelectorAll('[role="dialog"][aria-modal="true"]').length > 1;
      if (!stillHasModal) {
        document.body.style.overflow = '';
      }
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [open, onClose]);

  const summaryQuery = useQuery({
    queryKey: ['post-rating', postId],
    queryFn: () => apiFetch<RatingSummaryResponse>(`/api/posts/${postId}/rating`),
    enabled: open,
    staleTime: 0,
  });

  useEffect(() => {
    if (summaryQuery.data) {
      setSelectedRating(summaryQuery.data.myRating);
    }
  }, [summaryQuery.data]);

  const averageRating = summaryQuery.data?.averageRating ?? initialAverageRating;
  const ratingCount = summaryQuery.data?.ratingCount ?? initialRatingCount;
  const existingMyRating = summaryQuery.data?.myRating ?? initialMyRating;
  const distribution: RatingDistribution = {
    1: Number(summaryQuery.data?.distribution?.[1]) || 0,
    2: Number(summaryQuery.data?.distribution?.[2]) || 0,
    3: Number(summaryQuery.data?.distribution?.[3]) || 0,
    4: Number(summaryQuery.data?.distribution?.[4]) || 0,
    5: Number(summaryQuery.data?.distribution?.[5]) || 0,
  };
  const maxDistCount = Math.max(
    distribution[1],
    distribution[2],
    distribution[3],
    distribution[4],
    distribution[5],
    1
  );

  const submitMutation = useMutation({
    mutationFn: (rating: number) =>
      apiFetch<{
        postId: number;
        myRating: number;
        ratingCount: number;
        averageRating: number;
        distribution?: RatingDistribution;
      }>(`/api/posts/${postId}/rating`, {
        method: 'POST',
        body: JSON.stringify({ rating }),
      }),
    onSuccess: (data) => {
      triggerHapticLight();
      setErrorMessage(null);
      queryClient.setQueryData<RatingSummaryResponse>(['post-rating', postId], (old) => ({
        postId,
        ratingCount: data.ratingCount,
        averageRating: data.averageRating,
        distribution: data.distribution ?? old?.distribution ?? EMPTY_DISTRIBUTION,
        myRating: data.myRating,
        canRate: old?.canRate ?? true,
      }));
      patchPostInCaches(queryClient, postId, (p) => ({
        ...p,
        ratingCount: data.ratingCount,
        averageRating: data.averageRating,
        myRating: data.myRating,
      }));
      onRatingSaved?.({
        ratingCount: data.ratingCount,
        averageRating: data.averageRating,
        myRating: data.myRating,
      });
      onClose();
    },
    onError: (err: unknown) => {
      const msg =
        err instanceof Error && err.message
          ? err.message
          : 'Could not save your rating. Please try again.';
      setErrorMessage(msg);
    },
  });

  const removeMutation = useMutation({
    mutationFn: () =>
      apiFetch<{
        postId: number;
        myRating: null;
        ratingCount: number;
        averageRating: number;
        distribution?: RatingDistribution;
      }>(`/api/posts/${postId}/rating`, {
        method: 'DELETE',
      }),
    onSuccess: (data) => {
      triggerHapticLight();
      setErrorMessage(null);
      setSelectedRating(null);
      queryClient.setQueryData<RatingSummaryResponse>(['post-rating', postId], (old) => ({
        postId,
        ratingCount: data.ratingCount,
        averageRating: data.averageRating,
        distribution: data.distribution ?? EMPTY_DISTRIBUTION,
        myRating: null,
        canRate: old?.canRate ?? true,
      }));
      patchPostInCaches(queryClient, postId, (p) => ({
        ...p,
        ratingCount: data.ratingCount,
        averageRating: data.averageRating,
        myRating: null,
      }));
      onRatingSaved?.({
        ratingCount: data.ratingCount,
        averageRating: data.averageRating,
        myRating: null,
      });
      onClose();
    },
    onError: (err: unknown) => {
      const msg =
        err instanceof Error && err.message
          ? err.message
          : 'Could not remove your rating. Please try again.';
      setErrorMessage(msg);
    },
  });

  if (!rendered) return null;

  const isBusy = submitMutation.isPending || removeMutation.isPending;
  const formattedAverage =
    ratingCount > 0 ? `${Number(averageRating).toFixed(averageRating % 1 === 0 ? 1 : 2)} / 5` : 'No ratings yet';
  const formattedCount = ratingCount.toLocaleString();

  const handleSubmit = () => {
    if (isBusy) return;
    if (!isAuthenticated) {
      onClose();
      onRequireAuth('Sign in to rate posts');
      return;
    }
    if (isAuthor) {
      setErrorMessage('You cannot rate your own post.');
      return;
    }
    if (!selectedRating || selectedRating < 1 || selectedRating > 5) {
      setErrorMessage('Please choose a rating between 1 and 5 stars.');
      return;
    }
    setErrorMessage(null);
    submitMutation.mutate(selectedRating);
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby={`rate-post-title-${postId}`}
      data-no-swipe="true"
      data-no-pull-refresh="true"
      className="fixed inset-0 z-[70] flex items-end justify-center sm:items-center"
    >
      {/* Backdrop */}
      <div
        onClick={onClose}
        className={`fixed inset-0 bg-black/70 backdrop-blur-[2px] transition-opacity duration-200 ${
          visible ? 'opacity-100' : 'opacity-0'
        }`}
      />

      {/* Bottom Sheet Panel — Compact mobile sizing */}
      <div
        className={`relative z-10 max-h-[82dvh] w-full max-w-[360px] overflow-y-auto rounded-t-3xl border border-white/[0.08] bg-[var(--fb-surface)] px-4 pb-[max(1rem,env(safe-area-inset-bottom))] pt-2.5 text-[var(--fb-ink)] shadow-[0_-12px_40px_rgba(0,0,0,0.45)] transition-transform duration-250 ease-out dark:bg-[#0D0D14] sm:max-w-[380px] sm:rounded-3xl sm:pb-5 ${
          visible ? 'translate-y-0' : 'translate-y-full sm:translate-y-8 sm:opacity-0'
        }`}
      >
        {/* Drag handle */}
        <div className="mx-auto mb-2 h-1 w-8 rounded-full bg-[var(--fb-border)] sm:hidden" />

        {/* Header */}
        <div className="relative flex flex-col items-center text-center">
          <button
            type="button"
            onClick={onClose}
            aria-label="Close rating sheet"
            className="absolute right-0 top-0 flex h-7 w-7 items-center justify-center rounded-full bg-[var(--fb-button)] text-[var(--fb-ink-muted)] transition-colors hover:bg-[var(--fb-button-hover)] hover:text-[var(--fb-ink)]"
          >
            <X className="h-3.5 w-3.5" />
          </button>

          <h2
            id={`rate-post-title-${postId}`}
            className="text-[1rem] font-bold tracking-[-0.015em] text-[var(--fb-ink)]"
          >
            Rate this post
          </h2>
          <p className="mt-0.5 text-[0.78rem] text-[var(--fb-ink-muted)]">
            How would you rate this content?
          </p>
        </div>

        {/* Aggregate Stats Summary */}
        <div className="mt-3 flex items-center justify-between gap-3 rounded-xl border border-[var(--fb-border)]/70 bg-[var(--fb-surface-alt)] px-3 py-2 dark:border-white/[0.07] dark:bg-[#151520]">
          <div className="flex items-center gap-2">
            <span className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-[#A78BFA]/15">
              <StarGlyph filled={ratingCount > 0} className="h-4 w-4" />
            </span>
            <div>
              <p className="text-[0.68rem] font-medium text-[var(--fb-ink-muted)]">
                Average
              </p>
              <p className="text-[0.84rem] font-bold leading-tight font-mono-tabular text-[var(--fb-ink)]">
                {formattedAverage}
              </p>
            </div>
          </div>
          <div className="h-6 w-px bg-[var(--fb-border)]/70 dark:bg-white/[0.08]" />
          <div className="text-right">
            <p className="text-[0.68rem] font-medium text-[var(--fb-ink-muted)]">
              Total ratings
            </p>
            <p className="text-[0.84rem] font-bold leading-tight font-mono-tabular text-[var(--fb-ink)]">
              {formattedCount}
            </p>
          </div>
        </div>

        {/* Per-Rating Horizontal Distribution Bars (5★ down to 1★) */}
        <div className="mt-3 space-y-1" aria-label="Rating breakdown">
          {([5, 4, 3, 2, 1] as const).map((star) => {
            const count = distribution[star];
            const barWidthPct = ratingCount > 0 ? (count / maxDistCount) * 100 : 0;
            const isUserStar = existingMyRating === star;
            return (
              <div key={star} className="flex items-center gap-2 text-[0.72rem]">
                <span
                  className={`flex w-6 shrink-0 items-center justify-end gap-0.5 font-semibold font-mono-tabular ${
                    isUserStar ? 'text-[#A78BFA]' : 'text-[var(--fb-ink-muted)]'
                  }`}
                >
                  {star}
                  <span className="text-[#A78BFA]" aria-hidden="true">★</span>
                </span>
                <div className="relative h-2 flex-1 overflow-hidden rounded-full bg-black/[0.07] dark:bg-white/[0.08]">
                  <div
                    className="h-full rounded-full bg-gradient-to-r from-[#8B5CF6] to-[#60A5FA] transition-[width] duration-300 ease-out"
                    style={{ width: `${barWidthPct}%` }}
                  />
                </div>
                <span
                  className={`w-8 shrink-0 text-right font-mono-tabular ${
                    isUserStar ? 'font-bold text-[#A78BFA]' : 'font-medium text-[var(--fb-ink-muted)]'
                  }`}
                >
                  {count.toLocaleString()}
                </span>
              </div>
            );
          })}
        </div>

        {/* Interactive Star Selector */}
        <div className="mt-3.5">
          {isAuthor ? (
            <div className="rounded-xl border border-[var(--fb-border)]/70 bg-[var(--fb-surface-alt)]/60 px-3 py-2.5 text-center text-[0.8125rem] text-[var(--fb-ink-muted)] dark:border-white/[0.07] dark:bg-[#151520]/60">
              You cannot rate your own post.
            </div>
          ) : (
            <StarRating
              value={selectedRating}
              onChange={(val) => {
                setSelectedRating(val);
                setErrorMessage(null);
              }}
              disabled={isBusy}
              size="md"
              showLabel
            />
          )}
        </div>

        {errorMessage && (
          <div
            role="alert"
            className="mt-2 rounded-lg border border-red-500/30 bg-red-500/10 px-3 py-2 text-center text-[0.75rem] font-medium text-red-400"
          >
            {errorMessage}
          </div>
        )}

        {/* Submit / Remove / Close Actions */}
        {!isAuthor ? (
          <div className="mt-3.5 space-y-1">
            <button
              type="button"
              disabled={isBusy || !selectedRating}
              onClick={handleSubmit}
              className="flex h-10 w-full items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-[#8B5CF6] to-[#3B82F6] text-[0.875rem] font-bold text-white shadow-[0_4px_14px_rgba(139,92,246,0.3)] transition-all duration-150 hover:brightness-110 active:scale-[0.99] disabled:cursor-not-allowed disabled:opacity-50"
            >
              {submitMutation.isPending ? (
                <>
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  <span>Submitting...</span>
                </>
              ) : existingMyRating !== null ? (
                <span>Update Rating</span>
              ) : (
                <span>Submit Rating</span>
              )}
            </button>

            {existingMyRating !== null && (
              <button
                type="button"
                disabled={isBusy}
                onClick={() => removeMutation.mutate()}
                className="flex h-8 w-full items-center justify-center gap-1.5 rounded-lg text-[0.75rem] font-semibold text-[var(--fb-ink-muted)] transition-colors hover:text-red-400 disabled:opacity-50"
              >
                {removeMutation.isPending ? (
                  <Loader2 className="h-3 w-3 animate-spin" />
                ) : (
                  <Trash2 className="h-3 w-3" />
                )}
                <span>Remove rating</span>
              </button>
            )}
          </div>
        ) : (
          <button
            type="button"
            onClick={onClose}
            className="mt-3.5 flex h-10 w-full items-center justify-center rounded-xl bg-[var(--fb-button)] text-[0.875rem] font-semibold text-[var(--fb-ink)] transition-colors hover:bg-[var(--fb-button-hover)]"
          >
            Close
          </button>
        )}
      </div>
    </div>
  );
}
