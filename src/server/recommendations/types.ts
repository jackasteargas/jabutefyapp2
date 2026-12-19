import type { HydratedPost } from '../helpers.ts';

export type RecommendationSurface = 'feed' | 'trending' | 'videos' | 'creators';

/**
 * Aggregated performance metrics for a single post/video, loaded in batch from
 * existing DB tables (or provided directly in tests/simulator fixtures).
 */
export interface PostPerformanceSignals {
  savesCount: number;
  sharesCount: number;
  hidesCount: number;
  reportsCount: number;
  /** Weighted reactions/comments/saves/shares recorded within the last 24h. */
  recentInteractions24h: number;
  /** Average video watch completion ratio in [0, 1] across viewers. */
  avgWatchCompletion: number;
  /** Number of watch-history rows backing avgWatchCompletion (for sample smoothing). */
  watchSampleCount: number;
  /** Total viewers who completed watching this video. */
  completedWatches: number;
  /** Server-internal topic tags when ranking enrichment is active. */
  aiTopics?: string[];
  /** Server-internal content quality score (0-100) for new creator discovery. */
  aiQualityScore?: number | null;
  /** Server-internal cosine similarity [0..1] to viewer taste vector. */
  similarityScore?: number;
}

export const EMPTY_POST_SIGNALS: PostPerformanceSignals = {
  savesCount: 0,
  sharesCount: 0,
  hidesCount: 0,
  reportsCount: 0,
  recentInteractions24h: 0,
  avgWatchCompletion: 0,
  watchSampleCount: 0,
  completedWatches: 0,
};

/**
 * Aggregated performance & profile-quality signals for a creator suggestion candidate.
 */
export interface CreatorCandidate {
  id: number;
  username: string;
  fullName: string;
  avatarUrl: string;
  bio: string;
  isVerified: boolean;
  lastSeenAt: string | Date;
  createdAt: string | Date;
  mutualCount: number;
  followerCount: number;
  postCount: number;
  recentPostCount14d: number;
  totalViews: number;
  totalReactions: number;
  totalComments: number;
  totalSaves: number;
  totalShares: number;
  reportsCount: number;
}

/** Per-factor score explanation returned by every scorer for testing & CLI inspection. */
export interface ScoreBreakdown {
  total: number;
  baseScore: number;
  diversityPenalty: number;
  isPinned?: boolean;
  factors: Record<string, number>;
}

export interface RankedItem<T> {
  item: T;
  rank: number;
  score: number;
  breakdown: ScoreBreakdown;
}

/** Context for Home "For you" / "home" / "suggested" / "trending" feed ranking. */
export interface FeedRecommendationContext {
  viewerId: number | null;
  friendIds: Set<number>;
  followingIds?: Set<number>;
  /** Creators the viewer has previously reacted to, commented on, or saved. */
  engagedAuthorIds?: Set<number>;
  preferredTags?: Set<string>;
  signalsByPostId?: Map<number, PostPerformanceSignals>;
  nowMs?: number;
  /** Set false if you want to test raw score order without author de-clustering. */
  applyDiversity?: boolean;
  /** Per-viewer / per-refresh seed enabling interest-weighted rotation across refreshes. */
  sessionSeed?: string | number | null;
}

/** Context for video/reels recommendation ranking (compatible with legacy callers). */
export interface RecommendationContext {
  viewerId: number | null;
  friendIds: Set<number>;
  watchedPostIds: Set<number>;
  watchedAuthorIds: Set<number>;
  preferredTags: Set<string>;
  seedTags: Set<string>;
  seedAuthorId: number | null;
  nowMs?: number;
  signalsByPostId?: Map<number, PostPerformanceSignals>;
  applyDiversity?: boolean;
  /** Per-viewer / per-refresh seed enabling interest-weighted rotation across refreshes. */
  sessionSeed?: string | number | null;
}

/** Context for creator suggestion ranking. */
export interface CreatorRecommendationContext {
  viewerId: number | null;
  nowMs?: number;
  /** Per-viewer / per-refresh seed enabling weighted rotation across refreshes. */
  sessionSeed?: string | number | null;
}

/** Personal interest profile built from a viewer's database interactions. */
export interface ViewerInterestProfile {
  preferredTags: Set<string>;
  engagedAuthorIds: Set<number>;
  watchedPostIds: Set<number>;
  watchedAuthorIds: Set<number>;
}

export type RankablePost = HydratedPost;

