import { eq } from 'drizzle-orm';
import { db, isDatabaseConfigured } from '../../db/index.ts';
import { systemSettings } from '../../db/schema.ts';
import { RECOMMENDATION_CONFIG } from '../recommendations/config.ts';
import type {
  EditableRankingWeights,
  SensitivityPreset,
  SmartAdvisorHistory,
  SmartSafetyAction,
  SmartStudioSettings,
} from './types.ts';

const SETTINGS_KEY = 'smart_studio_settings';
const WEIGHTS_KEY = 'smart_studio_weights';
const ADVISOR_KEY = 'smart_studio_advisor_history';
const CACHE_TTL_MS = 15_000;

export const SENSITIVITY_THRESHOLDS: Record<
  Exclude<SensitivityPreset, 'custom'>,
  { confidenceThreshold: number; autoHideConfidence: number }
> = {
  lenient: { confidenceThreshold: 0.8, autoHideConfidence: 0.92 },
  balanced: { confidenceThreshold: 0.68, autoHideConfidence: 0.86 },
  strict: { confidenceThreshold: 0.52, autoHideConfidence: 0.76 },
};

export const DEFAULT_SMART_STUDIO_SETTINGS: SmartStudioSettings = {
  masterEnabled: false,
  autoDetectionEnabled: false,
  rankingEnrichmentEnabled: false,
  vectorSearchEnabled: false,
  customWeightsEnabled: false,
  sensitivityPreset: 'balanced',
  confidenceThreshold: 0.68,
  autoHideConfidence: 0.86,
  scanImagesAndThumbnails: true,
  categories: {
    hate_harassment: { enabled: true, defaultAction: 'auto_hide' },
    explicit_violent: { enabled: true, defaultAction: 'auto_hide' },
    scam_phishing_spam: { enabled: true, defaultAction: 'flag_for_review' },
    custom_rules: { enabled: true, defaultAction: 'flag_for_review' },
  },
  updatedAt: new Date(0).toISOString(),
};

export const DEFAULT_RANKING_WEIGHTS: EditableRankingWeights = {
  signals: {
    hidePenaltyPerEvent: RECOMMENDATION_CONFIG.signals.hidePenaltyPerEvent,
    reportPenaltyPerEvent: RECOMMENDATION_CONFIG.signals.reportPenaltyPerEvent,
    coldStartWindowHours: RECOMMENDATION_CONFIG.signals.coldStartWindowHours,
    coldStartViewThreshold: RECOMMENDATION_CONFIG.signals.coldStartViewThreshold,
  },
  feed: {
    friendAuthorBoost: RECOMMENDATION_CONFIG.feed.friendAuthorBoost,
    followedAuthorBoost: RECOMMENDATION_CONFIG.feed.followedAuthorBoost,
    engagedAuthorBoost: RECOMMENDATION_CONFIG.feed.engagedAuthorBoost,
    preferredTagBoostPerMatch: RECOMMENDATION_CONFIG.feed.preferredTagBoostPerMatch,
    semanticMatchWeight: 18,
    recencyMax: RECOMMENDATION_CONFIG.feed.recencyMax,
    recencyOffsetHours: RECOMMENDATION_CONFIG.feed.recencyOffsetHours,
    logViewsWeight: RECOMMENDATION_CONFIG.feed.logViewsWeight,
    logReactionsWeight: RECOMMENDATION_CONFIG.feed.logReactionsWeight,
    logCommentsWeight: RECOMMENDATION_CONFIG.feed.logCommentsWeight,
    logSavesWeight: RECOMMENDATION_CONFIG.feed.logSavesWeight,
    logSharesWeight: RECOMMENDATION_CONFIG.feed.logSharesWeight,
    engagementRateWeight: RECOMMENDATION_CONFIG.feed.engagementRateWeight,
    recentVelocityWeight: RECOMMENDATION_CONFIG.feed.recentVelocityWeight,
    videoCompletionWeight: RECOMMENDATION_CONFIG.feed.videoCompletionWeight,
    coldStartMaxBoost: RECOMMENDATION_CONFIG.feed.coldStartMaxBoost,
    aiQualityMaxBoost: 8,
    consecutiveAuthorPenalty: RECOMMENDATION_CONFIG.feed.consecutiveAuthorPenalty,
    repeatAuthorPenalty: RECOMMENDATION_CONFIG.feed.repeatAuthorPenalty,
  },
  trending: {
    offsetHours: RECOMMENDATION_CONFIG.trending.offsetHours,
    gravity: RECOMMENDATION_CONFIG.trending.gravity,
    viewsLogWeight: RECOMMENDATION_CONFIG.trending.viewsLogWeight,
    reactionWeight: RECOMMENDATION_CONFIG.trending.reactionWeight,
    commentWeight: RECOMMENDATION_CONFIG.trending.commentWeight,
    saveWeight: RECOMMENDATION_CONFIG.trending.saveWeight,
    shareWeight: RECOMMENDATION_CONFIG.trending.shareWeight,
    recentInteractionBonus: RECOMMENDATION_CONFIG.trending.recentInteractionBonus,
    engagementRateWeight: RECOMMENDATION_CONFIG.trending.engagementRateWeight,
    videoCompletionWeight: RECOMMENDATION_CONFIG.trending.videoCompletionWeight,
    coldStartMaxBoost: RECOMMENDATION_CONFIG.trending.coldStartMaxBoost,
    consecutiveAuthorPenalty: RECOMMENDATION_CONFIG.trending.consecutiveAuthorPenalty,
  },
  videos: {
    recencyMax: RECOMMENDATION_CONFIG.videos.recencyMax,
    seedTagMatchWeight: RECOMMENDATION_CONFIG.videos.seedTagMatchWeight,
    historyTagMatchWeight: RECOMMENDATION_CONFIG.videos.historyTagMatchWeight,
    semanticMatchWeight: 18,
    followedCreatorBoost: RECOMMENDATION_CONFIG.videos.followedCreatorBoost,
    logViewsWeight: RECOMMENDATION_CONFIG.videos.logViewsWeight,
    engagementRateWeight: RECOMMENDATION_CONFIG.videos.engagementRateWeight,
    watchCompletionWeight: RECOMMENDATION_CONFIG.videos.watchCompletionWeight,
    recentVelocityWeight: RECOMMENDATION_CONFIG.videos.recentVelocityWeight,
    coldStartMaxBoost: RECOMMENDATION_CONFIG.videos.coldStartMaxBoost,
    aiQualityMaxBoost: 8,
    alreadyWatchedPenalty: RECOMMENDATION_CONFIG.videos.alreadyWatchedPenalty,
    consecutiveAuthorPenalty: RECOMMENDATION_CONFIG.videos.consecutiveAuthorPenalty,
  },
  creators: {
    mutualFriendLogWeight: RECOMMENDATION_CONFIG.creators.mutualFriendLogWeight,
    followerLogWeight: RECOMMENDATION_CONFIG.creators.followerLogWeight,
    contentEngagementLogWeight: RECOMMENDATION_CONFIG.creators.contentEngagementLogWeight,
    contentEngagementRateWeight: RECOMMENDATION_CONFIG.creators.contentEngagementRateWeight,
    recentActivityMaxBoost: RECOMMENDATION_CONFIG.creators.recentActivityMaxBoost,
    verifiedBoost: RECOMMENDATION_CONFIG.creators.verifiedBoost,
    coldStartNewCreatorBoost: RECOMMENDATION_CONFIG.creators.coldStartNewCreatorBoost,
    reportPenaltyPerEvent: RECOMMENDATION_CONFIG.creators.reportPenaltyPerEvent,
  },
};

let settingsCache: { value: SmartStudioSettings; expiresAt: number } | null = null;
let weightsCache: { value: EditableRankingWeights; expiresAt: number } | null = null;

function clampNum(raw: unknown, fallback: number, min: number, max: number): number {
  const n = typeof raw === 'number' ? raw : Number(raw);
  if (!Number.isFinite(n)) return fallback;
  return Math.min(max, Math.max(min, Math.round(n * 100) / 100));
}

function normalizeAction(raw: unknown, fallback: SmartSafetyAction): SmartSafetyAction {
  return raw === 'auto_hide' || raw === 'flag_for_review' ? raw : fallback;
}

export function normalizeSmartStudioSettings(raw: Partial<SmartStudioSettings> | null | undefined): SmartStudioSettings {
  const d = DEFAULT_SMART_STUDIO_SETTINGS;
  const preset: SensitivityPreset =
    raw?.sensitivityPreset === 'lenient' ||
    raw?.sensitivityPreset === 'balanced' ||
    raw?.sensitivityPreset === 'strict' ||
    raw?.sensitivityPreset === 'custom'
      ? raw.sensitivityPreset
      : d.sensitivityPreset;

  const presetValues =
    preset !== 'custom' ? SENSITIVITY_THRESHOLDS[preset] : null;

  const confidenceThreshold = presetValues
    ? presetValues.confidenceThreshold
    : clampNum(raw?.confidenceThreshold, d.confidenceThreshold, 0.35, 0.95);
  const autoHideConfidence = presetValues
    ? presetValues.autoHideConfidence
    : Math.max(
        confidenceThreshold + 0.05,
        clampNum(raw?.autoHideConfidence, d.autoHideConfidence, 0.5, 0.99)
      );

  return {
    masterEnabled: typeof raw?.masterEnabled === 'boolean' ? raw.masterEnabled : d.masterEnabled,
    autoDetectionEnabled:
      typeof raw?.autoDetectionEnabled === 'boolean' ? raw.autoDetectionEnabled : d.autoDetectionEnabled,
    rankingEnrichmentEnabled:
      typeof raw?.rankingEnrichmentEnabled === 'boolean'
        ? raw.rankingEnrichmentEnabled
        : d.rankingEnrichmentEnabled,
    vectorSearchEnabled:
      typeof raw?.vectorSearchEnabled === 'boolean'
        ? raw.vectorSearchEnabled
        : d.vectorSearchEnabled,
    customWeightsEnabled:
      typeof raw?.customWeightsEnabled === 'boolean' ? raw.customWeightsEnabled : d.customWeightsEnabled,
    sensitivityPreset: preset,
    confidenceThreshold,
    autoHideConfidence: Math.min(0.99, autoHideConfidence),
    scanImagesAndThumbnails:
      typeof raw?.scanImagesAndThumbnails === 'boolean'
        ? raw.scanImagesAndThumbnails
        : d.scanImagesAndThumbnails,
    categories: {
      hate_harassment: {
        enabled:
          typeof raw?.categories?.hate_harassment?.enabled === 'boolean'
            ? raw.categories.hate_harassment.enabled
            : d.categories.hate_harassment.enabled,
        defaultAction: normalizeAction(
          raw?.categories?.hate_harassment?.defaultAction,
          d.categories.hate_harassment.defaultAction
        ),
      },
      explicit_violent: {
        enabled:
          typeof raw?.categories?.explicit_violent?.enabled === 'boolean'
            ? raw.categories.explicit_violent.enabled
            : d.categories.explicit_violent.enabled,
        defaultAction: normalizeAction(
          raw?.categories?.explicit_violent?.defaultAction,
          d.categories.explicit_violent.defaultAction
        ),
      },
      scam_phishing_spam: {
        enabled:
          typeof raw?.categories?.scam_phishing_spam?.enabled === 'boolean'
            ? raw.categories.scam_phishing_spam.enabled
            : d.categories.scam_phishing_spam.enabled,
        defaultAction: normalizeAction(
          raw?.categories?.scam_phishing_spam?.defaultAction,
          d.categories.scam_phishing_spam.defaultAction
        ),
      },
      custom_rules: {
        enabled:
          typeof raw?.categories?.custom_rules?.enabled === 'boolean'
            ? raw.categories.custom_rules.enabled
            : d.categories.custom_rules.enabled,
        defaultAction: normalizeAction(
          raw?.categories?.custom_rules?.defaultAction,
          d.categories.custom_rules.defaultAction
        ),
      },
    },
    updatedAt: typeof raw?.updatedAt === 'string' && raw.updatedAt ? raw.updatedAt : new Date().toISOString(),
  };
}

export function normalizeRankingWeights(
  raw: Partial<{
    signals: Partial<EditableRankingWeights['signals']>;
    feed: Partial<EditableRankingWeights['feed']>;
    trending: Partial<EditableRankingWeights['trending']>;
    videos: Partial<EditableRankingWeights['videos']>;
    creators: Partial<EditableRankingWeights['creators']>;
  }> | null | undefined
): EditableRankingWeights {
  const d = DEFAULT_RANKING_WEIGHTS;
  return {
    signals: {
      hidePenaltyPerEvent: clampNum(raw?.signals?.hidePenaltyPerEvent, d.signals.hidePenaltyPerEvent, 0, 20),
      reportPenaltyPerEvent: clampNum(raw?.signals?.reportPenaltyPerEvent, d.signals.reportPenaltyPerEvent, 0, 30),
      coldStartWindowHours: clampNum(raw?.signals?.coldStartWindowHours, d.signals.coldStartWindowHours, 1, 168),
      coldStartViewThreshold: clampNum(raw?.signals?.coldStartViewThreshold, d.signals.coldStartViewThreshold, 5, 500),
    },
    feed: {
      friendAuthorBoost: clampNum(raw?.feed?.friendAuthorBoost, d.feed.friendAuthorBoost, 0, 40),
      followedAuthorBoost: clampNum(raw?.feed?.followedAuthorBoost, d.feed.followedAuthorBoost, 0, 40),
      engagedAuthorBoost: clampNum(raw?.feed?.engagedAuthorBoost, d.feed.engagedAuthorBoost, 0, 40),
      preferredTagBoostPerMatch: clampNum(raw?.feed?.preferredTagBoostPerMatch, d.feed.preferredTagBoostPerMatch, 0, 20),
      semanticMatchWeight: clampNum(raw?.feed?.semanticMatchWeight, d.feed.semanticMatchWeight, 0, 45),
      recencyMax: clampNum(raw?.feed?.recencyMax, d.feed.recencyMax, 0, 50),
      recencyOffsetHours: clampNum(raw?.feed?.recencyOffsetHours, d.feed.recencyOffsetHours, 0.5, 48),
      logViewsWeight: clampNum(raw?.feed?.logViewsWeight, d.feed.logViewsWeight, 0, 25),
      logReactionsWeight: clampNum(raw?.feed?.logReactionsWeight, d.feed.logReactionsWeight, 0, 25),
      logCommentsWeight: clampNum(raw?.feed?.logCommentsWeight, d.feed.logCommentsWeight, 0, 25),
      logSavesWeight: clampNum(raw?.feed?.logSavesWeight, d.feed.logSavesWeight, 0, 25),
      logSharesWeight: clampNum(raw?.feed?.logSharesWeight, d.feed.logSharesWeight, 0, 25),
      engagementRateWeight: clampNum(raw?.feed?.engagementRateWeight, d.feed.engagementRateWeight, 0, 100),
      recentVelocityWeight: clampNum(raw?.feed?.recentVelocityWeight, d.feed.recentVelocityWeight, 0, 25),
      videoCompletionWeight: clampNum(raw?.feed?.videoCompletionWeight, d.feed.videoCompletionWeight, 0, 50),
      coldStartMaxBoost: clampNum(raw?.feed?.coldStartMaxBoost, d.feed.coldStartMaxBoost, 0, 40),
      aiQualityMaxBoost: clampNum(raw?.feed?.aiQualityMaxBoost, d.feed.aiQualityMaxBoost, 0, 30),
      consecutiveAuthorPenalty: clampNum(raw?.feed?.consecutiveAuthorPenalty, d.feed.consecutiveAuthorPenalty, 0, 50),
      repeatAuthorPenalty: clampNum(raw?.feed?.repeatAuthorPenalty, d.feed.repeatAuthorPenalty, 0, 25),
    },
    trending: {
      offsetHours: clampNum(raw?.trending?.offsetHours, d.trending.offsetHours, 0.5, 24),
      gravity: clampNum(raw?.trending?.gravity, d.trending.gravity, 0.2, 2.5),
      viewsLogWeight: clampNum(raw?.trending?.viewsLogWeight, d.trending.viewsLogWeight, 0, 20),
      reactionWeight: clampNum(raw?.trending?.reactionWeight, d.trending.reactionWeight, 0, 20),
      commentWeight: clampNum(raw?.trending?.commentWeight, d.trending.commentWeight, 0, 20),
      saveWeight: clampNum(raw?.trending?.saveWeight, d.trending.saveWeight, 0, 20),
      shareWeight: clampNum(raw?.trending?.shareWeight, d.trending.shareWeight, 0, 20),
      recentInteractionBonus: clampNum(raw?.trending?.recentInteractionBonus, d.trending.recentInteractionBonus, 0, 20),
      engagementRateWeight: clampNum(raw?.trending?.engagementRateWeight, d.trending.engagementRateWeight, 0, 60),
      videoCompletionWeight: clampNum(raw?.trending?.videoCompletionWeight, d.trending.videoCompletionWeight, 0, 40),
      coldStartMaxBoost: clampNum(raw?.trending?.coldStartMaxBoost, d.trending.coldStartMaxBoost, 0, 25),
      consecutiveAuthorPenalty: clampNum(raw?.trending?.consecutiveAuthorPenalty, d.trending.consecutiveAuthorPenalty, 0, 40),
    },
    videos: {
      recencyMax: clampNum(raw?.videos?.recencyMax, d.videos.recencyMax, 0, 40),
      seedTagMatchWeight: clampNum(raw?.videos?.seedTagMatchWeight, d.videos.seedTagMatchWeight, 0, 40),
      historyTagMatchWeight: clampNum(raw?.videos?.historyTagMatchWeight, d.videos.historyTagMatchWeight, 0, 30),
      semanticMatchWeight: clampNum(raw?.videos?.semanticMatchWeight, d.videos.semanticMatchWeight, 0, 45),
      followedCreatorBoost: clampNum(raw?.videos?.followedCreatorBoost, d.videos.followedCreatorBoost, 0, 40),
      logViewsWeight: clampNum(raw?.videos?.logViewsWeight, d.videos.logViewsWeight, 0, 25),
      engagementRateWeight: clampNum(raw?.videos?.engagementRateWeight, d.videos.engagementRateWeight, 0, 100),
      watchCompletionWeight: clampNum(raw?.videos?.watchCompletionWeight, d.videos.watchCompletionWeight, 0, 60),
      recentVelocityWeight: clampNum(raw?.videos?.recentVelocityWeight, d.videos.recentVelocityWeight, 0, 25),
      coldStartMaxBoost: clampNum(raw?.videos?.coldStartMaxBoost, d.videos.coldStartMaxBoost, 0, 40),
      aiQualityMaxBoost: clampNum(raw?.videos?.aiQualityMaxBoost, d.videos.aiQualityMaxBoost, 0, 30),
      alreadyWatchedPenalty: clampNum(raw?.videos?.alreadyWatchedPenalty, d.videos.alreadyWatchedPenalty, 0, 40),
      consecutiveAuthorPenalty: clampNum(raw?.videos?.consecutiveAuthorPenalty, d.videos.consecutiveAuthorPenalty, 0, 40),
    },
    creators: {
      mutualFriendLogWeight: clampNum(raw?.creators?.mutualFriendLogWeight, d.creators.mutualFriendLogWeight, 0, 40),
      followerLogWeight: clampNum(raw?.creators?.followerLogWeight, d.creators.followerLogWeight, 0, 30),
      contentEngagementLogWeight: clampNum(raw?.creators?.contentEngagementLogWeight, d.creators.contentEngagementLogWeight, 0, 30),
      contentEngagementRateWeight: clampNum(raw?.creators?.contentEngagementRateWeight, d.creators.contentEngagementRateWeight, 0, 80),
      recentActivityMaxBoost: clampNum(raw?.creators?.recentActivityMaxBoost, d.creators.recentActivityMaxBoost, 0, 30),
      verifiedBoost: clampNum(raw?.creators?.verifiedBoost, d.creators.verifiedBoost, 0, 25),
      coldStartNewCreatorBoost: clampNum(raw?.creators?.coldStartNewCreatorBoost, d.creators.coldStartNewCreatorBoost, 0, 25),
      reportPenaltyPerEvent: clampNum(raw?.creators?.reportPenaltyPerEvent, d.creators.reportPenaltyPerEvent, 0, 60),
    },
  };
}

export function invalidateSmartStudioCache() {
  settingsCache = null;
  weightsCache = null;
}

export async function getSmartStudioSettings(): Promise<SmartStudioSettings> {
  if (settingsCache && Date.now() < settingsCache.expiresAt) {
    return settingsCache.value;
  }
  if (!isDatabaseConfigured) {
    return DEFAULT_SMART_STUDIO_SETTINGS;
  }
  try {
    const rows = await db
      .select()
      .from(systemSettings)
      .where(eq(systemSettings.key, SETTINGS_KEY))
      .limit(1);
    const parsed = rows[0]?.value ? JSON.parse(rows[0].value) : null;
    const normalized = normalizeSmartStudioSettings(parsed);
    settingsCache = { value: normalized, expiresAt: Date.now() + CACHE_TTL_MS };
    return normalized;
  } catch {
    return DEFAULT_SMART_STUDIO_SETTINGS;
  }
}

export async function saveSmartStudioSettings(
  nextPartial: Partial<SmartStudioSettings>
): Promise<SmartStudioSettings> {
  const current = await getSmartStudioSettings();
  const merged = normalizeSmartStudioSettings({
    ...current,
    ...nextPartial,
    categories: {
      ...current.categories,
      ...(nextPartial.categories || {}),
    },
    updatedAt: new Date().toISOString(),
  });
  if (isDatabaseConfigured) {
    await db
      .insert(systemSettings)
      .values({
        key: SETTINGS_KEY,
        value: JSON.stringify(merged),
        updatedAt: new Date(),
      })
      .onConflictDoUpdate({
        target: systemSettings.key,
        set: { value: JSON.stringify(merged), updatedAt: new Date() },
      });
  }
  settingsCache = { value: merged, expiresAt: Date.now() + CACHE_TTL_MS };
  return merged;
}

export async function getSavedRankingWeights(): Promise<EditableRankingWeights> {
  if (weightsCache && Date.now() < weightsCache.expiresAt) {
    return weightsCache.value;
  }
  if (!isDatabaseConfigured) {
    return DEFAULT_RANKING_WEIGHTS;
  }
  try {
    const rows = await db
      .select()
      .from(systemSettings)
      .where(eq(systemSettings.key, WEIGHTS_KEY))
      .limit(1);
    const parsed = rows[0]?.value ? JSON.parse(rows[0].value) : null;
    const normalized = normalizeRankingWeights(parsed);
    weightsCache = { value: normalized, expiresAt: Date.now() + CACHE_TTL_MS };
    return normalized;
  } catch {
    return DEFAULT_RANKING_WEIGHTS;
  }
}

export async function saveRankingWeights(
  weightsInput: Parameters<typeof normalizeRankingWeights>[0]
): Promise<EditableRankingWeights> {
  const normalized = normalizeRankingWeights(weightsInput);
  if (isDatabaseConfigured) {
    await db
      .insert(systemSettings)
      .values({
        key: WEIGHTS_KEY,
        value: JSON.stringify(normalized),
        updatedAt: new Date(),
      })
      .onConflictDoUpdate({
        target: systemSettings.key,
        set: { value: JSON.stringify(normalized), updatedAt: new Date() },
      });
  }
  weightsCache = { value: normalized, expiresAt: Date.now() + CACHE_TTL_MS };
  return normalized;
}

export async function getAdvisorHistory(): Promise<SmartAdvisorHistory | null> {
  if (!isDatabaseConfigured) return null;
  try {
    const rows = await db
      .select()
      .from(systemSettings)
      .where(eq(systemSettings.key, ADVISOR_KEY))
      .limit(1);
    if (!rows[0]?.value) return null;
    return JSON.parse(rows[0].value) as SmartAdvisorHistory;
  } catch {
    return null;
  }
}

export async function saveAdvisorHistory(history: SmartAdvisorHistory): Promise<void> {
  if (!isDatabaseConfigured) return;
  await db
    .insert(systemSettings)
    .values({
      key: ADVISOR_KEY,
      value: JSON.stringify(history),
      updatedAt: new Date(),
    })
    .onConflictDoUpdate({
      target: systemSettings.key,
      set: { value: JSON.stringify(history), updatedAt: new Date() },
    });
}

/**
 * Synchronous config merger used by the synchronous recommendation engine.
 * Returns exact baseline RECOMMENDATION_CONFIG unless masterEnabled AND customWeightsEnabled are ON.
 */
export function mergeRecommendationConfig(
  weights?: EditableRankingWeights | null
) {
  if (!weights) {
    return {
      ...RECOMMENDATION_CONFIG,
      feed: {
        ...RECOMMENDATION_CONFIG.feed,
        aiQualityMaxBoost: 0,
        semanticMatchWeight: 0,
      },
      videos: {
        ...RECOMMENDATION_CONFIG.videos,
        aiQualityMaxBoost: 0,
        semanticMatchWeight: 0,
      },
    };
  }
  return {
    signals: {
      ...RECOMMENDATION_CONFIG.signals,
      ...weights.signals,
    },
    feed: {
      ...RECOMMENDATION_CONFIG.feed,
      ...weights.feed,
    },
    trending: {
      ...RECOMMENDATION_CONFIG.trending,
      ...weights.trending,
    },
    videos: {
      ...RECOMMENDATION_CONFIG.videos,
      ...weights.videos,
    },
    creators: {
      ...RECOMMENDATION_CONFIG.creators,
      ...weights.creators,
    },
  };
}

export function getCachedRuntimeStudioState(): {
  settings: SmartStudioSettings;
  weights: EditableRankingWeights | null;
} {
  const settings = settingsCache?.value ?? DEFAULT_SMART_STUDIO_SETTINGS;
  const activeWeights =
    settings.masterEnabled && settings.customWeightsEnabled
      ? (weightsCache?.value ?? DEFAULT_RANKING_WEIGHTS)
      : null;
  return { settings, weights: activeWeights };
}

export async function primeSmartStudioCache(): Promise<void> {
  await Promise.all([getSmartStudioSettings(), getSavedRankingWeights()]);
}
