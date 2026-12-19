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
  masterEnabled: boolean;
  autoDetectionEnabled: boolean;
  rankingEnrichmentEnabled: boolean;
  vectorSearchEnabled: boolean;
  customWeightsEnabled: boolean;
  sensitivityPreset: SensitivityPreset;
  confidenceThreshold: number;
  autoHideConfidence: number;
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

export interface RankingPreviewItem {
  id: number;
  title: string;
  authorUsername: string;
  baselineRank: number;
  proposedRank: number;
  delta: number;
  baselineScore: number;
  proposedScore: number;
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

export interface SmartStudioStateResponse {
  engineAvailable: boolean;
  settings: SmartStudioSettings;
  weights: EditableRankingWeights;
  defaultWeights: EditableRankingWeights;
  advisorHistory: SmartAdvisorHistory | null;
  metricsSummary: SmartAdvisorHistory['metricsSummary'];
  vectorStats?: {
    indexedPosts: number;
    totalPosts: number;
  };
}

export interface DryRunScanOutcome {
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
