import { and, desc, eq, inArray, ne, sql } from 'drizzle-orm';
import { db, isDatabaseConfigured } from '../../db/index.ts';
import {
  comments,
  postReactions,
  posts,
  hiddenPosts,
  reports,
  savedPosts,
  videoWatchHistory,
} from '../../db/schema.ts';
import {
  getSmartStudioSettings,
  loadPostEnrichmentMap,
  loadViewerSemanticScores,
} from '../smart-studio/index.ts';
import { RECOMMENDATION_CONFIG } from './config.ts';
import {
  EMPTY_POST_SIGNALS,
  type CreatorCandidate,
  type PostPerformanceSignals,
  type ScoreBreakdown,
  type ViewerInterestProfile,
} from './types.ts';

/** Extract unique lowercase hashtags from post text. */
export function extractHashtags(text: string): string[] {
  const matches = text.match(/#[a-zA-Z0-9_]{2,50}/g) || [];
  return Array.from(new Set(matches.map((t) => t.toLowerCase())));
}

/** Compute weighted reaction count using per-reaction multipliers when breakdown is present. */
export function computeWeightedReactions(
  totalReactions: number,
  reactionCounts?: Record<string, number>
): number {
  if (!reactionCounts || Object.keys(reactionCounts).length === 0) {
    return Math.max(0, totalReactions || 0);
  }
  const multipliers = RECOMMENDATION_CONFIG.signals.reactionTypeMultipliers;
  let weighted = 0;
  let accounted = 0;
  for (const [type, count] of Object.entries(reactionCounts)) {
    const safeCount = Math.max(0, count || 0);
    accounted += safeCount;
    weighted += safeCount * (multipliers[type] ?? 1.0);
  }
  if (totalReactions > accounted) {
    weighted += totalReactions - accounted;
  }
  return weighted;
}

/**
 * Bayesian/Laplace-smoothed engagement rate so a post with 1 view and 1 like
 * cannot outscore a genuinely high-performing post with hundreds of engaged views.
 */
export function computeSmoothedEngagementRate(params: {
  views: number;
  weightedReactions: number;
  comments: number;
  saves: number;
  shares: number;
}): number {
  const cfg = RECOMMENDATION_CONFIG.signals;
  const w = cfg.interactionWeights;
  const weightedInteractions =
    Math.max(0, params.weightedReactions) * w.reaction +
    Math.max(0, params.comments) * w.comment +
    Math.max(0, params.saves) * w.save +
    Math.max(0, params.shares) * w.share;
  const denom = Math.max(0, params.views) + cfg.engagementRateViewPrior;
  return Math.min(cfg.engagementRateCap, weightedInteractions / denom);
}

/** Confidence-smoothed video watch completion in [0, 1]. */
export function computeSmoothedWatchCompletion(
  avgCompletion: number,
  sampleCount: number
): number {
  const safeAvg = Math.min(1, Math.max(0, avgCompletion || 0));
  const safeCount = Math.max(0, sampleCount || 0);
  if (safeCount === 0 || safeAvg === 0) return 0;
  const prior = RECOMMENDATION_CONFIG.signals.watchCompletionSamplePrior;
  return safeAvg * (safeCount / (safeCount + prior));
}

/** Negative quality score from global hides and non-dismissed reports (always <= 0). */
export function computeNegativeQualityPenalty(signals: PostPerformanceSignals): number {
  const cfg = RECOMMENDATION_CONFIG.signals;
  const hidePenalty = Math.min(
    cfg.hidePenaltyCap,
    Math.max(0, signals.hidesCount) * cfg.hidePenaltyPerEvent
  );
  const reportPenalty = Math.min(
    cfg.reportPenaltyCap,
    Math.max(0, signals.reportsCount) * cfg.reportPenaltyPerEvent
  );
  return -(hidePenalty + reportPenalty);
}

/**
 * Deterministic cold-start boost that tapers linearly to 0 as a post ages past
 * `coldStartWindowHours` or crosses `coldStartViewThreshold` views.
 */
export function computeColdStartBoost(
  hoursOld: number,
  views: number,
  maxBoost: number
): number {
  const cfg = RECOMMENDATION_CONFIG.signals;
  if (maxBoost <= 0) return 0;
  if (hoursOld >= cfg.coldStartWindowHours || views >= cfg.coldStartViewThreshold) {
    return 0;
  }
  const ageFactor = Math.max(0, 1 - Math.max(0, hoursOld) / cfg.coldStartWindowHours);
  const viewFactor = Math.max(0, 1 - Math.max(0, views) / cfg.coldStartViewThreshold);
  return maxBoost * ageFactor * viewFactor;
}

/** Hours elapsed since an ISO string or Date, clamped to a positive floor. */
export function computeHoursOld(createdAt: string | Date, nowMs: number, floorHours = 0.1): number {
  const ts = new Date(createdAt).getTime();
  if (!Number.isFinite(ts)) return floorHours;
  return Math.max(floorHours, (nowMs - ts) / 3_600_000);
}

/**
 * Round factor values for clean inspection while preserving ranking precision.
 */
export function roundFactor(value: number): number {
  return Math.round(value * 1000) / 1000;
}

/**
 * Deterministic hash mapping any string seed to a uniform float strictly inside (0, 1).
 * Same seed always produces the exact same sequence (safe for pagination and React renders);
 * different seeds (different users or refreshes) produce independent orders.
 */
export function hashSeedToUnitFloat(seed: string): number {
  let h = 2166136261 >>> 0;
  for (let i = 0; i < seed.length; i++) {
    h ^= seed.charCodeAt(i);
    h = Math.imul(h, 16777619) >>> 0;
  }
  // Murmur3-style avalanche finalizer so adjacent IDs/seeds decorrelate cleanly
  h ^= h >>> 16;
  h = Math.imul(h, 0x85ebca6b) >>> 0;
  h ^= h >>> 13;
  h = Math.imul(h, 0xc2b2ae35) >>> 0;
  h ^= h >>> 16;
  const clamped = (h >>> 0) / 4294967296;
  return Math.min(1 - 1e-7, Math.max(1e-7, clamped));
}

/**
 * Efraimidis-Spirakis weighted sampling order (in log space) driven by `sessionSeed`.
 * Stronger / higher-interest items still win proportionally more often, while items
 * across ages (1 week ago, 1 day ago, 1 hour ago, just now) can rotate to the top or bottom
 * on each refresh. Heavily negative/reported items are clamped to a tiny floor weight.
 */
export function applyWeightedSessionRotation<T extends { id: number; authorId?: number }>(
  scored: Array<{ item: T; breakdown: ScoreBreakdown }>,
  options: {
    sessionSeed: string | number;
    viewerId: number | null;
    surface: string;
    temperature: number;
    negativeWeightFloor?: number;
    applyDiversity?: boolean;
    consecutiveAuthorDamping?: number;
    repeatAuthorDamping?: number;
  }
): Array<{ item: T; breakdown: ScoreBreakdown; score: number }> {
  if (scored.length === 0) return [];

  const pinned = scored.filter((e) => Boolean(e.breakdown.isPinned));
  const pool = scored.filter((e) => !e.breakdown.isPinned);

  const healthyMax = pool.reduce((max, e) => {
    const neg = e.breakdown.factors.negativeQuality ?? 0;
    if (neg <= -20) return max;
    return Math.max(max, e.breakdown.baseScore);
  }, -Infinity);
  const referenceMax = Number.isFinite(healthyMax)
    ? healthyMax
    : pool.reduce((m, e) => Math.max(m, e.breakdown.baseScore), 0);

  const temp = Math.max(1, options.temperature);
  const floor = options.negativeWeightFloor ?? 0.01;
  const seedPrefix = `${options.viewerId ?? 'guest'}:${String(options.sessionSeed)}:${options.surface}`;

  const weighted = pool.map((entry) => {
    const neg = entry.breakdown.factors.negativeQuality ?? 0;
    let weight: number;
    if (neg <= -20 || entry.breakdown.baseScore <= -10) {
      weight = floor;
    } else {
      const shifted = Math.max(-5.5, Math.min(0, (entry.breakdown.baseScore - referenceMax) / temp));
      weight = Math.max(floor, Math.exp(shifted));
    }
    const u = hashSeedToUnitFloat(`${seedPrefix}:${entry.item.id}`);
    return {
      entry,
      baseWeight: weight,
      u,
    };
  });

  const placed: Array<{ item: T; breakdown: ScoreBreakdown; score: number }> = [];
  for (const p of pinned.sort((a, b) => b.breakdown.baseScore - a.breakdown.baseScore || b.item.id - a.item.id)) {
    placed.push({
      item: p.item,
      score: p.breakdown.baseScore,
      breakdown: { ...p.breakdown, total: p.breakdown.baseScore },
    });
  }

  const remaining = [...weighted];
  const authorCounts = new Map<number, number>();
  let lastAuthorId: number | null = null;
  const useDiversity = options.applyDiversity !== false;
  const consecDamp = options.consecutiveAuthorDamping ?? 0.25;
  const repeatDamp = options.repeatAuthorDamping ?? 0.65;

  while (remaining.length > 0) {
    let bestIdx = 0;
    let bestKey = -Infinity;
    let bestDamped = false;

    for (let i = 0; i < remaining.length; i++) {
      const cand = remaining[i];
      let effectiveWeight = cand.baseWeight;
      let damped = false;
      const authorId = cand.entry.item.authorId;
      if (useDiversity && typeof authorId === 'number') {
        const prior = authorCounts.get(authorId) ?? 0;
        if (lastAuthorId !== null && authorId === lastAuthorId) {
          effectiveWeight *= consecDamp;
          damped = true;
        }
        if (prior > 0) {
          effectiveWeight *= Math.pow(repeatDamp, prior);
          damped = true;
        }
      }

      const key = Math.log(cand.u) / Math.max(1e-6, effectiveWeight);
      if (key > bestKey || (key === bestKey && cand.entry.item.id > remaining[bestIdx].entry.item.id)) {
        bestKey = key;
        bestIdx = i;
        bestDamped = damped;
      }
    }

    const [chosen] = remaining.splice(bestIdx, 1);
    const total = roundFactor(chosen.entry.breakdown.baseScore);
    placed.push({
      item: chosen.entry.item,
      score: total,
      breakdown: {
        ...chosen.entry.breakdown,
        diversityPenalty: bestDamped ? -1 : 0,
        total,
      },
    });

    const authorId = chosen.entry.item.authorId;
    if (typeof authorId === 'number') {
      authorCounts.set(authorId, (authorCounts.get(authorId) ?? 0) + 1);
      lastAuthorId = authorId;
    }
  }

  return placed;
}

/**
 * Load a viewer's real database interest profile from reactions, comments, saves, and watch history.
 * Runs in one parallel round-trip so every user receives personalized recommendations.
 */
export async function loadViewerInterestProfile(
  viewerId: number | null
): Promise<ViewerInterestProfile> {
  const empty: ViewerInterestProfile = {
    preferredTags: new Set(),
    engagedAuthorIds: new Set(),
    watchedPostIds: new Set(),
    watchedAuthorIds: new Set(),
  };
  if (!viewerId || !isDatabaseConfigured) return empty;

  const studioSettings = await getSmartStudioSettings().catch(() => null);
  const enrichEnabled = Boolean(
    studioSettings?.masterEnabled && studioSettings?.rankingEnrichmentEnabled
  );

  const [reactionRows, commentRows, saveRows, watchRows] = await Promise.all([
    db
      .select({ authorId: posts.authorId, content: posts.content, aiTopicsJson: posts.aiTopicsJson })
      .from(postReactions)
      .innerJoin(posts, eq(postReactions.postId, posts.id))
      .where(eq(postReactions.userId, viewerId))
      .orderBy(desc(postReactions.createdAt))
      .limit(40),
    db
      .select({ authorId: posts.authorId, content: posts.content, aiTopicsJson: posts.aiTopicsJson })
      .from(comments)
      .innerJoin(posts, eq(comments.postId, posts.id))
      .where(and(eq(comments.authorId, viewerId), eq(comments.isDeleted, false)))
      .orderBy(desc(comments.createdAt))
      .limit(40),
    db
      .select({ authorId: posts.authorId, content: posts.content, aiTopicsJson: posts.aiTopicsJson })
      .from(savedPosts)
      .innerJoin(posts, eq(savedPosts.postId, posts.id))
      .where(eq(savedPosts.userId, viewerId))
      .orderBy(desc(savedPosts.createdAt))
      .limit(40),
    db
      .select({
        postId: videoWatchHistory.postId,
        authorId: posts.authorId,
        content: posts.content,
        aiTopicsJson: posts.aiTopicsJson,
      })
      .from(videoWatchHistory)
      .innerJoin(posts, eq(videoWatchHistory.postId, posts.id))
      .where(eq(videoWatchHistory.userId, viewerId))
      .orderBy(desc(videoWatchHistory.watchedAt))
      .limit(40),
  ]);

  const preferredTags = new Set<string>();
  const engagedAuthorIds = new Set<number>();
  const watchedPostIds = new Set<number>();
  const watchedAuthorIds = new Set<number>();

  const addAiTopics = (rawJson: string | null | undefined) => {
    if (!enrichEnabled || !rawJson) return;
    try {
      const parsed = JSON.parse(rawJson);
      if (Array.isArray(parsed)) {
        for (const t of parsed) {
          if (typeof t === 'string' && t) preferredTags.add(t.toLowerCase());
        }
      }
    } catch {
      // Ignore malformed JSON
    }
  };

  for (const row of reactionRows) {
    if (row.authorId !== viewerId) engagedAuthorIds.add(row.authorId);
    for (const tag of extractHashtags(row.content)) preferredTags.add(tag);
    addAiTopics(row.aiTopicsJson);
  }
  for (const row of commentRows) {
    if (row.authorId !== viewerId) engagedAuthorIds.add(row.authorId);
    for (const tag of extractHashtags(row.content)) preferredTags.add(tag);
    addAiTopics(row.aiTopicsJson);
  }
  for (const row of saveRows) {
    if (row.authorId !== viewerId) engagedAuthorIds.add(row.authorId);
    for (const tag of extractHashtags(row.content)) preferredTags.add(tag);
    addAiTopics(row.aiTopicsJson);
  }
  for (const row of watchRows) {
    watchedPostIds.add(row.postId);
    if (row.authorId !== viewerId) {
      watchedAuthorIds.add(row.authorId);
      engagedAuthorIds.add(row.authorId);
    }
    for (const tag of extractHashtags(row.content)) preferredTags.add(tag);
    addAiTopics(row.aiTopicsJson);
  }

  return { preferredTags, engagedAuthorIds, watchedPostIds, watchedAuthorIds };
}

/**
 * Greedy deterministic diversity pass: spreads repeated creators apart so one
 * prolific author with 5 high-scoring posts cannot monopolize consecutive slots.
 * Pinned entries bypass diversity penalties and stay anchored at the top.
 */
export function applyAuthorDiversity<T extends { id: number; authorId: number; createdAt: string | Date }>(
  scored: Array<{ item: T; breakdown: ScoreBreakdown }>,
  options: {
    consecutivePenalty: number;
    repeatPenalty: number;
  }
): Array<{ item: T; breakdown: ScoreBreakdown; score: number }> {
  const remaining = scored.map((entry) => ({
    ...entry,
    createdMs: new Date(entry.item.createdAt).getTime() || 0,
  }));

  const placed: Array<{ item: T; breakdown: ScoreBreakdown; score: number }> = [];
  const authorCounts = new Map<number, number>();
  let lastAuthorId: number | null = null;

  while (remaining.length > 0) {
    let bestIdx = 0;
    let bestScore = -Infinity;
    let bestPenalty = 0;

    for (let i = 0; i < remaining.length; i++) {
      const candidate = remaining[i];
      const isPinned = Boolean(candidate.breakdown.isPinned);
      let penalty = 0;
      if (!isPinned) {
        const priorCount = authorCounts.get(candidate.item.authorId) ?? 0;
        if (lastAuthorId !== null && candidate.item.authorId === lastAuthorId) {
          penalty += options.consecutivePenalty;
        }
        if (priorCount > 0) {
          penalty += priorCount * options.repeatPenalty;
        }
      }

      const adjusted = candidate.breakdown.baseScore - penalty;
      if (adjusted > bestScore) {
        bestScore = adjusted;
        bestPenalty = penalty;
        bestIdx = i;
      } else if (adjusted === bestScore) {
        const best = remaining[bestIdx];
        if (
          candidate.createdMs > best.createdMs ||
          (candidate.createdMs === best.createdMs && candidate.item.id > best.item.id)
        ) {
          bestScore = adjusted;
          bestPenalty = penalty;
          bestIdx = i;
        }
      }
    }

    const [chosen] = remaining.splice(bestIdx, 1);
    const roundedPenalty = roundFactor(bestPenalty);
    const finalTotal = roundFactor(chosen.breakdown.baseScore - bestPenalty);
    placed.push({
      item: chosen.item,
      score: finalTotal,
      breakdown: {
        ...chosen.breakdown,
        diversityPenalty: roundedPenalty > 0 ? -roundedPenalty : 0,
        total: finalTotal,
      },
    });

    if (!chosen.breakdown.isPinned) {
      authorCounts.set(chosen.item.authorId, (authorCounts.get(chosen.item.authorId) ?? 0) + 1);
      lastAuthorId = chosen.item.authorId;
    }
  }

  return placed;
}

/**
 * Batch-load real performance signals for posts/videos from existing Postgres tables.
 * Executes a single parallel round-trip of grouped queries (no N+1).
 */
export async function loadPostPerformanceSignals(
  postIds: number[],
  nowMs = Date.now(),
  viewerId: number | null = null
): Promise<Map<number, PostPerformanceSignals>> {
  const uniqueIds = Array.from(new Set(postIds.filter((id) => Number.isInteger(id) && id > 0)));
  const result = new Map<number, PostPerformanceSignals>();
  for (const id of uniqueIds) {
    result.set(id, { ...EMPTY_POST_SIGNALS });
  }
  if (uniqueIds.length === 0 || !isDatabaseConfigured) return result;

  const since24h = new Date(nowMs - 24 * 3_600_000);
  const w = RECOMMENDATION_CONFIG.signals.interactionWeights;

  const [
    saveRows,
    shareRows,
    hideRows,
    reportRows,
    watchRows,
    recentReactionRows,
    recentCommentRows,
    recentSaveRows,
    recentShareRows,
  ] = await Promise.all([
    db
      .select({
        postId: savedPosts.postId,
        count: sql<number>`count(*)::int`,
      })
      .from(savedPosts)
      .where(inArray(savedPosts.postId, uniqueIds))
      .groupBy(savedPosts.postId),
    db
      .select({
        postId: posts.sharedPostId,
        count: sql<number>`count(*)::int`,
      })
      .from(posts)
      .where(and(inArray(posts.sharedPostId, uniqueIds), eq(posts.isDeleted, false)))
      .groupBy(posts.sharedPostId),
    db
      .select({
        postId: hiddenPosts.postId,
        count: sql<number>`count(*)::int`,
      })
      .from(hiddenPosts)
      .where(inArray(hiddenPosts.postId, uniqueIds))
      .groupBy(hiddenPosts.postId),
    db
      .select({
        postId: reports.targetId,
        count: sql<number>`count(*)::int`,
      })
      .from(reports)
      .where(
        and(
          eq(reports.targetType, 'post'),
          inArray(reports.targetId, uniqueIds),
          ne(reports.status, 'dismissed')
        )
      )
      .groupBy(reports.targetId),
    db
      .select({
        postId: videoWatchHistory.postId,
        sampleCount: sql<number>`count(*)::int`,
        completedCount: sql<number>`sum(case when ${videoWatchHistory.completed} then 1 else 0 end)::int`,
        avgRatio: sql<number>`coalesce(avg(case when ${videoWatchHistory.completed} then 1.0 when ${videoWatchHistory.durationSec} > 0 then least(1.0, greatest(0.0, ${videoWatchHistory.positionSec}::float / ${videoWatchHistory.durationSec}::float)) else 0.0 end), 0.0)::float`,
      })
      .from(videoWatchHistory)
      .where(inArray(videoWatchHistory.postId, uniqueIds))
      .groupBy(videoWatchHistory.postId),
    db
      .select({
        postId: postReactions.postId,
        count: sql<number>`count(*)::int`,
      })
      .from(postReactions)
      .where(
        and(
          inArray(postReactions.postId, uniqueIds),
          sql`${postReactions.createdAt} >= ${since24h}`
        )
      )
      .groupBy(postReactions.postId),
    db
      .select({
        postId: comments.postId,
        count: sql<number>`count(*)::int`,
      })
      .from(comments)
      .where(
        and(
          inArray(comments.postId, uniqueIds),
          eq(comments.isDeleted, false),
          sql`${comments.createdAt} >= ${since24h}`
        )
      )
      .groupBy(comments.postId),
    db
      .select({
        postId: savedPosts.postId,
        count: sql<number>`count(*)::int`,
      })
      .from(savedPosts)
      .where(
        and(
          inArray(savedPosts.postId, uniqueIds),
          sql`${savedPosts.createdAt} >= ${since24h}`
        )
      )
      .groupBy(savedPosts.postId),
    db
      .select({
        postId: posts.sharedPostId,
        count: sql<number>`count(*)::int`,
      })
      .from(posts)
      .where(
        and(
          inArray(posts.sharedPostId, uniqueIds),
          eq(posts.isDeleted, false),
          sql`${posts.createdAt} >= ${since24h}`
        )
      )
      .groupBy(posts.sharedPostId),
  ]);

  for (const row of saveRows) {
    const entry = result.get(row.postId);
    if (entry) entry.savesCount = row.count;
  }
  for (const row of shareRows) {
    if (row.postId === null) continue;
    const entry = result.get(row.postId);
    if (entry) entry.sharesCount = row.count;
  }
  for (const row of hideRows) {
    const entry = result.get(row.postId);
    if (entry) entry.hidesCount = row.count;
  }
  for (const row of reportRows) {
    const entry = result.get(row.postId);
    if (entry) entry.reportsCount = row.count;
  }
  for (const row of watchRows) {
    const entry = result.get(row.postId);
    if (entry) {
      entry.watchSampleCount = row.sampleCount;
      entry.completedWatches = row.completedCount;
      entry.avgWatchCompletion = Number.isFinite(row.avgRatio) ? row.avgRatio : 0;
    }
  }
  for (const row of recentReactionRows) {
    const entry = result.get(row.postId);
    if (entry) entry.recentInteractions24h += row.count * w.reaction;
  }
  for (const row of recentCommentRows) {
    const entry = result.get(row.postId);
    if (entry) entry.recentInteractions24h += row.count * w.comment;
  }
  for (const row of recentSaveRows) {
    const entry = result.get(row.postId);
    if (entry) entry.recentInteractions24h += row.count * w.save;
  }
  for (const row of recentShareRows) {
    if (row.postId === null) continue;
    const entry = result.get(row.postId);
    if (entry) entry.recentInteractions24h += row.count * w.share;
  }

  const studioSettings = await getSmartStudioSettings().catch(() => null);
  if (studioSettings?.masterEnabled) {
    const [enrichMap, semanticMap] = await Promise.all([
      studioSettings.rankingEnrichmentEnabled
        ? loadPostEnrichmentMap(uniqueIds)
        : Promise.resolve(new Map()),
      studioSettings.vectorSearchEnabled && viewerId
        ? loadViewerSemanticScores(viewerId, uniqueIds)
        : Promise.resolve(new Map<number, number>()),
    ]);
    for (const [postId, enrich] of enrichMap.entries()) {
      const entry = result.get(postId);
      if (entry) {
        entry.aiTopics = enrich.aiTopics;
        entry.aiQualityScore = enrich.aiQualityScore;
      }
    }
    for (const [postId, sim] of semanticMap.entries()) {
      const entry = result.get(postId);
      if (entry) {
        entry.similarityScore = sim;
      }
    }
  }

  return result;
}

export interface CreatorContentStats {
  postCount: number;
  recentPostCount14d: number;
  totalViews: number;
  totalReactions: number;
  totalComments: number;
  totalSaves: number;
  totalShares: number;
  reportsCount: number;
}

/**
 * Batch-load aggregated public content performance stats for creator suggestion candidates.
 */
export async function loadCreatorContentStats(
  userIds: number[],
  nowMs = Date.now()
): Promise<Map<number, CreatorContentStats>> {
  const uniqueIds = Array.from(new Set(userIds.filter((id) => Number.isInteger(id) && id > 0)));
  const stats = new Map<number, CreatorContentStats>();
  for (const id of uniqueIds) {
    stats.set(id, {
      postCount: 0,
      recentPostCount14d: 0,
      totalViews: 0,
      totalReactions: 0,
      totalComments: 0,
      totalSaves: 0,
      totalShares: 0,
      reportsCount: 0,
    });
  }
  if (uniqueIds.length === 0 || !isDatabaseConfigured) return stats;

  const since14d = new Date(nowMs - 14 * 24 * 3_600_000);
  const publicPosts = await db
    .select({
      id: posts.id,
      authorId: posts.authorId,
      viewCount: posts.viewCount,
      createdAt: posts.createdAt,
    })
    .from(posts)
    .where(
      and(
        inArray(posts.authorId, uniqueIds),
        eq(posts.isDeleted, false),
        eq(posts.audience, 'public'),
        ne(posts.moderationStatus, 'hidden'),
        ne(posts.moderationStatus, 'removed')
      )
    );

  const postToAuthor = new Map<number, number>();
  const postIds: number[] = [];
  for (const p of publicPosts) {
    postToAuthor.set(p.id, p.authorId);
    postIds.push(p.id);
    const entry = stats.get(p.authorId);
    if (!entry) continue;
    entry.postCount += 1;
    entry.totalViews += Math.max(0, p.viewCount || 0);
    if (p.createdAt.getTime() >= since14d.getTime()) {
      entry.recentPostCount14d += 1;
    }
  }

  const [userReportRows, postReactionRows, postCommentRows, postSaveRows, postShareRows, postReportRows] =
    await Promise.all([
      db
        .select({
          userId: reports.targetId,
          count: sql<number>`count(*)::int`,
        })
        .from(reports)
        .where(
          and(
            eq(reports.targetType, 'user'),
            inArray(reports.targetId, uniqueIds),
            ne(reports.status, 'dismissed')
          )
        )
        .groupBy(reports.targetId),
      postIds.length > 0
        ? db
            .select({ postId: postReactions.postId, count: sql<number>`count(*)::int` })
            .from(postReactions)
            .where(inArray(postReactions.postId, postIds))
            .groupBy(postReactions.postId)
        : Promise.resolve([]),
      postIds.length > 0
        ? db
            .select({ postId: comments.postId, count: sql<number>`count(*)::int` })
            .from(comments)
            .where(and(inArray(comments.postId, postIds), eq(comments.isDeleted, false)))
            .groupBy(comments.postId)
        : Promise.resolve([]),
      postIds.length > 0
        ? db
            .select({ postId: savedPosts.postId, count: sql<number>`count(*)::int` })
            .from(savedPosts)
            .where(inArray(savedPosts.postId, postIds))
            .groupBy(savedPosts.postId)
        : Promise.resolve([]),
      postIds.length > 0
        ? db
            .select({ postId: posts.sharedPostId, count: sql<number>`count(*)::int` })
            .from(posts)
            .where(and(inArray(posts.sharedPostId, postIds), eq(posts.isDeleted, false)))
            .groupBy(posts.sharedPostId)
        : Promise.resolve([]),
      postIds.length > 0
        ? db
            .select({ postId: reports.targetId, count: sql<number>`count(*)::int` })
            .from(reports)
            .where(
              and(
                eq(reports.targetType, 'post'),
                inArray(reports.targetId, postIds),
                ne(reports.status, 'dismissed')
              )
            )
            .groupBy(reports.targetId)
        : Promise.resolve([]),
    ]);

  for (const row of userReportRows) {
    const entry = stats.get(row.userId);
    if (entry) entry.reportsCount += row.count;
  }
  for (const row of postReactionRows) {
    const authorId = postToAuthor.get(row.postId);
    const entry = authorId ? stats.get(authorId) : undefined;
    if (entry) entry.totalReactions += row.count;
  }
  for (const row of postCommentRows) {
    const authorId = postToAuthor.get(row.postId);
    const entry = authorId ? stats.get(authorId) : undefined;
    if (entry) entry.totalComments += row.count;
  }
  for (const row of postSaveRows) {
    const authorId = postToAuthor.get(row.postId);
    const entry = authorId ? stats.get(authorId) : undefined;
    if (entry) entry.totalSaves += row.count;
  }
  for (const row of postShareRows) {
    if (row.postId === null) continue;
    const authorId = postToAuthor.get(row.postId);
    const entry = authorId ? stats.get(authorId) : undefined;
    if (entry) entry.totalShares += row.count;
  }
  for (const row of postReportRows) {
    const authorId = postToAuthor.get(row.postId);
    const entry = authorId ? stats.get(authorId) : undefined;
    if (entry) entry.reportsCount += row.count;
  }

  return stats;
}

/** Merge raw creator rows with aggregated performance stats into CreatorCandidate objects. */
export function buildCreatorCandidate(
  base: Omit<
    CreatorCandidate,
    | 'postCount'
    | 'recentPostCount14d'
    | 'totalViews'
    | 'totalReactions'
    | 'totalComments'
    | 'totalSaves'
    | 'totalShares'
    | 'reportsCount'
  >,
  stats?: CreatorContentStats
): CreatorCandidate {
  return {
    ...base,
    postCount: stats?.postCount ?? 0,
    recentPostCount14d: stats?.recentPostCount14d ?? 0,
    totalViews: stats?.totalViews ?? 0,
    totalReactions: stats?.totalReactions ?? 0,
    totalComments: stats?.totalComments ?? 0,
    totalSaves: stats?.totalSaves ?? 0,
    totalShares: stats?.totalShares ?? 0,
    reportsCount: stats?.reportsCount ?? 0,
  };
}

