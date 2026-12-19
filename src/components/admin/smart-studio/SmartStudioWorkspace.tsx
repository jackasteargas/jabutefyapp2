import React, { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Power, ShieldCheck, Sliders } from 'lucide-react';
import { apiFetch } from '../../../lib/api';
import { AdminRankingStudioPanel } from './AdminRankingStudioPanel';
import { AdminSafetyStudioPanel } from './AdminSafetyStudioPanel';
import type { SmartStudioSettings, SmartStudioStateResponse } from './types';

interface SmartStudioWorkspaceProps {
  onJumpToRules?: () => void;
}

export function SmartStudioWorkspace({ onJumpToRules }: SmartStudioWorkspaceProps) {
  const queryClient = useQueryClient();
  const [subTab, setSubTab] = useState<'safety' | 'ranking'>('safety');

  const studioQuery = useQuery({
    queryKey: ['admin', 'studio', 'state'],
    queryFn: () => apiFetch<SmartStudioStateResponse>('/api/admin/studio/state'),
  });

  const switchMutation = useMutation({
    mutationFn: (
      patch: Partial<
        Pick<
          SmartStudioSettings,
          | 'masterEnabled'
          | 'autoDetectionEnabled'
          | 'rankingEnrichmentEnabled'
          | 'vectorSearchEnabled'
          | 'customWeightsEnabled'
        >
      >
    ) =>
      apiFetch<{ settings: SmartStudioSettings }>('/api/admin/studio/switches', {
        method: 'PATCH',
        body: JSON.stringify(patch),
      }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['admin', 'studio', 'state'] });
    },
  });

  if (studioQuery.isLoading) {
    return (
      <div className="space-y-4">
        <div className="h-28 animate-pulse rounded-xl border border-[#E4E6EB] bg-white dark:border-[#3E4042] dark:bg-[#242526]" />
        <div className="h-72 animate-pulse rounded-xl border border-[#E4E6EB] bg-white dark:border-[#3E4042] dark:bg-[#242526]" />
      </div>
    );
  }

  if (studioQuery.isError || !studioQuery.data) {
    return (
      <div className="rounded-xl border border-[#E41E3F]/30 bg-white p-6 text-center text-sm text-[#E41E3F] dark:bg-[#242526]">
        Unable to load Safety &amp; Ranking Studio configuration right now.
      </div>
    );
  }

  const {
    engineAvailable,
    settings,
    weights,
    defaultWeights,
    advisorHistory,
    metricsSummary,
    vectorStats,
  } = studioQuery.data;

  return (
    <div className="space-y-5">
      {/* Master Kill-Switch & Module Controls */}
      <div className="space-y-4 rounded-xl border border-[#E4E6EB] bg-white p-4 dark:border-[#3E4042] dark:bg-[#242526]">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <div className="flex items-center gap-2">
              <span
                className={`inline-block h-2.5 w-2.5 rounded-full ${
                  settings.masterEnabled ? 'bg-[#31A24C]' : 'bg-[#65676B]'
                }`}
              />
              <h2 className="text-base font-bold text-[#050505] dark:text-[#E4E6EB]">
                Safety &amp; Ranking Studio{' '}
                <span className="font-normal text-[#65676B] dark:text-[#B0B3B8]">
                  · {settings.masterEnabled ? 'Active Testing' : 'Disabled (Standard Mode)'}
                </span>
              </h2>
            </div>
            <p className="mt-0.5 text-xs text-[#65676B] dark:text-[#B0B3B8]">
              {settings.masterEnabled
                ? 'Automation hooks are enabled according to the sub-switches below. Turn off anytime to restore normal baseline operation immediately.'
                : 'Currently turned OFF. All feeds, videos, and uploads continue running on standard baseline logic with zero overhead.'}
            </p>
          </div>

          <button
            type="button"
            disabled={switchMutation.isPending}
            onClick={() =>
              switchMutation.mutate({ masterEnabled: !settings.masterEnabled })
            }
            className={`inline-flex items-center justify-center gap-2 whitespace-nowrap shrink-0 rounded-lg px-4 py-2 text-xs font-bold transition-colors disabled:opacity-50 ${
              settings.masterEnabled
                ? 'border border-[#E41E3F]/40 bg-rose-50 text-[#E41E3F] hover:bg-rose-100 dark:bg-rose-950/30'
                : 'bg-[#0866FF] text-white hover:bg-[#075CE6]'
            }`}
          >
            <Power className="h-3.5 w-3.5" />
            {settings.masterEnabled ? 'Disable Automation (OFF)' : 'Enable Testing Mode (ON)'}
          </button>
        </div>

        {/* Granular Sub-Switches */}
        <div className="grid grid-cols-1 gap-3 border-t border-[#E4E6EB] pt-3 sm:grid-cols-2 lg:grid-cols-4 dark:border-[#3E4042]">
          <label className="flex cursor-pointer items-start justify-between gap-3 rounded-lg border border-[#E4E6EB] p-3 dark:border-[#3E4042]">
            <div>
              <p className="text-xs font-bold text-[#050505] dark:text-[#E4E6EB]">
                Real-Time Post Screening
              </p>
              <p className="text-[11px] text-[#65676B] dark:text-[#B0B3B8]">
                Auto-flags or hides policy violations across text, links, and attached media.
              </p>
            </div>
            <input
              type="checkbox"
              checked={settings.autoDetectionEnabled}
              disabled={switchMutation.isPending}
              onChange={(e) =>
                switchMutation.mutate({ autoDetectionEnabled: e.target.checked })
              }
              className="mt-0.5 h-4 w-4 shrink-0 accent-[#0866FF]"
            />
          </label>

          <label className="flex cursor-pointer items-start justify-between gap-3 rounded-lg border border-[#E4E6EB] p-3 dark:border-[#3E4042]">
            <div>
              <p className="text-xs font-bold text-[#050505] dark:text-[#E4E6EB]">
                Smart Topics &amp; New Creator Lift
              </p>
              <p className="text-[11px] text-[#65676B] dark:text-[#B0B3B8]">
                Enriches internal feed matching and boosts strong new-creator uploads.
              </p>
            </div>
            <input
              type="checkbox"
              checked={settings.rankingEnrichmentEnabled}
              disabled={switchMutation.isPending}
              onChange={(e) =>
                switchMutation.mutate({ rankingEnrichmentEnabled: e.target.checked })
              }
              className="mt-0.5 h-4 w-4 shrink-0 accent-[#0866FF]"
            />
          </label>

          <label className="flex cursor-pointer items-start justify-between gap-3 rounded-lg border border-[#E4E6EB] p-3 dark:border-[#3E4042]">
            <div>
              <p className="text-xs font-bold text-[#050505] dark:text-[#E4E6EB]">
                Semantic Interest Matching
              </p>
              <p className="text-[11px] text-[#65676B] dark:text-[#B0B3B8]">
                Matches posts and videos by deeper meaning &amp; visual theme across viewer history.
              </p>
            </div>
            <input
              type="checkbox"
              checked={settings.vectorSearchEnabled}
              disabled={switchMutation.isPending}
              onChange={(e) =>
                switchMutation.mutate({ vectorSearchEnabled: e.target.checked })
              }
              className="mt-0.5 h-4 w-4 shrink-0 accent-[#0866FF]"
            />
          </label>

          <label className="flex cursor-pointer items-start justify-between gap-3 rounded-lg border border-[#E4E6EB] p-3 dark:border-[#3E4042]">
            <div>
              <p className="text-xs font-bold text-[#050505] dark:text-[#E4E6EB]">
                Custom Ranking Override
              </p>
              <p className="text-[11px] text-[#65676B] dark:text-[#B0B3B8]">
                Applies your saved Algorithm Studio slider weights to live feeds &amp; videos.
              </p>
            </div>
            <input
              type="checkbox"
              checked={settings.customWeightsEnabled}
              disabled={switchMutation.isPending}
              onChange={(e) =>
                switchMutation.mutate({ customWeightsEnabled: e.target.checked })
              }
              className="mt-0.5 h-4 w-4 shrink-0 accent-[#0866FF]"
            />
          </label>
        </div>
      </div>

      {/* Studio Sub-Tabs */}
      <div className="flex items-center gap-2 border-b border-[#E4E6EB] pb-2 dark:border-[#3E4042]">
        <button
          type="button"
          onClick={() => setSubTab('safety')}
          className={`inline-flex items-center gap-2 rounded-lg px-3.5 py-2 text-xs font-bold transition-colors ${
            subTab === 'safety'
              ? 'bg-[#EBF5FF] text-[#0866FF] dark:bg-[#0866FF]/15 dark:text-[#60A5FA]'
              : 'text-[#65676B] hover:bg-[#F0F2F5] dark:text-[#B0B3B8] dark:hover:bg-[#3A3B3C]'
          }`}
        >
          <ShieldCheck className="h-4 w-4" />
          Automated Safety &amp; Scanner
        </button>

        <button
          type="button"
          onClick={() => setSubTab('ranking')}
          className={`inline-flex items-center gap-2 rounded-lg px-3.5 py-2 text-xs font-bold transition-colors ${
            subTab === 'ranking'
              ? 'bg-[#EBF5FF] text-[#0866FF] dark:bg-[#0866FF]/15 dark:text-[#60A5FA]'
              : 'text-[#65676B] hover:bg-[#F0F2F5] dark:text-[#B0B3B8] dark:hover:bg-[#3A3B3C]'
          }`}
        >
          <Sliders className="h-4 w-4" />
          Ranking Studio &amp; Advisor
        </button>
      </div>

      {subTab === 'safety' ? (
        <AdminSafetyStudioPanel
          settings={settings}
          engineAvailable={engineAvailable}
          onJumpToRules={onJumpToRules}
        />
      ) : (
        <AdminRankingStudioPanel
          settings={settings}
          weights={weights}
          defaultWeights={defaultWeights}
          advisorHistory={advisorHistory}
          metricsSummary={metricsSummary}
          vectorStats={vectorStats}
          engineAvailable={engineAvailable}
        />
      )}
    </div>
  );
}
