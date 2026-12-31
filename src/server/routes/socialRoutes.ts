import type { Express, Response } from 'express';
import { and, desc, eq, inArray, ne, or, sql } from 'drizzle-orm';
import { z } from 'zod';
import { db } from '../../db/index.ts';
import {
  commentReactions,
  comments,
  friendships,
  hiddenPosts,
  mediaAssets,
  postDrafts,
  postMedia,
  postRatings,
  postReactions,
  posts,
  savedPosts,
  systemSettings,
  userBlocks,
  users,
} from '../../db/schema.ts';
import { optionalAuth, rateLimit, requireAuth, type AuthRequest } from '../auth.ts';
import {
  canCommentOnAuthorPost,
  canViewFriendsList,
  canViewPost,
  getBlockedUserIds,
  getFollowingIds,
  getFriendIds,
  sanitizeUserPublic,
} from '../privacy.ts';
import {
  createNotification,
  getUserFollowCountsMap,
  hydratePosts,
  isSafeMediaOrHttpUrl,
  notifyMentionedUsers,
} from '../helpers.ts';
import { fetchSafeLinkPreview } from '../linkPreview.ts';
import { broadcastAll, broadcastToAdmins, broadcastToUser, getOnlineUserIds } from '../ws.ts';
import {
  classifyPostTargetType,
  evaluateContentFilters,
  recordModerationHits,
} from '../moderation.ts';
import {
  buildCreatorCandidate,
  loadCreatorContentStats,
  loadPostPerformanceSignals,
  loadViewerInterestProfile,
  rankCreatorSuggestionsWithBreakdown,
  rankFeedPostsWithBreakdown,
  rankRecommendedVideosWithBreakdown,
  rankTrendingPosts,
} from '../recommendations/index.ts';
import {
  evaluatePostWithSmartStudio,
  maybeIndexNewPostVector,
  recordSmartStudioModerationHit,
} from '../smart-studio/index.ts';

function normalizeSessionSeed(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim().slice(0, 64);
  return trimmed.length > 0 ? trimmed : null;
}

async function broadcastFollowChange(params: {
  actorId: number;
  targetUserId: number;
  actorStatus: 'friends' | 'outgoing' | 'incoming' | 'none';
  targetStatus: 'friends' | 'outgoing' | 'incoming' | 'none';
}) {
  const countsMap = await getUserFollowCountsMap([params.actorId, params.targetUserId]);
  const actorCounts = countsMap.get(params.actorId);
  const targetCounts = countsMap.get(params.targetUserId);
  const counts = [actorCounts, targetCounts].filter(
    (c): c is NonNullable<typeof c> => Boolean(c)
  );
  if (counts.length > 0) {
    broadcastAll('user:follow_counts', { counts });
  }
  broadcastToUser(params.actorId, 'user:follow_status', {
    targetUserId: params.targetUserId,
    status: params.actorStatus,
  });
  broadcastToUser(params.targetUserId, 'user:follow_status', {
    targetUserId: params.actorId,
    status: params.targetStatus,
  });
  return { actorCounts, targetCounts, counts };
}

export function registerSocialRoutes(app: Express) {
  // ---------------- USERS & PROFILES ----------------
  app.get('/api/users/suggestions', optionalAuth, async (req: AuthRequest, res: Response) => {
    const me = req.currentUser || null;
    const sessionSeed = normalizeSessionSeed(req.query.seed);
    try {
      const [friendIds, blockedIds, allRelations, candidates, acceptedRows] =
        await Promise.all([
          me ? getFriendIds(me.id) : Promise.resolve(new Set<number>()),
          me ? getBlockedUserIds(me.id) : Promise.resolve(new Set<number>()),
          me
            ? db
                .select()
                .from(friendships)
                .where(or(eq(friendships.requesterId, me.id), eq(friendships.addresseeId, me.id)))
            : Promise.resolve([]),
          db
            .select()
            .from(users)
            .where(me ? and(eq(users.status, 'active'), ne(users.id, me.id)) : eq(users.status, 'active'))
            .orderBy(desc(users.lastSeenAt))
            .limit(100),
          db
            .select({
              requesterId: friendships.requesterId,
              addresseeId: friendships.addresseeId,
            })
            .from(friendships)
            .where(eq(friendships.status, 'accepted')),
        ]);

      const relatedIds = new Set<number>(me ? [me.id] : []);
      const incomingSet = new Set<number>();
      for (const rel of allRelations) {
        if (rel.status === 'accepted' || (me && rel.requesterId === me.id && rel.status === 'pending')) {
          relatedIds.add(rel.requesterId);
          relatedIds.add(rel.addresseeId);
        } else if (me && rel.addresseeId === me.id && rel.status === 'pending') {
          incomingSet.add(rel.requesterId);
        }
      }

      const friendsByUser = new Map<number, Set<number>>();
      for (const rel of acceptedRows) {
        if (!friendsByUser.has(rel.requesterId)) friendsByUser.set(rel.requesterId, new Set());
        if (!friendsByUser.has(rel.addresseeId)) friendsByUser.set(rel.addresseeId, new Set());
        friendsByUser.get(rel.requesterId)!.add(rel.addresseeId);
        friendsByUser.get(rel.addresseeId)!.add(rel.requesterId);
      }

      const onlineSet = getOnlineUserIds();
      const eligibleCandidates = candidates.filter(
        (u) => !relatedIds.has(u.id) && !blockedIds.has(u.id)
      );
      const eligibleIds = eligibleCandidates.map((u) => u.id);
      const nowMs = Date.now();

      const [followCountsMap, creatorStatsMap] = await Promise.all([
        getUserFollowCountsMap(eligibleIds),
        loadCreatorContentStats(eligibleIds, nowMs),
      ]);

      const mutualIdsByCandidate = new Map<number, number[]>();
      if (me) {
        for (const u of eligibleCandidates) {
          const theirFriends = friendsByUser.get(u.id) || new Set<number>();
          const mutualIds: number[] = [];
          for (const fid of theirFriends) {
            if (friendIds.has(fid)) mutualIds.push(fid);
          }
          mutualIdsByCandidate.set(u.id, mutualIds);
        }
      }

      const rankedCreatorEntries = rankCreatorSuggestionsWithBreakdown(
        eligibleCandidates.map((u) =>
          buildCreatorCandidate(
            {
              id: u.id,
              username: u.username,
              fullName: `${u.firstName} ${u.lastName}`.trim() || u.username,
              avatarUrl: u.avatarUrl,
              bio: u.bio,
              isVerified: u.isVerified,
              lastSeenAt: u.lastSeenAt,
              createdAt: u.createdAt,
              mutualCount: (mutualIdsByCandidate.get(u.id) || []).length,
              followerCount: followCountsMap.get(u.id)?.followerCount ?? 0,
            },
            creatorStatsMap.get(u.id)
          )
        ),
        { viewerId: me?.id ?? null, nowMs, sessionSeed }
      ).slice(0, 12);

      const topForShelf = rankedCreatorEntries.slice(0, 3);
      const shelfScore =
        topForShelf.length > 0
          ? Math.round((topForShelf.reduce((acc, e) => acc + e.score, 0) / topForShelf.length) * 100) / 100
          : 0;

      const candidateById = new Map(eligibleCandidates.map((u) => [u.id, u]));
      const filtered = rankedCreatorEntries
        .map((entry) => candidateById.get(entry.item.id))
        .filter((u): u is (typeof eligibleCandidates)[number] => Boolean(u));

      const mutualIdsToLoad = new Set<number>();
      if (me) {
        for (const u of filtered) {
          const mutualIds = mutualIdsByCandidate.get(u.id) || [];
          for (const mid of mutualIds.slice(0, 2)) {
            mutualIdsToLoad.add(mid);
          }
        }
      }

      const mutualUserRows =
        mutualIdsToLoad.size > 0
          ? await db.select().from(users).where(inArray(users.id, Array.from(mutualIdsToLoad)))
          : [];
      const mutualUserMap = new Map(
        mutualUserRows.map((u) => [
          u.id,
          {
            id: u.id,
            fullName: `${u.firstName} ${u.lastName}`.trim() || u.username,
            avatarUrl: u.avatarUrl,
          },
        ])
      );

      const results = filtered.map((u) => {
        const mutualIds = mutualIdsByCandidate.get(u.id) || [];
        return {
          ...sanitizeUserPublic(u, onlineSet),
          mutualCount: mutualIds.length,
          mutualAvatars: mutualIds
            .slice(0, 2)
            .map((mid) => mutualUserMap.get(mid))
            .filter((item): item is { id: number; fullName: string; avatarUrl: string } => Boolean(item)),
          followerCount: followCountsMap.get(u.id)?.followerCount ?? 0,
          friendshipStatus: incomingSet.has(u.id) ? ('incoming' as const) : ('none' as const),
        };
      });

      return res.json({ suggestions: results, shelfScore });
    } catch (err) {
      console.error('Suggestions query failed:', err);
      return res.status(500).json({ error: 'Failed to load friend suggestions' });
    }
  });

  app.get('/api/users/mention-search', optionalAuth, async (req: AuthRequest, res: Response) => {
    const me = req.currentUser || null;
    const rawQuery = String(req.query.q || '').trim().replace(/^@+/, '').toLowerCase();
    try {
      const [friendIds, blockedIds] = await Promise.all([
        me ? getFriendIds(me.id) : Promise.resolve(new Set<number>()),
        me ? getBlockedUserIds(me.id) : Promise.resolve(new Set<number>()),
      ]);

      const candidates = await db
        .select()
        .from(users)
        .where(eq(users.status, 'active'))
        .orderBy(desc(users.lastSeenAt))
        .limit(120);

      const onlineSet = getOnlineUserIds();
      const filtered = candidates
        .filter((u) => {
          if (blockedIds.has(u.id)) return false;
          if (!u.privacySearchable && !friendIds.has(u.id) && u.id !== me?.id) return false;
          if (!rawQuery) return friendIds.has(u.id) || u.id !== me?.id;
          const full = `${u.firstName} ${u.lastName}`.toLowerCase();
          return (
            u.username.toLowerCase().includes(rawQuery) ||
            full.includes(rawQuery)
          );
        })
        .sort((a, b) => {
          const aFriend = friendIds.has(a.id) ? 1 : 0;
          const bFriend = friendIds.has(b.id) ? 1 : 0;
          if (aFriend !== bFriend) return bFriend - aFriend;
          const aPrefix = rawQuery && a.username.toLowerCase().startsWith(rawQuery) ? 1 : 0;
          const bPrefix = rawQuery && b.username.toLowerCase().startsWith(rawQuery) ? 1 : 0;
          if (aPrefix !== bPrefix) return bPrefix - aPrefix;
          return 0;
        })
        .slice(0, 6)
        .map((u) => sanitizeUserPublic(u, onlineSet));

      return res.json({ users: filtered });
    } catch {
      return res.status(500).json({ error: 'Failed to search users' });
    }
  });

  app.get('/api/links/preview', requireAuth, rateLimit(20, 60_000), async (req: AuthRequest, res: Response) => {
    const rawUrl = String(req.query.url || '').trim();
    if (!rawUrl || !/^https?:\/\//i.test(rawUrl)) {
      return res.status(400).json({ error: 'Valid http:// or https:// URL is required' });
    }
    try {
      const preview = await fetchSafeLinkPreview(rawUrl);
      return res.json({ preview });
    } catch (err: any) {
      return res.status(422).json({ error: err?.message || 'Unable to preview link' });
    }
  });

  app.get('/api/users/birthdays', requireAuth, async (req: AuthRequest, res: Response) => {
    const me = req.currentUser!;
    try {
      const friendIds = await getFriendIds(me.id);
      if (friendIds.size === 0) return res.json({ birthdays: [] });

      const friends = await db
        .select()
        .from(users)
        .where(and(inArray(users.id, Array.from(friendIds)), eq(users.status, 'active')));

      const today = new Date();
      const todayMonth = today.getMonth() + 1;
      const todayDay = today.getDate();
      const onlineSet = getOnlineUserIds();

      const birthdays = friends
        .filter((u) => {
          if (!u.dateOfBirth) return false;
          const parts = u.dateOfBirth.split('-').map(Number);
          if (parts.length !== 3) return false;
          return parts[1] === todayMonth && Math.abs(parts[2] - todayDay) <= 7;
        })
        .map((u) => ({
          ...sanitizeUserPublic(u, onlineSet),
          dateOfBirth: u.dateOfBirth,
          isToday:
            Number(u.dateOfBirth!.split('-')[1]) === todayMonth &&
            Number(u.dateOfBirth!.split('-')[2]) === todayDay,
        }));

      return res.json({ birthdays });
    } catch {
      return res.status(500).json({ error: 'Failed to load birthdays' });
    }
  });

  app.get('/api/users/:username', optionalAuth, async (req: AuthRequest, res: Response) => {
    const username = req.params.username.toLowerCase();
    const viewer = req.currentUser || null;
    try {
      const found = await db
        .select()
        .from(users)
        .where(and(eq(users.username, username), eq(users.status, 'active')))
        .limit(1);
      const target = found[0];
      if (!target) return res.status(404).json({ error: 'Profile not found' });

      const [viewerBlocked, viewerFriends, targetFriends, followCountsMap, pendingFollowerRelRows] =
        await Promise.all([
          viewer ? getBlockedUserIds(viewer.id) : Promise.resolve(new Set<number>()),
          viewer ? getFriendIds(viewer.id) : Promise.resolve(new Set<number>()),
          getFriendIds(target.id),
          getUserFollowCountsMap([target.id]),
          db
            .select({ requesterId: friendships.requesterId })
            .from(friendships)
            .where(and(eq(friendships.addresseeId, target.id), eq(friendships.status, 'pending'))),
        ]);

      if (viewerBlocked.has(target.id)) {
        return res.status(404).json({ error: 'Profile not accessible' });
      }

      let friendshipStatus: 'self' | 'friends' | 'outgoing' | 'incoming' | 'none' = 'none';
      if (viewer) {
        if (viewer.id === target.id) {
          friendshipStatus = 'self';
        } else {
          const relRows = await db
            .select()
            .from(friendships)
            .where(
              or(
                and(eq(friendships.requesterId, viewer.id), eq(friendships.addresseeId, target.id)),
                and(eq(friendships.requesterId, target.id), eq(friendships.addresseeId, viewer.id))
              )
            )
            .limit(1);
          const rel = relRows[0];
          if (rel) {
            if (rel.status === 'accepted') friendshipStatus = 'friends';
            else if (rel.status === 'pending') {
              friendshipStatus = rel.requesterId === viewer.id ? 'outgoing' : 'incoming';
            }
          }
        }
      }

      let mutualCount = 0;
      if (viewer && viewer.id !== target.id) {
        for (const fid of targetFriends) {
          if (viewerFriends.has(fid)) mutualCount++;
        }
      }

      const onlineSet = getOnlineUserIds();
      const canSeeFriends = canViewFriendsList(
        viewer?.id ?? null,
        target,
        viewerFriends,
        viewerBlocked
      );

      let friendsList: ReturnType<typeof sanitizeUserPublic>[] = [];
      let followersList: ReturnType<typeof sanitizeUserPublic>[] = [];
      if (canSeeFriends) {
        const friendIdList = Array.from(targetFriends);
        const pendingFollowerIds = pendingFollowerRelRows.map((r) => r.requesterId);
        const allFollowerIds = Array.from(new Set([...friendIdList, ...pendingFollowerIds]));
        if (allFollowerIds.length > 0) {
          const userRows = await db
            .select()
            .from(users)
            .where(and(inArray(users.id, allFollowerIds), eq(users.status, 'active')));
          const userMap = new Map(userRows.map((u) => [u.id, sanitizeUserPublic(u, onlineSet)]));
          friendsList = friendIdList
            .map((id) => userMap.get(id))
            .filter((u): u is ReturnType<typeof sanitizeUserPublic> => Boolean(u));
          followersList = allFollowerIds
            .map((id) => userMap.get(id))
            .filter((u): u is ReturnType<typeof sanitizeUserPublic> => Boolean(u));
        }
      }

      const counts = followCountsMap.get(target.id) ?? {
        userId: target.id,
        followerCount: 0,
        followingCount: 0,
        friendsCount: targetFriends.size,
      };

      let adminProfileLabel: string | undefined;
      if (target.role === 'super_admin') {
        const labelRows = await db
          .select()
          .from(systemSettings)
          .where(eq(systemSettings.key, 'main_admin_label'))
          .limit(1);
        adminProfileLabel = (labelRows[0]?.value || '').trim().slice(0, 32) || 'Founder';
      }

      return res.json({
        profile: {
          ...sanitizeUserPublic(target, onlineSet),
          ...(adminProfileLabel ? { adminProfileLabel } : {}),
          location: target.location,
          workplace: target.workplace,
          education: target.education,
          website: target.website,
          joinedAt: target.createdAt.toISOString(),
          friendsCount: counts.friendsCount,
          followerCount: counts.followerCount,
          followingCount: counts.followingCount,
          mutualCount,
          friendshipStatus,
          canViewFriends: canSeeFriends,
          canSendFriendRequest:
            target.privacyFriendRequests === 'everyone' || mutualCount > 0,
        },
        friends: friendsList,
        followers: followersList,
      });
    } catch (err) {
      console.error('Load profile failed:', err);
      return res.status(500).json({ error: 'Failed to load profile' });
    }
  });

  // ---------------- FRIENDSHIPS & BLOCKS ----------------
  app.get('/api/friends', requireAuth, async (req: AuthRequest, res: Response) => {
    const me = req.currentUser!;
    try {
      const [rels, blockedIds] = await Promise.all([
        db
          .select()
          .from(friendships)
          .where(or(eq(friendships.requesterId, me.id), eq(friendships.addresseeId, me.id)))
          .orderBy(desc(friendships.updatedAt)),
        getBlockedUserIds(me.id),
      ]);

      const userIds = Array.from(
        new Set(rels.flatMap((r) => [r.requesterId, r.addresseeId]).filter((id) => id !== me.id))
      );
      const userRows =
        userIds.length > 0
          ? await db.select().from(users).where(and(inArray(users.id, userIds), eq(users.status, 'active')))
          : [];
      const onlineSet = getOnlineUserIds();
      const userMap = new Map(userRows.map((u) => [u.id, sanitizeUserPublic(u, onlineSet)]));

      const friends: ReturnType<typeof sanitizeUserPublic>[] = [];
      const incoming: Array<ReturnType<typeof sanitizeUserPublic> & { requestedAt: string }> = [];
      const outgoing: Array<ReturnType<typeof sanitizeUserPublic> & { requestedAt: string }> = [];

      for (const rel of rels) {
        const otherId = rel.requesterId === me.id ? rel.addresseeId : rel.requesterId;
        if (blockedIds.has(otherId)) continue;
        const other = userMap.get(otherId);
        if (!other) continue;
        if (rel.status === 'accepted') {
          friends.push(other);
        } else if (rel.status === 'pending') {
          if (rel.addresseeId === me.id) {
            incoming.push({ ...other, requestedAt: rel.createdAt.toISOString() });
          } else {
            outgoing.push({ ...other, requestedAt: rel.createdAt.toISOString() });
          }
        }
      }

      return res.json({ friends, incoming, outgoing });
    } catch {
      return res.status(500).json({ error: 'Failed to load friends' });
    }
  });

  app.post('/api/friends/request', requireAuth, async (req: AuthRequest, res: Response) => {
    const me = req.currentUser!;
    const targetUserId = Number(req.body?.targetUserId);
    if (!Number.isInteger(targetUserId) || targetUserId === me.id) {
      return res.status(400).json({ error: 'Invalid target user' });
    }

    try {
      const [targetRows, blockedIds] = await Promise.all([
        db
          .select()
          .from(users)
          .where(and(eq(users.id, targetUserId), eq(users.status, 'active')))
          .limit(1),
        getBlockedUserIds(me.id),
      ]);
      const target = targetRows[0];
      if (!target || blockedIds.has(target.id)) {
        return res.status(404).json({ error: 'User not found' });
      }

      if (target.privacyFriendRequests === 'friends_of_friends') {
        const [myFriends, theirFriends] = await Promise.all([
          getFriendIds(me.id),
          getFriendIds(target.id),
        ]);
        const hasMutual = Array.from(myFriends).some((fid) => theirFriends.has(fid));
        if (!hasMutual) {
          return res.status(403).json({
            error: 'This member only accepts friend requests from friends of friends',
          });
        }
      }

      const existing = await db
        .select()
        .from(friendships)
        .where(
          or(
            and(eq(friendships.requesterId, me.id), eq(friendships.addresseeId, targetUserId)),
            and(eq(friendships.requesterId, targetUserId), eq(friendships.addresseeId, me.id))
          )
        )
        .limit(1);

      if (existing.length > 0) {
        const rel = existing[0];
        if (rel.status === 'accepted') {
          return res.status(409).json({ error: 'Already friends' });
        }
        if (rel.status === 'pending') {
          if (rel.requesterId === targetUserId) {
            // Auto-accept mutual request
            await db
              .update(friendships)
              .set({ status: 'accepted', updatedAt: new Date() })
              .where(eq(friendships.id, rel.id));

            await createNotification({
              recipientId: targetUserId,
              actorId: me.id,
              type: 'friend_accepted',
              entityType: 'user',
              entityId: me.id,
              message: `${me.firstName || me.username} accepted your friend request`,
              dedupeKey: `friend_acc_${me.id}_${targetUserId}`,
            });

            const { targetCounts, counts } = await broadcastFollowChange({
              actorId: me.id,
              targetUserId,
              actorStatus: 'friends',
              targetStatus: 'friends',
            });

            return res.json({
              status: 'friends',
              followerCount: targetCounts?.followerCount,
              followingCount: targetCounts?.followingCount,
              counts,
            });
          }
          return res.status(409).json({ error: 'Friend request already sent' });
        }
        await db
          .update(friendships)
          .set({
            requesterId: me.id,
            addresseeId: targetUserId,
            status: 'pending',
            updatedAt: new Date(),
          })
          .where(eq(friendships.id, rel.id));
      } else {
        await db.insert(friendships).values({
          requesterId: me.id,
          addresseeId: targetUserId,
          status: 'pending',
        });
      }

      await createNotification({
        recipientId: targetUserId,
        actorId: me.id,
        type: 'friend_request',
        entityType: 'user',
        entityId: me.id,
        message: `${me.firstName || me.username} sent you a friend request`,
        dedupeKey: `friend_req_${me.id}_${targetUserId}`,
      });

      const { targetCounts, counts } = await broadcastFollowChange({
        actorId: me.id,
        targetUserId,
        actorStatus: 'outgoing',
        targetStatus: 'incoming',
      });

      return res.status(201).json({
        status: 'outgoing',
        followerCount: targetCounts?.followerCount,
        followingCount: targetCounts?.followingCount,
        counts,
      });
    } catch {
      return res.status(500).json({ error: 'Failed to send friend request' });
    }
  });

  app.post('/api/friends/respond', requireAuth, async (req: AuthRequest, res: Response) => {
    const me = req.currentUser!;
    const schema = z.object({
      requesterId: z.number().int().positive(),
      action: z.enum(['accept', 'reject']),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: 'Invalid response payload' });

    try {
      const rel = await db
        .select()
        .from(friendships)
        .where(
          and(
            eq(friendships.requesterId, parsed.data.requesterId),
            eq(friendships.addresseeId, me.id),
            eq(friendships.status, 'pending')
          )
        )
        .limit(1);

      if (rel.length === 0) {
        return res.status(404).json({ error: 'Pending friend request not found' });
      }

      const nextStatus = parsed.data.action === 'accept' ? 'accepted' : 'rejected';
      await db
        .update(friendships)
        .set({ status: nextStatus, updatedAt: new Date() })
        .where(eq(friendships.id, rel[0].id));

      if (nextStatus === 'accepted') {
        await createNotification({
          recipientId: parsed.data.requesterId,
          actorId: me.id,
          type: 'friend_accepted',
          entityType: 'user',
          entityId: me.id,
          message: `${me.firstName || me.username} accepted your friend request`,
          dedupeKey: `friend_acc_${me.id}_${parsed.data.requesterId}`,
        });
      }

      const resolvedStatus = nextStatus === 'accepted' ? 'friends' : 'none';
      const { targetCounts, counts } = await broadcastFollowChange({
        actorId: me.id,
        targetUserId: parsed.data.requesterId,
        actorStatus: resolvedStatus,
        targetStatus: resolvedStatus,
      });

      return res.json({
        status: resolvedStatus,
        followerCount: targetCounts?.followerCount,
        followingCount: targetCounts?.followingCount,
        counts,
      });
    } catch {
      return res.status(500).json({ error: 'Failed to respond to friend request' });
    }
  });

  app.delete('/api/friends/:userId', requireAuth, async (req: AuthRequest, res: Response) => {
    const me = req.currentUser!;
    const otherId = Number(req.params.userId);
    if (!Number.isInteger(otherId)) return res.status(400).json({ error: 'Invalid user ID' });

    try {
      await db
        .delete(friendships)
        .where(
          or(
            and(eq(friendships.requesterId, me.id), eq(friendships.addresseeId, otherId)),
            and(eq(friendships.requesterId, otherId), eq(friendships.addresseeId, me.id))
          )
        );
      const { targetCounts, counts } = await broadcastFollowChange({
        actorId: me.id,
        targetUserId: otherId,
        actorStatus: 'none',
        targetStatus: 'none',
      });
      return res.json({
        status: 'none',
        followerCount: targetCounts?.followerCount,
        followingCount: targetCounts?.followingCount,
        counts,
      });
    } catch {
      return res.status(500).json({ error: 'Failed to remove friendship' });
    }
  });

  app.get('/api/blocks', requireAuth, async (req: AuthRequest, res: Response) => {
    const me = req.currentUser!;
    try {
      const rows = await db
        .select()
        .from(userBlocks)
        .where(eq(userBlocks.blockerId, me.id));
      const ids = rows.map((r) => r.blockedId);
      const blockedUsers =
        ids.length > 0 ? await db.select().from(users).where(inArray(users.id, ids)) : [];
      return res.json({ blocked: blockedUsers.map((u) => sanitizeUserPublic(u)) });
    } catch {
      return res.status(500).json({ error: 'Failed to load blocked users' });
    }
  });

  app.post('/api/blocks/:userId', requireAuth, async (req: AuthRequest, res: Response) => {
    const me = req.currentUser!;
    const targetId = Number(req.params.userId);
    if (!Number.isInteger(targetId) || targetId === me.id) {
      return res.status(400).json({ error: 'Invalid user ID' });
    }
    try {
      await db
        .insert(userBlocks)
        .values({ blockerId: me.id, blockedId: targetId })
        .onConflictDoNothing();
      await db
        .delete(friendships)
        .where(
          or(
            and(eq(friendships.requesterId, me.id), eq(friendships.addresseeId, targetId)),
            and(eq(friendships.requesterId, targetId), eq(friendships.addresseeId, me.id))
          )
        );
      await broadcastFollowChange({
        actorId: me.id,
        targetUserId: targetId,
        actorStatus: 'none',
        targetStatus: 'none',
      });
      return res.json({ success: true });
    } catch {
      return res.status(500).json({ error: 'Failed to block user' });
    }
  });

  app.delete('/api/blocks/:userId', requireAuth, async (req: AuthRequest, res: Response) => {
    const me = req.currentUser!;
    const targetId = Number(req.params.userId);
    if (!Number.isInteger(targetId)) return res.status(400).json({ error: 'Invalid user ID' });
    try {
      await db
        .delete(userBlocks)
        .where(and(eq(userBlocks.blockerId, me.id), eq(userBlocks.blockedId, targetId)));
      return res.json({ success: true });
    } catch {
      return res.status(500).json({ error: 'Failed to unblock user' });
    }
  });

  // ---------------- POSTS & NEWS FEED ----------------
  app.get('/api/posts/feed', optionalAuth, async (req: AuthRequest, res: Response) => {
    const viewer = req.currentUser || null;
    const filter = String(req.query.filter || 'home');
    const rawTag = String(req.query.tag || '').trim().replace(/^#/, '').toLowerCase();
    const rawMediaFormat =
      typeof req.query.mediaFormat === 'string'
        ? req.query.mediaFormat.trim().toLowerCase()
        : '';
    const mediaFormat =
      rawMediaFormat === 'video' || rawMediaFormat === 'reel' ? rawMediaFormat : null;
    const sessionSeed = normalizeSessionSeed(req.query.seed);
    const limit = Math.min(Math.max(Number(req.query.limit) || 15, 1), 40);
    const offset = Math.max(Number(req.query.offset) || 0, 0);

    const isRankedFilter =
      filter === 'home' ||
      filter === 'for_you' ||
      filter === 'suggested' ||
      filter === 'trending' ||
      filter === 'videos';

    try {
      const [friendIds, followingIds, blockedIds, hiddenRows, savedRows, interestProfile] =
        await Promise.all([
          viewer ? getFriendIds(viewer.id) : Promise.resolve(new Set<number>()),
          viewer &&
          (filter === 'following' ||
            filter === 'home' ||
            filter === 'for_you' ||
            filter === 'suggested')
            ? getFollowingIds(viewer.id)
            : Promise.resolve(new Set<number>()),
          viewer ? getBlockedUserIds(viewer.id) : Promise.resolve(new Set<number>()),
          viewer
            ? db.select().from(hiddenPosts).where(eq(hiddenPosts.userId, viewer.id))
            : Promise.resolve([]),
          viewer
            ? db.select().from(savedPosts).where(eq(savedPosts.userId, viewer.id))
            : Promise.resolve([]),
          viewer && isRankedFilter && filter !== 'trending'
            ? loadViewerInterestProfile(viewer.id)
            : Promise.resolve({
                preferredTags: new Set<string>(),
                engagedAuthorIds: new Set<number>(),
                watchedPostIds: new Set<number>(),
                watchedAuthorIds: new Set<number>(),
              }),
        ]);

      const hiddenSet = new Set(hiddenRows.map((h) => h.postId));
      const savedSet = new Set(savedRows.map((s) => s.postId));

      const baseConditions = [
        eq(posts.isDeleted, false),
        ne(posts.moderationStatus, 'hidden'),
        ne(posts.moderationStatus, 'removed'),
      ];
      if (filter === 'videos') {
        baseConditions.push(eq(posts.postType, 'video'));
      }

      const candidateLimit =
        filter === 'videos' ? Math.min(Math.max(offset + limit + 40, 80), 160) : 120;
      let candidatePosts: Array<typeof posts.$inferSelect>;
      if (isRankedFilter && filter !== 'trending' && sessionSeed) {
        const sampleKey = `${viewer?.id ?? 'guest'}:${sessionSeed}`;
        const [recentRows, sampledOlderRows] = await Promise.all([
          db
            .select()
            .from(posts)
            .where(and(...baseConditions))
            .orderBy(desc(posts.createdAt))
            .limit(80),
          db
            .select()
            .from(posts)
            .where(and(...baseConditions))
            .orderBy(sql`md5(${posts.id}::text || ${sampleKey})`)
            .limit(60),
        ]);
        const deduped = new Map<number, typeof posts.$inferSelect>();
        for (const row of recentRows) deduped.set(row.id, row);
        for (const row of sampledOlderRows) {
          if (!deduped.has(row.id)) deduped.set(row.id, row);
        }
        candidatePosts = Array.from(deduped.values());
      } else {
        candidatePosts = await db
          .select()
          .from(posts)
          .where(and(...baseConditions))
          .orderBy(desc(posts.createdAt))
          .limit(candidateLimit);
      }

      const authorIds = Array.from(new Set(candidatePosts.map((p) => p.authorId)));
      const authorRows =
        authorIds.length > 0
          ? await db.select().from(users).where(inArray(users.id, authorIds))
          : [];
      const authorMap = new Map(authorRows.map((a) => [a.id, a]));

      let visible = candidatePosts.filter((p) => {
        if (hiddenSet.has(p.id)) return false;
        const author = authorMap.get(p.authorId);
        if (!author || author.status !== 'active') return false;
        return canViewPost({
          viewerId: viewer?.id ?? null,
          authorId: p.authorId,
          audience: p.audience,
          authorPrivacyPosts: author.privacyPosts,
          friendIds,
          blockedIds,
        });
      });

      if (filter === 'friends' && viewer) {
        visible = visible.filter((p) => friendIds.has(p.authorId) || p.authorId === viewer.id);
      } else if (filter === 'following') {
        visible = viewer
          ? visible.filter((p) => followingIds.has(p.authorId) || p.authorId === viewer.id)
          : [];
      } else if (filter === 'saved' && viewer) {
        visible = visible.filter((p) => savedSet.has(p.id));
      } else if (filter === 'videos') {
        visible = visible.filter((p) => p.postType === 'video');
      } else if (filter === 'memories' && viewer) {
        const now = new Date();
        visible = visible.filter((p) => {
          if (p.authorId !== viewer.id) return false;
          const ageHours = (now.getTime() - p.createdAt.getTime()) / 3_600_000;
          return ageHours >= 24;
        });
      } else if (filter === 'suggested' && viewer) {
        visible = visible.filter(
          (p) => !friendIds.has(p.authorId) && p.authorId !== viewer.id && p.audience === 'public'
        );
      }

      if (rawTag && /^[a-z0-9_]{1,50}$/i.test(rawTag)) {
        const tagRe = new RegExp(`(?:^|[^a-zA-Z0-9_])#${rawTag}(?:[^a-zA-Z0-9_]|$)`, 'i');
        visible = visible.filter((p) => tagRe.test(p.content));
      }

      let paged;
      let totalCount = visible.length;
      let itemScores: Record<number, number> | undefined;
      if (filter === 'home' || filter === 'for_you' || filter === 'suggested') {
        const nowMs = Date.now();
        const [hydrated, signalsByPostId] = await Promise.all([
          hydratePosts(visible, viewer?.id ?? null),
          loadPostPerformanceSignals(
            visible.map((p) => p.id),
            nowMs,
            viewer?.id ?? null
          ),
        ]);
        const rankedEntries = rankFeedPostsWithBreakdown(hydrated, {
          viewerId: viewer?.id ?? null,
          friendIds,
          followingIds,
          engagedAuthorIds: interestProfile.engagedAuthorIds,
          preferredTags: interestProfile.preferredTags,
          signalsByPostId,
          nowMs,
          sessionSeed,
        });
        totalCount = rankedEntries.length;
        const pageEntries = rankedEntries.slice(offset, offset + limit);
        paged = pageEntries.map((e) => e.item);
        itemScores = {};
        for (const e of pageEntries) {
          itemScores[e.item.id] = Math.round(e.score * 100) / 100;
        }
      } else if (filter === 'trending') {
        const nowMs = Date.now();
        const [hydrated, signalsByPostId] = await Promise.all([
          hydratePosts(visible, viewer?.id ?? null),
          loadPostPerformanceSignals(
            visible.map((p) => p.id),
            nowMs,
            viewer?.id ?? null
          ),
        ]);
        const ranked = rankTrendingPosts(hydrated, { signalsByPostId, nowMs });
        totalCount = ranked.length;
        paged = ranked.slice(offset, offset + limit);
      } else if (filter === 'videos') {
        const nowMs = Date.now();
        const [hydrated, signalsByPostId] = await Promise.all([
          hydratePosts(visible, viewer?.id ?? null),
          loadPostPerformanceSignals(
            visible.map((p) => p.id),
            nowMs,
            viewer?.id ?? null
          ),
        ]);
        const formatFiltered = mediaFormat
          ? hydrated.filter((post) => {
              const videoMedia = (post.media || []).filter((m) => m.mediaType === 'video');
              if (videoMedia.length === 0) return false;
              if (mediaFormat === 'reel') {
                return videoMedia.some((m) => (m.caption || '').trim().toLowerCase() === 'reel');
              }
              return videoMedia.some((m) => (m.caption || '').trim().toLowerCase() !== 'reel');
            })
          : hydrated;
        const rankedEntries = rankRecommendedVideosWithBreakdown(formatFiltered, {
          viewerId: viewer?.id ?? null,
          friendIds,
          watchedPostIds: interestProfile.watchedPostIds,
          watchedAuthorIds: interestProfile.watchedAuthorIds,
          preferredTags: interestProfile.preferredTags,
          seedTags: new Set(),
          seedAuthorId: null,
          signalsByPostId,
          nowMs,
          sessionSeed,
        });
        totalCount = rankedEntries.length;
        const pageEntries = rankedEntries.slice(offset, offset + limit);
        paged = pageEntries.map((e) => e.item);
        itemScores = {};
        for (const e of pageEntries) {
          itemScores[e.item.id] = Math.round(e.score * 100) / 100;
        }
      } else {
        // Chronological tabs (following, friends, saved, memories) slice before hydrating related metadata
        const pageSlice = visible.slice(offset, offset + limit);
        paged = await hydratePosts(pageSlice, viewer?.id ?? null);
      }
      let followingCreators: Array<ReturnType<typeof sanitizeUserPublic>> = [];
      if (filter === 'following' && viewer && followingIds.size > 0) {
        const followedRows = await db
          .select()
          .from(users)
          .where(
            and(
              inArray(users.id, Array.from(followingIds)),
              eq(users.status, 'active')
            )
          )
          .limit(30);
        const onlineSet = getOnlineUserIds();
        followingCreators = followedRows
          .filter((u) => !blockedIds.has(u.id))
          .map((u) => sanitizeUserPublic(u, onlineSet));
      }

      res.setHeader('Cache-Control', 'private, no-store');
      res.setHeader('Vary', 'Authorization, Cookie');

      return res.json({
        posts: paged,
        hasMore: offset + paged.length < totalCount,
        nextOffset: offset + paged.length,
        ...(itemScores ? { itemScores } : {}),
        ...(filter === 'following' ? { followingCreators } : {}),
      });
    } catch (err) {
      console.error('Feed load failed:', err);
      return res.status(500).json({ error: 'Failed to load news feed' });
    }
  });

  app.get('/api/hashtags/trending', optionalAuth, async (_req: AuthRequest, res: Response) => {
    try {
      const recent = await db
        .select({ content: posts.content, audience: posts.audience })
        .from(posts)
        .where(eq(posts.isDeleted, false))
        .orderBy(desc(posts.createdAt))
        .limit(150);

      const counts = new Map<string, number>();
      for (const row of recent) {
        if (row.audience === 'only_me') continue;
        const matches = row.content.match(/(?:^|\s)(#[a-zA-Z0-9_]{2,50})/g) || [];
        const uniqueInPost = new Set(matches.map((m) => m.trim().toLowerCase()));
        for (const tag of uniqueInPost) {
          counts.set(tag, (counts.get(tag) || 0) + 1);
        }
      }

      const hashtags = Array.from(counts.entries())
        .sort((a, b) => b[1] - a[1])
        .slice(0, 12)
        .map(([tag, count]) => ({ tag, count }));

      return res.json({ hashtags });
    } catch {
      return res.status(500).json({ error: 'Failed to load trending hashtags' });
    }
  });

  app.get('/api/posts/user/:userId', optionalAuth, async (req: AuthRequest, res: Response) => {
    const targetUserId = Number(req.params.userId);
    const viewer = req.currentUser || null;
    if (!Number.isInteger(targetUserId)) return res.status(400).json({ error: 'Invalid user ID' });

    try {
      const [targetRows, friendIds, blockedIds] = await Promise.all([
        db
          .select()
          .from(users)
          .where(and(eq(users.id, targetUserId), eq(users.status, 'active')))
          .limit(1),
        viewer ? getFriendIds(viewer.id) : Promise.resolve(new Set<number>()),
        viewer ? getBlockedUserIds(viewer.id) : Promise.resolve(new Set<number>()),
      ]);
      const target = targetRows[0];
      if (!target || blockedIds.has(target.id)) {
        return res.status(404).json({ error: 'User not found' });
      }

      const rows = await db
        .select()
        .from(posts)
        .where(and(eq(posts.authorId, targetUserId), eq(posts.isDeleted, false)))
        .orderBy(desc(posts.createdAt))
        .limit(50);

      const visible = rows.filter((p) =>
        canViewPost({
          viewerId: viewer?.id ?? null,
          authorId: target.id,
          audience: p.audience,
          authorPrivacyPosts: target.privacyPosts,
          friendIds,
          blockedIds,
        })
      );

      const hydrated = await hydratePosts(visible, viewer?.id ?? null);
      return res.json({ posts: hydrated });
    } catch {
      return res.status(500).json({ error: 'Failed to load profile posts' });
    }
  });

  app.get('/api/posts/:id', optionalAuth, async (req: AuthRequest, res: Response) => {
    const postId = Number(req.params.id);
    const viewer = req.currentUser || null;
    if (!Number.isInteger(postId) || postId <= 0) {
      return res.status(400).json({ error: 'Invalid post ID' });
    }

    try {
      const postRows = await db
        .select()
        .from(posts)
        .where(and(eq(posts.id, postId), eq(posts.isDeleted, false)))
        .limit(1);
      const targetPost = postRows[0];
      if (!targetPost) {
        return res.status(404).json({ error: 'Post not found' });
      }

      const [authorRows, friendIds, blockedIds] = await Promise.all([
        db
          .select()
          .from(users)
          .where(and(eq(users.id, targetPost.authorId), eq(users.status, 'active')))
          .limit(1),
        viewer ? getFriendIds(viewer.id) : Promise.resolve(new Set<number>()),
        viewer ? getBlockedUserIds(viewer.id) : Promise.resolve(new Set<number>()),
      ]);

      const author = authorRows[0];
      if (!author) {
        return res.status(404).json({ error: 'Post not found' });
      }

      const allowed = canViewPost({
        viewerId: viewer?.id ?? null,
        authorId: targetPost.authorId,
        audience: targetPost.audience,
        authorPrivacyPosts: author.privacyPosts,
        friendIds,
        blockedIds,
      });

      if (!allowed) {
        return res.status(403).json({ error: 'You do not have access to this post' });
      }

      const hydrated = await hydratePosts([targetPost], viewer?.id ?? null);
      if (!hydrated[0]) {
        return res.status(404).json({ error: 'Post not found' });
      }
      return res.json({ post: hydrated[0] });
    } catch {
      return res.status(500).json({ error: 'Failed to load post' });
    }
  });

  const createPostSchema = z.object({
    content: z.string().max(5000).optional().default(''),
    audience: z.enum(['public', 'friends', 'only_me']).optional().default('public'),
    location: z.string().max(120).optional().default(''),
    linkUrl: z.string().max(500).optional().default(''),
    linkTitle: z.string().max(200).optional().default(''),
    linkDescription: z.string().max(320).optional().default(''),
    linkImage: z
      .string()
      .max(500)
      .refine(isSafeMediaOrHttpUrl, 'Link image URL must be a valid http(s) URL')
      .optional()
      .default(''),
    eventId: z.number().int().positive().nullable().optional(),
    sharedPostId: z.number().int().positive().nullable().optional(),
    media: z
      .array(
        z.object({
          mediaId: z.number().int().positive().nullable().optional(),
          url: z
            .string()
            .min(1)
            .max(500)
            .refine(isSafeMediaOrHttpUrl, 'Media URL must be a valid media path or http(s) URL'),
          thumbnailUrl: z
            .string()
            .max(500)
            .refine(isSafeMediaOrHttpUrl, 'Thumbnail URL must be a valid media path or http(s) URL')
            .optional()
            .default(''),
          mediaType: z.enum(['image', 'video']),
          caption: z.string().max(300).optional().default(''),
          durationSec: z.number().int().min(0).max(86400).optional().default(0),
          width: z.number().int().min(0).max(16384).optional().default(0),
          height: z.number().int().min(0).max(16384).optional().default(0),
          allowDownloads: z.boolean().optional().default(true),
          blurDataUrl: z
            .string()
            .max(2000)
            .regex(/^(?:data:image\/(?:jpeg|webp|png);base64,[A-Za-z0-9+/=]+)?$/)
            .optional()
            .default(''),
          framing: z
            .object({
              crop: z.enum(['original', '4:5', '1:1', '16:9']).optional(),
              focusX: z.number().min(0).max(100).optional(),
              focusY: z.number().min(0).max(100).optional(),
              zoom: z.number().min(1).max(2.5).optional(),
            })
            .optional()
            .nullable(),
          subtitles: z
            .array(
              z.object({
                lang: z.string().min(1).max(16),
                label: z.string().min(1).max(60),
                url: z
                  .string()
                  .min(1)
                  .max(500)
                  .refine(isSafeMediaOrHttpUrl, 'Subtitle URL must be valid'),
              })
            )
            .max(10)
            .optional()
            .default([]),
        })
      )
      .max(10)
      .optional()
      .default([]),
  });

  app.post('/api/posts', requireAuth, async (req: AuthRequest, res: Response) => {
    const me = req.currentUser!;
    const parsed = createPostSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid post payload' });
    }
    const data = parsed.data;
    if (
      !data.content.trim() &&
      data.media.length === 0 &&
      !data.sharedPostId &&
      !data.linkUrl.trim()
    ) {
      return res.status(400).json({ error: 'Post cannot be empty' });
    }
    if (data.linkUrl.trim() && !/^https?:\/\//i.test(data.linkUrl.trim())) {
      return res.status(400).json({ error: 'Link URL must start with http:// or https://' });
    }

    try {
      let postType = 'text';
      if (data.sharedPostId) postType = 'shared';
      else if (data.media.some((m) => m.mediaType === 'video')) postType = 'video';
      else if (data.media.length > 1) postType = 'multi_image';
      else if (data.media.length === 1) postType = 'image';
      else if (data.linkUrl.trim()) postType = 'link';

      const filterTargetType = classifyPostTargetType(postType, data.media);
      const evaluation = await evaluateContentFilters({
        targetType: filterTargetType,
        content: data.content.trim(),
        linkUrl: data.linkUrl.trim(),
        linkTitle: data.linkTitle.trim(),
        media: data.media,
        authorId: me.id,
      });

      if (evaluation.decision === 'block_upload') {
        broadcastToAdmins('admin:filter_triggered', {
          targetType: filterTargetType,
          targetId: 0,
          decision: 'block_upload',
          reason: evaluation.reason,
          severity: evaluation.matchedRules[0]?.severity || 'high',
        });
        return res.status(403).json({
          error: `Upload blocked by automated moderation: ${evaluation.reason}`,
        });
      }

      const smartOutcome = await evaluatePostWithSmartStudio({
        targetType: filterTargetType,
        content: data.content.trim(),
        linkUrl: data.linkUrl.trim(),
        linkTitle: data.linkTitle.trim(),
        media: data.media.map((m) => ({
          url: m.url,
          thumbnailUrl: m.thumbnailUrl,
          mediaType: m.mediaType,
        })),
      });

      // Pre-publish AI media gate check for public posts/videos/reels
      let mediaHeldForReview = false;
      if (
        data.audience === 'public' &&
        data.media.length > 0 &&
        me.role !== 'admin' &&
        me.role !== 'super_admin'
      ) {
        const mediaIds = data.media
          .map((m) => m.mediaId)
          .filter((id): id is number => typeof id === 'number' && id > 0);
        if (mediaIds.length > 0) {
          const assetRows = await db
            .select({
              id: mediaAssets.id,
              visibility: mediaAssets.visibility,
              processingStatus: mediaAssets.processingStatus,
            })
            .from(mediaAssets)
            .where(inArray(mediaAssets.id, mediaIds));
          if (assetRows.some((a) => a.visibility === 'rejected')) {
            return res.status(403).json({
              error: 'Cannot publish post containing rejected AI-generated media.',
              code: 'AI_MEDIA_BLOCKED',
            });
          }
          if (
            assetRows.some(
              (a) => a.visibility === 'pending_review' || a.visibility === 'pending'
            )
          ) {
            mediaHeldForReview = true;
          }
        }
      }

      let finalModerationStatus = evaluation.moderationStatus;
      let finalModerationReason = evaluation.reason;
      if (mediaHeldForReview && finalModerationStatus === 'approved') {
        finalModerationStatus = 'flagged';
        finalModerationReason = [
          finalModerationReason,
          'Media awaiting AI authenticity review before going public',
        ]
          .filter(Boolean)
          .join('; ');
      }
      if (smartOutcome.decision === 'auto_hide' && evaluation.moderationStatus !== 'removed') {
        finalModerationStatus = 'hidden';
        finalModerationReason = [evaluation.reason, smartOutcome.reason].filter(Boolean).join('; ');
      } else if (smartOutcome.decision === 'flag_for_review') {
        if (finalModerationStatus === 'approved') {
          finalModerationStatus = 'flagged';
        }
        finalModerationReason = [evaluation.reason, smartOutcome.reason].filter(Boolean).join('; ');
      }

      const [created] = await db
        .insert(posts)
        .values({
          authorId: me.id,
          eventId: data.eventId ?? null,
          sharedPostId: data.sharedPostId ?? null,
          postType,
          content: data.content.trim(),
          linkUrl: data.linkUrl.trim(),
          linkTitle: data.linkTitle.trim(),
          linkDescription: data.linkDescription.trim(),
          linkImage: data.linkImage.trim(),
          location: data.location.trim(),
          audience: data.audience,
          moderationStatus: finalModerationStatus,
          moderationReason: finalModerationReason,
          ...(smartOutcome.bypassed
            ? {}
            : {
                aiTopicsJson: JSON.stringify(smartOutcome.topics),
                aiQualityScore: smartOutcome.qualityScore,
                aiModerationJson: JSON.stringify({
                  decision: smartOutcome.decision,
                  confidence: smartOutcome.confidence,
                  categories: smartOutcome.categories,
                }),
                aiScannedAt: new Date(),
              }),
          isDeleted: evaluation.decision === 'auto_delete',
        })
        .returning();

      if (evaluation.matchedRules.length > 0) {
        await recordModerationHits({
          targetType: filterTargetType,
          targetId: created.id,
          authorId: me.id,
          evaluation,
        });
      }

      if (smartOutcome.decision !== 'allow') {
        await recordSmartStudioModerationHit({
          targetType: filterTargetType,
          targetId: created.id,
          authorId: me.id,
          outcome: smartOutcome,
        });
      }

      broadcastToAdmins('admin:content_created', {
        id: created.id,
        targetType: filterTargetType,
        authorId: me.id,
        moderationStatus: finalModerationStatus,
      });

      if (evaluation.decision !== 'auto_delete' && smartOutcome.decision !== 'auto_hide') {
        void maybeIndexNewPostVector({
          postId: created.id,
          content: data.content.trim(),
          linkTitle: data.linkTitle.trim(),
          linkUrl: data.linkUrl.trim(),
          media: data.media.map((m) => ({
            url: m.url,
            thumbnailUrl: m.thumbnailUrl,
            mediaType: m.mediaType,
          })),
        });
      }

      if (data.media.length > 0) {
        await db.insert(postMedia).values(
          data.media.map((m, idx) => ({
            postId: created.id,
            mediaId: m.mediaId ?? null,
            url: m.url,
            thumbnailUrl: m.thumbnailUrl || '',
            mediaType: m.mediaType,
            caption: m.caption,
            durationSec: m.durationSec ?? 0,
            width: m.width ?? 0,
            height: m.height ?? 0,
            allowDownloads: m.allowDownloads ?? true,
            subtitlesJson: JSON.stringify(m.subtitles ?? []),
            blurDataUrl: m.blurDataUrl || '',
            framingJson: m.framing ? JSON.stringify(m.framing) : '',
            sortOrder: idx,
          }))
        );
        for (const m of data.media) {
          if (m.mediaId && m.thumbnailUrl) {
            await db
              .update(mediaAssets)
              .set({ thumbnailUrl: m.thumbnailUrl })
              .where(and(eq(mediaAssets.id, m.mediaId), eq(mediaAssets.ownerId, me.id)))
              .catch(() => {});
          }
        }
      }

      if (data.sharedPostId) {
        const origRows = await db
          .select()
          .from(posts)
          .where(eq(posts.id, data.sharedPostId))
          .limit(1);
        if (origRows[0]) {
          await createNotification({
            recipientId: origRows[0].authorId,
            actorId: me.id,
            type: 'share',
            entityType: 'post',
            entityId: created.id,
            message: `${me.firstName || me.username} shared your post`,
            dedupeKey: `share_${me.id}_${created.id}`,
          });
        }
      }

      if (
        created.audience !== 'only_me' &&
        !created.isDeleted &&
        created.moderationStatus !== 'hidden' &&
        created.moderationStatus !== 'removed'
      ) {
        await notifyMentionedUsers({
          text: created.content,
          actorId: me.id,
          actorName: me.firstName || me.username,
          postId: created.id,
          dedupePrefix: `mention_post_${created.id}`,
          sourceLabel: 'post',
        });
      }

      const [hydrated] = await hydratePosts([created], me.id);
      if (
        hydrated &&
        !created.isDeleted &&
        !mediaHeldForReview &&
        created.audience === 'public' &&
        created.moderationStatus !== 'hidden' &&
        created.moderationStatus !== 'removed'
      ) {
        broadcastAll('post:created', {
          post: { ...hydrated, myReaction: null, isSaved: false },
        });
      }
      return res.status(201).json({ post: hydrated });
    } catch (err) {
      console.error('Create post failed:', err);
      return res.status(500).json({ error: 'Failed to create post' });
    }
  });

  app.patch('/api/posts/:id', requireAuth, async (req: AuthRequest, res: Response) => {
    const me = req.currentUser!;
    const postId = Number(req.params.id);
    if (!Number.isInteger(postId)) return res.status(400).json({ error: 'Invalid post ID' });

    const schema = z.object({
      content: z.string().min(1).max(5000).optional(),
      audience: z.enum(['public', 'friends', 'only_me']).optional(),
      location: z.string().max(120).optional(),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: 'Invalid update data' });

    try {
      const existing = await db.select().from(posts).where(eq(posts.id, postId)).limit(1);
      if (!existing[0] || existing[0].isDeleted) {
        return res.status(404).json({ error: 'Post not found' });
      }
      if (existing[0].authorId !== me.id && me.role !== 'admin' && me.role !== 'super_admin') {
        return res.status(403).json({ error: 'Only the author can edit this post' });
      }
      const nextContent = parsed.data.content ?? existing[0].content;
      const filterEval =
        parsed.data.content !== undefined && existing[0].authorId === me.id
          ? await evaluateContentFilters({
              targetType: classifyPostTargetType(existing[0].postType),
              content: nextContent,
              linkUrl: existing[0].linkUrl,
              linkTitle: existing[0].linkTitle,
              authorId: me.id,
            })
          : null;
      if (filterEval?.decision === 'block_upload') {
        return res.status(400).json({ error: `Edit blocked by content policy: ${filterEval.reason}` });
      }
      const [updated] = await db
        .update(posts)
        .set({
          ...parsed.data,
          ...(filterEval && filterEval.decision !== 'allow'
            ? {
                moderationStatus: filterEval.moderationStatus,
                moderationReason: filterEval.reason,
                isDeleted: filterEval.decision === 'auto_delete',
              }
            : {}),
          updatedAt: new Date(),
        })
        .where(eq(posts.id, postId))
        .returning();
      if (filterEval && filterEval.decision !== 'allow') {
        await recordModerationHits({
          targetType: classifyPostTargetType(existing[0].postType),
          targetId: postId,
          authorId: me.id,
          evaluation: filterEval,
        });
      }
      const [hydrated] = await hydratePosts([updated], me.id);
      if (updated.audience === 'public' && updated.moderationStatus !== 'hidden' && updated.moderationStatus !== 'removed') {
        broadcastAll('post:updated', {
          postId,
          content: updated.content,
          audience: updated.audience,
          location: updated.location,
        });
      } else {
        broadcastToUser(me.id, 'post:updated', {
          postId,
          content: updated.content,
          audience: updated.audience,
          location: updated.location,
        });
      }
      return res.json({ post: hydrated });
    } catch {
      return res.status(500).json({ error: 'Failed to update post' });
    }
  });

  app.delete('/api/posts/:id', requireAuth, async (req: AuthRequest, res: Response) => {
    const me = req.currentUser!;
    const postId = Number(req.params.id);
    if (!Number.isInteger(postId)) return res.status(400).json({ error: 'Invalid post ID' });
    try {
      const existing = await db.select().from(posts).where(eq(posts.id, postId)).limit(1);
      if (!existing[0] || existing[0].isDeleted) {
        return res.status(404).json({ error: 'Post not found' });
      }
      if (existing[0].authorId !== me.id && me.role !== 'admin' && me.role !== 'super_admin' && me.role !== 'moderator') {
        return res.status(403).json({ error: 'Not authorized to delete this post' });
      }
      await db.update(posts).set({ isDeleted: true, updatedAt: new Date() }).where(eq(posts.id, postId));
      broadcastAll('post:deleted', { postId });
      return res.json({ success: true });
    } catch {
      return res.status(500).json({ error: 'Failed to delete post' });
    }
  });

  app.post('/api/posts/:id/view', optionalAuth, async (req: AuthRequest, res: Response) => {
    const viewer = req.currentUser || null;
    const postId = Number(req.params.id);
    if (!Number.isInteger(postId)) return res.status(400).json({ error: 'Invalid post ID' });
    try {
      const existingRows = await db
        .select()
        .from(posts)
        .where(and(eq(posts.id, postId), eq(posts.isDeleted, false)))
        .limit(1);
      const targetPost = existingRows[0];
      if (!targetPost) return res.status(404).json({ error: 'Post not found' });

      if (targetPost.audience !== 'public') {
        const [authorRows, friendIds, blockedIds] = await Promise.all([
          db.select().from(users).where(eq(users.id, targetPost.authorId)).limit(1),
          viewer ? getFriendIds(viewer.id) : Promise.resolve(new Set<number>()),
          viewer ? getBlockedUserIds(viewer.id) : Promise.resolve(new Set<number>()),
        ]);
        const allowed = canViewPost({
          viewerId: viewer?.id ?? null,
          authorId: targetPost.authorId,
          audience: targetPost.audience,
          authorPrivacyPosts: authorRows[0]?.privacyPosts || 'friends',
          friendIds,
          blockedIds,
        });
        if (!allowed) return res.status(403).json({ error: 'Not authorized to view this post' });
      }

      const [updated] = await db
        .update(posts)
        .set({ viewCount: sql`${posts.viewCount} + 1` })
        .where(and(eq(posts.id, postId), eq(posts.isDeleted, false)))
        .returning({ viewCount: posts.viewCount });
      if (!updated) return res.status(404).json({ error: 'Post not found' });
      broadcastAll('post:view', { postId, viewCount: updated.viewCount });
      return res.json({ viewCount: updated.viewCount });
    } catch {
      return res.status(500).json({ error: 'Failed to record view' });
    }
  });

  // ---------------- STAR RATINGS ----------------
  app.get('/api/posts/:id/rating', optionalAuth, async (req: AuthRequest, res: Response) => {
    const viewer = req.currentUser || null;
    const postId = Number(req.params.id);
    if (!Number.isInteger(postId) || postId <= 0) {
      return res.status(400).json({ error: 'Invalid post ID' });
    }

    try {
      const postRows = await db
        .select()
        .from(posts)
        .where(and(eq(posts.id, postId), eq(posts.isDeleted, false)))
        .limit(1);
      const targetPost = postRows[0];
      if (!targetPost) {
        return res.status(404).json({ error: 'Post not found' });
      }

      if (targetPost.audience !== 'public') {
        const [authorRows, friendIds, blockedIds] = await Promise.all([
          db.select().from(users).where(eq(users.id, targetPost.authorId)).limit(1),
          viewer ? getFriendIds(viewer.id) : Promise.resolve(new Set<number>()),
          viewer ? getBlockedUserIds(viewer.id) : Promise.resolve(new Set<number>()),
        ]);
        const allowed = canViewPost({
          viewerId: viewer?.id ?? null,
          authorId: targetPost.authorId,
          audience: targetPost.audience,
          authorPrivacyPosts: authorRows[0]?.privacyPosts || 'friends',
          friendIds,
          blockedIds,
        });
        if (!allowed) {
          return res.status(403).json({ error: 'You do not have access to this post' });
        }
      }

      const [distRows, myRows] = await Promise.all([
        db
          .select({
            rating: postRatings.rating,
            count: sql<number>`count(*)::int`,
          })
          .from(postRatings)
          .where(eq(postRatings.postId, postId))
          .groupBy(postRatings.rating),
        viewer
          ? db
              .select({ rating: postRatings.rating })
              .from(postRatings)
              .where(and(eq(postRatings.postId, postId), eq(postRatings.userId, viewer.id)))
              .limit(1)
          : Promise.resolve([]),
      ]);

      const distribution: Record<1 | 2 | 3 | 4 | 5, number> = { 1: 0, 2: 0, 3: 0, 4: 0, 5: 0 };
      let ratingCount = 0;
      let weightedSum = 0;
      for (const row of distRows) {
        const star = Number(row.rating) as 1 | 2 | 3 | 4 | 5;
        const cnt = Number(row.count) || 0;
        if (star >= 1 && star <= 5) {
          distribution[star] = cnt;
          ratingCount += cnt;
          weightedSum += star * cnt;
        }
      }
      const averageRating = ratingCount > 0 ? Math.round((weightedSum / ratingCount) * 100) / 100 : 0;
      const myRating = myRows[0] ? Number(myRows[0].rating) : null;

      return res.json({
        postId,
        ratingCount,
        averageRating,
        distribution,
        myRating,
        canRate: Boolean(viewer && viewer.id !== targetPost.authorId),
      });
    } catch {
      return res.status(500).json({ error: 'Failed to load rating summary' });
    }
  });

  app.post('/api/posts/:id/rating', requireAuth, async (req: AuthRequest, res: Response) => {
    const me = req.currentUser!;
    const postId = Number(req.params.id);
    const schema = z.object({
      rating: z.number().int().min(1).max(5),
    });
    const parsed = schema.safeParse(req.body);
    if (!Number.isInteger(postId) || postId <= 0 || !parsed.success) {
      return res.status(400).json({ error: 'Rating must be an integer between 1 and 5' });
    }

    try {
      const postRows = await db
        .select()
        .from(posts)
        .where(and(eq(posts.id, postId), eq(posts.isDeleted, false)))
        .limit(1);
      const targetPost = postRows[0];
      if (!targetPost) {
        return res.status(404).json({ error: 'Post not found' });
      }

      if (targetPost.authorId === me.id) {
        return res.status(403).json({ error: 'You cannot rate your own post' });
      }

      if (targetPost.audience !== 'public') {
        const [authorRows, friendIds, blockedIds] = await Promise.all([
          db.select().from(users).where(eq(users.id, targetPost.authorId)).limit(1),
          getFriendIds(me.id),
          getBlockedUserIds(me.id),
        ]);
        const allowed = canViewPost({
          viewerId: me.id,
          authorId: targetPost.authorId,
          audience: targetPost.audience,
          authorPrivacyPosts: authorRows[0]?.privacyPosts || 'friends',
          friendIds,
          blockedIds,
        });
        if (!allowed) {
          return res.status(403).json({ error: 'You do not have access to rate this post' });
        }
      }

      await db
        .insert(postRatings)
        .values({
          postId,
          userId: me.id,
          rating: parsed.data.rating,
          updatedAt: new Date(),
        })
        .onConflictDoUpdate({
          target: [postRatings.postId, postRatings.userId],
          set: {
            rating: parsed.data.rating,
            updatedAt: new Date(),
          },
        });

      const distRows = await db
        .select({
          rating: postRatings.rating,
          count: sql<number>`count(*)::int`,
        })
        .from(postRatings)
        .where(eq(postRatings.postId, postId))
        .groupBy(postRatings.rating);

      const distribution: Record<1 | 2 | 3 | 4 | 5, number> = { 1: 0, 2: 0, 3: 0, 4: 0, 5: 0 };
      let ratingCount = 0;
      let weightedSum = 0;
      for (const row of distRows) {
        const star = Number(row.rating) as 1 | 2 | 3 | 4 | 5;
        const cnt = Number(row.count) || 0;
        if (star >= 1 && star <= 5) {
          distribution[star] = cnt;
          ratingCount += cnt;
          weightedSum += star * cnt;
        }
      }
      const averageRating = ratingCount > 0 ? Math.round((weightedSum / ratingCount) * 100) / 100 : 0;

      const payload = {
        postId,
        actorId: me.id,
        myRating: parsed.data.rating,
        ratingCount,
        averageRating,
      };
      if (targetPost.audience === 'only_me') {
        broadcastToUser(me.id, 'post:rating', payload);
      } else {
        broadcastAll('post:rating', payload);
      }

      return res.json({
        postId,
        myRating: parsed.data.rating,
        ratingCount,
        averageRating,
        distribution,
      });
    } catch {
      return res.status(500).json({ error: 'Failed to submit rating' });
    }
  });

  app.delete('/api/posts/:id/rating', requireAuth, async (req: AuthRequest, res: Response) => {
    const me = req.currentUser!;
    const postId = Number(req.params.id);
    if (!Number.isInteger(postId) || postId <= 0) {
      return res.status(400).json({ error: 'Invalid post ID' });
    }

    try {
      const postRows = await db
        .select()
        .from(posts)
        .where(and(eq(posts.id, postId), eq(posts.isDeleted, false)))
        .limit(1);
      const targetPost = postRows[0];
      if (!targetPost) {
        return res.status(404).json({ error: 'Post not found' });
      }

      await db
        .delete(postRatings)
        .where(and(eq(postRatings.postId, postId), eq(postRatings.userId, me.id)));

      const distRows = await db
        .select({
          rating: postRatings.rating,
          count: sql<number>`count(*)::int`,
        })
        .from(postRatings)
        .where(eq(postRatings.postId, postId))
        .groupBy(postRatings.rating);

      const distribution: Record<1 | 2 | 3 | 4 | 5, number> = { 1: 0, 2: 0, 3: 0, 4: 0, 5: 0 };
      let ratingCount = 0;
      let weightedSum = 0;
      for (const row of distRows) {
        const star = Number(row.rating) as 1 | 2 | 3 | 4 | 5;
        const cnt = Number(row.count) || 0;
        if (star >= 1 && star <= 5) {
          distribution[star] = cnt;
          ratingCount += cnt;
          weightedSum += star * cnt;
        }
      }
      const averageRating = ratingCount > 0 ? Math.round((weightedSum / ratingCount) * 100) / 100 : 0;

      const payload = {
        postId,
        actorId: me.id,
        myRating: null as number | null,
        ratingCount,
        averageRating,
      };
      if (targetPost.audience === 'only_me') {
        broadcastToUser(me.id, 'post:rating', payload);
      } else {
        broadcastAll('post:rating', payload);
      }

      return res.json({
        postId,
        myRating: null,
        ratingCount,
        averageRating,
        distribution,
      });
    } catch {
      return res.status(500).json({ error: 'Failed to remove rating' });
    }
  });

  // ---------------- REPOST TOGGLE ----------------
  app.post('/api/posts/:id/repost', requireAuth, async (req: AuthRequest, res: Response) => {
    const me = req.currentUser!;
    const rawPostId = Number(req.params.id);
    if (!Number.isInteger(rawPostId) || rawPostId <= 0) {
      return res.status(400).json({ error: 'Invalid post ID' });
    }

    try {
      const postRows = await db
        .select()
        .from(posts)
        .where(and(eq(posts.id, rawPostId), eq(posts.isDeleted, false)))
        .limit(1);
      const sourcePost = postRows[0];
      if (!sourcePost) {
        return res.status(404).json({ error: 'Post not found' });
      }

      const originalPostId = sourcePost.sharedPostId || sourcePost.id;
      const originalRows =
        originalPostId === sourcePost.id
          ? [sourcePost]
          : await db
              .select()
              .from(posts)
              .where(and(eq(posts.id, originalPostId), eq(posts.isDeleted, false)))
              .limit(1);
      const originalPost = originalRows[0];
      if (!originalPost) {
        return res.status(404).json({ error: 'Original post not found' });
      }

      if (originalPost.audience !== 'public') {
        const [authorRows, friendIds, blockedIds] = await Promise.all([
          db.select().from(users).where(eq(users.id, originalPost.authorId)).limit(1),
          getFriendIds(me.id),
          getBlockedUserIds(me.id),
        ]);
        const allowed = canViewPost({
          viewerId: me.id,
          authorId: originalPost.authorId,
          audience: originalPost.audience,
          authorPrivacyPosts: authorRows[0]?.privacyPosts || 'friends',
          friendIds,
          blockedIds,
        });
        if (!allowed) {
          return res.status(403).json({ error: 'You do not have access to repost this post' });
        }
      }

      const existing = await db
        .select()
        .from(posts)
        .where(
          and(
            eq(posts.authorId, me.id),
            eq(posts.sharedPostId, originalPost.id),
            eq(posts.isDeleted, false),
            eq(posts.content, '')
          )
        )
        .limit(1);

      if (existing.length > 0) {
        const removed = existing[0];
        await db
          .update(posts)
          .set({ isDeleted: true, updatedAt: new Date() })
          .where(eq(posts.id, removed.id));

        const [countRow] = await db
          .select({ count: sql<number>`count(*)::int` })
          .from(posts)
          .where(
            and(
              eq(posts.sharedPostId, originalPost.id),
              eq(posts.isDeleted, false),
              sql`${posts.moderationStatus} NOT IN ('hidden', 'removed')`
            )
          );
        const repostCount = Number(countRow?.count) || 0;

        broadcastAll('post:deleted', { postId: removed.id });
        broadcastAll('post:repost', {
          postId: originalPost.id,
          actorId: me.id,
          reposted: false,
          repostCount,
        });

        return res.json({
          reposted: false,
          repostCount,
          removedPostId: removed.id,
          originalPostId: originalPost.id,
        });
      }

      if (originalPost.authorId === me.id) {
        return res.status(403).json({ error: 'You cannot repost your own post' });
      }

      const [created] = await db
        .insert(posts)
        .values({
          authorId: me.id,
          sharedPostId: originalPost.id,
          postType: 'shared',
          content: '',
          audience: 'public',
          moderationStatus: 'approved',
          isDeleted: false,
        })
        .returning();

      await createNotification({
        recipientId: originalPost.authorId,
        actorId: me.id,
        type: 'share',
        entityType: 'post',
        entityId: created.id,
        message: `${me.firstName || me.username} reposted your post`,
        dedupeKey: `repost_${me.id}_${originalPost.id}`,
      });

      const [countRow] = await db
        .select({ count: sql<number>`count(*)::int` })
        .from(posts)
        .where(
          and(
            eq(posts.sharedPostId, originalPost.id),
            eq(posts.isDeleted, false),
            sql`${posts.moderationStatus} NOT IN ('hidden', 'removed')`
          )
        );
      const repostCount = Number(countRow?.count) || 0;

      const [hydrated] = await hydratePosts([created], me.id);
      if (hydrated) {
        broadcastAll('post:created', {
          post: { ...hydrated, myReaction: null, myRating: null, isReposted: false, isSaved: false },
        });
      }
      broadcastAll('post:repost', {
        postId: originalPost.id,
        actorId: me.id,
        reposted: true,
        repostCount,
      });

      return res.status(201).json({
        reposted: true,
        repostCount,
        originalPostId: originalPost.id,
        post: hydrated,
      });
    } catch {
      return res.status(500).json({ error: 'Failed to toggle repost' });
    }
  });

  // ---------------- REACTIONS, SAVE, HIDE ----------------
  app.post('/api/posts/:id/react', requireAuth, async (req: AuthRequest, res: Response) => {
    const me = req.currentUser!;
    const postId = Number(req.params.id);
    const schema = z.object({
      type: z.enum(['like', 'love', 'care', 'haha', 'wow', 'sad', 'angry']),
    });
    const parsed = schema.safeParse(req.body);
    if (!Number.isInteger(postId) || !parsed.success) {
      return res.status(400).json({ error: 'Invalid reaction' });
    }

    try {
      const postRows = await db.select().from(posts).where(eq(posts.id, postId)).limit(1);
      const post = postRows[0];
      if (!post || post.isDeleted) return res.status(404).json({ error: 'Post not found' });

      const existing = await db
        .select()
        .from(postReactions)
        .where(and(eq(postReactions.postId, postId), eq(postReactions.userId, me.id)))
        .limit(1);

      let myReaction: string | null = parsed.data.type;
      if (existing.length > 0 && existing[0].type === parsed.data.type) {
        await db.delete(postReactions).where(eq(postReactions.id, existing[0].id));
        myReaction = null;
      } else if (existing.length > 0) {
        await db
          .update(postReactions)
          .set({ type: parsed.data.type })
          .where(eq(postReactions.id, existing[0].id));
      } else {
        await db.insert(postReactions).values({
          postId,
          userId: me.id,
          type: parsed.data.type,
        });
        await createNotification({
          recipientId: post.authorId,
          actorId: me.id,
          type: 'reaction',
          entityType: 'post',
          entityId: post.id,
          message: `${me.firstName || me.username} reacted (${parsed.data.type}) to your post`,
          dedupeKey: `react_${me.id}_post_${post.id}`,
        });
      }

      const allReactions = await db
        .select()
        .from(postReactions)
        .where(eq(postReactions.postId, postId));
      const reactionCounts: Record<string, number> = {};
      for (const r of allReactions) {
        reactionCounts[r.type] = (reactionCounts[r.type] || 0) + 1;
      }

      const reactionPayload = {
        postId,
        actorId: me.id,
        myReaction,
        reactionCounts,
        totalReactions: allReactions.length,
      };
      if (post.audience === 'only_me') {
        broadcastToUser(me.id, 'post:reaction', reactionPayload);
      } else {
        broadcastAll('post:reaction', reactionPayload);
      }

      return res.json({
        myReaction,
        reactionCounts,
        totalReactions: allReactions.length,
      });
    } catch {
      return res.status(500).json({ error: 'Failed to react to post' });
    }
  });

  app.post('/api/posts/:id/save', requireAuth, async (req: AuthRequest, res: Response) => {
    const me = req.currentUser!;
    const postId = Number(req.params.id);
    if (!Number.isInteger(postId)) return res.status(400).json({ error: 'Invalid post ID' });
    try {
      const existing = await db
        .select()
        .from(savedPosts)
        .where(and(eq(savedPosts.postId, postId), eq(savedPosts.userId, me.id)))
        .limit(1);
      if (existing.length > 0) {
        await db.delete(savedPosts).where(eq(savedPosts.id, existing[0].id));
        return res.json({ isSaved: false });
      }
      await db.insert(savedPosts).values({ postId, userId: me.id });
      return res.json({ isSaved: true });
    } catch {
      return res.status(500).json({ error: 'Failed to toggle save' });
    }
  });

  app.post('/api/posts/:id/hide', requireAuth, async (req: AuthRequest, res: Response) => {
    const me = req.currentUser!;
    const postId = Number(req.params.id);
    if (!Number.isInteger(postId)) return res.status(400).json({ error: 'Invalid post ID' });
    try {
      await db
        .insert(hiddenPosts)
        .values({ postId, userId: me.id })
        .onConflictDoNothing();
      return res.json({ hidden: true });
    } catch {
      return res.status(500).json({ error: 'Failed to hide post' });
    }
  });

  // ---------------- COMMENTS ----------------
  app.get('/api/posts/:id/comments', optionalAuth, async (req: AuthRequest, res: Response) => {
    const postId = Number(req.params.id);
    const viewer = req.currentUser || null;
    if (!Number.isInteger(postId)) return res.status(400).json({ error: 'Invalid post ID' });

    try {
      const postRows = await db
        .select()
        .from(posts)
        .where(and(eq(posts.id, postId), eq(posts.isDeleted, false)))
        .limit(1);
      const targetPost = postRows[0];
      if (!targetPost) return res.status(404).json({ error: 'Post not found' });

      const [postAuthorRows, friendIds, blockedIds] = await Promise.all([
        db.select().from(users).where(eq(users.id, targetPost.authorId)).limit(1),
        viewer ? getFriendIds(viewer.id) : Promise.resolve(new Set<number>()),
        viewer ? getBlockedUserIds(viewer.id) : Promise.resolve(new Set<number>()),
      ]);
      const postAuthor = postAuthorRows[0];
      if (
        !postAuthor ||
        postAuthor.status !== 'active' ||
        targetPost.moderationStatus === 'hidden' ||
        targetPost.moderationStatus === 'removed' ||
        !canViewPost({
          viewerId: viewer?.id ?? null,
          authorId: targetPost.authorId,
          audience: targetPost.audience,
          authorPrivacyPosts: postAuthor.privacyPosts,
          friendIds,
          blockedIds,
        })
      ) {
        return res.status(403).json({ error: 'You do not have access to this post' });
      }

      const rows = await db
        .select()
        .from(comments)
        .where(
          and(
            eq(comments.postId, postId),
            eq(comments.isDeleted, false),
            sql`${comments.moderationStatus} NOT IN ('hidden', 'removed')`
          )
        )
        .orderBy(comments.createdAt);

      if (rows.length === 0) return res.json({ comments: [] });

      const authorIds = Array.from(new Set(rows.map((c) => c.authorId)));
      const commentIds = rows.map((c) => c.id);
      const onlineSet = getOnlineUserIds();

      const [authorRows, reactionRows] = await Promise.all([
        db.select().from(users).where(inArray(users.id, authorIds)),
        db.select().from(commentReactions).where(inArray(commentReactions.commentId, commentIds)),
      ]);

      const authorMap = new Map(authorRows.map((u) => [u.id, sanitizeUserPublic(u, onlineSet)]));
      const reactCountMap = new Map<number, number>();
      const myReactSet = new Set<number>();
      for (const r of reactionRows) {
        reactCountMap.set(r.commentId, (reactCountMap.get(r.commentId) || 0) + 1);
        if (viewer && r.userId === viewer.id) myReactSet.add(r.commentId);
      }

      return res.json({
        comments: rows.map((c) => ({
          id: c.id,
          postId: c.postId,
          parentId: c.parentId,
          content: c.content,
          mediaUrl: c.mediaUrl || '',
          mediaType: c.mediaType || '',
          createdAt: c.createdAt.toISOString(),
          updatedAt: c.updatedAt.toISOString(),
          author: authorMap.get(c.authorId),
          reactionCount: reactCountMap.get(c.id) || 0,
          myReaction: myReactSet.has(c.id),
        })),
      });
    } catch {
      return res.status(500).json({ error: 'Failed to load comments' });
    }
  });

  app.post('/api/posts/:id/comments', requireAuth, async (req: AuthRequest, res: Response) => {
    const me = req.currentUser!;
    const postId = Number(req.params.id);
    const schema = z.object({
      content: z.string().max(2000).optional().default(''),
      mediaUrl: z.string().max(2048).optional().default(''),
      mediaType: z.enum(['', 'photo', 'sticker', 'gif']).optional().default(''),
      parentId: z.number().int().positive().nullable().optional(),
    });
    const parsed = schema.safeParse(req.body);
    if (!Number.isInteger(postId) || !parsed.success) {
      return res.status(400).json({ error: 'Invalid comment' });
    }
    const cleanContent = parsed.data.content.trim();
    const cleanMediaUrl = parsed.data.mediaUrl.trim();
    const cleanMediaType = cleanMediaUrl ? parsed.data.mediaType || 'photo' : '';
    if (!cleanContent && !cleanMediaUrl) {
      return res.status(400).json({ error: 'Comment cannot be empty' });
    }
    if (cleanMediaUrl && !isSafeMediaOrHttpUrl(cleanMediaUrl)) {
      return res.status(400).json({ error: 'Invalid comment attachment URL' });
    }

    try {
      const postRows = await db.select().from(posts).where(eq(posts.id, postId)).limit(1);
      const post = postRows[0];
      if (!post || post.isDeleted) return res.status(404).json({ error: 'Post not found' });

      const [authorRows, friendIds, blockedIds] = await Promise.all([
        db.select().from(users).where(eq(users.id, post.authorId)).limit(1),
        getFriendIds(me.id),
        getBlockedUserIds(me.id),
      ]);
      const postAuthor = authorRows[0];
      if (!postAuthor || !canCommentOnAuthorPost(me.id, postAuthor, friendIds, blockedIds)) {
        return res.status(403).json({ error: 'Author privacy restricts commenting on this post' });
      }

      const commentEval = cleanContent
        ? await evaluateContentFilters({
            targetType: 'comment',
            content: cleanContent,
            authorId: me.id,
          })
        : {
            decision: 'allow' as const,
            moderationStatus: 'approved' as const,
            reason: '',
            matchedRules: [],
          };

      if (commentEval.decision === 'block_upload') {
        broadcastToAdmins('admin:filter_triggered', {
          targetType: 'comment',
          targetId: 0,
          decision: 'block_upload',
          reason: commentEval.reason,
          severity: commentEval.matchedRules[0]?.severity || 'high',
        });
        return res.status(403).json({
          error: `Comment blocked by automated moderation: ${commentEval.reason}`,
        });
      }

      const [created] = await db
        .insert(comments)
        .values({
          postId,
          authorId: me.id,
          parentId: parsed.data.parentId ?? null,
          content: cleanContent,
          mediaUrl: cleanMediaUrl,
          mediaType: cleanMediaType,
          moderationStatus: commentEval.moderationStatus,
          moderationReason: commentEval.reason,
          isDeleted: commentEval.decision === 'auto_delete',
        })
        .returning();

      if (commentEval.matchedRules.length > 0) {
        await recordModerationHits({
          targetType: 'comment',
          targetId: created.id,
          authorId: me.id,
          evaluation: commentEval,
        });
      }

      broadcastToAdmins('admin:comment_created', {
        id: created.id,
        postId,
        authorId: me.id,
        moderationStatus: commentEval.moderationStatus,
      });

      await createNotification({
        recipientId: post.authorId,
        actorId: me.id,
        type: 'comment',
        entityType: 'post',
        entityId: post.id,
        message: `${me.firstName || me.username} commented on your post`,
        dedupeKey: `comment_${created.id}`,
      });

      let parentAuthorId: number | null = null;
      if (parsed.data.parentId) {
        const parentRows = await db
          .select()
          .from(comments)
          .where(eq(comments.id, parsed.data.parentId))
          .limit(1);
        if (parentRows[0]) {
          parentAuthorId = parentRows[0].authorId;
        }
        if (parentRows[0] && parentRows[0].authorId !== post.authorId) {
          await createNotification({
            recipientId: parentRows[0].authorId,
            actorId: me.id,
            type: 'comment_reply',
            entityType: 'post',
            entityId: post.id,
            message: `${me.firstName || me.username} replied to your comment`,
            dedupeKey: `reply_${created.id}`,
          });
        }
      }

      if (
        post.audience !== 'only_me' &&
        !created.isDeleted &&
        created.moderationStatus !== 'hidden' &&
        created.moderationStatus !== 'removed'
      ) {
        await notifyMentionedUsers({
          text: cleanContent,
          actorId: me.id,
          actorName: me.firstName || me.username,
          postId: post.id,
          dedupePrefix: `mention_comment_${created.id}`,
          sourceLabel: 'comment',
          excludeUserIds: [post.authorId, ...(parentAuthorId ? [parentAuthorId] : [])],
        });
      }

      const commentPayload = {
        id: created.id,
        postId: created.postId,
        parentId: created.parentId,
        content: created.content,
        mediaUrl: created.mediaUrl || '',
        mediaType: created.mediaType || '',
        createdAt: created.createdAt.toISOString(),
        updatedAt: created.updatedAt.toISOString(),
        author: sanitizeUserPublic(me, getOnlineUserIds()),
        reactionCount: 0,
        myReaction: false,
      };

      const [countRow] = await db
        .select({ count: sql<number>`count(*)::int` })
        .from(comments)
        .where(and(eq(comments.postId, postId), eq(comments.isDeleted, false)));
      const commentCount = countRow?.count ?? 0;

      if (
        !created.isDeleted &&
        created.moderationStatus !== 'hidden' &&
        created.moderationStatus !== 'removed'
      ) {
        if (post.audience === 'only_me') {
          broadcastToUser(me.id, 'comment:created', {
            postId,
            commentCount,
            comment: commentPayload,
          });
          broadcastToUser(me.id, 'post:comment_count', { postId, commentCount });
        } else {
          broadcastAll('comment:created', {
            postId,
            commentCount,
            comment: commentPayload,
          });
          broadcastAll('post:comment_count', { postId, commentCount });
        }
      }

      return res.status(201).json({
        comment: commentPayload,
      });
    } catch {
      return res.status(500).json({ error: 'Failed to create comment' });
    }
  });

  app.patch('/api/comments/:id', requireAuth, async (req: AuthRequest, res: Response) => {
    const me = req.currentUser!;
    const commentId = Number(req.params.id);
    const content = String(req.body?.content || '').trim();
    if (!Number.isInteger(commentId) || !content || content.length > 2000) {
      return res.status(400).json({ error: 'Comment must be between 1 and 2000 characters' });
    }
    try {
      const existing = await db.select().from(comments).where(eq(comments.id, commentId)).limit(1);
      if (!existing[0] || existing[0].isDeleted) {
        return res.status(404).json({ error: 'Comment not found' });
      }
      if (existing[0].authorId !== me.id) {
        return res.status(403).json({ error: 'Only author can edit comment' });
      }
      const filterEval = await evaluateContentFilters({
        targetType: 'comment',
        content,
        authorId: me.id,
      });
      if (filterEval.decision === 'block_upload') {
        return res.status(400).json({ error: `Edit blocked by content policy: ${filterEval.reason}` });
      }
      const [updated] = await db
        .update(comments)
        .set({
          content,
          ...(filterEval.decision !== 'allow'
            ? {
                moderationStatus: filterEval.moderationStatus,
                moderationReason: filterEval.reason,
                isDeleted: filterEval.decision === 'auto_delete',
              }
            : {}),
          updatedAt: new Date(),
        })
        .where(eq(comments.id, commentId))
        .returning();
      if (filterEval.decision !== 'allow') {
        await recordModerationHits({
          targetType: 'comment',
          targetId: commentId,
          authorId: me.id,
          evaluation: filterEval,
        });
      }
      broadcastAll('comment:updated', {
        postId: existing[0].postId,
        commentId,
        content: updated.content,
        updatedAt: updated.updatedAt.toISOString(),
      });
      return res.json({ comment: updated });
    } catch {
      return res.status(500).json({ error: 'Failed to update comment' });
    }
  });

  app.delete('/api/comments/:id', requireAuth, async (req: AuthRequest, res: Response) => {
    const me = req.currentUser!;
    const commentId = Number(req.params.id);
    if (!Number.isInteger(commentId)) return res.status(400).json({ error: 'Invalid comment ID' });
    try {
      const existing = await db.select().from(comments).where(eq(comments.id, commentId)).limit(1);
      if (!existing[0] || existing[0].isDeleted) {
        return res.status(404).json({ error: 'Comment not found' });
      }
      if (existing[0].authorId !== me.id && me.role !== 'admin' && me.role !== 'super_admin' && me.role !== 'moderator') {
        return res.status(403).json({ error: 'Not authorized to delete comment' });
      }
      await db.update(comments).set({ isDeleted: true }).where(eq(comments.id, commentId));
      const [countRow] = await db
        .select({ count: sql<number>`count(*)::int` })
        .from(comments)
        .where(and(eq(comments.postId, existing[0].postId), eq(comments.isDeleted, false)));
      const commentCount = countRow?.count ?? 0;
      broadcastAll('comment:deleted', {
        postId: existing[0].postId,
        commentId,
        commentCount,
      });
      broadcastAll('post:comment_count', {
        postId: existing[0].postId,
        commentCount,
      });
      return res.json({ success: true });
    } catch {
      return res.status(500).json({ error: 'Failed to delete comment' });
    }
  });

  app.post('/api/comments/:id/react', requireAuth, async (req: AuthRequest, res: Response) => {
    const me = req.currentUser!;
    const commentId = Number(req.params.id);
    if (!Number.isInteger(commentId)) return res.status(400).json({ error: 'Invalid comment ID' });
    try {
      const targetCommentRows = await db
        .select({ postId: comments.postId, isDeleted: comments.isDeleted })
        .from(comments)
        .where(eq(comments.id, commentId))
        .limit(1);
      if (!targetCommentRows[0] || targetCommentRows[0].isDeleted) {
        return res.status(404).json({ error: 'Comment not found' });
      }

      const existing = await db
        .select()
        .from(commentReactions)
        .where(and(eq(commentReactions.commentId, commentId), eq(commentReactions.userId, me.id)))
        .limit(1);
      if (existing.length > 0) {
        await db.delete(commentReactions).where(eq(commentReactions.id, existing[0].id));
      } else {
        await db.insert(commentReactions).values({ commentId, userId: me.id, type: 'like' });
      }
      const all = await db
        .select()
        .from(commentReactions)
        .where(eq(commentReactions.commentId, commentId));
      const reactionCount = all.length;
      const myReaction = existing.length === 0;
      broadcastAll('comment:reaction', {
        postId: targetCommentRows[0].postId,
        commentId,
        actorId: me.id,
        reactionCount,
        myReaction,
      });
      return res.json({
        reactionCount,
        myReaction,
      });
    } catch {
      return res.status(500).json({ error: 'Failed to react to comment' });
    }
  });

  app.get('/api/drafts', requireAuth, async (req: AuthRequest, res: Response) => {
    const me = req.currentUser!;
    const mode =
      req.query.mode === 'video' || req.query.mode === 'reel' ? String(req.query.mode) : 'post';
    try {
      const rows = await db
        .select()
        .from(postDrafts)
        .where(and(eq(postDrafts.userId, me.id), eq(postDrafts.mode, mode)))
        .limit(1);
      return res.json({ draft: rows[0] || null });
    } catch {
      return res.status(500).json({ error: 'Failed to load draft' });
    }
  });

  app.put('/api/drafts', requireAuth, async (req: AuthRequest, res: Response) => {
    const me = req.currentUser!;
    const schema = z.object({
      mode: z.enum(['post', 'video', 'reel']).default('post'),
      title: z.string().max(300).default(''),
      content: z.string().max(10_000).default(''),
      audience: z.string().max(30).default('friends'),
      location: z.string().max(200).default(''),
      feeling: z.string().max(120).default(''),
      linkUrl: z.string().max(1000).default(''),
      mediaJson: z.string().max(50_000).default('[]'),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: 'Invalid draft payload' });
    }
    try {
      const [saved] = await db
        .insert(postDrafts)
        .values({
          userId: me.id,
          ...parsed.data,
          updatedAt: new Date(),
        })
        .onConflictDoUpdate({
          target: [postDrafts.userId, postDrafts.mode],
          set: {
            title: parsed.data.title,
            content: parsed.data.content,
            audience: parsed.data.audience,
            location: parsed.data.location,
            feeling: parsed.data.feeling,
            linkUrl: parsed.data.linkUrl,
            mediaJson: parsed.data.mediaJson,
            updatedAt: new Date(),
          },
        })
        .returning();
      return res.json({ draft: saved });
    } catch {
      return res.status(500).json({ error: 'Failed to save draft' });
    }
  });

  app.delete('/api/drafts', requireAuth, async (req: AuthRequest, res: Response) => {
    const me = req.currentUser!;
    const mode =
      req.query.mode === 'video' || req.query.mode === 'reel' ? String(req.query.mode) : 'post';
    try {
      await db
        .delete(postDrafts)
        .where(and(eq(postDrafts.userId, me.id), eq(postDrafts.mode, mode)));
      return res.json({ success: true });
    } catch {
      return res.status(500).json({ error: 'Failed to clear draft' });
    }
  });
}
