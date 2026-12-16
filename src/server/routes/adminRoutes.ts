import type { Express, Response } from 'express';
import { and, desc, eq, gte, ilike, inArray, lt, ne, or, sql } from 'drizzle-orm';
import { z } from 'zod';
import { db } from '../../db/index.ts';
import {
  auditLogs,
  comments,
  contentFilterRules,
  events,
  friendships,
  groups,
  marketplaceListings,
  mediaAssets,
  moderationQueue,
  pages,
  postMedia,
  postReactions,
  posts,
  reports,
  sponsoredItems,
  stories,
  storyViews,
  systemSettings,
  users,
} from '../../db/schema.ts';
import { requireAuth, requirePermission, type AuthRequest } from '../auth.ts';
import { isSafeMediaOrHttpUrl, writeAuditLog } from '../helpers.ts';
import { classifyPostTargetType } from '../moderation.ts';
import { cleanupStorageForPostIds } from '../mediaCleanup.ts';
import { isMainAdminRole } from '../permissions.ts';
import { broadcastAll, broadcastToAdmins, broadcastToUser, getOnlineUserIds } from '../ws.ts';
import { registerAdminExtendedRoutes } from './adminExtendedRoutes.ts';

export function registerAdminRoutes(app: Express) {
  // User report submission (any authenticated user)
  app.post('/api/reports', requireAuth, async (req: AuthRequest, res: Response) => {
    const me = req.currentUser!;
    const schema = z.object({
      targetType: z.enum(['post', 'comment', 'user', 'group', 'page', 'listing']),
      targetId: z.number().int().positive(),
      reason: z.string().min(3).max(160),
      details: z.string().max(1000).optional().default(''),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: 'Invalid report payload' });

    try {
      const [created] = await db
        .insert(reports)
        .values({
          reporterId: me.id,
          targetType: parsed.data.targetType,
          targetId: parsed.data.targetId,
          reason: parsed.data.reason.trim(),
          details: parsed.data.details.trim(),
          status: 'open',
        })
        .returning();
      broadcastToAdmins('admin:report_new', {
        report: {
          ...created,
          createdAt: created.createdAt.toISOString(),
          updatedAt: created.updatedAt.toISOString(),
        },
      });
      return res.status(201).json({ report: created });
    } catch {
      return res.status(500).json({ error: 'Failed to submit report' });
    }
  });

  // Public active sponsored items (configured by admins)
  app.get('/api/sponsored', async (_req, res: Response) => {
    try {
      const items = await db
        .select()
        .from(sponsoredItems)
        .where(eq(sponsoredItems.isActive, true))
        .orderBy(desc(sponsoredItems.createdAt))
        .limit(4);
      return res.json({ items });
    } catch {
      return res.status(500).json({ error: 'Failed to load sponsored items' });
    }
  });

  // Creator Insights (available to all signed-in users, 100% real PostgreSQL data)
  app.get('/api/insights/me', requireAuth, async (req: AuthRequest, res: Response) => {
    const me = req.currentUser!;
    const rawDays = Number(req.query.days);
    const days = rawDays === 7 || rawDays === 90 ? rawDays : 28;

    const now = new Date();
    const startCurrent = new Date(now.getTime() - days * 86_400_000);
    const startPrev = new Date(startCurrent.getTime() - days * 86_400_000);

    try {
      const [
        myPostsCountRow,
        curReactionsRow,
        prevReactionsRow,
        curCommentsRow,
        prevCommentsRow,
        curStoryViewsRow,
        prevStoryViewsRow,
        curPostsRow,
        prevPostsRow,
        dailyReactions,
        dailyComments,
        dailyStoryViews,
        topPostsRows,
      ] = await Promise.all([
        db
          .select({ count: sql<number>`count(*)::int` })
          .from(posts)
          .where(and(eq(posts.authorId, me.id), eq(posts.isDeleted, false))),
        db
          .select({ count: sql<number>`count(*)::int` })
          .from(postReactions)
          .innerJoin(posts, eq(postReactions.postId, posts.id))
          .where(
            and(
              eq(posts.authorId, me.id),
              eq(posts.isDeleted, false),
              gte(postReactions.createdAt, startCurrent)
            )
          ),
        db
          .select({ count: sql<number>`count(*)::int` })
          .from(postReactions)
          .innerJoin(posts, eq(postReactions.postId, posts.id))
          .where(
            and(
              eq(posts.authorId, me.id),
              eq(posts.isDeleted, false),
              gte(postReactions.createdAt, startPrev),
              lt(postReactions.createdAt, startCurrent)
            )
          ),
        db
          .select({ count: sql<number>`count(*)::int` })
          .from(comments)
          .innerJoin(posts, eq(comments.postId, posts.id))
          .where(
            and(
              eq(posts.authorId, me.id),
              eq(posts.isDeleted, false),
              eq(comments.isDeleted, false),
              gte(comments.createdAt, startCurrent)
            )
          ),
        db
          .select({ count: sql<number>`count(*)::int` })
          .from(comments)
          .innerJoin(posts, eq(comments.postId, posts.id))
          .where(
            and(
              eq(posts.authorId, me.id),
              eq(posts.isDeleted, false),
              eq(comments.isDeleted, false),
              gte(comments.createdAt, startPrev),
              lt(comments.createdAt, startCurrent)
            )
          ),
        db
          .select({ count: sql<number>`count(*)::int` })
          .from(storyViews)
          .innerJoin(stories, eq(storyViews.storyId, stories.id))
          .where(and(eq(stories.authorId, me.id), gte(storyViews.viewedAt, startCurrent))),
        db
          .select({ count: sql<number>`count(*)::int` })
          .from(storyViews)
          .innerJoin(stories, eq(storyViews.storyId, stories.id))
          .where(
            and(
              eq(stories.authorId, me.id),
              gte(storyViews.viewedAt, startPrev),
              lt(storyViews.viewedAt, startCurrent)
            )
          ),
        db
          .select({ count: sql<number>`count(*)::int` })
          .from(posts)
          .where(
            and(
              eq(posts.authorId, me.id),
              eq(posts.isDeleted, false),
              gte(posts.createdAt, startCurrent)
            )
          ),
        db
          .select({ count: sql<number>`count(*)::int` })
          .from(posts)
          .where(
            and(
              eq(posts.authorId, me.id),
              eq(posts.isDeleted, false),
              gte(posts.createdAt, startPrev),
              lt(posts.createdAt, startCurrent)
            )
          ),
        db
          .select({
            day: sql<string>`to_char(${postReactions.createdAt}, 'YYYY-MM-DD')`,
            count: sql<number>`count(*)::int`,
          })
          .from(postReactions)
          .innerJoin(posts, eq(postReactions.postId, posts.id))
          .where(
            and(
              eq(posts.authorId, me.id),
              eq(posts.isDeleted, false),
              gte(postReactions.createdAt, startCurrent)
            )
          )
          .groupBy(sql`to_char(${postReactions.createdAt}, 'YYYY-MM-DD')`),
        db
          .select({
            day: sql<string>`to_char(${comments.createdAt}, 'YYYY-MM-DD')`,
            count: sql<number>`count(*)::int`,
          })
          .from(comments)
          .innerJoin(posts, eq(comments.postId, posts.id))
          .where(
            and(
              eq(posts.authorId, me.id),
              eq(posts.isDeleted, false),
              eq(comments.isDeleted, false),
              gte(comments.createdAt, startCurrent)
            )
          )
          .groupBy(sql`to_char(${comments.createdAt}, 'YYYY-MM-DD')`),
        db
          .select({
            day: sql<string>`to_char(${storyViews.viewedAt}, 'YYYY-MM-DD')`,
            count: sql<number>`count(*)::int`,
          })
          .from(storyViews)
          .innerJoin(stories, eq(storyViews.storyId, stories.id))
          .where(and(eq(stories.authorId, me.id), gte(storyViews.viewedAt, startCurrent)))
          .groupBy(sql`to_char(${storyViews.viewedAt}, 'YYYY-MM-DD')`),
        db
          .select({
            id: posts.id,
            content: posts.content,
            postType: posts.postType,
            viewCount: posts.viewCount,
            createdAt: posts.createdAt,
            reactionCount: sql<number>`(SELECT count(*)::int FROM post_reactions pr WHERE pr.post_id = ${posts.id})`,
            commentCount: sql<number>`(SELECT count(*)::int FROM comments c WHERE c.post_id = ${posts.id} AND c.is_deleted = false)`,
          })
          .from(posts)
          .where(and(eq(posts.authorId, me.id), eq(posts.isDeleted, false)))
          .orderBy(desc(posts.viewCount), desc(posts.createdAt))
          .limit(20),
      ]);

      const [totalsRow, followerRow, topMediaRows] = await Promise.all([
        db
          .select({
            totalPostViews: sql<number>`coalesce(sum(${posts.viewCount}), 0)::int`,
          })
          .from(posts)
          .where(and(eq(posts.authorId, me.id), eq(posts.isDeleted, false))),
        db
          .select({
            count: sql<number>`count(*)::int`,
          })
          .from(friendships)
          .where(
            and(
              or(
                and(
                  eq(friendships.status, 'accepted'),
                  or(eq(friendships.requesterId, me.id), eq(friendships.addresseeId, me.id))
                ),
                and(eq(friendships.status, 'pending'), eq(friendships.addresseeId, me.id))
              )
            )
          ),
        topPostsRows.length > 0
          ? db
              .select({
                postId: postMedia.postId,
                url: postMedia.url,
                thumbnailUrl: postMedia.thumbnailUrl,
                mediaType: postMedia.mediaType,
              })
              .from(postMedia)
              .where(inArray(postMedia.postId, topPostsRows.map((p) => p.id)))
              .orderBy(postMedia.sortOrder)
          : Promise.resolve([]),
      ]);

      const mediaPreviewMap = new Map<
        number,
        { url: string; thumbnailUrl: string; mediaType: string }
      >();
      for (const m of topMediaRows) {
        if (!mediaPreviewMap.has(m.postId)) {
          mediaPreviewMap.set(m.postId, {
            url: m.url,
            thumbnailUrl: m.thumbnailUrl || '',
            mediaType: m.mediaType,
          });
        }
      }

      const rankedTopPosts = [...topPostsRows]
        .map((p) => ({
          ...p,
          media: mediaPreviewMap.get(p.id) || null,
        }))
        .sort(
          (a, b) =>
            b.viewCount +
            b.reactionCount * 3 +
            b.commentCount * 5 -
            (a.viewCount + a.reactionCount * 3 + a.commentCount * 5)
        )
        .slice(0, 12);

      const curReactions = curReactionsRow[0]?.count ?? 0;
      const prevReactions = prevReactionsRow[0]?.count ?? 0;
      const curComments = curCommentsRow[0]?.count ?? 0;
      const prevComments = prevCommentsRow[0]?.count ?? 0;
      const curStoryViews = curStoryViewsRow[0]?.count ?? 0;
      const prevStoryViews = prevStoryViewsRow[0]?.count ?? 0;
      const curPosts = curPostsRow[0]?.count ?? 0;
      const prevPosts = prevPostsRow[0]?.count ?? 0;
      const totalPostViews = totalsRow[0]?.totalPostViews ?? 0;
      const followerCount = followerRow[0]?.count ?? 0;

      const currentViews = curStoryViews + curReactions + curComments + totalPostViews;
      const previousViews = prevStoryViews + prevReactions + prevComments;
      const viewsDeltaPct =
        previousViews === 0
          ? currentViews > 0
            ? 100
            : 0
          : Math.round(((currentViews - previousViews) / previousViews) * 100);

      const currentEngagement = curReactions + curComments;
      const previousEngagement = prevReactions + prevComments;
      const engagementDeltaPct =
        previousEngagement === 0
          ? currentEngagement > 0
            ? 100
            : 0
          : Math.round(((currentEngagement - previousEngagement) / previousEngagement) * 100);

      const dayMap = new Map<string, { reactions: number; comments: number; storyViews: number }>();
      for (let i = days - 1; i >= 0; i--) {
        const d = new Date(now.getTime() - i * 86_400_000);
        const key = d.toISOString().slice(0, 10);
        dayMap.set(key, { reactions: 0, comments: 0, storyViews: 0 });
      }
      for (const r of dailyReactions) {
        const entry = dayMap.get(r.day);
        if (entry) entry.reactions = r.count;
      }
      for (const c of dailyComments) {
        const entry = dayMap.get(c.day);
        if (entry) entry.comments = c.count;
      }
      for (const s of dailyStoryViews) {
        const entry = dayMap.get(s.day);
        if (entry) entry.storyViews = s.count;
      }

      const series = Array.from(dayMap.entries()).map(([date, val]) => ({
        date,
        reactions: val.reactions,
        comments: val.comments,
        storyViews: val.storyViews,
        total: val.reactions + val.comments + val.storyViews,
      }));

      return res.json({
        days,
        startDate: startCurrent.toISOString(),
        endDate: now.toISOString(),
        totalPostsAllTime: myPostsCountRow[0]?.count ?? 0,
        totalPostViews,
        followerCount,
        currentPosts: curPosts,
        previousPosts: prevPosts,
        currentViews,
        previousViews,
        viewsDeltaPct,
        currentReactions: curReactions,
        previousReactions: prevReactions,
        currentComments: curComments,
        previousComments: prevComments,
        currentStoryViews: curStoryViews,
        previousStoryViews: prevStoryViews,
        currentEngagement,
        previousEngagement,
        engagementDeltaPct,
        approximateEarningsUsd: 0,
        series,
        recentPosts: rankedTopPosts,
      });
    } catch (err) {
      console.error('Insights error:', err);
      return res.status(500).json({ error: 'Failed to load insights' });
    }
  });

  // Protected Admin Endpoints
  app.get(
    '/api/admin/overview',
    requireAuth,
    requirePermission('overview.view'),
    async (_req: AuthRequest, res: Response) => {
      try {
        const [
          usersCount,
          activeUsersCount,
          suspendedUsersCount,
          postsCount,
          videosCount,
          commentsCount,
          groupsCount,
          pagesCount,
          listingsCount,
          eventsCount,
          openReportsCount,
          pendingModerationCount,
          activeRulesCount,
          teamCount,
          mediaStats,
        ] = await Promise.all([
          db.select({ count: sql<number>`count(*)::int` }).from(users).where(ne(users.status, 'deleted')),
          db
            .select({ count: sql<number>`count(*)::int` })
            .from(users)
            .where(eq(users.status, 'active')),
          db
            .select({ count: sql<number>`count(*)::int` })
            .from(users)
            .where(eq(users.status, 'suspended')),
          db
            .select({ count: sql<number>`count(*)::int` })
            .from(posts)
            .where(eq(posts.isDeleted, false)),
          db
            .select({ count: sql<number>`count(*)::int` })
            .from(posts)
            .where(and(eq(posts.isDeleted, false), eq(posts.postType, 'video'))),
          db
            .select({ count: sql<number>`count(*)::int` })
            .from(comments)
            .where(eq(comments.isDeleted, false)),
          db.select({ count: sql<number>`count(*)::int` }).from(groups),
          db.select({ count: sql<number>`count(*)::int` }).from(pages),
          db
            .select({ count: sql<number>`count(*)::int` })
            .from(marketplaceListings)
            .where(eq(marketplaceListings.status, 'active')),
          db.select({ count: sql<number>`count(*)::int` }).from(events),
          db
            .select({ count: sql<number>`count(*)::int` })
            .from(reports)
            .where(eq(reports.status, 'open')),
          db
            .select({ count: sql<number>`count(*)::int` })
            .from(moderationQueue)
            .where(eq(moderationQueue.status, 'pending')),
          db
            .select({ count: sql<number>`count(*)::int` })
            .from(contentFilterRules)
            .where(eq(contentFilterRules.enabled, true)),
          db
            .select({ count: sql<number>`count(*)::int` })
            .from(users)
            .where(or(eq(users.role, 'super_admin'), eq(users.role, 'admin'), eq(users.role, 'moderator'))),
          db
            .select({
              count: sql<number>`count(*)::int`,
              totalBytes: sql<number>`coalesce(sum(size_bytes), 0)::bigint`,
            })
            .from(mediaAssets),
        ]);

        return res.json({
          stats: {
            totalUsers: usersCount[0]?.count || 0,
            activeUsers: activeUsersCount[0]?.count || 0,
            suspendedUsers: suspendedUsersCount[0]?.count || 0,
            totalPosts: postsCount[0]?.count || 0,
            totalVideos: videosCount[0]?.count || 0,
            totalComments: commentsCount[0]?.count || 0,
            totalGroups: groupsCount[0]?.count || 0,
            totalPages: pagesCount[0]?.count || 0,
            activeListings: listingsCount[0]?.count || 0,
            totalEvents: eventsCount[0]?.count || 0,
            openReports: openReportsCount[0]?.count || 0,
            pendingModeration: pendingModerationCount[0]?.count || 0,
            activeFilterRules: activeRulesCount[0]?.count || 0,
            adminTeamCount: teamCount[0]?.count || 0,
            onlineUsersCount: getOnlineUserIds().size,
            mediaAssetsCount: mediaStats[0]?.count || 0,
            mediaBytes: Number(mediaStats[0]?.totalBytes || 0),
          },
        });
      } catch (err) {
        console.error('Admin overview failed:', err);
        return res.status(500).json({ error: 'Failed to load admin statistics' });
      }
    }
  );

  app.get(
    '/api/admin/users',
    requireAuth,
    requirePermission('users.view'),
    async (req: AuthRequest, res: Response) => {
      const q = String(req.query.q || '').trim();
      const roleFilter = String(req.query.role || 'all');
      const statusFilter = String(req.query.status || 'all');
      const verifiedFilter = String(req.query.verified || 'all');
      const page = Math.max(1, Number(req.query.page) || 1);
      const limit = Math.min(100, Math.max(10, Number(req.query.limit) || 50));
      const offset = (page - 1) * limit;

      try {
        const conditions = [];
        if (q) {
          conditions.push(
            or(
              ilike(users.username, `%${q}%`),
              ilike(users.email, `%${q}%`),
              ilike(users.firstName, `%${q}%`),
              ilike(users.lastName, `%${q}%`)
            )
          );
        }
        if (roleFilter !== 'all') conditions.push(eq(users.role, roleFilter));
        if (statusFilter !== 'all') conditions.push(eq(users.status, statusFilter));
        if (verifiedFilter === 'verified') conditions.push(eq(users.isVerified, true));
        else if (verifiedFilter === 'unverified') conditions.push(eq(users.isVerified, false));

        const whereClause = conditions.length > 0 ? and(...conditions) : undefined;
        const onlineIds = getOnlineUserIds();

        const [rows, totalRows] = await Promise.all([
          db
            .select()
            .from(users)
            .where(whereClause)
            .orderBy(desc(users.createdAt))
            .limit(limit)
            .offset(offset),
          db
            .select({ count: sql<number>`count(*)::int` })
            .from(users)
            .where(whereClause),
        ]);

        return res.json({
          total: totalRows[0]?.count || 0,
          page,
          limit,
          users: rows.map((u) => ({
            id: u.id,
            username: u.username,
            email: u.email,
            firstName: u.firstName,
            lastName: u.lastName,
            avatarUrl: u.avatarUrl,
            role: u.role,
            status: u.status,
            online: onlineIds.has(u.id),
            emailVerified: u.emailVerified,
            isVerified: Boolean(u.isVerified),
            lastSeenAt: u.lastSeenAt.toISOString(),
            createdAt: u.createdAt.toISOString(),
          })),
        });
      } catch {
        return res.status(500).json({ error: 'Failed to load users' });
      }
    }
  );

  app.patch(
    '/api/admin/users/:id',
    requireAuth,
    requirePermission('users.manage'),
    async (req: AuthRequest, res: Response) => {
      const admin = req.currentUser!;
      const targetId = Number(req.params.id);
      const schema = z.object({
        status: z.enum(['active', 'suspended']).optional(),
        role: z.enum(['user', 'moderator', 'admin']).optional(),
        isVerified: z.boolean().optional(),
      });
      const parsed = schema.safeParse(req.body);
      if (
        !Number.isInteger(targetId) ||
        !parsed.success ||
        (parsed.data.status === undefined &&
          parsed.data.role === undefined &&
          parsed.data.isVerified === undefined)
      ) {
        return res.status(400).json({ error: 'Invalid user moderation update' });
      }
      if (targetId === admin.id && parsed.data.status === 'suspended') {
        return res.status(400).json({ error: 'Administrators cannot suspend their own account' });
      }
      if (parsed.data.role && !req.isMainAdmin) {
        return res.status(403).json({ error: 'Only the Main Admin can change user roles' });
      }
      try {
        const existing = await db.select().from(users).where(eq(users.id, targetId)).limit(1);
        if (!existing[0]) return res.status(404).json({ error: 'User not found' });
        if (isMainAdminRole(existing[0].role)) {
          if (parsed.data.status === 'suspended' || parsed.data.role) {
            return res.status(403).json({ error: 'Main Admin role and status cannot be modified' });
          }
          if (parsed.data.isVerified !== undefined && !req.isMainAdmin) {
            return res
              .status(403)
              .json({ error: 'Only the Main Admin can update Main Admin verification' });
          }
        }

        const [updated] = await db
          .update(users)
          .set({ ...parsed.data, updatedAt: new Date() })
          .where(eq(users.id, targetId))
          .returning();

        const auditAction =
          parsed.data.isVerified !== undefined &&
          parsed.data.status === undefined &&
          parsed.data.role === undefined
            ? updated.isVerified
              ? 'user_verified'
              : 'user_unverified'
            : 'user_updated';

        await writeAuditLog({
          adminId: admin.id,
          action: auditAction,
          targetType: 'user',
          targetId,
          metadata: parsed.data,
        });

        broadcastToAdmins('admin:user_updated', { userId: targetId, ...parsed.data });
        if (parsed.data.status) {
          broadcastToUser(targetId, 'account:status_changed', { status: parsed.data.status });
        }
        if (parsed.data.role || parsed.data.isVerified !== undefined) {
          broadcastToUser(targetId, 'account:permissions_updated', {
            ...(parsed.data.role ? { role: parsed.data.role } : {}),
            ...(parsed.data.isVerified !== undefined ? { isVerified: updated.isVerified } : {}),
          });
        }
        if (parsed.data.isVerified !== undefined) {
          broadcastAll('user:verified', { userId: targetId, isVerified: updated.isVerified });
        }

        return res.json({
          user: {
            id: updated.id,
            username: updated.username,
            email: updated.email,
            role: updated.role,
            status: updated.status,
            isVerified: Boolean(updated.isVerified),
          },
        });
      } catch {
        return res.status(500).json({ error: 'Failed to update user' });
      }
    }
  );

  app.get(
    '/api/admin/posts',
    requireAuth,
    requirePermission('content.view'),
    async (req: AuthRequest, res: Response) => {
      const contentType = String(req.query.contentType || 'all'); // all | post | video | reel
      const modStatus = String(req.query.moderationStatus || 'all');
      const q = String(req.query.q || '').trim();
      const page = Math.max(1, Number(req.query.page) || 1);
      const limit = Math.min(100, Math.max(10, Number(req.query.limit) || 50));
      const offset = (page - 1) * limit;

      try {
        const conditions = [eq(posts.isDeleted, false)];
        if (modStatus !== 'all') {
          conditions.push(eq(posts.moderationStatus, modStatus));
        }
        if (contentType === 'video' || contentType === 'reel') {
          conditions.push(eq(posts.postType, 'video'));
        } else if (contentType === 'post') {
          conditions.push(ne(posts.postType, 'video'));
        }
        if (q) {
          conditions.push(or(ilike(posts.content, `%${q}%`), ilike(posts.linkTitle, `%${q}%`))!);
        }

        const rows = await db
          .select()
          .from(posts)
          .where(and(...conditions))
          .orderBy(desc(posts.createdAt))
          .limit(contentType === 'video' || contentType === 'reel' ? limit * 2 : limit)
          .offset(offset);

        const postIds = rows.map((p) => p.id);
        const authorIds = Array.from(new Set(rows.map((p) => p.authorId)));

        const [authorRows, mediaRows] = await Promise.all([
          authorIds.length > 0 ? db.select().from(users).where(inArray(users.id, authorIds)) : Promise.resolve([]),
          postIds.length > 0 ? db.select().from(postMedia).where(inArray(postMedia.postId, postIds)) : Promise.resolve([]),
        ]);

        const authorMap = new Map(authorRows.map((a) => [a.id, a]));
        const mediaMap = new Map<number, typeof mediaRows>();
        for (const m of mediaRows) {
          const list = mediaMap.get(m.postId) || [];
          list.push(m);
          mediaMap.set(m.postId, list);
        }

        const enriched = rows
          .map((p) => {
            const pMedia = mediaMap.get(p.id) || [];
            const kind = classifyPostTargetType(p.postType, pMedia);
            const author = authorMap.get(p.authorId);
            return {
              ...p,
              contentKind: kind,
              authorUsername: author?.username || `user#${p.authorId}`,
              authorName: author
                ? `${author.firstName} ${author.lastName}`.trim() || author.username
                : `User #${p.authorId}`,
              authorAvatar: author?.avatarUrl || '',
              media: pMedia,
              createdAt: p.createdAt.toISOString(),
              updatedAt: p.updatedAt.toISOString(),
            };
          })
          .filter((item) => {
            if (contentType === 'reel') return item.contentKind === 'reel';
            if (contentType === 'video') return item.contentKind === 'video';
            return true;
          })
          .slice(0, limit);

        return res.json({ posts: enriched, page, limit });
      } catch {
        return res.status(500).json({ error: 'Failed to load posts' });
      }
    }
  );

  app.delete(
    '/api/admin/posts/:id',
    requireAuth,
    requirePermission('content.delete'),
    async (req: AuthRequest, res: Response) => {
      const admin = req.currentUser!;
      const postId = Number(req.params.id);
      if (!Number.isInteger(postId)) return res.status(400).json({ error: 'Invalid post ID' });
      try {
        await cleanupStorageForPostIds([postId]);
        await db
          .update(posts)
          .set({ isDeleted: true, moderationStatus: 'removed', updatedAt: new Date() })
          .where(eq(posts.id, postId));
        await writeAuditLog({
          adminId: admin.id,
          action: 'post_removed',
          targetType: 'post',
          targetId: postId,
        });
        broadcastToAdmins('admin:content_deleted', { ids: [postId] });
        broadcastAll('post:deleted', { ids: [postId] });
        return res.json({ success: true });
      } catch {
        return res.status(500).json({ error: 'Failed to remove post' });
      }
    }
  );

  app.get(
    '/api/admin/comments',
    requireAuth,
    requirePermission('comments.view'),
    async (req: AuthRequest, res: Response) => {
      const q = String(req.query.q || '').trim();
      const modStatus = String(req.query.moderationStatus || 'all');
      const page = Math.max(1, Number(req.query.page) || 1);
      const limit = Math.min(100, Math.max(10, Number(req.query.limit) || 50));
      const offset = (page - 1) * limit;

      try {
        const conditions = [eq(comments.isDeleted, false)];
        if (q) conditions.push(ilike(comments.content, `%${q}%`));
        if (modStatus !== 'all') conditions.push(eq(comments.moderationStatus, modStatus));

        const rows = await db
          .select()
          .from(comments)
          .where(and(...conditions))
          .orderBy(desc(comments.createdAt))
          .limit(limit)
          .offset(offset);

        const authorIds = Array.from(new Set(rows.map((c) => c.authorId)));
        const authorRows =
          authorIds.length > 0 ? await db.select().from(users).where(inArray(users.id, authorIds)) : [];
        const authorMap = new Map(authorRows.map((a) => [a.id, a]));

        return res.json({
          comments: rows.map((c) => {
            const author = authorMap.get(c.authorId);
            return {
              ...c,
              authorUsername: author?.username || `user#${c.authorId}`,
              authorName: author
                ? `${author.firstName} ${author.lastName}`.trim() || author.username
                : `User #${c.authorId}`,
              createdAt: c.createdAt.toISOString(),
              updatedAt: c.updatedAt.toISOString(),
            };
          }),
          page,
          limit,
        });
      } catch {
        return res.status(500).json({ error: 'Failed to load comments' });
      }
    }
  );

  app.delete(
    '/api/admin/comments/:id',
    requireAuth,
    requirePermission('comments.delete'),
    async (req: AuthRequest, res: Response) => {
      const admin = req.currentUser!;
      const commentId = Number(req.params.id);
      if (!Number.isInteger(commentId)) return res.status(400).json({ error: 'Invalid comment ID' });
      try {
        await db
          .update(comments)
          .set({ isDeleted: true, moderationStatus: 'removed', updatedAt: new Date() })
          .where(eq(comments.id, commentId));
        await writeAuditLog({
          adminId: admin.id,
          action: 'comment_removed',
          targetType: 'comment',
          targetId: commentId,
        });
        broadcastToAdmins('admin:comment_deleted', { ids: [commentId] });
        broadcastAll('comment:deleted', { ids: [commentId] });
        return res.json({ success: true });
      } catch {
        return res.status(500).json({ error: 'Failed to remove comment' });
      }
    }
  );

  app.get(
    '/api/admin/groups',
    requireAuth,
    requirePermission('communities.manage'),
    async (_req: AuthRequest, res: Response) => {
      try {
        const rows = await db.select().from(groups).orderBy(desc(groups.createdAt)).limit(60);
        return res.json({ groups: rows });
      } catch {
        return res.status(500).json({ error: 'Failed to load groups' });
      }
    }
  );

  app.get(
    '/api/admin/pages',
    requireAuth,
    requirePermission('communities.manage'),
    async (_req: AuthRequest, res: Response) => {
      try {
        const rows = await db.select().from(pages).orderBy(desc(pages.createdAt)).limit(60);
        return res.json({ pages: rows });
      } catch {
        return res.status(500).json({ error: 'Failed to load pages' });
      }
    }
  );

  app.get(
    '/api/admin/marketplace',
    requireAuth,
    requirePermission('communities.manage'),
    async (_req: AuthRequest, res: Response) => {
      try {
        const rows = await db
          .select()
          .from(marketplaceListings)
          .orderBy(desc(marketplaceListings.createdAt))
          .limit(60);
        return res.json({ listings: rows });
      } catch {
        return res.status(500).json({ error: 'Failed to load listings' });
      }
    }
  );

  app.get(
    '/api/admin/reports',
    requireAuth,
    requirePermission('reports.manage'),
    async (_req: AuthRequest, res: Response) => {
    try {
      const rows = await db.select().from(reports).orderBy(desc(reports.createdAt)).limit(100);
      return res.json({
        reports: rows.map((r) => ({
          ...r,
          createdAt: r.createdAt.toISOString(),
          updatedAt: r.updatedAt.toISOString(),
        })),
      });
    } catch {
      return res.status(500).json({ error: 'Failed to load reports' });
    }
  });

  app.patch(
    '/api/admin/reports/:id',
    requireAuth,
    requirePermission('reports.manage'),
    async (req: AuthRequest, res: Response) => {
    const admin = req.currentUser!;
    const reportId = Number(req.params.id);
    const schema = z.object({
      status: z.enum(['open', 'reviewed', 'resolved', 'dismissed']),
      resolutionNote: z.string().max(500).optional().default(''),
    });
    const parsed = schema.safeParse(req.body);
    if (!Number.isInteger(reportId) || !parsed.success) {
      return res.status(400).json({ error: 'Invalid report update' });
    }
    try {
      const [updated] = await db
        .update(reports)
        .set({
          status: parsed.data.status,
          resolutionNote: parsed.data.resolutionNote,
          reviewedById: admin.id,
          updatedAt: new Date(),
        })
        .where(eq(reports.id, reportId))
        .returning();
      if (!updated) return res.status(404).json({ error: 'Report not found' });

      await writeAuditLog({
        adminId: admin.id,
        action: 'report_updated',
        targetType: 'report',
        targetId: reportId,
        metadata: parsed.data,
      });

      return res.json({ report: updated });
    } catch {
      return res.status(500).json({ error: 'Failed to update report' });
    }
  });

  app.get(
    '/api/admin/media',
    requireAuth,
    requirePermission('content.view'),
    async (req: AuthRequest, res: Response) => {
      const kind = String(req.query.kind || 'all');
      try {
        const rows = await db
          .select()
          .from(mediaAssets)
          .where(kind !== 'all' ? eq(mediaAssets.kind, kind) : undefined)
          .orderBy(desc(mediaAssets.createdAt))
          .limit(100);
        const ownerIds = Array.from(new Set(rows.map((r) => r.ownerId)));
        const ownerRows =
          ownerIds.length > 0 ? await db.select().from(users).where(inArray(users.id, ownerIds)) : [];
        const ownerMap = new Map(ownerRows.map((o) => [o.id, o]));
        return res.json({
          media: rows.map((m) => ({
            ...m,
            ownerUsername: ownerMap.get(m.ownerId)?.username || `user#${m.ownerId}`,
            createdAt: m.createdAt.toISOString(),
          })),
        });
      } catch {
        return res.status(500).json({ error: 'Failed to load media inventory' });
      }
    }
  );

  app.get(
    '/api/admin/audit-logs',
    requireAuth,
    requirePermission('audit.view'),
    async (_req: AuthRequest, res: Response) => {
      try {
        const rows = await db.select().from(auditLogs).orderBy(desc(auditLogs.createdAt)).limit(100);
        const actorIds = Array.from(
          new Set(rows.map((r) => r.adminId).filter((id): id is number => Boolean(id)))
        );
        const actorRows =
          actorIds.length > 0 ? await db.select().from(users).where(inArray(users.id, actorIds)) : [];
        const actorMap = new Map(actorRows.map((a) => [a.id, a]));
        return res.json({
          logs: rows.map((l) => ({
            ...l,
            actorId: l.adminId,
            actorUsername: l.adminId ? actorMap.get(l.adminId)?.username || `user#${l.adminId}` : 'system',
            createdAt: l.createdAt.toISOString(),
          })),
        });
      } catch {
        return res.status(500).json({ error: 'Failed to load audit logs' });
      }
    }
  );

  app.post(
    '/api/admin/sponsored',
    requireAuth,
    requirePermission('settings.manage'),
    async (req: AuthRequest, res: Response) => {
    const admin = req.currentUser!;
    const schema = z.object({
      title: z.string().min(2).max(120),
      subtitle: z.string().max(240).optional().default(''),
      imageUrl: z
        .string()
        .max(500)
        .refine(isSafeMediaOrHttpUrl, 'Image URL must be a valid media path or http(s) URL')
        .optional()
        .default(''),
      targetUrl: z.string().max(500).optional().default(''),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: 'Invalid sponsored item' });
    if (parsed.data.targetUrl && !/^https?:\/\//i.test(parsed.data.targetUrl)) {
      return res.status(400).json({ error: 'Target URL must use http:// or https://' });
    }
    try {
      const [created] = await db
        .insert(sponsoredItems)
        .values({
          title: parsed.data.title.trim(),
          subtitle: parsed.data.subtitle.trim(),
          imageUrl: parsed.data.imageUrl.trim(),
          targetUrl: parsed.data.targetUrl.trim(),
          isActive: true,
          createdById: admin.id,
        })
        .returning();
      await writeAuditLog({
        adminId: admin.id,
        action: 'sponsored_created',
        targetType: 'sponsored_item',
        targetId: created.id,
      });
      broadcastAll('sponsored:updated', {});
      return res.status(201).json({ item: created });
    } catch {
      return res.status(500).json({ error: 'Failed to create sponsored item' });
    }
  });

  app.delete(
    '/api/admin/sponsored/:id',
    requireAuth,
    requirePermission('settings.manage'),
    async (req: AuthRequest, res: Response) => {
    const admin = req.currentUser!;
    const id = Number(req.params.id);
    if (!Number.isInteger(id)) return res.status(400).json({ error: 'Invalid ID' });
    try {
      await db.delete(sponsoredItems).where(eq(sponsoredItems.id, id));
      await writeAuditLog({
        adminId: admin.id,
        action: 'sponsored_deleted',
        targetType: 'sponsored_item',
        targetId: id,
      });
      broadcastAll('sponsored:updated', {});
      return res.json({ success: true });
    } catch {
      return res.status(500).json({ error: 'Failed to remove sponsored item' });
    }
  });

  app.get('/api/settings/public', async (_req, res: Response) => {
    try {
      const rows = await db
        .select()
        .from(systemSettings)
        .where(eq(systemSettings.key, 'main_admin_label'))
        .limit(1);
      const rawLabel = rows[0]?.value?.trim() || 'Founder';
      return res.json({
        mainAdminLabel: rawLabel.slice(0, 32) || 'Founder',
      });
    } catch {
      return res.json({ mainAdminLabel: 'Founder' });
    }
  });

  app.get(
    '/api/admin/settings',
    requireAuth,
    requirePermission('settings.manage'),
    async (_req: AuthRequest, res: Response) => {
    try {
      const rows = await db.select().from(systemSettings);
      const settings: Record<string, string> = {};
      for (const r of rows) settings[r.key] = r.value;
      if (!settings.main_admin_label) {
        settings.main_admin_label = 'Founder';
      }
      return res.json({ settings });
    } catch {
      return res.status(500).json({ error: 'Failed to load settings' });
    }
  });

  app.patch(
    '/api/admin/settings',
    requireAuth,
    requirePermission('settings.manage'),
    async (req: AuthRequest, res: Response) => {
    const admin = req.currentUser!;
    const schema = z.record(z.string(), z.string().max(500));
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: 'Invalid settings payload' });

    const normalizedEntries: Record<string, string> = {};
    for (const [key, rawValue] of Object.entries(parsed.data)) {
      if (key === 'main_admin_label') {
        const cleaned = rawValue
          .replace(/[\u0000-\u001F\u007F]/g, '')
          .trim()
          .slice(0, 32);
        normalizedEntries[key] = cleaned || 'Founder';
      } else {
        normalizedEntries[key] = rawValue;
      }
    }

    try {
      for (const [key, value] of Object.entries(normalizedEntries)) {
        await db
          .insert(systemSettings)
          .values({ key, value, updatedAt: new Date() })
          .onConflictDoUpdate({
            target: systemSettings.key,
            set: { value, updatedAt: new Date() },
          });
      }
      await writeAuditLog({
        adminId: admin.id,
        action: 'system_settings_updated',
        metadata: normalizedEntries,
      });
      broadcastAll('settings:updated', normalizedEntries);
      return res.json({ success: true, settings: normalizedEntries });
    } catch {
      return res.status(500).json({ error: 'Failed to update system settings' });
    }
  });

  registerAdminExtendedRoutes(app);
}
