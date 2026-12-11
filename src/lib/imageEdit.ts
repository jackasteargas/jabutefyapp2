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

export async function processImageFile(
  file: File,
  options: {
    rotateDeg?: number;
    flipX?: boolean;
    filter?: ImageFilterPreset;
    crop?: ImageCropPreset;
  }
): Promise<File> {
  const rotateDeg = (((options.rotateDeg ?? 0) % 360) + 360) % 360;
  const flipX = Boolean(options.flipX);
  const filter = options.filter ?? 'original';
  const crop = options.crop ?? 'original';

  const objectUrl = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('Could not decode image'));
      el.src = objectUrl;
    });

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
    if (!stageCtx) return file;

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

    const blob = await new Promise<Blob | null>((resolve) =>
      outCanvas.toBlob(resolve, 'image/jpeg', 0.9)
    );
    if (!blob) return file;

    const baseName = file.name.replace(/\.[^.]+$/, '') || 'photo';
    return new File([blob], `${baseName}-edited.jpg`, { type: 'image/jpeg' });
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}
