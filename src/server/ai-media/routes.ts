import fs from 'fs';
import multer from 'multer';
import type { Express, Response } from 'express';
import { and, desc, eq, inArray, sql } from 'drizzle-orm';
import { z } from 'zod';
import { db } from '../../db/index.ts';
import { aiMediaScans, mediaAssets, postMedia, posts, users } from '../../db/schema.ts';
import { requireAuth, requirePermission, type AuthRequest } from '../auth.ts';
import { writeAuditLog } from '../helpers.ts';
import { isClassificationEngineReady } from '../smart-studio/geminiClient.ts';
import { assertPublicHttpUrl } from '../linkPreview.ts';
import { deleteStoredObject } from '../storage.ts';
import { broadcastAll, broadcastToAdmins, broadcastToUser } from '../ws.ts';
import {
  getAiMediaSettings,
  isExternalProviderConfigured,
  saveAiMediaSettings,
} from './config.ts';
import {
  runCoreMediaDetection,
  sanitizeKeyframes,
  sanitizePreviewDataUrl,
} from './scanner.ts';
import type { KeyframeInput } from './types.ts';

const testUpload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 15 * 1024 * 1024 },
});

const settingsPatchSchema = z.object({
  enabled: z.boolean().optional(),
  borderlineThreshold: z.number().int().min(10).max(95).optional(),
  autoRejectThreshold: z.number().int().min(20).max(100).optional(),
  inspectMetadataC2pa: z.boolean().optional(),
  inspectVisualModel: z.boolean().optional(),
  externalProvider: z.enum(['none', 'sightengine', 'hive']).optional(),
});

export function registerAiMediaRoutes(app: Express) {
  // ---------------------------------------------------------------------------
  // User Appeal endpoint when their upload was auto-rejected
  // ---------------------------------------------------------------------------
  app.post('/api/media/appeals', requireAuth, async (req: AuthRequest, res: Response) => {
    const me = req.currentUser!;
    const schema = z.object({
      scanId: z.number().int().positive(),
      note: z.string().max(600).optional().default(''),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: 'Invalid appeal request' });
    }

    try {
      const [scan] = await db
        .select()
        .from(aiMediaScans)
        .where(eq(aiMediaScans.id, parsed.data.scanId))
        .limit(1);

      if (!scan || scan.uploaderId !== me.id) {
        return res.status(404).json({ error: 'Scan record not found' });
      }
      if (scan.reviewStatus === 'appealed') {
        return res.json({ success: true, status: 'appealed' });
      }
      if (scan.reviewStatus !== 'auto_rejected' && scan.reviewStatus !== 'pending_review') {
        return res.status(400).json({ error: 'This upload cannot be appealed.' });
      }

      await db
        .update(aiMediaScans)
        .set({
          reviewStatus: 'appealed',
          appealNote: parsed.data.note.trim(),
          appealedAt: new Date(),
        })
        .where(eq(aiMediaScans.id, scan.id));

      broadcastToAdmins('admin:ai_media_appealed', {
        scanId: scan.id,
        uploaderId: me.id,
        uploaderUsername: me.username,
        mediaKind: scan.mediaKind,
        confidence: scan.confidence,
        appealNote: parsed.data.note.trim(),
      });

      return res.json({
        success: true,
        status: 'appealed',
        message: 'Your appeal has been sent to moderators for review.',
      });
    } catch {
      return res.status(500).json({ error: 'Failed to submit appeal' });
    }
  });

  // ---------------------------------------------------------------------------
  // Admin Settings
  // ---------------------------------------------------------------------------
  app.get(
    '/api/admin/ai-media/settings',
    requireAuth,
    requirePermission('moderation.manage'),
    async (_req: AuthRequest, res: Response) => {
      try {
        const settings = await getAiMediaSettings();
        return res.json({
          settings,
          providers: {
            metadataReady: true,
            visualModelReady: isClassificationEngineReady(),
            sightengineReady: isExternalProviderConfigured('sightengine'),
            hiveReady: isExternalProviderConfigured('hive'),
          },
        });
      } catch {
        return res.status(500).json({ error: 'Failed to load AI media settings' });
      }
    }
  );

  app.patch(
    '/api/admin/ai-media/settings',
    requireAuth,
    requirePermission('filters.manage'),
    async (req: AuthRequest, res: Response) => {
      const admin = req.currentUser!;
      const parsed = settingsPatchSchema.safeParse(req.body);
      if (!parsed.success) {
        return res.status(400).json({ error: 'Invalid AI media settings payload' });
      }
      try {
        const updated = await saveAiMediaSettings(parsed.data);
        await writeAuditLog({
          adminId: admin.id,
          action: 'ai_media_settings_updated',
          targetType: 'system',
          metadata: parsed.data,
        });
        return res.json({ settings: updated });
      } catch {
        return res.status(500).json({ error: 'Failed to update AI media settings' });
      }
    }
  );

  // ---------------------------------------------------------------------------
  // Admin Scans & Review Queue
  // ---------------------------------------------------------------------------
  app.get(
    '/api/admin/ai-media/scans',
    requireAuth,
    requirePermission('moderation.manage'),
    async (req: AuthRequest, res: Response) => {
      try {
        const statusFilter = String(req.query.reviewStatus || 'all');
        const mediaKind = String(req.query.mediaKind || 'all');
        const limit = Math.min(100, Math.max(1, Number(req.query.limit) || 50));

        const conditions = [];
        if (
          statusFilter !== 'all' &&
          ['auto_approved', 'pending_review', 'auto_rejected', 'appealed', 'approved', 'rejected'].includes(
            statusFilter
          )
        ) {
          conditions.push(eq(aiMediaScans.reviewStatus, statusFilter));
        }
        if (mediaKind === 'image' || mediaKind === 'video') {
          conditions.push(eq(aiMediaScans.mediaKind, mediaKind));
        }

        const rows = await db
          .select()
          .from(aiMediaScans)
          .where(conditions.length > 0 ? and(...conditions) : undefined)
          .orderBy(desc(aiMediaScans.createdAt))
          .limit(limit);

        const countRows = await db
          .select({
            status: aiMediaScans.reviewStatus,
            count: sql<number>`count(*)::int`,
          })
          .from(aiMediaScans)
          .groupBy(aiMediaScans.reviewStatus);

        const counts: Record<string, number> = {
          total: 0,
          auto_approved: 0,
          pending_review: 0,
          auto_rejected: 0,
          appealed: 0,
          approved: 0,
          rejected: 0,
        };
        for (const r of countRows) {
          counts[r.status] = r.count;
          counts.total += r.count;
        }

        const uploaderIds = Array.from(
          new Set(rows.map((r) => r.uploaderId).filter((id): id is number => Boolean(id)))
        );
        const assetIds = Array.from(
          new Set(rows.map((r) => r.mediaAssetId).filter((id): id is number => Boolean(id)))
        );

        const [userRows, assetRows] = await Promise.all([
          uploaderIds.length > 0
            ? db
                .select({
                  id: users.id,
                  username: users.username,
                  firstName: users.firstName,
                  lastName: users.lastName,
                })
                .from(users)
                .where(inArray(users.id, uploaderIds))
            : Promise.resolve([]),
          assetIds.length > 0
            ? db
                .select({
                  id: mediaAssets.id,
                  url: mediaAssets.url,
                  thumbnailUrl: mediaAssets.thumbnailUrl,
                  visibility: mediaAssets.visibility,
                })
                .from(mediaAssets)
                .where(inArray(mediaAssets.id, assetIds))
            : Promise.resolve([]),
        ]);

        const userMap = new Map(userRows.map((u) => [u.id, u]));
        const assetMap = new Map(assetRows.map((a) => [a.id, a]));

        const scans = rows.map((r) => {
          const u = r.uploaderId ? userMap.get(r.uploaderId) : null;
          const a = r.mediaAssetId ? assetMap.get(r.mediaAssetId) : null;
          let signals: unknown[] = [];
          let metadata: Record<string, unknown> = {};
          try {
            signals = JSON.parse(r.signalsJson || '[]');
          } catch {}
          try {
            metadata = JSON.parse(r.metadataJson || '{}');
          } catch {}
          return {
            id: r.id,
            mediaAssetId: r.mediaAssetId,
            mediaKind: r.mediaKind,
            source: r.source,
            verdict: r.verdict,
            confidence: r.confidence,
            provider: r.provider,
            signals,
            metadata,
            summary: r.summary,
            previewDataUrl: r.previewDataUrl,
            assetUrl: !r.r2Deleted && a ? a.url : '',
            assetThumbnailUrl: !r.r2Deleted && a ? a.thumbnailUrl : '',
            framesAnalyzed: r.framesAnalyzed,
            reviewStatus: r.reviewStatus,
            appealNote: r.appealNote,
            appealedAt: r.appealedAt ? r.appealedAt.toISOString() : null,
            reviewNote: r.reviewNote,
            reviewedAt: r.reviewedAt ? r.reviewedAt.toISOString() : null,
            r2Deleted: r.r2Deleted,
            uploaderUsername: u?.username || 'system',
            uploaderName: u ? `${u.firstName} ${u.lastName}`.trim() || u.username : 'Admin Manual',
            createdAt: r.createdAt.toISOString(),
          };
        });

        return res.json({ scans, counts });
      } catch (err) {
        console.error('Failed to load AI media scans:', err);
        return res.status(500).json({ error: 'Failed to load AI media scans' });
      }
    }
  );

  // ---------------------------------------------------------------------------
  // Admin Review Decision (Approve or Reject)
  // ---------------------------------------------------------------------------
  app.post(
    '/api/admin/ai-media/scans/:id/review',
    requireAuth,
    requirePermission('moderation.manage'),
    async (req: AuthRequest, res: Response) => {
      const admin = req.currentUser!;
      const scanId = Number(req.params.id);
      if (!Number.isInteger(scanId) || scanId <= 0) {
        return res.status(400).json({ error: 'Invalid scan ID' });
      }
      const schema = z.object({
        action: z.enum(['approve', 'reject']),
        note: z.string().max(400).optional().default(''),
      });
      const parsed = schema.safeParse(req.body);
      if (!parsed.success) {
        return res.status(400).json({ error: 'Invalid review action' });
      }

      try {
        const [scan] = await db
          .select()
          .from(aiMediaScans)
          .where(eq(aiMediaScans.id, scanId))
          .limit(1);
        if (!scan) {
          return res.status(404).json({ error: 'Scan record not found' });
        }

        const nextReviewStatus = parsed.data.action === 'approve' ? 'approved' : 'rejected';
        let r2Deleted = scan.r2Deleted;

        if (scan.mediaAssetId) {
          const [asset] = await db
            .select()
            .from(mediaAssets)
            .where(eq(mediaAssets.id, scan.mediaAssetId))
            .limit(1);

          if (asset) {
            if (parsed.data.action === 'approve' && !scan.r2Deleted) {
              await db
                .update(mediaAssets)
                .set({
                  processingStatus: 'ready',
                  visibility: 'public',
                })
                .where(eq(mediaAssets.id, asset.id));

              // Also release any linked posts that were held in 'flagged' state
              const linkedMedia = await db
                .select({ postId: postMedia.postId })
                .from(postMedia)
                .where(eq(postMedia.mediaId, asset.id));
              const postIds = Array.from(new Set(linkedMedia.map((m) => m.postId)));
              if (postIds.length > 0) {
                await db
                  .update(posts)
                  .set({
                    moderationStatus: 'approved',
                    moderationReason: '',
                    updatedAt: new Date(),
                  })
                  .where(and(inArray(posts.id, postIds), eq(posts.moderationStatus, 'flagged')));
              }
            } else if (parsed.data.action === 'reject') {
              if (!scan.r2Deleted && asset.storageKey) {
                await deleteStoredObject('r2', asset.storageKey).catch(() => {});
                r2Deleted = true;
              }
              await db
                .update(mediaAssets)
                .set({
                  processingStatus: 'rejected',
                  visibility: 'rejected',
                })
                .where(eq(mediaAssets.id, asset.id));

              const linkedMedia = await db
                .select({ postId: postMedia.postId })
                .from(postMedia)
                .where(eq(postMedia.mediaId, asset.id));
              const postIds = Array.from(new Set(linkedMedia.map((m) => m.postId)));
              if (postIds.length > 0) {
                await db
                  .update(posts)
                  .set({
                    moderationStatus: 'hidden',
                    moderationReason: parsed.data.note.trim() || 'Rejected by AI media review',
                    updatedAt: new Date(),
                  })
                  .where(inArray(posts.id, postIds));
              }
            }
          }
        }

        await db
          .update(aiMediaScans)
          .set({
            reviewStatus: nextReviewStatus,
            reviewedById: admin.id,
            reviewNote: parsed.data.note.trim(),
            reviewedAt: new Date(),
            r2Deleted,
          })
          .where(eq(aiMediaScans.id, scanId));

        await writeAuditLog({
          adminId: admin.id,
          action: `ai_media_manual_${parsed.data.action}`,
          targetType: 'media',
          targetId: scan.mediaAssetId ?? scan.id,
          metadata: { scanId, note: parsed.data.note.trim(), r2Deleted },
        });

        if (scan.uploaderId) {
          broadcastToUser(scan.uploaderId, 'media:ai_review_updated', {
            scanId,
            mediaAssetId: scan.mediaAssetId,
            status: nextReviewStatus,
            note: parsed.data.note.trim(),
          });
        }
        broadcastAll('admin:ai_media_reviewed', { scanId, status: nextReviewStatus });

        return res.json({ success: true, reviewStatus: nextReviewStatus, r2Deleted });
      } catch (err) {
        console.error('Review AI media failed:', err);
        return res.status(500).json({ error: 'Failed to update review decision' });
      }
    }
  );

  // ---------------------------------------------------------------------------
  // Admin Manual Scanner (file upload, URL, or client-extracted video keyframes)
  // ---------------------------------------------------------------------------
  app.post(
    '/api/admin/ai-media/test-scan',
    requireAuth,
    requirePermission('moderation.manage'),
    testUpload.single('file'),
    async (req: AuthRequest, res: Response) => {
      const admin = req.currentUser!;
      try {
        const settings = await getAiMediaSettings();
        const file = req.file;
        let mediaKind: 'image' | 'video' =
          req.body?.mediaKind === 'video' ? 'video' : 'image';
        let mimeType = file?.mimetype || String(req.body?.mimeType || 'image/jpeg');
        let headerBuffer: Buffer | null = file?.buffer
          ? file.buffer.subarray(0, Math.min(file.buffer.length, 262_144))
          : null;

        let keyframes: KeyframeInput[] = [];
        if (typeof req.body?.keyframesJson === 'string' && req.body.keyframesJson.trim()) {
          try {
            keyframes = sanitizeKeyframes(JSON.parse(req.body.keyframesJson), 4);
          } catch {}
        } else if (req.body?.keyframes) {
          keyframes = sanitizeKeyframes(req.body.keyframes, 4);
        }

        const mediaUrl =
          typeof req.body?.mediaUrl === 'string' ? req.body.mediaUrl.trim() : '';
        if (file) {
          if (file.mimetype.startsWith('video/')) mediaKind = 'video';
          else if (file.mimetype.startsWith('image/')) {
            mediaKind = 'image';
            if (keyframes.length === 0 && file.buffer.length <= 4 * 1024 * 1024) {
              keyframes = [
                {
                  mimeType:
                    file.mimetype === 'image/jpg' ? 'image/jpeg' : file.mimetype,
                  data: file.buffer.toString('base64'),
                },
              ];
            }
          }
        } else if (mediaUrl && mediaUrl.startsWith('https://')) {
          try {
            const safeUrl = await assertPublicHttpUrl(mediaUrl);
            const resp = await fetch(safeUrl.toString(), {
              method: 'GET',
              redirect: 'manual',
              signal: AbortSignal.timeout(6000),
            });
            if (resp.ok && resp.status < 300) {
              const ct = (resp.headers.get('content-type') || '').split(';')[0].trim().toLowerCase();
              const MAX_SCAN_BYTES = 15 * 1024 * 1024;
              const declaredLen = Number(resp.headers.get('content-length') || 0);
              if (
                (ct.startsWith('image/') || ct.startsWith('video/')) &&
                declaredLen <= MAX_SCAN_BYTES &&
                resp.body
              ) {
                const reader = resp.body.getReader();
                const chunks: Uint8Array[] = [];
                let total = 0;
                while (total <= MAX_SCAN_BYTES) {
                  const { value, done } = await reader.read();
                  if (done || !value) break;
                  total += value.byteLength;
                  if (total > MAX_SCAN_BYTES) {
                    await reader.cancel().catch(() => {});
                    throw new Error('Remote media exceeds 15MB scan limit');
                  }
                  chunks.push(value);
                }
                mimeType = ct;
                mediaKind = ct.startsWith('video/') ? 'video' : 'image';
                const full = Buffer.concat(chunks);
                headerBuffer = full.subarray(0, Math.min(full.length, 262_144));
                if (mediaKind === 'image' && keyframes.length === 0 && full.length <= 4 * 1024 * 1024) {
                  keyframes = [
                    {
                      mimeType: ct === 'image/jpg' ? 'image/jpeg' : ct,
                      data: full.toString('base64'),
                    },
                  ];
                }
              }
            }
          } catch {
            // Fall through to report whatever metadata we have
          }
        }

        if (!headerBuffer && keyframes.length === 0) {
          return res.status(400).json({
            error: 'Provide an image/video file, reachable HTTPS URL, or video keyframes to scan.',
          });
        }

        const detection = await runCoreMediaDetection({
          mediaKind,
          mimeType,
          headerBuffer,
          keyframes,
          mediaUrl: mediaUrl || undefined,
          settings,
        });

        const previewDataUrl = sanitizePreviewDataUrl(req.body?.previewDataUrl || '');

        const [saved] = await db
          .insert(aiMediaScans)
          .values({
            uploaderId: admin.id,
            mediaKind,
            source: 'admin_manual',
            verdict: detection.verdict,
            confidence: detection.confidence,
            provider: detection.provider,
            signalsJson: JSON.stringify(detection.signals),
            metadataJson: JSON.stringify(detection.metadataSummary),
            summary: detection.summary,
            previewDataUrl,
            framesAnalyzed: detection.framesAnalyzed,
            reviewStatus: 'auto_approved',
            r2Deleted: false,
          })
          .returning();

        return res.json({
          scanId: saved?.id ?? null,
          mediaKind,
          ...detection,
        });
      } catch (err: any) {
        return res.status(500).json({
          error: err?.message || 'Manual scan could not be completed.',
        });
      } finally {
        if (req.file?.path) {
          await fs.promises.unlink(req.file.path).catch(() => {});
        }
      }
    }
  );
}

