import crypto from 'crypto';
import type { Express, Request, Response } from 'express';
import { and, desc, eq, inArray, sql } from 'drizzle-orm';
import { z } from 'zod';
import { db, pool } from '../../db/index.ts';
import {
  creatorWallets,
  giftBundles,
  giftOrders,
  posts,
  systemSettings,
  users,
  walletLedger,
} from '../../db/schema.ts';

export interface CreatorGiftSettings {
  approvedForGifts: boolean;
  giftsEnabled: boolean;
  allowNotes: boolean;
  showThankYou: boolean;
  thankYouMessage: string;
  minCoins: number;
  payoutMethod: 'none' | 'mpesa' | 'bank' | 'paypal';
  payoutDestination: string;
}

const DEFAULT_CREATOR_GIFT_SETTINGS: CreatorGiftSettings = {
  approvedForGifts: false,
  giftsEnabled: true,
  allowNotes: true,
  showThankYou: true,
  thankYouMessage: 'Thank you so much for supporting my work!',
  minCoins: 0,
  payoutMethod: 'none',
  payoutDestination: '',
};

export function getCreatorSettingsKey(userId: number): string {
  return `creator_gift_settings:${userId}`;
}

export async function loadGiftApprovedUserIds(userIds: number[]): Promise<Set<number>> {
  const uniqueIds = Array.from(new Set(userIds.filter((id) => Number.isInteger(id) && id > 0)));
  const approved = new Set<number>();
  if (uniqueIds.length === 0) return approved;
  try {
    const keys = uniqueIds.map((id) => getCreatorSettingsKey(id));
    const rows = await db
      .select({ key: systemSettings.key, value: systemSettings.value })
      .from(systemSettings)
      .where(inArray(systemSettings.key, keys));
    for (const row of rows) {
      if (!row.value) continue;
      try {
        const parsed = JSON.parse(row.value) as Partial<CreatorGiftSettings>;
        if (parsed.approvedForGifts === true) {
          const id = Number(row.key.slice('creator_gift_settings:'.length));
          if (Number.isInteger(id) && id > 0) approved.add(id);
        }
      } catch {
        // Ignore malformed JSON
      }
    }
  } catch {
    // Fail closed (no users approved if lookup fails)
  }
  return approved;
}

export async function loadCreatorGiftSettings(userId: number): Promise<CreatorGiftSettings> {
  try {
    const rows = await db
      .select()
      .from(systemSettings)
      .where(eq(systemSettings.key, getCreatorSettingsKey(userId)))
      .limit(1);
    if (!rows[0]?.value) return { ...DEFAULT_CREATOR_GIFT_SETTINGS };
    const parsed = JSON.parse(rows[0].value) as Partial<CreatorGiftSettings>;
    return {
      approvedForGifts: parsed.approvedForGifts === true,
      giftsEnabled: parsed.giftsEnabled !== false,
      allowNotes: parsed.allowNotes !== false,
      showThankYou: parsed.showThankYou !== false,
      thankYouMessage:
        typeof parsed.thankYouMessage === 'string'
          ? parsed.thankYouMessage.slice(0, 200)
          : DEFAULT_CREATOR_GIFT_SETTINGS.thankYouMessage,
      minCoins:
        typeof parsed.minCoins === 'number' && Number.isFinite(parsed.minCoins)
          ? Math.max(0, Math.min(10000, Math.floor(parsed.minCoins)))
          : 0,
      payoutMethod:
        parsed.payoutMethod === 'mpesa' ||
        parsed.payoutMethod === 'bank' ||
        parsed.payoutMethod === 'paypal'
          ? parsed.payoutMethod
          : 'none',
      payoutDestination:
        typeof parsed.payoutDestination === 'string'
          ? parsed.payoutDestination.slice(0, 120)
          : '',
    };
  } catch {
    return { ...DEFAULT_CREATOR_GIFT_SETTINGS };
  }
}
import { optionalAuth, rateLimit, requireAuth, requireMainAdmin, type AuthRequest } from '../auth.ts';
import { createNotification, writeAuditLog } from '../helpers.ts';
import { evaluateContentFilters } from '../moderation.ts';
import { canViewPost, getBlockedUserIds, getFriendIds, sanitizeUserPublic } from '../privacy.ts';
import { broadcastAll, broadcastToUser, getOnlineUserIds } from '../ws.ts';

function getPaystackSecretKey(): string {
  return (process.env.PAYSTACK_SECRET_KEY || '').trim();
}

function getPaystackPublicKey(): string {
  return (process.env.PAYSTACK_PUBLIC_KEY || '').trim();
}

function getPaystackCurrency(): string {
  const raw = (process.env.PAYSTACK_CURRENCY || 'KES').trim().toUpperCase();
  return /^[A-Z]{3}$/.test(raw) ? raw : 'KES';
}

function getPlatformFeeBps(): number {
  const raw = Number(process.env.GIFT_PLATFORM_FEE_BPS ?? 2000);
  if (!Number.isFinite(raw)) return 2000;
  return Math.max(0, Math.min(5000, Math.floor(raw)));
}

export function getPaystackMode(): 'live' | 'paystack_test' | 'mock_test' {
  const key = getPaystackSecretKey();
  const explicitMode = (process.env.PAYSTACK_MODE || '').trim().toLowerCase();
  if (explicitMode === 'mock' || !key || key.includes('your_paystack')) {
    return 'mock_test';
  }
  if (key.startsWith('sk_live_')) return 'live';
  return 'paystack_test';
}

function formatMoney(amountMinor: number, currency: string): string {
  const major = (amountMinor / 100).toFixed(2).replace(/\.00$/, '');
  const symbols: Record<string, string> = {
    NGN: '₦',
    GHS: 'GH₵',
    KES: 'KSh ',
    ZAR: 'R',
    USD: '$',
  };
  return `${symbols[currency] || `${currency} `}${major}`;
}

interface FulfillResult {
  alreadyPaid: boolean;
  order: typeof giftOrders.$inferSelect;
  wallet: {
    availableMinor: number;
    totalEarnedMinor: number;
    totalGiftsReceived: number;
    totalCoinsReceived: number;
  };
}

/**
 * Atomic, idempotent fulfillment of a paid gift order.
 * Safe to invoke concurrently from both Paystack webhook and client verify.
 */
async function fulfillGiftOrder(params: {
  reference: string;
  paidAmountMinor: number;
  paidCurrency: string;
  paystackTxId?: string | null;
}): Promise<{ ok: true; data: FulfillResult } | { ok: false; status: number; error: string }> {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');

    const orderRes = await client.query(
      `SELECT * FROM gift_orders WHERE reference = $1 FOR UPDATE`,
      [params.reference]
    );
    const rawOrder = orderRes.rows[0];
    if (!rawOrder) {
      await client.query('ROLLBACK');
      return { ok: false, status: 404, error: 'Gift order not found' };
    }

    if (rawOrder.status === 'paid') {
      const walletRes = await client.query(
        `SELECT * FROM creator_wallets WHERE user_id = $1`,
        [rawOrder.recipient_id]
      );
      await client.query('COMMIT');
      const [order] = await db
        .select()
        .from(giftOrders)
        .where(eq(giftOrders.reference, params.reference))
        .limit(1);
      const w = walletRes.rows[0];
      return {
        ok: true,
        data: {
          alreadyPaid: true,
          order,
          wallet: {
            availableMinor: Number(w?.available_minor || 0),
            totalEarnedMinor: Number(w?.total_earned_minor || 0),
            totalGiftsReceived: Number(w?.total_gifts_received || 0),
            totalCoinsReceived: Number(w?.total_coins_received || 0),
          },
        },
      };
    }

    const expectedAmount = Number(rawOrder.amount_minor);
    const expectedCurrency = String(rawOrder.currency).toUpperCase();
    if (
      params.paidAmountMinor !== expectedAmount ||
      params.paidCurrency.toUpperCase() !== expectedCurrency
    ) {
      await client.query(
        `UPDATE gift_orders SET status = 'failed', updated_at = now() WHERE id = $1`,
        [rawOrder.id]
      );
      await client.query('COMMIT');
      return {
        ok: false,
        status: 400,
        error: 'Payment amount or currency did not match the gift order',
      };
    }

    const creatorAmountMinor = Number(rawOrder.creator_amount_minor);
    const coins = Number(rawOrder.coins);

    await client.query(
      `UPDATE gift_orders
       SET status = 'paid',
           paystack_tx_id = COALESCE($2, paystack_tx_id),
           paid_at = now(),
           updated_at = now()
       WHERE id = $1`,
      [rawOrder.id, params.paystackTxId || null]
    );

    const walletUpsert = await client.query(
      `INSERT INTO creator_wallets (
         user_id, currency, available_minor, total_earned_minor,
         total_gifts_received, total_coins_received, updated_at
       )
       VALUES ($1, $2, $3, $3, 1, $4, now())
       ON CONFLICT (user_id) DO UPDATE SET
         available_minor = creator_wallets.available_minor + EXCLUDED.available_minor,
         total_earned_minor = creator_wallets.total_earned_minor + EXCLUDED.total_earned_minor,
         total_gifts_received = creator_wallets.total_gifts_received + 1,
         total_coins_received = creator_wallets.total_coins_received + EXCLUDED.total_coins_received,
         updated_at = now()
       RETURNING *`,
      [rawOrder.recipient_id, expectedCurrency, creatorAmountMinor, coins]
    );
    const updatedWallet = walletUpsert.rows[0];

    await client.query(
      `INSERT INTO wallet_ledger (
         user_id, tx_type, amount_minor, balance_after_minor,
         currency, reference, order_id, description
       )
       VALUES ($1, 'gift_received', $2, $3, $4, $5, $6, $7)
       ON CONFLICT (reference) DO NOTHING`,
      [
        rawOrder.recipient_id,
        creatorAmountMinor,
        Number(updatedWallet.available_minor),
        expectedCurrency,
        `ledger:${rawOrder.reference}`,
        rawOrder.id,
        `Received ${rawOrder.gift_icon} ${rawOrder.gift_name} (${coins} coins)`,
      ]
    );

    await client.query('COMMIT');

    const [freshOrder] = await db
      .select()
      .from(giftOrders)
      .where(eq(giftOrders.reference, params.reference))
      .limit(1);

    // Best-effort real-time notification to creator (private channel only)
    const [sender] = await db
      .select()
      .from(users)
      .where(eq(users.id, freshOrder.senderId))
      .limit(1);
    const senderName = sender
      ? `${sender.firstName} ${sender.lastName}`.trim() || sender.username
      : 'Someone';
    const displayAmt = formatMoney(freshOrder.creatorAmountMinor, freshOrder.currency);
    await createNotification({
      recipientId: freshOrder.recipientId,
      actorId: freshOrder.senderId,
      type: 'gift',
      entityType: freshOrder.postId ? 'post' : 'user',
      entityId: freshOrder.postId || freshOrder.senderId,
      message: `${senderName} sent you ${freshOrder.giftIcon} ${freshOrder.giftName} (${coins} coins · +${displayAmt})`,
      dedupeKey: `gift_${freshOrder.reference}`,
    });

    broadcastToUser(freshOrder.recipientId, 'gift:received', {
      orderId: freshOrder.id,
      postId: freshOrder.postId,
      giftName: freshOrder.giftName,
      giftIcon: freshOrder.giftIcon,
      coins: freshOrder.coins,
      creatorAmountMinor: freshOrder.creatorAmountMinor,
      currency: freshOrder.currency,
      note: freshOrder.note,
      sender: sender ? sanitizeUserPublic(sender, getOnlineUserIds()) : null,
      wallet: {
        availableMinor: Number(updatedWallet.available_minor),
        totalEarnedMinor: Number(updatedWallet.total_earned_minor),
        totalGiftsReceived: Number(updatedWallet.total_gifts_received),
        totalCoinsReceived: Number(updatedWallet.total_coins_received),
      },
    });

    return {
      ok: true,
      data: {
        alreadyPaid: false,
        order: freshOrder,
        wallet: {
          availableMinor: Number(updatedWallet.available_minor),
          totalEarnedMinor: Number(updatedWallet.total_earned_minor),
          totalGiftsReceived: Number(updatedWallet.total_gifts_received),
          totalCoinsReceived: Number(updatedWallet.total_coins_received),
        },
      },
    };
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {});
    console.error('fulfillGiftOrder error:', err);
    return { ok: false, status: 500, error: 'Failed to finalize gift order' };
  } finally {
    client.release();
  }
}

export function verifyPaystackWebhookSignature(
  rawBody: Buffer,
  signatureHeader: string | undefined,
  secretKey: string
): boolean {
  if (!secretKey || !signatureHeader || !rawBody) return false;
  const expected = crypto
    .createHmac('sha512', secretKey)
    .update(rawBody)
    .digest('hex');
  const a = Buffer.from(signatureHeader.trim().toLowerCase(), 'utf8');
  const b = Buffer.from(expected.toLowerCase(), 'utf8');
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

export function registerGiftRoutes(app: Express) {
  // List available coin/gift bundles + current Paystack mode
  app.get('/api/gifts/bundles', async (_req: Request, res: Response) => {
    try {
      const mode = getPaystackMode();
      const currency = getPaystackCurrency();
      const rows = await db
        .select()
        .from(giftBundles)
        .where(eq(giftBundles.isActive, true))
        .orderBy(giftBundles.sortOrder, giftBundles.coins);

      return res.json({
        mode: mode === 'live' ? 'live' : 'test',
        isTestMode: mode !== 'live',
        currency,
        bundles: rows.map((b) => ({
          id: b.id,
          slug: b.slug,
          name: b.name,
          icon: b.icon,
          gifUrl: b.gifUrl,
          coins: b.coins,
          amountMinor: b.amountMinor,
          currency,
          displayPrice: formatMoney(b.amountMinor, currency),
          badgeColor: b.badgeColor,
        })),
      });
    } catch (err) {
      console.error('Load gift bundles error:', err);
      return res.status(500).json({ error: 'Failed to load gift bundles' });
    }
  });

  // Get gift summary for a post (public-safe aggregate count + top recent gifts)
  app.get('/api/posts/:id/gifts', optionalAuth, async (req: AuthRequest, res: Response) => {
    const postId = Number(req.params.id);
    if (!Number.isInteger(postId) || postId <= 0) {
      return res.status(400).json({ error: 'Invalid post ID' });
    }
    try {
      const paidRows = await db
        .select()
        .from(giftOrders)
        .where(and(eq(giftOrders.postId, postId), eq(giftOrders.status, 'paid')))
        .orderBy(desc(giftOrders.paidAt))
        .limit(20);

      const countRes = await db
        .select({
          totalGifts: sql<number>`count(*)::int`,
          totalCoins: sql<number>`coalesce(sum(${giftOrders.coins}), 0)::int`,
        })
        .from(giftOrders)
        .where(and(eq(giftOrders.postId, postId), eq(giftOrders.status, 'paid')));

      const senderIds = Array.from(new Set(paidRows.map((r) => r.senderId)));
      const senderRows =
        senderIds.length > 0 ? await db.select().from(users).where(inArray(users.id, senderIds)) : [];
      const senderMap = new Map(senderRows.map((u) => [u.id, sanitizeUserPublic(u)]));

      return res.json({
        totalGifts: countRes[0]?.totalGifts || 0,
        totalCoins: countRes[0]?.totalCoins || 0,
        recentGifts: paidRows.map((r) => ({
          id: r.id,
          giftName: r.giftName,
          giftIcon: r.giftIcon,
          coins: r.coins,
          note: r.note,
          paidAt: r.paidAt?.toISOString() || r.createdAt.toISOString(),
          sender: senderMap.get(r.senderId) || null,
        })),
      });
    } catch {
      return res.status(500).json({ error: 'Failed to load post gifts' });
    }
  });

  // Step 1: Initialize quick gift checkout (Paystack real or Test Mode simulator)
  app.post(
    '/api/gifts/checkout',
    requireAuth,
    rateLimit(15, 60_000),
    async (req: AuthRequest, res: Response) => {
      const me = req.currentUser!;
      const schema = z.object({
        postId: z.number().int().positive(),
        bundleId: z.number().int().positive(),
        note: z.string().max(160).optional().default(''),
        paymentMethod: z.enum(['card_momo', 'google_pay', 'paypal']).optional().default('card_momo'),
      });
      const parsed = schema.safeParse(req.body);
      if (!parsed.success) {
        return res.status(400).json({ error: 'Please select a valid gift bundle.' });
      }
      const paymentMethod = parsed.data.paymentMethod;

      try {
        const [postRows, bundleRows] = await Promise.all([
          db
            .select()
            .from(posts)
            .where(and(eq(posts.id, parsed.data.postId), eq(posts.isDeleted, false)))
            .limit(1),
          db
            .select()
            .from(giftBundles)
            .where(and(eq(giftBundles.id, parsed.data.bundleId), eq(giftBundles.isActive, true)))
            .limit(1),
        ]);

        const post = postRows[0];
        const bundle = bundleRows[0];
        if (!post) return res.status(404).json({ error: 'Post not found' });
        if (!bundle) return res.status(404).json({ error: 'Gift bundle is no longer available' });
        if (post.authorId === me.id) {
          return res.status(400).json({ error: 'You cannot send a gift to your own post.' });
        }

        const [authorRows, friendIds, blockedIds] = await Promise.all([
          db.select().from(users).where(eq(users.id, post.authorId)).limit(1),
          getFriendIds(me.id),
          getBlockedUserIds(me.id),
        ]);
        const author = authorRows[0];
        if (!author || author.status !== 'active' || blockedIds.has(author.id)) {
          return res.status(404).json({ error: 'Creator is unavailable' });
        }
        if (
          !canViewPost({
            viewerId: me.id,
            authorId: post.authorId,
            audience: post.audience,
            authorPrivacyPosts: author.privacyPosts,
            friendIds,
            blockedIds,
          })
        ) {
          return res.status(403).json({ error: 'You do not have access to gift this post.' });
        }

        const creatorSettings = await loadCreatorGiftSettings(author.id);
        if (!creatorSettings.approvedForGifts) {
          return res.status(403).json({ error: 'Gifts are not enabled for this creator.' });
        }
        if (!creatorSettings.giftsEnabled) {
          return res.status(403).json({ error: 'This creator has paused gifts on their posts.' });
        }
        if (creatorSettings.minCoins > 0 && bundle.coins < creatorSettings.minCoins) {
          return res.status(400).json({
            error: `This creator accepts gifts of at least ${creatorSettings.minCoins} coins.`,
          });
        }

        const cleanNote = creatorSettings.allowNotes ? parsed.data.note.trim() : '';
        if (cleanNote) {
          const filterRes = await evaluateContentFilters({
            targetType: 'comment',
            content: cleanNote,
            authorId: me.id,
          });
          if (filterRes.decision === 'block_upload' || filterRes.decision === 'auto_delete') {
            return res.status(400).json({ error: 'Gift note violates community guidelines.' });
          }
        }

        const feeBps = getPlatformFeeBps();
        const currency = getPaystackCurrency();
        const platformFeeMinor = Math.floor((bundle.amountMinor * feeBps) / 10000);
        const creatorAmountMinor = bundle.amountMinor - platformFeeMinor;
        const reference = `gift_${crypto.randomBytes(12).toString('hex')}`;
        const mode = getPaystackMode();

        const [order] = await db
          .insert(giftOrders)
          .values({
            reference,
            senderId: me.id,
            recipientId: author.id,
            postId: post.id,
            bundleId: bundle.id,
            giftName: bundle.name,
            giftIcon: bundle.icon,
            coins: bundle.coins,
            amountMinor: bundle.amountMinor,
            currency,
            platformFeeMinor,
            creatorAmountMinor,
            note: cleanNote,
            provider:
              mode === 'live'
                ? paymentMethod === 'card_momo'
                  ? 'paystack'
                  : paymentMethod
                : paymentMethod === 'card_momo'
                  ? 'paystack_test'
                  : `${paymentMethod}_test`,
            status: 'pending',
          })
          .returning();

        // Google Pay / PayPal in test mode (or card_momo when mock mode is active):
        // return an in-app interactive checkout session so the user never leaves the app.
        if (mode === 'mock_test' || (mode !== 'live' && paymentMethod !== 'card_momo')) {
          return res.status(201).json({
            mode: 'in_app_test',
            paymentMethod,
            reference: order.reference,
            amountMinor: order.amountMinor,
            currency: order.currency,
            displayPrice: formatMoney(order.amountMinor, order.currency),
            coins: order.coins,
            giftName: order.giftName,
            giftIcon: order.giftIcon,
            recipient: {
              id: author.id,
              fullName: `${author.firstName} ${author.lastName}`.trim() || author.username,
              username: author.username,
              avatarUrl: author.avatarUrl,
            },
          });
        }

        if (mode === 'live' && paymentMethod !== 'card_momo') {
          await db
            .update(giftOrders)
            .set({ status: 'failed', updatedAt: new Date() })
            .where(eq(giftOrders.id, order.id));
          return res.status(400).json({
            error: 'This payment method is currently unavailable. Please choose Card / Mobile Money.',
          });
        }

        // Real Paystack initialization (works with sk_test_... and sk_live_...)
        const reqHost = req.get('host') || 'localhost:3000';
        const isLocalReq = /^(localhost|127\.0\.0\.1)(:\d+)?$/i.test(reqHost);
        const appUrl = isLocalReq
          ? `${req.protocol}://${reqHost}`
          : (process.env.APP_URL || `${req.protocol}://${reqHost}`).trim().replace(/\/+$/, '');
        const paystackRes = await fetch('https://api.paystack.co/transaction/initialize', {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${getPaystackSecretKey()}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({
            email: me.email,
            amount: order.amountMinor,
            currency: order.currency,
            reference: order.reference,
            callback_url: `${appUrl}/post/${post.id}?giftRef=${encodeURIComponent(order.reference)}`,
            metadata: {
              type: 'jabutefy_gift',
              order_id: order.id,
              post_id: post.id,
              sender_id: me.id,
              recipient_id: author.id,
              coins: order.coins,
              gift_name: order.giftName,
            },
          }),
        });

        const paystackJson = (await paystackRes.json().catch(() => ({}))) as {
          status?: boolean;
          message?: string;
          data?: { authorization_url?: string; access_code?: string; reference?: string };
        };

        if (!paystackRes.ok || !paystackJson?.status || !paystackJson?.data?.authorization_url) {
          console.error('Paystack initialize failed:', paystackRes.status, paystackJson);
          await db
            .update(giftOrders)
            .set({ status: 'failed', updatedAt: new Date() })
            .where(eq(giftOrders.id, order.id));
          return res.status(502).json({
            error: 'Unable to start checkout right now. Please try again.',
          });
        }

        return res.status(201).json({
          mode: 'inline_checkout',
          paymentMethod,
          reference: order.reference,
          accessCode: paystackJson.data.access_code,
          publicKey: getPaystackPublicKey(),
          amountMinor: order.amountMinor,
          currency: order.currency,
          displayPrice: formatMoney(order.amountMinor, order.currency),
          coins: order.coins,
          giftName: order.giftName,
          giftIcon: order.giftIcon,
        });
      } catch (err) {
        console.error('Gift checkout error:', err);
        return res.status(500).json({ error: 'Failed to initialize gift checkout' });
      }
    }
  );

  // Step 2 (Test Mode ONLY): Simulate Paystack success/decline when no live key is active
  app.post(
    '/api/gifts/test-complete',
    requireAuth,
    rateLimit(20, 60_000),
    async (req: AuthRequest, res: Response) => {
      const mode = getPaystackMode();
      if (mode === 'live') {
        return res.status(403).json({ error: 'Test completion is disabled in live payment mode.' });
      }
      const me = req.currentUser!;
      const schema = z.object({
        reference: z.string().min(6).max(120),
        outcome: z.enum(['success', 'declined']).default('success'),
      });
      const parsed = schema.safeParse(req.body);
      if (!parsed.success) {
        return res.status(400).json({ error: 'Invalid test completion request' });
      }

      const [order] = await db
        .select()
        .from(giftOrders)
        .where(eq(giftOrders.reference, parsed.data.reference))
        .limit(1);

      if (!order || order.senderId !== me.id) {
        return res.status(404).json({ error: 'Gift order not found' });
      }
      if (
        order.provider !== 'paystack_test' &&
        order.provider !== 'google_pay_test' &&
        order.provider !== 'paypal_test'
      ) {
        return res.status(403).json({ error: 'Only test orders can be simulated.' });
      }

      if (parsed.data.outcome === 'declined') {
        await db
          .update(giftOrders)
          .set({ status: 'failed', updatedAt: new Date() })
          .where(and(eq(giftOrders.id, order.id), eq(giftOrders.status, 'pending')));
        return res.json({ status: 'failed', reference: order.reference });
      }

      const fulfilled = await fulfillGiftOrder({
        reference: order.reference,
        paidAmountMinor: order.amountMinor,
        paidCurrency: order.currency,
        paystackTxId: `sim_${crypto.randomBytes(6).toString('hex')}`,
      });
      if (!fulfilled.ok) {
        return res.status(fulfilled.status).json({ error: fulfilled.error });
      }

      return res.json({
        status: 'paid',
        alreadyPaid: fulfilled.data.alreadyPaid,
        reference: order.reference,
        giftName: fulfilled.data.order.giftName,
        giftIcon: fulfilled.data.order.giftIcon,
        coins: fulfilled.data.order.coins,
      });
    }
  );

  // Step 2 (Real Paystack): Server-side transaction verification
  app.get('/api/gifts/verify/:reference', requireAuth, async (req: AuthRequest, res: Response) => {
    const me = req.currentUser!;
    const reference = String(req.params.reference || '').trim();
    if (!reference || reference.length > 120) {
      return res.status(400).json({ error: 'Invalid payment reference' });
    }

    const [order] = await db
      .select()
      .from(giftOrders)
      .where(eq(giftOrders.reference, reference))
      .limit(1);

    if (!order || order.senderId !== me.id) {
      return res.status(404).json({ error: 'Gift order not found' });
    }

    if (order.status === 'paid') {
      return res.json({
        status: 'paid',
        alreadyPaid: true,
        reference: order.reference,
        giftName: order.giftName,
        giftIcon: order.giftIcon,
        coins: order.coins,
      });
    }

    const secretKey = getPaystackSecretKey();
    if (!secretKey || getPaystackMode() === 'mock_test') {
      return res.json({ status: order.status, reference: order.reference });
    }

    try {
      const verifyRes = await fetch(
        `https://api.paystack.co/transaction/verify/${encodeURIComponent(reference)}`,
        {
          headers: { Authorization: `Bearer ${secretKey}` },
        }
      );
      const verifyJson = (await verifyRes.json().catch(() => ({}))) as {
        status?: boolean;
        data?: { id?: number | string; status?: string; amount?: number; currency?: string };
      };
      if (!verifyRes.ok || !verifyJson?.status || !verifyJson.data) {
        return res.status(502).json({ error: 'Could not verify payment right now.' });
      }
      if (verifyJson.data.status !== 'success') {
        return res.json({ status: verifyJson.data.status || 'pending', reference });
      }

      const fulfilled = await fulfillGiftOrder({
        reference,
        paidAmountMinor: Number(verifyJson.data.amount || 0),
        paidCurrency: String(verifyJson.data.currency || ''),
        paystackTxId: verifyJson.data.id ? String(verifyJson.data.id) : null,
      });
      if (!fulfilled.ok) {
        return res.status(fulfilled.status).json({ error: fulfilled.error });
      }
      return res.json({
        status: 'paid',
        alreadyPaid: fulfilled.data.alreadyPaid,
        reference,
        giftName: fulfilled.data.order.giftName,
        giftIcon: fulfilled.data.order.giftIcon,
        coins: fulfilled.data.order.coins,
      });
    } catch {
      return res.status(502).json({ error: 'Payment verification failed.' });
    }
  });

  // Step 3: Signed Paystack Webhook (uses rawBody captured before express.json)
  app.post('/api/webhooks/paystack', async (req: Request, res: Response) => {
    const secretKey = getPaystackSecretKey();
    const rawBody = (req as Request & { rawBody?: Buffer }).rawBody;
    const signature = typeof req.headers['x-paystack-signature'] === 'string'
      ? req.headers['x-paystack-signature']
      : undefined;

    if (!secretKey || !rawBody || !verifyPaystackWebhookSignature(rawBody, signature, secretKey)) {
      return res.status(401).json({ error: 'Invalid webhook signature' });
    }

    try {
      const event = JSON.parse(rawBody.toString('utf8')) as {
        event?: string;
        data?: {
          id?: number | string;
          reference?: string;
          amount?: number;
          currency?: string;
          status?: string;
        };
      };

      if (event.event === 'charge.success' && event.data?.reference) {
        await fulfillGiftOrder({
          reference: event.data.reference,
          paidAmountMinor: Number(event.data.amount || 0),
          paidCurrency: String(event.data.currency || ''),
          paystackTxId: event.data.id ? String(event.data.id) : null,
        });
      }
      return res.status(200).json({ received: true });
    } catch (err) {
      console.error('Paystack webhook error:', err);
      return res.status(400).json({ error: 'Malformed webhook payload' });
    }
  });

  // Main Admin: Manually approve or revoke a creator for gifting
  app.patch(
    '/api/admin/users/:id/gift-approval',
    requireAuth,
    requireMainAdmin,
    async (req: AuthRequest, res: Response) => {
      const admin = req.currentUser!;
      const targetId = Number(req.params.id);
      const schema = z.object({
        approved: z.boolean(),
      });
      const parsed = schema.safeParse(req.body);
      if (!Number.isInteger(targetId) || targetId <= 0 || !parsed.success) {
        return res.status(400).json({ error: 'Invalid gift approval payload' });
      }
      try {
        const [target] = await db.select().from(users).where(eq(users.id, targetId)).limit(1);
        if (!target) {
          return res.status(404).json({ error: 'User not found' });
        }
        const current = await loadCreatorGiftSettings(targetId);
        const next: CreatorGiftSettings = {
          ...current,
          approvedForGifts: parsed.data.approved,
        };
        await db
          .insert(systemSettings)
          .values({
            key: getCreatorSettingsKey(targetId),
            value: JSON.stringify(next),
            updatedAt: new Date(),
          })
          .onConflictDoUpdate({
            target: systemSettings.key,
            set: {
              value: JSON.stringify(next),
              updatedAt: new Date(),
            },
          });

        await writeAuditLog({
          adminId: admin.id,
          action: parsed.data.approved ? 'creator_gifts_approved' : 'creator_gifts_revoked',
          targetType: 'user',
          targetId,
          metadata: { approved: parsed.data.approved, username: target.username },
        });

        if (parsed.data.approved) {
          await createNotification({
            recipientId: targetId,
            actorId: admin.id,
            type: 'gift',
            entityType: 'user',
            entityId: targetId,
            message: 'You have been invited to receive Gifts! Open Creator Studio to view Earnings & Settings.',
            dedupeKey: `gift_approved_${targetId}_${Date.now()}`,
          });
        }

        broadcastToUser(targetId, 'user:gift_approval', {
          userId: targetId,
          approved: parsed.data.approved,
        });
        broadcastAll('user:gift_approval_public', {
          userId: targetId,
          approved: parsed.data.approved,
        });

        return res.json({ success: true, userId: targetId, giftsApproved: parsed.data.approved });
      } catch (err) {
        console.error('Gift approval toggle failed:', err);
        return res.status(500).json({ error: 'Failed to update creator gift approval' });
      }
    }
  );

  // Creator Gift Settings (per-creator preferences persisted in system_settings)
  app.get('/api/wallet/settings', requireAuth, async (req: AuthRequest, res: Response) => {
    const settings = await loadCreatorGiftSettings(req.currentUser!.id);
    if (!settings.approvedForGifts) {
      return res.status(403).json({ error: 'Gifts are invite-only and not enabled on your account.' });
    }
    return res.json({ settings });
  });

  app.patch('/api/wallet/settings', requireAuth, async (req: AuthRequest, res: Response) => {
    const me = req.currentUser!;
    const schema = z.object({
      giftsEnabled: z.boolean().optional(),
      allowNotes: z.boolean().optional(),
      showThankYou: z.boolean().optional(),
      thankYouMessage: z.string().max(200).optional(),
      minCoins: z.number().int().min(0).max(10000).optional(),
      payoutMethod: z.enum(['none', 'mpesa', 'bank', 'paypal']).optional(),
      payoutDestination: z.string().max(120).optional(),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: 'Invalid gift settings payload' });
    }
    try {
      const current = await loadCreatorGiftSettings(me.id);
      if (!current.approvedForGifts) {
        return res.status(403).json({ error: 'Gifts are invite-only and not enabled on your account.' });
      }
      const next: CreatorGiftSettings = {
        ...current,
        ...parsed.data,
        approvedForGifts: current.approvedForGifts,
        thankYouMessage: (parsed.data.thankYouMessage ?? current.thankYouMessage).trim(),
        payoutDestination: (parsed.data.payoutDestination ?? current.payoutDestination).trim(),
      };
      await db
        .insert(systemSettings)
        .values({
          key: getCreatorSettingsKey(me.id),
          value: JSON.stringify(next),
          updatedAt: new Date(),
        })
        .onConflictDoUpdate({
          target: systemSettings.key,
          set: {
            value: JSON.stringify(next),
            updatedAt: new Date(),
          },
        });
      return res.json({ settings: next });
    } catch {
      return res.status(500).json({ error: 'Failed to save gift settings' });
    }
  });

  // Creator Wallet & Earnings + Analytics (used in Creator Studio)
  app.get('/api/wallet/me', requireAuth, async (req: AuthRequest, res: Response) => {
    const me = req.currentUser!;
    try {
      const settings = await loadCreatorGiftSettings(me.id);
      if (!settings.approvedForGifts) {
        return res.json({ approved: false });
      }

      const [walletRows, allPaidRows, ledgerRows] = await Promise.all([
        db.select().from(creatorWallets).where(eq(creatorWallets.userId, me.id)).limit(1),
        db
          .select()
          .from(giftOrders)
          .where(and(eq(giftOrders.recipientId, me.id), eq(giftOrders.status, 'paid')))
          .orderBy(desc(giftOrders.paidAt))
          .limit(200),
        db
          .select()
          .from(walletLedger)
          .where(eq(walletLedger.userId, me.id))
          .orderBy(desc(walletLedger.createdAt))
          .limit(50),
      ]);

      const recentGiftsRows = allPaidRows.slice(0, 25);
      const currency = walletRows[0]?.currency || getPaystackCurrency();
      const availableMinor = walletRows[0]?.availableMinor || 0;
      const totalEarnedMinor = walletRows[0]?.totalEarnedMinor || 0;
      const totalGiftsReceived = walletRows[0]?.totalGiftsReceived || 0;
      const senderIds = Array.from(new Set(allPaidRows.map((g) => g.senderId)));
      const senderUsers =
        senderIds.length > 0 ? await db.select().from(users).where(inArray(users.id, senderIds)) : [];
      const senderMap = new Map(senderUsers.map((u) => [u.id, sanitizeUserPublic(u)]));

      // Compute Top Supporters leaderboard
      const supporterAgg = new Map<
        number,
        { userId: number; coins: number; amountMinor: number; giftCount: number }
      >();
      // Compute Gift Type breakdown
      const giftTypeAgg = new Map<
        string,
        { giftName: string; giftIcon: string; count: number; coins: number; amountMinor: number }
      >();
      // Compute 14-day earnings series
      const dayMap = new Map<string, { date: string; gifts: number; coins: number; amountMinor: number }>();
      const now = new Date();
      for (let i = 13; i >= 0; i--) {
        const d = new Date(now.getTime() - i * 86_400_000);
        const key = d.toISOString().slice(0, 10);
        dayMap.set(key, { date: key, gifts: 0, coins: 0, amountMinor: 0 });
      }

      for (const g of allPaidRows) {
        const sup = supporterAgg.get(g.senderId) || {
          userId: g.senderId,
          coins: 0,
          amountMinor: 0,
          giftCount: 0,
        };
        sup.coins += g.coins;
        sup.amountMinor += g.creatorAmountMinor;
        sup.giftCount += 1;
        supporterAgg.set(g.senderId, sup);

        const gKey = g.giftName;
        const gt = giftTypeAgg.get(gKey) || {
          giftName: g.giftName,
          giftIcon: g.giftIcon,
          count: 0,
          coins: 0,
          amountMinor: 0,
        };
        gt.count += 1;
        gt.coins += g.coins;
        gt.amountMinor += g.creatorAmountMinor;
        giftTypeAgg.set(gKey, gt);

        const dayKey = (g.paidAt || g.createdAt).toISOString().slice(0, 10);
        const bucket = dayMap.get(dayKey);
        if (bucket) {
          bucket.gifts += 1;
          bucket.coins += g.coins;
          bucket.amountMinor += g.creatorAmountMinor;
        }
      }

      const topSupporters = Array.from(supporterAgg.values())
        .sort((a, b) => b.amountMinor - a.amountMinor || b.coins - a.coins)
        .slice(0, 5)
        .map((s) => ({
          userId: s.userId,
          coins: s.coins,
          giftCount: s.giftCount,
          amountDisplay: formatMoney(s.amountMinor, currency),
          sender: senderMap.get(s.userId) || null,
        }));

      const giftBreakdown = Array.from(giftTypeAgg.values())
        .sort((a, b) => b.amountMinor - a.amountMinor || b.count - a.count)
        .map((gt) => ({
          giftName: gt.giftName,
          giftIcon: gt.giftIcon,
          count: gt.count,
          coins: gt.coins,
          amountDisplay: formatMoney(gt.amountMinor, currency),
          sharePct:
            totalEarnedMinor > 0 ? Math.round((gt.amountMinor / totalEarnedMinor) * 100) : 0,
        }));

      const averageGiftMinor =
        totalGiftsReceived > 0 ? Math.round(totalEarnedMinor / totalGiftsReceived) : 0;

      return res.json({
        approved: true,
        mode: getPaystackMode() === 'live' ? 'live' : 'test',
        isTestMode: getPaystackMode() !== 'live',
        currency,
        wallet: {
          availableMinor,
          availableDisplay: formatMoney(availableMinor, currency),
          totalEarnedMinor,
          totalEarnedDisplay: formatMoney(totalEarnedMinor, currency),
          totalGiftsReceived,
          totalCoinsReceived: walletRows[0]?.totalCoinsReceived || 0,
          averageGiftDisplay: formatMoney(averageGiftMinor, currency),
        },
        analytics: {
          topSupporters,
          giftBreakdown,
          dailySeries: Array.from(dayMap.values()),
        },
        settings,
        recentGifts: recentGiftsRows.map((g) => ({
          id: g.id,
          postId: g.postId,
          giftName: g.giftName,
          giftIcon: g.giftIcon,
          coins: g.coins,
          creatorAmountMinor: g.creatorAmountMinor,
          creatorAmountDisplay: formatMoney(g.creatorAmountMinor, g.currency),
          currency: g.currency,
          note: g.note,
          provider: g.provider,
          paidAt: g.paidAt?.toISOString() || g.createdAt.toISOString(),
          sender: senderMap.get(g.senderId) || null,
        })),
        ledger: ledgerRows.map((l) => ({
          id: l.id,
          txType: l.txType,
          amountMinor: l.amountMinor,
          amountDisplay: formatMoney(l.amountMinor, l.currency),
          balanceAfterDisplay: formatMoney(l.balanceAfterMinor, l.currency),
          description: l.description,
          createdAt: l.createdAt.toISOString(),
        })),
      });
    } catch (err) {
      console.error('Load wallet error:', err);
      return res.status(500).json({ error: 'Failed to load creator wallet' });
    }
  });
}

