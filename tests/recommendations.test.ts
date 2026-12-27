import { describe, expect, it } from 'vitest';
import {
  EMPTY_POST_SIGNALS,
  computeColdStartBoost,
  computeSmoothedEngagementRate,
  computeSmoothedWatchCompletion,
  computeWeightedReactions,
  rankCreatorSuggestionsWithBreakdown,
  rankFeedPostsWithBreakdown,
  rankRecommendedVideosWithBreakdown,
  rankTrendingPostsWithBreakdown,
  scoreFeedPostWithBreakdown,
  scoreRecommendedVideoWithBreakdown,
  type CreatorCandidate,
  type PostPerformanceSignals,
  type RankablePost,
} from '../src/server/recommendations/index.ts';
import { buildHomeFeedTimeline } from '../src/components/HomeMediaShelf.tsx';

const NOW_MS = new Date('2026-12-18T12:00:00Z').getTime();

function makePost(
  id: number,
  authorId: number,
  content: string,
  hoursAgo: number,
  overrides: Partial<RankablePost> = {}
): RankablePost {
  const createdAt = new Date(NOW_MS - hoursAgo * 3_600_000).toISOString();
  return {
    id,
    authorId,
    author: {
      id: authorId,
      username: `user${authorId}`,
      firstName: 'User',
      lastName: String(authorId),
      fullName: `User ${authorId}`,
      avatarUrl: '',
      coverUrl: '',
      bio: '',
      role: 'user',
      isVerified: false,
      isOnline: false,
      lastSeenAt: createdAt,
      followerCount: 25,
    },
    eventId: null,
    sharedPostId: null,
    sharedPost: null,
    postType: 'text',
    content,
    linkUrl: '',
    linkTitle: '',
    location: '',
    audience: 'public',
    viewCount: 0,
    createdAt,
    updatedAt: createdAt,
    media: [],
    reactionCounts: {},
    totalReactions: 0,
    myReaction: null,
    ratingCount: 0,
    averageRating: 0,
    myRating: null,
    repostCount: 0,
    isReposted: false,
    commentCount: 0,
    isSaved: false,
    ...overrides,
  };
}

function makeVideo(
  id: number,
  authorId: number,
  content: string,
  hoursAgo: number,
  overrides: Partial<RankablePost> = {}
): RankablePost {
  return makePost(id, authorId, content, hoursAgo, {
    postType: 'video',
    media: [
      {
        id: id * 10,
        url: `/api/media/file/vid_${id}.mp4`,
        thumbnailUrl: '',
        mediaType: 'video',
        caption: 'video',
        durationSec: 90,
        width: 1920,
        height: 1080,
        allowDownloads: true,
        subtitles: [],
      },
    ],
    ...overrides,
  });
}

function signals(overrides: Partial<PostPerformanceSignals> = {}): PostPerformanceSignals {
  return { ...EMPTY_POST_SIGNALS, ...overrides };
}

function makeCreator(id: number, overrides: Partial<CreatorCandidate> = {}): CreatorCandidate {
  return {
    id,
    username: `creator${id}`,
    fullName: `Creator ${id}`,
    avatarUrl: 'https://example.com/a.jpg',
    bio: 'Creator bio',
    isVerified: false,
    lastSeenAt: new Date(NOW_MS - 2 * 3_600_000).toISOString(),
    createdAt: new Date(NOW_MS - 60 * 24 * 3_600_000).toISOString(),
    mutualCount: 0,
    followerCount: 10,
    postCount: 0,
    recentPostCount14d: 0,
    totalViews: 0,
    totalReactions: 0,
    totalComments: 0,
    totalSaves: 0,
    totalShares: 0,
    reportsCount: 0,
    ...overrides,
  };
}

describe('Recommendation Signals', () => {
  it('smooths engagement rate so a 1-view 1-like post cannot beat a genuinely engaged post', () => {
    const fluke = computeSmoothedEngagementRate({
      views: 1,
      weightedReactions: 1,
      comments: 0,
      saves: 0,
      shares: 0,
    });
    const strong = computeSmoothedEngagementRate({
      views: 100,
      weightedReactions: 30,
      comments: 10,
      saves: 10,
      shares: 5,
    });
    expect(strong).toBeGreaterThan(fluke);
    expect(strong).toBeLessThanOrEqual(0.65);
  });

  it('weights high-signal reactions above angry reactions and handles missing breakdowns', () => {
    const loveWeight = computeWeightedReactions(10, { love: 10 });
    const angryWeight = computeWeightedReactions(10, { angry: 10 });
    const fallbackWeight = computeWeightedReactions(10, {});
    expect(loveWeight).toBeGreaterThan(fallbackWeight);
    expect(fallbackWeight).toBeGreaterThan(angryWeight);
  });

  it('tapers cold-start boost linearly and returns zero outside window or view threshold', () => {
    expect(computeColdStartBoost(0, 0, 10)).toBe(10);
    expect(computeColdStartBoost(12, 0, 10)).toBeCloseTo(5, 5);
    expect(computeColdStartBoost(24, 0, 10)).toBe(0);
    expect(computeColdStartBoost(1, 30, 10)).toBe(0);
  });

  it('smooths watch completion by sample count so 1 lucky view does not max retention', () => {
    const oneSample = computeSmoothedWatchCompletion(1.0, 1);
    const manySamples = computeSmoothedWatchCompletion(0.9, 50);
    expect(manySamples).toBeGreaterThan(oneSample);
  });
});

describe('Home Feed & Trending Ranking', () => {
  it('pins viewer fresh self-post (<= 15m) at #1 without pinning older self-posts', () => {
    const freshSelf = makePost(1, 99, 'Just posted!', 0.1, { viewCount: 0 });
    const olderSelf = makePost(2, 99, 'Yesterday post', 20, { viewCount: 10 });
    const hit = makePost(3, 5, 'Huge viral post', 2, {
      viewCount: 800,
      totalReactions: 120,
      commentCount: 40,
    });

    const ranked = rankFeedPostsWithBreakdown([olderSelf, hit, freshSelf], {
      viewerId: 99,
      friendIds: new Set(),
      followingIds: new Set(),
      signalsByPostId: new Map([[3, signals({ savesCount: 50, sharesCount: 30, recentInteractions24h: 180 })]]),
      nowMs: NOW_MS,
    });

    expect(ranked[0].item.id).toBe(1);
    expect(ranked[0].breakdown.isPinned).toBe(true);
    expect(ranked[1].item.id).toBe(3);
    expect(ranked[2].item.id).toBe(2);
  });

  it('penalizes heavily hidden and reported posts below healthy posts', () => {
    const healthy = makePost(10, 2, 'Helpful guide', 4, {
      viewCount: 120,
      totalReactions: 20,
      commentCount: 6,
    });
    const spammy = makePost(11, 3, 'Spam link', 4, {
      viewCount: 120,
      totalReactions: 20,
      commentCount: 6,
    });

    const ctx = {
      viewerId: 1,
      friendIds: new Set<number>(),
      signalsByPostId: new Map([
        [10, signals({ savesCount: 5 })],
        [11, signals({ hidesCount: 6, reportsCount: 3 })],
      ]),
      nowMs: NOW_MS,
    };

    expect(scoreFeedPostWithBreakdown(healthy, ctx).total).toBeGreaterThan(
      scoreFeedPostWithBreakdown(spammy, ctx).total
    );
    expect(scoreFeedPostWithBreakdown(spammy, ctx).factors.negativeQuality).toBeLessThan(0);
  });

  it('spreads repeated authors apart when author diversity is enabled', () => {
    const a1 = makePost(1, 42, 'Top post A1', 2, { viewCount: 400, totalReactions: 60, commentCount: 20 });
    const a2 = makePost(2, 42, 'Top post A2', 2.2, { viewCount: 390, totalReactions: 58, commentCount: 19 });
    const b1 = makePost(3, 77, 'Strong post B1', 2.5, { viewCount: 320, totalReactions: 48, commentCount: 15 });

    const withDiversity = rankFeedPostsWithBreakdown([a1, a2, b1], {
      viewerId: 1,
      friendIds: new Set(),
      nowMs: NOW_MS,
      applyDiversity: true,
    });
    const rawOrder = rankFeedPostsWithBreakdown([a1, a2, b1], {
      viewerId: 1,
      friendIds: new Set(),
      nowMs: NOW_MS,
      applyDiversity: false,
    });

    expect(rawOrder.map((r) => r.item.id)).toEqual([1, 2, 3]);
    expect(withDiversity.map((r) => r.item.id)).toEqual([1, 3, 2]);
    expect(withDiversity[2].breakdown.diversityPenalty).toBeLessThan(0);
  });

  it('is 100% deterministic with tie-breaking by createdAt desc then id desc', () => {
    const p1 = makePost(1, 10, 'Identical', 5, { viewCount: 50, totalReactions: 5 });
    const p2 = makePost(2, 20, 'Identical', 5, { viewCount: 50, totalReactions: 5 });
    const p3 = makePost(3, 30, 'Identical', 5, { viewCount: 50, totalReactions: 5 });

    const run1 = rankFeedPostsWithBreakdown([p1, p3, p2], {
      viewerId: 1,
      friendIds: new Set(),
      nowMs: NOW_MS,
    }).map((r) => r.item.id);
    const run2 = rankFeedPostsWithBreakdown([p2, p1, p3], {
      viewerId: 1,
      friendIds: new Set(),
      nowMs: NOW_MS,
    }).map((r) => r.item.id);

    expect(run1).toEqual([3, 2, 1]);
    expect(run2).toEqual([3, 2, 1]);
  });

  it('ranks a fresh breakout post above a stale viral post on Trending', () => {
    const staleViral = makePost(20, 1, 'Old viral hit', 240, {
      viewCount: 15000,
      totalReactions: 220,
      commentCount: 50,
    });
    const breakout = makePost(21, 2, 'Breaking right now', 1.5, {
      viewCount: 500,
      totalReactions: 85,
      commentCount: 30,
    });

    const ranked = rankTrendingPostsWithBreakdown([staleViral, breakout], {
      signalsByPostId: new Map([
        [20, signals({ savesCount: 25, sharesCount: 10, recentInteractions24h: 2 })],
        [21, signals({ savesCount: 40, sharesCount: 25, recentInteractions24h: 200 })],
      ]),
      nowMs: NOW_MS,
    });

    expect(ranked.map((r) => r.item.id)).toEqual([21, 20]);
  });
});

describe('Video & Creator Recommendations', () => {
  it('favors high watch-completion videos over clickbait low-retention videos', () => {
    const clickbait = makeVideo(30, 5, 'SHOCKING clip #news', 4, {
      viewCount: 1000,
      totalReactions: 12,
      commentCount: 2,
    });
    const highRetention = makeVideo(31, 6, 'Great tutorial #coding', 4, {
      viewCount: 300,
      totalReactions: 55,
      commentCount: 18,
    });

    const ctx = {
      viewerId: 1,
      friendIds: new Set<number>(),
      watchedPostIds: new Set<number>(),
      watchedAuthorIds: new Set<number>(),
      preferredTags: new Set<string>(),
      seedTags: new Set<string>(),
      seedAuthorId: null,
      signalsByPostId: new Map([
        [30, signals({ avgWatchCompletion: 0.1, watchSampleCount: 80, completedWatches: 5, hidesCount: 4 })],
        [31, signals({ avgWatchCompletion: 0.9, watchSampleCount: 60, completedWatches: 48, savesCount: 28, sharesCount: 12 })],
      ]),
      nowMs: NOW_MS,
    };

    expect(scoreRecommendedVideoWithBreakdown(highRetention, ctx).total).toBeGreaterThan(
      scoreRecommendedVideoWithBreakdown(clickbait, ctx).total
    );

    const ranked = rankRecommendedVideosWithBreakdown([clickbait, highRetention], ctx, 30);
    expect(ranked.map((r) => r.item.id)).toEqual([31]);
  });

  it('ranks active high-performing creators with mutuals above empty or flagged accounts', () => {
    const viewer = makeCreator(1);
    const emptyNew = makeCreator(2, {
      avatarUrl: '',
      bio: '',
      createdAt: new Date(NOW_MS - 3 * 3_600_000).toISOString(),
      followerCount: 1,
    });
    const strongCreator = makeCreator(3, {
      isVerified: true,
      mutualCount: 5,
      followerCount: 600,
      postCount: 20,
      recentPostCount14d: 4,
      totalViews: 9000,
      totalReactions: 700,
      totalComments: 180,
      totalSaves: 260,
      totalShares: 120,
    });
    const flagged = makeCreator(4, {
      mutualCount: 0,
      followerCount: 80,
      postCount: 8,
      recentPostCount14d: 4,
      totalViews: 2000,
      totalReactions: 10,
      reportsCount: 5,
    });

    const ranked = rankCreatorSuggestionsWithBreakdown([viewer, emptyNew, flagged, strongCreator], {
      viewerId: 1,
      nowMs: NOW_MS,
    });

    expect(ranked.map((r) => r.item.id)).toEqual([3, 2, 4]);
    expect(ranked[2].breakdown.factors.negativeQuality).toBeLessThan(0);
  });
});

describe('Per-User Rotation & Liquid Homepage Timeline', () => {
  it('rotates posts across ages on different refresh seeds while staying stable for the same seed and burying spam', () => {
    const agePool = [
      makePost(1, 10, 'Just now', 0.5, { viewCount: 40, totalReactions: 8, commentCount: 2 }),
      makePost(2, 11, 'One hour ago', 1, { viewCount: 60, totalReactions: 12, commentCount: 3 }),
      makePost(3, 12, 'One day ago', 24, { viewCount: 110, totalReactions: 20, commentCount: 6 }),
      makePost(4, 13, 'One week ago', 168, { viewCount: 180, totalReactions: 28, commentCount: 9 }),
      makePost(5, 14, 'Spam reported', 2, { viewCount: 100, totalReactions: 5 }),
    ];
    const sigMap = new Map<number, PostPerformanceSignals>([
      [5, signals({ hidesCount: 10, reportsCount: 4 })],
    ]);

    const seenFirstIds = new Set<number>();
    const uniqueOrders = new Set<string>();
    for (let i = 0; i < 30; i++) {
      const ranked = rankFeedPostsWithBreakdown(agePool, {
        viewerId: 99,
        friendIds: new Set(),
        signalsByPostId: sigMap,
        nowMs: NOW_MS,
        sessionSeed: `refresh-${i}`,
      });
      seenFirstIds.add(ranked[0].item.id);
      uniqueOrders.add(ranked.map((r) => r.item.id).join(','));
      // Spam stays buried below healthy top items
      expect(ranked[0].item.id).not.toBe(5);
    }

    // Same seed produces the exact same sequence (pagination-safe)
    const repeatA = rankFeedPostsWithBreakdown(agePool, {
      viewerId: 99,
      friendIds: new Set(),
      signalsByPostId: sigMap,
      nowMs: NOW_MS,
      sessionSeed: 'stable-seed',
    }).map((r) => r.item.id);
    const repeatB = rankFeedPostsWithBreakdown(agePool, {
      viewerId: 99,
      friendIds: new Set(),
      signalsByPostId: sigMap,
      nowMs: NOW_MS,
      sessionSeed: 'stable-seed',
    }).map((r) => r.item.id);
    expect(repeatA).toEqual(repeatB);

    // Different users get different personalized orders even with the same seed
    const ordersAcrossUsers = new Set<string>();
    for (const uid of [1, 2, 3, 4, 5]) {
      const order = rankFeedPostsWithBreakdown(agePool, {
        viewerId: uid,
        friendIds: new Set(),
        engagedAuthorIds: new Set([10 + (uid % 4)]),
        signalsByPostId: sigMap,
        nowMs: NOW_MS,
        sessionSeed: 'shared-seed',
      })
        .map((r) => r.item.id)
        .join(',');
      ordersAcrossUsers.add(order);
    }

    expect(seenFirstIds.size).toBeGreaterThanOrEqual(3);
    expect(uniqueOrders.size).toBeGreaterThanOrEqual(5);
    expect(ordersAcrossUsers.size).toBeGreaterThanOrEqual(3);
  });

  it('builds a liquid homepage timeline with varying shelf orders and post gaps across refreshes', () => {
    const regularPosts = Array.from({ length: 14 }, (_, idx) =>
      makePost(idx + 1, idx + 1, `Post ${idx + 1}`, idx + 1)
    );
    const reelPosts = Array.from({ length: 6 }, (_, idx) =>
      makeVideo(100 + idx, 20 + idx, `Reel ${idx + 1}`, idx + 1)
    );
    const videoPosts = Array.from({ length: 6 }, (_, idx) =>
      makeVideo(200 + idx, 40 + idx, `Video ${idx + 1}`, idx + 1)
    );

    const patterns = new Set<string>();
    for (let i = 0; i < 20; i++) {
      const timeline = buildHomeFeedTimeline({
        regularPosts,
        reelPosts,
        videoPosts,
        creatorsShelf: { isHidden: false, score: 52 },
        hiddenShelves: new Set(),
        dismissedShelfBanners: new Set(),
        refreshSeed: `home-refresh-${i}`,
        viewerId: 7,
      });

      const signature = timeline
        .map((entry) =>
          entry.type === 'post' ? 'P' : entry.type === 'creators' ? 'C' : entry.kind === 'reel' ? 'R' : 'V'
        )
        .join('');
      patterns.add(signature);

      // Every regular post and every shelf type is preserved
      expect(timeline.filter((e) => e.type === 'post').length).toBe(regularPosts.length);
      expect(timeline.some((e) => e.type === 'creators')).toBe(true);
      expect(timeline.some((e) => e.type === 'shelf' && e.kind === 'reel')).toBe(true);
      expect(timeline.some((e) => e.type === 'shelf' && e.kind === 'video')).toBe(true);
    }

    // Never stuck on one fixed "P C P R P P V" template
    expect(patterns.size).toBeGreaterThanOrEqual(6);
  });
});

