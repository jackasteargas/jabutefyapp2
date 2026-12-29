import React, { useEffect, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  AlertTriangle,
  CheckCircle2,
  Film,
  Image as ImageIcon,
  Loader2,
  RefreshCw,
  ScanEye,
  Settings,
  ShieldAlert,
  ShieldCheck,
  Trash2,
  Upload,
  XCircle,
} from 'lucide-react';
import { apiFetch } from '../../lib/api';
import { extractMediaPreviewsForUpload } from '../../lib/videoKeyframes';
import { useAppStore } from '../../store/useAppStore';
import { formatRelativeTime } from '../ui/Primitives';

type SubTab = 'queue' | 'scanner' | 'settings';

interface DetectionSignal {
  source: 'metadata' | 'c2pa' | 'visual' | 'external';
  label: string;
  detail: string;
  weight: number;
}

interface AiScanRow {
  id: number;
  mediaAssetId: number | null;
  mediaKind: 'image' | 'video';
  source: 'upload_gate' | 'admin_manual';
  verdict: 'authentic' | 'suspicious' | 'ai_generated' | 'error';
  confidence: number;
  provider: string;
  signals: DetectionSignal[];
  metadata: Record<string, unknown>;
  summary: string;
  previewDataUrl: string;
  assetUrl: string;
  assetThumbnailUrl: string;
  framesAnalyzed: number;
  reviewStatus: 'auto_approved' | 'pending_review' | 'auto_rejected' | 'appealed' | 'approved' | 'rejected';
  appealNote: string;
  appealedAt: string | null;
  reviewNote: string;
  reviewedAt: string | null;
  r2Deleted: boolean;
  uploaderUsername: string;
  uploaderName: string;
  createdAt: string;
}

interface AiMediaSettings {
  enabled: boolean;
  borderlineThreshold: number;
  autoRejectThreshold: number;
  inspectMetadataC2pa: boolean;
  inspectVisualModel: boolean;
  externalProvider: 'none' | 'sightengine' | 'hive';
  updatedAt: string;
}

interface ProvidersStatus {
  metadataReady: boolean;
  visualModelReady: boolean;
  sightengineReady: boolean;
  hiveReady: boolean;
}

interface TestScanResult {
  scanId: number | null;
  mediaKind: 'image' | 'video';
  verdict: 'authentic' | 'suspicious' | 'ai_generated' | 'error';
  confidence: number;
  provider: string;
  signals: DetectionSignal[];
  metadataSummary: Record<string, unknown>;
  summary: string;
  framesAnalyzed: number;
}

const STATUS_BADGE_STYLES: Record<string, string> = {
  auto_approved: 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-300',
  approved: 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-300',
  pending_review: 'bg-amber-100 text-amber-800 dark:bg-amber-950/40 dark:text-amber-300',
  appealed: 'bg-blue-100 text-blue-800 dark:bg-blue-950/40 dark:text-blue-300',
  auto_rejected: 'bg-red-100 text-[#E41E3F] dark:bg-red-950/40 dark:text-red-300',
  rejected: 'bg-red-100 text-[#E41E3F] dark:bg-red-950/40 dark:text-red-300',
};

const STATUS_LABELS: Record<string, string> = {
  auto_approved: 'Auto-Approved',
  approved: 'Approved',
  pending_review: 'Pending Review',
  appealed: 'Appealed',
  auto_rejected: 'Auto-Rejected',
  rejected: 'Rejected',
};

export function AdminAiDetectionPanel() {
  const queryClient = useQueryClient();
  const adminEvents = useAppStore((s) => s.adminEvents);
  const [subTab, setSubTab] = useState<SubTab>('queue');
  const [statusFilter, setStatusFilter] = useState('all');
  const [kindFilter, setKindFilter] = useState<'all' | 'image' | 'video'>('all');

  // Manual scanner state
  const [scanUrl, setScanUrl] = useState('');
  const [scanFile, setScanFile] = useState<File | null>(null);
  const [scanPreview, setScanPreview] = useState('');
  const [scanLoading, setScanLoading] = useState(false);
  const [scanError, setScanError] = useState('');
  const [scanResult, setScanResult] = useState<TestScanResult | null>(null);

  // Settings form state
  const [draftSettings, setDraftSettings] = useState<AiMediaSettings | null>(null);
  const [settingsBanner, setSettingsBanner] = useState('');

  const scansQuery = useQuery({
    queryKey: ['admin', 'ai-media', 'scans', statusFilter, kindFilter],
    queryFn: () =>
      apiFetch<{ scans: AiScanRow[]; counts: Record<string, number> }>(
        `/api/admin/ai-media/scans?reviewStatus=${statusFilter}&mediaKind=${kindFilter}&limit=50`
      ),
  });

  const settingsQuery = useQuery({
    queryKey: ['admin', 'ai-media', 'settings'],
    queryFn: () =>
      apiFetch<{ settings: AiMediaSettings; providers: ProvidersStatus }>(
        '/api/admin/ai-media/settings'
      ),
  });

  useEffect(() => {
    if (settingsQuery.data?.settings && !draftSettings) {
      setDraftSettings(settingsQuery.data.settings);
    }
  }, [settingsQuery.data?.settings, draftSettings]);

  // Real-time refresh when new flagged media or appeals arrive over WebSocket
  useEffect(() => {
    const latest = adminEvents[0];
    if (!latest) return;
    if (
      latest.event === 'admin:ai_media_flagged' ||
      latest.event === 'admin:ai_media_appealed' ||
      latest.event === 'admin:ai_media_reviewed'
    ) {
      queryClient.invalidateQueries({ queryKey: ['admin', 'ai-media', 'scans'] });
    }
  }, [adminEvents, queryClient]);

  const reviewMutation = useMutation({
    mutationFn: ({ id, action, note }: { id: number; action: 'approve' | 'reject'; note?: string }) =>
      apiFetch(`/api/admin/ai-media/scans/${id}/review`, {
        method: 'POST',
        body: JSON.stringify({ action, note: note || '' }),
      }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['admin', 'ai-media', 'scans'] });
    },
  });

  const saveSettingsMutation = useMutation({
    mutationFn: (payload: Partial<AiMediaSettings>) =>
      apiFetch<{ settings: AiMediaSettings }>('/api/admin/ai-media/settings', {
        method: 'PATCH',
        body: JSON.stringify(payload),
      }),
    onSuccess: (res) => {
      setDraftSettings(res.settings);
      queryClient.invalidateQueries({ queryKey: ['admin', 'ai-media', 'settings'] });
      setSettingsBanner('Detection policy saved.');
      window.setTimeout(() => setSettingsBanner(''), 2500);
    },
  });

  const handleFileSelected = async (file: File | null) => {
    setScanFile(file);
    setScanResult(null);
    setScanError('');
    if (!file) {
      setScanPreview('');
      return;
    }
    const previews = await extractMediaPreviewsForUpload(file).catch(() => ({
      keyframes: [],
      previewDataUrl: '',
    }));
    setScanPreview(previews.previewDataUrl);
  };

  const handleRunManualScan = async () => {
    if (!scanFile && !scanUrl.trim()) {
      setScanError('Select an image/video file or enter an HTTPS URL to scan.');
      return;
    }
    setScanLoading(true);
    setScanError('');
    setScanResult(null);
    try {
      const form = new FormData();
      if (scanFile) {
        form.append('file', scanFile);
        form.append('mediaKind', scanFile.type.startsWith('video/') ? 'video' : 'image');
        const previews = await extractMediaPreviewsForUpload(scanFile).catch(() => ({
          keyframes: [],
          previewDataUrl: '',
        }));
        if (previews.keyframes.length > 0) {
          form.append('keyframesJson', JSON.stringify(previews.keyframes));
        }
        if (previews.previewDataUrl) {
          form.append('previewDataUrl', previews.previewDataUrl);
        }
      } else {
        form.append('mediaUrl', scanUrl.trim());
      }
      const res = await apiFetch<TestScanResult>('/api/admin/ai-media/test-scan', {
        method: 'POST',
        body: form,
      });
      setScanResult(res);
      queryClient.invalidateQueries({ queryKey: ['admin', 'ai-media', 'scans'] });
    } catch (err: any) {
      setScanError(err?.message || 'Manual scan failed.');
    } finally {
      setScanLoading(false);
    }
  };

  const counts = scansQuery.data?.counts || {
    total: 0,
    pending_review: 0,
    appealed: 0,
    auto_rejected: 0,
    auto_approved: 0,
  };
  const scans = scansQuery.data?.scans || [];
  const providers = settingsQuery.data?.providers;
  const currentSettings = draftSettings || settingsQuery.data?.settings;

  return (
    <div className="space-y-5">
      {/* Header & KPI Strip */}
      <div className="rounded-xl border border-[#E4E6EB] bg-white p-4 dark:border-[#3E4042] dark:bg-[#242526]">
        <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h2 className="flex items-center gap-2 text-base font-bold text-[#050505] dark:text-[#E4E6EB]">
              <ScanEye className="h-5 w-5 text-[#0866FF]" />
              AI Media Detector &amp; Pre-Publish Gate
            </h2>
            <p className="mt-0.5 text-xs text-[#65676B] dark:text-[#B0B3B8]">
              Scans public images, videos, and reels before going live. Borderline uploads are held for review; high-confidence AI media is auto-rejected and purged from R2.
            </p>
          </div>
          <span
            className={`inline-flex shrink-0 items-center gap-1.5 rounded-full px-3 py-1 text-xs font-bold ${
              currentSettings?.enabled
                ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-300'
                : 'bg-[#F0F2F5] text-[#65676B] dark:bg-[#3A3B3C] dark:text-[#B0B3B8]'
            }`}
          >
            <span
              className={`h-2 w-2 rounded-full ${
                currentSettings?.enabled ? 'bg-emerald-500' : 'bg-[#65676B]'
              }`}
            />
            {currentSettings?.enabled ? 'Live Gate Active' : 'Paused'}
          </span>
        </div>

        <div className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-5">
          {[
            { label: 'Total Scanned', value: counts.total, color: 'text-[#050505] dark:text-[#E4E6EB]' },
            { label: 'Pending Review', value: counts.pending_review, color: 'text-amber-600 dark:text-amber-400' },
            { label: 'User Appeals', value: counts.appealed, color: 'text-[#0866FF]' },
            { label: 'Auto-Rejected', value: counts.auto_rejected, color: 'text-[#E41E3F]' },
            { label: 'Auto-Approved', value: counts.auto_approved, color: 'text-emerald-600 dark:text-emerald-400' },
          ].map((stat) => (
            <div
              key={stat.label}
              className="rounded-lg border border-[#E4E6EB] bg-[#F8F9FA] px-3 py-2.5 dark:border-[#3E4042] dark:bg-[#1C1D1E]"
            >
              <p className="text-[11px] font-medium text-[#65676B] dark:text-[#B0B3B8]">{stat.label}</p>
              <p className={`mt-0.5 text-xl font-bold tabular-nums ${stat.color}`}>{stat.value ?? 0}</p>
            </div>
          ))}
        </div>
      </div>

      {/* Sub-Tabs */}
      <div className="flex flex-wrap items-center gap-2 border-b border-[#E4E6EB] pb-2 dark:border-[#3E4042]">
        {[
          { id: 'queue' as const, label: 'Review & Appeals Queue', icon: ShieldAlert },
          { id: 'scanner' as const, label: 'Manual Scanner', icon: Upload },
          { id: 'settings' as const, label: 'Policy Settings', icon: Settings },
        ].map((tab) => {
          const Icon = tab.icon;
          const active = subTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => setSubTab(tab.id)}
              className={`inline-flex items-center gap-2 rounded-lg px-3.5 py-2 text-xs font-bold transition-colors ${
                active
                  ? 'bg-[#EBF5FF] text-[#0866FF] dark:bg-[#0866FF]/15 dark:text-[#60A5FA]'
                  : 'text-[#65676B] hover:bg-[#F0F2F5] dark:text-[#B0B3B8] dark:hover:bg-[#3A3B3C]'
              }`}
            >
              <Icon className="h-4 w-4" />
              {tab.label}
            </button>
          );
        })}
      </div>

      {/* QUEUE TAB */}
      {subTab === 'queue' && (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-1.5">
              {[
                { id: 'all', label: 'All' },
                { id: 'appealed', label: 'Appealed' },
                { id: 'pending_review', label: 'Pending Review' },
                { id: 'auto_rejected', label: 'Auto-Rejected' },
                { id: 'approved', label: 'Approved' },
                { id: 'rejected', label: 'Rejected' },
              ].map((f) => (
                <button
                  key={f.id}
                  type="button"
                  onClick={() => setStatusFilter(f.id)}
                  className={`rounded-full px-3 py-1 text-xs font-semibold transition-colors ${
                    statusFilter === f.id
                      ? 'bg-[#0866FF] text-white'
                      : 'bg-white text-[#65676B] border border-[#E4E6EB] hover:bg-[#F0F2F5] dark:border-[#3E4042] dark:bg-[#242526] dark:text-[#B0B3B8]'
                  }`}
                >
                  {f.label}
                </button>
              ))}
            </div>

            <div className="flex items-center gap-2">
              <select
                value={kindFilter}
                onChange={(e) => setKindFilter(e.target.value as 'all' | 'image' | 'video')}
                className="rounded-lg border border-[#E4E6EB] bg-white px-2.5 py-1.5 text-xs font-medium dark:border-[#3E4042] dark:bg-[#242526]"
              >
                <option value="all">All media</option>
                <option value="image">Images</option>
                <option value="video">Videos</option>
              </select>
              <button
                type="button"
                onClick={() => scansQuery.refetch()}
                className="inline-flex items-center gap-1 rounded-lg border border-[#E4E6EB] bg-white px-2.5 py-1.5 text-xs font-semibold hover:bg-[#F0F2F5] dark:border-[#3E4042] dark:bg-[#242526]"
              >
                <RefreshCw className={`h-3.5 w-3.5 ${scansQuery.isFetching ? 'animate-spin' : ''}`} />
                Refresh
              </button>
            </div>
          </div>

          {scansQuery.isLoading ? (
            <div className="flex h-40 items-center justify-center rounded-xl border border-[#E4E6EB] bg-white dark:border-[#3E4042] dark:bg-[#242526]">
              <Loader2 className="h-5 w-5 animate-spin text-[#0866FF]" />
            </div>
          ) : scans.length === 0 ? (
            <div className="rounded-xl border border-[#E4E6EB] bg-white p-10 text-center text-sm text-[#65676B] dark:border-[#3E4042] dark:bg-[#242526] dark:text-[#B0B3B8]">
              No scan records match this filter yet.
            </div>
          ) : (
            <div className="space-y-3">
              {scans.map((scan) => {
                const thumb = scan.previewDataUrl || scan.assetThumbnailUrl || scan.assetUrl;
                const canApprove =
                  !scan.r2Deleted &&
                  (scan.reviewStatus === 'pending_review' || scan.reviewStatus === 'appealed');
                const canReject =
                  scan.reviewStatus === 'pending_review' || scan.reviewStatus === 'appealed';

                return (
                  <div
                    key={scan.id}
                    className="flex flex-col gap-3 rounded-xl border border-[#E4E6EB] bg-white p-4 sm:flex-row dark:border-[#3E4042] dark:bg-[#242526]"
                  >
                    <div className="flex h-24 w-24 shrink-0 items-center justify-center overflow-hidden rounded-lg bg-[#F0F2F5] dark:bg-[#3A3B3C]">
                      {thumb ? (
                        <img src={thumb} alt="" className="h-full w-full object-cover" />
                      ) : scan.mediaKind === 'video' ? (
                        <Film className="h-7 w-7 text-[#65676B]" />
                      ) : (
                        <ImageIcon className="h-7 w-7 text-[#65676B]" />
                      )}
                    </div>

                    <div className="min-w-0 flex-1 space-y-2">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex flex-wrap items-center gap-2">
                          <span
                            className={`rounded-full px-2.5 py-0.5 text-[11px] font-bold ${
                              STATUS_BADGE_STYLES[scan.reviewStatus] || 'bg-[#F0F2F5]'
                            }`}
                          >
                            {STATUS_LABELS[scan.reviewStatus] || scan.reviewStatus}
                          </span>
                          <span className="inline-flex items-center gap-1 rounded-full bg-[#F0F2F5] px-2 py-0.5 text-[11px] font-semibold uppercase dark:bg-[#3A3B3C]">
                            {scan.mediaKind === 'video' ? <Film className="h-3 w-3" /> : <ImageIcon className="h-3 w-3" />}
                            {scan.mediaKind}
                          </span>
                          <span className="text-xs font-bold tabular-nums text-[#050505] dark:text-[#E4E6EB]">
                            AI Score: {scan.confidence}%
                          </span>
                          {scan.r2Deleted && (
                            <span className="inline-flex items-center gap-1 rounded-full bg-red-50 px-2 py-0.5 text-[11px] font-semibold text-[#E41E3F] dark:bg-red-950/30">
                              <Trash2 className="h-3 w-3" />
                              R2 purged
                            </span>
                          )}
                        </div>
                        <span className="text-[11px] text-[#65676B] dark:text-[#B0B3B8]">
                          @{scan.uploaderUsername} · {formatRelativeTime(scan.createdAt)}
                        </span>
                      </div>

                      {/* Confidence progress bar */}
                      <div className="h-1.5 w-full overflow-hidden rounded-full bg-[#E4E6EB] dark:bg-[#3A3B3C]">
                        <div
                          className={`h-full transition-all ${
                            scan.confidence >= 80
                              ? 'bg-[#E41E3F]'
                              : scan.confidence >= 50
                                ? 'bg-amber-500'
                                : 'bg-emerald-500'
                          }`}
                          style={{ width: `${Math.min(100, Math.max(0, scan.confidence))}%` }}
                        />
                      </div>

                      <p className="text-xs text-[#050505] dark:text-[#E4E6EB]">{scan.summary}</p>

                      {scan.appealNote && (
                        <div className="rounded-lg bg-blue-50 px-3 py-1.5 text-xs text-blue-900 dark:bg-blue-950/40 dark:text-blue-200">
                          <span className="font-bold">User appeal:</span> {scan.appealNote}
                        </div>
                      )}

                      {scan.signals.length > 0 && (
                        <div className="flex flex-wrap gap-1.5">
                          {scan.signals.slice(0, 5).map((sig, i) => (
                            <span
                              key={i}
                              title={sig.detail}
                              className="rounded-md border border-[#E4E6EB] bg-[#F8F9FA] px-2 py-0.5 text-[11px] text-[#65676B] dark:border-[#3E4042] dark:bg-[#1C1D1E] dark:text-[#B0B3B8]"
                            >
                              {sig.source.toUpperCase()}: {sig.label}
                            </span>
                          ))}
                        </div>
                      )}

                      {(canApprove || canReject) && (
                        <div className="flex flex-wrap items-center gap-2 pt-1">
                          {canApprove && (
                            <button
                              type="button"
                              disabled={reviewMutation.isPending}
                              onClick={() =>
                                reviewMutation.mutate({ id: scan.id, action: 'approve' })
                              }
                              className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-bold text-white hover:bg-emerald-700 disabled:opacity-50"
                            >
                              <CheckCircle2 className="h-3.5 w-3.5" />
                              Approve &amp; Publish
                            </button>
                          )}
                          {canReject && (
                            <button
                              type="button"
                              disabled={reviewMutation.isPending}
                              onClick={() =>
                                reviewMutation.mutate({ id: scan.id, action: 'reject' })
                              }
                              className="inline-flex items-center gap-1.5 rounded-lg bg-[#E41E3F] px-3 py-1.5 text-xs font-bold text-white hover:bg-[#c81835] disabled:opacity-50"
                            >
                              <XCircle className="h-3.5 w-3.5" />
                              Confirm Reject
                            </button>
                          )}
                        </div>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* MANUAL SCANNER TAB */}
      {subTab === 'scanner' && (
        <div className="rounded-xl border border-[#E4E6EB] bg-white p-5 dark:border-[#3E4042] dark:bg-[#242526]">
          <h3 className="text-sm font-bold text-[#050505] dark:text-[#E4E6EB]">
            Manual Image &amp; Video Scanner
          </h3>
          <p className="mt-1 text-xs text-[#65676B] dark:text-[#B0B3B8]">
            Drop any image or short video file (or paste a public HTTPS URL) to run the exact same hybrid AI detector without publishing or deleting anything.
          </p>

          <div className="mt-4 grid grid-cols-1 gap-4 md:grid-cols-2">
            <label className="flex cursor-pointer flex-col items-center justify-center rounded-xl border-2 border-dashed border-[#CED0D4] bg-[#F8F9FA] p-6 text-center transition-colors hover:border-[#0866FF] dark:border-[#3E4042] dark:bg-[#1C1D1E]">
              <Upload className="mb-2 h-7 w-7 text-[#0866FF]" />
              <span className="text-xs font-bold text-[#050505] dark:text-[#E4E6EB]">
                {scanFile ? scanFile.name : 'Click to choose an image or video file'}
              </span>
              <span className="mt-1 text-[11px] text-[#65676B]">
                Videos automatically extract 4 keyframes in your browser.
              </span>
              <input
                type="file"
                accept="image/*,video/*"
                className="hidden"
                onChange={(e) => void handleFileSelected(e.target.files?.[0] || null)}
              />
            </label>

            <div className="flex flex-col justify-between space-y-3">
              <div>
                <label className="text-xs font-semibold text-[#050505] dark:text-[#E4E6EB]">
                  Or scan from HTTPS URL
                </label>
                <input
                  type="url"
                  value={scanUrl}
                  onChange={(e) => {
                    setScanUrl(e.target.value);
                    if (e.target.value) setScanFile(null);
                  }}
                  placeholder="https://example.com/photo.jpg"
                  className="mt-1 w-full rounded-lg border border-[#E4E6EB] bg-white px-3 py-2 text-xs outline-none focus:border-[#0866FF] dark:border-[#3E4042] dark:bg-[#1C1D1E]"
                />
              </div>

              {scanPreview && (
                <div className="flex items-center gap-3">
                  <img
                    src={scanPreview}
                    alt="Preview"
                    className="h-14 w-14 rounded-lg object-cover border border-[#E4E6EB] dark:border-[#3E4042]"
                  />
                  <span className="text-xs text-[#65676B]">Ready to analyze</span>
                </div>
              )}

              <button
                type="button"
                disabled={scanLoading}
                onClick={() => void handleRunManualScan()}
                className="inline-flex items-center justify-center gap-2 rounded-lg bg-[#0866FF] px-4 py-2 text-xs font-bold text-white hover:bg-[#075CE6] disabled:opacity-50"
              >
                {scanLoading ? (
                  <>
                    <Loader2 className="h-4 w-4 animate-spin" /> Scanning...
                  </>
                ) : (
                  <>
                    <ScanEye className="h-4 w-4" /> Run Detection Scan
                  </>
                )}
              </button>
            </div>
          </div>

          {scanError && (
            <div className="mt-4 flex items-center gap-2 rounded-lg bg-red-50 px-3 py-2 text-xs font-medium text-[#E41E3F] dark:bg-red-950/30">
              <AlertTriangle className="h-4 w-4 shrink-0" />
              {scanError}
            </div>
          )}

          {scanResult && (
            <div className="mt-5 space-y-3 rounded-xl border border-[#E4E6EB] bg-[#F8F9FA] p-4 dark:border-[#3E4042] dark:bg-[#1C1D1E]">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  {scanResult.verdict === 'ai_generated' ? (
                    <ShieldAlert className="h-5 w-5 text-[#E41E3F]" />
                  ) : scanResult.verdict === 'suspicious' ? (
                    <AlertTriangle className="h-5 w-5 text-amber-500" />
                  ) : (
                    <ShieldCheck className="h-5 w-5 text-emerald-500" />
                  )}
                  <span className="text-sm font-bold capitalize text-[#050505] dark:text-[#E4E6EB]">
                    Verdict: {scanResult.verdict.replace('_', ' ')} ({scanResult.confidence}%)
                  </span>
                </div>
                <span className="text-[11px] font-semibold uppercase text-[#65676B]">
                  {scanResult.provider} · {scanResult.framesAnalyzed} frame(s)
                </span>
              </div>

              <div className="h-2 w-full overflow-hidden rounded-full bg-[#E4E6EB] dark:bg-[#3A3B3C]">
                <div
                  className={`h-full ${
                    scanResult.confidence >= 80
                      ? 'bg-[#E41E3F]'
                      : scanResult.confidence >= 50
                        ? 'bg-amber-500'
                        : 'bg-emerald-500'
                  }`}
                  style={{ width: `${scanResult.confidence}%` }}
                />
              </div>

              <p className="text-xs text-[#050505] dark:text-[#E4E6EB]">{scanResult.summary}</p>

              {scanResult.signals.length > 0 && (
                <ul className="space-y-1.5 border-t border-[#E4E6EB] pt-2.5 dark:border-[#3E4042]">
                  {scanResult.signals.map((s, idx) => (
                    <li key={idx} className="text-xs text-[#65676B] dark:text-[#B0B3B8]">
                      <span className="font-bold text-[#050505] dark:text-[#E4E6EB]">
                        [{s.source.toUpperCase()}] {s.label}:
                      </span>{' '}
                      {s.detail}
                    </li>
                  ))}
                </ul>
              )}
            </div>
          )}
        </div>
      )}

      {/* SETTINGS TAB */}
      {subTab === 'settings' && currentSettings && (
        <div className="space-y-4 rounded-xl border border-[#E4E6EB] bg-white p-5 dark:border-[#3E4042] dark:bg-[#242526]">
          <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <h3 className="text-sm font-bold text-[#050505] dark:text-[#E4E6EB]">
                Detection Policy &amp; Thresholds
              </h3>
              <p className="text-xs text-[#65676B] dark:text-[#B0B3B8]">
                Admins &amp; Main Admin are exempt from auto-blocking. Timeouts/errors fail-closed to Pending Review.
              </p>
            </div>
            <label className="inline-flex cursor-pointer items-center gap-2 text-xs font-bold">
              <input
                type="checkbox"
                checked={currentSettings.enabled}
                onChange={(e) =>
                  setDraftSettings({ ...currentSettings, enabled: e.target.checked })
                }
                className="h-4 w-4 accent-[#0866FF]"
              />
              Enable Pre-Publish Gate
            </label>
          </div>

          <div className="grid grid-cols-1 gap-4 border-t border-[#E4E6EB] pt-4 sm:grid-cols-2 dark:border-[#3E4042]">
            <div className="space-y-1.5">
              <div className="flex justify-between text-xs font-semibold">
                <span>Hold for Review Threshold</span>
                <span className="tabular-nums text-amber-600">
                  {currentSettings.borderlineThreshold}%
                </span>
              </div>
              <input
                type="range"
                min={10}
                max={90}
                value={currentSettings.borderlineThreshold}
                onChange={(e) => {
                  const val = Number(e.target.value);
                  setDraftSettings({
                    ...currentSettings,
                    borderlineThreshold: val,
                    autoRejectThreshold: Math.max(currentSettings.autoRejectThreshold, val + 5),
                  });
                }}
                className="w-full accent-amber-500"
              />
              <p className="text-[11px] text-[#65676B]">
                Scores below this auto-approve; between this and Auto-Reject go to Admin Review.
              </p>
            </div>

            <div className="space-y-1.5">
              <div className="flex justify-between text-xs font-semibold">
                <span>Auto-Reject &amp; Purge Threshold</span>
                <span className="tabular-nums text-[#E41E3F]">
                  {currentSettings.autoRejectThreshold}%
                </span>
              </div>
              <input
                type="range"
                min={20}
                max={100}
                value={currentSettings.autoRejectThreshold}
                onChange={(e) => {
                  const val = Number(e.target.value);
                  setDraftSettings({
                    ...currentSettings,
                    autoRejectThreshold: Math.max(val, currentSettings.borderlineThreshold + 5),
                  });
                }}
                className="w-full accent-[#E41E3F]"
              />
              <p className="text-[11px] text-[#65676B]">
                Scores at or above this are blocked immediately and deleted from Cloudflare R2.
              </p>
            </div>
          </div>

          <div className="grid grid-cols-1 gap-3 border-t border-[#E4E6EB] pt-4 sm:grid-cols-3 dark:border-[#3E4042]">
            <label className="flex cursor-pointer items-center justify-between rounded-lg border border-[#E4E6EB] p-3 text-xs font-semibold dark:border-[#3E4042]">
              <span>C2PA / EXIF / XMP Scanner</span>
              <input
                type="checkbox"
                checked={currentSettings.inspectMetadataC2pa}
                onChange={(e) =>
                  setDraftSettings({ ...currentSettings, inspectMetadataC2pa: e.target.checked })
                }
                className="h-4 w-4 accent-[#0866FF]"
              />
            </label>

            <label className="flex cursor-pointer items-center justify-between rounded-lg border border-[#E4E6EB] p-3 text-xs font-semibold dark:border-[#3E4042]">
              <span>
                Visual Model{' '}
                <span className="font-normal text-[#65676B]">
                  ({providers?.visualModelReady ? 'Ready' : 'No key'})
                </span>
              </span>
              <input
                type="checkbox"
                checked={currentSettings.inspectVisualModel}
                onChange={(e) =>
                  setDraftSettings({ ...currentSettings, inspectVisualModel: e.target.checked })
                }
                className="h-4 w-4 accent-[#0866FF]"
              />
            </label>

            <div className="rounded-lg border border-[#E4E6EB] p-2.5 dark:border-[#3E4042]">
              <label className="block text-[11px] font-semibold text-[#65676B]">
                External Detector Slot
              </label>
              <select
                value={currentSettings.externalProvider}
                onChange={(e) =>
                  setDraftSettings({
                    ...currentSettings,
                    externalProvider: e.target.value as AiMediaSettings['externalProvider'],
                  })
                }
                className="mt-1 w-full bg-transparent text-xs font-bold outline-none"
              >
                <option value="none">None (Built-in only)</option>
                <option value="sightengine">
                  Sightengine {providers?.sightengineReady ? '(Configured)' : '(Missing env keys)'}
                </option>
                <option value="hive">
                  Hive Moderation {providers?.hiveReady ? '(Configured)' : '(Missing env key)'}
                </option>
              </select>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-3 pt-2">
            <button
              type="button"
              disabled={saveSettingsMutation.isPending}
              onClick={() => saveSettingsMutation.mutate(currentSettings)}
              className="inline-flex items-center gap-2 rounded-lg bg-[#0866FF] px-4 py-2 text-xs font-bold text-white hover:bg-[#075CE6] disabled:opacity-50"
            >
              {saveSettingsMutation.isPending && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
              Save Detection Policy
            </button>
            {settingsBanner && (
              <span className="text-xs font-semibold text-emerald-600 dark:text-emerald-400">
                {settingsBanner}
              </span>
            )}
          </div>
        </div>
      )}
    </div>
  );
}

