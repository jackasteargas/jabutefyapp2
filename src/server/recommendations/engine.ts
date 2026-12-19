import { RECOMMENDATION_CONFIG } from './config.ts';
import {
  getCachedRuntimeStudioState,
  mergeRecommendationConfig,
} from '../smart-studio/index.ts';
import {
  applyAuthorDiversity,
  applyWeightedSessionRotation,
  computeColdStartBoost,
  computeHoursOld,
  computeNegativeQualityPenalty,
  computeSmoothedEngagementRate,
  computeSmoothedWatchCompletion,
  computeWeightedReactions,
  extractHashtags,
  roundFactor,
} from './signals.ts';
import {
  EMPTY_POST_SIGNALS,
  type CreatorCandidate,
  type CreatorRecommendationContext,
  type FeedRecommendationContext,
  type RankablePost,
  type RankedItem,
  type RecommendationContext,
  type ScoreBreakdown,
} from './types.ts';

type ActiveRecConfig = ReturnType<typeof mergeRecommendationConfig>;

function resolveRuntimeRecConfig(configOverride?: ActiveRecConfig): {
  config: ActiveRecConfig;
  enrichmentActive: boolean;
  semanticActive: boolean;
  hasCustomWeights: boolean;
} {
  const runtime = getCachedRuntimeStudioState();
  const enrichmentActive = Boolean(
    runtime.settings.masterEnabled && runtime.settings.rankingEnrichmentEnabled
  );
  const semanticActive = Boolean(
    runtime.settings.masterEnabled && runtime.settings.vectorSearchEnabled
  );
  const hasCustomWeights = Boolean(runtime.weights);
  if (configOverride) {
    return {
      config: configOverride,
      enrichmentActive: true,
      semanticActive: true,
      hasCustomWeights: true,
    };
  }
  return {
    config: mergeRecommendationConfig(runtime.weights),
    enrichmentActive,
    semanticActive,
    hasCustomWeights,
  };
}

function collectCombinedTags(content: string, aiTopics?: string[]): string[] {
  const base = extractHashtags(content);
  if (!aiTopics || aiTopics.length === 0) return base;
  return Array.from(new Set([...base, ...aiTopics.map((t) => t.toLowerCase())]));
}

function getSignalsForPost(
  postId: number,
  signalsByPostId?: Map<number, typeof EMPTY_POST_SIGNALS>
) {
  return signalsByPostId?.get(postId) ?? EMPTY_POST_SIGNALS;
}

function finalizeBreakdown(
  factors: Record<string, number>,
  options?: { isPinned?: boolean }
): ScoreBreakdown {
  const roundedFactors: Record<string, number> = {};
  let sum = 0;
  for (const [key, rawValue] of Object.entries(factors)) {
    const val = roundFactor(rawValue);
    roundedFactors[key] = val;
    sum += rawValue;
  }
  const baseScore = roundFactor(sum);
  return {
    total: baseScore,
    baseScore,
    diversityPenalty: 0,
    ...(options?.isPinned ? { isPinned: true } : {}),
    factors: roundedFactors,
  };
}

function sortDeterministic<T extends { id: number; createdAt: string | Date }>(
  entries: Array<{ item: T; breakdown: ScoreBreakdown }>
): Array<{ item: T; breakdown: ScoreBreakdown; score: number }> {
  return [...entries]
    .sort((a, b) => {
      if (b.breakdown.baseScore !== a.breakdown.baseScore) {
        return b.breakdown.baseScore - a.breakdown.baseScore;
      }
      const aTime = new Date(a.item.createdAt).getTime() || 0;
      const bTime = new Date(b.item.createdAt).getTime() || 0;
      if (bTime !== aTime) return bTime - aTime;
      return b.item.id - a.item.id;
    })
    .map((entry) => ({
      item: entry.item,
      score: entry.breakdown.baseScore,
      breakdown: entry.breakdown,
    }));
}

/**
 * Explainable performance + personalization scorer for Home "For you" / "home" / "suggested" posts.
 */
export function scoreFeedPostWithBreakdown(
  post: RankablePost,
  ctx: FeedRecommendationContext,
  configOverride?: ActiveRecConfig
): ScoreBreakdown {
  const { config, enrichmentActive, semanticActive, hasCustomWeights } =
    resolveRuntimeRecConfig(configOverride);
  const cfg = config.feed;
  const sigCfg = config.signals;
  const nowMs = ctx.nowMs ?? Date.now();
  const ageMs = Math.max(0, nowMs - (new Date(post.createdAt).getTime() || nowMs));
  const hoursOld = Math.max(0.1, ageMs / 3_600_000);
  const signals = getSignalsForPost(post.id, ctx.signalsByPostId);

  const isFreshSelfPost = Boolean(
    ctx.viewerId && post.authorId === ctx.viewerId && ageMs <= cfg.freshSelfPostWindowMs
  );

  let relation = 0;
  if (isFreshSelfPost) {
    relation = cfg.freshSelfPostPinScore;
  } else if (ctx.viewerId && post.authorId === ctx.viewerId) {
    relation = cfg.selfAuthorBoost;
  } else if (ctx.friendIds.has(post.authorId)) {
    relation = cfg.friendAuthorBoost;
  } else if (ctx.followingIds?.has(post.authorId)) {
    relation = cfg.followedAuthorBoost;
  } else if (ctx.engagedAuthorIds?.has(post.authorId)) {
    relation = cfg.engagedAuthorBoost;
  }

  let topicAffinity = 0;
  if (ctx.preferredTags && ctx.preferredTags.size > 0) {
    const tags = collectCombinedTags(post.content, signals.aiTopics);
    let matches = 0;
    for (const tag of tags) {
      if (ctx.preferredTags.has(tag)) matches++;
    }
    topicAffinity = Math.min(cfg.preferredTagBoostCap, matches * cfg.preferredTagBoostPerMatch);
  }
  const semanticWeight = configOverride
    ? cfg.semanticMatchWeight
    : semanticActive
      ? hasCustomWeights
        ? cfg.semanticMatchWeight
        : 18
      : 0;
  const semanticBoost =
    semanticWeight > 0 && typeof signals.similarityScore === 'number' && signals.similarityScore > 0
      ? signals.similarityScore * semanticWeight
      : 0;
  topicAffinity += semanticBoost;

  const views = Math.max(0, post.viewCount || 0);
  const weightedReactions = computeWeightedReactions(post.totalReactions || 0, post.reactionCounts);
  const commentCount = Math.max(0, post.commentCount || 0);

  const recency = cfg.recencyMax / (hoursOld + cfg.recencyOffsetHours);
  const volume =
    Math.log10(1 + views) * cfg.logViewsWeight +
    Math.log1p(weightedReactions) * cfg.logReactionsWeight +
    Math.log1p(commentCount) * cfg.logCommentsWeight +
    Math.log1p(signals.savesCount) * cfg.logSavesWeight +
    Math.log1p(signals.sharesCount) * cfg.logSharesWeight;

  const engRate = computeSmoothedEngagementRate({
    views,
    weightedReactions,
    comments: commentCount,
    saves: signals.savesCount,
    shares: signals.sharesCount,
  });
  const engagementRate = engRate * cfg.engagementRateWeight;

  const velocity =
    signals.recentInteractions24h > 0
      ? Math.min(
          cfg.recentVelocityCap,
          (signals.recentInteractions24h / Math.pow(hoursOld + 2, 0.7)) * cfg.recentVelocityWeight
        )
      : 0;

  const hasVideo = post.media?.some((m) => m.mediaType === 'video' && Boolean(m.url));
  const videoRetention = hasVideo
    ? computeSmoothedWatchCompletion(signals.avgWatchCompletion, signals.watchSampleCount) *
      cfg.videoCompletionWeight
    : 0;

  const coldStart = isFreshSelfPost
    ? 0
    : computeColdStartBoost(hoursOld, views, cfg.coldStartMaxBoost);

  const qualityMax = configOverride
    ? cfg.aiQualityMaxBoost
    : cfg.aiQualityMaxBoost > 0
      ? cfg.aiQualityMaxBoost
      : enrichmentActive
        ? 8
        : 0;
  const newCreatorQuality =
    !isFreshSelfPost &&
    qualityMax > 0 &&
    typeof signals.aiQualityScore === 'number' &&
    signals.aiQualityScore >= 60 &&
    views < sigCfg.coldStartViewThreshold * 3 &&
    hoursOld < sigCfg.coldStartWindowHours * 3
      ? ((signals.aiQualityScore - 50) / 50) * qualityMax
      : 0;

  const negativeQuality = computeNegativeQualityPenalty(signals);

  return finalizeBreakdown(
    {
      relation,
      topicAffinity,
      recency,
      volume,
      engagementRate,
      velocity,
      videoRetention,
      coldStart: coldStart + newCreatorQuality,
      negativeQuality,
    },
    { isPinned: isFreshSelfPost }
  );
}

export function scoreFeedPost(
  post: RankablePost,
  ctx: FeedRecommendationContext,
  configOverride?: ActiveRecConfig
): number {
  return scoreFeedPostWithBreakdown(post, ctx, configOverride).total;
}

export function rankFeedPostsWithBreakdown(
  candidates: RankablePost[],
  ctx: FeedRecommendationContext,
  configOverride?: ActiveRecConfig
): RankedItem<RankablePost>[] {
  const { config } = resolveRuntimeRecConfig(configOverride);
  const scored = candidates.map((item) => ({
    item,
    breakdown: scoreFeedPostWithBreakdown(item, ctx, configOverride),
  }));

  const hasSeed =
    ctx.sessionSeed !== undefined && ctx.sessionSeed !== null && String(ctx.sessionSeed).length > 0;
  const ordered = hasSeed
    ? applyWeightedSessionRotation(scored, {
        sessionSeed: ctx.sessionSeed!,
        viewerId: ctx.viewerId,
        surface: 'feed',
        temperature: config.feed.sessionTemperature,
        negativeWeightFloor: config.feed.negativeWeightFloor,
        applyDiversity: ctx.applyDiversity,
        consecutiveAuthorDamping: config.feed.consecutiveAuthorDamping,
        repeatAuthorDamping: config.feed.repeatAuthorDamping,
      })
    : ctx.applyDiversity === false
      ? sortDeterministic(scored)
      : applyAuthorDiversity(scored, {
          consecutivePenalty: config.feed.consecutiveAuthorPenalty,
          repeatPenalty: config.feed.repeatAuthorPenalty,
        });

  return ordered.map((entry, idx) => ({
    item: entry.item,
    rank: idx + 1,
    score: entry.score,
    breakdown: entry.breakdown,
  }));
}

export function rankFeedPosts(
  candidates: RankablePost[],
  ctx: FeedRecommendationContext
): RankablePost[] {
  return rankFeedPostsWithBreakdown(candidates, ctx).map((r) => r.item);
}

/**
 * Explainable velocity scorer for the "Trending" tab.
 */
export function scoreTrendingPostWithBreakdown(
  post: RankablePost,
  ctx: Pick<FeedRecommendationContext, 'signalsByPostId' | 'nowMs'> = {},
  configOverride?: ActiveRecConfig
): ScoreBreakdown {
  const { config } = resolveRuntimeRecConfig(configOverride);
  const cfg = config.trending;
  const nowMs = ctx.nowMs ?? Date.now();
  const hoursOld = computeHoursOld(post.createdAt, nowMs, 0.25);
  const signals = getSignalsForPost(post.id, ctx.signalsByPostId);

  const views = Math.max(0, post.viewCount || 0);
  const weightedReactions = computeWeightedReactions(post.totalReactions || 0, post.reactionCounts);
  const commentCount = Math.max(0, post.commentCount || 0);

  const momentumNumerator =
    Math.log10(1 + views) * cfg.viewsLogWeight +
    weightedReactions * cfg.reactionWeight +
    commentCount * cfg.commentWeight +
    signals.savesCount * cfg.saveWeight +
    signals.sharesCount * cfg.shareWeight +
    signals.recentInteractions24h * cfg.recentInteractionBonus;

  const velocity = momentumNumerator / Math.pow(hoursOld + cfg.offsetHours, cfg.gravity);

  const engRate = computeSmoothedEngagementRate({
    views,
    weightedReactions,
    comments: commentCount,
    saves: signals.savesCount,
    shares: signals.sharesCount,
  });
  const engagementRate = engRate * cfg.engagementRateWeight;

  const hasVideo = post.media?.some((m) => m.mediaType === 'video' && Boolean(m.url));
  const videoRetention = hasVideo
    ? computeSmoothedWatchCompletion(signals.avgWatchCompletion, signals.watchSampleCount) *
      cfg.videoCompletionWeight
    : 0;

  const coldStart = computeColdStartBoost(hoursOld, views, cfg.coldStartMaxBoost);
  const negativeQuality = computeNegativeQualityPenalty(signals);

  return finalizeBreakdown({
    velocity,
    engagementRate,
    videoRetention,
    coldStart,
    negativeQuality,
  });
}

export function scoreTrendingPost(
  post: RankablePost,
  ctx: Pick<FeedRecommendationContext, 'signalsByPostId' | 'nowMs'> = {},
  configOverride?: ActiveRecConfig
): number {
  return scoreTrendingPostWithBreakdown(post, ctx, configOverride).total;
}

export function rankTrendingPostsWithBreakdown(
  candidates: RankablePost[],
  ctx: Pick<FeedRecommendationContext, 'signalsByPostId' | 'nowMs' | 'applyDiversity'> = {},
  configOverride?: ActiveRecConfig
): RankedItem<RankablePost>[] {
  const { config } = resolveRuntimeRecConfig(configOverride);
  const scored = candidates.map((item) => ({
    item,
    breakdown: scoreTrendingPostWithBreakdown(item, ctx, configOverride),
  }));

  const ordered =
    ctx.applyDiversity === false
      ? sortDeterministic(scored)
      : applyAuthorDiversity(scored, {
          consecutivePenalty: config.trending.consecutiveAuthorPenalty,
          repeatPenalty: config.trending.repeatAuthorPenalty,
        });

  return ordered.map((entry, idx) => ({
    item: entry.item,
    rank: idx + 1,
    score: entry.score,
    breakdown: entry.breakdown,
  }));
}

export function rankTrendingPosts(
  candidates: RankablePost[],
  ctx: Pick<FeedRecommendationContext, 'signalsByPostId' | 'nowMs' | 'applyDiversity'> = {}
): RankablePost[] {
  return rankTrendingPostsWithBreakdown(candidates, ctx).map((r) => r.item);
}

/**
 * Explainable video & reels scorer used by both `/api/videos/recommendations`
 * and the `videos` feed (which also populates Home inline Reels & Videos shelves).
 */
export function scoreRecommendedVideoWithBreakdown(
  post: RankablePost,
  ctx: RecommendationContext,
  configOverride?: ActiveRecConfig
): ScoreBreakdown {
  const { config, enrichmentActive, semanticActive, hasCustomWeights } =
    resolveRuntimeRecConfig(configOverride);
  const cfg = config.videos;
  const sigCfg = config.signals;
  const nowMs = ctx.nowMs ?? Date.now();
  const hoursOld = computeHoursOld(post.createdAt, nowMs, 0.25);
  const signals = getSignalsForPost(post.id, ctx.signalsByPostId);

  const recency = cfg.recencyMax / (hoursOld + cfg.recencyOffsetHours);

  const postTags = collectCombinedTags(post.content, signals.aiTopics);
  let seedTagMatches = 0;
  let historyTagMatches = 0;
  for (const tag of postTags) {
    if (ctx.seedTags.has(tag)) seedTagMatches++;
    if (ctx.preferredTags.has(tag)) historyTagMatches++;
  }
  const semanticWeight = configOverride
    ? cfg.semanticMatchWeight
    : semanticActive
      ? hasCustomWeights
        ? cfg.semanticMatchWeight
        : 18
      : 0;
  const semanticBoost =
    semanticWeight > 0 && typeof signals.similarityScore === 'number' && signals.similarityScore > 0
      ? signals.similarityScore * semanticWeight
      : 0;
  const relatedTopics =
    Math.min(
      cfg.tagMatchCap,
      seedTagMatches * cfg.seedTagMatchWeight + historyTagMatches * cfg.historyTagMatchWeight
    ) + semanticBoost;

  const creatorAffinity =
    (ctx.seedAuthorId && post.authorId === ctx.seedAuthorId ? cfg.sameCreatorBoost : 0) +
    (ctx.friendIds.has(post.authorId) ? cfg.followedCreatorBoost : 0) +
    (ctx.watchedAuthorIds.has(post.authorId) ? cfg.historyCreatorBoost : 0);

  const views = Math.max(0, post.viewCount || 0);
  const weightedReactions = computeWeightedReactions(post.totalReactions || 0, post.reactionCounts);
  const commentCount = Math.max(0, post.commentCount || 0);

  const volume =
    Math.log10(1 + views) * cfg.logViewsWeight +
    Math.log1p(weightedReactions) * cfg.logReactionsWeight +
    Math.log1p(commentCount) * cfg.logCommentsWeight +
    Math.log1p(signals.savesCount) * cfg.logSavesWeight +
    Math.log1p(signals.sharesCount) * cfg.logSharesWeight;

  const engRate = computeSmoothedEngagementRate({
    views,
    weightedReactions,
    comments: commentCount,
    saves: signals.savesCount,
    shares: signals.sharesCount,
  });
  const engagementRate = engRate * cfg.engagementRateWeight;

  const smoothedCompletion = computeSmoothedWatchCompletion(
    signals.avgWatchCompletion,
    signals.watchSampleCount
  );
  const retention =
    smoothedCompletion * cfg.watchCompletionWeight +
    Math.log1p(signals.completedWatches) * cfg.logCompletedWatchesWeight;

  const velocity =
    signals.recentInteractions24h > 0
      ? Math.min(
          cfg.recentVelocityCap,
          (signals.recentInteractions24h / Math.pow(hoursOld + 2, 0.7)) * cfg.recentVelocityWeight
        )
      : 0;

  const coldStart = computeColdStartBoost(hoursOld, views, cfg.coldStartMaxBoost);
  const qualityMax = configOverride
    ? cfg.aiQualityMaxBoost
    : cfg.aiQualityMaxBoost > 0
      ? cfg.aiQualityMaxBoost
      : enrichmentActive
        ? 8
        : 0;
  const newCreatorQuality =
    qualityMax > 0 &&
    typeof signals.aiQualityScore === 'number' &&
    signals.aiQualityScore >= 60 &&
    views < sigCfg.coldStartViewThreshold * 3 &&
    hoursOld < sigCfg.coldStartWindowHours * 3
      ? ((signals.aiQualityScore - 50) / 50) * qualityMax
      : 0;

  const alreadyWatched = ctx.watchedPostIds.has(post.id) ? -cfg.alreadyWatchedPenalty : 0;
  const negativeQuality = computeNegativeQualityPenalty(signals);

  return finalizeBreakdown({
    recency,
    relatedTopics,
    creatorAffinity,
    volume,
    engagementRate,
    retention,
    velocity,
    coldStart: coldStart + newCreatorQuality,
    alreadyWatched,
    negativeQuality,
  });
}

export function scoreRecommendedVideo(
  post: RankablePost,
  ctx: RecommendationContext,
  configOverride?: ActiveRecConfig
): number {
  return scoreRecommendedVideoWithBreakdown(post, ctx, configOverride).total;
}

export function rankRecommendedVideosWithBreakdown(
  candidates: RankablePost[],
  ctx: RecommendationContext,
  excludePostId?: number | null,
  configOverride?: ActiveRecConfig
): RankedItem<RankablePost>[] {
  const { config } = resolveRuntimeRecConfig(configOverride);
  const filtered = candidates.filter((p) => {
    if (excludePostId && p.id === excludePostId) return false;
    return p.media.some((m) => m.mediaType === 'video' && Boolean(m.url));
  });

  const scored = filtered.map((item) => ({
    item,
    breakdown: scoreRecommendedVideoWithBreakdown(item, ctx, configOverride),
  }));

  const hasSeed =
    ctx.sessionSeed !== undefined && ctx.sessionSeed !== null && String(ctx.sessionSeed).length > 0;
  const ordered = hasSeed
    ? applyWeightedSessionRotation(scored, {
        sessionSeed: ctx.sessionSeed!,
        viewerId: ctx.viewerId,
        surface: 'videos',
        temperature: config.videos.sessionTemperature,
        negativeWeightFloor: config.videos.negativeWeightFloor,
        applyDiversity: ctx.applyDiversity,
        consecutiveAuthorDamping: config.videos.consecutiveAuthorDamping,
        repeatAuthorDamping: config.videos.repeatAuthorDamping,
      })
    : ctx.applyDiversity === false
      ? sortDeterministic(scored)
      : applyAuthorDiversity(scored, {
          consecutivePenalty: config.videos.consecutiveAuthorPenalty,
          repeatPenalty: config.videos.repeatAuthorPenalty,
        });

  return ordered.map((entry, idx) => ({
    item: entry.item,
    rank: idx + 1,
    score: entry.score,
    breakdown: entry.breakdown,
  }));
}

export function rankRecommendedVideos(
  candidates: RankablePost[],
  ctx: RecommendationContext,
  excludePostId?: number | null
): RankablePost[] {
  return rankRecommendedVideosWithBreakdown(candidates, ctx, excludePostId).map((r) => r.item);
}

/**
 * Explainable creator suggestion scorer balancing mutual friends, content performance,
 * followers, recent activity, profile completeness, verification, and negative quality.
 */
export function scoreCreatorSuggestionWithBreakdown(
  creator: CreatorCandidate,
  ctx: CreatorRecommendationContext = { viewerId: null },
  configOverride?: ActiveRecConfig
): ScoreBreakdown {
  const { config } = resolveRuntimeRecConfig(configOverride);
  const cfg = config.creators;
  const nowMs = ctx.nowMs ?? Date.now();

  const mutualFriends = Math.min(
    cfg.mutualFriendCap,
    Math.log1p(Math.max(0, creator.mutualCount)) * cfg.mutualFriendLogWeight
  );
  const followers = Math.log1p(Math.max(0, creator.followerCount)) * cfg.followerLogWeight;

  const contentVolume =
    Math.log10(1 + Math.max(0, creator.totalViews)) * cfg.contentViewsLogWeight +
    Math.log1p(Math.max(0, creator.totalReactions) + Math.max(0, creator.totalComments) * 1.5) *
      cfg.contentEngagementLogWeight +
    Math.log1p(Math.max(0, creator.totalSaves) + Math.max(0, creator.totalShares) * 1.2) *
      cfg.contentSavesSharesLogWeight;

  const engRate = computeSmoothedEngagementRate({
    views: creator.totalViews,
    weightedReactions: creator.totalReactions,
    comments: creator.totalComments,
    saves: creator.totalSaves,
    shares: creator.totalShares,
  });
  const contentEngagementRate =
    creator.postCount > 0 ? engRate * cfg.contentEngagementRateWeight : 0;

  const recentPosting = Math.min(
    cfg.recentPostsCap,
    Math.max(0, creator.recentPostCount14d) * cfg.recentPostsWeight
  );

  const lastSeenHoursAgo = computeHoursOld(creator.lastSeenAt, nowMs, 0.1);
  const activity =
    cfg.recentActivityMaxBoost *
    Math.pow(0.5, lastSeenHoursAgo / Math.max(1, cfg.recentActivityHalfLifeHours));

  const profileCompleteness =
    (creator.avatarUrl.trim() ? cfg.profileAvatarBoost : 0) +
    (creator.bio.trim() ? cfg.profileBioBoost : 0);

  const verified = creator.isVerified ? cfg.verifiedBoost : 0;

  const accountAgeHours = computeHoursOld(creator.createdAt, nowMs, 0.1);
  const coldStart =
    accountAgeHours < cfg.coldStartNewCreatorWindowHours && creator.postCount === 0
      ? cfg.coldStartNewCreatorBoost * (1 - accountAgeHours / cfg.coldStartNewCreatorWindowHours)
      : 0;

  const negativeQuality = -Math.min(
    cfg.reportPenaltyCap,
    Math.max(0, creator.reportsCount) * cfg.reportPenaltyPerEvent
  );

  return finalizeBreakdown({
    mutualFriends,
    followers,
    contentVolume,
    contentEngagementRate,
    recentPosting,
    activity,
    profileCompleteness,
    verified,
    coldStart,
    negativeQuality,
  });
}

export function scoreCreatorSuggestion(
  creator: CreatorCandidate,
  ctx: CreatorRecommendationContext = { viewerId: null },
  configOverride?: ActiveRecConfig
): number {
  return scoreCreatorSuggestionWithBreakdown(creator, ctx, configOverride).total;
}

export function rankCreatorSuggestionsWithBreakdown(
  candidates: CreatorCandidate[],
  ctx: CreatorRecommendationContext = { viewerId: null },
  configOverride?: ActiveRecConfig
): RankedItem<CreatorCandidate>[] {
  const { config } = resolveRuntimeRecConfig(configOverride);
  const rawScored = candidates
    .filter((c) => !(ctx.viewerId && c.id === ctx.viewerId))
    .map((item) => ({
      item,
      breakdown: scoreCreatorSuggestionWithBreakdown(item, ctx, configOverride),
    }));

  const hasSeed =
    ctx.sessionSeed !== undefined && ctx.sessionSeed !== null && String(ctx.sessionSeed).length > 0;
  const ordered = hasSeed
    ? applyWeightedSessionRotation(rawScored, {
        sessionSeed: ctx.sessionSeed!,
        viewerId: ctx.viewerId,
        surface: 'creators',
        temperature: config.creators.sessionTemperature,
        applyDiversity: false,
      })
    : rawScored
        .sort((a, b) => {
          if (b.breakdown.baseScore !== a.breakdown.baseScore) {
            return b.breakdown.baseScore - a.breakdown.baseScore;
          }
          if (b.item.followerCount !== a.item.followerCount) {
            return b.item.followerCount - a.item.followerCount;
          }
          const aTime = new Date(a.item.createdAt).getTime() || 0;
          const bTime = new Date(b.item.createdAt).getTime() || 0;
          if (bTime !== aTime) return bTime - aTime;
          return b.item.id - a.item.id;
        })
        .map((entry) => ({
          item: entry.item,
          score: entry.breakdown.baseScore,
          breakdown: entry.breakdown,
        }));

  return ordered.map((entry, idx) => ({
    item: entry.item,
    rank: idx + 1,
    score: entry.score,
    breakdown: entry.breakdown,
  }));
}

export function rankCreatorSuggestions(
  candidates: CreatorCandidate[],
  ctx: CreatorRecommendationContext = { viewerId: null }
): CreatorCandidate[] {
  return rankCreatorSuggestionsWithBreakdown(candidates, ctx).map((r) => r.item);
}

