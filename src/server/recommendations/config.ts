/**
 * Single source of truth for all recommendation ranking weights, decay curves,
 * smoothing priors, cold-start windows, and diversity penalties.
 *
 * Edit values here and run `npm.cmd run rec:simulate` to inspect how rankings shift.
 */
export const RECOMMENDATION_CONFIG = {
  /** Shared engagement & negative-quality signal weights. */
  signals: {
    /** Bayesian smoothing prior added to views when computing engagement rate (prevents 1-view 100% rate spikes). */
    engagementRateViewPrior: 25,
    /** Upper bound on smoothed engagement rate so extreme anomalies cannot blow up scores. */
    engagementRateCap: 0.65,
    /** Relative weights for weighted interactions (used in engagement rate & velocity). */
    interactionWeights: {
      reaction: 1.0,
      comment: 2.0,
      save: 2.5,
      share: 3.0,
    },
    /** Per-reaction-type multiplier when reactionCounts breakdown is available. */
    reactionTypeMultipliers: {
      like: 1.0,
      love: 1.2,
      care: 1.2,
      wow: 1.15,
      haha: 1.1,
      sad: 0.8,
      angry: 0.7,
    } as Record<string, number>,
    /** Minimum watch samples needed for full confidence in average watch completion. */
    watchCompletionSamplePrior: 3,
    /** Penalty per global hide event (negative feedback). */
    hidePenaltyPerEvent: 4.5,
    hidePenaltyCap: 36,
    /** Penalty per non-dismissed report event. */
    reportPenaltyPerEvent: 7.5,
    reportPenaltyCap: 45,
    /** Hours within which low-view posts receive a deterministic cold-start boost. */
    coldStartWindowHours: 24,
    /** Below this view count, new posts receive a tapering cold-start boost. */
    coldStartViewThreshold: 30,
  },

  /** Home "For you" / "home" / "suggested" post feed ranking. */
  feed: {
    /** Pin viewer's own freshly created posts so publishing feels immediate. */
    freshSelfPostWindowMs: 15 * 60_000,
    freshSelfPostPinScore: 10_000,
    selfAuthorBoost: 8,
    friendAuthorBoost: 12,
    followedAuthorBoost: 10,
    /** Boost for creators the viewer previously reacted to, commented on, or saved. */
    engagedAuthorBoost: 9,
    preferredTagBoostPerMatch: 4,
    preferredTagBoostCap: 12,

    /** Mild hyperbolic recency preference so older strong content (1 day / 1 week+) still surfaces. */
    recencyMax: 14,
    recencyOffsetHours: 6,

    /** Volume performance weights (log-scaled so viral hits don't starve everything else). */
    logViewsWeight: 4.5,
    logReactionsWeight: 6.0,
    logCommentsWeight: 7.5,
    logSavesWeight: 8.5,
    logSharesWeight: 9.0,
    /** Smoothed engagement rate multiplier (rate in 0..engagementRateCap). */
    engagementRateWeight: 42,
    /** Velocity boost from recent engagement (last 24h) weighted by post age. */
    recentVelocityWeight: 6.0,
    recentVelocityCap: 22,
    /** Gentle boost for strong video watch retention on video posts appearing in the main feed. */
    videoCompletionWeight: 12,
    /** Cold-start boost peak (tapers linearly to 0 as age or views grow). */
    coldStartMaxBoost: 10,

    /**
     * Softmax temperature for per-viewer / per-refresh weighted rotation (when sessionSeed is set).
     * Higher = more surprising mixing across 1h / 1d / 1w posts; lower = stricter score order.
     */
    sessionTemperature: 42,
    /** Minimum score multiplier applied to heavily reported/hidden items during rotation. */
    negativeWeightFloor: 0.01,

    /** Diversity reranking penalties to prevent back-to-back clustering of the same creator. */
    consecutiveAuthorPenalty: 18,
    repeatAuthorPenalty: 6,
    /** Multiplicative author-diversity damping used during seeded weighted rotation. */
    consecutiveAuthorDamping: 0.25,
    repeatAuthorDamping: 0.65,
  },

  /** Trending feed ranking (freshness velocity + high-intent momentum). */
  trending: {
    /** Hours offset in denominator (hoursOld + offsetHours)^gravity. */
    offsetHours: 2,
    gravity: 0.9,
    /** Base interaction volume weights inside velocity numerator. */
    viewsLogWeight: 3.0,
    reactionWeight: 2.0,
    commentWeight: 3.5,
    saveWeight: 4.0,
    shareWeight: 4.5,
    /** Extra boost for interactions recorded within the last 24 hours. */
    recentInteractionBonus: 2.5,
    /** Smoothed engagement rate multiplier added on top of velocity. */
    engagementRateWeight: 18,
    /** Retention bonus for videos trending with strong completion rate. */
    videoCompletionWeight: 10,
    /** Dampening on cold-start items (trending should favor real momentum, minimal boost). */
    coldStartMaxBoost: 3,
    /** Author diversity spread so trending doesn't become one creator's timeline. */
    consecutiveAuthorPenalty: 12,
    repeatAuthorPenalty: 4,
  },

  /** Video / Reels recommendations ("Up Next" + `videos` feed powering Reels & inline shelves). */
  videos: {
    recencyMax: 10,
    recencyOffsetHours: 6,

    /** Relevance & personalization. */
    seedTagMatchWeight: 16,
    historyTagMatchWeight: 8,
    tagMatchCap: 40,
    sameCreatorBoost: 12,
    followedCreatorBoost: 16,
    historyCreatorBoost: 7,

    /** Performance & retention. */
    logViewsWeight: 6.5,
    logReactionsWeight: 6.0,
    logCommentsWeight: 7.0,
    logSavesWeight: 9.0,
    logSharesWeight: 9.5,
    engagementRateWeight: 38,
    watchCompletionWeight: 26,
    logCompletedWatchesWeight: 6.5,
    recentVelocityWeight: 5.5,
    recentVelocityCap: 20,

    /** Quality & cold-start. */
    coldStartMaxBoost: 9,
    alreadyWatchedPenalty: 12,

    /** Softmax temperature for per-viewer / per-refresh video rotation (when sessionSeed is set). */
    sessionTemperature: 38,
    negativeWeightFloor: 0.01,

    /** Diversity reranking. */
    consecutiveAuthorPenalty: 14,
    repeatAuthorPenalty: 5,
    consecutiveAuthorDamping: 0.25,
    repeatAuthorDamping: 0.65,
  },

  /** Creator / People suggestions (`/api/users/suggestions`). */
  creators: {
    /** Balanced: social graph + content performance + followers + activity + completeness. */
    mutualFriendLogWeight: 14,
    mutualFriendCap: 30,
    followerLogWeight: 7.5,
    contentViewsLogWeight: 4.5,
    contentEngagementLogWeight: 7.0,
    contentSavesSharesLogWeight: 6.5,
    contentEngagementRateWeight: 28,
    recentPostsWeight: 4.0,
    recentPostsCap: 16,
    recentActivityMaxBoost: 10,
    recentActivityHalfLifeHours: 48,
    profileAvatarBoost: 5,
    profileBioBoost: 4,
    verifiedBoost: 6,
    reportPenaltyPerEvent: 20,
    reportPenaltyCap: 120,
    coldStartNewCreatorWindowHours: 72,
    coldStartNewCreatorBoost: 5,
    /** Softmax temperature for rotating creator suggestions per user / per refresh. */
    sessionTemperature: 35,
  },
} as const;

export type RecommendationConfig = typeof RECOMMENDATION_CONFIG;
