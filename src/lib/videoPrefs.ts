import { apiFetch } from './api';
import { useAppStore } from '../store/useAppStore';

export type PlaybackSpeed = 0.25 | 0.5 | 0.75 | 1 | 1.25 | 1.5 | 1.75 | 2;

export const PLAYBACK_SPEEDS: PlaybackSpeed[] = [0.25, 0.5, 0.75, 1, 1.25, 1.5, 1.75, 2];

export type QualityOptionId =
  | 'auto'
  | '144p'
  | '240p'
  | '360p'
  | '480p'
  | '720p'
  | '1080p'
  | '1440p'
  | '2160p';

export const QUALITY_TIERS: Array<{ id: Exclude<QualityOptionId, 'auto'>; label: string; height: number }> = [
  { id: '144p', label: '144p', height: 144 },
  { id: '240p', label: '240p', height: 240 },
  { id: '360p', label: '360p', height: 360 },
  { id: '480p', label: '480p', height: 480 },
  { id: '720p', label: '720p', height: 720 },
  { id: '1080p', label: '1080p', height: 1080 },
  { id: '1440p', label: '1440p', height: 1440 },
  { id: '2160p', label: '2160p', height: 2160 },
];

export interface VideoPlaybackPrefs {
  speed: PlaybackSpeed;
  preferredQuality: QualityOptionId;
  autoplay: boolean;
  ambientMode: boolean;
  subtitlesEnabled: boolean;
  subtitleLang: string;
  volume: number;
  muted: boolean;
}

const PREFS_KEY = 'jabutefy_video_prefs_v1';

export const DEFAULT_VIDEO_PREFS: VideoPlaybackPrefs = {
  speed: 1,
  preferredQuality: 'auto',
  autoplay: true,
  ambientMode: true,
  subtitlesEnabled: false,
  subtitleLang: '',
  volume: 1,
  muted: false,
};

export function loadVideoPrefs(): VideoPlaybackPrefs {
  if (typeof window === 'undefined') return { ...DEFAULT_VIDEO_PREFS };
  try {
    const raw = window.localStorage.getItem(PREFS_KEY);
    if (!raw) return { ...DEFAULT_VIDEO_PREFS };
    const parsed = JSON.parse(raw) as Partial<VideoPlaybackPrefs>;
    const speed = PLAYBACK_SPEEDS.includes(parsed.speed as PlaybackSpeed)
      ? (parsed.speed as PlaybackSpeed)
      : 1;
    const validQ =
      parsed.preferredQuality === 'auto' ||
      QUALITY_TIERS.some((t) => t.id === parsed.preferredQuality)
        ? (parsed.preferredQuality as QualityOptionId)
        : 'auto';
    return {
      speed,
      preferredQuality: validQ,
      autoplay: typeof parsed.autoplay === 'boolean' ? parsed.autoplay : true,
      ambientMode: typeof parsed.ambientMode === 'boolean' ? parsed.ambientMode : true,
      subtitlesEnabled:
        typeof parsed.subtitlesEnabled === 'boolean' ? parsed.subtitlesEnabled : false,
      subtitleLang: typeof parsed.subtitleLang === 'string' ? parsed.subtitleLang : '',
      volume:
        typeof parsed.volume === 'number' && parsed.volume >= 0 && parsed.volume <= 1
          ? parsed.volume
          : 1,
      muted: typeof parsed.muted === 'boolean' ? parsed.muted : false,
    };
  } catch {
    return { ...DEFAULT_VIDEO_PREFS };
  }
}

export function saveVideoPrefs(next: VideoPlaybackPrefs): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(PREFS_KEY, JSON.stringify(next));
  } catch {
    // Ignore private mode storage errors
  }
  if (useAppStore.getState().user) {
    void apiFetch('/api/auth/preferences', {
      method: 'PATCH',
      body: JSON.stringify({
        playbackSpeed: String(next.speed),
        preferredQuality: next.preferredQuality,
        autoplay: next.autoplay,
        ambientMode: next.ambientMode,
        subtitlesEnabled: next.subtitlesEnabled,
        subtitleLang: next.subtitleLang,
        volume: String(next.volume),
        muted: next.muted,
      }),
    }).catch(() => {});
  }
}

/**
 * Returns only the quality options genuinely supported by the video's native height.
 * Never invents higher resolutions than the video file actually contains.
 */
export function getSupportedQualityOptions(
  nativeHeight: number
): Array<{ id: QualityOptionId; label: string; height: number }> {
  if (!Number.isFinite(nativeHeight) || nativeHeight <= 0) {
    return [{ id: 'auto', label: 'Auto', height: 0 }];
  }
  const supported = QUALITY_TIERS.filter((tier) => tier.height <= nativeHeight + 16);
  // Ensure even non-standard small heights get at least the lowest matching tier
  if (supported.length === 0) {
    supported.push(QUALITY_TIERS[0]);
  }
  return [{ id: 'auto', label: 'Auto', height: 0 }, ...supported];
}

/**
 * Resolves the effective quality label when Auto is active based on network & device viewport.
 */
export function resolveAutoQualityLabel(
  nativeHeight: number,
  effectiveType?: string,
  downlinkMbps?: number
): string {
  const supported = getSupportedQualityOptions(nativeHeight).filter((q) => q.id !== 'auto');
  if (supported.length === 0) return 'Auto';

  let maxAutoHeight = 720;
  if (effectiveType === 'slow-2g' || effectiveType === '2g') {
    maxAutoHeight = 240;
  } else if (effectiveType === '3g' || (typeof downlinkMbps === 'number' && downlinkMbps < 1.5)) {
    maxAutoHeight = 360;
  } else if (typeof downlinkMbps === 'number' && downlinkMbps >= 8 && nativeHeight >= 1080) {
    maxAutoHeight = 1080;
  } else if (typeof window !== 'undefined' && window.innerWidth >= 1024 && nativeHeight >= 1080) {
    maxAutoHeight = 1080;
  }

  let chosen = supported[0];
  for (const tier of supported) {
    if (tier.height <= maxAutoHeight) {
      chosen = tier;
    }
  }
  return chosen.label;
}
