export type ImageFilterPreset = 'original' | 'vivid' | 'warm' | 'cool' | 'matte' | 'cinema' | 'bw';
export type ImageCropPreset = 'original' | '1:1' | '4:5' | '16:9';

export const IMAGE_FILTER_CSS: Record<ImageFilterPreset, string> = {
  original: 'none',
  vivid: 'contrast(1.12) saturate(1.32) brightness(1.03)',
  warm: 'sepia(0.2) saturate(1.22) contrast(1.05) brightness(1.03)',
  cool: 'hue-rotate(12deg) saturate(1.1) contrast(1.08)',
  matte: 'contrast(0.92) brightness(1.06) saturate(0.86)',
  cinema: 'contrast(1.18) saturate(0.88) sepia(0.1)',
  bw: 'grayscale(1) contrast(1.18)',
};

const CROP_RATIOS: Record<Exclude<ImageCropPreset, 'original'>, number> = {
  '1:1': 1,
  '4:5': 4 / 5,
  '16:9': 16 / 9,
};

export interface PreparedImageUpload {
  file: File;
  width: number;
  height: number;
  blurDataUrl: string;
}

function generateLqipDataUrl(
  source: CanvasImageSource,
  srcWidth: number,
  srcHeight: number
): string {
  if (typeof document === 'undefined' || srcWidth <= 0 || srcHeight <= 0) return '';
  try {
    const targetW = 24;
    const targetH = Math.max(8, Math.min(48, Math.round((srcHeight / srcWidth) * targetW)));
    const canvas = document.createElement('canvas');
    canvas.width = targetW;
    canvas.height = targetH;
    const ctx = canvas.getContext('2d');
    if (!ctx) return '';
    ctx.drawImage(source, 0, 0, targetW, targetH);
    const dataUrl = canvas.toDataURL('image/jpeg', 0.45);
    return dataUrl.length <= 1500 ? dataUrl : '';
  } catch {
    return '';
  }
}

async function decodeImageFile(file: File): Promise<HTMLImageElement> {
  const objectUrl = URL.createObjectURL(file);
  try {
    return await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('Could not decode image'));
      el.src = objectUrl;
    });
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}

/**
 * Optimizes raw camera/gallery images (resize <= 1920px, WebP/JPEG compression when beneficial)
 * while capturing exact width/height and a tiny base64 LQIP blur placeholder for zero-CLS loading.
 */
export async function prepareImageForUpload(file: File): Promise<PreparedImageUpload> {
  if (typeof window === 'undefined' || typeof document === 'undefined') {
    return { file, width: 0, height: 0, blurDataUrl: '' };
  }

  try {
    const img = await decodeImageFile(file);
    const rawW = img.naturalWidth || img.width || 0;
    const rawH = img.naturalHeight || img.height || 0;
    if (rawW <= 0 || rawH <= 0) {
      return { file, width: 0, height: 0, blurDataUrl: '' };
    }

    const blurDataUrl = generateLqipDataUrl(img, rawW, rawH);

    // Preserve animated GIFs verbatim while still supplying dimensions & blur placeholder
    if (file.type === 'image/gif' || /\.gif$/i.test(file.name || '')) {
      return { file, width: rawW, height: rawH, blurDataUrl };
    }

    const maxEdge = 1920;
    const scale = Math.min(1, maxEdge / Math.max(rawW, rawH));
    const targetW = Math.max(1, Math.round(rawW * scale));
    const targetH = Math.max(1, Math.round(rawH * scale));
    const needsResize = scale < 1;
    const isAlreadyCompact = !needsResize && file.size <= 350 * 1024;

    if (isAlreadyCompact) {
      return { file, width: rawW, height: rawH, blurDataUrl };
    }

    const canvas = document.createElement('canvas');
    canvas.width = targetW;
    canvas.height = targetH;
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      return { file, width: rawW, height: rawH, blurDataUrl };
    }
    ctx.drawImage(img, 0, 0, targetW, targetH);

    const hasAlpha = file.type === 'image/png' || file.type === 'image/webp' || file.type === 'image/avif';
    const targetMime = hasAlpha ? 'image/webp' : 'image/jpeg';
    const blob = await new Promise<Blob | null>((resolve) =>
      canvas.toBlob(resolve, targetMime, 0.86)
    );
    if (!blob) {
      return { file, width: rawW, height: rawH, blurDataUrl };
    }

    // Use optimized file if dimensions shrank or byte size improved
    if (!needsResize && blob.size >= file.size) {
      return { file, width: rawW, height: rawH, blurDataUrl };
    }

    const baseName = file.name.replace(/\.[^.]+$/, '') || 'photo';
    const ext = targetMime === 'image/webp' ? '.webp' : '.jpg';
    const optimizedFile = new File([blob], `${baseName}${ext}`, { type: targetMime });
    return {
      file: optimizedFile,
      width: targetW,
      height: targetH,
      blurDataUrl,
    };
  } catch {
    return { file, width: 0, height: 0, blurDataUrl: '' };
  }
}

export async function processImageFileWithMeta(
  file: File,
  options: {
    rotateDeg?: number;
    flipX?: boolean;
    filter?: ImageFilterPreset;
    crop?: ImageCropPreset;
  }
): Promise<PreparedImageUpload> {
  const rotateDeg = (((options.rotateDeg ?? 0) % 360) + 360) % 360;
  const flipX = Boolean(options.flipX);
  const filter = options.filter ?? 'original';
  const crop = options.crop ?? 'original';

  const img = await decodeImageFile(file);
  const swapDims = rotateDeg === 90 || rotateDeg === 270;
  const rawW = img.naturalWidth || img.width || 1200;
  const rawH = img.naturalHeight || img.height || 900;
  const maxEdge = 1920;
  const scale = Math.min(1, maxEdge / Math.max(rawW, rawH));

  const drawW = Math.round(rawW * scale);
  const drawH = Math.round(rawH * scale);
  const rotW = swapDims ? drawH : drawW;
  const rotH = swapDims ? drawW : drawH;

  // Step 1: Rotate, flip, and apply filter onto intermediate canvas
  const stage = document.createElement('canvas');
  stage.width = rotW;
  stage.height = rotH;
  const stageCtx = stage.getContext('2d');
  if (!stageCtx) {
    return { file, width: rawW, height: rawH, blurDataUrl: '' };
  }

  stageCtx.filter = IMAGE_FILTER_CSS[filter] || 'none';
  stageCtx.translate(rotW / 2, rotH / 2);
  if (flipX) stageCtx.scale(-1, 1);
  stageCtx.rotate((rotateDeg * Math.PI) / 180);
  stageCtx.drawImage(img, -drawW / 2, -drawH / 2, drawW, drawH);

  // Step 2: Optional centered aspect-ratio crop
  let outCanvas = stage;
  if (crop !== 'original') {
    const targetRatio = CROP_RATIOS[crop];
    const currentRatio = rotW / rotH;
    let cropW = rotW;
    let cropH = rotH;
    if (currentRatio > targetRatio) {
      cropW = Math.max(1, Math.round(rotH * targetRatio));
    } else {
      cropH = Math.max(1, Math.round(rotW / targetRatio));
    }
    const sx = Math.round((rotW - cropW) / 2);
    const sy = Math.round((rotH - cropH) / 2);
    outCanvas = document.createElement('canvas');
    outCanvas.width = cropW;
    outCanvas.height = cropH;
    const outCtx = outCanvas.getContext('2d');
    if (outCtx) {
      outCtx.drawImage(stage, sx, sy, cropW, cropH, 0, 0, cropW, cropH);
    }
  }

  const blurDataUrl = generateLqipDataUrl(outCanvas, outCanvas.width, outCanvas.height);
  const blob = await new Promise<Blob | null>((resolve) =>
    outCanvas.toBlob(resolve, 'image/jpeg', 0.9)
  );
  if (!blob) {
    return { file, width: outCanvas.width, height: outCanvas.height, blurDataUrl };
  }

  const baseName = file.name.replace(/\.[^.]+$/, '') || 'photo';
  const outFile = new File([blob], `${baseName}-edited.jpg`, { type: 'image/jpeg' });
  return {
    file: outFile,
    width: outCanvas.width,
    height: outCanvas.height,
    blurDataUrl,
  };
}

export async function processImageFile(
  file: File,
  options: {
    rotateDeg?: number;
    flipX?: boolean;
    filter?: ImageFilterPreset;
    crop?: ImageCropPreset;
  }
): Promise<File> {
  const result = await processImageFileWithMeta(file, options);
  return result.file;
}
