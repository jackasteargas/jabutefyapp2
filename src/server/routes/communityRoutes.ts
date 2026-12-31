import type { Express, Response } from 'express';
import { and, desc, eq, ilike, inArray, or, sql } from 'drizzle-orm';
import { z } from 'zod';
import { db } from '../../db/index.ts';
import {
  conversationMembers,
  conversations,
  eventInvitations,
  events,
  marketplaceListings,
  messageReactions,
  messageReads,
  messages,
  notifications,
  posts,
  recentSearches,
  users,
} from '../../db/schema.ts';
import { optionalAuth, requireAuth, type AuthRequest } from '../auth.ts';
import {
  canViewPost,
  getBlockedUserIds,
  getFriendIds,
  sanitizeUserPublic,
} from '../privacy.ts';
import { createNotification, hydratePosts, isSafeMediaOrHttpUrl } from '../helpers.ts';
import { broadcastAll, broadcastToUsers, getOnlineUserIds } from '../ws.ts';

export function registerCommunityRoutes(app: Express) {
  // ---------------- MESSAGING ----------------
  app.get('/api/conversations', requireAuth, async (req: AuthRequest, res: Response) => {
    const me = req.currentUser!;
    try {
      const myMemberships = await db
        .select()
        .from(conversationMembers)
        .where(eq(conversationMembers.userId, me.id));

      if (myMemberships.length === 0) return res.json({ conversations: [] });

      const convIds = myMemberships.map((m) => m.conversationId);
      const [convRows, allMembers, readRows, msgRows] = await Promise.all([
        db
          .select()
          .from(conversations)
          .where(inArray(conversations.id, convIds))
          .orderBy(desc(conversations.updatedAt)),
        db
          .select()
          .from(conversationMembers)
          .where(inArray(conversationMembers.conversationId, convIds)),
        db
          .select()
          .from(messageReads)
          .where(
            and(inArray(messageReads.conversationId, convIds), eq(messageReads.userId, me.id))
          ),
        db
          .select()
          .from(messages)
          .where(and(inArray(messages.conversationId, convIds), eq(messages.isDeleted, false)))
          .orderBy(desc(messages.createdAt)),
      ]);

      const memberUserIds = Array.from(new Set(allMembers.map((m) => m.userId)));
      const memberUsers =
        memberUserIds.length > 0
          ? await db.select().from(users).where(inArray(users.id, memberUserIds))
          : [];
      const onlineSet = getOnlineUserIds();
      const userMap = new Map(memberUsers.map((u) => [u.id, sanitizeUserPublic(u, onlineSet)]));
      const readMap = new Map(readRows.map((r) => [r.conversationId, r.lastReadMessageId]));

      const result = convRows.map((c) => {
        const members = allMembers
          .filter((m) => m.conversationId === c.id)
          .map((m) => userMap.get(m.userId))
          .filter(Boolean);
        const convMsgs = msgRows.filter((m) => m.conversationId === c.id);
        const lastMessage = convMsgs[0] || null;
        const lastReadId = readMap.get(c.id) || 0;
        const unreadCount = convMsgs.filter(
          (m) => m.id > lastReadId && m.senderId !== me.id
        ).length;

        return {
          id: c.id,
          isGroup: c.isGroup,
          title: c.title,
          members,
          lastMessage: lastMessage
            ? {
                id: lastMessage.id,
                senderId: lastMessage.senderId,
                body: lastMessage.body,
                attachmentName: lastMessage.attachmentName,
                createdAt: lastMessage.createdAt.toISOString(),
              }
            : null,
          unreadCount,
          updatedAt: c.updatedAt.toISOString(),
        };
      });

      return res.json({ conversations: result });
    } catch (err) {
      console.error('Load conversations failed:', err);
      return res.status(500).json({ error: 'Failed to load conversations' });
    }
  });

  app.post('/api/conversations', requireAuth, async (req: AuthRequest, res: Response) => {
    const me = req.currentUser!;
    const schema = z.object({
      participantIds: z.array(z.number().int().positive()).min(1).max(30),
      isGroup: z.boolean().optional().default(false),
      title: z.string().max(100).optional().default(''),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: 'Invalid conversation payload' });

    const uniqueIds = Array.from(new Set([me.id, ...parsed.data.participantIds]));
    if (uniqueIds.length < 2) {
      return res.status(400).json({ error: 'At least one other participant is required' });
    }

    try {
      const blockedIds = await getBlockedUserIds(me.id);
      if (uniqueIds.some((id) => id !== me.id && blockedIds.has(id))) {
        return res.status(403).json({ error: 'Cannot message blocked users' });
      }

      const isGroup = parsed.data.isGroup || uniqueIds.length > 2;
      if (!isGroup && uniqueIds.length === 2) {
        const otherId = uniqueIds.find((id) => id !== me.id)!;
        const myConvs = await db
          .select()
          .from(conversationMembers)
          .where(eq(conversationMembers.userId, me.id));
        if (myConvs.length > 0) {
          const myConvIds = myConvs.map((c) => c.conversationId);
          const candidateConvs = await db
            .select()
            .from(conversations)
            .where(and(inArray(conversations.id, myConvIds), eq(conversations.isGroup, false)));
          if (candidateConvs.length > 0) {
            const candidateIds = candidateConvs.map((c) => c.id);
            const otherMembers = await db
              .select()
              .from(conversationMembers)
              .where(
                and(
                  inArray(conversationMembers.conversationId, candidateIds),
                  eq(conversationMembers.userId, otherId)
                )
              );
            if (otherMembers[0]) {
              return res.json({ conversationId: otherMembers[0].conversationId });
            }
          }
        }
      }

      const [created] = await db
        .insert(conversations)
        .values({
          isGroup,
          title: parsed.data.title.trim(),
          createdById: me.id,
        })
        .returning();

      await db.insert(conversationMembers).values(
        uniqueIds.map((uid) => ({
          conversationId: created.id,
          userId: uid,
          role: uid === me.id ? 'admin' : 'member',
        }))
      );

      return res.status(201).json({ conversationId: created.id });
    } catch (err) {
      console.error('Create conversation failed:', err);
      return res.status(500).json({ error: 'Failed to start conversation' });
    }
  });

  app.get('/api/conversations/:id/messages', requireAuth, async (req: AuthRequest, res: Response) => {
    const me = req.currentUser!;
    const convId = Number(req.params.id);
    const q = String(req.query.q || '').trim().toLowerCase();
    if (!Number.isInteger(convId)) return res.status(400).json({ error: 'Invalid conversation ID' });

    try {
      const membership = await db
        .select()
        .from(conversationMembers)
        .where(
          and(eq(conversationMembers.conversationId, convId), eq(conversationMembers.userId, me.id))
        )
        .limit(1);
      if (membership.length === 0) return res.status(403).json({ error: 'Not a conversation member' });

      const [msgRows, readRows, allMembers] = await Promise.all([
        db
          .select()
          .from(messages)
          .where(and(eq(messages.conversationId, convId), eq(messages.isDeleted, false)))
          .orderBy(messages.createdAt)
          .limit(200),
        db.select().from(messageReads).where(eq(messageReads.conversationId, convId)),
        db.select().from(conversationMembers).where(eq(conversationMembers.conversationId, convId)),
      ]);

      const msgIds = msgRows.map((m) => m.id);
      const reactionRows =
        msgIds.length > 0
          ? await db
              .select()
              .from(messageReactions)
              .where(inArray(messageReactions.messageId, msgIds))
          : [];

      const reactionMap = new Map<
        number,
        Array<{ emoji: string; count: number; reactedByMe: boolean }>
      >();
      const groupedByMsg = new Map<number, Map<string, { count: number; reactedByMe: boolean }>>();
      for (const r of reactionRows) {
        if (!groupedByMsg.has(r.messageId)) groupedByMsg.set(r.messageId, new Map());
        const mMap = groupedByMsg.get(r.messageId)!;
        const curr = mMap.get(r.emoji) || { count: 0, reactedByMe: false };
        curr.count += 1;
        if (r.userId === me.id) curr.reactedByMe = true;
        mMap.set(r.emoji, curr);
      }
      groupedByMsg.forEach((mMap, messageId) => {
        reactionMap.set(
          messageId,
          Array.from(mMap.entries()).map(([emoji, meta]) => ({
            emoji,
            count: meta.count,
            reactedByMe: meta.reactedByMe,
          }))
        );
      });

      const senderIds = Array.from(new Set(allMembers.map((m) => m.userId)));
      const senderUsers =
        senderIds.length > 0 ? await db.select().from(users).where(inArray(users.id, senderIds)) : [];
      const onlineSet = getOnlineUserIds();
      const userMap = new Map(senderUsers.map((u) => [u.id, sanitizeUserPublic(u, onlineSet)]));

      const filtered = q
        ? msgRows.filter((m) => m.body.toLowerCase().includes(q))
        : msgRows;

      return res.json({
        messages: filtered.map((m) => ({
          id: m.id,
          conversationId: m.conversationId,
          senderId: m.senderId,
          sender: userMap.get(m.senderId),
          body: m.body,
          attachmentUrl: m.attachmentUrl,
          attachmentName: m.attachmentName,
          attachmentType: m.attachmentType,
          reactions: reactionMap.get(m.id) || [],
          createdAt: m.createdAt.toISOString(),
        })),
        readReceipts: readRows.map((r) => ({
          userId: r.userId,
          lastReadMessageId: r.lastReadMessageId,
        })),
      });
    } catch {
      return res.status(500).json({ error: 'Failed to load messages' });
    }
  });

  app.post('/api/conversations/:id/messages', requireAuth, async (req: AuthRequest, res: Response) => {
    const me = req.currentUser!;
    const convId = Number(req.params.id);
    const schema = z.object({
      body: z.string().max(4000).optional().default(''),
      attachmentUrl: z
        .string()
        .max(500)
        .refine(isSafeMediaOrHttpUrl, 'Invalid attachment URL')
        .optional()
        .default(''),
      attachmentName: z.string().max(200).optional().default(''),
      attachmentType: z.string().max(100).optional().default(''),
    });
    const parsed = schema.safeParse(req.body);
    if (!Number.isInteger(convId) || !parsed.success) {
      return res.status(400).json({ error: 'Invalid message payload' });
    }
    if (!parsed.data.body.trim() && !parsed.data.attachmentUrl) {
      return res.status(400).json({ error: 'Message text or attachment required' });
    }

    try {
      const members = await db
        .select()
        .from(conversationMembers)
        .where(eq(conversationMembers.conversationId, convId));
      if (!members.some((m) => m.userId === me.id)) {
        return res.status(403).json({ error: 'Not a conversation member' });
      }
      const blockedIds = await getBlockedUserIds(me.id);
      if (members.some((m) => m.userId !== me.id && blockedIds.has(m.userId))) {
        return res.status(403).json({ error: 'Cannot send messages in a conversation with a blocked user' });
      }

      const [created] = await db
        .insert(messages)
        .values({
          conversationId: convId,
          senderId: me.id,
          body: parsed.data.body.trim(),
          attachmentUrl: parsed.data.attachmentUrl,
          attachmentName: parsed.data.attachmentName,
          attachmentType: parsed.data.attachmentType,
        })
        .returning();

      await db
        .update(conversations)
        .set({ updatedAt: new Date() })
        .where(eq(conversations.id, convId));

      await db
        .insert(messageReads)
        .values({
          conversationId: convId,
          userId: me.id,
          lastReadMessageId: created.id,
          updatedAt: new Date(),
        })
        .onConflictDoUpdate({
          target: [messageReads.conversationId, messageReads.userId],
          set: { lastReadMessageId: created.id, updatedAt: new Date() },
        });

      const payload = {
        id: created.id,
        conversationId: created.conversationId,
        senderId: created.senderId,
        sender: sanitizeUserPublic(me, getOnlineUserIds()),
        body: created.body,
        attachmentUrl: created.attachmentUrl,
        attachmentName: created.attachmentName,
        attachmentType: created.attachmentType,
        reactions: [],
        createdAt: created.createdAt.toISOString(),
      };

      const memberIds = members.map((m) => m.userId);
      broadcastToUsers(memberIds, 'message:new', payload);

      for (const uid of memberIds) {
        if (uid !== me.id) {
          await createNotification({
            recipientId: uid,
            actorId: me.id,
            type: 'message',
            entityType: 'conversation',
            entityId: convId,
            message: `${me.firstName || me.username} sent you a message`,
            dedupeKey: `msg_${created.id}_${uid}`,
          });
        }
      }

      return res.status(201).json({ message: payload });
    } catch {
      return res.status(500).json({ error: 'Failed to send message' });
    }
  });

  app.post('/api/conversations/:id/read', requireAuth, async (req: AuthRequest, res: Response) => {
    const me = req.currentUser!;
    const convId = Number(req.params.id);
    const lastReadMessageId = Number(req.body?.lastReadMessageId || 0);
    if (!Number.isInteger(convId)) return res.status(400).json({ error: 'Invalid conversation ID' });
    try {
      const members = await db
        .select()
        .from(conversationMembers)
        .where(eq(conversationMembers.conversationId, convId));
      if (!members.some((m) => m.userId === me.id)) {
        return res.status(403).json({ error: 'Not a member' });
      }
      await db
        .insert(messageReads)
        .values({
          conversationId: convId,
          userId: me.id,
          lastReadMessageId,
          updatedAt: new Date(),
        })
        .onConflictDoUpdate({
          target: [messageReads.conversationId, messageReads.userId],
          set: { lastReadMessageId, updatedAt: new Date() },
        });
      broadcastToUsers(
        members.map((m) => m.userId),
        'message:read',
        { conversationId: convId, userId: me.id, lastReadMessageId }
      );
      return res.json({ success: true });
    } catch {
      return res.status(500).json({ error: 'Failed to update read receipt' });
    }
  });

  app.delete('/api/messages/:id', requireAuth, async (req: AuthRequest, res: Response) => {
    const me = req.currentUser!;
    const msgId = Number(req.params.id);
    if (!Number.isInteger(msgId)) return res.status(400).json({ error: 'Invalid message ID' });
    try {
      const existing = await db.select().from(messages).where(eq(messages.id, msgId)).limit(1);
      if (!existing[0]) return res.status(404).json({ error: 'Message not found' });
      if (existing[0].senderId !== me.id) {
        return res.status(403).json({ error: 'Only sender can delete message' });
      }
      await db.update(messages).set({ isDeleted: true }).where(eq(messages.id, msgId));
      return res.json({ success: true });
    } catch {
      return res.status(500).json({ error: 'Failed to delete message' });
    }
  });

  app.post('/api/messages/:id/react', requireAuth, async (req: AuthRequest, res: Response) => {
    const me = req.currentUser!;
    const msgId = Number(req.params.id);
    const schema = z.object({
      emoji: z.enum(['❤️', '😆', '😮', '😢', '😡', '👍']),
    });
    const parsed = schema.safeParse(req.body);
    if (!Number.isInteger(msgId) || !parsed.success) {
      return res.status(400).json({ error: 'Invalid message reaction' });
    }

    try {
      const msgRows = await db.select().from(messages).where(eq(messages.id, msgId)).limit(1);
      const msg = msgRows[0];
      if (!msg || msg.isDeleted) {
        return res.status(404).json({ error: 'Message not found' });
      }

      const members = await db
        .select()
        .from(conversationMembers)
        .where(eq(conversationMembers.conversationId, msg.conversationId));
      if (!members.some((m) => m.userId === me.id)) {
        return res.status(403).json({ error: 'Not a conversation member' });
      }

      const existing = await db
        .select()
        .from(messageReactions)
        .where(and(eq(messageReactions.messageId, msgId), eq(messageReactions.userId, me.id)))
        .limit(1);

      let myEmoji: string | null = parsed.data.emoji;
      if (existing[0] && existing[0].emoji === parsed.data.emoji) {
        await db.delete(messageReactions).where(eq(messageReactions.id, existing[0].id));
        myEmoji = null;
      } else if (existing[0]) {
        await db
          .update(messageReactions)
          .set({ emoji: parsed.data.emoji })
          .where(eq(messageReactions.id, existing[0].id));
      } else {
        await db.insert(messageReactions).values({
          messageId: msgId,
          userId: me.id,
          emoji: parsed.data.emoji,
        });
      }

      const allReactions = await db
        .select()
        .from(messageReactions)
        .where(eq(messageReactions.messageId, msgId));

      const grouped = new Map<string, number>();
      for (const r of allReactions) {
        grouped.set(r.emoji, (grouped.get(r.emoji) || 0) + 1);
      }

      const summary = Array.from(grouped.entries()).map(([emoji, count]) => ({ emoji, count }));
      const senderProfile = sanitizeUserPublic(me, getOnlineUserIds());
      const memberIds = members.map((m) => m.userId);

      broadcastToUsers(memberIds, 'message:reaction', {
        conversationId: msg.conversationId,
        messageId: msgId,
        actorId: me.id,
        actorName: senderProfile.fullName,
        actorAvatar: senderProfile.avatarUrl,
        messageSenderId: msg.senderId,
        emoji: myEmoji,
        reactions: summary,
      });

      return res.json({ myEmoji, reactions: summary });
    } catch {
      return res.status(500).json({ error: 'Failed to react to message' });
    }
  });

  // ---------------- MARKETPLACE ----------------
  app.get('/api/marketplace', optionalAuth, async (req: AuthRequest, res: Response) => {
    const q = String(req.query.q || '').trim().toLowerCase();
    const category = String(req.query.category || '').trim();
    const condition = String(req.query.condition || '').trim();
    const viewer = req.currentUser || null;

    try {
      const [rows, blockedIds] = await Promise.all([
        db
          .select()
          .from(marketplaceListings)
          .where(eq(marketplaceListings.status, 'active'))
          .orderBy(desc(marketplaceListings.createdAt))
          .limit(60),
        viewer ? getBlockedUserIds(viewer.id) : Promise.resolve(new Set<number>()),
      ]);

      const filtered = rows.filter((item) => {
        if (blockedIds.has(item.sellerId)) return false;
        if (category && category !== 'All' && item.category !== category) return false;
        if (condition && condition !== 'all' && item.condition !== condition) return false;
        if (
          q &&
          !item.title.toLowerCase().includes(q) &&
          !item.description.toLowerCase().includes(q) &&
          !item.location.toLowerCase().includes(q)
        ) {
          return false;
        }
        return true;
      });

      const sellerIds = Array.from(new Set(filtered.map((i) => i.sellerId)));
      const sellerRows =
        sellerIds.length > 0 ? await db.select().from(users).where(inArray(users.id, sellerIds)) : [];
      const onlineSet = getOnlineUserIds();
      const sellerMap = new Map(sellerRows.map((u) => [u.id, sanitizeUserPublic(u, onlineSet)]));

      return res.json({
        listings: filtered.map((item) => {
          let images: string[] = [];
          try {
            images = JSON.parse(item.imageUrls);
          } catch {
            images = [];
          }
          return {
            ...item,
            images,
            seller: sellerMap.get(item.sellerId),
          };
        }),
      });
    } catch {
      return res.status(500).json({ error: 'Failed to load marketplace listings' });
    }
  });

  app.post('/api/marketplace', requireAuth, async (req: AuthRequest, res: Response) => {
    const me = req.currentUser!;
    const schema = z.object({
      title: z.string().min(2).max(140),
      description: z.string().max(2000).optional().default(''),
      priceCents: z.number().int().min(0).max(100_000_000),
      category: z.string().min(2).max(60),
      condition: z.enum(['new', 'like_new', 'good', 'fair']),
      location: z.string().max(120).optional().default(''),
      images: z
        .array(z.string().max(500).refine(isSafeMediaOrHttpUrl, 'Invalid image URL'))
        .max(6)
        .optional()
        .default([]),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: 'Invalid listing details' });

    try {
      const [created] = await db
        .insert(marketplaceListings)
        .values({
          sellerId: me.id,
          title: parsed.data.title.trim(),
          description: parsed.data.description.trim(),
          priceCents: parsed.data.priceCents,
          category: parsed.data.category,
          condition: parsed.data.condition,
          location: parsed.data.location.trim(),
          imageUrls: JSON.stringify(parsed.data.images),
          status: 'active',
        })
        .returning();

      return res.status(201).json({
        listing: {
          ...created,
          images: parsed.data.images,
          seller: sanitizeUserPublic(me, getOnlineUserIds()),
        },
      });
    } catch {
      return res.status(500).json({ error: 'Failed to create listing' });
    }
  });

  app.delete('/api/marketplace/:id', requireAuth, async (req: AuthRequest, res: Response) => {
    const me = req.currentUser!;
    const listingId = Number(req.params.id);
    if (!Number.isInteger(listingId)) return res.status(400).json({ error: 'Invalid listing ID' });
    try {
      const existing = await db
        .select()
        .from(marketplaceListings)
        .where(eq(marketplaceListings.id, listingId))
        .limit(1);
      if (!existing[0]) return res.status(404).json({ error: 'Listing not found' });
      if (existing[0].sellerId !== me.id && me.role !== 'admin' && me.role !== 'super_admin') {
        return res.status(403).json({ error: 'Not authorized' });
      }
      await db
        .update(marketplaceListings)
        .set({ status: 'removed', updatedAt: new Date() })
        .where(eq(marketplaceListings.id, listingId));
      return res.json({ success: true });
    } catch {
      return res.status(500).json({ error: 'Failed to remove listing' });
    }
  });

  // ---------------- EVENTS ----------------
  app.get('/api/events', optionalAuth, async (req: AuthRequest, res: Response) => {
    const viewer = req.currentUser || null;
    try {
      const [allEvents, allInvites] = await Promise.all([
        db.select().from(events).orderBy(events.startTime).limit(50),
        db.select().from(eventInvitations),
      ]);

      const visible = allEvents.filter((ev) => {
        if (ev.visibility === 'public') return true;
        if (!viewer) return false;
        if (ev.creatorId === viewer.id) return true;
        return allInvites.some((i) => i.eventId === ev.id && i.userId === viewer.id);
      });

      return res.json({
        events: visible.map((ev) => {
          const evInvites = allInvites.filter((i) => i.eventId === ev.id);
          const myInvite = viewer ? evInvites.find((i) => i.userId === viewer.id) : null;
          return {
            ...ev,
            startTime: ev.startTime.toISOString(),
            endTime: ev.endTime ? ev.endTime.toISOString() : null,
            goingCount: evInvites.filter((i) => i.rsvpStatus === 'going').length,
            interestedCount: evInvites.filter((i) => i.rsvpStatus === 'interested').length,
            myRsvp: myInvite?.rsvpStatus || null,
          };
        }),
      });
    } catch {
      return res.status(500).json({ error: 'Failed to load events' });
    }
  });

  app.post('/api/events', requireAuth, async (req: AuthRequest, res: Response) => {
    const me = req.currentUser!;
    const schema = z.object({
      title: z.string().min(2).max(140),
      description: z.string().max(2000).optional().default(''),
      coverUrl: z
        .string()
        .max(500)
        .refine(isSafeMediaOrHttpUrl, 'Invalid cover URL')
        .optional()
        .default(''),
      startTime: z.string(),
      venue: z.string().max(200).optional().default(''),
      isOnline: z.boolean().optional().default(false),
      meetingUrl: z
        .string()
        .max(500)
        .refine(isSafeMediaOrHttpUrl, 'Invalid meeting URL')
        .optional()
        .default(''),
      visibility: z.enum(['public', 'private']).optional().default('public'),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: 'Invalid event details' });

    const startDate = new Date(parsed.data.startTime);
    if (Number.isNaN(startDate.getTime())) {
      return res.status(400).json({ error: 'Valid event date and time required' });
    }

    try {
      const [created] = await db
        .insert(events)
        .values({
          title: parsed.data.title.trim(),
          description: parsed.data.description.trim(),
          coverUrl: parsed.data.coverUrl,
          startTime: startDate,
          venue: parsed.data.venue.trim(),
          isOnline: parsed.data.isOnline,
          meetingUrl: parsed.data.meetingUrl.trim(),
          visibility: parsed.data.visibility,
          creatorId: me.id,
        })
        .returning();

      await db.insert(eventInvitations).values({
        eventId: created.id,
        userId: me.id,
        invitedById: me.id,
        rsvpStatus: 'going',
      });

      return res.status(201).json({
        event: {
          ...created,
          startTime: created.startTime.toISOString(),
          endTime: null,
          goingCount: 1,
          interestedCount: 0,
          myRsvp: 'going',
        },
      });
    } catch {
      return res.status(500).json({ error: 'Failed to create event' });
    }
  });

  app.get('/api/events/:id', optionalAuth, async (req: AuthRequest, res: Response) => {
    const eventId = Number(req.params.id);
    const viewer = req.currentUser || null;
    if (!Number.isInteger(eventId)) return res.status(400).json({ error: 'Invalid event ID' });
    try {
      const [eventRows, inviteRows, postRows] = await Promise.all([
        db.select().from(events).where(eq(events.id, eventId)).limit(1),
        db.select().from(eventInvitations).where(eq(eventInvitations.eventId, eventId)),
        db
          .select()
          .from(posts)
          .where(and(eq(posts.eventId, eventId), eq(posts.isDeleted, false)))
          .orderBy(desc(posts.createdAt))
          .limit(30),
      ]);
      const ev = eventRows[0];
      if (!ev) return res.status(404).json({ error: 'Event not found' });
      if (
        ev.visibility === 'private' &&
        (!viewer ||
          (ev.creatorId !== viewer.id && !inviteRows.some((i) => i.userId === viewer.id)))
      ) {
        return res.status(403).json({ error: 'Private event access restricted' });
      }
      const [friendIds, blockedIds] = await Promise.all([
        viewer ? getFriendIds(viewer.id) : Promise.resolve(new Set<number>()),
        viewer ? getBlockedUserIds(viewer.id) : Promise.resolve(new Set<number>()),
      ]);
      const postAuthorIds = Array.from(new Set(postRows.map((p) => p.authorId)));
      const postAuthorRows =
        postAuthorIds.length > 0
          ? await db
              .select({ id: users.id, privacyPosts: users.privacyPosts, status: users.status })
              .from(users)
              .where(inArray(users.id, postAuthorIds))
          : [];
      const postAuthorMap = new Map(postAuthorRows.map((u) => [u.id, u]));
      const visibleEventPosts = postRows.filter((p) => {
        if (p.moderationStatus === 'hidden' || p.moderationStatus === 'removed') return false;
        const author = postAuthorMap.get(p.authorId);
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
      const hydratedPosts = await hydratePosts(visibleEventPosts, viewer?.id ?? null);
      const myInvite = viewer ? inviteRows.find((i) => i.userId === viewer.id) : null;

      return res.json({
        event: {
          ...ev,
          startTime: ev.startTime.toISOString(),
          endTime: ev.endTime ? ev.endTime.toISOString() : null,
          goingCount: inviteRows.filter((i) => i.rsvpStatus === 'going').length,
          interestedCount: inviteRows.filter((i) => i.rsvpStatus === 'interested').length,
          myRsvp: myInvite?.rsvpStatus || null,
        },
        posts: hydratedPosts,
      });
    } catch {
      return res.status(500).json({ error: 'Failed to load event' });
    }
  });

  app.post('/api/events/:id/rsvp', requireAuth, async (req: AuthRequest, res: Response) => {
    const me = req.currentUser!;
    const eventId = Number(req.params.id);
    const rsvp = req.body?.rsvpStatus;
    if (!Number.isInteger(eventId) || !['going', 'interested', 'not_going'].includes(rsvp)) {
      return res.status(400).json({ error: 'Invalid RSVP status' });
    }
    try {
      const eventRows = await db.select().from(events).where(eq(events.id, eventId)).limit(1);
      const ev = eventRows[0];
      if (!ev) return res.status(404).json({ error: 'Event not found' });
      if (ev.visibility === 'private' && ev.creatorId !== me.id) {
        const existingInvite = await db
          .select({ id: eventInvitations.id })
          .from(eventInvitations)
          .where(and(eq(eventInvitations.eventId, eventId), eq(eventInvitations.userId, me.id)))
          .limit(1);
        if (existingInvite.length === 0) {
          return res.status(403).json({ error: 'Private event RSVP requires an invitation' });
        }
      }
      await db
        .insert(eventInvitations)
        .values({ eventId, userId: me.id, rsvpStatus: rsvp, updatedAt: new Date() })
        .onConflictDoUpdate({
          target: [eventInvitations.eventId, eventInvitations.userId],
          set: { rsvpStatus: rsvp, updatedAt: new Date() },
        });
      return res.json({ rsvpStatus: rsvp });
    } catch {
      return res.status(500).json({ error: 'Failed to update RSVP' });
    }
  });

  app.post('/api/events/:id/invite', requireAuth, async (req: AuthRequest, res: Response) => {
    const me = req.currentUser!;
    const eventId = Number(req.params.id);
    const schema = z.object({ userIds: z.array(z.number().int().positive()).min(1).max(30) });
    const parsed = schema.safeParse(req.body);
    if (!Number.isInteger(eventId) || !parsed.success) {
      return res.status(400).json({ error: 'Invalid invite payload' });
    }
    try {
      const evRows = await db.select().from(events).where(eq(events.id, eventId)).limit(1);
      if (!evRows[0]) return res.status(404).json({ error: 'Event not found' });

      for (const uid of parsed.data.userIds) {
        await db
          .insert(eventInvitations)
          .values({ eventId, userId: uid, invitedById: me.id, rsvpStatus: 'invited' })
          .onConflictDoNothing();
        await createNotification({
          recipientId: uid,
          actorId: me.id,
          type: 'event_invite',
          entityType: 'event',
          entityId: eventId,
          message: `${me.firstName || me.username} invited you to ${evRows[0].title}`,
          dedupeKey: `ev_inv_${eventId}_${uid}`,
        });
      }
      return res.json({ invitedCount: parsed.data.userIds.length });
    } catch {
      return res.status(500).json({ error: 'Failed to invite friends' });
    }
  });

  // ---------------- GLOBAL SEARCH ----------------
  app.get('/api/search', optionalAuth, async (req: AuthRequest, res: Response) => {
    const q = String(req.query.q || '').trim();
    const viewer = req.currentUser || null;
    if (!q) {
      return res.json({ users: [], posts: [], marketplace: [], events: [] });
    }

    try {
      if (viewer && q.length >= 2) {
        await db.insert(recentSearches).values({ userId: viewer.id, query: q.slice(0, 80) });
      }

      const pattern = `%${q}%`;
      const [friendIds, blockedIds, userRows, postRows, marketRows, eventRows] =
        await Promise.all([
          viewer ? getFriendIds(viewer.id) : Promise.resolve(new Set<number>()),
          viewer ? getBlockedUserIds(viewer.id) : Promise.resolve(new Set<number>()),
          db
            .select()
            .from(users)
            .where(
              and(
                eq(users.status, 'active'),
                eq(users.privacySearchable, true),
                or(
                  ilike(users.username, pattern),
                  ilike(users.firstName, pattern),
                  ilike(users.lastName, pattern)
                )
              )
            )
            .limit(12),
          db
            .select()
            .from(posts)
            .where(and(eq(posts.isDeleted, false), ilike(posts.content, pattern)))
            .orderBy(desc(posts.createdAt))
            .limit(20),
          db
            .select()
            .from(marketplaceListings)
            .where(
              and(
                eq(marketplaceListings.status, 'active'),
                or(
                  ilike(marketplaceListings.title, pattern),
                  ilike(marketplaceListings.description, pattern)
                )
              )
            )
            .limit(10),
          db
            .select()
            .from(events)
            .where(
              and(
                eq(events.visibility, 'public'),
                or(ilike(events.title, pattern), ilike(events.venue, pattern))
              )
            )
            .limit(10),
        ]);

      const onlineSet = getOnlineUserIds();
      const visibleUsers = userRows
        .filter((u) => !blockedIds.has(u.id))
        .map((u) => sanitizeUserPublic(u, onlineSet));

      const postAuthorIds = Array.from(new Set(postRows.map((p) => p.authorId)));
      const postAuthors =
        postAuthorIds.length > 0
          ? await db.select().from(users).where(inArray(users.id, postAuthorIds))
          : [];
      const authorMap = new Map(postAuthors.map((u) => [u.id, u]));

      const isHashtagQuery = q.startsWith('#') && /^#[a-zA-Z0-9_]{1,50}$/.test(q);
      const tagRegex = isHashtagQuery
        ? new RegExp(`(?:^|[^a-zA-Z0-9_])${q.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?:[^a-zA-Z0-9_]|$)`, 'i')
        : null;

      const visiblePosts = postRows.filter((p) => {
        if (tagRegex && !tagRegex.test(p.content)) return false;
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

      const hydratedPosts = await hydratePosts(visiblePosts, viewer?.id ?? null);

      const tagCounts = new Map<string, number>();
      for (const p of visiblePosts) {
        const matches = p.content.match(/(?:^|\s)(#[a-zA-Z0-9_]{2,50})/g) || [];
        for (const m of matches) {
          const clean = m.trim().toLowerCase();
          if (clean.includes(q.toLowerCase().replace(/^#/, ''))) {
            tagCounts.set(clean, (tagCounts.get(clean) || 0) + 1);
          }
        }
      }
      const hashtags = Array.from(tagCounts.entries())
        .sort((a, b) => b[1] - a[1])
        .slice(0, 8)
        .map(([tag, count]) => ({ tag, count }));

      return res.json({
        users: isHashtagQuery ? [] : visibleUsers,
        posts: hydratedPosts,
        hashtags,
        marketplace: isHashtagQuery ? [] : marketRows.filter((m) => !blockedIds.has(m.sellerId)),
        events: isHashtagQuery ? [] : eventRows,
      });
    } catch (err) {
      console.error('Search failed:', err);
      return res.status(500).json({ error: 'Search failed' });
    }
  });

  app.get('/api/search/recent', requireAuth, async (req: AuthRequest, res: Response) => {
    const me = req.currentUser!;
    try {
      const rows = await db
        .select()
        .from(recentSearches)
        .where(eq(recentSearches.userId, me.id))
        .orderBy(desc(recentSearches.createdAt))
        .limit(15);
      const unique = Array.from(new Set(rows.map((r) => r.query))).slice(0, 6);
      return res.json({ queries: unique });
    } catch {
      return res.status(500).json({ error: 'Failed to load recent searches' });
    }
  });

  app.delete('/api/search/recent', requireAuth, async (req: AuthRequest, res: Response) => {
    const me = req.currentUser!;
    try {
      await db.delete(recentSearches).where(eq(recentSearches.userId, me.id));
      return res.json({ success: true });
    } catch {
      return res.status(500).json({ error: 'Failed to clear recent searches' });
    }
  });

  // ---------------- NOTIFICATIONS ----------------
  app.get('/api/notifications', requireAuth, async (req: AuthRequest, res: Response) => {
    const me = req.currentUser!;
    try {
      const rows = await db
        .select()
        .from(notifications)
        .where(eq(notifications.recipientId, me.id))
        .orderBy(desc(notifications.createdAt))
        .limit(40);
      const actorIds = Array.from(
        new Set(rows.map((r) => r.actorId).filter((x): x is number => x !== null))
      );
      const actors =
        actorIds.length > 0 ? await db.select().from(users).where(inArray(users.id, actorIds)) : [];
      const onlineSet = getOnlineUserIds();
      const actorMap = new Map(actors.map((u) => [u.id, sanitizeUserPublic(u, onlineSet)]));

      return res.json({
        notifications: rows.map((n) => ({
          ...n,
          createdAt: n.createdAt.toISOString(),
          actor: n.actorId ? actorMap.get(n.actorId) || null : null,
        })),
        unreadCount: rows.filter((n) => !n.isRead).length,
      });
    } catch {
      return res.status(500).json({ error: 'Failed to load notifications' });
    }
  });

  app.post('/api/notifications/:id/read', requireAuth, async (req: AuthRequest, res: Response) => {
    const me = req.currentUser!;
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) {
      return res.status(400).json({ error: 'Invalid notification ID' });
    }
    try {
      await db
        .update(notifications)
        .set({ isRead: true })
        .where(and(eq(notifications.id, id), eq(notifications.recipientId, me.id)));
      return res.json({ success: true });
    } catch {
      return res.status(500).json({ error: 'Failed to mark notification read' });
    }
  });

  app.post('/api/notifications/:id/unread', requireAuth, async (req: AuthRequest, res: Response) => {
    const me = req.currentUser!;
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) {
      return res.status(400).json({ error: 'Invalid notification ID' });
    }
    try {
      await db
        .update(notifications)
        .set({ isRead: false })
        .where(and(eq(notifications.id, id), eq(notifications.recipientId, me.id)));
      return res.json({ success: true });
    } catch {
      return res.status(500).json({ error: 'Failed to mark notification unread' });
    }
  });

  app.delete('/api/notifications/:id', requireAuth, async (req: AuthRequest, res: Response) => {
    const me = req.currentUser!;
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) {
      return res.status(400).json({ error: 'Invalid notification ID' });
    }
    try {
      await db
        .delete(notifications)
        .where(and(eq(notifications.id, id), eq(notifications.recipientId, me.id)));
      return res.json({ success: true });
    } catch {
      return res.status(500).json({ error: 'Failed to delete notification' });
    }
  });

  app.post('/api/notifications/read-all', requireAuth, async (req: AuthRequest, res: Response) => {
    const me = req.currentUser!;
    try {
      await db
        .update(notifications)
        .set({ isRead: true })
        .where(eq(notifications.recipientId, me.id));
      return res.json({ success: true });
    } catch {
      return res.status(500).json({ error: 'Failed to mark notifications read' });
    }
  });
}
