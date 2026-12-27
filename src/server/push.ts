import crypto from 'crypto';
import * as webPush from 'web-push';
import { eq, inArray } from 'drizzle-orm';
import { db } from '../db/index.ts';
import { pushSubscriptions } from '../db/schema.ts';

export interface PushDispatchPayload {
  title: string;
  body: string;
  url: string;
  tag?: string;
  icon?: string;
  type: string;
  entityType?: string;
  entityId?: number | null;
  actorUsername?: string;
}

interface FcmServiceAccount {
  projectId: string;
  clientEmail: string;
  privateKey: string;
}

let vapidConfiguredSignature = '';
let cachedFcmAccessToken: { token: string; expiresAt: number } | null = null;

export function getWebPushPublicKey(): string {
  return (process.env.VAPID_PUBLIC_KEY || process.env.VITE_VAPID_PUBLIC_KEY || '').trim();
}

function getWebPushPrivateKey(): string {
  return (process.env.VAPID_PRIVATE_KEY || '').trim();
}

function getWebPushSubject(): string {
  const raw = (process.env.VAPID_SUBJECT || '').trim();
  if (raw) return raw;
  const appUrl = (process.env.APP_URL || 'https://jabutefy.vercel.app').trim();
  return appUrl.startsWith('http') ? appUrl : 'mailto:support@jabutefy.com';
}

export function isWebPushConfigured(): boolean {
  return Boolean(getWebPushPublicKey() && getWebPushPrivateKey());
}

function ensureWebPushConfigured(): boolean {
  const publicKey = getWebPushPublicKey();
  const privateKey = getWebPushPrivateKey();
  if (!publicKey || !privateKey) return false;
  const subject = getWebPushSubject();
  const sig = `${subject}|${publicKey}|${privateKey}`;
  if (sig !== vapidConfiguredSignature) {
    webPush.setVapidDetails(subject, publicKey, privateKey);
    vapidConfiguredSignature = sig;
  }
  return true;
}

function loadFcmServiceAccount(): FcmServiceAccount | null {
  const rawJson = (process.env.FIREBASE_SERVICE_ACCOUNT_JSON || '').trim();
  if (rawJson) {
    try {
      const parsed = JSON.parse(rawJson) as {
        project_id?: string;
        client_email?: string;
        private_key?: string;
      };
      if (parsed.project_id && parsed.client_email && parsed.private_key) {
        return {
          projectId: parsed.project_id,
          clientEmail: parsed.client_email,
          privateKey: parsed.private_key.replace(/\\n/g, '\n'),
        };
      }
    } catch {
      return null;
    }
  }
  const projectId = (process.env.FCM_PROJECT_ID || '').trim();
  const clientEmail = (process.env.FCM_CLIENT_EMAIL || '').trim();
  const privateKey = (process.env.FCM_PRIVATE_KEY || '').trim().replace(/\\n/g, '\n');
  if (projectId && clientEmail && privateKey) {
    return { projectId, clientEmail, privateKey };
  }
  return null;
}

export function isFcmConfigured(): boolean {
  return loadFcmServiceAccount() !== null;
}

function base64UrlEncode(input: string | Buffer): string {
  return Buffer.from(input)
    .toString('base64')
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/g, '');
}

async function getFcmAccessToken(sa: FcmServiceAccount): Promise<string | null> {
  const now = Math.floor(Date.now() / 1000);
  if (cachedFcmAccessToken && cachedFcmAccessToken.expiresAt > now + 60) {
    return cachedFcmAccessToken.token;
  }
  const header = base64UrlEncode(JSON.stringify({ alg: 'RS256', typ: 'JWT' }));
  const claim = base64UrlEncode(
    JSON.stringify({
      iss: sa.clientEmail,
      scope: 'https://www.googleapis.com/auth/firebase.messaging',
      aud: 'https://oauth2.googleapis.com/token',
      iat: now,
      exp: now + 3600,
    })
  );
  const signingInput = `${header}.${claim}`;
  const signer = crypto.createSign('RSA-SHA256');
  signer.update(signingInput);
  signer.end();
  const signature = base64UrlEncode(signer.sign(sa.privateKey));
  const assertion = `${signingInput}.${signature}`;

  const res = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer',
      assertion,
    }),
  });
  if (!res.ok) return null;
  const data = (await res.json()) as { access_token?: string; expires_in?: number };
  if (!data.access_token) return null;
  cachedFcmAccessToken = {
    token: data.access_token,
    expiresAt: now + Number(data.expires_in || 3600),
  };
  return data.access_token;
}

export function buildPushDeepLink(params: {
  type: string;
  entityType?: string | null;
  entityId?: number | null;
  actorUsername?: string | null;
}): string {
  const { type, entityType, entityId, actorUsername } = params;
  if ((type === 'message' || entityType === 'conversation') && entityId) {
    return `/messages/${entityId}`;
  }
  if (type === 'message') return '/messages';
  if (
    (entityType === 'post' ||
      type === 'reaction' ||
      type === 'share' ||
      type === 'comment' ||
      type === 'comment_reply' ||
      type === 'mention') &&
    entityId
  ) {
    const needsComments = type === 'comment' || type === 'comment_reply' || type === 'mention';
    return needsComments ? `/post/${entityId}?comments=1` : `/post/${entityId}`;
  }
  if ((type === 'friend_request' || type === 'friend_accepted' || entityType === 'user') && actorUsername) {
    return `/@${encodeURIComponent(actorUsername)}`;
  }
  if (type === 'event_invite' || entityType === 'event') {
    return entityId ? `/events/${entityId}` : '/events';
  }
  return '/notifications';
}

export function shouldSendPushForUser(
  recipient: {
    notifyLikes?: boolean;
    notifyComments?: boolean;
    notifyFriendRequests?: boolean;
    notifyMessages?: boolean;
  },
  notificationType: string
): boolean {
  if (notificationType === 'message') return recipient.notifyMessages !== false;
  if (notificationType === 'reaction' || notificationType === 'share') {
    return recipient.notifyLikes !== false;
  }
  if (notificationType === 'comment' || notificationType === 'comment_reply' || notificationType === 'mention') {
    return recipient.notifyComments !== false;
  }
  if (notificationType === 'friend_request' || notificationType === 'friend_accepted') {
    return recipient.notifyFriendRequests !== false;
  }
  return true;
}

export async function dispatchPushToUser(
  userId: number,
  payload: PushDispatchPayload
): Promise<void> {
  const webReady = ensureWebPushConfigured();
  const fcmAccount = loadFcmServiceAccount();
  if (!webReady && !fcmAccount) return;

  const subs = await db
    .select()
    .from(pushSubscriptions)
    .where(eq(pushSubscriptions.userId, userId));

  if (subs.length === 0) return;

  const staleIds: number[] = [];
  const fcmToken = fcmAccount ? await getFcmAccessToken(fcmAccount).catch(() => null) : null;

  await Promise.allSettled(
    subs.map(async (sub) => {
      if (sub.platform === 'web' && webReady && sub.p256dh && sub.auth) {
        try {
          await webPush.sendNotification(
            {
              endpoint: sub.endpoint,
              keys: {
                p256dh: sub.p256dh,
                auth: sub.auth,
              },
            },
            JSON.stringify(payload),
            { TTL: 86_400 }
          );
        } catch (err: any) {
          const status = Number(err?.statusCode || 0);
          if (status === 404 || status === 410) {
            staleIds.push(sub.id);
          }
        }
        return;
      }

      if ((sub.platform === 'android' || sub.platform === 'ios') && fcmAccount && fcmToken && sub.fcmToken) {
        try {
          const res = await fetch(
            `https://fcm.googleapis.com/v1/projects/${fcmAccount.projectId}/messages:send`,
            {
              method: 'POST',
              headers: {
                'Content-Type': 'application/json',
                Authorization: `Bearer ${fcmToken}`,
              },
              body: JSON.stringify({
                message: {
                  token: sub.fcmToken,
                  notification: {
                    title: payload.title,
                    body: payload.body,
                  },
                  data: {
                    url: payload.url,
                    type: payload.type,
                    entityType: payload.entityType || '',
                    entityId: payload.entityId ? String(payload.entityId) : '',
                    actorUsername: payload.actorUsername || '',
                  },
                  android: {
                    priority: 'high',
                    notification: {
                      channel_id: 'jabutefy_default',
                      tag: payload.tag || payload.type,
                    },
                  },
                },
              }),
            }
          );
          if (res.status === 404 || res.status === 400) {
            const text = await res.text().catch(() => '');
            if (text.includes('UNREGISTERED') || text.includes('INVALID_ARGUMENT')) {
              staleIds.push(sub.id);
            }
          }
        } catch {
          // Non-fatal FCM failure
        }
      }
    })
  );

  if (staleIds.length > 0) {
    await db
      .delete(pushSubscriptions)
      .where(inArray(pushSubscriptions.id, staleIds))
      .catch(() => {});
  }
}

