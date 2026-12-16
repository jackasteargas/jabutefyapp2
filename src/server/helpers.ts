import { and, desc, eq, inArray, or, sql } from 'drizzle-orm';
import { db } from '../db/index.ts';
import {
  auditLogs,
  comments,
  friendships,
  groups,
  notifications,
  pages,
  postMedia,
  postReactions,
  posts,
  savedPosts,
  users,
} from '../db/schema.ts';
import { sanitizeUserPublic } from './privacy.ts';
import { broadcastToUser, getOnlineUserIds } from './ws.ts';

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

export type SubtitleTrack = {
  lang: string;
  label: string;
  url: string;
};

export type HydratedPost = {
  id: number;
  authorId: number;
  author: ReturnType<typeof sanitizeUserPublic> & {
    friendshipStatus?: FollowStatus;
    followerCount?: number;
  };
  groupId: number | null;
  groupName: string | null;
  pageId: number | null;
  pageName: string | null;
  eventId: number | null;
  sharedPostId: number | null;
  sharedPost: HydratedPost | null;
  postType: string;
  content: string;
  linkUrl: string;
  linkTitle: string;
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
    subtitles: SubtitleTrack[];
  }>;
  reactionCounts: Record<string, number>;
  totalReactions: number;
  myReaction: string | null;
  commentCount: number;
  isSaved: boolean;
};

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
  const groupIds = Array.from(
    new Set(rawPosts.map((p) => p.groupId).filter((x): x is number => x !== null))
  );
  const pageIds = Array.from(
    new Set(rawPosts.map((p) => p.pageId).filter((x): x is number => x !== null))
  );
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
    commentCountRows,
    savedRows,
    groupRows,
    pageRows,
    sharedPostRows,
    friendshipRows,
    authorAllRels,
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
    groupIds.length > 0
      ? db.select().from(groups).where(inArray(groups.id, groupIds))
      : Promise.resolve([]),
    pageIds.length > 0
      ? db.select().from(pages).where(inArray(pages.id, pageIds))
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
    authorIds.length > 0
      ? db
          .select({
            requesterId: friendships.requesterId,
            addresseeId: friendships.addresseeId,
            status: friendships.status,
          })
          .from(friendships)
          .where(
            and(
              or(inArray(friendships.requesterId, authorIds), inArray(friendships.addresseeId, authorIds)),
              inArray(friendships.status, ['accepted', 'pending'])
            )
          )
      : Promise.resolve([]),
  ]);

  const followerCountMap = new Map<number, number>();
  const authorIdSet = new Set(authorIds);
  for (const rel of authorAllRels) {
    if (rel.status === 'accepted') {
      if (authorIdSet.has(rel.requesterId)) {
        followerCountMap.set(rel.requesterId, (followerCountMap.get(rel.requesterId) || 0) + 1);
      }
      if (authorIdSet.has(rel.addresseeId)) {
        followerCountMap.set(rel.addresseeId, (followerCountMap.get(rel.addresseeId) || 0) + 1);
      }
    } else if (rel.status === 'pending' && authorIdSet.has(rel.addresseeId)) {
      followerCountMap.set(rel.addresseeId, (followerCountMap.get(rel.addresseeId) || 0) + 1);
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
          followerCount: followerCountMap.get(u.id) ?? 0,
        },
      ];
    })
  );
  const groupMap = new Map(groupRows.map((g) => [g.id, g.name]));
  const pageMap = new Map(pageRows.map((p) => [p.id, p.name]));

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

  const commentCountMap = new Map(commentCountRows.map((c) => [c.postId, c.count]));
  const savedSet = new Set(savedRows.map((s) => s.postId));

  let sharedMap = new Map<number, HydratedPost>();
  if (sharedPostRows.length > 0 && depth === 0) {
    const hydratedShared = await hydratePosts(sharedPostRows, viewerId, 1);
    sharedMap = new Map(hydratedShared.map((sp) => [sp.id, sp]));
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
    };
    return {
      id: p.id,
      authorId: p.authorId,
      author,
      groupId: p.groupId,
      groupName: p.groupId ? groupMap.get(p.groupId) || null : null,
      pageId: p.pageId,
      pageName: p.pageId ? pageMap.get(p.pageId) || null : null,
      eventId: p.eventId,
      sharedPostId: p.sharedPostId,
      sharedPost: p.sharedPostId ? sharedMap.get(p.sharedPostId) || null : null,
      postType: p.postType,
      content: p.content,
      linkUrl: p.linkUrl,
      linkTitle: p.linkTitle,
      location: p.location,
      audience: p.audience,
      viewCount: p.viewCount || 0,
      createdAt: p.createdAt.toISOString(),
      updatedAt: p.updatedAt.toISOString(),
      media: mediaMap.get(p.id) || [],
      reactionCounts: reactionCountsMap.get(p.id) || {},
      totalReactions: totalReactionsMap.get(p.id) || 0,
      myReaction: myReactionMap.get(p.id) || null,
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
