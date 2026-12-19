import type { Express, Response } from 'express';
import { z } from 'zod';
import { requireAuth, requirePermission, type AuthRequest } from '../auth.ts';
import { writeAuditLog } from '../helpers.ts';
import { scanRecentPostsBatch, runDryRunContentScan } from './analyzer.ts';
import {
  DEFAULT_RANKING_WEIGHTS,
  getSavedRankingWeights,
  getSmartStudioSettings,
  invalidateSmartStudioCache,
  saveRankingWeights,
  saveSmartStudioSettings,
} from './config.ts';
import { isClassificationEngineReady } from './geminiClient.ts';
import {
  collectPlatformMetricsSummary,
  generateSmartWeightAdvice,
  getLatestAdvisorHistory,
  previewRankingWithCandidateWeights,
} from './rankingAdapter.ts';
import { getVectorIndexStats, indexRecentPostsVectorsBatch } from './vectorStore.ts';

const switchSchema = z.object({
  masterEnabled: z.boolean().optional(),
  autoDetectionEnabled: z.boolean().optional(),
  rankingEnrichmentEnabled: z.boolean().optional(),
  vectorSearchEnabled: z.boolean().optional(),
  customWeightsEnabled: z.boolean().optional(),
});

const categoryPolicySchema = z.object({
  enabled: z.boolean(),
  defaultAction: z.enum(['flag_for_review', 'auto_hide']),
});

const safetyPolicySchema = z.object({
  sensitivityPreset: z.enum(['lenient', 'balanced', 'strict', 'custom']),
  confidenceThreshold: z.number().min(0.35).max(0.95).optional(),
  autoHideConfidence: z.number().min(0.5).max(0.99).optional(),
  scanImagesAndThumbnails: z.boolean(),
  categories: z.object({
    hate_harassment: categoryPolicySchema,
    explicit_violent: categoryPolicySchema,
    scam_phishing_spam: categoryPolicySchema,
    custom_rules: categoryPolicySchema,
  }),
});

export function registerSmartStudioRoutes(app: Express) {
  app.get(
    '/api/admin/studio/state',
    requireAuth,
    requirePermission('filters.manage'),
    async (_req: AuthRequest, res: Response) => {
      try {
        const [settings, weights, advisorHistory, metricsSummary, vectorStats] = await Promise.all([
          getSmartStudioSettings(),
          getSavedRankingWeights(),
          getLatestAdvisorHistory(),
          collectPlatformMetricsSummary(),
          getVectorIndexStats(),
        ]);
        return res.json({
          engineAvailable: isClassificationEngineReady(),
          settings,
          weights,
          defaultWeights: DEFAULT_RANKING_WEIGHTS,
          advisorHistory,
          metricsSummary,
          vectorStats: {
            indexedPosts: vectorStats.indexedPosts,
            totalPosts: vectorStats.totalPosts,
          },
        });
      } catch {
        return res.status(500).json({ error: 'Failed to load studio configuration' });
      }
    }
  );

  app.patch(
    '/api/admin/studio/switches',
    requireAuth,
    requirePermission('filters.manage'),
    async (req: AuthRequest, res: Response) => {
      const admin = req.currentUser!;
      const parsed = switchSchema.safeParse(req.body);
      if (!parsed.success) {
        return res.status(400).json({ error: 'Invalid switch payload' });
      }
      try {
        const updated = await saveSmartStudioSettings(parsed.data);
        await writeAuditLog({
          adminId: admin.id,
          action: 'smart_studio_switches_updated',
          targetType: 'system',
          metadata: parsed.data,
        });
        return res.json({ settings: updated });
      } catch {
        return res.status(500).json({ error: 'Failed to update studio switches' });
      }
    }
  );

  app.patch(
    '/api/admin/studio/safety-policy',
    requireAuth,
    requirePermission('filters.manage'),
    async (req: AuthRequest, res: Response) => {
      const admin = req.currentUser!;
      const parsed = safetyPolicySchema.safeParse(req.body);
      if (!parsed.success) {
        return res.status(400).json({ error: 'Invalid safety policy settings' });
      }
      try {
        const updated = await saveSmartStudioSettings(parsed.data);
        await writeAuditLog({
          adminId: admin.id,
          action: 'smart_studio_policy_updated',
          targetType: 'system',
          metadata: {
            preset: updated.sensitivityPreset,
            confidenceThreshold: updated.confidenceThreshold,
            scanImagesAndThumbnails: updated.scanImagesAndThumbnails,
          },
        });
        return res.json({ settings: updated });
      } catch {
        return res.status(500).json({ error: 'Failed to save safety policy' });
      }
    }
  );

  app.post(
    '/api/admin/studio/test-scan',
    requireAuth,
    requirePermission('filters.manage'),
    async (req: AuthRequest, res: Response) => {
      const schema = z.object({
        targetType: z.enum(['post', 'video', 'reel']).default('post'),
        content: z.string().max(3000).default(''),
        linkUrl: z.string().max(500).optional(),
        imageUrl: z.string().max(1000).optional(),
      });
      const parsed = schema.safeParse(req.body);
      if (!parsed.success) {
        return res.status(400).json({ error: 'Invalid test scan input' });
      }
      if (!parsed.data.content.trim() && !parsed.data.linkUrl?.trim() && !parsed.data.imageUrl?.trim()) {
        return res.status(400).json({ error: 'Enter sample text, link, or image URL to test' });
      }
      try {
        const outcome = await runDryRunContentScan(parsed.data);
        return res.json({ outcome });
      } catch (err: any) {
        return res.status(500).json({
          error: err?.message || 'Test scan could not be completed',
        });
      }
    }
  );

  app.post(
    '/api/admin/studio/batch-scan',
    requireAuth,
    requirePermission('moderation.manage'),
    async (req: AuthRequest, res: Response) => {
      const admin = req.currentUser!;
      const schema = z.object({
        limit: z.number().int().min(1).max(20).default(10),
        onlyUnscanned: z.boolean().default(true),
      });
      const parsed = schema.safeParse(req.body || {});
      if (!parsed.success) {
        return res.status(400).json({ error: 'Invalid batch scan options' });
      }
      try {
        const result = await scanRecentPostsBatch({
          adminId: admin.id,
          limit: parsed.data.limit,
          onlyUnscanned: parsed.data.onlyUnscanned,
        });
        return res.json({ result });
      } catch (err: any) {
        return res.status(400).json({
          error: err?.message || 'Batch scan could not be completed',
        });
      }
    }
  );

  app.post(
    '/api/admin/studio/index-vectors',
    requireAuth,
    requirePermission('settings.manage'),
    async (req: AuthRequest, res: Response) => {
      const admin = req.currentUser!;
      const schema = z.object({
        limit: z.number().int().min(1).max(15).default(10),
      });
      const parsed = schema.safeParse(req.body || {});
      if (!parsed.success) {
        return res.status(400).json({ error: 'Invalid indexing request' });
      }
      try {
        const outcome = await indexRecentPostsVectorsBatch({
          adminId: admin.id,
          limit: parsed.data.limit,
        });
        return res.json({
          indexed: outcome.indexed,
          skipped: outcome.skipped,
          vectorStats: {
            indexedPosts: outcome.stats.indexedPosts,
            totalPosts: outcome.stats.totalPosts,
          },
        });
      } catch (err: any) {
        return res.status(400).json({
          error: err?.message || 'Semantic indexing could not be completed right now',
        });
      }
    }
  );

  app.put(
    '/api/admin/studio/weights',
    requireAuth,
    requirePermission('settings.manage'),
    async (req: AuthRequest, res: Response) => {
      const admin = req.currentUser!;
      const schema = z.object({
        resetToDefaults: z.boolean().optional(),
        weights: z.record(z.string(), z.unknown()).optional(),
      });
      const parsed = schema.safeParse(req.body || {});
      if (!parsed.success) {
        return res.status(400).json({ error: 'Invalid ranking weights payload' });
      }
      try {
        const nextWeights = parsed.data.resetToDefaults
          ? await saveRankingWeights(DEFAULT_RANKING_WEIGHTS)
          : await saveRankingWeights((parsed.data.weights || {}) as any);
        invalidateSmartStudioCache();
        await getSavedRankingWeights();
        await writeAuditLog({
          adminId: admin.id,
          action: parsed.data.resetToDefaults
            ? 'smart_studio_weights_reset'
            : 'smart_studio_weights_saved',
          targetType: 'system',
        });
        return res.json({ weights: nextWeights });
      } catch {
        return res.status(500).json({ error: 'Failed to save ranking weights' });
      }
    }
  );

  app.post(
    '/api/admin/studio/weights/preview',
    requireAuth,
    requirePermission('settings.manage'),
    async (req: AuthRequest, res: Response) => {
      const admin = req.currentUser!;
      const schema = z.object({
        surface: z.enum(['feed', 'trending', 'videos', 'creators']).default('feed'),
        weights: z.record(z.string(), z.unknown()),
      });
      const parsed = schema.safeParse(req.body);
      if (!parsed.success) {
        return res.status(400).json({ error: 'Invalid preview payload' });
      }
      try {
        const items = await previewRankingWithCandidateWeights({
          surface: parsed.data.surface,
          candidateWeights: parsed.data.weights as any,
          viewerId: admin.id,
        });
        return res.json({ items });
      } catch {
        return res.status(500).json({ error: 'Failed to simulate ranking preview' });
      }
    }
  );

  app.post(
    '/api/admin/studio/weights/recommend',
    requireAuth,
    requirePermission('settings.manage'),
    async (req: AuthRequest, res: Response) => {
      const admin = req.currentUser!;
      try {
        const advice = await generateSmartWeightAdvice();
        await writeAuditLog({
          adminId: admin.id,
          action: 'smart_studio_advisor_run',
          targetType: 'system',
          metadata: { suggestionsCount: advice.suggestions.length },
        });
        return res.json({ advisorHistory: advice });
      } catch (err: any) {
        return res.status(500).json({
          error: err?.message || 'Unable to generate ranking suggestions right now',
        });
      }
    }
  );
}
