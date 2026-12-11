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
import { createR2PresignedUpload, getStorageAdapter, isR2Configured } from './storage.ts';
import { requireAuth, type AuthRequest } from './auth.ts';

export const UPLOADS_DIR = process.env.VERCEL
  ? path.join(os.tmpdir(), 'jabutefy-uploads')
  : path.resolve(process.cwd(), 'uploads');
if (!fs.existsSync(UPLOADS_DIR)) {
  fs.mkdirSync(UPLOADS_DIR, { recursive: true });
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

function resolveSafeMime(file: Express.Multer.File): string | null {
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
  // Safe extension fallback for mobile browsers sending empty or application/octet-stream MIME
  if (!rawMime || rawMime === 'application/octet-stream' || rawMime === 'binary/octet-stream') {
    if (ext && EXT_TO_MIME[ext]) {
      return EXT_TO_MIME[ext];
    }
  }
  return null;
}

const storage = multer.diskStorage({
  destination: (_req, _file, cb) => {
    cb(null, UPLOADS_DIR);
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

export function registerMediaRoutes(app: Express) {
  app.get('/api/media/status', requireAuth, (_req: AuthRequest, res: Response) => {
    const adapter = getStorageAdapter(UPLOADS_DIR);
    res.json({
      provider: adapter.provider === 'r2' ? 'cloudflare_r2' : 'local_vault',
      r2Configured: isR2Configured(),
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
    const schema = z.object({
      filename: z.string().min(1).max(260),
      mimeType: z.string().max(120).optional().default(''),
      sizeBytes: z.number().int().positive().max(MAX_UPLOAD_BYTES),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: 'Invalid upload metadata or file exceeds 150MB limit' });
    }

    if (!isR2Configured()) {
      return res.json({ mode: 'direct' });
    }

    const fakeFile = {
      originalname: parsed.data.filename,
      mimetype: parsed.data.mimeType,
    } as Express.Multer.File;
    const resolvedMime = resolveSafeMime(fakeFile);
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
        return res.json({ mode: 'direct' });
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
      return res.status(500).json({ error: 'Failed to prepare direct upload' });
    }
  });

  app.post('/api/media/complete', requireAuth, async (req: AuthRequest, res: Response) => {
    if (!req.currentUser) {
      return res.status(401).json({ error: 'Authentication required' });
    }
    const schema = z.object({
      objectKey: z.string().min(3).max(400),
      publicUrl: z.string().min(1).max(1000),
      mimeType: z.string().min(1).max(120),
      sizeBytes: z.number().int().positive().max(MAX_UPLOAD_BYTES),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: 'Invalid upload completion payload' });
    }
    if (!parsed.data.objectKey.startsWith(`${req.currentUser.id}/`)) {
      return res.status(403).json({ error: 'Invalid object key prefix' });
    }

    const ext = path.extname(parsed.data.objectKey).toLowerCase();
    const isVideoExt = ['.mp4', '.webm', '.mov', '.m4v', '.3gp', '.3g2', '.ogv', '.mkv'].includes(ext);
    const isImageExt = ['.jpg', '.jpeg', '.png', '.webp', '.gif', '.avif', '.heic', '.heif'].includes(ext);
    const kind =
      parsed.data.mimeType.startsWith('video/') || isVideoExt
        ? 'video'
        : parsed.data.mimeType.startsWith('image/') || isImageExt
          ? 'image'
          : 'file';

    try {
      const [asset] = await db
        .insert(mediaAssets)
        .values({
          ownerId: req.currentUser.id,
          kind,
          storageProvider: 'r2',
          storageKey: parsed.data.objectKey,
          url: parsed.data.publicUrl,
          thumbnailUrl: kind === 'image' ? parsed.data.publicUrl : '',
          mimeType: parsed.data.mimeType,
          sizeBytes: parsed.data.sizeBytes,
          processingStatus: 'ready',
          visibility: 'public',
        })
        .returning();

      return res.status(201).json({
        id: asset.id,
        kind: asset.kind,
        url: asset.url,
        thumbnailUrl: asset.thumbnailUrl,
        mimeType: asset.mimeType,
        sizeBytes: asset.sizeBytes,
        storageProvider: asset.storageProvider,
        processingStatus: asset.processingStatus,
      });
    } catch (err) {
      console.error('Complete upload DB error:', err);
      return res.status(500).json({ error: 'Failed to finalize uploaded media' });
    }
  });

  app.post('/api/media/upload', requireAuth, (req: AuthRequest, res: Response) => {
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
      const resolvedMime = resolveSafeMime(file) || file.mimetype || 'application/octet-stream';
      const ext = path.extname(file.filename || '').toLowerCase();
      const isVideoExt = ['.mp4', '.webm', '.mov', '.m4v', '.3gp', '.3g2', '.ogv', '.mkv'].includes(
        ext
      );
      const isImageExt = ['.jpg', '.jpeg', '.png', '.webp', '.gif', '.avif', '.heic', '.heif'].includes(
        ext
      );
      const kind =
        resolvedMime.startsWith('video/') || isVideoExt
          ? 'video'
          : resolvedMime.startsWith('image/') || isImageExt
            ? 'image'
            : 'file';

      const adapter = getStorageAdapter(UPLOADS_DIR);
      const objectKey =
        adapter.provider === 'r2' ? `${req.currentUser.id}/${file.filename}` : file.filename;

      let storageProvider: string = adapter.provider;
      let storageKey = objectKey;
      let url = adapter.getPublicUrl(objectKey);

      try {
        const uploaded = await adapter.upload({
          key: objectKey,
          filePath: file.path,
          contentType: resolvedMime,
        });
        storageProvider = uploaded.provider;
        storageKey = uploaded.key;
        url = uploaded.url;
      } catch (uploadErr) {
        console.error('Storage upload failed:', uploadErr);
        await fs.promises.unlink(file.path).catch(() => {});
        return res.status(500).json({ error: 'Failed to upload media to storage' });
      }

      try {
        const [asset] = await db
          .insert(mediaAssets)
          .values({
            ownerId: req.currentUser.id,
            kind,
            storageProvider,
            storageKey,
            url,
            thumbnailUrl: kind === 'image' ? url : '',
            mimeType: resolvedMime,
            sizeBytes: file.size,
            processingStatus: 'ready',
            visibility: 'public',
          })
          .returning();

        return res.status(201).json({
          id: asset.id,
          kind: asset.kind,
          url: asset.url,
          mimeType: asset.mimeType,
          sizeBytes: asset.sizeBytes,
          storageProvider: asset.storageProvider,
        });
      } catch (dbErr) {
        console.error('Failed to persist media metadata:', dbErr);
        return res.status(500).json({ error: 'Failed to save media record' });
      }
    });
  });

  // Fast in-memory metadata LRU cache to skip repeated stat() & DB lookups on every byte-range chunk
  interface CachedMediaMeta {
    size: number;
    mtimeMs: number;
    etag: string;
    lastModified: string;
    contentType: string;
    cachedAt: number;
  }
  const mediaMetaCache = new Map<string, CachedMediaMeta>();
  const META_CACHE_MAX = 500;
  const META_CACHE_TTL_MS = 10 * 60_000;

  async function resolveMediaMeta(key: string, resolvedPath: string): Promise<CachedMediaMeta | null> {
    const existing = mediaMetaCache.get(key);
    if (existing && Date.now() - existing.cachedAt < META_CACHE_TTL_MS) {
      return existing;
    }
    let stat: fs.Stats;
    try {
      stat = await fs.promises.stat(resolvedPath);
    } catch {
      mediaMetaCache.delete(key);
      return null;
    }

    const ext = path.extname(key).toLowerCase();
    let contentType = EXT_TO_MIME[ext] || '';
    if (!contentType) {
      try {
        const rows = await db
          .select({ mimeType: mediaAssets.mimeType })
          .from(mediaAssets)
          .where(eq(mediaAssets.storageKey, key))
          .limit(1);
        contentType = rows[0]?.mimeType || 'application/octet-stream';
      } catch {
        contentType = 'application/octet-stream';
      }
    }

    const meta: CachedMediaMeta = {
      size: stat.size,
      mtimeMs: stat.mtimeMs,
      etag: `"${stat.size.toString(16)}-${Math.floor(stat.mtimeMs).toString(16)}"`,
      lastModified: stat.mtime.toUTCString(),
      contentType,
      cachedAt: Date.now(),
    };

    if (mediaMetaCache.size >= META_CACHE_MAX) {
      const oldestKey = mediaMetaCache.keys().next().value;
      if (oldestKey) mediaMetaCache.delete(oldestKey);
    }
    mediaMetaCache.set(key, meta);
    return meta;
  }

  // HEAD support for instant browser cache validation & duration probing
  app.head('/api/media/file/:key', async (req, res: Response) => {
    const key = req.params.key;
    if (!key || !/^[a-zA-Z0-9._-]+$/.test(key)) return res.status(400).end();
    const resolvedPath = path.resolve(UPLOADS_DIR, key);
    if (!resolvedPath.startsWith(UPLOADS_DIR + path.sep)) return res.status(403).end();
    const meta = await resolveMediaMeta(key, resolvedPath);
    if (!meta) return res.status(404).end();

    res.setHeader('Content-Type', meta.contentType);
    res.setHeader('Content-Length', meta.size);
    res.setHeader('Accept-Ranges', 'bytes');
    res.setHeader('ETag', meta.etag);
    res.setHeader('Last-Modified', meta.lastModified);
    res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    return res.status(200).end();
  });

  // Explicit HTTP 206 Partial Content Range streaming with ETag/304 & fast-start chunking
  app.get('/api/media/file/:key', async (req, res: Response) => {
    const key = req.params.key;
    if (!key || !/^[a-zA-Z0-9._-]+$/.test(key)) {
      return res.status(400).json({ error: 'Invalid media key' });
    }
    const resolvedPath = path.resolve(UPLOADS_DIR, key);
    if (!resolvedPath.startsWith(UPLOADS_DIR + path.sep)) {
      return res.status(403).json({ error: 'Forbidden media path' });
    }

    const meta = await resolveMediaMeta(key, resolvedPath);
    if (!meta) {
      return res.status(404).json({ error: 'Media not found' });
    }

    const totalSize = meta.size;
    res.setHeader('Content-Type', meta.contentType);
    res.setHeader('Accept-Ranges', 'bytes');
    res.setHeader('ETag', meta.etag);
    res.setHeader('Last-Modified', meta.lastModified);
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');

    const rangeHeader = req.headers.range;
    if (!rangeHeader && req.headers['if-none-match'] === meta.etag) {
      return res.status(304).end();
    }

    if (rangeHeader && totalSize > 0) {
      const match = /^bytes=(\d*)-(\d*)$/.exec(rangeHeader.trim());
      if (!match) {
        res.status(416).setHeader('Content-Range', `bytes */${totalSize}`);
        return res.end();
      }
      const start = match[1] ? parseInt(match[1], 10) : 0;
      // Fast-start 1.5MB initial chunk (instant frame 1), 2.5MB steady chunks after
      const defaultChunk = start === 0 ? 1.5 * 1024 * 1024 : 2.5 * 1024 * 1024;
      const end = match[2]
        ? Math.min(parseInt(match[2], 10), totalSize - 1)
        : Math.min(start + Math.floor(defaultChunk) - 1, totalSize - 1);

      if (Number.isNaN(start) || Number.isNaN(end) || start > end || start >= totalSize) {
        res.status(416).setHeader('Content-Range', `bytes */${totalSize}`);
        return res.end();
      }

      const chunkSize = end - start + 1;
      res.status(206);
      res.setHeader('Content-Range', `bytes ${start}-${end}/${totalSize}`);
      res.setHeader('Content-Length', chunkSize);

      const stream = fs.createReadStream(resolvedPath, {
        start,
        end,
        highWaterMark: 256 * 1024,
      });
      stream.on('error', () => {
        if (!res.headersSent) res.status(500).end();
        else res.destroy();
      });
      res.on('close', () => stream.destroy());
      return stream.pipe(res);
    }

    res.status(200);
    res.setHeader('Content-Length', totalSize);
    const stream = fs.createReadStream(resolvedPath, { highWaterMark: 256 * 1024 });
    stream.on('error', () => {
      if (!res.headersSent) res.status(500).end();
      else res.destroy();
    });
    res.on('close', () => stream.destroy());
    return stream.pipe(res);
  });
}
