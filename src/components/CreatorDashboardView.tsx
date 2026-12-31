import React, { useEffect, useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  ArrowDownRight,
  ArrowLeft,
  ArrowUpRight,
  BarChart3,
  Check,
  Coins,
  Crown,
  Download,
  Eye,
  Film,
  Gift,
  Heart,
  Image as ImageIcon,
  LayoutDashboard,
  Loader2,
  MessageCircle,
  Minus,
  PenLine,
  RefreshCw,
  Settings,
  Sparkles,
  Users,
  Wallet,
} from 'lucide-react';
import { apiFetch } from '../lib/api';
import { useAppStore } from '../store/useAppStore';
import { Avatar, formatCompactCount, formatRelativeTime } from './ui/Primitives';

type StudioTab = 'overview' | 'content' | 'earnings' | 'analytics' | 'settings';

interface InsightsSeriesPoint {
  date: string;
  reactions: number;
  comments: number;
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
  currentEngagement: number;
  previousEngagement: number;
  engagementDeltaPct: number;
  series: InsightsSeriesPoint[];
  recentPosts: InsightsPostRow[];
}

interface CreatorGiftSettings {
  giftsEnabled: boolean;
  allowNotes: boolean;
  showThankYou: boolean;
  thankYouMessage: string;
  minCoins: number;
  payoutMethod: 'none' | 'mpesa' | 'bank' | 'paypal';
  payoutDestination: string;
}

interface WalletMeResponse {
  approved: boolean;
  mode?: string;
  isTestMode?: boolean;
  currency?: string;
  wallet?: {
    availableMinor: number;
    availableDisplay: string;
    totalEarnedMinor: number;
    totalEarnedDisplay: string;
    totalGiftsReceived: number;
    totalCoinsReceived: number;
    averageGiftDisplay: string;
  };
  analytics?: {
    topSupporters: Array<{
      userId: number;
      coins: number;
      giftCount: number;
      amountDisplay: string;
      sender: { fullName: string; username: string; avatarUrl: string } | null;
    }>;
    giftBreakdown: Array<{
      giftName: string;
      giftIcon: string;
      count: number;
      coins: number;
      amountDisplay: string;
      sharePct: number;
    }>;
    dailySeries: Array<{
      date: string;
      gifts: number;
      coins: number;
      amountMinor: number;
    }>;
  };
  settings?: CreatorGiftSettings;
  recentGifts?: Array<{
    id: number;
    postId: number | null;
    giftName: string;
    giftIcon: string;
    coins: number;
    creatorAmountDisplay: string;
    note: string;
    paidAt: string;
    sender: { fullName: string; username: string; avatarUrl: string } | null;
  }>;
  ledger?: Array<{
    id: number;
    txType: string;
    amountMinor: number;
    amountDisplay: string;
    balanceAfterDisplay: string;
    description: string;
    createdAt: string;
  }>;
}

const STUDIO_TABS: Array<{ id: StudioTab; label: string; icon: React.ComponentType<{ className?: string }> }> = [
  { id: 'overview', label: 'Overview', icon: LayoutDashboard },
  { id: 'earnings', label: 'Earnings', icon: Wallet },
  { id: 'analytics', label: 'Analytics', icon: BarChart3 },
  { id: 'content', label: 'Content', icon: Film },
  { id: 'settings', label: 'Settings', icon: Settings },
];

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
        {label && <span className="font-normal text-[var(--fb-ink-muted)]">{label}</span>}
      </span>
    );
  }
  if (pct < 0) {
    return (
      <span className="inline-flex items-center gap-0.5 text-[0.75rem] font-semibold text-[#DC2626] dark:text-[#F87171]">
        <ArrowDownRight className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
        <span className="font-mono-tabular">{pct}%</span>
        {label && <span className="font-normal text-[var(--fb-ink-muted)]">{label}</span>}
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-1 text-[0.75rem] text-[var(--fb-ink-muted)]">
      <Minus className="h-3 w-3 shrink-0" aria-hidden="true" />
      <span>{label ? `No change ${label}` : '0%'}</span>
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
  const maxTotal = useMemo(() => Math.max(1, ...series.map((s) => s.total)), [series]);
  const totalActivity = useMemo(() => series.reduce((sum, item) => sum + item.total, 0), [series]);
  const activeIndex = hoveredIdx !== null && series[hoveredIdx] ? hoveredIdx : series.length - 1;
  const activePoint = series[activeIndex];
  const labelStride = days === 7 ? 1 : days === 28 ? 6 : 18;

  return (
    <section
      aria-label="Daily engagement trend"
      className="rounded-xl border border-[var(--fb-border)] bg-[var(--fb-surface)] p-4 sm:p-5"
    >
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="text-[1rem] font-bold tracking-[-0.015em] text-[var(--fb-ink)]">
            Engagement over time
          </h2>
          <p className="mt-0.5 text-[0.8125rem] text-[var(--fb-ink-muted)]">
            Daily reactions and comments across your posts ({days}-day window)
          </p>
        </div>
        {activePoint && (
          <div className="rounded-lg border border-[var(--fb-border)] bg-[var(--fb-surface-alt)] px-3 py-1.5 text-right">
            <p className="text-[0.6875rem] font-medium uppercase tracking-wide text-[var(--fb-ink-muted)]">
              {formatShortDate(activePoint.date)}
            </p>
            <p className="text-[0.875rem] font-bold text-[var(--fb-ink)] font-mono-tabular">
              {activePoint.total}{' '}
              <span className="text-[0.75rem] font-normal text-[var(--fb-ink-muted)]">
                ({activePoint.reactions} likes · {activePoint.comments} comments)
              </span>
            </p>
          </div>
        )}
      </div>

      {totalActivity === 0 ? (
        <div className="mt-6 flex flex-col items-center justify-center rounded-lg border border-dashed border-[var(--fb-border)] py-10 text-center">
          <Sparkles className="h-6 w-6 text-[var(--fb-ink-muted)]" />
          <p className="mt-2 text-[0.875rem] font-semibold text-[var(--fb-ink)]">
            No engagement recorded in the last {days} days
          </p>
          <p className="mt-0.5 text-[0.8125rem] text-[var(--fb-ink-muted)]">
            Publish a post or reel to start building daily trend data.
          </p>
        </div>
      ) : (
        <div className="mt-5">
          <div className="flex h-40 items-end gap-[3px] border-b border-[var(--fb-border)] pb-1">
            {series.map((point, idx) => {
              const totalPct = Math.round((point.total / maxTotal) * 100);
              const barHeight = point.total > 0 ? Math.max(8, totalPct) : 2;
              const isActive = idx === activeIndex;
              return (
                <button
                  key={point.date}
                  type="button"
                  onMouseEnter={() => setHoveredIdx(idx)}
                  onFocus={() => setHoveredIdx(idx)}
                  onClick={() => setHoveredIdx(idx)}
                  aria-label={`${formatShortDate(point.date)}: ${point.reactions} reactions, ${point.comments} comments`}
                  className="group flex h-full flex-1 flex-col items-center justify-end focus:outline-none"
                >
                  <span
                    style={{ height: `${barHeight}%` }}
                    className={`w-full rounded-t-sm transition-colors ${
                      point.total === 0
                        ? 'bg-[var(--fb-border)]/70'
                        : isActive
                          ? 'bg-[var(--fb-blue)]'
                          : 'bg-[var(--fb-blue)]/45 group-hover:bg-[var(--fb-blue)]/80'
                    }`}
                  />
                </button>
              );
            })}
          </div>
          <div className="mt-2 flex items-center justify-between text-[0.6875rem] text-[var(--fb-ink-muted)] font-mono-tabular">
            {series.map((point, idx) => {
              const show = idx === 0 || idx === series.length - 1 || idx % labelStride === 0;
              return (
                <span key={point.date} className={show ? 'block' : 'hidden'}>
                  {formatShortDate(point.date)}
                </span>
              );
            })}
          </div>
        </div>
      )}
    </section>
  );
}

function EarningsTrendChart({
  series,
  currency,
}: {
  series: NonNullable<WalletMeResponse['analytics']>['dailySeries'];
  currency: string;
}) {
  const maxMinor = useMemo(() => Math.max(1, ...series.map((s) => s.amountMinor)), [series]);
  const hasAny = series.some((s) => s.amountMinor > 0);

  return (
    <section className="rounded-xl border border-purple-400/20 bg-gradient-to-br from-[#1B1033] via-[#120C24] to-[#0D0A18] p-4 text-white sm:p-5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h3 className="text-sm font-extrabold tracking-tight text-white">
            Gift Earnings (Last 14 Days)
          </h3>
          <p className="text-xs text-purple-200/60">
            Daily value credited from supporter gifts ({currency})
          </p>
        </div>
      </div>

      {!hasAny ? (
        <div className="mt-5 flex flex-col items-center justify-center rounded-xl border border-dashed border-white/15 py-9 text-center">
          <Gift className="h-6 w-6 text-pink-400/80" />
          <p className="mt-2 text-xs font-semibold text-purple-100">No gifts received in the last 14 days</p>
        </div>
      ) : (
        <div className="mt-5">
          <div className="flex h-36 items-end gap-1.5 border-b border-white/10 pb-1">
            {series.map((pt) => {
              const pct = Math.round((pt.amountMinor / maxMinor) * 100);
              const height = pt.amountMinor > 0 ? Math.max(10, pct) : 3;
              return (
                <div
                  key={pt.date}
                  title={`${formatShortDate(pt.date)}: ${pt.gifts} gift(s), ${pt.coins} coins`}
                  className="group flex h-full flex-1 flex-col items-center justify-end"
                >
                  <span
                    style={{ height: `${height}%` }}
                    className={`w-full rounded-t-md transition-all ${
                      pt.amountMinor > 0
                        ? 'bg-gradient-to-t from-[#8B5CF6] to-[#EC4899] group-hover:brightness-125'
                        : 'bg-white/10'
                    }`}
                  />
                </div>
              );
            })}
          </div>
          <div className="mt-2 flex items-center justify-between text-[10px] font-medium text-purple-200/55 font-mono-tabular">
            <span>{formatShortDate(series[0]?.date || '')}</span>
            <span>{formatShortDate(series[series.length - 1]?.date || '')}</span>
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
  const pushToast = useAppStore((s) => s.pushToast);
  const queryClient = useQueryClient();

  const [activeTab, setActiveTab] = useState<StudioTab>('overview');
  const [days, setDays] = useState<7 | 28 | 90>(28);
  const [earningsSubTab, setEarningsSubTab] = useState<'gifts' | 'ledger'>('gifts');

  // Local state synced to creator gift settings
  const [settingsForm, setSettingsForm] = useState<CreatorGiftSettings>({
    giftsEnabled: true,
    allowNotes: true,
    showThankYou: true,
    thankYouMessage: 'Thank you so much for supporting my work!',
    minCoins: 0,
    payoutMethod: 'none',
    payoutDestination: '',
  });
  const [settingsSaved, setSettingsSaved] = useState(false);

  const insightsQuery = useQuery({
    queryKey: ['creator-insights', user?.id, days],
    queryFn: () => apiFetch<InsightsResponse>(`/api/insights/me?days=${days}`),
    enabled: Boolean(user),
  });

  const walletQuery = useQuery({
    queryKey: ['wallet', 'me'],
    queryFn: () => apiFetch<WalletMeResponse>('/api/wallet/me'),
    enabled: Boolean(user),
    staleTime: 30_000,
  });

  useEffect(() => {
    if (walletQuery.data?.settings) {
      setSettingsForm(walletQuery.data.settings);
    }
  }, [walletQuery.data?.settings]);

  const saveSettingsMutation = useMutation({
    mutationFn: (payload: CreatorGiftSettings) =>
      apiFetch<{ settings: CreatorGiftSettings }>('/api/wallet/settings', {
        method: 'PATCH',
        body: JSON.stringify(payload),
      }),
    onSuccess: (res) => {
      setSettingsForm(res.settings);
      setSettingsSaved(true);
      window.setTimeout(() => setSettingsSaved(false), 2500);
      queryClient.invalidateQueries({ queryKey: ['wallet', 'me'] });
      pushToast({
        title: 'Gift settings saved',
        body: 'Your creator monetization preferences have been updated.',
        navTarget: 'dashboard',
      });
    },
    onError: (err: any) => {
      pushToast({
        title: 'Could not save settings',
        body: err?.message || 'Please try again.',
        navTarget: 'dashboard',
      });
    },
  });

  const handleExportCsv = () => {
    const gifts = walletQuery.data?.recentGifts || [];
    if (gifts.length === 0) return;
    const header = ['Date', 'Supporter', 'Gift', 'Coins', 'Amount', 'Note'];
    const rows = gifts.map((g) => [
      new Date(g.paidAt).toISOString(),
      `"${(g.sender?.fullName || 'Supporter').replace(/"/g, '""')}"`,
      `"${g.giftName.replace(/"/g, '""')}"`,
      String(g.coins),
      `"${g.creatorAmountDisplay.replace(/"/g, '""')}"`,
      `"${(g.note || '').replace(/"/g, '""')}"`,
    ]);
    const csv = [header.join(','), ...rows.map((r) => r.join(','))].join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `jabutefy-gift-earnings-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  if (!user) {
    return (
      <div className="mx-auto max-w-[760px] px-3 py-8">
        <div className="rounded-xl border border-[var(--fb-border)] bg-[var(--fb-surface)] p-8 text-center">
          <BarChart3 className="mx-auto h-9 w-9 text-[var(--fb-blue)]" />
          <h1 className="mt-3 text-[1.25rem] font-bold tracking-[-0.02em] text-[var(--fb-ink)]">
            Creator Studio
          </h1>
          <p className="mt-1 text-[0.875rem] text-[var(--fb-ink-muted)]">
            Sign in to view your analytics, gift earnings, and creator tools.
          </p>
          <button
            type="button"
            onClick={() => openAuthModal('Sign in to open Creator Studio')}
            className="mt-4 rounded-lg bg-[var(--fb-blue)] px-5 py-2.5 text-[0.875rem] font-semibold text-white hover:bg-[var(--fb-blue-hover)]"
          >
            Sign in
          </button>
        </div>
      </div>
    );
  }

  const d = insightsQuery.data;
  const w = walletQuery.data;
  const giftsApproved = Boolean(w?.approved);
  const visibleTabs = giftsApproved
    ? STUDIO_TABS
    : STUDIO_TABS.filter((t) => t.id !== 'earnings' && t.id !== 'settings');

  useEffect(() => {
    if (!giftsApproved && (activeTab === 'earnings' || activeTab === 'settings')) {
      setActiveTab('overview');
    }
  }, [giftsApproved, activeTab]);
  const reactionsDelta = d ? calcDeltaPct(d.currentReactions, d.previousReactions) : 0;
  const commentsDelta = d ? calcDeltaPct(d.currentComments, d.previousComments) : 0;
  const postsDelta = d ? calcDeltaPct(d.currentPosts, d.previousPosts) : 0;
  const periodLabel = `vs prior ${days}d`;

  const renderContentList = (limit?: number) => {
    const items = d ? (limit ? d.recentPosts.slice(0, limit) : d.recentPosts) : [];
    if (!d || items.length === 0) {
      return (
        <div className="px-4 py-12 text-center">
          <ImageIcon className="mx-auto h-8 w-8 text-[var(--fb-ink-muted)]" />
          <p className="mt-2.5 text-[0.9375rem] font-semibold text-[var(--fb-ink)]">
            You haven&apos;t published any posts yet
          </p>
          <p className="mt-1 text-[0.8125rem] text-[var(--fb-ink-muted)]">
            Share a photo, video, or reel to start tracking views and gifts.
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
      );
    }

    return (
      <div className="divide-y divide-[var(--fb-border)]/70">
        {items.map((post, index) => {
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
                  <img src={previewUrl} alt="" className="h-full w-full object-cover" loading="lazy" />
                ) : (
                  <PenLine className="h-4 w-4 text-[var(--fb-ink-muted)]" />
                )}
                {isVideo && (
                  <span className="absolute bottom-0.5 right-0.5 rounded bg-black/75 p-0.5 text-white">
                    <Film className="h-2.5 w-2.5" />
                  </span>
                )}
              </div>
              <div className="min-w-0 flex-1">
                <p className="truncate text-[0.875rem] font-semibold text-[var(--fb-ink)]">
                  {post.content?.trim() || (isVideo ? 'Video post' : 'Photo post')}
                </p>
                <p className="mt-0.5 text-[0.75rem] text-[var(--fb-ink-muted)]">
                  {formatRelativeTime(post.createdAt)} · {post.postType}
                </p>
              </div>
              <div className="flex shrink-0 items-center gap-3 text-[0.75rem] font-semibold text-[var(--fb-ink-muted)] font-mono-tabular">
                <span className="inline-flex items-center gap-1" title="Views">
                  <Eye className="h-3.5 w-3.5" />
                  {formatCompactCount(post.viewCount)}
                </span>
                <span className="hidden items-center gap-1 sm:inline-flex" title="Reactions">
                  <Heart className="h-3.5 w-3.5" />
                  {formatCompactCount(post.reactionCount)}
                </span>
                <span className="hidden items-center gap-1 sm:inline-flex" title="Comments">
                  <MessageCircle className="h-3.5 w-3.5" />
                  {formatCompactCount(post.commentCount)}
                </span>
              </div>
            </button>
          );
        })}
      </div>
    );
  };

  return (
    <div className="min-h-[calc(100dvh-56px)] w-full bg-[var(--fb-bg)] md:mx-auto md:max-w-[1120px] md:px-4 md:py-4">
      {/* FULL-FRAME CREATOR STUDIO HEADER (YouTube Studio style) */}
      <header className="sticky top-0 z-20 border-b border-[var(--fb-border)] bg-[var(--fb-surface)]/95 backdrop-blur-md md:rounded-t-2xl md:border">
        <div className="flex items-center justify-between gap-2 px-3 py-2.5 sm:px-5 sm:py-3">
          <div className="flex min-w-0 items-center gap-2.5">
            <button
              type="button"
              onClick={goBack}
              aria-label="Go back"
              className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-[var(--fb-ink)] transition-colors hover:bg-[var(--fb-surface-alt)]"
            >
              <ArrowLeft className="h-4.5 w-4.5" />
            </button>
            <Avatar src={user.avatarUrl} name={user.fullName} size="sm" />
            <div className="min-w-0">
              <div className="flex items-center gap-1.5">
                <h1 className="truncate text-[1rem] font-extrabold tracking-tight text-[var(--fb-ink)] sm:text-[1.1rem]">
                  Creator Studio
                </h1>
                {giftsApproved && w?.isTestMode && (
                  <span className="shrink-0 rounded-full border border-amber-400/35 bg-amber-400/15 px-1.5 py-0.5 text-[9px] font-bold uppercase tracking-wider text-amber-600 dark:text-amber-300">
                    Test
                  </span>
                )}
              </div>
              <p className="truncate text-[11px] text-[var(--fb-ink-muted)]">@{user.username}</p>
            </div>
          </div>

          <div className="flex shrink-0 items-center gap-1.5">
            <div
              role="group"
              aria-label="Date range"
              className="hidden rounded-lg border border-[var(--fb-border)] bg-[var(--fb-surface-alt)] p-0.5 sm:inline-flex"
            >
              {([7, 28, 90] as const).map((windowDays) => (
                <button
                  key={windowDays}
                  type="button"
                  onClick={() => setDays(windowDays)}
                  className={`rounded-md px-2.5 py-1 text-xs font-semibold font-mono-tabular transition-colors ${
                    days === windowDays
                      ? 'bg-[var(--fb-surface)] text-[var(--fb-blue)] shadow-xs'
                      : 'text-[var(--fb-ink-muted)] hover:text-[var(--fb-ink)]'
                  }`}
                >
                  {windowDays}d
                </button>
              ))}
            </div>
            <button
              type="button"
              onClick={() => {
                insightsQuery.refetch();
                walletQuery.refetch();
              }}
              aria-label="Refresh studio data"
              title="Refresh"
              className="flex h-8 w-8 items-center justify-center rounded-full border border-[var(--fb-border)] text-[var(--fb-ink-muted)] transition-colors hover:bg-[var(--fb-surface-alt)] hover:text-[var(--fb-ink)]"
            >
              <RefreshCw
                className={`h-3.5 w-3.5 ${
                  insightsQuery.isFetching || walletQuery.isFetching ? 'animate-spin' : ''
                }`}
              />
            </button>
            <button
              type="button"
              onClick={() => openCreate({ mode: 'post' })}
              className="inline-flex h-8 items-center gap-1 rounded-full bg-[var(--fb-blue)] px-3 text-xs font-bold text-white transition-colors hover:bg-[var(--fb-blue-hover)]"
            >
              <PenLine className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">Create</span>
            </button>
          </div>
        </div>

        {/* TOP ICON NAVIGATION TABS (Jump between Creator Tools) */}
        <nav
          aria-label="Creator Studio tools"
          className="flex items-center gap-1 overflow-x-auto border-t border-[var(--fb-border)]/70 px-2 sm:px-4 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
        >
          {visibleTabs.map((tab) => {
            const Icon = tab.icon;
            const active = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setActiveTab(tab.id)}
                className={`relative flex shrink-0 items-center gap-1.5 px-3 py-2.5 text-xs font-bold transition-colors sm:px-4 sm:py-3 sm:text-[0.8125rem] ${
                  active
                    ? 'text-[#EC4899] dark:text-[#F472B6]'
                    : 'text-[var(--fb-ink-muted)] hover:text-[var(--fb-ink)]'
                }`}
              >
                <Icon className="h-4 w-4 shrink-0" />
                <span>{tab.label}</span>
                {tab.id === 'earnings' && (w?.wallet?.totalGiftsReceived ?? 0) > 0 && (
                  <span className="rounded-full bg-[#EC4899]/15 px-1.5 py-0.5 text-[10px] font-bold text-[#EC4899] font-mono-tabular">
                    {w!.wallet!.totalGiftsReceived}
                  </span>
                )}
                {active && (
                  <span className="absolute inset-x-2 bottom-0 h-[2.5px] rounded-t-full bg-gradient-to-r from-[#EC4899] to-[#8B5CF6]" />
                )}
              </button>
            );
          })}
        </nav>
      </header>

      {/* FULL-FRAME TAB CONTENT */}
      <main className="space-y-4 px-3 py-4 sm:px-0 md:rounded-b-2xl md:border md:border-t-0 md:border-[var(--fb-border)] md:bg-[var(--fb-surface-alt)]/30 md:p-5">
        {/* Loading / Error for Insights on Overview/Analytics/Content */}
        {(activeTab === 'overview' || activeTab === 'analytics' || activeTab === 'content') &&
          insightsQuery.isLoading && (
            <div className="flex flex-col items-center justify-center py-16 text-[var(--fb-ink-muted)]">
              <Loader2 className="h-6 w-6 animate-spin text-[#EC4899]" />
              <p className="mt-2 text-xs font-medium">Loading creator data…</p>
            </div>
          )}

        {/* TAB 1: OVERVIEW */}
        {activeTab === 'overview' && d && (
          <div className="space-y-4">
            {/* Clickable Gifts & Earnings Hero Banner (only for approved creators) */}
            {giftsApproved && (
              <button
                type="button"
                onClick={() => setActiveTab('earnings')}
                className="group relative block w-full overflow-hidden rounded-2xl border border-purple-400/25 bg-gradient-to-br from-[#1B1033] via-[#120C24] to-[#0D0A18] p-4 text-left text-white shadow-md transition-transform active:scale-[0.99] sm:p-5"
              >
                <div
                  aria-hidden="true"
                  className="pointer-events-none absolute -right-12 -top-12 h-40 w-40 rounded-full bg-pink-500/20 blur-3xl transition-opacity group-hover:opacity-100"
                />
                <div className="relative flex flex-wrap items-center justify-between gap-3">
                  <div className="flex items-center gap-3">
                    <span className="flex h-11 w-11 items-center justify-center rounded-xl bg-gradient-to-br from-[#EC4899] to-[#8B5CF6] shadow-md shadow-pink-500/25">
                      <Wallet className="h-5 w-5 text-white" />
                    </span>
                    <div>
                      <p className="text-[11px] font-bold uppercase tracking-wider text-purple-200/65">
                        Available Gift Balance
                      </p>
                      <p className="text-2xl font-extrabold tracking-tight text-emerald-300 font-mono-tabular">
                        {w?.wallet?.availableDisplay || '—'}
                      </p>
                    </div>
                  </div>
                  <div className="flex items-center gap-4 text-right">
                    <div>
                      <p className="text-[10px] font-bold uppercase tracking-wider text-purple-200/55">
                        Gifts
                      </p>
                      <p className="text-base font-extrabold text-pink-300 font-mono-tabular">
                        {w?.wallet?.totalGiftsReceived ?? 0}
                      </p>
                    </div>
                    <div>
                      <p className="text-[10px] font-bold uppercase tracking-wider text-purple-200/55">
                        Coins
                      </p>
                      <p className="text-base font-extrabold text-amber-300 font-mono-tabular">
                        {w?.wallet?.totalCoinsReceived ?? 0}
                      </p>
                    </div>
                    <span className="hidden rounded-full border border-white/15 bg-white/10 px-3 py-1.5 text-xs font-bold text-white transition-colors group-hover:bg-white/20 sm:inline-block">
                      Open Earnings →
                    </span>
                  </div>
                </div>
              </button>
            )}

            {/* KPI Strip */}
            <section className="grid grid-cols-2 gap-2.5 sm:grid-cols-4 sm:gap-3">
              <div className="rounded-xl border border-[var(--fb-border)] bg-[var(--fb-surface)] p-3.5">
                <p className="text-xs font-semibold text-[var(--fb-ink-muted)]">Total Views</p>
                <p className="mt-1 text-xl font-extrabold text-[var(--fb-ink)] font-mono-tabular">
                  {formatCompactCount(d.totalPostViews)}
                </p>
                <DeltaReadout pct={d.viewsDeltaPct} label={periodLabel} />
              </div>
              <div className="rounded-xl border border-[var(--fb-border)] bg-[var(--fb-surface)] p-3.5">
                <p className="text-xs font-semibold text-[var(--fb-ink-muted)]">Followers</p>
                <p className="mt-1 inline-flex items-center gap-1.5 text-xl font-extrabold text-[var(--fb-ink)] font-mono-tabular">
                  <Users className="h-4 w-4 text-[var(--fb-blue)]" />
                  {formatCompactCount(d.followerCount)}
                </p>
                <p className="text-[11px] text-[var(--fb-ink-muted)]">Audience</p>
              </div>
              <div className="rounded-xl border border-[var(--fb-border)] bg-[var(--fb-surface)] p-3.5">
                <p className="text-xs font-semibold text-[var(--fb-ink-muted)]">Reactions</p>
                <p className="mt-1 text-xl font-extrabold text-[var(--fb-ink)] font-mono-tabular">
                  {formatCompactCount(d.currentReactions)}
                </p>
                <DeltaReadout pct={reactionsDelta} label={periodLabel} />
              </div>
              <div className="rounded-xl border border-[var(--fb-border)] bg-[var(--fb-surface)] p-3.5">
                <p className="text-xs font-semibold text-[var(--fb-ink-muted)]">Comments</p>
                <p className="mt-1 text-xl font-extrabold text-[var(--fb-ink)] font-mono-tabular">
                  {formatCompactCount(d.currentComments)}
                </p>
                <DeltaReadout pct={commentsDelta} label={periodLabel} />
              </div>
            </section>

            <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
              <div className="lg:col-span-7">
                <ActivityTrendChart series={d.series} days={d.days} />
              </div>
              <div className="lg:col-span-5">
                <section className="overflow-hidden rounded-xl border border-[var(--fb-border)] bg-[var(--fb-surface)]">
                  <div className="flex items-center justify-between border-b border-[var(--fb-border)] px-4 py-3">
                    <h2 className="text-sm font-bold text-[var(--fb-ink)]">Top Posts</h2>
                    <button
                      type="button"
                      onClick={() => setActiveTab('content')}
                      className="text-xs font-bold text-[var(--fb-blue)] hover:underline"
                    >
                      View all
                    </button>
                  </div>
                  {renderContentList(4)}
                </section>
              </div>
            </div>
          </div>
        )}

        {/* TAB 2: EARNINGS (Full-Frame Gifts & Monetization Studio) */}
        {giftsApproved && activeTab === 'earnings' && (
          <div className="space-y-4">
            {/* Earnings Hero KPIs */}
            <section className="grid grid-cols-2 gap-2.5 sm:grid-cols-4 sm:gap-3">
              <div className="rounded-2xl border border-purple-400/20 bg-gradient-to-br from-[#1B1033] to-[#0D0A18] p-4 text-white">
                <p className="text-[10px] font-bold uppercase tracking-wider text-purple-200/60">
                  Available Balance
                </p>
                <p className="mt-1.5 text-xl font-extrabold text-emerald-300 font-mono-tabular sm:text-2xl">
                  {w?.wallet?.availableDisplay || '—'}
                </p>
              </div>
              <div className="rounded-2xl border border-purple-400/20 bg-gradient-to-br from-[#1B1033] to-[#0D0A18] p-4 text-white">
                <p className="text-[10px] font-bold uppercase tracking-wider text-purple-200/60">
                  Total Earned
                </p>
                <p className="mt-1.5 text-xl font-extrabold text-white font-mono-tabular sm:text-2xl">
                  {w?.wallet?.totalEarnedDisplay || '—'}
                </p>
              </div>
              <div className="rounded-2xl border border-purple-400/20 bg-gradient-to-br from-[#1B1033] to-[#0D0A18] p-4 text-white">
                <p className="text-[10px] font-bold uppercase tracking-wider text-purple-200/60">
                  Gifts &amp; Coins
                </p>
                <p className="mt-1.5 inline-flex items-center gap-1.5 text-xl font-extrabold text-pink-300 font-mono-tabular sm:text-2xl">
                  <Gift className="h-4.5 w-4.5" />
                  {w?.wallet?.totalGiftsReceived ?? 0}
                </p>
                <p className="text-[11px] font-semibold text-amber-300 font-mono-tabular">
                  {w?.wallet?.totalCoinsReceived ?? 0} coins total
                </p>
              </div>
              <div className="rounded-2xl border border-purple-400/20 bg-gradient-to-br from-[#1B1033] to-[#0D0A18] p-4 text-white">
                <p className="text-[10px] font-bold uppercase tracking-wider text-purple-200/60">
                  Avg Gift Value
                </p>
                <p className="mt-1.5 text-xl font-extrabold text-purple-200 font-mono-tabular sm:text-2xl">
                  {w?.wallet?.averageGiftDisplay || '—'}
                </p>
              </div>
            </section>

            {/* Chart + Top Supporters Split */}
            <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
              <div className="lg:col-span-7">
                <EarningsTrendChart
                  series={w?.analytics?.dailySeries || []}
                  currency={w?.currency || 'KES'}
                />
              </div>

              <section className="rounded-xl border border-[var(--fb-border)] bg-[var(--fb-surface)] p-4 sm:p-5 lg:col-span-5">
                <div className="flex items-center justify-between">
                  <h3 className="inline-flex items-center gap-1.5 text-sm font-extrabold text-[var(--fb-ink)]">
                    <Crown className="h-4 w-4 text-amber-500" />
                    Top Supporters
                  </h3>
                  <span className="text-[11px] text-[var(--fb-ink-muted)]">All time</span>
                </div>

                {(w?.analytics?.topSupporters || []).length === 0 ? (
                  <p className="py-10 text-center text-xs text-[var(--fb-ink-muted)]">
                    Supporters who gift your posts will appear here.
                  </p>
                ) : (
                  <div className="mt-3 space-y-2.5">
                    {w!.analytics!.topSupporters.map((s, idx) => (
                      <div key={s.userId} className="flex items-center justify-between gap-2.5">
                        <div className="flex min-w-0 items-center gap-2.5">
                          <span className="w-4 shrink-0 text-center text-xs font-extrabold text-[var(--fb-ink-muted)] font-mono-tabular">
                            {idx + 1}
                          </span>
                          <Avatar
                            src={s.sender?.avatarUrl}
                            name={s.sender?.fullName || 'Supporter'}
                            size="sm"
                          />
                          <div className="min-w-0">
                            <p className="truncate text-xs font-bold text-[var(--fb-ink)]">
                              {s.sender?.fullName || 'Supporter'}
                            </p>
                            <p className="text-[11px] text-[var(--fb-ink-muted)]">
                              {s.giftCount} gift{s.giftCount === 1 ? '' : 's'} · {s.coins} coins
                            </p>
                          </div>
                        </div>
                        <span className="shrink-0 text-xs font-extrabold text-emerald-600 dark:text-emerald-400 font-mono-tabular">
                          {s.amountDisplay}
                        </span>
                      </div>
                    ))}
                  </div>
                )}
              </section>
            </div>

            {/* Gift Type Breakdown */}
            <section className="rounded-xl border border-[var(--fb-border)] bg-[var(--fb-surface)] p-4 sm:p-5">
              <h3 className="text-sm font-extrabold text-[var(--fb-ink)]">Gift Breakdown</h3>
              {(w?.analytics?.giftBreakdown || []).length === 0 ? (
                <p className="py-6 text-center text-xs text-[var(--fb-ink-muted)]">
                  No gift breakdown yet.
                </p>
              ) : (
                <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-2">
                  {w!.analytics!.giftBreakdown.map((gt) => (
                    <div key={gt.giftName} className="space-y-1">
                      <div className="flex items-center justify-between text-xs">
                        <span className="font-bold text-[var(--fb-ink)]">
                          {gt.giftIcon} {gt.giftName}{' '}
                          <span className="font-normal text-[var(--fb-ink-muted)]">
                            ({gt.count}× · {gt.coins} coins)
                          </span>
                        </span>
                        <span className="font-extrabold text-[var(--fb-ink)] font-mono-tabular">
                          {gt.amountDisplay} ({gt.sharePct}%)
                        </span>
                      </div>
                      <div className="h-2 w-full overflow-hidden rounded-full bg-[var(--fb-surface-alt)]">
                        <div
                          className="h-full rounded-full bg-gradient-to-r from-[#EC4899] to-[#8B5CF6]"
                          style={{ width: `${Math.max(4, gt.sharePct)}%` }}
                        />
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </section>

            {/* Transactions & Ledger */}
            <section className="overflow-hidden rounded-xl border border-[var(--fb-border)] bg-[var(--fb-surface)]">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--fb-border)] px-4 py-3">
                <div className="inline-flex rounded-lg bg-[var(--fb-surface-alt)] p-0.5">
                  <button
                    type="button"
                    onClick={() => setEarningsSubTab('gifts')}
                    className={`rounded-md px-3 py-1 text-xs font-bold transition-colors ${
                      earningsSubTab === 'gifts'
                        ? 'bg-[var(--fb-surface)] text-[var(--fb-ink)] shadow-xs'
                        : 'text-[var(--fb-ink-muted)]'
                    }`}
                  >
                    Recent Gifts
                  </button>
                  <button
                    type="button"
                    onClick={() => setEarningsSubTab('ledger')}
                    className={`rounded-md px-3 py-1 text-xs font-bold transition-colors ${
                      earningsSubTab === 'ledger'
                        ? 'bg-[var(--fb-surface)] text-[var(--fb-ink)] shadow-xs'
                        : 'text-[var(--fb-ink-muted)]'
                    }`}
                  >
                    Wallet Ledger
                  </button>
                </div>

                <button
                  type="button"
                  disabled={(w?.recentGifts?.length || 0) === 0}
                  onClick={handleExportCsv}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--fb-border)] px-3 py-1.5 text-xs font-bold text-[var(--fb-ink)] hover:bg-[var(--fb-surface-alt)] disabled:opacity-40"
                >
                  <Download className="h-3.5 w-3.5" />
                  Export CSV
                </button>
              </div>

              {earningsSubTab === 'gifts' ? (
                (w?.recentGifts || []).length === 0 ? (
                  <p className="px-4 py-10 text-center text-xs text-[var(--fb-ink-muted)]">
                    Gifts received on your posts will appear here in real time.
                  </p>
                ) : (
                  <div className="divide-y divide-[var(--fb-border)]/70">
                    {(w?.recentGifts || []).map((g) => (
                      <div
                        key={g.id}
                        className="flex items-center justify-between gap-3 px-4 py-3 text-xs"
                      >
                        <div className="flex min-w-0 items-center gap-3">
                          <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[#EC4899]/10 text-lg">
                            {g.giftIcon}
                          </span>
                          <div className="min-w-0">
                            <p className="truncate font-bold text-[var(--fb-ink)]">
                              {g.sender?.fullName || 'Supporter'} · {g.giftName}
                            </p>
                            <p className="truncate text-[var(--fb-ink-muted)]">
                              <Coins className="mr-0.5 inline h-3 w-3 text-amber-500" />
                              {g.coins} coins · {formatRelativeTime(g.paidAt)}
                              {g.note ? ` · "${g.note}"` : ''}
                            </p>
                          </div>
                        </div>
                        <span className="shrink-0 font-extrabold text-emerald-600 dark:text-emerald-400 font-mono-tabular">
                          +{g.creatorAmountDisplay}
                        </span>
                      </div>
                    ))}
                  </div>
                )
              ) : (w?.ledger || []).length === 0 ? (
                <p className="px-4 py-10 text-center text-xs text-[var(--fb-ink-muted)]">
                  No ledger entries yet.
                </p>
              ) : (
                <div className="divide-y divide-[var(--fb-border)]/70">
                  {(w?.ledger || []).map((l) => (
                    <div
                      key={l.id}
                      className="flex items-center justify-between gap-3 px-4 py-3 text-xs"
                    >
                      <div className="min-w-0">
                        <p className="truncate font-bold text-[var(--fb-ink)]">{l.description}</p>
                        <p className="text-[var(--fb-ink-muted)]">
                          {l.txType} · {formatRelativeTime(l.createdAt)} · Balance:{' '}
                          {l.balanceAfterDisplay}
                        </p>
                      </div>
                      <span className="shrink-0 font-extrabold text-emerald-600 dark:text-emerald-400 font-mono-tabular">
                        +{l.amountDisplay}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </section>
          </div>
        )}

        {/* TAB 3: ANALYTICS */}
        {activeTab === 'analytics' && d && (
          <div className="space-y-4">
            <div className="flex items-center justify-between sm:hidden">
              <p className="text-xs font-bold text-[var(--fb-ink-muted)]">Window</p>
              <div className="inline-flex rounded-lg border border-[var(--fb-border)] bg-[var(--fb-surface)] p-0.5">
                {([7, 28, 90] as const).map((windowDays) => (
                  <button
                    key={windowDays}
                    type="button"
                    onClick={() => setDays(windowDays)}
                    className={`rounded-md px-3 py-1 text-xs font-bold font-mono-tabular ${
                      days === windowDays ? 'bg-[var(--fb-blue)] text-white' : 'text-[var(--fb-ink-muted)]'
                    }`}
                  >
                    {windowDays}d
                  </button>
                ))}
              </div>
            </div>

            <section className="grid grid-cols-2 gap-2.5 sm:grid-cols-4 sm:gap-3">
              <div className="rounded-xl border border-[var(--fb-border)] bg-[var(--fb-surface)] p-4">
                <p className="text-xs font-semibold text-[var(--fb-ink-muted)]">Views ({days}d)</p>
                <p className="mt-1 text-2xl font-extrabold text-[var(--fb-ink)] font-mono-tabular">
                  {formatCompactCount(d.currentViews)}
                </p>
                <DeltaReadout pct={d.viewsDeltaPct} label={periodLabel} />
              </div>
              <div className="rounded-xl border border-[var(--fb-border)] bg-[var(--fb-surface)] p-4">
                <p className="text-xs font-semibold text-[var(--fb-ink-muted)]">Engagement</p>
                <p className="mt-1 text-2xl font-extrabold text-[var(--fb-ink)] font-mono-tabular">
                  {formatCompactCount(d.currentEngagement)}
                </p>
                <DeltaReadout pct={d.engagementDeltaPct} label={periodLabel} />
              </div>
              <div className="rounded-xl border border-[var(--fb-border)] bg-[var(--fb-surface)] p-4">
                <p className="text-xs font-semibold text-[var(--fb-ink-muted)]">Published</p>
                <p className="mt-1 text-2xl font-extrabold text-[var(--fb-ink)] font-mono-tabular">
                  {d.currentPosts}
                </p>
                <DeltaReadout pct={postsDelta} label={periodLabel} />
              </div>
              <div className="rounded-xl border border-[var(--fb-border)] bg-[var(--fb-surface)] p-4">
                <p className="text-xs font-semibold text-[var(--fb-ink-muted)]">Engagement Rate</p>
                <p className="mt-1 text-2xl font-extrabold text-[#EC4899] font-mono-tabular">
                  {d.currentViews > 0
                    ? `${Math.min(100, Math.round((d.currentEngagement / d.currentViews) * 1000) / 10)}%`
                    : '0%'}
                </p>
                <p className="text-[11px] text-[var(--fb-ink-muted)]">per view</p>
              </div>
            </section>

            <ActivityTrendChart series={d.series} days={d.days} />
          </div>
        )}

        {/* TAB 4: CONTENT */}
        {activeTab === 'content' && d && (
          <section className="overflow-hidden rounded-xl border border-[var(--fb-border)] bg-[var(--fb-surface)]">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--fb-border)] px-4 py-3.5">
              <div>
                <h2 className="text-base font-extrabold text-[var(--fb-ink)]">All Top Content</h2>
                <p className="text-xs text-[var(--fb-ink-muted)]">
                  {d.totalPostsAllTime} published · {d.currentPosts} in the last {d.days} days
                </p>
              </div>
              <button
                type="button"
                onClick={() => openCreate({ mode: 'post' })}
                className="inline-flex items-center gap-1.5 rounded-lg bg-[var(--fb-blue)] px-3 py-1.5 text-xs font-bold text-white"
              >
                <PenLine className="h-3.5 w-3.5" />
                New Post
              </button>
            </div>
            {renderContentList()}
          </section>
        )}

        {/* TAB 5: GIFT & PAYOUT SETTINGS (only for approved creators) */}
        {giftsApproved && activeTab === 'settings' && (
          <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
            <section className="space-y-4 rounded-xl border border-[var(--fb-border)] bg-[var(--fb-surface)] p-4 sm:p-5 lg:col-span-7">
              <div>
                <h2 className="text-base font-extrabold text-[var(--fb-ink)]">
                  Gift Preferences
                </h2>
                <p className="text-xs text-[var(--fb-ink-muted)]">
                  Control how supporters can send gifts on your posts.
                </p>
              </div>

              <div className="space-y-3">
                {(
                  [
                    {
                      key: 'giftsEnabled' as const,
                      title: 'Accept gifts on my posts',
                      desc: 'When paused, supporters cannot send new gifts to your content.',
                    },
                    {
                      key: 'allowNotes' as const,
                      title: 'Allow gift notes',
                      desc: 'Let supporters attach a short message with their gift.',
                    },
                    {
                      key: 'showThankYou' as const,
                      title: 'Show thank-you message',
                      desc: 'Display your custom thank-you note after a gift is sent.',
                    },
                  ] as const
                ).map((item) => (
                  <label
                    key={item.key}
                    className="flex cursor-pointer items-center justify-between gap-4 rounded-xl border border-[var(--fb-border)] bg-[var(--fb-surface-alt)]/50 p-3.5"
                  >
                    <div>
                      <p className="text-sm font-bold text-[var(--fb-ink)]">{item.title}</p>
                      <p className="text-xs text-[var(--fb-ink-muted)]">{item.desc}</p>
                    </div>
                    <input
                      type="checkbox"
                      checked={settingsForm[item.key]}
                      onChange={(e) =>
                        setSettingsForm((prev) => ({ ...prev, [item.key]: e.target.checked }))
                      }
                      className="h-5 w-5 shrink-0 accent-[#EC4899]"
                    />
                  </label>
                ))}
              </div>

              <div>
                <label className="mb-1 block text-xs font-bold text-[var(--fb-ink)]">
                  Custom Thank-You Message
                </label>
                <input
                  type="text"
                  maxLength={200}
                  value={settingsForm.thankYouMessage}
                  onChange={(e) =>
                    setSettingsForm((prev) => ({ ...prev, thankYouMessage: e.target.value }))
                  }
                  className="w-full rounded-xl border border-[var(--fb-border)] bg-[var(--fb-surface-alt)] px-3.5 py-2.5 text-sm text-[var(--fb-ink)] focus:border-[#EC4899] focus:outline-none"
                />
              </div>

              <div>
                <label className="mb-1 block text-xs font-bold text-[var(--fb-ink)]">
                  Minimum Coins per Gift
                </label>
                <input
                  type="number"
                  min={0}
                  max={10000}
                  value={settingsForm.minCoins}
                  onChange={(e) =>
                    setSettingsForm((prev) => ({
                      ...prev,
                      minCoins: Math.max(0, Math.min(10000, Number(e.target.value) || 0)),
                    }))
                  }
                  className="w-full max-w-[180px] rounded-xl border border-[var(--fb-border)] bg-[var(--fb-surface-alt)] px-3.5 py-2 text-sm font-mono-tabular text-[var(--fb-ink)] focus:border-[#EC4899] focus:outline-none"
                />
                <p className="mt-1 text-[11px] text-[var(--fb-ink-muted)]">
                  Set to 0 to allow every gift bundle.
                </p>
              </div>
            </section>

            <section className="flex flex-col justify-between space-y-4 rounded-xl border border-[var(--fb-border)] bg-[var(--fb-surface)] p-4 sm:p-5 lg:col-span-5">
              <div className="space-y-4">
                <div>
                  <h2 className="text-base font-extrabold text-[var(--fb-ink)]">
                    Payout Method
                  </h2>
                  <p className="text-xs text-[var(--fb-ink-muted)]">
                    Where you prefer to receive creator earnings (kept private).
                  </p>
                </div>

                <div>
                  <label className="mb-1 block text-xs font-bold text-[var(--fb-ink)]">
                    Preferred Method
                  </label>
                  <select
                    value={settingsForm.payoutMethod}
                    onChange={(e) =>
                      setSettingsForm((prev) => ({
                        ...prev,
                        payoutMethod: e.target.value as CreatorGiftSettings['payoutMethod'],
                      }))
                    }
                    className="w-full rounded-xl border border-[var(--fb-border)] bg-[var(--fb-surface-alt)] px-3.5 py-2.5 text-sm font-semibold text-[var(--fb-ink)] focus:border-[#EC4899] focus:outline-none"
                  >
                    <option value="none">Not set yet</option>
                    <option value="mpesa">M-Pesa</option>
                    <option value="bank">Bank Transfer</option>
                    <option value="paypal">PayPal</option>
                  </select>
                </div>

                {settingsForm.payoutMethod !== 'none' && (
                  <div>
                    <label className="mb-1 block text-xs font-bold text-[var(--fb-ink)]">
                      {settingsForm.payoutMethod === 'mpesa'
                        ? 'M-Pesa Phone Number'
                        : settingsForm.payoutMethod === 'paypal'
                          ? 'PayPal Email'
                          : 'Bank Account / Routing Info'}
                    </label>
                    <input
                      type="text"
                      maxLength={120}
                      value={settingsForm.payoutDestination}
                      onChange={(e) =>
                        setSettingsForm((prev) => ({
                          ...prev,
                          payoutDestination: e.target.value,
                        }))
                      }
                      placeholder={
                        settingsForm.payoutMethod === 'mpesa'
                          ? '+254 7XX XXX XXX'
                          : settingsForm.payoutMethod === 'paypal'
                            ? 'you@example.com'
                            : 'Bank name & account number'
                      }
                      className="w-full rounded-xl border border-[var(--fb-border)] bg-[var(--fb-surface-alt)] px-3.5 py-2.5 text-sm text-[var(--fb-ink)] focus:border-[#EC4899] focus:outline-none"
                    />
                  </div>
                )}
              </div>

              <button
                type="button"
                disabled={saveSettingsMutation.isPending}
                onClick={() => saveSettingsMutation.mutate(settingsForm)}
                className="flex w-full items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-[#EC4899] to-[#8B5CF6] py-3 text-sm font-extrabold text-white shadow-md shadow-pink-500/20 hover:brightness-110 disabled:opacity-50"
              >
                {saveSettingsMutation.isPending ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : settingsSaved ? (
                  <Check className="h-4 w-4" />
                ) : (
                  <Settings className="h-4 w-4" />
                )}
                <span>{settingsSaved ? 'Saved!' : 'Save Creator Settings'}</span>
              </button>
            </section>
          </div>
        )}
      </main>
    </div>
  );
}
