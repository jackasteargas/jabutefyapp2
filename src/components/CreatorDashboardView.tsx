import React, { useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import {
  ArrowDownRight,
  ArrowLeft,
  ArrowUpRight,
  BarChart3,
  Eye,
  Film,
  Heart,
  Image as ImageIcon,
  MessageCircle,
  Minus,
  PenLine,
  RefreshCw,
  Sparkles,
  Users,
} from 'lucide-react';
import { apiFetch } from '../lib/api';
import { useAppStore } from '../store/useAppStore';
import { Avatar, formatCompactCount, formatRelativeTime } from './ui/Primitives';

interface InsightsSeriesPoint {
  date: string;
  reactions: number;
  comments: number;
  storyViews: number;
  total: number;
}

interface InsightsPostRow {
  id: number;
  content: string;
  postType: string;
  viewCount: number;
  createdAt: string;
  reactionCount: number;
  commentCount: number;
  media: {
    url: string;
    thumbnailUrl: string;
    mediaType: string;
  } | null;
}

interface InsightsResponse {
  days: number;
  startDate: string;
  endDate: string;
  totalPostsAllTime: number;
  totalPostViews: number;
  followerCount: number;
  currentPosts: number;
  previousPosts: number;
  currentViews: number;
  previousViews: number;
  viewsDeltaPct: number;
  currentReactions: number;
  previousReactions: number;
  currentComments: number;
  previousComments: number;
  currentStoryViews: number;
  previousStoryViews: number;
  currentEngagement: number;
  previousEngagement: number;
  engagementDeltaPct: number;
  series: InsightsSeriesPoint[];
  recentPosts: InsightsPostRow[];
}

function calcDeltaPct(current: number, previous: number): number {
  if (previous === 0) return current > 0 ? 100 : 0;
  return Math.round(((current - previous) / previous) * 100);
}

function DeltaReadout({ pct, label }: { pct: number; label: string }) {
  if (pct > 0) {
    return (
      <span className="inline-flex items-center gap-0.5 text-[0.75rem] font-semibold text-[#16A34A] dark:text-[#4ADE80]">
        <ArrowUpRight className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
        <span className="font-mono-tabular">+{pct}%</span>
        <span className="font-normal text-[var(--fb-ink-muted)]">{label}</span>
      </span>
    );
  }
  if (pct < 0) {
    return (
      <span className="inline-flex items-center gap-0.5 text-[0.75rem] font-semibold text-[#DC2626] dark:text-[#F87171]">
        <ArrowDownRight className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
        <span className="font-mono-tabular">{pct}%</span>
        <span className="font-normal text-[var(--fb-ink-muted)]">{label}</span>
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-1 text-[0.75rem] text-[var(--fb-ink-muted)]">
      <Minus className="h-3 w-3 shrink-0" aria-hidden="true" />
      <span>No change {label}</span>
    </span>
  );
}

function formatShortDate(isoDate: string): string {
  const parsed = new Date(`${isoDate}T00:00:00`);
  if (Number.isNaN(parsed.getTime())) return isoDate;
  return parsed.toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
}

function ActivityTrendChart({ series, days }: { series: InsightsSeriesPoint[]; days: number }) {
  const [hoveredIdx, setHoveredIdx] = useState<number | null>(null);

  const maxTotal = useMemo(
    () => Math.max(1, ...series.map((s) => s.total)),
    [series]
  );

  const totalActivity = useMemo(
    () => series.reduce((sum, item) => sum + item.total, 0),
    [series]
  );

  const activeIndex =
    hoveredIdx !== null && series[hoveredIdx]
      ? hoveredIdx
      : series.length > 0
        ? series.length - 1
        : null;
  const activePoint = activeIndex !== null ? series[activeIndex] : null;

  return (
    <section
      aria-label="Daily engagement trend"
      className="rounded-xl border border-[var(--fb-border)] bg-[var(--fb-surface)] p-4 sm:p-5"
    >
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="text-[1rem] font-bold tracking-[-0.015em] text-[var(--fb-ink)]">
            Engagement activity
          </h2>
          <p className="mt-0.5 text-[0.8125rem] text-[var(--fb-ink-muted)]">
            Daily reactions, replies, and story views over the last {days} days
          </p>
        </div>
        {activePoint && (
          <div className="flex flex-wrap items-center gap-3 rounded-lg border border-[var(--fb-border)] bg-[var(--fb-surface-alt)] px-3 py-1.5 text-[0.75rem]">
            <span className="font-semibold text-[var(--fb-ink)]">
              {formatShortDate(activePoint.date)}
            </span>
            <span className="font-mono-tabular text-[var(--fb-ink-muted)]">
              <strong className="text-[var(--fb-ink)]">{activePoint.reactions}</strong> likes
            </span>
            <span className="font-mono-tabular text-[var(--fb-ink-muted)]">
              <strong className="text-[var(--fb-ink)]">{activePoint.comments}</strong> replies
            </span>
            <span className="font-mono-tabular text-[var(--fb-ink-muted)]">
              <strong className="text-[var(--fb-ink)]">{activePoint.storyViews}</strong> story
            </span>
          </div>
        )}
      </div>

      {totalActivity === 0 ? (
        <div className="mt-4 flex flex-col items-center justify-center rounded-lg border border-dashed border-[var(--fb-border)] py-10 text-center">
          <BarChart3 className="h-7 w-7 text-[var(--fb-ink-muted)]" />
          <p className="mt-2 text-[0.875rem] font-semibold text-[var(--fb-ink)]">
            No daily interactions logged in this window
          </p>
          <p className="mt-0.5 text-[0.8125rem] text-[var(--fb-ink-muted)]">
            Publish a post, reel, or story to start building engagement momentum.
          </p>
        </div>
      ) : (
        <div className="mt-4">
          <div
            className="flex h-36 items-end gap-[3px] sm:gap-1"
            role="img"
            aria-label={`Engagement bar chart for last ${days} days`}
          >
            {series.map((point, idx) => {
              const heightPct =
                point.total === 0 ? 4 : Math.max(10, Math.round((point.total / maxTotal) * 100));
              const isSelected = activeIndex === idx;
              return (
                <button
                  key={point.date}
                  type="button"
                  onMouseEnter={() => setHoveredIdx(idx)}
                  onFocus={() => setHoveredIdx(idx)}
                  onClick={() => setHoveredIdx(idx)}
                  aria-label={`${formatShortDate(point.date)}: ${point.total} interactions`}
                  className="group flex h-full flex-1 flex-col items-center justify-end focus:outline-none"
                >
                  <span
                    style={{ height: `${heightPct}%` }}
                    className={`w-full rounded-t-sm transition-[background-color,opacity,transform] duration-150 ${
                      point.total === 0
                        ? 'bg-[var(--fb-border)]/70'
                        : isSelected
                          ? 'bg-[var(--fb-blue)]'
                          : 'bg-[var(--fb-blue)]/55 group-hover:bg-[var(--fb-blue)]/85'
                    }`}
                  />
                </button>
              );
            })}
          </div>
          <div className="mt-2 flex items-center justify-between text-[0.75rem] font-mono-tabular text-[var(--fb-ink-muted)]">
            <span>{series[0] ? formatShortDate(series[0].date) : ''}</span>
            <span>
              {series.length > 2
                ? formatShortDate(series[Math.floor(series.length / 2)].date)
                : ''}
            </span>
            <span>
              {series[series.length - 1]
                ? formatShortDate(series[series.length - 1].date)
                : ''}
            </span>
          </div>
        </div>
      )}
    </section>
  );
}

export function CreatorDashboardView() {
  const user = useAppStore((s) => s.user);
  const goBack = useAppStore((s) => s.goBack);
  const openCreate = useAppStore((s) => s.openCreate);
  const openPostInspector = useAppStore((s) => s.openPostInspector);
  const openAuthModal = useAppStore((s) => s.openAuthModal);
  const [days, setDays] = useState<7 | 28 | 90>(28);

  const insightsQuery = useQuery({
    queryKey: ['creator-insights', user?.id, days],
    queryFn: () => apiFetch<InsightsResponse>(`/api/insights/me?days=${days}`),
    enabled: Boolean(user),
  });

  if (!user) {
    return (
      <div className="mx-auto max-w-[760px] px-3 py-8">
        <div className="rounded-xl border border-[var(--fb-border)] bg-[var(--fb-surface)] p-8 text-center">
          <BarChart3 className="mx-auto h-9 w-9 text-[var(--fb-blue)]" />
          <h1 className="mt-3 text-[1.25rem] font-bold tracking-[-0.02em] text-[var(--fb-ink)]">
            Creator analytics
          </h1>
          <p className="mt-1 text-[0.875rem] text-[var(--fb-ink-muted)]">
            Sign in to view views, reach, and top-performing posts from your account.
          </p>
          <button
            type="button"
            onClick={() => openAuthModal('Sign in to view your content analytics')}
            className="mt-4 rounded-lg bg-[var(--fb-blue)] px-5 py-2.5 text-[0.875rem] font-semibold text-white hover:bg-[var(--fb-blue-hover)]"
          >
            Sign in
          </button>
        </div>
      </div>
    );
  }

  const d = insightsQuery.data;
  const reactionsDelta = d ? calcDeltaPct(d.currentReactions, d.previousReactions) : 0;
  const commentsDelta = d ? calcDeltaPct(d.currentComments, d.previousComments) : 0;
  const storyViewsDelta = d ? calcDeltaPct(d.currentStoryViews, d.previousStoryViews) : 0;
  const periodLabel = `vs prior ${days}d`;

  return (
    <div className="mx-auto w-full max-w-[920px] space-y-4 px-3 py-3 sm:px-0 sm:py-2">
      {/* Header Bar */}
      <header className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[var(--fb-border)] bg-[var(--fb-surface)] px-4 py-3.5">
        <div className="flex min-w-0 items-center gap-3">
          <button
            type="button"
            onClick={goBack}
            aria-label="Go back"
            className="hidden h-9 w-9 shrink-0 items-center justify-center rounded-full border border-[var(--fb-border)] text-[var(--fb-ink)] transition-colors hover:bg-[var(--fb-surface-alt)] md:inline-flex"
          >
            <ArrowLeft className="h-4.5 w-4.5" />
          </button>
          <Avatar src={user.avatarUrl} name={user.fullName} size="md" />
          <div className="min-w-0">
            <h1 className="truncate text-[1.1875rem] font-bold tracking-[-0.02em] text-[var(--fb-ink)]">
              Creator analytics
            </h1>
            <p className="truncate text-[0.8125rem] text-[var(--fb-ink-muted)]">
              @{user.username} · Content performance &amp; audience reach
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div
            role="group"
            aria-label="Analytics date range"
            className="inline-flex rounded-lg border border-[var(--fb-border)] bg-[var(--fb-surface-alt)] p-0.5"
          >
            {([7, 28, 90] as const).map((windowDays) => {
              const active = days === windowDays;
              return (
                <button
                  key={windowDays}
                  type="button"
                  onClick={() => setDays(windowDays)}
                  className={`whitespace-nowrap rounded-md px-3 py-1.5 text-[0.8125rem] font-semibold font-mono-tabular transition-colors ${
                    active
                      ? 'bg-[var(--fb-surface)] text-[var(--fb-blue)] shadow-xs'
                      : 'text-[var(--fb-ink-muted)] hover:text-[var(--fb-ink)]'
                  }`}
                >
                  {windowDays}d
                </button>
              );
            })}
          </div>

          <button
            type="button"
            onClick={() => openCreate({ mode: 'post' })}
            className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-lg bg-[var(--fb-blue)] px-3.5 py-2 text-[0.8125rem] font-semibold text-white transition-colors hover:bg-[var(--fb-blue-hover)] active:scale-[0.98]"
          >
            <PenLine className="h-4 w-4" />
            <span>Create post</span>
          </button>
        </div>
      </header>

      {insightsQuery.isLoading ? (
        <div className="space-y-4">
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
            {Array.from({ length: 5 }).map((_, i) => (
              <div
                key={i}
                className="h-24 animate-pulse rounded-xl border border-[var(--fb-border)] bg-[var(--fb-surface)] p-4"
              />
            ))}
          </div>
          <div className="h-52 animate-pulse rounded-xl border border-[var(--fb-border)] bg-[var(--fb-surface)]" />
          <div className="h-64 animate-pulse rounded-xl border border-[var(--fb-border)] bg-[var(--fb-surface)]" />
        </div>
      ) : insightsQuery.isError || !d ? (
        <div className="rounded-xl border border-[var(--fb-border)] bg-[var(--fb-surface)] p-8 text-center">
          <p className="text-[0.9375rem] font-semibold text-[var(--fb-ink)]">
            Unable to load your analytics right now
          </p>
          <p className="mt-1 text-[0.8125rem] text-[var(--fb-ink-muted)]">
            Please check your connection and try again.
          </p>
          <button
            type="button"
            onClick={() => insightsQuery.refetch()}
            className="mt-4 inline-flex items-center gap-1.5 rounded-lg bg-[var(--fb-blue)] px-4 py-2 text-[0.875rem] font-semibold text-white hover:bg-[var(--fb-blue-hover)]"
          >
            <RefreshCw className="h-4 w-4" />
            <span>Retry</span>
          </button>
        </div>
      ) : (
        <>
          {/* KPI Strip */}
          <section
            aria-label="Key metrics"
            className="grid grid-cols-2 gap-2.5 sm:grid-cols-3 lg:grid-cols-5"
          >
            <div className="rounded-xl border border-[var(--fb-border)] bg-[var(--fb-surface)] p-3.5">
              <div className="flex items-center justify-between text-[var(--fb-ink-muted)]">
                <span className="text-[0.8125rem] font-semibold">Content views</span>
                <Eye className="h-4 w-4 text-[var(--fb-blue)]" />
              </div>
              <p className="mt-1.5 text-[1.5rem] font-bold tracking-tight text-[var(--fb-ink)] font-mono-tabular">
                {formatCompactCount(d.currentViews)}
              </p>
              <div className="mt-1">
                <DeltaReadout pct={d.viewsDeltaPct} label={periodLabel} />
              </div>
            </div>

            <div className="rounded-xl border border-[var(--fb-border)] bg-[var(--fb-surface)] p-3.5">
              <div className="flex items-center justify-between text-[var(--fb-ink-muted)]">
                <span className="text-[0.8125rem] font-semibold">Engagement</span>
                <Sparkles className="h-4 w-4 text-[#8B5CF6]" />
              </div>
              <p className="mt-1.5 text-[1.5rem] font-bold tracking-tight text-[var(--fb-ink)] font-mono-tabular">
                {formatCompactCount(d.currentEngagement)}
              </p>
              <div className="mt-1">
                <DeltaReadout pct={d.engagementDeltaPct} label={periodLabel} />
              </div>
            </div>

            <div className="rounded-xl border border-[var(--fb-border)] bg-[var(--fb-surface)] p-3.5">
              <div className="flex items-center justify-between text-[var(--fb-ink-muted)]">
                <span className="text-[0.8125rem] font-semibold">Reactions</span>
                <Heart className="h-4 w-4 text-[#F33E58]" />
              </div>
              <p className="mt-1.5 text-[1.5rem] font-bold tracking-tight text-[var(--fb-ink)] font-mono-tabular">
                {formatCompactCount(d.currentReactions)}
              </p>
              <div className="mt-1">
                <DeltaReadout pct={reactionsDelta} label={periodLabel} />
              </div>
            </div>

            <div className="rounded-xl border border-[var(--fb-border)] bg-[var(--fb-surface)] p-3.5">
              <div className="flex items-center justify-between text-[var(--fb-ink-muted)]">
                <span className="text-[0.8125rem] font-semibold">Comments</span>
                <MessageCircle className="h-4 w-4 text-[#10B981]" />
              </div>
              <p className="mt-1.5 text-[1.5rem] font-bold tracking-tight text-[var(--fb-ink)] font-mono-tabular">
                {formatCompactCount(d.currentComments)}
              </p>
              <div className="mt-1">
                <DeltaReadout pct={commentsDelta} label={periodLabel} />
              </div>
            </div>

            <div className="col-span-2 rounded-xl border border-[var(--fb-border)] bg-[var(--fb-surface)] p-3.5 sm:col-span-1">
              <div className="flex items-center justify-between text-[var(--fb-ink-muted)]">
                <span className="text-[0.8125rem] font-semibold">Followers &amp; stories</span>
                <Users className="h-4 w-4 text-[#F59E0B]" />
              </div>
              <p className="mt-1.5 text-[1.5rem] font-bold tracking-tight text-[var(--fb-ink)] font-mono-tabular">
                {formatCompactCount(d.followerCount)}
              </p>
              <div className="mt-1 flex items-center justify-between gap-2 text-[0.75rem] text-[var(--fb-ink-muted)]">
                <span>
                  <strong className="font-mono-tabular text-[var(--fb-ink)]">
                    {formatCompactCount(d.currentStoryViews)}
                  </strong>{' '}
                  story views
                </span>
                <DeltaReadout pct={storyViewsDelta} label="" />
              </div>
            </div>
          </section>

          {/* Daily Trend Chart */}
          <ActivityTrendChart series={d.series} days={d.days} />

          {/* Top Content Table */}
          <section
            aria-label="Top content performance"
            className="overflow-hidden rounded-xl border border-[var(--fb-border)] bg-[var(--fb-surface)]"
          >
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--fb-border)] px-4 py-3.5">
              <div>
                <h2 className="text-[1rem] font-bold tracking-[-0.015em] text-[var(--fb-ink)]">
                  Top performing posts
                </h2>
                <p className="text-[0.8125rem] text-[var(--fb-ink-muted)]">
                  <span className="font-mono-tabular">{d.totalPostsAllTime}</span> total published ·{' '}
                  <span className="font-mono-tabular">{d.currentPosts}</span> in the last {d.days} days
                </p>
              </div>
              <span className="text-[0.75rem] font-medium text-[var(--fb-ink-muted)]">
                Tap any post to inspect
              </span>
            </div>

            {d.recentPosts.length === 0 ? (
              <div className="px-4 py-12 text-center">
                <ImageIcon className="mx-auto h-8 w-8 text-[var(--fb-ink-muted)]" />
                <p className="mt-2.5 text-[0.9375rem] font-semibold text-[var(--fb-ink)]">
                  You haven&apos;t published any posts yet
                </p>
                <p className="mt-1 text-[0.8125rem] text-[var(--fb-ink-muted)]">
                  Share a photo, video, reel, or update to track views and audience engagement.
                </p>
                <button
                  type="button"
                  onClick={() => openCreate({ mode: 'post' })}
                  className="mt-4 inline-flex items-center gap-1.5 rounded-lg bg-[var(--fb-blue)] px-4 py-2 text-[0.875rem] font-semibold text-white hover:bg-[var(--fb-blue-hover)]"
                >
                  <PenLine className="h-4 w-4" />
                  <span>Create your first post</span>
                </button>
              </div>
            ) : (
              <div className="divide-y divide-[var(--fb-border)]/70">
                {d.recentPosts.map((post, index) => {
                  const previewUrl = post.media?.thumbnailUrl || post.media?.url || '';
                  const isVideo = post.media?.mediaType === 'video';
                  return (
                    <button
                      key={post.id}
                      type="button"
                      onClick={() => openPostInspector(post.id)}
                      className="flex w-full items-center gap-3 px-4 py-3 text-left transition-colors hover:bg-[var(--fb-surface-alt)]"
                    >
                      <span className="w-5 shrink-0 text-center text-[0.8125rem] font-bold text-[var(--fb-ink-muted)] font-mono-tabular">
                        {index + 1}
                      </span>

                      <div className="relative flex h-12 w-12 shrink-0 items-center justify-center overflow-hidden rounded-lg border border-[var(--fb-border)] bg-[var(--fb-surface-alt)]">
                        {previewUrl ? (
                          <img
                            src={previewUrl}
                            alt=""
                            referrerPolicy="no-referrer"
                            className="h-full w-full object-cover"
                          />
                        ) : isVideo ? (
                          <Film className="h-5 w-5 text-[var(--fb-blue)]" />
                        ) : (
                          <PenLine className="h-4.5 w-4.5 text-[var(--fb-ink-muted)]" />
                        )}
                        {isVideo && previewUrl && (
                          <span className="absolute bottom-0.5 right-0.5 flex h-4 w-4 items-center justify-center rounded bg-black/75 text-white">
                            <Film className="h-2.5 w-2.5" />
                          </span>
                        )}
                      </div>

                      <div className="min-w-0 flex-1">
                        <p className="truncate text-[0.875rem] font-semibold text-[var(--fb-ink)]">
                          {post.content?.trim() || `${post.postType} post`}
                        </p>
                        <p className="mt-0.5 flex items-center gap-1.5 text-[0.75rem] text-[var(--fb-ink-muted)]">
                          <span className="capitalize">{post.postType || 'post'}</span>
                          <span>·</span>
                          <span>{formatRelativeTime(post.createdAt)}</span>
                        </p>
                      </div>

                      <div className="flex shrink-0 items-center gap-3.5 text-[0.8125rem] text-[var(--fb-ink-muted)] font-mono-tabular sm:gap-5">
                        <span className="inline-flex items-center gap-1" title="Views">
                          <Eye className="h-3.5 w-3.5" />
                          <span className="font-semibold text-[var(--fb-ink)]">
                            {formatCompactCount(post.viewCount)}
                          </span>
                        </span>
                        <span className="inline-flex items-center gap-1" title="Reactions">
                          <Heart className="h-3.5 w-3.5 text-[#F33E58]" />
                          <span>{formatCompactCount(post.reactionCount)}</span>
                        </span>
                        <span className="hidden items-center gap-1 sm:inline-flex" title="Comments">
                          <MessageCircle className="h-3.5 w-3.5 text-[var(--fb-blue)]" />
                          <span>{formatCompactCount(post.commentCount)}</span>
                        </span>
                      </div>
                    </button>
                  );
                })}
              </div>
            )}
          </section>
        </>
      )}
    </div>
  );
}
