import type { Express, Response } from 'express';
import { and, desc, eq, inArray, ne, sql } from 'drizzle-orm';
import { z } from 'zod';
import { db } from '../../db/index.ts';
import {
  groupMembers,
  groups,
  hiddenPosts,
  postMedia,
  posts,
  users,
  videoDownloads,
  videoPlaylistItems,
  videoPlaylists,
  videoWatchHistory,
} from '../../db/schema.ts';
import { optionalAuth, requireAuth, type AuthRequest } from '../auth.ts';
import { hydratePosts, type HydratedPost } from '../helpers.ts';
import { canViewPost, getBlockedUserIds, getFriendIds } from '../privacy.ts';

export function extractHashtags(text: string): string[] {
  const matches = text.match(/#[a-zA-Z0-9_]{2,50}/g) || [];
  return Array.from(new Set(matches.map((t) => t.toLowerCase())));
}

export interface RecommendationContext {
  viewerId: number | null;
  friendIds: Set<number>;
  watchedPostIds: Set<number>;
  watchedAuthorIds: Set<number>;
  preferredTags: Set<string>;
  seedTags: Set<string>;
  seedAuthorId: number | null;
  nowMs?: number;
}

/**
 * Pure ranking scorer for recommended videos:
 * combines related categories/tags, followed creators, watch history affinity,
 * trending/popularity (views + loves + comments), and recency.
 */
export function scoreRecommendedVideo(post: HydratedPost, ctx: RecommendationContext): number {
  const now = ctx.nowMs ?? Date.now();
  const hoursOld = Math.max(0.25, (now - new Date(post.createdAt).getTime()) / 3_600_000);
  const recencyScore = 36 / (hoursOld + 3);

  const postTags = extractHashtags(post.content);
  let seedTagMatches = 0;
  let historyTagMatches = 0;
  for (const tag of postTags) {
    if (ctx.seedTags.has(tag)) seedTagMatches++;
    if (ctx.preferredTags.has(tag)) historyTagMatches++;
  }

  const relatedCategoryScore = seedTagMatches * 18 + historyTagMatches * 9;
  const sameCreatorScore = ctx.seedAuthorId && post.authorId === ctx.seedAuthorId ? 14 : 0;
  const followedCreatorScore = ctx.friendIds.has(post.authorId) ? 20 : 0;
  const historyCreatorScore = ctx.watchedAuthorIds.has(post.authorId) ? 8 : 0;
  const popularScore =
    Math.log10(1 + (post.viewCount || 0)) * 8 +
    (post.totalReactions || 0) * 1.6 +
    (post.commentCount || 0) * 2.2;
  const alreadyWatchedPenalty = ctx.watchedPostIds.has(post.id) ? -12 : 0;

  return (
    recencyScore +
    relatedCategoryScore +
    sameCreatorScore +
    followedCreatorScore +
    historyCreatorScore +
    popularScore +
    alreadyWatchedPenalty
  );
}

export function rankRecommendedVideos(
  candidates: HydratedPost[],
  ctx: RecommendationContext,
  excludePostId?: number | null
): HydratedPost[] {
  const filtered = candidates.filter((p) => {
    if (excludePostId && p.id === excludePostId) return false;
    const hasVideo = p.media.some((m) => m.mediaType === 'video' && Boolean(m.url));
    return hasVideo;
  });

  return filtered
    .map((post) => ({ post, score: scoreRecommendedVideo(post, ctx) }))
    .sort((a, b) => b.score - a.score)
    .map((entry) => entry.post);
}

async function verifyVideoAccess(postId: number, viewerId: number | null) {
  const postRows = await db
    .select()
    .from(posts)
    .where(and(eq(posts.id, postId), eq(posts.isDeleted, false)))
    .limit(1);
  const targetPost = postRows[0];
  if (!targetPost) {
    return { ok: false as const, status: 404, error: 'Video not found' };
  }

  const [authorRows, mediaRows, friendIds, blockedIds, groupRows, membershipRows] =
    await Promise.all([
      db
        .select()
        .from(users)
        .where(and(eq(users.id, targetPost.authorId), eq(users.status, 'active')))
        .limit(1),
      db
        .select()
        .from(postMedia)
        .where(and(eq(postMedia.postId, postId), eq(postMedia.mediaType, 'video')))
        .orderBy(postMedia.sortOrder)
        .limit(1),
      viewerId ? getFriendIds(viewerId) : Promise.resolve(new Set<number>()),
      viewerId ? getBlockedUserIds(viewerId) : Promise.resolve(new Set<number>()),
      targetPost.groupId
        ? db
            .select({ privacy: groups.privacy })
            .from(groups)
            .where(eq(groups.id, targetPost.groupId))
            .limit(1)
        : Promise.resolve([]),
      viewerId && targetPost.groupId
        ? db
            .select()
            .from(groupMembers)
            .where(
              and(
                eq(groupMembers.groupId, targetPost.groupId),
                eq(groupMembers.userId, viewerId),
                eq(groupMembers.status, 'active')
              )
            )
            .limit(1)
        : Promise.resolve([]),
    ]);

  const author = authorRows[0];
  if (!author) {
    return { ok: false as const, status: 404, error: 'Creator not available' };
  }
  const videoMedia = mediaRows[0];
  if (!videoMedia) {
    return { ok: false as const, status: 404, error: 'Video media not available' };
  }

  const allowed = canViewPost({
    viewerId,
    authorId: targetPost.authorId,
    audience: targetPost.audience,
    authorPrivacyPosts: author.privacyPosts,
    friendIds,
    blockedIds,
    isGroupMember: membershipRows.length > 0,
    groupPrivacy: groupRows[0]?.privacy,
  });

  if (!allowed) {
    return { ok: false as const, status: 403, error: 'You do not have access to this video' };
  }

  return { ok: true as const, post: targetPost, author, videoMedia };
}

export function registerVideoRoutes(app: Express) {
  // ---------------- RECOMMENDED VIDEOS ----------------
  app.get('/api/videos/recommendations', optionalAuth, async (req: AuthRequest, res: Response) => {
    const viewer = req.currentUser || null;
    const excludePostIdRaw = req.query.excludePostId ? Number(req.query.excludePostId) : null;
    const excludePostId =
      excludePostIdRaw && Number.isInteger(excludePostIdRaw) && excludePostIdRaw > 0
        ? excludePostIdRaw
        : null;
    const limit = Math.min(Math.max(Number(req.query.limit) || 12, 1), 30);
    const offset = Math.max(Number(req.query.offset) || 0, 0);

    try {
      const [
        friendIds,
        blockedIds,
        hiddenRows,
        myGroupRows,
        allGroupRows,
        watchRows,
        seedRows,
        candidatePosts,
      ] = await Promise.all([
        viewer ? getFriendIds(viewer.id) : Promise.resolve(new Set<number>()),
        viewer ? getBlockedUserIds(viewer.id) : Promise.resolve(new Set<number>()),
        viewer
          ? db.select().from(hiddenPosts).where(eq(hiddenPosts.userId, viewer.id))
          : Promise.resolve([]),
        viewer
          ? db
              .select()
              .from(groupMembers)
              .where(and(eq(groupMembers.userId, viewer.id), eq(groupMembers.status, 'active')))
          : Promise.resolve([]),
        db.select({ id: groups.id, privacy: groups.privacy }).from(groups),
        viewer
          ? db
              .select({
                postId: videoWatchHistory.postId,
                authorId: posts.authorId,
                content: posts.content,
              })
              .from(videoWatchHistory)
              .innerJoin(posts, eq(videoWatchHistory.postId, posts.id))
              .where(eq(videoWatchHistory.userId, viewer.id))
              .orderBy(desc(videoWatchHistory.watchedAt))
              .limit(30)
          : Promise.resolve([]),
        excludePostId
          ? db
              .select({ authorId: posts.authorId, content: posts.content })
              .from(posts)
              .where(eq(posts.id, excludePostId))
              .limit(1)
          : Promise.resolve([]),
        db
          .select()
          .from(posts)
          .where(
            excludePostId
              ? and(
                  eq(posts.isDeleted, false),
                  eq(posts.postType, 'video'),
                  ne(posts.id, excludePostId)
                )
              : and(eq(posts.isDeleted, false), eq(posts.postType, 'video'))
          )
          .orderBy(desc(posts.createdAt))
          .limit(160),
      ]);

      const hiddenSet = new Set(hiddenRows.map((h) => h.postId));
      const memberGroupSet = new Set(myGroupRows.map((g) => g.groupId));
      const groupPrivacyMap = new Map(allGroupRows.map((g) => [g.id, g.privacy]));

      const authorIds = Array.from(new Set(candidatePosts.map((p) => p.authorId)));
      const authorRows =
        authorIds.length > 0
          ? await db.select().from(users).where(inArray(users.id, authorIds))
          : [];
      const authorMap = new Map(authorRows.map((a) => [a.id, a]));

      const visible = candidatePosts.filter((p) => {
        if (hiddenSet.has(p.id)) return false;
        const author = authorMap.get(p.authorId);
        if (!author || author.status !== 'active') return false;
        const groupPrivacy = p.groupId ? groupPrivacyMap.get(p.groupId) : undefined;
        const isMember = p.groupId ? memberGroupSet.has(p.groupId) : false;
        return canViewPost({
          viewerId: viewer?.id ?? null,
          authorId: p.authorId,
          audience: p.audience,
          authorPrivacyPosts: author.privacyPosts,
          friendIds,
          blockedIds,
          isGroupMember: isMember,
          groupPrivacy,
        });
      });

      const hydrated = await hydratePosts(visible, viewer?.id ?? null);

      const watchedPostIds = new Set<number>();
      const watchedAuthorIds = new Set<number>();
      const preferredTags = new Set<string>();
      for (const w of watchRows) {
        watchedPostIds.add(w.postId);
        watchedAuthorIds.add(w.authorId);
        for (const tag of extractHashtags(w.content)) {
          preferredTags.add(tag);
        }
      }

      const seedPost = seedRows[0];
      const seedTags = new Set<string>(seedPost ? extractHashtags(seedPost.content) : []);

      const ranked = rankRecommendedVideos(
        hydrated,
        {
          viewerId: viewer?.id ?? null,
          friendIds,
          watchedPostIds,
          watchedAuthorIds,
          preferredTags,
          seedTags,
          seedAuthorId: seedPost?.authorId ?? null,
        },
        excludePostId
      );

      const paged = ranked.slice(offset, offset + limit);
      return res.json({
        videos: paged,
        hasMore: offset + paged.length < ranked.length,
        nextOffset: offset + paged.length,
      });
    } catch (err) {
      console.error('Recommended videos query failed:', err);
      return res.status(500).json({ error: 'Failed to load recommended videos' });
    }
  });

  // ---------------- WATCH HISTORY ----------------
  app.get('/api/videos/history', requireAuth, async (req: AuthRequest, res: Response) => {
    const me = req.currentUser!;
    try {
      const rows = await db
        .select()
        .from(videoWatchHistory)
        .where(eq(videoWatchHistory.userId, me.id))
        .orderBy(desc(videoWatchHistory.watchedAt))
        .limit(40);
      if (rows.length === 0) return res.json({ history: [] });

      const postIds = rows.map((r) => r.postId);
      const postRows = await db
        .select()
        .from(posts)
        .where(and(inArray(posts.id, postIds), eq(posts.isDeleted, false)));
      const hydrated = await hydratePosts(postRows, me.id);
      const postMap = new Map(hydrated.map((p) => [p.id, p]));

      const history = rows
        .map((r) => {
          const post = postMap.get(r.postId);
          if (!post) return null;
          return {
            postId: r.postId,
            positionSec: r.positionSec,
            durationSec: r.durationSec,
            completed: r.completed,
            watchedAt: r.watchedAt.toISOString(),
            post,
          };
        })
        .filter((x): x is NonNullable<typeof x> => Boolean(x));

      return res.json({ history });
    } catch {
      return res.status(500).json({ error: 'Failed to load watch history' });
    }
  });

  app.post('/api/videos/:postId/history', requireAuth, async (req: AuthRequest, res: Response) => {
    const me = req.currentUser!;
    const postId = Number(req.params.postId);
    if (!Number.isInteger(postId) || postId <= 0) {
      return res.status(400).json({ error: 'Invalid video ID' });
    }
    const schema = z.object({
      positionSec: z.number().min(0).max(86400),
      durationSec: z.number().min(0).max(86400).optional().default(0),
      completed: z.boolean().optional().default(false),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: 'Invalid playback history data' });
    }

    try {
      const access = await verifyVideoAccess(postId, me.id);
      if (!access.ok) {
        return res.status(access.status).json({ error: access.error });
      }

      const pos = Math.round(parsed.data.positionSec);
      const dur = Math.round(parsed.data.durationSec);
      const completed = parsed.data.completed || (dur > 0 && pos >= dur - 2);

      await db
        .insert(videoWatchHistory)
        .values({
          userId: me.id,
          postId,
          positionSec: pos,
          durationSec: dur,
          completed,
          watchedAt: new Date(),
        })
        .onConflictDoUpdate({
          target: [videoWatchHistory.userId, videoWatchHistory.postId],
          set: {
            positionSec: pos,
            durationSec: dur > 0 ? dur : sql`${videoWatchHistory.durationSec}`,
            completed,
            watchedAt: new Date(),
          },
        });

      return res.json({ success: true, positionSec: pos, completed });
    } catch {
      return res.status(500).json({ error: 'Failed to save watch history' });
    }
  });

  // ---------------- PLAYLISTS & COLLECTIONS ----------------
  app.get('/api/playlists', requireAuth, async (req: AuthRequest, res: Response) => {
    const me = req.currentUser!;
    try {
      const lists = await db
        .select()
        .from(videoPlaylists)
        .where(eq(videoPlaylists.userId, me.id))
        .orderBy(desc(videoPlaylists.updatedAt));

      if (lists.length === 0) return res.json({ playlists: [] });

      const playlistIds = lists.map((l) => l.id);
      const items = await db
        .select({
          playlistId: videoPlaylistItems.playlistId,
          postId: videoPlaylistItems.postId,
          thumbnailUrl: postMedia.thumbnailUrl,
        })
        .from(videoPlaylistItems)
        .leftJoin(
          postMedia,
          and(eq(postMedia.postId, videoPlaylistItems.postId), eq(postMedia.mediaType, 'video'))
        )
        .where(inArray(videoPlaylistItems.playlistId, playlistIds))
        .orderBy(videoPlaylistItems.sortOrder, desc(videoPlaylistItems.createdAt));

      const map = new Map<number, { postIds: Set<number>; coverUrl: string }>();
      for (const it of items) {
        if (!map.has(it.playlistId)) {
          map.set(it.playlistId, { postIds: new Set<number>(), coverUrl: '' });
        }
        const entry = map.get(it.playlistId)!;
        entry.postIds.add(it.postId);
        if (!entry.coverUrl && it.thumbnailUrl) entry.coverUrl = it.thumbnailUrl;
      }

      return res.json({
        playlists: lists.map((pl) => {
          const meta = map.get(pl.id);
          const postIds = meta ? Array.from(meta.postIds) : [];
          return {
            id: pl.id,
            name: pl.name,
            description: pl.description,
            isPrivate: pl.isPrivate,
            itemCount: postIds.length,
            postIds,
            coverUrl: meta?.coverUrl || '',
            createdAt: pl.createdAt.toISOString(),
            updatedAt: pl.updatedAt.toISOString(),
          };
        }),
      });
    } catch {
      return res.status(500).json({ error: 'Failed to load playlists' });
    }
  });

  app.post('/api/playlists', requireAuth, async (req: AuthRequest, res: Response) => {
    const me = req.currentUser!;
    const schema = z.object({
      name: z.string().trim().min(1, 'Playlist name is required').max(80),
      description: z.string().trim().max(300).optional().default(''),
      isPrivate: z.boolean().optional().default(true),
      initialPostId: z.number().int().positive().optional(),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid playlist' });
    }

    try {
      if (parsed.data.initialPostId) {
        const access = await verifyVideoAccess(parsed.data.initialPostId, me.id);
        if (!access.ok) {
          return res.status(access.status).json({ error: access.error });
        }
      }

      const [created] = await db
        .insert(videoPlaylists)
        .values({
          userId: me.id,
          name: parsed.data.name,
          description: parsed.data.description,
          isPrivate: parsed.data.isPrivate,
        })
        .returning();

      const postIds: number[] = [];
      if (parsed.data.initialPostId) {
        await db
          .insert(videoPlaylistItems)
          .values({
            playlistId: created.id,
            postId: parsed.data.initialPostId,
            sortOrder: 0,
          })
          .onConflictDoNothing();
        postIds.push(parsed.data.initialPostId);
      }

      return res.status(201).json({
        playlist: {
          id: created.id,
          name: created.name,
          description: created.description,
          isPrivate: created.isPrivate,
          itemCount: postIds.length,
          postIds,
          coverUrl: '',
          createdAt: created.createdAt.toISOString(),
          updatedAt: created.updatedAt.toISOString(),
        },
      });
    } catch {
      return res.status(500).json({ error: 'Failed to create playlist' });
    }
  });

  app.get('/api/playlists/:id', requireAuth, async (req: AuthRequest, res: Response) => {
    const me = req.currentUser!;
    const playlistId = Number(req.params.id);
    if (!Number.isInteger(playlistId) || playlistId <= 0) {
      return res.status(400).json({ error: 'Invalid playlist ID' });
    }
    try {
      const rows = await db
        .select()
        .from(videoPlaylists)
        .where(eq(videoPlaylists.id, playlistId))
        .limit(1);
      const playlist = rows[0];
      if (!playlist) return res.status(404).json({ error: 'Playlist not found' });
      if (playlist.userId !== me.id && playlist.isPrivate) {
        return res.status(403).json({ error: 'You do not have access to this playlist' });
      }

      const itemRows = await db
        .select()
        .from(videoPlaylistItems)
        .where(eq(videoPlaylistItems.playlistId, playlistId))
        .orderBy(videoPlaylistItems.sortOrder, desc(videoPlaylistItems.createdAt));

      const postIds = itemRows.map((i) => i.postId);
      const postRows =
        postIds.length > 0
          ? await db
              .select()
              .from(posts)
              .where(and(inArray(posts.id, postIds), eq(posts.isDeleted, false)))
          : [];
      const hydrated = await hydratePosts(postRows, me.id);
      const postMap = new Map(hydrated.map((p) => [p.id, p]));
      const orderedVideos = postIds
        .map((id) => postMap.get(id))
        .filter((p): p is HydratedPost => Boolean(p));

      return res.json({
        playlist: {
          id: playlist.id,
          name: playlist.name,
          description: playlist.description,
          isPrivate: playlist.isPrivate,
          videos: orderedVideos,
        },
      });
    } catch {
      return res.status(500).json({ error: 'Failed to load playlist' });
    }
  });

  app.post('/api/playlists/:id/items', requireAuth, async (req: AuthRequest, res: Response) => {
    const me = req.currentUser!;
    const playlistId = Number(req.params.id);
    const postId = Number(req.body?.postId);
    if (!Number.isInteger(playlistId) || !Number.isInteger(postId) || postId <= 0) {
      return res.status(400).json({ error: 'Invalid playlist or video ID' });
    }
    try {
      const plRows = await db
        .select()
        .from(videoPlaylists)
        .where(eq(videoPlaylists.id, playlistId))
        .limit(1);
      if (!plRows[0]) return res.status(404).json({ error: 'Playlist not found' });
      if (plRows[0].userId !== me.id) {
        return res.status(403).json({ error: 'Only the playlist owner can add videos' });
      }

      const access = await verifyVideoAccess(postId, me.id);
      if (!access.ok) {
        return res.status(access.status).json({ error: access.error });
      }

      await db
        .insert(videoPlaylistItems)
        .values({ playlistId, postId, sortOrder: 0 })
        .onConflictDoNothing();

      await db
        .update(videoPlaylists)
        .set({ updatedAt: new Date() })
        .where(eq(videoPlaylists.id, playlistId));

      return res.status(201).json({ success: true, playlistId, postId });
    } catch {
      return res.status(500).json({ error: 'Failed to add video to playlist' });
    }
  });

  app.delete(
    '/api/playlists/:id/items/:postId',
    requireAuth,
    async (req: AuthRequest, res: Response) => {
      const me = req.currentUser!;
      const playlistId = Number(req.params.id);
      const postId = Number(req.params.postId);
      if (!Number.isInteger(playlistId) || !Number.isInteger(postId)) {
        return res.status(400).json({ error: 'Invalid playlist or video ID' });
      }
      try {
        const plRows = await db
          .select()
          .from(videoPlaylists)
          .where(eq(videoPlaylists.id, playlistId))
          .limit(1);
        if (!plRows[0]) return res.status(404).json({ error: 'Playlist not found' });
        if (plRows[0].userId !== me.id) {
          return res.status(403).json({ error: 'Only the playlist owner can modify this playlist' });
        }

        await db
          .delete(videoPlaylistItems)
          .where(
            and(
              eq(videoPlaylistItems.playlistId, playlistId),
              eq(videoPlaylistItems.postId, postId)
            )
          );
        return res.json({ success: true });
      } catch {
        return res.status(500).json({ error: 'Failed to remove video from playlist' });
      }
    }
  );

  app.delete('/api/playlists/:id', requireAuth, async (req: AuthRequest, res: Response) => {
    const me = req.currentUser!;
    const playlistId = Number(req.params.id);
    if (!Number.isInteger(playlistId)) {
      return res.status(400).json({ error: 'Invalid playlist ID' });
    }
    try {
      const plRows = await db
        .select()
        .from(videoPlaylists)
        .where(eq(videoPlaylists.id, playlistId))
        .limit(1);
      if (!plRows[0]) return res.status(404).json({ error: 'Playlist not found' });
      if (plRows[0].userId !== me.id) {
        return res.status(403).json({ error: 'Not authorized to delete this playlist' });
      }
      await db.delete(videoPlaylists).where(eq(videoPlaylists.id, playlistId));
      return res.json({ success: true });
    } catch {
      return res.status(500).json({ error: 'Failed to delete playlist' });
    }
  });

  // ---------------- OFFLINE DOWNLOADS METADATA & AUTHORIZATION ----------------
  app.get('/api/downloads', requireAuth, async (req: AuthRequest, res: Response) => {
    const me = req.currentUser!;
    try {
      const rows = await db
        .select()
        .from(videoDownloads)
        .where(eq(videoDownloads.userId, me.id))
        .orderBy(desc(videoDownloads.updatedAt));
      if (rows.length === 0) return res.json({ downloads: [] });

      const postIds = rows.map((r) => r.postId);
      const postRows = await db
        .select()
        .from(posts)
        .where(and(inArray(posts.id, postIds), eq(posts.isDeleted, false)));
      const hydrated = await hydratePosts(postRows, me.id);
      const postMap = new Map(hydrated.map((p) => [p.id, p]));

      const downloads = rows.map((r) => ({
        id: r.id,
        postId: r.postId,
        status: r.status,
        sizeBytes: r.sizeBytes,
        downloadedBytes: r.downloadedBytes,
        mimeType: r.mimeType,
        downloadedAt: r.downloadedAt ? r.downloadedAt.toISOString() : null,
        updatedAt: r.updatedAt.toISOString(),
        post: postMap.get(r.postId) || null,
      }));

      return res.json({ downloads });
    } catch {
      return res.status(500).json({ error: 'Failed to load downloads metadata' });
    }
  });

  app.post('/api/downloads/authorize', requireAuth, async (req: AuthRequest, res: Response) => {
    const me = req.currentUser!;
    const postId = Number(req.body?.postId);
    if (!Number.isInteger(postId) || postId <= 0) {
      return res.status(400).json({ error: 'Invalid video ID' });
    }
    try {
      const access = await verifyVideoAccess(postId, me.id);
      if (!access.ok) {
        return res.status(access.status).json({ error: access.error });
      }
      if (!access.videoMedia.allowDownloads) {
        return res
          .status(403)
          .json({ error: 'Creator has disabled offline downloads for this video' });
      }

      const [record] = await db
        .insert(videoDownloads)
        .values({
          userId: me.id,
          postId,
          status: 'downloading',
          sizeBytes: 0,
          downloadedBytes: 0,
          mimeType: 'video/mp4',
          updatedAt: new Date(),
        })
        .onConflictDoUpdate({
          target: [videoDownloads.userId, videoDownloads.postId],
          set: {
            status: 'downloading',
            updatedAt: new Date(),
          },
        })
        .returning();

      return res.status(201).json({
        authorized: true,
        download: record,
        media: {
          id: access.videoMedia.id,
          url: access.videoMedia.url,
          thumbnailUrl: access.videoMedia.thumbnailUrl || '',
          durationSec: access.videoMedia.durationSec || 0,
          allowDownloads: access.videoMedia.allowDownloads,
        },
      });
    } catch {
      return res.status(500).json({ error: 'Failed to authorize download' });
    }
  });

  app.patch('/api/downloads/:postId', requireAuth, async (req: AuthRequest, res: Response) => {
    const me = req.currentUser!;
    const postId = Number(req.params.postId);
    if (!Number.isInteger(postId) || postId <= 0) {
      return res.status(400).json({ error: 'Invalid video ID' });
    }
    const schema = z.object({
      status: z.enum(['downloading', 'completed', 'failed']).optional(),
      sizeBytes: z.number().int().min(0).max(2_000_000_000).optional(),
      downloadedBytes: z.number().int().min(0).max(2_000_000_000).optional(),
      mimeType: z.string().min(1).max(120).optional(),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: 'Invalid download metadata' });
    }

    try {
      const existing = await db
        .select()
        .from(videoDownloads)
        .where(and(eq(videoDownloads.userId, me.id), eq(videoDownloads.postId, postId)))
        .limit(1);
      if (!existing[0]) {
        return res.status(404).json({ error: 'Download record not found' });
      }

      const [updated] = await db
        .update(videoDownloads)
        .set({
          ...parsed.data,
          downloadedAt:
            parsed.data.status === 'completed' ? new Date() : existing[0].downloadedAt,
          updatedAt: new Date(),
        })
        .where(and(eq(videoDownloads.userId, me.id), eq(videoDownloads.postId, postId)))
        .returning();

      return res.json({ download: updated });
    } catch {
      return res.status(500).json({ error: 'Failed to update download metadata' });
    }
  });

  app.delete('/api/downloads/:postId', requireAuth, async (req: AuthRequest, res: Response) => {
    const me = req.currentUser!;
    const postId = Number(req.params.postId);
    if (!Number.isInteger(postId) || postId <= 0) {
      return res.status(400).json({ error: 'Invalid video ID' });
    }
    try {
      await db
        .delete(videoDownloads)
        .where(and(eq(videoDownloads.userId, me.id), eq(videoDownloads.postId, postId)));
      return res.json({ success: true });
    } catch {
      return res.status(500).json({ error: 'Failed to remove download record' });
    }
  });

  app.delete('/api/downloads', requireAuth, async (req: AuthRequest, res: Response) => {
    const me = req.currentUser!;
    try {
      await db.delete(videoDownloads).where(eq(videoDownloads.userId, me.id));
      return res.json({ success: true });
    } catch {
      return res.status(500).json({ error: 'Failed to clear downloads metadata' });
    }
  });
}
