export async function captureVideoFrameFile(
  videoEl: HTMLVideoElement,
  filename = 'thumbnail.jpg'
): Promise<File | null> {
  if (!videoEl || videoEl.videoWidth <= 0 || videoEl.videoHeight <= 0) {
    return null;
  }

  const maxW = 960;
  const scale = videoEl.videoWidth > maxW ? maxW / videoEl.videoWidth : 1;
  const width = Math.max(1, Math.round(videoEl.videoWidth * scale));
  const height = Math.max(1, Math.round(videoEl.videoHeight * scale));

  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;

  try {
    ctx.drawImage(videoEl, 0, 0, width, height);
    const blob = await new Promise<Blob | null>((resolve) =>
      canvas.toBlob((b) => resolve(b), 'image/jpeg', 0.85)
    );
    if (!blob) return null;
    return new File([blob], filename, { type: 'image/jpeg' });
  } catch {
    return null;
  }
}

export interface VideoFilmstripFrame {
  timeSec: number;
  previewUrl: string;
  file: File;
}

/**
 * Extracts evenly spaced thumbnail frames from a local video File so creators can pick a cover in one tap.
 * Gracefully returns whatever frames decode within a safe timeout.
 */
export async function extractVideoFilmstrip(
  file: File,
  count = 5
): Promise<VideoFilmstripFrame[]> {
  if (typeof window === 'undefined' || typeof document === 'undefined') return [];
  const srcUrl = URL.createObjectURL(file);
  const video = document.createElement('video');
  video.muted = true;
  video.playsInline = true;
  video.preload = 'auto';
  video.src = srcUrl;

  const frames: VideoFilmstripFrame[] = [];
  try {
    await new Promise<void>((resolve, reject) => {
      const timer = window.setTimeout(() => reject(new Error('timeout')), 5000);
      video.onloadeddata = () => {
        window.clearTimeout(timer);
        resolve();
      };
      video.onerror = () => {
        window.clearTimeout(timer);
        reject(new Error('error'));
      };
    });

    const duration = Number.isFinite(video.duration) && video.duration > 0 ? video.duration : 0;
    if (video.videoWidth <= 0 || video.videoHeight <= 0) return [];

    const totalFrames = duration > 0.8 ? Math.max(1, Math.min(count, 6)) : 1;
    const timestamps = Array.from({ length: totalFrames }, (_, i) => {
      if (totalFrames === 1 || duration <= 0) return Math.min(0.1, duration);
      const ratio = (i + 0.5) / totalFrames;
      return Math.max(0.05, Math.min(duration - 0.05, duration * ratio));
    });

    for (let i = 0; i < timestamps.length; i++) {
      const target = timestamps[i];
      await new Promise<void>((resolve) => {
        const timer = window.setTimeout(resolve, 1400);
        const onSeeked = () => {
          window.clearTimeout(timer);
          resolve();
        };
        video.addEventListener('seeked', onSeeked, { once: true });
        try {
          video.currentTime = target;
        } catch {
          window.clearTimeout(timer);
          video.removeEventListener('seeked', onSeeked);
          resolve();
        }
      });

      const frameFile = await captureVideoFrameFile(video, `cover-frame-${i + 1}.jpg`);
      if (frameFile) {
        frames.push({
          timeSec: target,
          previewUrl: URL.createObjectURL(frameFile),
          file: frameFile,
        });
      }
    }
  } catch {
    // Codec unsupported or decode aborted — keep any frames already extracted
  } finally {
    video.pause();
    video.removeAttribute('src');
    video.load();
    URL.revokeObjectURL(srcUrl);
  }
  return frames;
}
