import { and, desc, eq, inArray, or, sql } from 'drizzle-orm';
import { db } from '../db/index.ts';
import {
  auditLogs,
  comments,
  friendships,
  notifications,
  postMedia,
  postRatings,
  postReactions,
  posts,
  savedPosts,
  systemSettings,
  users,
} from '../db/schema.ts';
import { canViewPost, getBlockedUserIds, getFriendIds, sanitizeUserPublic } from './privacy.ts';
import { broadcastToUser, getOnlineUserIds } from './ws.ts';
import { buildPushDeepLink, dispatchPushToUser, shouldSendPushForUser } from './push.ts';

const MENTION_MATCH_RE = /(?:^|[\s([{"'.,!?;:\-–—])@([a-zA-Z0-9_]{3,30})/g;

export function extractMentionHandles(text: string): string[] {
  if (!text) return [];
  const seen = new Set<string>();
  const out: string[] = [];
  let match: RegExpExecArray | null;
  MENTION_MATCH_RE.lastIndex = 0;
  while ((match = MENTION_MATCH_RE.exec(text)) !== null) {
    const handle = match[1].toLowerCase();
    if (!seen.has(handle)) {
      seen.add(handle);
      out.push(handle);
    }
    if (out.length >= 20) break;
  }
  return out;
}

export async function notifyMentionedUsers(params: {
  text: string;
  actorId: number;
  actorName: string;
  postId: number;
  dedupePrefix: string;
  sourceLabel: 'post' | 'comment';
  excludeUserIds?: number[];
}): Promise<void> {
  const handles = extractMentionHandles(params.text);
  if (handles.length === 0) return;
  try {
    const mentioned = await db
      .select({ id: users.id, username: users.username, status: users.status })
      .from(users)
      .where(inArray(sql`lower(${users.username})`, handles));

    const excluded = new Set<number>([params.actorId, ...(params.excludeUserIds || [])]);
    for (const target of mentioned) {
      if (target.status !== 'active' || excluded.has(target.id)) continue;
      excluded.add(target.id);
      await createNotification({
        recipientId: target.id,
        actorId: params.actorId,
        type: 'mention',
        entityType: 'post',
        entityId: params.postId,
        message: `${params.actorName} mentioned you in a ${params.sourceLabel}`,
        dedupeKey: `${params.dedupePrefix}_${target.id}`,
      });
    }
  } catch (err) {
    console.error('Failed to notify mentioned users:', err);
  }
}

export async function createNotification(params: {
  recipientId: number;
  actorId?: number | null;
  type: string;
  entityType?: string;
  entityId?: number | null;
  message: string;
  dedupeKey?: string;
}) {
  if (params.actorId && params.actorId === params.recipientId) {
    return;
  }
  try {
    const [inserted] = await db
      .insert(notifications)
      .values({
        recipientId: params.recipientId,
        actorId: params.actorId ?? null,
        type: params.type,
        entityType: params.entityType ?? '',
        entityId: params.entityId ?? null,
        message: params.message,
        dedupeKey: params.dedupeKey ?? null,
      })
      .onConflictDoNothing()
      .returning();

    if (inserted) {
      let actorSummary: ReturnType<typeof sanitizeUserPublic> | null = null;
      if (params.actorId) {
        const actorRow = await db
          .select()
          .from(users)
          .where(eq(users.id, params.actorId))
          .limit(1);
        if (actorRow[0]) {
          actorSummary = sanitizeUserPublic(actorRow[0], getOnlineUserIds());
        }
      }
      broadcastToUser(params.recipientId, 'notification:new', {
        ...inserted,
        actor: actorSummary,
      });

      const recipientRows = await db
        .select({
          notifyLikes: users.notifyLikes,
          notifyComments: users.notifyComments,
          notifyFriendRequests: users.notifyFriendRequests,
          notifyMessages: users.notifyMessages,
        })
        .from(users)
        .where(eq(users.id, params.recipientId))
        .limit(1);

      const recipientPrefs = recipientRows[0];
      if (!recipientPrefs || shouldSendPushForUser(recipientPrefs, params.type)) {
        const deepLink = buildPushDeepLink({
          type: params.type,
          entityType: params.entityType,
          entityId: params.entityId,
          actorUsername: actorSummary?.username,
        });
        void dispatchPushToUser(params.recipientId, {
          title: actorSummary?.fullName || 'jabutefy',
          body: params.message,
          url: deepLink,
          tag: params.dedupeKey || `${params.type}_${params.entityId ?? 'general'}`,
          icon: actorSummary?.avatarUrl || '/favicon.ico',
          type: params.type,
          entityType: params.entityType,
          entityId: params.entityId,
          actorUsername: actorSummary?.username,
        }).catch(() => {});
      }
    }
  } catch (err) {
    console.error('Failed to create notification:', err);
  }
}

export async function writeAuditLog(params: {
  adminId: number;
  action: string;
  targetType?: string;
  targetId?: number | null;
  metadata?: Record<string, unknown>;
}) {
  try {
    await db.insert(auditLogs).values({
      adminId: params.adminId,
      action: params.action,
      targetType: params.targetType ?? '',
      targetId: params.targetId ?? null,
      metadata: JSON.stringify(params.metadata ?? {}),
    });
  } catch (err) {
    console.error('Failed to write audit log:', err);
  }
}

export type FollowStatus = 'self' | 'friends' | 'outgoing' | 'incoming' | 'none';

export interface UserFollowCounts {
  userId: number;
  followerCount: number;
  followingCount: number;
  friendsCount: number;
}

export async function getUserFollowCountsMap(
  userIds: number[]
): Promise<Map<number, UserFollowCounts>> {
  const uniqueIds = Array.from(
    new Set(userIds.filter((id) => Number.isInteger(id) && id > 0))
  );
  const countsMap = new Map<number, UserFollowCounts>();
  for (const id of uniqueIds) {
    countsMap.set(id, {
      userId: id,
      followerCount: 0,
      followingCount: 0,
      friendsCount: 0,
    });
  }
  if (uniqueIds.length === 0) return countsMap;

  const targetSet = new Set(uniqueIds);
  const rels = await db
    .select({
      requesterId: friendships.requesterId,
      addresseeId: friendships.addresseeId,
      status: friendships.status,
    })
    .from(friendships)
    .where(
      and(
        or(
          inArray(friendships.requesterId, uniqueIds),
          inArray(friendships.addresseeId, uniqueIds)
        ),
        inArray(friendships.status, ['accepted', 'pending'])
      )
    );

  for (const rel of rels) {
    if (rel.status === 'accepted') {
      if (targetSet.has(rel.requesterId)) {
        const entry = countsMap.get(rel.requesterId)!;
        entry.followerCount += 1;
        entry.followingCount += 1;
        entry.friendsCount += 1;
      }
      if (targetSet.has(rel.addresseeId)) {
        const entry = countsMap.get(rel.addresseeId)!;
        entry.followerCount += 1;
        entry.followingCount += 1;
        entry.friendsCount += 1;
      }
    } else if (rel.status === 'pending') {
      if (targetSet.has(rel.addresseeId)) {
        countsMap.get(rel.addresseeId)!.followerCount += 1;
      }
      if (targetSet.has(rel.requesterId)) {
        countsMap.get(rel.requesterId)!.followingCount += 1;
      }
    }
  }

  return countsMap;
}

export type SubtitleTrack = {
  lang: string;
  label: string;
  url: string;
};

export type MediaFraming = {
  crop?: 'original' | '4:5' | '1:1' | '16:9';
  focusX?: number; // 0..100
  focusY?: number; // 0..100
  zoom?: number;   // 1..2.5
};

export type HydratedPost = {
  id: number;
  authorId: number;
  author: ReturnType<typeof sanitizeUserPublic> & {
    friendshipStatus?: FollowStatus;
    followerCount?: number;
    giftsApproved?: boolean;
  };
  eventId: number | null;
  sharedPostId: number | null;
  sharedPost: HydratedPost | null;
  postType: string;
  content: string;
  linkUrl: string;
  linkTitle: string;
  linkDescription?: string;
  linkImage?: string;
  location: string;
  audience: string;
  viewCount: number;
  createdAt: string;
  updatedAt: string;
  media: Array<{
    id: number;
    url: string;
    thumbnailUrl: string;
    mediaType: string;
    caption: string;
    durationSec: number;
    width: number;
    height: number;
    allowDownloads: boolean;
    blurDataUrl?: string;
    framing?: MediaFraming | null;
    subtitles: SubtitleTrack[];
  }>;
  reactionCounts: Record<string, number>;
  totalReactions: number;
  myReaction: string | null;
  ratingCount: number;
  averageRating: number;
  myRating: number | null;
  repostCount: number;
  isReposted: boolean;
  commentCount: number;
  isSaved: boolean;
};

function parseFramingJson(raw: string | null | undefined): MediaFraming | null {
  if (!raw) return null;
  try {
    const obj = JSON.parse(raw) as Partial<MediaFraming>;
    if (!obj || typeof obj !== 'object') return null;
    const crop =
      obj.crop === 'original' || obj.crop === '4:5' || obj.crop === '1:1' || obj.crop === '16:9'
        ? obj.crop
        : 'original';
    const focusX =
      typeof obj.focusX === 'number' && Number.isFinite(obj.focusX)
        ? Math.max(0, Math.min(100, Math.round(obj.focusX * 10) / 10))
        : 50;
    const focusY =
      typeof obj.focusY === 'number' && Number.isFinite(obj.focusY)
        ? Math.max(0, Math.min(100, Math.round(obj.focusY * 10) / 10))
        : 50;
    const zoom =
      typeof obj.zoom === 'number' && Number.isFinite(obj.zoom)
        ? Math.max(1, Math.min(2.5, Math.round(obj.zoom * 100) / 100))
        : 1;
    return { crop, focusX, focusY, zoom };
  } catch {
    return null;
  }
}

function parseSubtitlesJson(raw: string | null | undefined): SubtitleTrack[] {
  if (!raw) return [];
  try {
    const arr = JSON.parse(raw);
    if (!Array.isArray(arr)) return [];
    return arr
      .filter(
        (t): t is SubtitleTrack =>
          Boolean(t) &&
          typeof t.lang === 'string' &&
          typeof t.label === 'string' &&
          typeof t.url === 'string' &&
          isSafeMediaOrHttpUrl(t.url)
      )
      .slice(0, 12);
  } catch {
    return [];
  }
}

export async function hydratePosts(
  rawPosts: Array<typeof posts.$inferSelect>,
  viewerId: number | null,
  depth = 0
): Promise<HydratedPost[]> {
  if (rawPosts.length === 0) return [];

  const postIds = rawPosts.map((p) => p.id);
  const authorIds = Array.from(new Set(rawPosts.map((p) => p.authorId)));
  const sharedIds =
    depth === 0
      ? Array.from(
          new Set(rawPosts.map((p) => p.sharedPostId).filter((x): x is number => x !== null))
        )
      : [];

  const onlineSet = getOnlineUserIds();

  const [
    authorRows,
    mediaRows,
    reactionRows,
    ratingAggRows,
    myRatingRows,
    repostAggRows,
    myRepostRows,
    commentCountRows,
    savedRows,
    sharedPostRows,
    friendshipRows,
    followCountsMap,
    giftSettingRows,
  ] = await Promise.all([
    db.select().from(users).where(inArray(users.id, authorIds)),
    db
      .select()
      .from(postMedia)
      .where(inArray(postMedia.postId, postIds))
      .orderBy(postMedia.sortOrder),
    db.select().from(postReactions).where(inArray(postReactions.postId, postIds)),
    db
      .select({
        postId: postRatings.postId,
        count: sql<number>`count(*)::int`,
        average: sql<number>`coalesce(round(avg(${postRatings.rating})::numeric, 2), 0)::float8`,
      })
      .from(postRatings)
      .where(inArray(postRatings.postId, postIds))
      .groupBy(postRatings.postId),
    viewerId
      ? db
          .select({ postId: postRatings.postId, rating: postRatings.rating })
          .from(postRatings)
          .where(and(inArray(postRatings.postId, postIds), eq(postRatings.userId, viewerId)))
      : Promise.resolve([]),
    db
      .select({
        sharedPostId: posts.sharedPostId,
        count: sql<number>`count(*)::int`,
      })
      .from(posts)
      .where(
        and(
          inArray(posts.sharedPostId, postIds),
          eq(posts.isDeleted, false),
          sql`${posts.moderationStatus} NOT IN ('hidden', 'removed')`
        )
      )
      .groupBy(posts.sharedPostId),
    viewerId
      ? db
          .select({ sharedPostId: posts.sharedPostId })
          .from(posts)
          .where(
            and(
              inArray(posts.sharedPostId, postIds),
              eq(posts.authorId, viewerId),
              eq(posts.isDeleted, false),
              eq(posts.content, '')
            )
          )
      : Promise.resolve([]),
    db
      .select({
        postId: comments.postId,
        count: sql<number>`count(*)::int`,
      })
      .from(comments)
      .where(and(inArray(comments.postId, postIds), eq(comments.isDeleted, false)))
      .groupBy(comments.postId),
    viewerId
      ? db
          .select()
          .from(savedPosts)
          .where(and(inArray(savedPosts.postId, postIds), eq(savedPosts.userId, viewerId)))
      : Promise.resolve([]),
    sharedIds.length > 0
      ? db
          .select()
          .from(posts)
          .where(and(inArray(posts.id, sharedIds), eq(posts.isDeleted, false)))
      : Promise.resolve([]),
    viewerId && authorIds.length > 0
      ? db
          .select()
          .from(friendships)
          .where(
            or(
              and(eq(friendships.requesterId, viewerId), inArray(friendships.addresseeId, authorIds)),
              and(eq(friendships.addresseeId, viewerId), inArray(friendships.requesterId, authorIds))
            )
          )
      : Promise.resolve([]),
    getUserFollowCountsMap(authorIds),
    authorIds.length > 0
      ? db
          .select({ key: systemSettings.key, value: systemSettings.value })
          .from(systemSettings)
          .where(inArray(systemSettings.key, authorIds.map((id) => `creator_gift_settings:${id}`)))
      : Promise.resolve([]),
  ]);

  const giftApprovedSet = new Set<number>();
  for (const row of giftSettingRows) {
    if (!row.value) continue;
    try {
      const parsed = JSON.parse(row.value) as { approvedForGifts?: boolean };
      if (parsed.approvedForGifts === true) {
        const uid = Number(row.key.slice('creator_gift_settings:'.length));
        if (Number.isInteger(uid) && uid > 0) giftApprovedSet.add(uid);
      }
    } catch {
      // Ignore malformed settings JSON
    }
  }

  const followStatusMap = new Map<number, FollowStatus>();
  if (viewerId) {
    for (const rel of friendshipRows) {
      const otherId = rel.requesterId === viewerId ? rel.addresseeId : rel.requesterId;
      if (rel.status === 'accepted') {
        followStatusMap.set(otherId, 'friends');
      } else if (rel.status === 'pending') {
        followStatusMap.set(otherId, rel.requesterId === viewerId ? 'outgoing' : 'incoming');
      }
    }
  }

  const authorMap = new Map(
    authorRows.map((u) => {
      const status: FollowStatus = !viewerId
        ? 'none'
        : u.id === viewerId
          ? 'self'
          : followStatusMap.get(u.id) ?? 'none';
      return [
        u.id,
        {
          ...sanitizeUserPublic(u, onlineSet),
          friendshipStatus: status,
          followerCount: followCountsMap.get(u.id)?.followerCount ?? 0,
          giftsApproved: giftApprovedSet.has(u.id),
        },
      ];
    })
  );

  const mediaMap = new Map<number, HydratedPost['media']>();
  for (const m of mediaRows) {
    if (!mediaMap.has(m.postId)) mediaMap.set(m.postId, []);
    mediaMap.get(m.postId)!.push({
      id: m.id,
      url: m.url,
      thumbnailUrl: m.thumbnailUrl || '',
      mediaType: m.mediaType,
      caption: m.caption,
      durationSec: m.durationSec || 0,
      width: m.width || 0,
      height: m.height || 0,
      allowDownloads: m.allowDownloads ?? true,
      blurDataUrl: m.blurDataUrl || '',
      framing: parseFramingJson(m.framingJson),
      subtitles: parseSubtitlesJson(m.subtitlesJson),
    });
  }

  const reactionCountsMap = new Map<number, Record<string, number>>();
  const totalReactionsMap = new Map<number, number>();
  const myReactionMap = new Map<number, string>();
  for (const r of reactionRows) {
    if (!reactionCountsMap.has(r.postId)) reactionCountsMap.set(r.postId, {});
    const counts = reactionCountsMap.get(r.postId)!;
    counts[r.type] = (counts[r.type] || 0) + 1;
    totalReactionsMap.set(r.postId, (totalReactionsMap.get(r.postId) || 0) + 1);
    if (viewerId && r.userId === viewerId) {
      myReactionMap.set(r.postId, r.type);
    }
  }

  const ratingAggMap = new Map<number, { count: number; average: number }>();
  for (const row of ratingAggRows) {
    ratingAggMap.set(row.postId, {
      count: Number(row.count) || 0,
      average: Number(row.average) || 0,
    });
  }
  const myRatingMap = new Map<number, number>();
  for (const row of myRatingRows) {
    myRatingMap.set(row.postId, Number(row.rating));
  }
  const repostCountMap = new Map<number, number>();
  for (const row of repostAggRows) {
    if (row.sharedPostId !== null) {
      repostCountMap.set(row.sharedPostId, Number(row.count) || 0);
    }
  }
  const myRepostSet = new Set<number>();
  for (const row of myRepostRows) {
    if (row.sharedPostId !== null) {
      myRepostSet.add(row.sharedPostId);
    }
  }

  const commentCountMap = new Map(commentCountRows.map((c) => [c.postId, c.count]));
  const savedSet = new Set(savedRows.map((s) => s.postId));

  let sharedMap = new Map<number, HydratedPost>();
  if (sharedPostRows.length > 0 && depth === 0) {
    const [sharedAuthorRows, viewerFriendIds, viewerBlockedIds] = await Promise.all([
      db
        .select({ id: users.id, privacyPosts: users.privacyPosts, status: users.status })
        .from(users)
        .where(inArray(users.id, Array.from(new Set(sharedPostRows.map((sp) => sp.authorId))))),
      viewerId ? getFriendIds(viewerId) : Promise.resolve(new Set<number>()),
      viewerId ? getBlockedUserIds(viewerId) : Promise.resolve(new Set<number>()),
    ]);
    const sharedAuthorMap = new Map(sharedAuthorRows.map((u) => [u.id, u]));
    const visibleSharedPosts = sharedPostRows.filter((sp) => {
      if (sp.moderationStatus === 'hidden' || sp.moderationStatus === 'removed') return false;
      const spAuthor = sharedAuthorMap.get(sp.authorId);
      if (!spAuthor || spAuthor.status !== 'active') return false;
      return canViewPost({
        viewerId,
        authorId: sp.authorId,
        audience: sp.audience,
        authorPrivacyPosts: spAuthor.privacyPosts,
        friendIds: viewerFriendIds,
        blockedIds: viewerBlockedIds,
      });
    });
    if (visibleSharedPosts.length > 0) {
      const hydratedShared = await hydratePosts(visibleSharedPosts, viewerId, 1);
      sharedMap = new Map(hydratedShared.map((sp) => [sp.id, sp]));
    }
  }

  return rawPosts.map((p) => {
    const author = authorMap.get(p.authorId) || {
      id: p.authorId,
      username: 'member',
      firstName: 'jabutefy',
      lastName: 'Member',
      fullName: 'jabutefy Member',
      avatarUrl: '',
      coverUrl: '',
      bio: '',
      role: 'user',
      isVerified: false,
      isOnline: false,
      lastSeenAt: '',
      friendshipStatus: 'none' as FollowStatus,
      followerCount: 0,
      giftsApproved: false,
    };
    return {
      id: p.id,
      authorId: p.authorId,
      author,
      eventId: p.eventId,
      sharedPostId: p.sharedPostId,
      sharedPost: p.sharedPostId ? sharedMap.get(p.sharedPostId) || null : null,
      postType: p.postType,
      content: p.content,
      linkUrl: p.linkUrl,
      linkTitle: p.linkTitle,
      linkDescription: p.linkDescription || '',
      linkImage: p.linkImage || '',
      location: p.location,
      audience: p.audience,
      viewCount: p.viewCount || 0,
      createdAt: p.createdAt.toISOString(),
      updatedAt: p.updatedAt.toISOString(),
      media: mediaMap.get(p.id) || [],
      reactionCounts: reactionCountsMap.get(p.id) || {},
      totalReactions: totalReactionsMap.get(p.id) || 0,
      myReaction: myReactionMap.get(p.id) || null,
      ratingCount: ratingAggMap.get(p.id)?.count || 0,
      averageRating: ratingAggMap.get(p.id)?.average || 0,
      myRating: myRatingMap.get(p.id) ?? null,
      repostCount: repostCountMap.get(p.id) || 0,
      isReposted: myRepostSet.has(p.id),
      commentCount: commentCountMap.get(p.id) || 0,
      isSaved: savedSet.has(p.id),
    };
  });
}

export function slugify(input: string): string {
  return (
    input
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 48) || 'item'
  );
}

export function isSafeMediaOrHttpUrl(raw: string | undefined | null): boolean {
  if (!raw) return true;
  const val = raw.trim();
  if (!val) return true;
  if (
    val.startsWith('/api/media/file/') ||
    val.startsWith('/src/assets/images/') ||
    val.startsWith('/assets/')
  ) {
    return !val.includes('..') && !/[\r\n\s]/.test(val);
  }
  if (/^sticker:[a-z0-9_-]{1,40}$/i.test(val)) {
    return true;
  }
  try {
    const parsed = new URL(val);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
}

export async function safeQuery<T>(fn: () => Promise<T>, label: string): Promise<T> {
  try {
    return await fn();
  } catch (err) {
    console.error(`${label} failed:`, err);
    throw new Error('Database operation failed. Please try again.', { cause: err });
  }
}

export { desc };
