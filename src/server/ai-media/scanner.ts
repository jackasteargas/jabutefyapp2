import type { Readable } from 'stream';
import { eq } from 'drizzle-orm';
import { db } from '../../db/index.ts';
import { aiMediaScans, mediaAssets } from '../../db/schema.ts';
import { writeAuditLog } from '../helpers.ts';
import { isClassificationEngineReady } from '../smart-studio/geminiClient.ts';
import { deleteStoredObject, getR2StorageAdapter } from '../storage.ts';
import { broadcastToAdmins } from '../ws.ts';
import { getAiMediaSettings, isExternalProviderConfigured } from './config.ts';
import { scanBufferMetadata } from './metadataScanner.ts';
import { runExternalAiDetection, runGeminiVisualDetection } from './providers.ts';
import type {
  AiDetectionSignal,
  AiMediaPolicySettings,
  AiMediaProviderType,
  AiMediaReviewStatus,
  AiMediaVerdict,
  AiScanOutcome,
  KeyframeInput,
} from './types.ts';

const MAX_HEADER_BYTES = 262_144; // 256KB for metadata/C2PA inspection
const MAX_IMAGE_FOR_MODEL_BYTES = 4 * 1024 * 1024;

export function isRoleExemptFromAiGate(role: string | undefined | null): boolean {
  return role === 'admin' || role === 'super_admin';
}

export function decideReviewStatus(
  confidence: number,
  verdict: AiMediaVerdict,
  settings: AiMediaPolicySettings
): AiMediaReviewStatus {
  if (verdict === 'error') {
    // Fail-closed: hold for Admin Review so unverified media never leaks to public feeds
    return 'pending_review';
  }
  if (confidence >= settings.autoRejectThreshold) {
    return 'auto_rejected';
  }
  if (confidence >= settings.borderlineThreshold) {
    return 'pending_review';
  }
  return 'auto_approved';
}

export function aggregateDetectionScores(params: {
  metadataSignals: AiDetectionSignal[];
  c2paAiClaim: boolean;
  visualConfidence: number | null;
  externalConfidence: number | null;
}): { confidence: number; verdict: Exclude<AiMediaVerdict, 'error'> } {
  let metadataMax = 0;
  let cameraAdjustment = 0;
  for (const sig of params.metadataSignals) {
    if (sig.weight > metadataMax) metadataMax = sig.weight;
    if (sig.weight < 0) cameraAdjustment += sig.weight;
  }

  // Deterministic C2PA AI Content Credential is strong evidence
  let base = 0;
  if (params.c2paAiClaim) {
    base = Math.max(88, params.visualConfidence ?? 0);
  } else if (params.visualConfidence !== null && params.externalConfidence !== null) {
    base = Math.round(params.visualConfidence * 0.55 + params.externalConfidence * 0.45);
  } else if (params.visualConfidence !== null) {
    base = params.visualConfidence;
  } else if (params.externalConfidence !== null) {
    base = params.externalConfidence;
  } else {
    base = metadataMax;
  }

  // Boost when both metadata tags and visual analysis agree
  if (metadataMax >= 65 && base >= 40 && base < metadataMax) {
    base = Math.max(base, Math.round(metadataMax * 0.85 + base * 0.15));
  } else if (metadataMax >= 65 && params.visualConfidence !== null && params.visualConfidence >= 50) {
    base = Math.min(100, base + 12);
  }

  // Slight reduction only when physical camera metadata exists and no AI claim found
  if (!params.c2paAiClaim && metadataMax < 50 && cameraAdjustment < 0) {
    base = Math.max(0, base + Math.max(-12, cameraAdjustment));
  }

  const confidence = Math.min(100, Math.max(0, Math.round(base)));
  const verdict: Exclude<AiMediaVerdict, 'error'> =
    confidence >= 75
      ? 'ai_generated'
      : confidence >= 45
        ? 'suspicious'
        : 'authentic';

  return { confidence, verdict };
}

async function readStreamCapped(stream: Readable, maxBytes: number): Promise<Buffer> {
  const chunks: Buffer[] = [];
  let total = 0;
  for await (const chunk of stream) {
    const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
    const remaining = maxBytes - total;
    if (remaining <= 0) break;
    chunks.push(buf.length > remaining ? buf.subarray(0, remaining) : buf);
    total += Math.min(buf.length, remaining);
    if (total >= maxBytes) break;
  }
  stream.destroy();
  return Buffer.concat(chunks);
}

async function readR2RangeBuffer(storageKey: string, endByte: number): Promise<Buffer | null> {
  const adapter = getR2StorageAdapter();
  if (!adapter) return null;
  try {
    const obj = await adapter.getObjectStream(storageKey, `bytes=0-${endByte}`);
    if (!obj) return null;
    return await readStreamCapped(obj.stream, endByte + 1);
  } catch {
    return null;
  }
}

export function sanitizeKeyframes(raw: unknown, maxFrames = 4): KeyframeInput[] {
  if (!Array.isArray(raw)) return [];
  const out: KeyframeInput[] = [];
  for (const item of raw) {
    if (typeof item === 'string') {
      const m = /^data:(image\/(?:jpeg|jpg|png|webp));base64,([A-Za-z0-9+/=]+)$/i.exec(item.trim());
      if (m && m[2].length <= 1_400_000) {
        out.push({
          mimeType: m[1].toLowerCase() === 'image/jpg' ? 'image/jpeg' : m[1].toLowerCase(),
          data: m[2],
        });
      }
    } else if (item && typeof item === 'object') {
      const rec = item as { mimeType?: string; data?: string };
      const mime = (rec.mimeType || 'image/jpeg').toLowerCase();
      const data = typeof rec.data === 'string' ? rec.data.trim() : '';
      if (['image/jpeg', 'image/png', 'image/webp'].includes(mime) && data && data.length <= 1_400_000) {
        out.push({ mimeType: mime, data });
      }
    }
    if (out.length >= maxFrames) break;
  }
  return out;
}

export function sanitizePreviewDataUrl(raw: unknown): string {
  if (typeof raw !== 'string') return '';
  const trimmed = raw.trim();
  if (trimmed.length > 60_000) return '';
  if (!/^data:image\/(?:jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/i.test(trimmed)) return '';
  return trimmed;
}

export async function runCoreMediaDetection(params: {
  mediaKind: 'image' | 'video';
  mimeType: string;
  headerBuffer?: Buffer | null;
  keyframes?: KeyframeInput[];
  mediaUrl?: string;
  settings: AiMediaPolicySettings;
}): Promise<{
  verdict: AiMediaVerdict;
  confidence: number;
  provider: AiMediaProviderType;
  signals: AiDetectionSignal[];
  metadataSummary: Record<string, string | boolean | number>;
  summary: string;
  framesAnalyzed: number;
}> {
  const signals: AiDetectionSignal[] = [];
  let metadataSummary: Record<string, string | boolean | number> = {};
  let c2paAiClaim = false;
  let detectedGenerator = '';
  let visualConfidence: number | null = null;
  let externalConfidence: number | null = null;
  let summary = '';
  let usedVisual = false;
  let usedExternal = false;
  let framesAnalyzed = params.keyframes?.length || 0;
  let visualError = false;

  // Layer 1: Metadata / C2PA / EXIF / XMP
  if (params.settings.inspectMetadataC2pa && params.headerBuffer && params.headerBuffer.length > 0) {
    const metaResult = scanBufferMetadata(params.headerBuffer, params.mimeType);
    metadataSummary = metaResult.metadataSummary;
    c2paAiClaim = metaResult.c2paAiClaim;
    detectedGenerator = metaResult.detectedGenerator;
    signals.push(...metaResult.signals);
  }

  // Layer 2: Visual multimodal analysis (@google/genai)
  if (
    params.settings.inspectVisualModel &&
    isClassificationEngineReady() &&
    params.keyframes &&
    params.keyframes.length > 0
  ) {
    try {
      const hint = detectedGenerator ? `Metadata mentioned "${detectedGenerator}".` : '';
      const visual = await runGeminiVisualDetection({
        mediaKind: params.mediaKind,
        frames: params.keyframes,
        metadataHint: hint,
      });
      usedVisual = true;
      visualConfidence = visual.confidence;
      summary = visual.summary;
      signals.push(...visual.signals);
      if (visual.generatorGuess) {
        metadataSummary.visualGeneratorGuess = visual.generatorGuess;
      }
    } catch (err) {
      visualError = true;
      signals.push({
        source: 'visual',
        label: 'Visual Scan Unavailable',
        detail: (err as Error)?.message || 'Visual inspection timed out or failed.',
        weight: 0,
      });
    }
  }

  // Layer 3: Optional external API adapter
  if (
    params.settings.externalProvider !== 'none' &&
    isExternalProviderConfigured(params.settings.externalProvider) &&
    params.mediaUrl &&
    params.mediaUrl.startsWith('https://')
  ) {
    try {
      const ext = await runExternalAiDetection({
        provider: params.settings.externalProvider,
        mediaKind: params.mediaKind,
        mediaUrl: params.mediaUrl,
      });
      if (ext) {
        usedExternal = true;
        externalConfidence = ext.confidence;
        signals.push(...ext.signals);
        if (!summary) summary = ext.summary;
      }
    } catch {
      // Non-fatal fallback
    }
  }

  // Determine provider label
  const provider: AiMediaProviderType =
    usedVisual || usedExternal
      ? usedExternal && !usedVisual
        ? 'external'
        : 'hybrid'
      : 'metadata_only';

  // Fail-closed if visual inspection was expected, failed, and no definitive C2PA claim exists
  if (visualError && !c2paAiClaim && !usedExternal) {
    return {
      verdict: 'error',
      confidence: 0,
      provider,
      signals,
      metadataSummary,
      summary: 'Automated visual scan could not complete; held for Admin review.',
      framesAnalyzed,
    };
  }

  const aggregated = aggregateDetectionScores({
    metadataSignals: signals.filter((s) => s.source === 'metadata' || s.source === 'c2pa'),
    c2paAiClaim,
    visualConfidence,
    externalConfidence,
  });

  if (!summary) {
    if (c2paAiClaim) {
      summary = 'C2PA Content Credentials indicate AI-generated origin.';
    } else if (detectedGenerator) {
      summary = `Embedded metadata indicates generation tool "${detectedGenerator}".`;
    } else if (aggregated.verdict === 'authentic') {
      summary = 'No strong indicators of AI generation detected.';
    } else {
      summary = 'Potential synthetic media signals detected.';
    }
  }

  return {
    verdict: aggregated.verdict,
    confidence: aggregated.confidence,
    provider,
    signals,
    metadataSummary,
    summary,
    framesAnalyzed: Math.max(1, framesAnalyzed),
  };
}

/**
 * Main pre-publish scan gate for uploaded media assets.
 * Automatically updates media_assets, inserts ai_media_scans, deletes R2 object on auto-reject,
 * logs audit trail, and notifies admins over WebSocket.
 */
export async function scanUploadedMediaAsset(params: {
  mediaAssetId: number;
  uploaderId: number;
  mediaKind: 'image' | 'video';
  storageKey: string;
  mimeType: string;
  publicUrl?: string;
  localBuffer?: Buffer;
  keyframes?: KeyframeInput[];
  previewDataUrl?: string;
}): Promise<AiScanOutcome> {
  const settings = await getAiMediaSettings();
  if (!settings.enabled) {
    return {
      scanId: null,
      verdict: 'authentic',
      confidence: 0,
      provider: 'metadata_only',
      signals: [],
      metadataSummary: {},
      summary: 'AI detection disabled',
      framesAnalyzed: 0,
      reviewStatus: 'auto_approved',
      r2Deleted: false,
    };
  }

  let headerBuffer: Buffer | null = params.localBuffer
    ? params.localBuffer.subarray(0, Math.min(params.localBuffer.length, MAX_HEADER_BYTES))
    : null;
  if (!headerBuffer && params.storageKey) {
    headerBuffer = await readR2RangeBuffer(params.storageKey, MAX_HEADER_BYTES - 1);
  }

  let keyframes = params.keyframes ? [...params.keyframes] : [];
  // For images without client keyframes, load the image from localBuffer or R2 (if <= 4MB)
  if (params.mediaKind === 'image' && keyframes.length === 0) {
    if (params.localBuffer && params.localBuffer.length <= MAX_IMAGE_FOR_MODEL_BYTES) {
      const normalizedMime = params.mimeType === 'image/jpg' ? 'image/jpeg' : params.mimeType;
      if (['image/jpeg', 'image/png', 'image/webp'].includes(normalizedMime)) {
        keyframes = [
          {
            mimeType: normalizedMime,
            data: params.localBuffer.toString('base64'),
          },
        ];
      }
    } else if (params.storageKey) {
      const imgBuf = await readR2RangeBuffer(params.storageKey, MAX_IMAGE_FOR_MODEL_BYTES - 1);
      const normalizedMime = params.mimeType === 'image/jpg' ? 'image/jpeg' : params.mimeType;
      if (imgBuf && imgBuf.length > 0 && ['image/jpeg', 'image/png', 'image/webp'].includes(normalizedMime)) {
        keyframes = [
          {
            mimeType: normalizedMime,
            data: imgBuf.toString('base64'),
          },
        ];
      }
    }
  }

  const detection = await runCoreMediaDetection({
    mediaKind: params.mediaKind,
    mimeType: params.mimeType,
    headerBuffer,
    keyframes,
    mediaUrl: params.publicUrl,
    settings,
  });

  const reviewStatus = decideReviewStatus(detection.confidence, detection.verdict, settings);
  let r2Deleted = false;

  if (reviewStatus === 'auto_rejected') {
    await deleteStoredObject('r2', params.storageKey).catch(() => {});
    r2Deleted = true;
    await db
      .update(mediaAssets)
      .set({
        processingStatus: 'rejected',
        visibility: 'rejected',
        aiVerdict: detection.verdict,
        aiConfidence: detection.confidence,
        aiScannedAt: new Date(),
      })
      .where(eq(mediaAssets.id, params.mediaAssetId));
  } else if (reviewStatus === 'pending_review') {
    await db
      .update(mediaAssets)
      .set({
        processingStatus: 'pending_review',
        visibility: 'pending_review',
        aiVerdict: detection.verdict,
        aiConfidence: detection.confidence,
        aiScannedAt: new Date(),
      })
      .where(eq(mediaAssets.id, params.mediaAssetId));
  } else {
    await db
      .update(mediaAssets)
      .set({
        processingStatus: 'ready',
        visibility: 'public',
        aiVerdict: detection.verdict,
        aiConfidence: detection.confidence,
        aiScannedAt: new Date(),
      })
      .where(eq(mediaAssets.id, params.mediaAssetId));
  }

  const [scanRow] = await db
    .insert(aiMediaScans)
    .values({
      mediaAssetId: params.mediaAssetId,
      uploaderId: params.uploaderId,
      mediaKind: params.mediaKind,
      source: 'upload_gate',
      verdict: detection.verdict,
      confidence: detection.confidence,
      provider: detection.provider,
      signalsJson: JSON.stringify(detection.signals),
      metadataJson: JSON.stringify(detection.metadataSummary),
      summary: detection.summary,
      previewDataUrl: sanitizePreviewDataUrl(params.previewDataUrl || ''),
      framesAnalyzed: detection.framesAnalyzed,
      reviewStatus,
      r2Deleted,
    })
    .returning();

  if (reviewStatus === 'pending_review' || reviewStatus === 'auto_rejected') {
    await writeAuditLog({
      adminId: params.uploaderId,
      action: `ai_media_${reviewStatus}`,
      targetType: 'media',
      targetId: params.mediaAssetId,
      metadata: {
        scanId: scanRow?.id,
        verdict: detection.verdict,
        confidence: detection.confidence,
        r2Deleted,
      },
    });

    broadcastToAdmins('admin:ai_media_flagged', {
      scanId: scanRow?.id,
      mediaAssetId: params.mediaAssetId,
      mediaKind: params.mediaKind,
      verdict: detection.verdict,
      confidence: detection.confidence,
      reviewStatus,
      r2Deleted,
      summary: detection.summary,
    });
  }

  return {
    scanId: scanRow?.id ?? null,
    verdict: detection.verdict,
    confidence: detection.confidence,
    provider: detection.provider,
    signals: detection.signals,
    metadataSummary: detection.metadataSummary,
    summary: detection.summary,
    framesAnalyzed: detection.framesAnalyzed,
    reviewStatus,
    r2Deleted,
  };
}

