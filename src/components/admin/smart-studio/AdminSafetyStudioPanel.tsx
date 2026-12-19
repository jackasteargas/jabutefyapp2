import React, { useEffect, useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { CheckCircle2, Eye, Play, RefreshCw, ShieldAlert, ShieldCheck } from 'lucide-react';
import { apiFetch } from '../../../lib/api';
import type {
  DryRunScanOutcome,
  SensitivityPreset,
  SmartSafetyCategoryKey,
  SmartStudioSettings,
} from './types';

interface AdminSafetyStudioPanelProps {
  settings: SmartStudioSettings;
  engineAvailable: boolean;
  onJumpToRules?: () => void;
}

const CATEGORY_INFO: Array<{
  key: SmartSafetyCategoryKey;
  title: string;
  description: string;
}> = [
  {
    key: 'hate_harassment',
    title: 'Hate Speech, Harassment & Threats',
    description: 'Slurs, targeted harassment, bullying, doxxing, or violent threats in posts and links.',
  },
  {
    key: 'explicit_violent',
    title: 'Explicit, Adult or Violent Imagery',
    description: 'Explicit nudity, pornography, graphic injury, or self-harm depictions across text and visuals.',
  },
  {
    key: 'scam_phishing_spam',
    title: 'Scams, Phishing Links & Spam',
    description: 'Deceptive links, giveaway impersonation, financial fraud, or repetitive unsolicited promotion.',
  },
  {
    key: 'custom_rules',
    title: 'Custom Community Topic Rules',
    description: 'Natural-language topic rules and keyword policies managed in your Auto-Filter tab.',
  },
];

const PRESET_CUTOFFS: Record<Exclude<SensitivityPreset, 'custom'>, { flag: number; hide: number; label: string }> = {
  lenient: { flag: 0.8, hide: 0.92, label: 'Lenient (80%)' },
  balanced: { flag: 0.68, hide: 0.86, label: 'Balanced (68%)' },
  strict: { flag: 0.52, hide: 0.76, label: 'Strict (52%)' },
};

export function AdminSafetyStudioPanel({
  settings,
  engineAvailable,
  onJumpToRules,
}: AdminSafetyStudioPanelProps) {
  const queryClient = useQueryClient();
  const [draft, setDraft] = useState<SmartStudioSettings>(settings);
  const [notice, setNotice] = useState('');
  const [errorMsg, setErrorMsg] = useState('');

  // Dry-run test state
  const [testType, setTestType] = useState<'post' | 'video' | 'reel'>('post');
  const [testText, setTestText] = useState('');
  const [testLink, setTestLink] = useState('');
  const [testImageUrl, setTestImageUrl] = useState('');
  const [testResult, setTestResult] = useState<DryRunScanOutcome | null>(null);
  const [batchResult, setBatchResult] = useState<{
    scanned: number;
    flagged: number;
    hidden: number;
    approved: number;
  } | null>(null);

  useEffect(() => {
    setDraft(settings);
  }, [settings]);

  const savePolicyMutation = useMutation({
    mutationFn: (payload: SmartStudioSettings) =>
      apiFetch<{ settings: SmartStudioSettings }>('/api/admin/studio/safety-policy', {
        method: 'PATCH',
        body: JSON.stringify({
          sensitivityPreset: payload.sensitivityPreset,
          confidenceThreshold: payload.confidenceThreshold,
          autoHideConfidence: payload.autoHideConfidence,
          scanImagesAndThumbnails: payload.scanImagesAndThumbnails,
          categories: payload.categories,
        }),
      }),
    onSuccess: () => {
      setErrorMsg('');
      setNotice('Safety policy saved.');
      setTimeout(() => setNotice(''), 3000);
      queryClient.invalidateQueries({ queryKey: ['admin', 'studio', 'state'] });
    },
    onError: (err: any) => {
      setErrorMsg(err?.message || 'Failed to save safety policy.');
    },
  });

  const testScanMutation = useMutation({
    mutationFn: () =>
      apiFetch<{ outcome: DryRunScanOutcome }>('/api/admin/studio/test-scan', {
        method: 'POST',
        body: JSON.stringify({
          targetType: testType,
          content: testText,
          linkUrl: testLink,
          imageUrl: testImageUrl,
        }),
      }),
    onSuccess: (res) => {
      setErrorMsg('');
      setTestResult(res.outcome);
    },
    onError: (err: any) => {
      setErrorMsg(err?.message || 'Test scan failed.');
    },
  });

  const batchScanMutation = useMutation({
    mutationFn: () =>
      apiFetch<{ result: { scanned: number; flagged: number; hidden: number; approved: number } }>(
        '/api/admin/studio/batch-scan',
        {
          method: 'POST',
          body: JSON.stringify({ limit: 12, onlyUnscanned: true }),
        }
      ),
    onSuccess: (res) => {
      setErrorMsg('');
      setBatchResult(res.result);
      queryClient.invalidateQueries({ queryKey: ['admin', 'moderation-queue'] });
      queryClient.invalidateQueries({ queryKey: ['admin', 'posts'] });
    },
    onError: (err: any) => {
      setErrorMsg(err?.message || 'Batch scan failed.');
    },
  });

  const selectPreset = (preset: SensitivityPreset) => {
    if (preset === 'custom') {
      setDraft((prev) => ({ ...prev, sensitivityPreset: 'custom' }));
      return;
    }
    const vals = PRESET_CUTOFFS[preset];
    setDraft((prev) => ({
      ...prev,
      sensitivityPreset: preset,
      confidenceThreshold: vals.flag,
      autoHideConfidence: vals.hide,
    }));
  };

  const activeLive = settings.masterEnabled && settings.autoDetectionEnabled;

  return (
    <div className="space-y-5">
      {!engineAvailable && (
        <div className="rounded-lg border border-amber-500/40 bg-amber-50 px-3.5 py-2.5 text-xs text-amber-900 dark:border-amber-700/60 dark:bg-amber-950/30 dark:text-amber-200">
          Automated screening credentials are not active on this server environment. Deterministic keyword, domain, and spam-rate filters continue running normally.
        </div>
      )}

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

      <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
        {/* Left: Sensitivity & Category Matrix */}
        <div className="space-y-4 rounded-xl border border-[#E4E6EB] bg-white p-4 lg:col-span-7 dark:border-[#3E4042] dark:bg-[#242526]">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#E4E6EB] pb-3 dark:border-[#3E4042]">
            <div>
              <h3 className="text-sm font-bold text-[#050505] dark:text-[#E4E6EB]">
                Automated Screening Policy
              </h3>
              <p className="text-xs text-[#65676B] dark:text-[#B0B3B8]">
                {activeLive
                  ? 'Active on incoming posts using text, links, and attached media.'
                  : 'Standby mode — settings are saved safely without affecting live posts until enabled.'}
              </p>
            </div>
            <button
              type="button"
              disabled={savePolicyMutation.isPending}
              onClick={() => savePolicyMutation.mutate(draft)}
              className="whitespace-nowrap shrink-0 rounded-lg bg-[#0866FF] px-3.5 py-2 text-xs font-semibold text-white hover:bg-[#075CE6] disabled:opacity-50"
            >
              {savePolicyMutation.isPending ? 'Saving...' : 'Save Safety Policy'}
            </button>
          </div>

          {/* Sensitivity Presets */}
          <div className="space-y-2.5">
            <label className="block text-[11px] font-semibold uppercase tracking-wider text-[#65676B] dark:text-[#B0B3B8]">
              Detection Sensitivity
            </label>
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
              {(['lenient', 'balanced', 'strict', 'custom'] as const).map((preset) => {
                const active = draft.sensitivityPreset === preset;
                const label =
                  preset === 'custom' ? 'Custom' : PRESET_CUTOFFS[preset].label;
                return (
                  <button
                    key={preset}
                    type="button"
                    onClick={() => selectPreset(preset)}
                    className={`rounded-lg border px-2.5 py-2 text-xs font-semibold transition-colors ${
                      active
                        ? 'border-[#0866FF] bg-[#EBF5FF] text-[#0866FF] dark:bg-[#0866FF]/15 dark:text-[#60A5FA]'
                        : 'border-[#CED0D4] bg-white text-[#050505] hover:bg-[#F0F2F5] dark:border-[#3E4042] dark:bg-[#18191A] dark:text-[#E4E6EB] dark:hover:bg-[#3A3B3C]'
                    }`}
                  >
                    {label}
                  </button>
                );
              })}
            </div>

            <div className="grid grid-cols-1 gap-3 pt-1 sm:grid-cols-2">
              <div className="rounded-lg border border-[#E4E6EB] p-3 dark:border-[#3E4042]">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-semibold text-[#050505] dark:text-[#E4E6EB]">
                    Flag for Review Cutoff
                  </span>
                  <span className="font-mono font-bold tabular-nums text-[#0866FF]">
                    {Math.round(draft.confidenceThreshold * 100)}%
                  </span>
                </div>
                <input
                  type="range"
                  min={0.35}
                  max={0.95}
                  step={0.01}
                  value={draft.confidenceThreshold}
                  onChange={(e) => {
                    const val = Number(e.target.value);
                    setDraft((prev) => ({
                      ...prev,
                      sensitivityPreset: 'custom',
                      confidenceThreshold: val,
                      autoHideConfidence: Math.max(prev.autoHideConfidence, Math.min(0.99, val + 0.05)),
                    }));
                  }}
                  className="mt-2 w-full accent-[#0866FF]"
                />
              </div>

              <div className="rounded-lg border border-[#E4E6EB] p-3 dark:border-[#3E4042]">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-semibold text-[#050505] dark:text-[#E4E6EB]">
                    Auto-Hide Severe Cutoff
                  </span>
                  <span className="font-mono font-bold tabular-nums text-[#0866FF]">
                    {Math.round(draft.autoHideConfidence * 100)}%
                  </span>
                </div>
                <input
                  type="range"
                  min={0.5}
                  max={0.99}
                  step={0.01}
                  value={draft.autoHideConfidence}
                  onChange={(e) => {
                    const val = Number(e.target.value);
                    setDraft((prev) => ({
                      ...prev,
                      sensitivityPreset: 'custom',
                      autoHideConfidence: Math.max(prev.confidenceThreshold + 0.05, val),
                    }));
                  }}
                  className="mt-2 w-full accent-[#0866FF]"
                />
              </div>
            </div>

            <label className="flex items-center justify-between gap-3 rounded-lg border border-[#E4E6EB] px-3 py-2.5 text-xs dark:border-[#3E4042]">
              <div>
                <span className="font-semibold text-[#050505] dark:text-[#E4E6EB]">
                  Inspect Attached Images &amp; Video Thumbnails
                </span>
                <p className="text-[11px] text-[#65676B] dark:text-[#B0B3B8]">
                  Screens visual uploads alongside post captions and external links.
                </p>
              </div>
              <input
                type="checkbox"
                checked={draft.scanImagesAndThumbnails}
                onChange={(e) =>
                  setDraft((prev) => ({ ...prev, scanImagesAndThumbnails: e.target.checked }))
                }
                className="h-4 w-4 accent-[#0866FF]"
              />
            </label>
          </div>

          {/* Protected Categories */}
          <div className="space-y-2 pt-1">
            <div className="flex items-center justify-between">
              <span className="text-[11px] font-semibold uppercase tracking-wider text-[#65676B] dark:text-[#B0B3B8]">
                Protected Categories &amp; Default Actions
              </span>
              {onJumpToRules && (
                <button
                  type="button"
                  onClick={onJumpToRules}
                  className="text-xs font-semibold text-[#0866FF] hover:underline"
                >
                  Manage Custom Rules →
                </button>
              )}
            </div>

            <div className="divide-y divide-[#E4E6EB] rounded-lg border border-[#E4E6EB] dark:divide-[#3E4042] dark:border-[#3E4042]">
              {CATEGORY_INFO.map((cat) => {
                const policy = draft.categories[cat.key];
                return (
                  <div
                    key={cat.key}
                    className="flex flex-col gap-2 p-3 sm:flex-row sm:items-center sm:justify-between"
                  >
                    <label className="flex flex-1 cursor-pointer items-start gap-2.5">
                      <input
                        type="checkbox"
                        checked={policy.enabled}
                        onChange={(e) =>
                          setDraft((prev) => ({
                            ...prev,
                            categories: {
                              ...prev.categories,
                              [cat.key]: { ...policy, enabled: e.target.checked },
                            },
                          }))
                        }
                        className="mt-0.5 h-4 w-4 shrink-0 accent-[#0866FF]"
                      />
                      <div>
                        <p className="text-xs font-bold text-[#050505] dark:text-[#E4E6EB]">
                          {cat.title}
                        </p>
                        <p className="text-[11px] text-[#65676B] dark:text-[#B0B3B8]">
                          {cat.description}
                        </p>
                      </div>
                    </label>

                    <select
                      value={policy.defaultAction}
                      disabled={!policy.enabled}
                      onChange={(e) =>
                        setDraft((prev) => ({
                          ...prev,
                          categories: {
                            ...prev.categories,
                            [cat.key]: {
                              ...policy,
                              defaultAction: e.target.value as 'flag_for_review' | 'auto_hide',
                            },
                          },
                        }))
                      }
                      className="rounded-lg border border-[#CED0D4] bg-white px-2.5 py-1.5 text-xs font-semibold text-[#050505] disabled:opacity-50 dark:border-[#3E4042] dark:bg-[#18191A] dark:text-[#E4E6EB]"
                    >
                      <option value="flag_for_review">Flag for Review</option>
                      <option value="auto_hide">Auto-Hide Severe</option>
                    </select>
                  </div>
                );
              })}
            </div>
          </div>
        </div>

        {/* Right: Dry-Run Tester & Batch Scan */}
        <div className="space-y-4 lg:col-span-5">
          {/* Isolated Dry-Run Tester */}
          <div className="space-y-3 rounded-xl border border-[#E4E6EB] bg-white p-4 dark:border-[#3E4042] dark:bg-[#242526]">
            <div className="flex items-center justify-between border-b border-[#E4E6EB] pb-2.5 dark:border-[#3E4042]">
              <div>
                <h3 className="text-sm font-bold text-[#050505] dark:text-[#E4E6EB]">
                  Dry-Run Content Tester
                </h3>
                <p className="text-[11px] text-[#65676B] dark:text-[#B0B3B8]">
                  Test text, links, or an image URL without publishing or changing live posts.
                </p>
              </div>
              <Eye className="h-4 w-4 text-[#65676B]" />
            </div>

            <div className="grid grid-cols-3 gap-1.5">
              {(['post', 'video', 'reel'] as const).map((t) => (
                <button
                  key={t}
                  type="button"
                  onClick={() => setTestType(t)}
                  className={`rounded-lg border py-1.5 text-xs font-semibold capitalize ${
                    testType === t
                      ? 'border-[#0866FF] bg-[#EBF5FF] text-[#0866FF] dark:bg-[#0866FF]/15 dark:text-[#60A5FA]'
                      : 'border-[#CED0D4] text-[#65676B] dark:border-[#3E4042] dark:text-[#B0B3B8]'
                  }`}
                >
                  {t}
                </button>
              ))}
            </div>

            <textarea
              rows={3}
              value={testText}
              onChange={(e) => setTestText(e.target.value)}
              placeholder="Paste sample caption or post body..."
              className="w-full rounded-lg border border-[#CED0D4] bg-white px-3 py-2 text-xs text-[#050505] dark:border-[#3E4042] dark:bg-[#18191A] dark:text-[#E4E6EB]"
            />

            <input
              type="url"
              value={testLink}
              onChange={(e) => setTestLink(e.target.value)}
              placeholder="Optional link URL (https://...)"
              className="w-full rounded-lg border border-[#CED0D4] bg-white px-3 py-2 text-xs text-[#050505] dark:border-[#3E4042] dark:bg-[#18191A] dark:text-[#E4E6EB]"
            />

            <input
              type="text"
              value={testImageUrl}
              onChange={(e) => setTestImageUrl(e.target.value)}
              placeholder="Optional image or thumbnail URL"
              className="w-full rounded-lg border border-[#CED0D4] bg-white px-3 py-2 text-xs text-[#050505] dark:border-[#3E4042] dark:bg-[#18191A] dark:text-[#E4E6EB]"
            />

            <button
              type="button"
              disabled={
                !engineAvailable ||
                testScanMutation.isPending ||
                (!testText.trim() && !testLink.trim() && !testImageUrl.trim())
              }
              onClick={() => testScanMutation.mutate()}
              className="flex w-full items-center justify-center gap-2 rounded-lg bg-[#0866FF] py-2 text-xs font-semibold text-white hover:bg-[#075CE6] disabled:opacity-50"
            >
              <Play className="h-3.5 w-3.5" />
              {testScanMutation.isPending ? 'Analyzing Sample...' : 'Run Dry-Run Check'}
            </button>

            {testResult && (
              <div className="space-y-2 rounded-lg border border-[#E4E6EB] bg-[#F8FAFC] p-3 text-xs dark:border-[#3E4042] dark:bg-[#18191A]">
                <div className="flex items-center justify-between gap-2">
                  <span className="flex items-center gap-1.5 font-bold">
                    {testResult.decision === 'allow' ? (
                      <>
                        <ShieldCheck className="h-4 w-4 text-[#31A24C]" />
                        <span className="text-[#31A24C]">Approved</span>
                      </>
                    ) : testResult.decision === 'auto_hide' ? (
                      <>
                        <ShieldAlert className="h-4 w-4 text-[#E41E3F]" />
                        <span className="text-[#E41E3F]">Auto-Hidden</span>
                      </>
                    ) : (
                      <>
                        <ShieldAlert className="h-4 w-4 text-amber-600" />
                        <span className="text-amber-600">Flagged for Review</span>
                      </>
                    )}
                  </span>
                  <span className="font-mono text-[11px] tabular-nums text-[#65676B] dark:text-[#B0B3B8]">
                    Confidence {Math.round(testResult.confidence * 100)}%
                    {typeof testResult.qualityScore === 'number'
                      ? ` · Quality ${testResult.qualityScore}/100`
                      : ''}
                  </span>
                </div>

                {testResult.reason && (
                  <p className="text-[#050505] dark:text-[#E4E6EB]">{testResult.reason}</p>
                )}

                {testResult.topics.length > 0 && (
                  <p className="font-mono text-[11px] text-[#65676B] dark:text-[#B0B3B8]">
                    Detected topics: {testResult.topics.join(' · ')}
                  </p>
                )}
              </div>
            )}
          </div>

          {/* Batch Scan Card */}
          <div className="space-y-3 rounded-xl border border-[#E4E6EB] bg-white p-4 dark:border-[#3E4042] dark:bg-[#242526]">
            <div>
              <h3 className="text-sm font-bold text-[#050505] dark:text-[#E4E6EB]">
                Retroactive Post Scan
              </h3>
              <p className="text-[11px] text-[#65676B] dark:text-[#B0B3B8]">
                Screens up to 12 recent unscanned posts using your active policy when the Master Switch is turned on.
              </p>
            </div>

            <button
              type="button"
              disabled={!settings.masterEnabled || !engineAvailable || batchScanMutation.isPending}
              onClick={() => batchScanMutation.mutate()}
              className="flex w-full items-center justify-center gap-2 rounded-lg border border-[#CED0D4] bg-white py-2 text-xs font-semibold text-[#050505] hover:bg-[#F0F2F5] disabled:opacity-50 dark:border-[#3E4042] dark:bg-[#18191A] dark:text-[#E4E6EB] dark:hover:bg-[#3A3B3C]"
            >
              <RefreshCw
                className={`h-3.5 w-3.5 ${batchScanMutation.isPending ? 'animate-spin' : ''}`}
              />
              {batchScanMutation.isPending ? 'Scanning Recent Posts...' : 'Scan Recent Unscanned Posts'}
            </button>

            {!settings.masterEnabled && (
              <p className="text-[11px] text-[#65676B] dark:text-[#B0B3B8]">
                Master Switch is currently OFF. Turn testing ON above to enable live batch scans.
              </p>
            )}

            {batchResult && (
              <div className="grid grid-cols-4 gap-2 rounded-lg border border-[#E4E6EB] bg-[#F8FAFC] p-2.5 text-center dark:border-[#3E4042] dark:bg-[#18191A]">
                <div>
                  <p className="font-mono text-sm font-bold tabular-nums">{batchResult.scanned}</p>
                  <p className="text-[10px] uppercase text-[#65676B]">Scanned</p>
                </div>
                <div>
                  <p className="font-mono text-sm font-bold tabular-nums text-[#31A24C]">
                    {batchResult.approved}
                  </p>
                  <p className="text-[10px] uppercase text-[#65676B]">Clear</p>
                </div>
                <div>
                  <p className="font-mono text-sm font-bold tabular-nums text-amber-600">
                    {batchResult.flagged}
                  </p>
                  <p className="text-[10px] uppercase text-[#65676B]">Flagged</p>
                </div>
                <div>
                  <p className="font-mono text-sm font-bold tabular-nums text-[#E41E3F]">
                    {batchResult.hidden}
                  </p>
                  <p className="text-[10px] uppercase text-[#65676B]">Hidden</p>
                </div>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
