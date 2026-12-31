import type { Express, Response } from 'express';
import { and, eq } from 'drizzle-orm';
import { z } from 'zod';
import { db } from '../../db/index.ts';
import { pushSubscriptions } from '../../db/schema.ts';
import { requireAuth, type AuthRequest } from '../auth.ts';
import { getWebPushPublicKey, isFcmConfigured, isWebPushConfigured } from '../push.ts';

const registerPushSchema = z.object({
  platform: z.enum(['web', 'android', 'ios']).default('web'),
  endpoint: z.string().min(4).max(1000).optional(),
  keys: z
    .object({
      p256dh: z.string().min(10).max(512),
      auth: z.string().min(8).max(256),
    })
    .optional(),
  fcmToken: z.string().min(10).max(1024).optional(),
});

const ALLOWED_PUSH_HOST_PATTERNS = [
  /^fcm\.googleapis\.com$/i,
  /^android\.googleapis\.com$/i,
  /^updates\.push\.services\.mozilla\.com$/i,
  /^web\.push\.apple\.com$/i,
  /\.notify\.windows\.com$/i,
  /\.push\.apple\.com$/i,
];

function isAllowedWebPushEndpoint(raw: string): boolean {
  try {
    const parsed = new URL(raw);
    if (parsed.protocol !== 'https:') return false;
    return ALLOWED_PUSH_HOST_PATTERNS.some((re) => re.test(parsed.hostname));
  } catch {
    return false;
  }
}

export function registerPushRoutes(app: Express) {
  app.get('/api/push/config', (_req, res: Response) => {
    const publicKey = getWebPushPublicKey();
    res.json({
      webPushEnabled: isWebPushConfigured(),
      vapidPublicKey: publicKey || null,
      fcmEnabled: isFcmConfigured(),
    });
  });

  app.post('/api/push/subscribe', requireAuth, async (req: AuthRequest, res: Response) => {
    const me = req.currentUser!;
    const parsed = registerPushSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: 'Invalid push subscription payload' });
    }

    const { platform, keys, fcmToken } = parsed.data;
    const rawEndpoint = (parsed.data.endpoint || '').trim();
    let endpoint = rawEndpoint;

    if (platform === 'web') {
      if (!endpoint || !isAllowedWebPushEndpoint(endpoint) || !keys?.p256dh || !keys?.auth) {
        return res.status(400).json({ error: 'Valid HTTPS web push endpoint and encryption keys are required' });
      }
    } else {
      if (!fcmToken) {
        return res.status(400).json({ error: 'Native push token is required' });
      }
      endpoint = `fcm:${fcmToken}`;
    }

    const ua = String(req.headers['user-agent'] || '').slice(0, 300);

    try {
      await db
        .insert(pushSubscriptions)
        .values({
          userId: me.id,
          platform,
          endpoint,
          p256dh: keys?.p256dh || '',
          auth: keys?.auth || '',
          fcmToken: fcmToken || '',
          userAgent: ua,
          updatedAt: new Date(),
        })
        .onConflictDoUpdate({
          target: [pushSubscriptions.userId, pushSubscriptions.endpoint],
          set: {
            platform,
            p256dh: keys?.p256dh || '',
            auth: keys?.auth || '',
            fcmToken: fcmToken || '',
            userAgent: ua,
            updatedAt: new Date(),
          },
        });

      return res.status(201).json({ subscribed: true, platform });
    } catch (err) {
      console.error('Push subscribe error:', err);
      return res.status(500).json({ error: 'Failed to save push subscription' });
    }
  });

  app.post('/api/push/unsubscribe', requireAuth, async (req: AuthRequest, res: Response) => {
    const me = req.currentUser!;
    const schema = z.object({
      endpoint: z.string().min(1).max(1000).optional(),
      fcmToken: z.string().min(1).max(1024).optional(),
    });
    const parsed = schema.safeParse(req.body || {});
    if (!parsed.success) {
      return res.status(400).json({ error: 'Invalid unsubscribe payload' });
    }

    const targetEndpoint =
      parsed.data.endpoint?.trim() ||
      (parsed.data.fcmToken?.trim() ? `fcm:${parsed.data.fcmToken.trim()}` : '');

    if (!targetEndpoint) {
      return res.status(400).json({ error: 'Endpoint or token is required' });
    }

    try {
      await db
        .delete(pushSubscriptions)
        .where(
          and(
            eq(pushSubscriptions.userId, me.id),
            eq(pushSubscriptions.endpoint, targetEndpoint)
          )
        );
      return res.json({ unsubscribed: true });
    } catch {
      return res.status(500).json({ error: 'Failed to remove push subscription' });
    }
  });
}

