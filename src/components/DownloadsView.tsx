import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  CheckCircle2,
  Clock,
  Download,
  Film,
  HardDrive,
  Pause,
  Play,
  RefreshCw,
  Trash2,
  WifiOff,
} from 'lucide-react';
import {
  clearAllOfflineDownloads,
  deleteOfflineDownload,
  formatBytes,
  getOfflinePlaybackAssets,
  getStorageEstimate,
  pauseOfflineDownload,
  resumeOfflineDownload,
  updateOfflinePlaybackPosition,
  useOfflineDownloads,
  useOnlineStatus,
  type OfflineDownloadRecord,
} from '../lib/offlineDownloads';
import { useAppStore } from '../store/useAppStore';
import { SmoothVideoPlayer } from './ui/SmoothVideoPlayer';
import { Avatar, Modal, formatRelativeTime } from './ui/Primitives';

type DownloadsTab = 'completed' | 'downloading' | 'failed';

function formatClock(sec: number): string {
  if (!Number.isFinite(sec) || sec <= 0) return '0:00';
  const total = Math.floor(sec);
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  if (h > 0) return `${h}:${m.toString().padStart(2, '0')}:${s.toString().padStart(2, '0')}`;
  return `${m}:${s.toString().padStart(2, '0')}`;
}

export function DownloadsView() {
  const navigate = useAppStore((s) => s.navigate);
  const records = useOfflineDownloads();
  const isOnline = useOnlineStatus();

  const [activeTab, setActiveTab] = useState<DownloadsTab>('completed');
  const [storageInfo, setStorageInfo] = useState<{
    usedByDownloadsBytes: number;
    quotaBytes: number | null;
    availableBytes: number | null;
  }>({ usedByDownloadsBytes: 0, quotaBytes: null, availableBytes: null });

  const [clearModalOpen, setClearModalOpen] = useState(false);
  const [clearingAll, setClearingAll] = useState(false);

  // Offline local playback state (plays purely from IndexedDB Blob URLs)
  const [playingPostId, setPlayingPostId] = useState<number | null>(null);
  const [playingAsset, setPlayingAsset] = useState<{
    videoUrl: string;
    thumbnailUrl?: string;
    record: OfflineDownloadRecord;
  } | null>(null);
  const [playerError, setPlayerError] = useState<string | null>(null);
  const [localThumbMap, setLocalThumbMap] = useState<Record<number, string>>({});
  const activeUrlsRef = useRef<{ videoUrl?: string; thumbnailUrl?: string }>({});

  const completedList = useMemo(
    () => records.filter((r) => r.status === 'completed'),
    [records]
  );
  const downloadingList = useMemo(
    () => records.filter((r) => r.status === 'downloading'),
    [records]
  );
  const failedList = useMemo(
    () => records.filter((r) => r.status === 'failed'),
    [records]
  );

  // Refresh storage estimate whenever records change
  useEffect(() => {
    let active = true;
    getStorageEstimate().then((est) => {
      if (active) setStorageInfo(est);
    });
    return () => {
      active = false;
    };
  }, [records]);

  // Pre-build local Blob URLs for completed thumbnails so offline list renders covers with zero network
  useEffect(() => {
    let cancelled = false;
    const created: string[] = [];

    (async () => {
      const nextMap: Record<number, string> = {};
      for (const rec of completedList) {
        const asset = await getOfflinePlaybackAssets(rec.postId);
        if (cancelled) {
          if (asset?.videoUrl) URL.revokeObjectURL(asset.videoUrl);
          if (asset?.thumbnailUrl) URL.revokeObjectURL(asset.thumbnailUrl);
          return;
        }
        if (asset?.videoUrl) URL.revokeObjectURL(asset.videoUrl);
        if (asset?.thumbnailUrl) {
          created.push(asset.thumbnailUrl);
          nextMap[rec.postId] = asset.thumbnailUrl;
        }
      }
      if (!cancelled) setLocalThumbMap(nextMap);
    })();

    return () => {
      cancelled = true;
      created.forEach((u) => URL.revokeObjectURL(u));
    };
  }, [completedList]);

  // Cleanup active playback Blob URLs on unmount
  useEffect(() => {
    return () => {
      if (activeUrlsRef.current.videoUrl) URL.revokeObjectURL(activeUrlsRef.current.videoUrl);
      if (activeUrlsRef.current.thumbnailUrl) {
        URL.revokeObjectURL(activeUrlsRef.current.thumbnailUrl);
      }
    };
  }, []);

  const openOfflinePlayer = useCallback(async (postId: number) => {
    setPlayerError(null);
    const asset = await getOfflinePlaybackAssets(postId);
    if (!asset) {
      setPlayerError('Offline file is unavailable or corrupted. Try downloading again.');
      return;
    }
    if (activeUrlsRef.current.videoUrl) URL.revokeObjectURL(activeUrlsRef.current.videoUrl);
    if (activeUrlsRef.current.thumbnailUrl) {
      URL.revokeObjectURL(activeUrlsRef.current.thumbnailUrl);
    }
    activeUrlsRef.current = {
      videoUrl: asset.videoUrl,
      thumbnailUrl: asset.thumbnailUrl,
    };
    setPlayingPostId(postId);
    setPlayingAsset(asset);
  }, []);

  const closeOfflinePlayer = useCallback(() => {
    if (activeUrlsRef.current.videoUrl) URL.revokeObjectURL(activeUrlsRef.current.videoUrl);
    if (activeUrlsRef.current.thumbnailUrl) {
      URL.revokeObjectURL(activeUrlsRef.current.thumbnailUrl);
    }
    activeUrlsRef.current = {};
    setPlayingPostId(null);
    setPlayingAsset(null);
  }, []);

  const playingIdx = playingPostId
    ? completedList.findIndex((r) => r.postId === playingPostId)
    : -1;
  const hasPrevOffline = playingIdx > 0;
  const hasNextOffline = playingIdx >= 0 && playingIdx < completedList.length - 1;

  const handleConfirmClearAll = async () => {
    setClearingAll(true);
    try {
      closeOfflinePlayer();
      await clearAllOfflineDownloads();
      setClearModalOpen(false);
    } finally {
      setClearingAll(false);
    }
  };

  const activeList =
    activeTab === 'completed'
      ? completedList
      : activeTab === 'downloading'
        ? downloadingList
        : failedList;

  const storagePct =
    storageInfo.quotaBytes && storageInfo.quotaBytes > 0
      ? Math.min(100, Math.round((storageInfo.usedByDownloadsBytes / storageInfo.quotaBytes) * 100))
      : 0;

  return (
    <div className="mx-auto w-full max-w-3xl pb-10 sm:px-2">
      {/* Offline banner */}
      {!isOnline && (
        <div className="mb-3 flex items-center gap-2.5 bg-[#0F172A] px-4 py-2.5 text-[0.8125rem] font-medium text-white sm:rounded-xl">
          <WifiOff className="h-4 w-4 shrink-0 text-[#FBBF24]" />
          <span>You&apos;re offline. Downloaded videos below play directly from your device.</span>
        </div>
      )}

      {/* Integrated 16:9 Offline Video Player */}
      {playingAsset && (
        <div className="mb-4 overflow-hidden bg-white shadow-sm dark:bg-[#1C1D1E] sm:rounded-2xl">
          <SmoothVideoPlayer
            key={`offline-${playingAsset.record.postId}-${playingAsset.videoUrl}`}
            src={playingAsset.videoUrl}
            poster={playingAsset.thumbnailUrl || playingAsset.record.thumbnailUrl || undefined}
            initialTime={playingAsset.record.lastPositionSec || 0}
            subtitles={playingAsset.record.subtitles || []}
            nativeHeightHint={playingAsset.record.height || 0}
            isOfflineLocal={true}
            hasPrev={hasPrevOffline}
            hasNext={hasNextOffline}
            onPrev={() => {
              if (hasPrevOffline) {
                void openOfflinePlayer(completedList[playingIdx - 1].postId);
              }
            }}
            onNext={() => {
              if (hasNextOffline) {
                void openOfflinePlayer(completedList[playingIdx + 1].postId);
              }
            }}
            onBack={closeOfflinePlayer}
            onEnded={(autoplayEnabled) => {
              if (autoplayEnabled && hasNextOffline) {
                void openOfflinePlayer(completedList[playingIdx + 1].postId);
              }
            }}
            onProgressTick={(currentTime, duration, completed) => {
              const targetPos = completed || (duration > 0 && currentTime >= duration - 2) ? 0 : currentTime;
              void updateOfflinePlaybackPosition(playingAsset.record.postId, targetPos);
            }}
          />
          <div className="flex items-center justify-between gap-3 px-4 py-3">
            <div className="min-w-0 flex-1">
              <div className="flex items-center gap-2">
                <span className="inline-flex items-center gap-1 rounded-full bg-[#31A24C]/15 px-2 py-0.5 text-[0.75rem] font-bold text-[#31A24C]">
                  <CheckCircle2 className="h-3 w-3" />
                  <span>Offline</span>
                </span>
                <span className="text-[0.75rem] font-mono-tabular text-[#606060] dark:text-[#AAAAAA]">
                  {formatBytes(playingAsset.record.sizeBytes)}
                </span>
              </div>
              <h2 className="mt-1 line-clamp-2 text-[1rem] font-bold text-[#0F0F0F] dark:text-[#F1F1F1]">
                {playingAsset.record.title}
              </h2>
              <p className="text-[0.8125rem] text-[#606060] dark:text-[#AAAAAA]">
                {playingAsset.record.creatorName}
              </p>
            </div>
            <button
              type="button"
              onClick={closeOfflinePlayer}
              className="shrink-0 rounded-full bg-[#F2F2F2] px-3.5 py-1.5 text-[0.8125rem] font-semibold text-[#0F0F0F] hover:bg-[#E5E5E5] dark:bg-[#2F3336] dark:text-[#F1F1F1]"
            >
              Close
            </button>
          </div>
        </div>
      )}

      {playerError && (
        <div
          role="alert"
          className="mx-3 mb-3 flex items-center gap-2 rounded-xl border border-[#E41E3F]/30 bg-[#FFF0F2] px-3.5 py-2.5 text-[0.8125rem] font-medium text-[#C41230] dark:bg-red-950/40 dark:text-red-300 sm:mx-0"
        >
          <AlertTriangle className="h-4 w-4 shrink-0" />
          <span>{playerError}</span>
        </div>
      )}

      {/* Header & Storage Card */}
      <div className="bg-white px-4 py-4 fb-card-shadow dark:bg-[#242526] sm:rounded-2xl">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2.5">
            <button
              type="button"
              onClick={() => navigate('video')}
              aria-label="Back to videos"
              className="flex h-9 w-9 items-center justify-center rounded-full bg-[#F0F2F5] text-[#050505] hover:bg-[#E4E6EB] dark:bg-[#3A3B3C] dark:text-[#E4E6EB]"
            >
              <ArrowLeft className="h-4 w-4" />
            </button>
            <div>
              <h1 className="text-[1.1875rem] font-bold tracking-[-0.015em] text-[#050505] dark:text-[#E4E6EB]">
                Offline Downloads
              </h1>
              <p className="text-[0.75rem] text-[#65676B] dark:text-[#B0B3B8]">
                Saved privately inside jabutefy for offline playback
              </p>
            </div>
          </div>

          {records.length > 0 && (
            <button
              type="button"
              onClick={() => setClearModalOpen(true)}
              className="inline-flex items-center gap-1.5 rounded-full bg-[#FFF0F2] px-3 py-1.5 text-[0.8125rem] font-bold text-[#E41E3F] transition-colors hover:bg-[#FFE0E5] dark:bg-red-950/40"
            >
              <Trash2 className="h-3.5 w-3.5" />
              <span>Clear all</span>
            </button>
          )}
        </div>

        {/* Storage Usage Meter */}
        <div className="mt-4 rounded-xl bg-[#F7F8FA] p-3 dark:bg-[#1C1D1E]">
          <div className="flex items-center justify-between text-[0.8125rem]">
            <span className="inline-flex items-center gap-1.5 font-semibold text-[#050505] dark:text-[#E4E6EB]">
              <HardDrive className="h-4 w-4 text-[#0866FF]" />
              <span>Offline storage used</span>
            </span>
            <span className="font-mono-tabular font-bold text-[#050505] dark:text-[#E4E6EB]">
              {formatBytes(storageInfo.usedByDownloadsBytes)}
              {storageInfo.availableBytes !== null && (
                <span className="font-normal text-[#65676B] dark:text-[#B0B3B8]">
                  {' '}
                  · {formatBytes(storageInfo.availableBytes)} free
                </span>
              )}
            </span>
          </div>
          <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-[#E4E6EB] dark:bg-[#3A3B3C]">
            <div
              className="h-full rounded-full bg-[#0866FF] transition-all duration-300"
              style={{ width: `${Math.max(storageInfo.usedByDownloadsBytes > 0 ? 4 : 0, storagePct)}%` }}
            />
          </div>
        </div>

        {/* Category Tabs: Completed / Downloading / Failed */}
        <div className="mt-4 grid grid-cols-3 gap-1.5 rounded-xl bg-[#F0F2F5] p-1 dark:bg-[#18191A]">
          {(
            [
              { id: 'completed', label: 'Completed', count: completedList.length },
              { id: 'downloading', label: 'Downloading', count: downloadingList.length },
              { id: 'failed', label: 'Failed', count: failedList.length },
            ] as const
          ).map((tab) => {
            const active = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setActiveTab(tab.id)}
                className={`flex items-center justify-center gap-1.5 rounded-lg py-2 text-[0.8125rem] font-bold transition-colors ${
                  active
                    ? 'bg-white text-[#0866FF] shadow-xs dark:bg-[#2F3336] dark:text-[#5AA7FF]'
                    : 'text-[#65676B] hover:text-[#050505] dark:text-[#B0B3B8] dark:hover:text-[#E4E6EB]'
                }`}
              >
                <span>{tab.label}</span>
                <span className="font-mono-tabular text-[0.75rem] opacity-80">({tab.count})</span>
              </button>
            );
          })}
        </div>
      </div>

      {/* Downloads List */}
      <div className="mt-3 space-y-2.5 px-3 sm:px-0">
        {activeList.length === 0 ? (
          <div className="flex flex-col items-center justify-center gap-3 rounded-2xl bg-white px-6 py-14 text-center fb-card-shadow dark:bg-[#242526]">
            <div className="flex h-14 w-14 items-center justify-center rounded-full bg-[#F0F2F5] text-[#65676B] dark:bg-[#3A3B3C] dark:text-[#B0B3B8]">
              <Download className="h-7 w-7" />
            </div>
            <div>
              <h2 className="text-[1rem] font-bold text-[#050505] dark:text-[#E4E6EB]">
                {activeTab === 'completed'
                  ? 'No offline videos yet'
                  : activeTab === 'downloading'
                    ? 'Nothing downloading right now'
                    : 'No failed downloads'}
              </h2>
              <p className="mt-1 max-w-sm text-[0.8125rem] text-[#65676B] dark:text-[#B0B3B8]">
                {activeTab === 'completed'
                  ? 'Tap Download on any video to save it privately inside jabutefy for offline watching.'
                  : activeTab === 'downloading'
                    ? 'Active and paused video downloads appear here with live progress.'
                    : 'Any interrupted downloads appear here so you can retry them anytime.'}
              </p>
            </div>
            {activeTab === 'completed' && (
              <button
                type="button"
                onClick={() => navigate('video')}
                className="rounded-full bg-[#0866FF] px-5 py-2 text-[0.875rem] font-bold text-white hover:bg-[#075CE6]"
              >
                Browse videos
              </button>
            )}
          </div>
        ) : (
          activeList.map((rec) => {
            const pct =
              rec.sizeBytes > 0
                ? Math.min(100, Math.round((rec.downloadedBytes / rec.sizeBytes) * 100))
                : 0;
            const thumbSrc = localThumbMap[rec.postId] || (isOnline ? rec.thumbnailUrl : '');

            return (
              <article
                key={rec.postId}
                className="flex items-start gap-3 rounded-2xl bg-white p-3 fb-card-shadow dark:bg-[#242526]"
              >
                {/* 16:9 Thumbnail */}
                <button
                  type="button"
                  disabled={rec.status !== 'completed'}
                  onClick={() => {
                    if (rec.status === 'completed') void openOfflinePlayer(rec.postId);
                  }}
                  className="group relative aspect-video w-[132px] shrink-0 overflow-hidden rounded-xl bg-black text-left disabled:cursor-default sm:w-[158px]"
                >
                  {thumbSrc ? (
                    <img
                      src={thumbSrc}
                      alt={rec.title}
                      className="h-full w-full object-cover transition-transform duration-300 group-hover:scale-105"
                    />
                  ) : (
                    <div className="flex h-full w-full items-center justify-center bg-[#18191A] text-white/50">
                      <Film className="h-6 w-6" />
                    </div>
                  )}

                  {rec.durationSec > 0 && (
                    <span className="absolute bottom-1.5 right-1.5 rounded bg-black/80 px-1.5 py-0.5 text-[0.6875rem] font-bold font-mono-tabular text-white">
                      {formatClock(rec.durationSec)}
                    </span>
                  )}
                </button>

                {/* Metadata + Controls */}
                <div className="min-w-0 flex-1">
                  <div className="flex items-start justify-between gap-2">
                    <button
                      type="button"
                      disabled={rec.status !== 'completed'}
                      onClick={() => {
                        if (rec.status === 'completed') void openOfflinePlayer(rec.postId);
                      }}
                      className="min-w-0 flex-1 text-left"
                    >
                      <h3 className="line-clamp-2 text-[0.875rem] font-bold leading-snug text-[#050505] dark:text-[#E4E6EB]">
                        {rec.title}
                      </h3>
                    </button>

                    <button
                      type="button"
                      onClick={() => {
                        if (playingPostId === rec.postId) closeOfflinePlayer();
                        void deleteOfflineDownload(rec.postId);
                      }}
                      aria-label={`Delete ${rec.title}`}
                      className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-[#65676B] hover:bg-[#F0F2F5] hover:text-[#E41E3F] dark:text-[#B0B3B8] dark:hover:bg-[#3A3B3C]"
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  </div>

                  <div className="mt-1 flex items-center gap-1.5 text-[0.75rem] text-[#65676B] dark:text-[#B0B3B8]">
                    <Avatar
                      src={isOnline ? rec.creatorAvatar : undefined}
                      name={rec.creatorName}
                      size="xs"
                      className="h-4 w-4 text-[0.6875rem]"
                    />
                    <span className="truncate font-medium">{rec.creatorName}</span>
                  </div>

                  <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[0.75rem] text-[#65676B] dark:text-[#B0B3B8]">
                    <span className="font-mono-tabular">
                      {rec.status === 'completed'
                        ? formatBytes(rec.sizeBytes)
                        : `${formatBytes(rec.downloadedBytes)} / ${
                            rec.sizeBytes > 0 ? formatBytes(rec.sizeBytes) : '...'
                          }`}
                    </span>
                    {rec.downloadedAt && (
                      <>
                        <span>·</span>
                        <span>Saved {formatRelativeTime(rec.downloadedAt)}</span>
                      </>
                    )}
                    {rec.status === 'completed' && rec.lastPositionSec > 3 && (
                      <span className="inline-flex items-center gap-1 rounded-full bg-[#EBF5FF] px-2 py-0.5 text-[0.6875rem] font-semibold text-[#0866FF] dark:bg-[#263951] dark:text-[#5AA7FF]">
                        <Clock className="h-3 w-3" />
                        Resume {formatClock(rec.lastPositionSec)}
                      </span>
                    )}
                  </div>

                  {rec.status === 'downloading' && (
                    <div className="mt-2 space-y-1.5">
                      <div className="h-1.5 w-full overflow-hidden rounded-full bg-[#E4E6EB] dark:bg-[#3A3B3C]">
                        <div
                          className={`h-full rounded-full transition-all ${
                            rec.paused ? 'bg-[#F59E0B]' : 'bg-[#0866FF]'
                          }`}
                          style={{ width: `${Math.max(4, pct)}%` }}
                        />
                      </div>
                      <div className="flex items-center justify-between">
                        <span className="text-[0.75rem] font-semibold text-[#65676B] dark:text-[#B0B3B8]">
                          {rec.paused ? `Paused · ${pct}%` : `Downloading · ${pct}%`}
                        </span>
                        <div className="flex items-center gap-1.5">
                          {rec.paused ? (
                            <button
                              type="button"
                              onClick={() => void resumeOfflineDownload(rec.postId)}
                              className="inline-flex items-center gap-1 rounded-full bg-[#0866FF] px-2.5 py-1 text-[0.75rem] font-bold text-white"
                            >
                              <Play className="h-3 w-3 fill-white" />
                              <span>Resume</span>
                            </button>
                          ) : (
                            <button
                              type="button"
                              onClick={() => void pauseOfflineDownload(rec.postId)}
                              className="inline-flex items-center gap-1 rounded-full bg-[#F0F2F5] px-2.5 py-1 text-[0.75rem] font-bold text-[#050505] dark:bg-[#3A3B3C] dark:text-[#E4E6EB]"
                            >
                              <Pause className="h-3 w-3" />
                              <span>Pause</span>
                            </button>
                          )}
                        </div>
                      </div>
                    </div>
                  )}

                  {rec.status === 'failed' && (
                    <div className="mt-2 flex flex-wrap items-center justify-between gap-2">
                      <p className="text-[0.75rem] font-medium text-[#E41E3F]">
                        {rec.errorMessage || 'Download interrupted'}
                      </p>
                      <button
                        type="button"
                        onClick={() => void resumeOfflineDownload(rec.postId)}
                        className="inline-flex items-center gap-1 rounded-full bg-[#0866FF] px-3 py-1 text-[0.75rem] font-bold text-white"
                      >
                        <RefreshCw className="h-3 w-3" />
                        <span>Retry</span>
                      </button>
                    </div>
                  )}

                  {rec.status === 'completed' && (
                    <div className="mt-2">
                      <button
                        type="button"
                        onClick={() => void openOfflinePlayer(rec.postId)}
                        className="inline-flex items-center gap-1.5 rounded-full bg-[#0866FF] px-3.5 py-1 text-[0.75rem] font-bold text-white transition-colors hover:bg-[#075CE6]"
                      >
                        <Play className="h-3 w-3 fill-white" />
                        <span>Play offline</span>
                      </button>
                    </div>
                  )}
                </div>
              </article>
            );
          })
        )}
      </div>

      {/* Clear All Confirmation Modal (never window.confirm) */}
      <Modal
        open={clearModalOpen}
        onClose={() => setClearModalOpen(false)}
        title="Clear all offline downloads?"
      >
        <div className="space-y-4">
          <p className="text-[0.875rem] leading-relaxed text-[#65676B] dark:text-[#B0B3B8]">
            This will remove all {records.length} saved offline videos and free{' '}
            <strong className="text-[#050505] dark:text-[#E4E6EB]">
              {formatBytes(storageInfo.usedByDownloadsBytes)}
            </strong>{' '}
            of storage inside jabutefy.
          </p>
          <div className="flex items-center justify-end gap-2">
            <button
              type="button"
              onClick={() => setClearModalOpen(false)}
              className="rounded-lg bg-[#E4E6EB] px-4 py-2 text-[0.875rem] font-semibold text-[#050505] hover:bg-[#D8DADF] dark:bg-[#3A3B3C] dark:text-[#E4E6EB]"
            >
              Cancel
            </button>
            <button
              type="button"
              disabled={clearingAll}
              onClick={() => void handleConfirmClearAll()}
              className="rounded-lg bg-[#E41E3F] px-4 py-2 text-[0.875rem] font-semibold text-white hover:bg-[#C81835] disabled:opacity-60"
            >
              {clearingAll ? 'Clearing...' : 'Clear all'}
            </button>
          </div>
        </div>
      </Modal>
    </div>
  );
}
