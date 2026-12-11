export interface DetectedVideoFormat {
  format: 'video' | 'reel';
  width: number;
  height: number;
  aspectRatio: number;
  ratioLabel: string;
  durationSec: number;
}

const STANDARD_RATIOS: Array<{ label: string; value: number }> = [
  { label: '9:16', value: 9 / 16 },
  { label: '2:3', value: 2 / 3 },
  { label: '3:4', value: 3 / 4 },
  { label: '4:5', value: 4 / 5 },
  { label: '1:1', value: 1 },
  { label: '4:3', value: 4 / 3 },
  { label: '16:9', value: 16 / 9 },
  { label: '21:9', value: 21 / 9 },
];

export function formatAspectRatioLabel(width: number, height: number): string {
  if (!width || !height) return '16:9';
  const ratio = width / height;
  let closest = STANDARD_RATIOS[0];
  let smallestDiff = Math.abs(ratio - closest.value);
  for (const std of STANDARD_RATIOS) {
    const diff = Math.abs(ratio - std.value);
    if (diff < smallestDiff) {
      smallestDiff = diff;
      closest = std;
    }
  }
  if (smallestDiff <= 0.09) {
    return closest.label;
  }
  const gcd = (a: number, b: number): number => (b === 0 ? a : gcd(b, a % b));
  const rw = Math.round(width);
  const rh = Math.round(height);
  const d = gcd(rw, rh) || 1;
  const sw = Math.round(rw / d);
  const sh = Math.round(rh / d);
  if (sw <= 32 && sh <= 32) return `${sw}:${sh}`;
  return ratio < 1 ? '9:16' : '16:9';
}

export function classifyVideoDimensions(
  width: number,
  height: number,
  durationSec = 0
): DetectedVideoFormat {
  const aspectRatio = width / height;
  // Vertical / portrait footage (9:16, 4:5, 3:4, 2:3) -> Reel; landscape / square (16:9, 4:3, 1:1) -> Video
  const format: 'video' | 'reel' = aspectRatio < 0.92 ? 'reel' : 'video';
  return {
    format,
    width,
    height,
    aspectRatio,
    ratioLabel: formatAspectRatioLabel(width, height),
    durationSec: Number.isFinite(durationSec) && durationSec > 0 ? Math.round(durationSec) : 0,
  };
}

/**
 * Reads video dimensions and duration locally from a File via metadata without uploading first.
 * Never throws; returns null if the browser cannot decode metadata for the codec.
 */
export function detectVideoFormat(file: File): Promise<DetectedVideoFormat | null> {
  if (typeof window === 'undefined' || typeof document === 'undefined') {
    return Promise.resolve(null);
  }
  const isVideo =
    file.type.startsWith('video/') ||
    /\.(mp4|mov|webm|m4v|3gp|3g2|mkv|ogv)$/i.test(file.name || '');
  if (!isVideo) return Promise.resolve(null);

  return new Promise((resolve) => {
    const objectUrl = URL.createObjectURL(file);
    const video = document.createElement('video');
    video.preload = 'metadata';
    video.muted = true;
    video.playsInline = true;

    let settled = false;
    const finish = (result: DetectedVideoFormat | null) => {
      if (settled) return;
      settled = true;
      window.clearTimeout(timer);
      video.removeAttribute('src');
      video.load();
      URL.revokeObjectURL(objectUrl);
      resolve(result);
    };

    const timer = window.setTimeout(() => finish(null), 4000);

    video.onloadedmetadata = () => {
      if (video.videoWidth > 0 && video.videoHeight > 0) {
        finish(classifyVideoDimensions(video.videoWidth, video.videoHeight, video.duration || 0));
      } else {
        finish(null);
      }
    };
    video.onerror = () => finish(null);
    video.src = objectUrl;
  });
}
