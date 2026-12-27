/**
 * Runnable CLI Recommendation Simulator & Debugger.
 *
 * Usage:
 *   npm.cmd run rec:simulate                                   # Realistic built-in fixtures (offline)
 *   npm.cmd run rec:simulate -- --surface=videos               # Single surface: feed | trending | videos | creators | all
 *   npm.cmd run rec:simulate -- --no-diversity                 # Disable author diversity reranking to compare raw scores
 *   npm.cmd run rec:simulate -- --live                         # Read-only query against your Supabase Postgres DB (.env)
 *   npm.cmd run rec:simulate -- --live --viewer=1 --limit=15   # Simulate for a specific user ID
 */
import {
  buildCreatorCandidate,
  loadCreatorContentStats,
  loadPostPerformanceSignals,
  loadViewerInterestProfile,
  rankCreatorSuggestionsWithBreakdown,
  rankFeedPostsWithBreakdown,
  rankRecommendedVideosWithBreakdown,
  rankTrendingPostsWithBreakdown,
  type CreatorCandidate,
  type PostPerformanceSignals,
  type RankablePost,
  type RankedItem,
  type RecommendationSurface,
  type ScoreBreakdown,
} from './index.ts';

type SurfaceArg = RecommendationSurface | 'all';

interface CliOptions {
  live: boolean;
  surface: SurfaceArg;
  viewerId: number | null;
  limit: number;
  applyDiversity: boolean;
  sessionSeed: string | null;
}

function parseArgs(argv: string[]): CliOptions {
  let live = false;
  let surface: SurfaceArg = 'all';
  let viewerId: number | null = null;
  let limit = 12;
  let applyDiversity = true;
  let sessionSeed: string | null = null;

  for (const arg of argv) {
    if (arg === '--live') {
      live = true;
    } else if (arg === '--no-diversity') {
      applyDiversity = false;
    } else if (arg.startsWith('--seed=')) {
      const raw = arg.split('=')[1]?.trim();
      if (raw) sessionSeed = raw.slice(0, 64);
    } else if (arg.startsWith('--surface=')) {
      const raw = arg.split('=')[1]?.trim().toLowerCase();
      if (raw === 'feed' || raw === 'trending' || raw === 'videos' || raw === 'creators' || raw === 'all') {
        surface = raw;
      } else {
        throw new Error(`Invalid --surface value "${raw}". Use feed, trending, videos, creators, or all.`);
      }
    } else if (arg.startsWith('--viewer=')) {
      const parsed = Number(arg.split('=')[1]);
      if (Number.isInteger(parsed) && parsed > 0) viewerId = parsed;
    } else if (arg.startsWith('--limit=')) {
      const parsed = Number(arg.split('=')[1]);
      if (Number.isInteger(parsed) && parsed > 0) limit = Math.min(parsed, 50);
    }
  }

  return { live, surface, viewerId, limit, applyDiversity, sessionSeed };
}

function fmtSigned(val: number): string {
  const fixed = val.toFixed(1);
  return val > 0 ? `+${fixed}` : fixed;
}

function formatBreakdown(breakdown: ScoreBreakdown): string {
  const parts: string[] = [];
  if (breakdown.isPinned) parts.push('[PINNED]');
  for (const [key, val] of Object.entries(breakdown.factors)) {
    if (val === 0) continue;
    parts.push(`${key}=${fmtSigned(val)}`);
  }
  if (breakdown.diversityPenalty !== 0) {
    parts.push(`diversity=${fmtSigned(breakdown.diversityPenalty)}`);
  }
  return parts.join(' ');
}

function truncate(text: string, max = 46): string {
  const clean = text.replace(/\s+/g, ' ').trim();
  if (clean.length <= max) return clean;
  return `${clean.slice(0, max - 3)}...`;
}

function printPostSection(
  title: string,
  ranked: RankedItem<RankablePost>[],
  limit: number,
  signalsMap: Map<number, PostPerformanceSignals>
) {
  console.log(`\n=== ${title} (top ${Math.min(limit, ranked.length)} of ${ranked.length}) ===`);
  if (ranked.length === 0) {
    console.log('  (no candidates)');
    return;
  }
  for (const entry of ranked.slice(0, limit)) {
    const p = entry.item;
    const sig = signalsMap.get(p.id);
    const titleText = truncate(p.content || `[${p.postType}]`, 44);
    const stats = `views=${p.viewCount} rx=${p.totalReactions} cmt=${p.commentCount} save=${sig?.savesCount ?? 0} shr=${sig?.sharesCount ?? 0}${
      sig && sig.watchSampleCount > 0 ? ` comp=${Math.round(sig.avgWatchCompletion * 100)}%` : ''
    }${sig && (sig.hidesCount > 0 || sig.reportsCount > 0) ? ` hide=${sig.hidesCount} rpt=${sig.reportsCount}` : ''}`;
    console.log(
      `#${String(entry.rank).padStart(2)}  score=${entry.score.toFixed(2).padStart(8)}  post#${String(p.id).padEnd(3)} @${p.author.username.padEnd(14)} ${titleText}`
    );
    console.log(`     metrics: ${stats}`);
    console.log(`     factors: ${formatBreakdown(entry.breakdown)}`);
  }
}

function printCreatorSection(
  title: string,
  ranked: RankedItem<CreatorCandidate>[],
  limit: number
) {
  console.log(`\n=== ${title} (top ${Math.min(limit, ranked.length)} of ${ranked.length}) ===`);
  if (ranked.length === 0) {
    console.log('  (no candidates)');
    return;
  }
  for (const entry of ranked.slice(0, limit)) {
    const c = entry.item;
    const stats = `mutual=${c.mutualCount} fol=${c.followerCount} posts=${c.postCount}(14d:${c.recentPostCount14d}) views=${c.totalViews} rx=${c.totalReactions} cmt=${c.totalComments}${
      c.reportsCount > 0 ? ` rpt=${c.reportsCount}` : ''
    }`;
    console.log(
      `#${String(entry.rank).padStart(2)}  score=${entry.score.toFixed(2).padStart(8)}  user#${String(c.id).padEnd(3)} @${c.username.padEnd(14)} ${c.fullName}${c.isVerified ? ' [verified]' : ''}`
    );
    console.log(`     metrics: ${stats}`);
    console.log(`     factors: ${formatBreakdown(entry.breakdown)}`);
  }
}

function makeFixturePost(
  id: number,
  authorId: number,
  username: string,
  content: string,
  hoursAgo: number,
  nowMs: number,
  opts: {
    postType?: string;
    isVideo?: boolean;
    isReel?: boolean;
    viewCount?: number;
    totalReactions?: number;
    reactionCounts?: Record<string, number>;
    commentCount?: number;
  } = {}
): RankablePost {
  const createdAt = new Date(nowMs - hoursAgo * 3_600_000).toISOString();
  const isVideo = Boolean(opts.isVideo || opts.isReel || opts.postType === 'video');
  return {
    id,
    authorId,
    author: {
      id: authorId,
      username,
      firstName: username,
      lastName: '',
      fullName: username,
      avatarUrl: 'https://example.com/avatar.jpg',
      coverUrl: '',
      bio: '',
      role: 'user',
      isVerified: false,
      isOnline: false,
      lastSeenAt: createdAt,
      followerCount: 120,
    },
    eventId: null,
    sharedPostId: null,
    sharedPost: null,
    postType: isVideo ? 'video' : opts.postType ?? 'text',
    content,
    linkUrl: '',
    linkTitle: '',
    location: '',
    audience: 'public',
    viewCount: opts.viewCount ?? 0,
    createdAt,
    updatedAt: createdAt,
    media: isVideo
      ? [
          {
            id: id * 10,
            url: `/api/media/file/vid_${id}.mp4`,
            thumbnailUrl: '',
            mediaType: 'video',
            caption: opts.isReel ? 'reel' : 'video',
            durationSec: opts.isReel ? 24 : 180,
            width: opts.isReel ? 1080 : 1920,
            height: opts.isReel ? 1920 : 1080,
            allowDownloads: true,
            subtitles: [],
          },
        ]
      : [],
    reactionCounts: opts.reactionCounts ?? {},
    totalReactions: opts.totalReactions ?? 0,
    myReaction: null,
    ratingCount: 0,
    averageRating: 0,
    myRating: null,
    repostCount: 0,
    isReposted: false,
    commentCount: opts.commentCount ?? 0,
    isSaved: false,
  };
}

function buildFixtures(nowMs: number) {
  const viewerId = 1;
  const friendIds = new Set<number>([2]);
  const followingIds = new Set<number>([2, 3]);
  const preferredTags = new Set<string>(['#music', '#coding']);

  const posts: RankablePost[] = [
    makeFixturePost(101, 1, 'you', 'Just published my studio tour! #music', 0.08, nowMs, {
      viewCount: 1,
      totalReactions: 0,
    }),
    makeFixturePost(102, 4, 'maya_beats', 'Small creator high-retention beat breakdown #music', 4, nowMs, {
      isVideo: true,
      viewCount: 120,
      totalReactions: 38,
      reactionCounts: { love: 25, like: 13 },
      commentCount: 14,
    }),
    makeFixturePost(103, 4, 'maya_beats', 'Second fire synth loop from today #music', 5, nowMs, {
      isReel: true,
      viewCount: 210,
      totalReactions: 52,
      reactionCounts: { love: 30, wow: 10, like: 12 },
      commentCount: 19,
    }),
    makeFixturePost(104, 4, 'maya_beats', 'Third clip from the same creator #music', 6, nowMs, {
      isReel: true,
      viewCount: 180,
      totalReactions: 45,
      commentCount: 16,
    }),
    makeFixturePost(105, 5, 'viral_old', 'Old mega-viral clip from 10 days ago #funny', 240, nowMs, {
      isVideo: true,
      viewCount: 25000,
      totalReactions: 420,
      commentCount: 80,
    }),
    makeFixturePost(106, 6, 'clickbaiter', 'SHOCKING title nobody finishes watching #news', 3, nowMs, {
      isVideo: true,
      viewCount: 1800,
      totalReactions: 12,
      reactionCounts: { angry: 8, like: 4 },
      commentCount: 2,
    }),
    makeFixturePost(107, 2, 'friend_sam', 'Friend sharing a clean TypeScript tip #coding', 8, nowMs, {
      viewCount: 95,
      totalReactions: 18,
      commentCount: 6,
    }),
    makeFixturePost(108, 7, 'brand_new', 'Brand new post waiting for first viewers #design', 1.5, nowMs, {
      viewCount: 3,
      totalReactions: 1,
      commentCount: 0,
    }),
    makeFixturePost(109, 8, 'spammer', 'Spammy link post users keep hiding #promo', 2, nowMs, {
      viewCount: 600,
      totalReactions: 9,
      commentCount: 1,
    }),
    makeFixturePost(110, 3, 'followed_dev', 'Live coding a recommendation ranker #coding', 1.2, nowMs, {
      isVideo: true,
      viewCount: 340,
      totalReactions: 64,
      reactionCounts: { love: 28, wow: 18, like: 18 },
      commentCount: 22,
    }),
  ];

  const signalsByPostId = new Map<number, PostPerformanceSignals>([
    [101, { savesCount: 0, sharesCount: 0, hidesCount: 0, reportsCount: 0, recentInteractions24h: 0, avgWatchCompletion: 0, watchSampleCount: 0, completedWatches: 0 }],
    [102, { savesCount: 22, sharesCount: 11, hidesCount: 0, reportsCount: 0, recentInteractions24h: 72, avgWatchCompletion: 0.88, watchSampleCount: 40, completedWatches: 31 }],
    [103, { savesCount: 18, sharesCount: 14, hidesCount: 0, reportsCount: 0, recentInteractions24h: 85, avgWatchCompletion: 0.91, watchSampleCount: 55, completedWatches: 44 }],
    [104, { savesCount: 15, sharesCount: 8, hidesCount: 0, reportsCount: 0, recentInteractions24h: 62, avgWatchCompletion: 0.82, watchSampleCount: 35, completedWatches: 24 }],
    [105, { savesCount: 90, sharesCount: 40, hidesCount: 2, reportsCount: 0, recentInteractions24h: 8, avgWatchCompletion: 0.52, watchSampleCount: 500, completedWatches: 210 }],
    [106, { savesCount: 1, sharesCount: 0, hidesCount: 9, reportsCount: 2, recentInteractions24h: 12, avgWatchCompletion: 0.14, watchSampleCount: 120, completedWatches: 8 }],
    [107, { savesCount: 7, sharesCount: 3, hidesCount: 0, reportsCount: 0, recentInteractions24h: 26, avgWatchCompletion: 0, watchSampleCount: 0, completedWatches: 0 }],
    [108, { savesCount: 0, sharesCount: 0, hidesCount: 0, reportsCount: 0, recentInteractions24h: 1, avgWatchCompletion: 0, watchSampleCount: 0, completedWatches: 0 }],
    [109, { savesCount: 0, sharesCount: 0, hidesCount: 14, reportsCount: 4, recentInteractions24h: 6, avgWatchCompletion: 0, watchSampleCount: 0, completedWatches: 0 }],
    [110, { savesCount: 45, sharesCount: 26, hidesCount: 0, reportsCount: 0, recentInteractions24h: 160, avgWatchCompletion: 0.84, watchSampleCount: 65, completedWatches: 48 }],
  ]);

  const creators: CreatorCandidate[] = [
    {
      id: 21,
      username: 'fresh_empty',
      fullName: 'Newest Signup (no posts)',
      avatarUrl: '',
      bio: '',
      isVerified: false,
      lastSeenAt: new Date(nowMs - 2 * 3_600_000).toISOString(),
      createdAt: new Date(nowMs - 4 * 3_600_000).toISOString(),
      mutualCount: 0,
      followerCount: 1,
      postCount: 0,
      recentPostCount14d: 0,
      totalViews: 0,
      totalReactions: 0,
      totalComments: 0,
      totalSaves: 0,
      totalShares: 0,
      reportsCount: 0,
    },
    {
      id: 22,
      username: 'maya_beats',
      fullName: 'Maya Beats',
      avatarUrl: 'https://example.com/maya.jpg',
      bio: 'Music producer & live loops',
      isVerified: true,
      lastSeenAt: new Date(nowMs - 1 * 3_600_000).toISOString(),
      createdAt: new Date(nowMs - 120 * 24 * 3_600_000).toISOString(),
      mutualCount: 4,
      followerCount: 840,
      postCount: 28,
      recentPostCount14d: 5,
      totalViews: 14200,
      totalReactions: 980,
      totalComments: 260,
      totalSaves: 410,
      totalShares: 190,
      reportsCount: 0,
    },
    {
      id: 23,
      username: 'close_mutual',
      fullName: 'Alex Rivera',
      avatarUrl: 'https://example.com/alex.jpg',
      bio: 'Photographer & traveler',
      isVerified: false,
      lastSeenAt: new Date(nowMs - 18 * 3_600_000).toISOString(),
      createdAt: new Date(nowMs - 90 * 24 * 3_600_000).toISOString(),
      mutualCount: 12,
      followerCount: 160,
      postCount: 6,
      recentPostCount14d: 1,
      totalViews: 1100,
      totalReactions: 120,
      totalComments: 28,
      totalSaves: 30,
      totalShares: 10,
      reportsCount: 0,
    },
    {
      id: 24,
      username: 'rising_coder',
      fullName: 'Noah Lin',
      avatarUrl: 'https://example.com/noah.jpg',
      bio: 'Systems & UI engineering notes',
      isVerified: false,
      lastSeenAt: new Date(nowMs - 3 * 3_600_000).toISOString(),
      createdAt: new Date(nowMs - 45 * 24 * 3_600_000).toISOString(),
      mutualCount: 1,
      followerCount: 420,
      postCount: 12,
      recentPostCount14d: 4,
      totalViews: 5800,
      totalReactions: 510,
      totalComments: 135,
      totalSaves: 290,
      totalShares: 95,
      reportsCount: 0,
    },
    {
      id: 25,
      username: 'flagged_acct',
      fullName: 'Spam Promo',
      avatarUrl: 'https://example.com/spam.jpg',
      bio: 'Follow for crypto links',
      isVerified: false,
      lastSeenAt: new Date(nowMs - 1 * 3_600_000).toISOString(),
      createdAt: new Date(nowMs - 10 * 24 * 3_600_000).toISOString(),
      mutualCount: 0,
      followerCount: 90,
      postCount: 8,
      recentPostCount14d: 6,
      totalViews: 2400,
      totalReactions: 18,
      totalComments: 4,
      totalSaves: 1,
      totalShares: 0,
      reportsCount: 5,
    },
  ];

  return {
    viewerId,
    friendIds,
    followingIds,
    preferredTags,
    watchedPostIds: new Set<number>([105]),
    watchedAuthorIds: new Set<number>([3]),
    seedTags: new Set<string>(['#music']),
    seedAuthorId: null as number | null,
    posts,
    signalsByPostId,
    creators,
  };
}

async function runLiveSimulation(opts: CliOptions, nowMs: number) {
  await import('dotenv/config');
  const { and, desc, eq, inArray, ne, or } = await import('drizzle-orm');
  const { db, isDatabaseConfigured, pool } = await import('../../db/index.ts');
  const { friendships, hiddenPosts, posts, users } = await import('../../db/schema.ts');
  const { getUserFollowCountsMap, hydratePosts } = await import('../helpers.ts');
  const { canViewPost, getBlockedUserIds, getFollowingIds, getFriendIds } = await import('../privacy.ts');

  if (!isDatabaseConfigured) {
    throw new Error('DATABASE_URL is not configured in .env — run without --live to test on built-in fixtures.');
  }

  try {
    const viewerId = opts.viewerId;
    const [friendIds, followingIds, blockedIds, hiddenRows, interestProfile, rawPosts] = await Promise.all([
      viewerId ? getFriendIds(viewerId) : Promise.resolve(new Set<number>()),
      viewerId ? getFollowingIds(viewerId) : Promise.resolve(new Set<number>()),
      viewerId ? getBlockedUserIds(viewerId) : Promise.resolve(new Set<number>()),
      viewerId ? db.select().from(hiddenPosts).where(eq(hiddenPosts.userId, viewerId)) : Promise.resolve([]),
      loadViewerInterestProfile(viewerId),
      db
        .select()
        .from(posts)
        .where(
          and(
            eq(posts.isDeleted, false),
            ne(posts.moderationStatus, 'hidden'),
            ne(posts.moderationStatus, 'removed')
          )
        )
        .orderBy(desc(posts.createdAt))
        .limit(120),
    ]);

    const hiddenSet = new Set(hiddenRows.map((h) => h.postId));
    const authorIds = Array.from(new Set(rawPosts.map((p) => p.authorId)));
    const authorRows =
      authorIds.length > 0 ? await db.select().from(users).where(inArray(users.id, authorIds)) : [];
    const authorMap = new Map(authorRows.map((u) => [u.id, u]));

    const visible = rawPosts.filter((p) => {
      if (hiddenSet.has(p.id)) return false;
      const author = authorMap.get(p.authorId);
      if (!author || author.status !== 'active') return false;
      return canViewPost({
        viewerId,
        authorId: p.authorId,
        audience: p.audience,
        authorPrivacyPosts: author.privacyPosts,
        friendIds,
        blockedIds,
      });
    });

    const [hydrated, signalsByPostId] = await Promise.all([
      hydratePosts(visible, viewerId),
      loadPostPerformanceSignals(visible.map((p) => p.id), nowMs),
    ]);

    console.log(
      `Source: LIVE Supabase DB (read-only) | viewer=${viewerId ?? 'guest'} | seed=${opts.sessionSeed ?? 'none'} | candidates=${hydrated.length} | diversity=${opts.applyDiversity ? 'on' : 'off'}`
    );

    if (opts.surface === 'all' || opts.surface === 'feed') {
      const ranked = rankFeedPostsWithBreakdown(hydrated, {
        viewerId,
        friendIds,
        followingIds,
        engagedAuthorIds: interestProfile.engagedAuthorIds,
        preferredTags: interestProfile.preferredTags,
        signalsByPostId,
        nowMs,
        applyDiversity: opts.applyDiversity,
        sessionSeed: opts.sessionSeed,
      });
      printPostSection('HOME FOR YOU FEED (LIVE)', ranked, opts.limit, signalsByPostId);
    }

    if (opts.surface === 'all' || opts.surface === 'trending') {
      const ranked = rankTrendingPostsWithBreakdown(hydrated, {
        signalsByPostId,
        nowMs,
        applyDiversity: opts.applyDiversity,
      });
      printPostSection('TRENDING FEED (LIVE)', ranked, opts.limit, signalsByPostId);
    }

    if (opts.surface === 'all' || opts.surface === 'videos') {
      const videoCandidates = hydrated.filter((p) => p.postType === 'video');
      const ranked = rankRecommendedVideosWithBreakdown(videoCandidates, {
        viewerId,
        friendIds,
        watchedPostIds: interestProfile.watchedPostIds,
        watchedAuthorIds: interestProfile.watchedAuthorIds,
        preferredTags: interestProfile.preferredTags,
        seedTags: new Set(),
        seedAuthorId: null,
        signalsByPostId,
        nowMs,
        applyDiversity: opts.applyDiversity,
        sessionSeed: opts.sessionSeed,
      });
      printPostSection('VIDEO / REELS RECOMMENDATIONS (LIVE)', ranked, opts.limit, signalsByPostId);
    }

    if (opts.surface === 'all' || opts.surface === 'creators') {
      const [allRelations, userRows, acceptedRows] = await Promise.all([
        viewerId
          ? db
              .select()
              .from(friendships)
              .where(or(eq(friendships.requesterId, viewerId), eq(friendships.addresseeId, viewerId)))
          : Promise.resolve([]),
        db
          .select()
          .from(users)
          .where(viewerId ? and(eq(users.status, 'active'), ne(users.id, viewerId)) : eq(users.status, 'active'))
          .orderBy(desc(users.lastSeenAt))
          .limit(100),
        db
          .select({ requesterId: friendships.requesterId, addresseeId: friendships.addresseeId })
          .from(friendships)
          .where(eq(friendships.status, 'accepted')),
      ]);

      const relatedIds = new Set<number>(viewerId ? [viewerId] : []);
      for (const rel of allRelations) {
        if (rel.status === 'accepted' || (viewerId && rel.requesterId === viewerId && rel.status === 'pending')) {
          relatedIds.add(rel.requesterId);
          relatedIds.add(rel.addresseeId);
        }
      }

      const friendsByUser = new Map<number, Set<number>>();
      for (const rel of acceptedRows) {
        if (!friendsByUser.has(rel.requesterId)) friendsByUser.set(rel.requesterId, new Set());
        if (!friendsByUser.has(rel.addresseeId)) friendsByUser.set(rel.addresseeId, new Set());
        friendsByUser.get(rel.requesterId)!.add(rel.addresseeId);
        friendsByUser.get(rel.addresseeId)!.add(rel.requesterId);
      }

      const eligible = userRows.filter((u) => !relatedIds.has(u.id) && !blockedIds.has(u.id));
      const eligibleIds = eligible.map((u) => u.id);
      const [followCountsMap, creatorStatsMap] = await Promise.all([
        getUserFollowCountsMap(eligibleIds),
        loadCreatorContentStats(eligibleIds, nowMs),
      ]);

      const candidates = eligible.map((u) => {
        let mutualCount = 0;
        if (viewerId) {
          for (const fid of friendsByUser.get(u.id) || []) {
            if (friendIds.has(fid)) mutualCount++;
          }
        }
        return buildCreatorCandidate(
          {
            id: u.id,
            username: u.username,
            fullName: `${u.firstName} ${u.lastName}`.trim() || u.username,
            avatarUrl: u.avatarUrl,
            bio: u.bio,
            isVerified: u.isVerified,
            lastSeenAt: u.lastSeenAt,
            createdAt: u.createdAt,
            mutualCount,
            followerCount: followCountsMap.get(u.id)?.followerCount ?? 0,
          },
          creatorStatsMap.get(u.id)
        );
      });

      const ranked = rankCreatorSuggestionsWithBreakdown(candidates, {
        viewerId,
        nowMs,
        sessionSeed: opts.sessionSeed,
      });
      printCreatorSection('CREATOR SUGGESTIONS (LIVE)', ranked, opts.limit);
    }
  } finally {
    await pool.end();
  }
}

async function main() {
  const opts = parseArgs(process.argv.slice(2));
  const nowMs = Date.now();

  if (opts.live) {
    await runLiveSimulation(opts, nowMs);
    return;
  }

  const fx = buildFixtures(nowMs);
  console.log(
    `Source: Built-in sample fixtures (offline) | viewer=user#${fx.viewerId} | seed=${opts.sessionSeed ?? 'none'} | diversity=${opts.applyDiversity ? 'on' : 'off'}`
  );
  console.log('Tip: pass --live for read-only Supabase DB, --seed=<name> to simulate refreshes, or --no-diversity.');

  if (opts.surface === 'all' || opts.surface === 'feed') {
    const ranked = rankFeedPostsWithBreakdown(fx.posts, {
      viewerId: fx.viewerId,
      friendIds: fx.friendIds,
      followingIds: fx.followingIds,
      preferredTags: fx.preferredTags,
      signalsByPostId: fx.signalsByPostId,
      nowMs,
      applyDiversity: opts.applyDiversity,
      sessionSeed: opts.sessionSeed,
    });
    printPostSection('HOME FOR YOU FEED (FIXTURES)', ranked, opts.limit, fx.signalsByPostId);
  }

  if (opts.surface === 'all' || opts.surface === 'trending') {
    const ranked = rankTrendingPostsWithBreakdown(fx.posts, {
      signalsByPostId: fx.signalsByPostId,
      nowMs,
      applyDiversity: opts.applyDiversity,
    });
    printPostSection('TRENDING FEED (FIXTURES)', ranked, opts.limit, fx.signalsByPostId);
  }

  if (opts.surface === 'all' || opts.surface === 'videos') {
    const ranked = rankRecommendedVideosWithBreakdown(fx.posts, {
      viewerId: fx.viewerId,
      friendIds: fx.friendIds,
      watchedPostIds: fx.watchedPostIds,
      watchedAuthorIds: fx.watchedAuthorIds,
      preferredTags: fx.preferredTags,
      seedTags: fx.seedTags,
      seedAuthorId: fx.seedAuthorId,
      signalsByPostId: fx.signalsByPostId,
      nowMs,
      applyDiversity: opts.applyDiversity,
      sessionSeed: opts.sessionSeed,
    });
    printPostSection('VIDEO / REELS RECOMMENDATIONS (FIXTURES)', ranked, opts.limit, fx.signalsByPostId);
  }

  if (opts.surface === 'all' || opts.surface === 'creators') {
    const ranked = rankCreatorSuggestionsWithBreakdown(fx.creators, {
      viewerId: fx.viewerId,
      nowMs,
      sessionSeed: opts.sessionSeed,
    });
    printCreatorSection('CREATOR SUGGESTIONS (FIXTURES)', ranked, opts.limit);
  }
}

main().catch((err) => {
  console.error('Recommendation simulator failed:', err);
  process.exit(1);
});

