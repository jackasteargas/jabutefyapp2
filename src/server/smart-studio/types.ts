export type SensitivityPreset = 'lenient' | 'balanced' | 'strict' | 'custom';
export type SmartSafetyAction = 'flag_for_review' | 'auto_hide';
export type SmartSafetyCategoryKey =
  | 'hate_harassment'
  | 'explicit_violent'
  | 'scam_phishing_spam'
  | 'custom_rules';

export interface SmartCategoryPolicy {
  enabled: boolean;
  defaultAction: SmartSafetyAction;
}

export interface SmartStudioSettings {
  /** Master kill-switch. Must stay false until an admin explicitly turns testing on. */
  masterEnabled: boolean;
  /** Real-time automated screening on new posts and batch scans. */
  autoDetectionEnabled: boolean;
  /** Topic auto-tagging and new-creator quality boost inside feeds/videos. */
  rankingEnrichmentEnabled: boolean;
  /** Semantic similarity matching across post meaning & viewer interests. */
  vectorSearchEnabled: boolean;
  /** Enables live admin slider overrides instead of baseline static weights. */
  customWeightsEnabled: boolean;
  sensitivityPreset: SensitivityPreset;
  /** Minimum confidence [0.35 - 0.95] to flag a post for review. Balanced default = 0.68. */
  confidenceThreshold: number;
  /** Confidence threshold [0.55 - 0.99] at which high/critical hits auto-hide immediately. */
  autoHideConfidence: number;
  /** Inspect attached images and video thumbnails alongside text & links. */
  scanImagesAndThumbnails: boolean;
  categories: Record<SmartSafetyCategoryKey, SmartCategoryPolicy>;
  updatedAt: string;
}

export interface EditableRankingWeights {
  signals: {
    hidePenaltyPerEvent: number;
    reportPenaltyPerEvent: number;
    coldStartWindowHours: number;
    coldStartViewThreshold: number;
  };
  feed: {
    friendAuthorBoost: number;
    followedAuthorBoost: number;
    engagedAuthorBoost: number;
    preferredTagBoostPerMatch: number;
    semanticMatchWeight: number;
    recencyMax: number;
    recencyOffsetHours: number;
    logViewsWeight: number;
    logReactionsWeight: number;
    logCommentsWeight: number;
    logSavesWeight: number;
    logSharesWeight: number;
    engagementRateWeight: number;
    recentVelocityWeight: number;
    videoCompletionWeight: number;
    coldStartMaxBoost: number;
    aiQualityMaxBoost: number;
    consecutiveAuthorPenalty: number;
    repeatAuthorPenalty: number;
  };
  trending: {
    offsetHours: number;
    gravity: number;
    viewsLogWeight: number;
    reactionWeight: number;
    commentWeight: number;
    saveWeight: number;
    shareWeight: number;
    recentInteractionBonus: number;
    engagementRateWeight: number;
    videoCompletionWeight: number;
    coldStartMaxBoost: number;
    consecutiveAuthorPenalty: number;
  };
  videos: {
    recencyMax: number;
    seedTagMatchWeight: number;
    historyTagMatchWeight: number;
    semanticMatchWeight: number;
    followedCreatorBoost: number;
    logViewsWeight: number;
    engagementRateWeight: number;
    watchCompletionWeight: number;
    recentVelocityWeight: number;
    coldStartMaxBoost: number;
    aiQualityMaxBoost: number;
    alreadyWatchedPenalty: number;
    consecutiveAuthorPenalty: number;
  };
  creators: {
    mutualFriendLogWeight: number;
    followerLogWeight: number;
    contentEngagementLogWeight: number;
    contentEngagementRateWeight: number;
    recentActivityMaxBoost: number;
    verifiedBoost: number;
    coldStartNewCreatorBoost: number;
    reportPenaltyPerEvent: number;
  };
}

export interface SmartDetectionOutcome {
  executed: boolean;
  bypassed: boolean;
  decision: 'allow' | 'flag_for_review' | 'auto_hide';
  moderationStatus: 'approved' | 'flagged' | 'hidden';
  severity: 'low' | 'medium' | 'high' | 'critical';
  confidence: number;
  categories: string[];
  reason: string;
  matchedSnippet: string;
  topics: string[];
  qualityScore: number | null;
}

export interface RankingAdvisorSuggestion {
  id: string;
  title: string;
  surface: 'feed' | 'trending' | 'videos' | 'creators' | 'all';
  summary: string;
  rationale: string;
  changes: Array<{
    surface: keyof EditableRankingWeights;
    parameter: string;
    label: string;
    currentValue: number;
    suggestedValue: number;
  }>;
}

export interface SmartAdvisorHistory {
  generatedAt: string;
  metricsSummary: {
    samplePosts: number;
    avgEngagementRatePct: number;
    avgVideoCompletionPct: number;
    openReportsCount: number;
    newCreatorSharePct: number;
    topTopics: string[];
  };
  suggestions: RankingAdvisorSuggestion[];
}
