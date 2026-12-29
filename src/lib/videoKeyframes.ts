/**
 * Browser-side video keyframe & thumbnail preview extractor.
 * Works purely in-browser via HTML5 <video> + <canvas> so server-side FFmpeg
 * is not required (compatible with Vercel Serverless Functions).
 */

export interface ExtractedMediaPreviews {
  keyframes: string[]; // up to 4 JPEG data URLs (for AI visual detection)
  previewDataUrl: string; // tiny JPEG data URL (<= ~25KB) for Admin review/appeals
}

function drawResizedJpeg(
  source: HTMLVideoElement | HTMLImageElement,
  naturalWidth: number,
  naturalHeight: number,
  maxWidth: number,
  quality: number
): string {
  if (!naturalWidth || !naturalHeight) return '';
  const scale = Math.min(1, maxWidth / Math.max(naturalWidth, naturalHeight));
  const width = Math.max(1, Math.round(naturalWidth * scale));
  const height = Math.max(1, Math.round(naturalHeight * scale));
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) return '';
  ctx.drawImage(source, 0, 0, width, height);
  try {
    return canvas.toDataURL('image/jpeg', quality);
  } catch {
    return '';
  }
}

export async function extractImagePreviewDataUrl(file: File): Promise<string> {
  if (typeof document === 'undefined' || !file.type.startsWith('image/')) return '';
  const url = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      const timer = window.setTimeout(() => reject(new Error('timeout')), 4000);
      el.onload = () => {
        window.clearTimeout(timer);
        resolve(el);
      };
      el.onerror = () => {
        window.clearTimeout(timer);
        reject(new Error('load failed'));
      };
      el.src = url;
    });
    return drawResizedJpeg(img, img.naturalWidth, img.naturalHeight, 240, 0.58);
  } catch {
    return '';
  } finally {
    URL.revokeObjectURL(url);
  }
}

export async function extractVideoKeyframes(
  file: File,
  maxFrames = 4
): Promise<ExtractedMediaPreviews> {
  if (typeof document === 'undefined' || !file.type.startsWith('video/')) {
    return { keyframes: [], previewDataUrl: '' };
  }

  const url = URL.createObjectURL(file);
  const video = document.createElement('video');
  video.muted = true;
  video.playsInline = true;
  video.preload = 'metadata';

  try {
    video.src = url;
    await new Promise<void>((resolve, reject) => {
      const timer = window.setTimeout(() => reject(new Error('metadata timeout')), 6000);
      video.onloadedmetadata = () => {
        window.clearTimeout(timer);
        resolve();
      };
      video.onerror = () => {
        window.clearTimeout(timer);
        reject(new Error('video decode failed'));
      };
    });

    const duration = Number.isFinite(video.duration) && video.duration > 0 ? video.duration : 0;
    const sampleCount = Math.min(4, Math.max(1, maxFrames));
    const timestamps =
      duration > 0.5
        ? Array.from({ length: sampleCount }, (_, i) => {
            const frac = (i + 0.5) / sampleCount;
            return Math.min(duration - 0.05, Math.max(0.05, duration * frac));
          })
        : [0];

    const keyframes: string[] = [];
    let previewDataUrl = '';

    for (let i = 0; i < timestamps.length; i++) {
      const t = timestamps[i];
      try {
        await new Promise<void>((resolve, reject) => {
          const timer = window.setTimeout(() => reject(new Error('seek timeout')), 3000);
          const onSeeked = () => {
            window.clearTimeout(timer);
            video.removeEventListener('seeked', onSeeked);
            resolve();
          };
          video.addEventListener('seeked', onSeeked);
          video.currentTime = t;
        });
        const frame = drawResizedJpeg(video, video.videoWidth, video.videoHeight, 768, 0.72);
        if (frame) keyframes.push(frame);
        if (i === 0 && !previewDataUrl) {
          previewDataUrl = drawResizedJpeg(video, video.videoWidth, video.videoHeight, 240, 0.58);
        }
      } catch {
        // Skip failed frame seek cleanly
      }
    }

    return { keyframes, previewDataUrl };
  } catch {
    return { keyframes: [], previewDataUrl: '' };
  } finally {
    video.src = '';
    URL.revokeObjectURL(url);
  }
}

export async function extractMediaPreviewsForUpload(
  file: File
): Promise<ExtractedMediaPreviews> {
  if (file.type.startsWith('video/')) {
    return extractVideoKeyframes(file, 4);
  }
  if (file.type.startsWith('image/')) {
    const previewDataUrl = await extractImagePreviewDataUrl(file);
    return { keyframes: [], previewDataUrl };
  }
  return { keyframes: [], previewDataUrl: '' };
}

