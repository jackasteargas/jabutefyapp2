import fs from 'fs';
import os from 'os';
import path from 'path';
import crypto from 'crypto';
import multer from 'multer';
import { z } from 'zod';
import type { Express, Response } from 'express';
import { eq } from 'drizzle-orm';
import { db } from '../db/index.ts';
import { mediaAssets } from '../db/schema.ts';
import {
  createR2PresignedUpload,
  getMissingR2ConfigKeys,
  getR2StorageAdapter,
  isR2Configured,
} from './storage.ts';
import { optionalAuth, requireAuth, type AuthRequest } from './auth.ts';
import {
  getAiMediaSettings,
  isRoleExemptFromAiGate,
  sanitizeKeyframes,
  sanitizePreviewDataUrl,
  scanUploadedMediaAsset,
} from './ai-media/index.ts';

const TEMP_UPLOAD_STAGING_DIR = path.join(os.tmpdir(), 'jabutefy-upload-staging');

function ensureTempStagingDir() {
  try {
    if (!fs.existsSync(TEMP_UPLOAD_STAGING_DIR)) {
      fs.mkdirSync(TEMP_UPLOAD_STAGING_DIR, { recursive: true });
    }
  } catch (err) {
    console.warn('Unable to prepare temp upload staging directory:', (err as Error)?.message || err);
  }
}

export const MAX_UPLOAD_BYTES = 150 * 1024 * 1024; // 150MB for smooth mobile/HD reels

const ALLOWED_MIME_TYPES = new Set([
  'image/jpeg',
  'image/jpg',
  'image/png',
  'image/webp',
  'image/gif',
  'image/avif',
  'image/heic',
  'image/heif',
  'video/mp4',
  'video/webm',
  'video/quicktime',
  'video/x-m4v',
  'video/m4v',
  'video/mp4v-es',
  'video/3gpp',
  'video/3gpp2',
  'video/ogg',
  'video/x-matroska',
  'application/pdf',
  'text/plain',
  'text/vtt',
  'application/x-subrip',
]);

const MIME_TO_EXT: Record<string, string> = {
  'image/jpeg': '.jpg',
  'image/jpg': '.jpg',
  'image/png': '.png',
  'image/webp': '.webp',
  'image/gif': '.gif',
  'image/avif': '.avif',
  'image/heic': '.heic',
  'image/heif': '.heif',
  'video/mp4': '.mp4',
  'video/webm': '.webm',
  'video/quicktime': '.mov',
  'video/x-m4v': '.m4v',
  'video/m4v': '.m4v',
  'video/mp4v-es': '.mp4',
  'video/3gpp': '.3gp',
  'video/3gpp2': '.3g2',
  'video/ogg': '.ogv',
  'video/x-matroska': '.mkv',
  'application/pdf': '.pdf',
  'text/plain': '.txt',
  'text/vtt': '.vtt',
  'application/x-subrip': '.srt',
};

const EXT_TO_MIME: Record<string, string> = {
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.png': 'image/png',
  '.webp': 'image/webp',
  '.gif': 'image/gif',
  '.avif': 'image/avif',
  '.heic': 'image/heic',
  '.heif': 'image/heif',
  '.mp4': 'video/mp4',
  '.webm': 'video/webm',
  '.mov': 'video/quicktime',
  '.m4v': 'video/mp4',
  '.3gp': 'video/3gpp',
  '.3g2': 'video/3gpp2',
  '.ogv': 'video/ogg',
  '.mkv': 'video/x-matroska',
  '.pdf': 'application/pdf',
  '.txt': 'text/plain',
  '.vtt': 'text/vtt',
  '.srt': 'text/vtt',
};

function resolveSafeMime(file: Pick<Express.Multer.File, 'originalname' | 'mimetype'>): string | null {
  const rawMime = (file.mimetype || '').toLowerCase().split(';')[0].trim();
  const ext = path.extname(file.originalname || '').toLowerCase();
  if (ext === '.vtt') return 'text/vtt';
  if (rawMime && ALLOWED_MIME_TYPES.has(rawMime)) {
    if (rawMime === 'image/jpg') return 'image/jpeg';
    if (rawMime === 'video/x-m4v' || rawMime === 'video/m4v' || rawMime === 'video/mp4v-es') {
      return 'video/mp4';
    }
    return rawMime;
  }
  if (!rawMime || rawMime === 'application/octet-stream' || rawMime === 'binary/octet-stream') {
    if (ext && EXT_TO_MIME[ext]) {
      return EXT_TO_MIME[ext];
    }
  }
  return null;
}

export function normalizeSafeR2ObjectKey(rawParam: string): string | null {
  if (!rawParam) return null;
  let decoded: string;
  try {
    decoded = decodeURIComponent(rawParam);
  } catch {
    return null;
  }
  const normalized = decoded.replace(/^\/+/, '');
  if (!normalized || normalized.length > 400) return null;
  if (normalized.includes('..') || normalized.includes('\\')) return null;
  if (!/^[a-zA-Z0-9/_.-]+$/.test(normalized)) return null;
  return normalized;
}

const storage = multer.diskStorage({
  destination: (_req, _file, cb) => {
    ensureTempStagingDir();
    cb(null, TEMP_UPLOAD_STAGING_DIR);
  },
  filename: (_req, file, cb) => {
    const safeMime = resolveSafeMime(file);
    const origExt = path.extname(file.originalname || '').toLowerCase();
    const ext =
      (safeMime && MIME_TO_EXT[safeMime]) ||
      (origExt && EXT_TO_MIME[origExt] ? origExt : '.bin');
    const key = `${Date.now()}_${crypto.randomBytes(12).toString('hex')}${ext}`;
    cb(null, key);
  },
});

export const uploadMiddleware = multer({
  storage,
  limits: {
    fileSize: MAX_UPLOAD_BYTES,
  },
  fileFilter: (_req, file, cb) => {
    const safeMime = resolveSafeMime(file);
    if (!safeMime) {
      cb(
        new Error(
          'Unsupported file type. Allowed: MP4, MOV, WebM, M4V, 3GP, MKV, OGV, JPEG, PNG, WebP, GIF, AVIF, PDF, TXT, VTT.'
        )
      );
      return;
    }
    cb(null, true);
  },
});

export { isR2Configured };

function sendR2NotConfigured(res: Response) {
  getMissingR2ConfigKeys();
  return res.status(503).json({
    error: 'Media upload service is temporarily unavailable. Please try again later.',
    code: 'STORAGE_NOT_CONFIGURED',
  });
}

export function registerMediaRoutes(app: Express) {
  app.get('/api/media/status', requireAuth, (_req: AuthRequest, res: Response) => {
    res.json({
      provider: isR2Configured() ? 'cloudflare_r2' : 'unconfigured',
      r2Configured: isR2Configured(),
      publicUrlConfigured: Boolean((process.env.R2_PUBLIC_URL || '').trim()),
      streamConfigured: Boolean(
        process.env.CLOUDFLARE_ACCOUNT_ID && process.env.CLOUDFLARE_STREAM_API_TOKEN
      ),
      maxFileSizeBytes: MAX_UPLOAD_BYTES,
      allowedMimeTypes: Array.from(ALLOWED_MIME_TYPES),
    });
  });

  app.post('/api/media/presign', requireAuth, async (req: AuthRequest, res: Response) => {
    if (!req.currentUser) {
      return res.status(401).json({ error: 'Authentication required' });
    }
    if (!isR2Configured()) {
      return sendR2NotConfigured(res);
    }

    const schema = z.object({
      filename: z.string().min(1).max(260),
      mimeType: z.string().max(120).optional().default(''),
      sizeBytes: z.number().int().positive().max(MAX_UPLOAD_BYTES),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: 'Invalid upload metadata or file exceeds 150MB limit' });
    }

    const resolvedMime = resolveSafeMime({
      originalname: parsed.data.filename,
      mimetype: parsed.data.mimeType,
    });
    if (!resolvedMime) {
      return res.status(400).json({ error: 'Unsupported file type' });
    }

    const origExt = path.extname(parsed.data.filename || '').toLowerCase();
    const ext =
      (resolvedMime && MIME_TO_EXT[resolvedMime]) ||
      (origExt && EXT_TO_MIME[origExt] ? origExt : '.bin');
    const objectKey = `${req.currentUser.id}/${Date.now()}_${crypto.randomBytes(12).toString('hex')}${ext}`;

    try {
      const presigned = await createR2PresignedUpload(objectKey, resolvedMime);
      if (!presigned) {
        return sendR2NotConfigured(res);
      }
      return res.json({
        mode: 'r2_presigned',
        uploadUrl: presigned.uploadUrl,
        objectKey,
        publicUrl: presigned.publicUrl,
        resolvedMime,
      });
    } catch (err) {
      console.error('Presign error:', err);
      return res.status(500).json({ error: 'Failed to prepare upload. Please try again.' });
    }
  });

  app.post('/api/media/complete', requireAuth, async (req: AuthRequest, res: Response) => {
    if (!req.currentUser) {
      return res.status(401).json({ error: 'Authentication required' });
    }
    const adapter = getR2StorageAdapter();
    if (!adapter) {
      return sendR2NotConfigured(res);
    }

    const schema = z.object({
      objectKey: z.string().min(3).max(400),
      mimeType: z.string().min(1).max(120),
      sizeBytes: z.number().int().positive().max(MAX_UPLOAD_BYTES),
      purpose: z.enum(['post', 'reel', 'video', 'avatar', 'cover', 'comment', 'message']).optional().default('post'),
      keyframes: z.array(z.string()).max(4).optional(),
      previewDataUrl: z.string().max(65000).optional(),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: 'Invalid upload completion payload' });
    }

    const normalizedKey = normalizeSafeR2ObjectKey(parsed.data.objectKey);
    if (!normalizedKey || !normalizedKey.startsWith(`${req.currentUser.id}/`)) {
      return res.status(403).json({ error: 'Invalid object key prefix' });
    }

    const headMeta = await adapter.headObject(normalizedKey).catch(() => null);
    if (!headMeta || headMeta.contentLength <= 0) {
      return res.status(404).json({ error: 'Uploaded media object not found in storage' });
    }
    if (headMeta.contentLength > MAX_UPLOAD_BYTES) {
      await adapter.delete(normalizedKey).catch(() => {});
      return res.status(413).json({ error: 'Uploaded file exceeds maximum allowed size' });
    }
    const verifiedMime =
      resolveSafeMime({ originalname: normalizedKey, mimetype: headMeta.contentType }) ||
      resolveSafeMime({ originalname: normalizedKey, mimetype: parsed.data.mimeType });
    if (!verifiedMime) {
      await adapter.delete(normalizedKey).catch(() => {});
      return res.status(400).json({ error: 'Unsupported uploaded file type' });
    }
    const verifiedSize = headMeta.contentLength;

    const canonicalUrl = adapter.getPublicUrl(normalizedKey);
    const ext = path.extname(normalizedKey).toLowerCase();
    const isVideoExt = ['.mp4', '.webm', '.mov', '.m4v', '.3gp', '.3g2', '.ogv', '.mkv'].includes(ext);
    const isImageExt = ['.jpg', '.jpeg', '.png', '.webp', '.gif', '.avif', '.heic', '.heif'].includes(ext);
    const kind =
      verifiedMime.startsWith('video/') || isVideoExt
        ? 'video'
        : verifiedMime.startsWith('image/') || isImageExt
          ? 'image'
          : 'file';

    const shouldGate =
      (kind === 'image' || kind === 'video') &&
      ['post', 'reel', 'video'].includes(parsed.data.purpose) &&
      !isRoleExemptFromAiGate(req.currentUser.role);

    try {
      const settings = shouldGate ? await getAiMediaSettings() : null;
      const runAiScan = Boolean(shouldGate && settings?.enabled);

      const [asset] = await db
        .insert(mediaAssets)
        .values({
          ownerId: req.currentUser.id,
          kind,
          storageProvider: 'r2',
          storageKey: normalizedKey,
          url: canonicalUrl,
          thumbnailUrl: kind === 'image' ? canonicalUrl : '',
          mimeType: verifiedMime,
          sizeBytes: verifiedSize,
          processingStatus: runAiScan ? 'scanning' : 'ready',
          visibility: runAiScan ? 'pending' : 'public',
        })
        .returning();

      if (runAiScan && (kind === 'image' || kind === 'video')) {
        const outcome = await scanUploadedMediaAsset({
          mediaAssetId: asset.id,
          uploaderId: req.currentUser.id,
          mediaKind: kind,
          storageKey: normalizedKey,
          mimeType: verifiedMime,
          publicUrl: canonicalUrl.startsWith('https://') ? canonicalUrl : undefined,
          keyframes: sanitizeKeyframes(parsed.data.keyframes, 4),
          previewDataUrl: sanitizePreviewDataUrl(parsed.data.previewDataUrl),
        });

        if (outcome.reviewStatus === 'auto_rejected') {
          return res.status(422).json({
            error: 'Blocked: suspected AI-generated media.',
            code: 'AI_MEDIA_BLOCKED',
            scanId: outcome.scanId,
            verdict: outcome.verdict,
            confidence: outcome.confidence,
            summary: outcome.summary,
            canAppeal: true,
          });
        }

        if (outcome.reviewStatus === 'pending_review') {
          return res.status(202).json({
            id: asset.id,
            kind: asset.kind,
            url: asset.url,
            thumbnailUrl: asset.thumbnailUrl,
            mimeType: asset.mimeType,
            sizeBytes: asset.sizeBytes,
            storageProvider: asset.storageProvider,
            processingStatus: 'pending_review',
            visibility: 'pending_review',
            scanId: outcome.scanId,
            aiVerdict: outcome.verdict,
            aiConfidence: outcome.confidence,
          });
        }

        return res.status(201).json({
          id: asset.id,
          kind: asset.kind,
          url: asset.url,
          thumbnailUrl: asset.thumbnailUrl,
          mimeType: asset.mimeType,
          sizeBytes: asset.sizeBytes,
          storageProvider: asset.storageProvider,
          processingStatus: 'ready',
          visibility: 'public',
          aiVerdict: outcome.verdict,
          aiConfidence: outcome.confidence,
        });
      }

      return res.status(201).json({
        id: asset.id,
        kind: asset.kind,
        url: asset.url,
        thumbnailUrl: asset.thumbnailUrl,
        mimeType: asset.mimeType,
        sizeBytes: asset.sizeBytes,
        storageProvider: asset.storageProvider,
        processingStatus: asset.processingStatus,
        visibility: asset.visibility,
      });
    } catch (err) {
      console.error('Complete upload DB error:', err);
      return res.status(500).json({ error: 'Failed to finalize uploaded media' });
    }
  });

  app.post('/api/media/upload', requireAuth, (req: AuthRequest, res: Response) => {
    if (!isR2Configured()) {
      return sendR2NotConfigured(res);
    }

    uploadMiddleware.single('file')(req, res, async (err: any) => {
      if (err) {
        if (err instanceof multer.MulterError && err.code === 'LIMIT_FILE_SIZE') {
          return res.status(413).json({
            error: 'File is too large. Maximum upload size is 150MB.',
          });
        }
        return res.status(400).json({ error: err.message || 'Upload failed' });
      }
      if (!req.file || !req.currentUser) {
        return res.status(400).json({ error: 'No file provided' });
      }

      const file = req.file;
      const adapter = getR2StorageAdapter();
      if (!adapter) {
        await fs.promises.unlink(file.path).catch(() => {});
        return sendR2NotConfigured(res);
      }

      const resolvedMime = resolveSafeMime(file) || file.mimetype || 'application/octet-stream';
      const ext = path.extname(file.filename || '').toLowerCase();
      const isVideoExt = ['.mp4', '.webm', '.mov', '.m4v', '.3gp', '.3g2', '.ogv', '.mkv'].includes(ext);
      const isImageExt = ['.jpg', '.jpeg', '.png', '.webp', '.gif', '.avif', '.heic', '.heif'].includes(ext);
      const kind =
        resolvedMime.startsWith('video/') || isVideoExt
          ? 'video'
          : resolvedMime.startsWith('image/') || isImageExt
            ? 'image'
            : 'file';

      const objectKey = `${req.currentUser.id}/${file.filename}`;

      let url = '';
      try {
        const uploaded = await adapter.upload({
          key: objectKey,
          filePath: file.path,
          contentType: resolvedMime,
        });
        url = uploaded.url;
      } catch (uploadErr) {
        console.error('Media upload failed:', uploadErr);
        await fs.promises.unlink(file.path).catch(() => {});
        return res.status(500).json({ error: 'Failed to upload media. Please try again.' });
      }

      try {
        const purpose = String(req.body?.purpose || 'post');
        const shouldGate =
          (kind === 'image' || kind === 'video') &&
          ['post', 'reel', 'video'].includes(purpose) &&
          !isRoleExemptFromAiGate(req.currentUser.role);
        const settings = shouldGate ? await getAiMediaSettings() : null;
        const runAiScan = Boolean(shouldGate && settings?.enabled);

        const [asset] = await db
          .insert(mediaAssets)
          .values({
            ownerId: req.currentUser.id,
            kind,
            storageProvider: 'r2',
            storageKey: objectKey,
            url,
            thumbnailUrl: kind === 'image' ? url : '',
            mimeType: resolvedMime,
            sizeBytes: file.size,
            processingStatus: runAiScan ? 'scanning' : 'ready',
            visibility: runAiScan ? 'pending' : 'public',
          })
          .returning();

        if (runAiScan && (kind === 'image' || kind === 'video')) {
          let parsedKeyframes: string[] = [];
          if (typeof req.body?.keyframesJson === 'string') {
            try {
              parsedKeyframes = JSON.parse(req.body.keyframesJson);
            } catch {}
          }
          const outcome = await scanUploadedMediaAsset({
            mediaAssetId: asset.id,
            uploaderId: req.currentUser.id,
            mediaKind: kind,
            storageKey: objectKey,
            mimeType: resolvedMime,
            publicUrl: url.startsWith('https://') ? url : undefined,
            keyframes: sanitizeKeyframes(parsedKeyframes, 4),
            previewDataUrl: sanitizePreviewDataUrl(req.body?.previewDataUrl),
          });

          if (outcome.reviewStatus === 'auto_rejected') {
            return res.status(422).json({
              error: 'Blocked: suspected AI-generated media.',
              code: 'AI_MEDIA_BLOCKED',
              scanId: outcome.scanId,
              verdict: outcome.verdict,
              confidence: outcome.confidence,
              summary: outcome.summary,
              canAppeal: true,
            });
          }

          if (outcome.reviewStatus === 'pending_review') {
            return res.status(202).json({
              id: asset.id,
              kind: asset.kind,
              url: asset.url,
              mimeType: asset.mimeType,
              sizeBytes: asset.sizeBytes,
              storageProvider: asset.storageProvider,
              processingStatus: 'pending_review',
              visibility: 'pending_review',
              scanId: outcome.scanId,
              aiVerdict: outcome.verdict,
              aiConfidence: outcome.confidence,
            });
          }

          return res.status(201).json({
            id: asset.id,
            kind: asset.kind,
            url: asset.url,
            mimeType: asset.mimeType,
            sizeBytes: asset.sizeBytes,
            storageProvider: asset.storageProvider,
            processingStatus: 'ready',
            visibility: 'public',
            aiVerdict: outcome.verdict,
            aiConfidence: outcome.confidence,
          });
        }

        return res.status(201).json({
          id: asset.id,
          kind: asset.kind,
          url: asset.url,
          mimeType: asset.mimeType,
          sizeBytes: asset.sizeBytes,
          storageProvider: asset.storageProvider,
          processingStatus: asset.processingStatus,
          visibility: asset.visibility,
        });
      } catch (dbErr) {
        console.error('Failed to persist media metadata:', dbErr);
        await adapter.delete(objectKey).catch(() => {});
        return res.status(500).json({ error: 'Failed to save media record' });
      }
    });
  });

  // HEAD support for Cloudflare R2 media cache validation & duration probing
  app.head('/api/media/file/*', async (req, res: Response) => {
    const adapter = getR2StorageAdapter();
    if (!adapter) return res.status(503).end();

    const rawParam =
      (req.params as Record<string, string | undefined>)['0'] ||
      req.path.slice('/api/media/file/'.length);
    const key = normalizeSafeR2ObjectKey(String(rawParam || ''));
    if (!key) return res.status(400).end();

    try {
      const meta = await adapter.headObject(key);
      if (!meta) return res.status(404).end();

      res.setHeader('Content-Type', meta.contentType);
      res.setHeader('Content-Length', meta.contentLength);
      res.setHeader('Accept-Ranges', 'bytes');
      if (meta.etag) res.setHeader('ETag', meta.etag);
      res.setHeader('Last-Modified', meta.lastModified);
      res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
      res.setHeader('X-Content-Type-Options', 'nosniff');
      return res.status(200).end();
    } catch {
      return res.status(500).end();
    }
  });

  // Stream media directly from Cloudflare R2 (supports HTTP 206 byte ranges for videos)
  app.get('/api/media/file/*', optionalAuth, async (req: AuthRequest, res: Response) => {
    const adapter = getR2StorageAdapter();
    if (!adapter) {
      return sendR2NotConfigured(res);
    }

    const rawParam =
      (req.params as Record<string, string | undefined>)['0'] ||
      req.path.slice('/api/media/file/'.length);
    const key = normalizeSafeR2ObjectKey(String(rawParam || ''));
    if (!key) {
      return res.status(400).json({ error: 'Invalid media key' });
    }

    // Restrict non-public assets (pending/pending_review/rejected) to owner & admins/moderators
    try {
      const [assetRow] = await db
        .select({ ownerId: mediaAssets.ownerId, visibility: mediaAssets.visibility })
        .from(mediaAssets)
        .where(eq(mediaAssets.storageKey, key))
        .limit(1);
      if (assetRow && assetRow.visibility !== 'public') {
        const viewer = req.currentUser;
        const isAllowed =
          viewer &&
          (viewer.id === assetRow.ownerId ||
            viewer.role === 'admin' ||
            viewer.role === 'super_admin' ||
            viewer.role === 'moderator');
        if (!isAllowed) {
          return res.status(403).json({ error: 'This media is awaiting review or unavailable.' });
        }
      }
    } catch {
      return res.status(503).json({ error: 'Unable to verify media visibility right now.' });
    }

    const rangeHeader = typeof req.headers.range === 'string' ? req.headers.range.trim() : undefined;
    if (rangeHeader && !/^bytes=\d*-\d*$/.test(rangeHeader)) {
      return res.status(416).end();
    }

    try {
      const obj = await adapter.getObjectStream(key, rangeHeader);
      if (!obj) {
        return res.status(404).json({ error: 'Media not found' });
      }

      res.setHeader('Content-Type', obj.contentType);
      res.setHeader('Accept-Ranges', 'bytes');
      if (obj.etag) res.setHeader('ETag', obj.etag);
      res.setHeader('Last-Modified', obj.lastModified);
      res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
      res.setHeader('X-Content-Type-Options', 'nosniff');
      if (obj.contentLength > 0) {
        res.setHeader('Content-Length', obj.contentLength);
      }
      if (obj.contentRange) {
        res.status(206);
        res.setHeader('Content-Range', obj.contentRange);
      } else {
        res.status(200);
      }

      obj.stream.on('error', () => {
        if (!res.headersSent) res.status(500).end();
        else res.destroy();
      });
      res.on('close', () => obj.stream.destroy());
      return obj.stream.pipe(res);
    } catch (err) {
      console.error('Media stream error:', err);
      if (!res.headersSent) {
        return res.status(500).json({ error: 'Failed to load media. Please try again.' });
      }
    }
  });
}
