import { and, desc, eq, gte, inArray, ne, sql } from 'drizzle-orm';
import { db, isDatabaseConfigured } from '../../db/index.ts';
import {
  comments,
  postReactions,
  posts,
  reports,
  savedPosts,
  users,
  videoWatchHistory,
} from '../../db/schema.ts';
import { hydratePosts } from '../helpers.ts';
import {
  rankCreatorSuggestionsWithBreakdown,
  rankFeedPostsWithBreakdown,
  rankTrendingPostsWithBreakdown,
  rankRecommendedVideosWithBreakdown,
} from '../recommendations/engine.ts';
import {
  buildCreatorCandidate,
  loadCreatorContentStats,
  loadPostPerformanceSignals,
} from '../recommendations/signals.ts';
import {
  DEFAULT_RANKING_WEIGHTS,
  getAdvisorHistory,
  getSavedRankingWeights,
  mergeRecommendationConfig,
  normalizeRankingWeights,
  saveAdvisorHistory,
} from './config.ts';
import { runStructuredClassification } from './geminiClient.ts';
import type {
  EditableRankingWeights,
  RankingAdvisorSuggestion,
  SmartAdvisorHistory,
} from './types.ts';

export async function loadPostEnrichmentMap(
  postIds: number[]
): Promise<Map<number, { aiTopics: string[]; aiQualityScore: number | null }>> {
  const result = new Map<number, { aiTopics: string[]; aiQualityScore: number | null }>();
  if (!isDatabaseConfigured || postIds.length === 0) return result;
  try {
    const rows = await db
      .select({
        id: posts.id,
        aiTopicsJson: posts.aiTopicsJson,
        aiQualityScore: posts.aiQualityScore,
      })
      .from(posts)
      .where(inArray(posts.id, postIds));

    for (const row of rows) {
      let topics: string[] = [];
      try {
        const parsed = JSON.parse(row.aiTopicsJson || '[]');
        if (Array.isArray(parsed)) {
          topics = parsed.filter((t): t is string => typeof t === 'string' && t.length > 0);
        }
      } catch {
        topics = [];
      }
      result.set(row.id, {
        aiTopics: topics,
        aiQualityScore: typeof row.aiQualityScore === 'number' ? row.aiQualityScore : null,
      });
    }
  } catch {
    // Graceful fallback if enrichment columns are not populated yet
  }
  return result;
}

export async function collectPlatformMetricsSummary(): Promise<SmartAdvisorHistory['metricsSummary']> {
  if (!isDatabaseConfigured) {
    return {
      samplePosts: 0,
      avgEngagementRatePct: 0,
      avgVideoCompletionPct: 0,
      openReportsCount: 0,
      newCreatorSharePct: 0,
      topTopics: [],
    };
  }

  const since30d = new Date(Date.now() - 30 * 24 * 3_600_000);
  const recentPosts = await db
    .select({
      id: posts.id,
      authorId: posts.authorId,
      viewCount: posts.viewCount,
      content: posts.content,
      aiTopicsJson: posts.aiTopicsJson,
      createdAt: posts.createdAt,
    })
    .from(posts)
    .where(and(eq(posts.isDeleted, false), gte(posts.createdAt, since30d)))
    .orderBy(desc(posts.createdAt))
    .limit(200);

  if (recentPosts.length === 0) {
    return {
      samplePosts: 0,
      avgEngagementRatePct: 0,
      avgVideoCompletionPct: 0,
      openReportsCount: 0,
      newCreatorSharePct: 0,
      topTopics: [],
    };
  }

  const postIds = recentPosts.map((p) => p.id);
  const authorIds = Array.from(new Set(recentPosts.map((p) => p.authorId)));

  const [reactionCountRow, commentCountRow, saveCountRow, watchRow, reportCountRow, newUsersRows] =
    await Promise.all([
      db
        .select({ count: sql<number>`count(*)::int` })
        .from(postReactions)
        .where(inArray(postReactions.postId, postIds)),
      db
        .select({ count: sql<number>`count(*)::int` })
        .from(comments)
        .where(and(inArray(comments.postId, postIds), eq(comments.isDeleted, false))),
      db
        .select({ count: sql<number>`count(*)::int` })
        .from(savedPosts)
        .where(inArray(savedPosts.postId, postIds)),
      db
        .select({
          avgRatio: sql<number>`coalesce(avg(case when ${videoWatchHistory.completed} then 1.0 when ${videoWatchHistory.durationSec} > 0 then least(1.0, greatest(0.0, ${videoWatchHistory.positionSec}::float / ${videoWatchHistory.durationSec}::float)) else 0.0 end), 0.0)::float`,
        })
        .from(videoWatchHistory)
        .where(inArray(videoWatchHistory.postId, postIds)),
      db
        .select({ count: sql<number>`count(*)::int` })
        .from(reports)
        .where(eq(reports.status, 'open')),
      db
        .select({ id: users.id })
        .from(users)
        .where(and(inArray(users.id, authorIds), gte(users.createdAt, since30d))),
    ]);

  const totalViews = recentPosts.reduce((sum, p) => sum + Math.max(0, p.viewCount || 0), 0);
  const totalInteractions =
    (reactionCountRow[0]?.count ?? 0) +
    (commentCountRow[0]?.count ?? 0) * 1.5 +
    (saveCountRow[0]?.count ?? 0) * 2;
  const avgEngagementRatePct =
    Math.round(((totalInteractions / Math.max(1, totalViews + recentPosts.length * 10)) * 100) * 10) / 10;
  const avgVideoCompletionPct = Math.round(((watchRow[0]?.avgRatio ?? 0) * 100) * 10) / 10;
  const newCreatorIds = new Set(newUsersRows.map((u) => u.id));
  const newCreatorPosts = recentPosts.filter((p) => newCreatorIds.has(p.authorId)).length;
  const newCreatorSharePct = Math.round((newCreatorPosts / recentPosts.length) * 1000) / 10;

  const topicFreq = new Map<string, number>();
  for (const p of recentPosts) {
    const hashMatches = p.content.match(/#[a-zA-Z0-9_]{2,32}/g) || [];
    for (const h of hashMatches) {
      const k = h.toLowerCase();
      topicFreq.set(k, (topicFreq.get(k) || 0) + 1);
    }
    try {
      const parsed = JSON.parse(p.aiTopicsJson || '[]');
      if (Array.isArray(parsed)) {
        for (const t of parsed) {
          if (typeof t === 'string' && t) {
            topicFreq.set(t, (topicFreq.get(t) || 0) + 1);
          }
        }
      }
    } catch {
      // Ignore
    }
  }
  const topTopics = Array.from(topicFreq.entries())
    .sort((a, b) => b[1] - a[1])
    .slice(0, 8)
    .map(([k]) => k);

  return {
    samplePosts: recentPosts.length,
    avgEngagementRatePct,
    avgVideoCompletionPct,
    openReportsCount: reportCountRow[0]?.count ?? 0,
    newCreatorSharePct,
    topTopics,
  };
}

export async function previewRankingWithCandidateWeights(params: {
  surface: 'feed' | 'trending' | 'videos' | 'creators';
  candidateWeights: EditableRankingWeights;
  viewerId: number;
  limit?: number;
}) {
  const limit = Math.min(Math.max(5, params.limit ?? 15), 25);
  const normalizedCandidate = normalizeRankingWeights(params.candidateWeights);
  const baselineConfig = mergeRecommendationConfig(null);
  const candidateConfig = mergeRecommendationConfig(normalizedCandidate);
  const nowMs = Date.now();

  if (params.surface === 'creators') {
    const candidateUsers = await db
      .select()
      .from(users)
      .where(and(eq(users.status, 'active'), ne(users.id, params.viewerId)))
      .orderBy(desc(users.lastSeenAt))
      .limit(35);
    const statsMap = await loadCreatorContentStats(
      candidateUsers.map((u) => u.id),
      nowMs
    );
    const creatorCandidates = candidateUsers.map((u) =>
      buildCreatorCandidate(
        {
          id: u.id,
          username: u.username,
          fullName: `${u.firstName} ${u.lastName}`.trim() || u.username,
          avatarUrl: u.avatarUrl,
          bio: u.bio,
          isVerified: u.isVerified,
          lastSeenAt: u.lastSeenAt,
          createdAt: u.createdAt,
          mutualCount: 0,
          followerCount: 0,
        },
        statsMap.get(u.id)
      )
    );

    const baselineRanked = rankCreatorSuggestionsWithBreakdown(
      creatorCandidates,
      { viewerId: params.viewerId, nowMs },
      baselineConfig
    );
    const candidateRanked = rankCreatorSuggestionsWithBreakdown(
      creatorCandidates,
      { viewerId: params.viewerId, nowMs },
      candidateConfig
    );
    const baseIndex = new Map(baselineRanked.map((r) => [r.item.id, r]));

    return candidateRanked.slice(0, limit).map((entry) => {
      const base = baseIndex.get(entry.item.id);
      const baselineRank = base?.rank ?? entry.rank;
      return {
        id: entry.item.id,
        title: entry.item.fullName,
        authorUsername: entry.item.username,
        baselineRank,
        proposedRank: entry.rank,
        delta: baselineRank - entry.rank,
        baselineScore: Math.round((base?.score ?? entry.score) * 10) / 10,
        proposedScore: Math.round(entry.score * 10) / 10,
      };
    });
  }

  const rawPosts = await db
    .select()
    .from(posts)
    .where(
      params.surface === 'videos'
        ? and(
            eq(posts.isDeleted, false),
            eq(posts.audience, 'public'),
            eq(posts.postType, 'video'),
            ne(posts.moderationStatus, 'hidden'),
            ne(posts.moderationStatus, 'removed')
          )
        : and(
            eq(posts.isDeleted, false),
            eq(posts.audience, 'public'),
            ne(posts.moderationStatus, 'hidden'),
            ne(posts.moderationStatus, 'removed')
          )
    )
    .orderBy(desc(posts.createdAt))
    .limit(45);

  const [hydrated, signalsByPostId] = await Promise.all([
    hydratePosts(rawPosts, params.viewerId),
    loadPostPerformanceSignals(
      rawPosts.map((p) => p.id),
      nowMs,
      params.viewerId
    ),
  ]);

  let baselineRanked;
  let candidateRanked;

  if (params.surface === 'trending') {
    baselineRanked = rankTrendingPostsWithBreakdown(
      hydrated,
      { signalsByPostId, nowMs },
      baselineConfig
    );
    candidateRanked = rankTrendingPostsWithBreakdown(
      hydrated,
      { signalsByPostId, nowMs },
      candidateConfig
    );
  } else if (params.surface === 'videos') {
    const vidCtx = {
      viewerId: params.viewerId,
      friendIds: new Set<number>(),
      watchedPostIds: new Set<number>(),
      watchedAuthorIds: new Set<number>(),
      preferredTags: new Set<string>(),
      seedTags: new Set<string>(),
      seedAuthorId: null,
      signalsByPostId,
      nowMs,
    };
    baselineRanked = rankRecommendedVideosWithBreakdown(hydrated, vidCtx, null, baselineConfig);
    candidateRanked = rankRecommendedVideosWithBreakdown(hydrated, vidCtx, null, candidateConfig);
  } else {
    const feedCtx = {
      viewerId: params.viewerId,
      friendIds: new Set<number>(),
      followingIds: new Set<number>(),
      engagedAuthorIds: new Set<number>(),
      preferredTags: new Set<string>(),
      signalsByPostId,
      nowMs,
    };
    baselineRanked = rankFeedPostsWithBreakdown(hydrated, feedCtx, baselineConfig);
    candidateRanked = rankFeedPostsWithBreakdown(hydrated, feedCtx, candidateConfig);
  }

  const baseIndex = new Map(baselineRanked.map((r) => [r.item.id, r]));
  return candidateRanked.slice(0, limit).map((entry) => {
    const base = baseIndex.get(entry.item.id);
    const baselineRank = base?.rank ?? entry.rank;
    const textPreview =
      entry.item.content.trim() ||
      entry.item.linkTitle.trim() ||
      `(${entry.item.postType} post)`;
    return {
      id: entry.item.id,
      title: textPreview.slice(0, 72),
      authorUsername: entry.item.author?.username || 'member',
      baselineRank,
      proposedRank: entry.rank,
      delta: baselineRank - entry.rank,
      baselineScore: Math.round((base?.score ?? entry.score) * 10) / 10,
      proposedScore: Math.round(entry.score * 10) / 10,
    };
  });
}

const ADVISOR_SCHEMA = {
  type: 'object',
  properties: {
    suggestions: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          id: { type: 'string' },
          title: { type: 'string' },
          surface: { type: 'string', enum: ['feed', 'trending', 'videos', 'creators', 'all'] },
          summary: { type: 'string' },
          rationale: { type: 'string' },
          changes: {
            type: 'array',
            items: {
              type: 'object',
              properties: {
                surface: { type: 'string', enum: ['signals', 'feed', 'trending', 'videos', 'creators'] },
                parameter: { type: 'string' },
                label: { type: 'string' },
                suggestedValue: { type: 'number' },
              },
              required: ['surface', 'parameter', 'label', 'suggestedValue'],
            },
          },
        },
        required: ['id', 'title', 'surface', 'summary', 'rationale', 'changes'],
      },
    },
  },
  required: ['suggestions'],
};

const VALID_PARAMS: Record<keyof EditableRankingWeights, Set<string>> = {
  signals: new Set(Object.keys(DEFAULT_RANKING_WEIGHTS.signals)),
  feed: new Set(Object.keys(DEFAULT_RANKING_WEIGHTS.feed)),
  trending: new Set(Object.keys(DEFAULT_RANKING_WEIGHTS.trending)),
  videos: new Set(Object.keys(DEFAULT_RANKING_WEIGHTS.videos)),
  creators: new Set(Object.keys(DEFAULT_RANKING_WEIGHTS.creators)),
};

export async function generateSmartWeightAdvice(): Promise<SmartAdvisorHistory> {
  const [metricsSummary, currentWeights] = await Promise.all([
    collectPlatformMetricsSummary(),
    getSavedRankingWeights(),
  ]);

  const systemInstruction = [
    'You are an algorithm optimization advisor for a social platform.',
    'Analyze the platform engagement summary and current ranking weights, then propose 3 practical tuning presets.',
    'Only modify parameter names that exist verbatim in the provided weights JSON.',
    'Keep values balanced and realistic (avoid extreme spikes).',
    'Write concise, plain-English summaries and rationales without mentioning external AI providers or model names.',
  ].join('\n');

  const input = JSON.stringify({
    metricsSummary,
    currentWeights,
  });

  const raw = await runStructuredClassification<{
    suggestions: Array<{
      id: string;
      title: string;
      surface: 'feed' | 'trending' | 'videos' | 'creators' | 'all';
      summary: string;
      rationale: string;
      changes: Array<{
        surface: keyof EditableRankingWeights;
        parameter: string;
        label: string;
        suggestedValue: number;
      }>;
    }>;
  }>({
    systemInstruction,
    input,
    schema: ADVISOR_SCHEMA,
    thinkingLevel: 'low',
  });

  const normalizedSuggestions: RankingAdvisorSuggestion[] = (raw.suggestions || [])
    .slice(0, 4)
    .map((s, idx) => {
      const cleanChanges: RankingAdvisorSuggestion['changes'] = [];
      for (const ch of s.changes || []) {
        if (!VALID_PARAMS[ch.surface]?.has(ch.parameter)) continue;
        const currentSurface = currentWeights[ch.surface] as Record<string, number>;
        const currentValue = currentSurface[ch.parameter] ?? 0;

        // Clamp through normalizeRankingWeights so every proposed slider value obeys strict bounds
        const draftPatch = {
          [ch.surface]: { [ch.parameter]: ch.suggestedValue },
        };
        const clamped = normalizeRankingWeights(draftPatch);
        const safeSuggested = (clamped[ch.surface] as Record<string, number>)[ch.parameter];

        cleanChanges.push({
          surface: ch.surface,
          parameter: ch.parameter,
          label: (ch.label || ch.parameter).slice(0, 48),
          currentValue,
          suggestedValue: safeSuggested,
        });
      }
      return {
        id: (s.id || `preset_${idx + 1}`).replace(/[^a-z0-9_-]/gi, '_').slice(0, 32),
        title: (s.title || `Preset ${idx + 1}`).slice(0, 60),
        surface: s.surface || 'all',
        summary: (s.summary || '').slice(0, 180),
        rationale: (s.rationale || '').slice(0, 260),
        changes: cleanChanges.slice(0, 8),
      };
    })
    .filter((s) => s.changes.length > 0);

  const history: SmartAdvisorHistory = {
    generatedAt: new Date().toISOString(),
    metricsSummary,
    suggestions: normalizedSuggestions,
  };

  await saveAdvisorHistory(history);
  return history;
}

export async function getLatestAdvisorHistory(): Promise<SmartAdvisorHistory | null> {
  return getAdvisorHistory();
}
