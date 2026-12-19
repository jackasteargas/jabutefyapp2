import React, { useEffect, useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { ArrowDown, ArrowUp, CheckCircle2, Database, Eye, RotateCcw, Sliders, Sparkles } from 'lucide-react';
import { apiFetch } from '../../../lib/api';
import type {
  EditableRankingWeights,
  RankingAdvisorSuggestion,
  RankingPreviewItem,
  SmartAdvisorHistory,
  SmartStudioSettings,
} from './types';

interface AdminRankingStudioPanelProps {
  settings: SmartStudioSettings;
  weights: EditableRankingWeights;
  defaultWeights: EditableRankingWeights;
  advisorHistory: SmartAdvisorHistory | null;
  metricsSummary: SmartAdvisorHistory['metricsSummary'];
  vectorStats?: {
    indexedPosts: number;
    totalPosts: number;
  };
  engineAvailable: boolean;
}

type SurfaceTab = 'feed' | 'trending' | 'videos' | 'creators';

interface SliderMeta {
  surface: keyof EditableRankingWeights;
  key: string;
  label: string;
  hint: string;
  min: number;
  max: number;
  step: number;
}

const SLIDER_GROUPS: Record<SurfaceTab, SliderMeta[]> = {
  feed: [
    { surface: 'feed', key: 'recencyMax', label: 'Recency Boost', hint: 'Weight on fresh posts vs. evergreen posts', min: 0, max: 40, step: 0.5 },
    { surface: 'feed', key: 'engagementRateWeight', label: 'Engagement Rate', hint: 'Likes, replies, saves & shares per view', min: 0, max: 90, step: 1 },
    { surface: 'feed', key: 'recentVelocityWeight', label: '24h Momentum', hint: 'Boost for active recent interactions', min: 0, max: 20, step: 0.5 },
    { surface: 'feed', key: 'preferredTagBoostPerMatch', label: 'Topic Match Boost', hint: 'Matching post & smart topics to viewer interests', min: 0, max: 16, step: 0.5 },
    { surface: 'feed', key: 'semanticMatchWeight', label: 'Taste Match Weight', hint: 'Matches post meaning & visuals to viewer activity', min: 0, max: 45, step: 0.5 },
    { surface: 'feed', key: 'aiQualityMaxBoost', label: 'New Creator Quality Boost', hint: 'Extra lift for strong low-exposure creator posts', min: 0, max: 25, step: 0.5 },
    { surface: 'feed', key: 'coldStartMaxBoost', label: 'Fresh Upload Cold-Start', hint: 'Early discovery lift during first 24h', min: 0, max: 30, step: 0.5 },
    { surface: 'feed', key: 'friendAuthorBoost', label: 'Friend Affinity', hint: 'Boost for posts from connected friends', min: 0, max: 35, step: 0.5 },
    { surface: 'feed', key: 'followedAuthorBoost', label: 'Followed Creator Boost', hint: 'Boost for creators the viewer follows', min: 0, max: 35, step: 0.5 },
    { surface: 'feed', key: 'videoCompletionWeight', label: 'Video Retention Boost', hint: 'Reward high completion rates in Home feed', min: 0, max: 40, step: 0.5 },
    { surface: 'feed', key: 'consecutiveAuthorPenalty', label: 'Creator Diversity Penalty', hint: 'Prevents back-to-back posts by the same creator', min: 0, max: 40, step: 1 },
    { surface: 'signals', key: 'reportPenaltyPerEvent', label: 'Report Quality Penalty', hint: 'Demotion per open report across feeds', min: 0, max: 25, step: 0.5 },
  ],
  trending: [
    { surface: 'trending', key: 'gravity', label: 'Time Decay Gravity', hint: 'Higher = faster turnover toward newest viral posts', min: 0.3, max: 2.2, step: 0.05 },
    { surface: 'trending', key: 'recentInteractionBonus', label: '24h Velocity Multiplier', hint: 'Weight on interactions in the past 24 hours', min: 0, max: 12, step: 0.5 },
    { surface: 'trending', key: 'engagementRateWeight', label: 'Engagement Rate Weight', hint: 'Balances views against meaningful replies/shares', min: 0, max: 50, step: 1 },
    { surface: 'trending', key: 'shareWeight', label: 'Share Weight', hint: 'Multiplier on reshares inside momentum numerator', min: 0, max: 15, step: 0.5 },
    { surface: 'trending', key: 'commentWeight', label: 'Comment Weight', hint: 'Multiplier on discussion comments', min: 0, max: 15, step: 0.5 },
    { surface: 'trending', key: 'videoCompletionWeight', label: 'Video Retention Bonus', hint: 'Retention boost for trending videos', min: 0, max: 30, step: 0.5 },
    { surface: 'trending', key: 'consecutiveAuthorPenalty', label: 'Creator Spread Penalty', hint: 'Keeps Trending diverse across creators', min: 0, max: 35, step: 1 },
  ],
  videos: [
    { surface: 'videos', key: 'watchCompletionWeight', label: 'Watch Completion Weight', hint: 'Rewards videos viewers finish watching', min: 0, max: 55, step: 1 },
    { surface: 'videos', key: 'engagementRateWeight', label: 'Engagement Rate Weight', hint: 'Interaction rate relative to views', min: 0, max: 90, step: 1 },
    { surface: 'videos', key: 'historyTagMatchWeight', label: 'Viewer Topic Affinity', hint: 'Matches viewer watch topics to candidate videos', min: 0, max: 25, step: 0.5 },
    { surface: 'videos', key: 'semanticMatchWeight', label: 'Taste Match Weight', hint: 'Matches video themes & visuals to viewer history', min: 0, max: 45, step: 0.5 },
    { surface: 'videos', key: 'followedCreatorBoost', label: 'Followed Creator Lift', hint: 'Boosts videos from followed creators', min: 0, max: 35, step: 0.5 },
    { surface: 'videos', key: 'aiQualityMaxBoost', label: 'New Creator Quality Boost', hint: 'Lifts high-quality uploads from newer creators', min: 0, max: 25, step: 0.5 },
    { surface: 'videos', key: 'recencyMax', label: 'Fresh Video Lift', hint: 'Early momentum for newer uploads', min: 0, max: 30, step: 0.5 },
    { surface: 'videos', key: 'alreadyWatchedPenalty', label: 'Rewatch Demotion', hint: 'Avoids repeating videos already watched', min: 0, max: 35, step: 1 },
    { surface: 'videos', key: 'consecutiveAuthorPenalty', label: 'Creator Diversity Penalty', hint: 'Spreads consecutive queue entries across creators', min: 0, max: 35, step: 1 },
  ],
  creators: [
    { surface: 'creators', key: 'mutualFriendLogWeight', label: 'Mutual Connections', hint: 'Priority for overlapping friend networks', min: 0, max: 30, step: 0.5 },
    { surface: 'creators', key: 'followerLogWeight', label: 'Follower Momentum', hint: 'Log-scaled audience size weight', min: 0, max: 20, step: 0.5 },
    { surface: 'creators', key: 'contentEngagementRateWeight', label: 'Content Quality Rate', hint: 'Overall engagement ratio on creator posts', min: 0, max: 60, step: 1 },
    { surface: 'creators', key: 'coldStartNewCreatorBoost', label: 'New Creator Discovery', hint: 'Discovery window boost for newer active creators', min: 0, max: 20, step: 0.5 },
    { surface: 'creators', key: 'verifiedBoost', label: 'Verified Account Lift', hint: 'Modest signal for verified creators', min: 0, max: 20, step: 0.5 },
    { surface: 'creators', key: 'reportPenaltyPerEvent', label: 'Safety Report Demotion', hint: 'Strong demotion when creator has open reports', min: 0, max: 50, step: 1 },
  ],
};

export function AdminRankingStudioPanel({
  settings,
  weights,
  defaultWeights,
  advisorHistory,
  metricsSummary,
  vectorStats,
  engineAvailable,
}: AdminRankingStudioPanelProps) {
  const queryClient = useQueryClient();
  const [surfaceTab, setSurfaceTab] = useState<SurfaceTab>('feed');
  const [draftWeights, setDraftWeights] = useState<EditableRankingWeights>(weights);
  const [previewItems, setPreviewItems] = useState<RankingPreviewItem[] | null>(null);
  const [notice, setNotice] = useState('');
  const [errorMsg, setErrorMsg] = useState('');
  const [appliedPresetTitle, setAppliedPresetTitle] = useState('');

  useEffect(() => {
    setDraftWeights(weights);
  }, [weights]);

  const saveWeightsMutation = useMutation({
    mutationFn: (payload: { resetToDefaults?: boolean; weights?: EditableRankingWeights }) =>
      apiFetch<{ weights: EditableRankingWeights }>('/api/admin/studio/weights', {
        method: 'PUT',
        body: JSON.stringify(payload),
      }),
    onSuccess: (res, vars) => {
      setDraftWeights(res.weights);
      setAppliedPresetTitle('');
      setErrorMsg('');
      setNotice(
        vars.resetToDefaults ? 'Ranking weights reset to baseline defaults.' : 'Live weights saved.'
      );
      setTimeout(() => setNotice(''), 3000);
      queryClient.invalidateQueries({ queryKey: ['admin', 'studio', 'state'] });
    },
    onError: (err: any) => {
      setErrorMsg(err?.message || 'Failed to save ranking weights.');
    },
  });

  const previewMutation = useMutation({
    mutationFn: (candidateWeights: EditableRankingWeights) =>
      apiFetch<{ items: RankingPreviewItem[] }>('/api/admin/studio/weights/preview', {
        method: 'POST',
        body: JSON.stringify({
          surface: surfaceTab,
          weights: candidateWeights,
        }),
      }),
    onSuccess: (res) => {
      setErrorMsg('');
      setPreviewItems(res.items);
    },
    onError: (err: any) => {
      setErrorMsg(err?.message || 'Unable to generate ranking preview.');
    },
  });

  const recommendMutation = useMutation({
    mutationFn: () =>
      apiFetch<{ advisorHistory: SmartAdvisorHistory }>('/api/admin/studio/weights/recommend', {
        method: 'POST',
      }),
    onSuccess: () => {
      setErrorMsg('');
      queryClient.invalidateQueries({ queryKey: ['admin', 'studio', 'state'] });
    },
    onError: (err: any) => {
      setErrorMsg(err?.message || 'Unable to generate optimization advice.');
    },
  });

  const indexMutation = useMutation({
    mutationFn: () =>
      apiFetch<{
        indexed: number;
        skipped: number;
        vectorStats: { indexedPosts: number; totalPosts: number };
      }>('/api/admin/studio/index-vectors', {
        method: 'POST',
        body: JSON.stringify({ limit: 10 }),
      }),
    onSuccess: (res) => {
      setErrorMsg('');
      setNotice(
        res.indexed > 0
          ? `Indexed ${res.indexed} recent post${res.indexed === 1 ? '' : 's'} for Semantic Interest Matching.`
          : 'Recent posts are already up to date in the Semantic Discovery Index.'
      );
      setTimeout(() => setNotice(''), 3500);
      queryClient.invalidateQueries({ queryKey: ['admin', 'studio', 'state'] });
    },
    onError: (err: any) => {
      setErrorMsg(err?.message || 'Unable to index recent posts right now.');
    },
  });

  const updateSlider = (surface: keyof EditableRankingWeights, key: string, val: number) => {
    setDraftWeights((prev) => ({
      ...prev,
      [surface]: {
        ...(prev[surface] as Record<string, number>),
        [key]: val,
      },
    }));
  };

  const applySuggestionToSliders = (suggestion: RankingAdvisorSuggestion) => {
    let next: EditableRankingWeights = JSON.parse(JSON.stringify(draftWeights));
    for (const ch of suggestion.changes) {
      const target = next[ch.surface] as Record<string, number> | undefined;
      if (target && Object.prototype.hasOwnProperty.call(target, ch.parameter)) {
        target[ch.parameter] = ch.suggestedValue;
      }
    }
    setDraftWeights(next);
    setAppliedPresetTitle(suggestion.title);
    previewMutation.mutate(next);
  };

  const customOverrideLive = settings.masterEnabled && settings.customWeightsEnabled;
  const activeSliders = SLIDER_GROUPS[surfaceTab];

  return (
    <div className="space-y-5">
      {notice && (
        <div className="flex items-center gap-2 rounded-lg border border-[#31A24C]/40 bg-emerald-50 px-3.5 py-2 text-xs font-semibold text-emerald-800 dark:bg-emerald-950/30 dark:text-emerald-300">
          <CheckCircle2 className="h-4 w-4 shrink-0" />
          <span>{notice}</span>
        </div>
      )}

      {errorMsg && (
        <div className="rounded-lg border border-[#E41E3F]/40 bg-rose-50 px-3.5 py-2 text-xs font-semibold text-[#E41E3F] dark:bg-rose-950/30">
          {errorMsg}
        </div>
      )}

      {!customOverrideLive && (
        <div className="rounded-lg border border-[#E4E6EB] bg-[#F8FAFC] px-3.5 py-2.5 text-xs text-[#65676B] dark:border-[#3E4042] dark:bg-[#18191A] dark:text-[#B0B3B8]">
          <strong>Baseline Mode Active:</strong> Live feeds currently use baseline default weights. You can adjust sliders, simulate rank previews, and test recommendations safely without affecting users until you enable <strong>Custom Ranking Override</strong> above.
        </div>
      )}

      <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
        {/* Left: Surface Tabs & Live Sliders */}
        <div className="space-y-4 rounded-xl border border-[#E4E6EB] bg-white p-4 lg:col-span-7 dark:border-[#3E4042] dark:bg-[#242526]">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#E4E6EB] pb-3 dark:border-[#3E4042]">
            <div className="flex items-center gap-2">
              <Sliders className="h-4 w-4 text-[#0866FF]" />
              <h3 className="text-sm font-bold text-[#050505] dark:text-[#E4E6EB]">
                Algorithm Weight Sliders
              </h3>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                disabled={previewMutation.isPending}
                onClick={() => previewMutation.mutate(draftWeights)}
                className="flex items-center gap-1.5 whitespace-nowrap rounded-lg border border-[#CED0D4] px-3 py-1.5 text-xs font-semibold text-[#050505] hover:bg-[#F0F2F5] dark:border-[#3E4042] dark:text-[#E4E6EB] dark:hover:bg-[#3A3B3C]"
              >
                <Eye className="h-3.5 w-3.5" />
                {previewMutation.isPending ? 'Simulating...' : 'Preview Impact'}
              </button>
              <button
                type="button"
                disabled={saveWeightsMutation.isPending}
                onClick={() => saveWeightsMutation.mutate({ resetToDefaults: true })}
                className="flex items-center gap-1.5 whitespace-nowrap rounded-lg border border-[#CED0D4] px-3 py-1.5 text-xs font-semibold text-[#65676B] hover:bg-[#F0F2F5] dark:border-[#3E4042] dark:text-[#B0B3B8] dark:hover:bg-[#3A3B3C]"
              >
                <RotateCcw className="h-3.5 w-3.5" />
                Reset
              </button>
              <button
                type="button"
                disabled={saveWeightsMutation.isPending}
                onClick={() => saveWeightsMutation.mutate({ weights: draftWeights })}
                className="whitespace-nowrap rounded-lg bg-[#0866FF] px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-[#075CE6] disabled:opacity-50"
              >
                {saveWeightsMutation.isPending ? 'Saving...' : 'Save Weights'}
              </button>
            </div>
          </div>

          {appliedPresetTitle && (
            <div className="rounded-lg border border-[#0866FF]/30 bg-[#EBF5FF] px-3 py-2 text-xs text-[#0866FF] dark:bg-[#0866FF]/15 dark:text-[#60A5FA]">
              Draft loaded from preset <strong>{appliedPresetTitle}</strong>. Click <strong>Save Weights</strong> to persist these values.
            </div>
          )}

          {/* Surface Selector */}
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
            {(
              [
                { id: 'feed', label: 'Home For You' },
                { id: 'trending', label: 'Trending' },
                { id: 'videos', label: 'Videos & Reels' },
                { id: 'creators', label: 'Creators' },
              ] as const
            ).map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => {
                  setSurfaceTab(tab.id);
                  setPreviewItems(null);
                }}
                className={`rounded-lg border px-2.5 py-2 text-xs font-semibold transition-colors ${
                  surfaceTab === tab.id
                    ? 'border-[#0866FF] bg-[#EBF5FF] text-[#0866FF] dark:bg-[#0866FF]/15 dark:text-[#60A5FA]'
                    : 'border-[#CED0D4] text-[#65676B] hover:bg-[#F0F2F5] dark:border-[#3E4042] dark:text-[#B0B3B8] dark:hover:bg-[#3A3B3C]'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>

          {/* Sliders */}
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            {activeSliders.map((meta) => {
              const currentSurface = draftWeights[meta.surface] as Record<string, number>;
              const defaultSurface = defaultWeights[meta.surface] as Record<string, number>;
              const value = currentSurface[meta.key] ?? 0;
              const baseline = defaultSurface[meta.key] ?? 0;
              const changed = Math.abs(value - baseline) > 0.001;

              return (
                <div
                  key={`${meta.surface}.${meta.key}`}
                  className="rounded-lg border border-[#E4E6EB] p-3 dark:border-[#3E4042]"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <p className="text-xs font-bold text-[#050505] dark:text-[#E4E6EB]">
                        {meta.label}
                      </p>
                      <p className="text-[11px] text-[#65676B] dark:text-[#B0B3B8]">
                        {meta.hint}
                      </p>
                    </div>
                    <div className="text-right font-mono tabular-nums">
                      <span
                        className={`text-xs font-bold ${
                          changed ? 'text-[#0866FF]' : 'text-[#050505] dark:text-[#E4E6EB]'
                        }`}
                      >
                        {value}
                      </span>
                      {changed && (
                        <p className="text-[10px] text-[#65676B]">base {baseline}</p>
                      )}
                    </div>
                  </div>
                  <input
                    type="range"
                    min={meta.min}
                    max={meta.max}
                    step={meta.step}
                    value={value}
                    onChange={(e) =>
                      updateSlider(meta.surface, meta.key, Number(e.target.value))
                    }
                    className="mt-2.5 w-full accent-[#0866FF]"
                  />
                </div>
              );
            })}
          </div>
        </div>

        {/* Right: Semantic Index, Smart Weight Advisor & Live Preview Table */}
        <div className="space-y-4 lg:col-span-5">
          {/* Semantic Discovery Index */}
          <div className="space-y-2.5 rounded-xl border border-[#E4E6EB] bg-white p-4 dark:border-[#3E4042] dark:bg-[#242526]">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Database className="h-4 w-4 text-[#0866FF]" />
                <div>
                  <h3 className="text-sm font-bold text-[#050505] dark:text-[#E4E6EB]">
                    Semantic Discovery Index
                  </h3>
                  <p className="text-[11px] text-[#65676B] dark:text-[#B0B3B8]">
                    {vectorStats
                      ? `${vectorStats.indexedPosts} / ${vectorStats.totalPosts} posts indexed for interest similarity`
                      : 'Backfills existing posts for deeper topic & visual matching'}
                  </p>
                </div>
              </div>
              <button
                type="button"
                disabled={!settings.masterEnabled || !engineAvailable || indexMutation.isPending}
                onClick={() => indexMutation.mutate()}
                className="whitespace-nowrap shrink-0 rounded-lg border border-[#CED0D4] px-3 py-1.5 text-xs font-semibold text-[#050505] hover:bg-[#F0F2F5] disabled:opacity-50 dark:border-[#3E4042] dark:text-[#E4E6EB] dark:hover:bg-[#3A3B3C]"
              >
                {indexMutation.isPending ? 'Indexing...' : 'Index Recent Posts'}
              </button>
            </div>
            {!settings.masterEnabled && (
              <p className="text-[11px] text-[#65676B] dark:text-[#B0B3B8]">
                Enable Testing Mode above to run discovery indexing batches.
              </p>
            )}
          </div>

          {/* Smart Weight Advisor */}
          <div className="space-y-3 rounded-xl border border-[#E4E6EB] bg-white p-4 dark:border-[#3E4042] dark:bg-[#242526]">
            <div className="flex items-center justify-between gap-2 border-b border-[#E4E6EB] pb-2.5 dark:border-[#3E4042]">
              <div>
                <h3 className="text-sm font-bold text-[#050505] dark:text-[#E4E6EB]">
                  Smart Weight Advisor
                </h3>
                <p className="text-[11px] text-[#65676B] dark:text-[#B0B3B8]">
                  Inspects real engagement &amp; retention trends to propose preset adjustments.
                </p>
              </div>
              <button
                type="button"
                disabled={!engineAvailable || recommendMutation.isPending}
                onClick={() => recommendMutation.mutate()}
                className="flex items-center gap-1.5 whitespace-nowrap rounded-lg bg-[#0866FF] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[#075CE6] disabled:opacity-50"
              >
                <Sparkles className="h-3.5 w-3.5" />
                {recommendMutation.isPending ? 'Analyzing...' : 'Recommend'}
              </button>
            </div>

            {/* Platform Snapshot */}
            <div className="grid grid-cols-4 gap-2 rounded-lg border border-[#E4E6EB] bg-[#F8FAFC] p-2.5 text-center dark:border-[#3E4042] dark:bg-[#18191A]">
              <div>
                <p className="font-mono text-xs font-bold tabular-nums">
                  {metricsSummary.samplePosts}
                </p>
                <p className="text-[10px] uppercase text-[#65676B]">30d Posts</p>
              </div>
              <div>
                <p className="font-mono text-xs font-bold tabular-nums">
                  {metricsSummary.avgEngagementRatePct}%
                </p>
                <p className="text-[10px] uppercase text-[#65676B]">Eng. Rate</p>
              </div>
              <div>
                <p className="font-mono text-xs font-bold tabular-nums">
                  {metricsSummary.avgVideoCompletionPct}%
                </p>
                <p className="text-[10px] uppercase text-[#65676B]">Watch Avg</p>
              </div>
              <div>
                <p className="font-mono text-xs font-bold tabular-nums">
                  {metricsSummary.newCreatorSharePct}%
                </p>
                <p className="text-[10px] uppercase text-[#65676B]">New Auth</p>
              </div>
            </div>

            {advisorHistory?.suggestions && advisorHistory.suggestions.length > 0 ? (
              <div className="space-y-2.5">
                {advisorHistory.suggestions.map((sug) => (
                  <div
                    key={sug.id}
                    className="space-y-2 rounded-lg border border-[#E4E6EB] p-3 dark:border-[#3E4042]"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <p className="text-xs font-bold text-[#050505] dark:text-[#E4E6EB]">
                          {sug.title}
                        </p>
                        <p className="text-[11px] text-[#65676B] dark:text-[#B0B3B8]">
                          {sug.summary}
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() => applySuggestionToSliders(sug)}
                        className="whitespace-nowrap shrink-0 rounded-md border border-[#0866FF] px-2.5 py-1 text-[11px] font-semibold text-[#0866FF] hover:bg-[#EBF5FF] dark:hover:bg-[#0866FF]/15"
                      >
                        Load Preset
                      </button>
                    </div>
                    <p className="text-[11px] text-[#65676B] dark:text-[#B0B3B8]">
                      {sug.rationale}
                    </p>
                    <div className="flex flex-wrap gap-x-3 gap-y-1 border-t border-[#E4E6EB] pt-1.5 font-mono text-[11px] tabular-nums text-[#050505] dark:border-[#3E4042] dark:text-[#E4E6EB]">
                      {sug.changes.map((c) => (
                        <span key={`${c.surface}.${c.parameter}`}>
                          {c.label}: {c.currentValue} → <strong>{c.suggestedValue}</strong>
                        </span>
                      ))}
                    </div>
                  </div>
                ))}
              </div>
            ) : (
              <p className="py-2 text-center text-xs text-[#65676B] dark:text-[#B0B3B8]">
                Click <strong>Recommend</strong> to generate tailored preset suggestions from recent engagement and retention data.
              </p>
            )}
          </div>

          {/* Ranking Preview Table */}
          <div className="space-y-2.5 rounded-xl border border-[#E4E6EB] bg-white p-4 dark:border-[#3E4042] dark:bg-[#242526]">
            <div className="flex items-center justify-between border-b border-[#E4E6EB] pb-2 dark:border-[#3E4042]">
              <h3 className="text-sm font-bold text-[#050505] dark:text-[#E4E6EB]">
                Ranking Simulation Preview
              </h3>
              <span className="text-[11px] font-semibold uppercase text-[#65676B]">
                {surfaceTab}
              </span>
            </div>

            {previewItems && previewItems.length > 0 ? (
              <div className="divide-y divide-[#E4E6EB] text-xs dark:divide-[#3E4042]">
                {previewItems.slice(0, 10).map((item) => (
                  <div key={item.id} className="flex items-center justify-between gap-2 py-2">
                    <div className="min-w-0 flex-1">
                      <p className="truncate font-semibold text-[#050505] dark:text-[#E4E6EB]">
                        #{item.proposedRank} · {item.title}
                      </p>
                      <p className="font-mono text-[11px] tabular-nums text-[#65676B] dark:text-[#B0B3B8]">
                        @{item.authorUsername} · Score {item.baselineScore} → {item.proposedScore}
                      </p>
                    </div>
                    <span
                      className={`inline-flex shrink-0 items-center gap-0.5 font-mono text-xs font-bold tabular-nums ${
                        item.delta > 0
                          ? 'text-[#31A24C]'
                          : item.delta < 0
                            ? 'text-[#E41E3F]'
                            : 'text-[#65676B]'
                      }`}
                    >
                      {item.delta > 0 && <ArrowUp className="h-3 w-3" />}
                      {item.delta < 0 && <ArrowDown className="h-3 w-3" />}
                      {item.delta === 0 ? '—' : item.delta > 0 ? `+${item.delta}` : item.delta}
                    </span>
                  </div>
                ))}
              </div>
            ) : (
              <p className="py-4 text-center text-xs text-[#65676B] dark:text-[#B0B3B8]">
                Adjust any slider or load a preset, then click <strong>Preview Impact</strong> to see how real posts re-order before saving.
              </p>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
