import { PushNotifications } from '@capacitor/push-notifications';
import { apiFetch } from './api';
import { parseAppUrl } from './appRoutes';
import { getNativePlatformName, isBundledCapacitorOrigin, isNativeMobileApp } from './mobileRuntime';
import { resolveNotificationRoute } from './notificationRoute';
import { useAppStore } from '../store/useAppStore';

export type PushSupportState =
  | 'unsupported'
  | 'unconfigured'
  | 'prompt'
  | 'granted'
  | 'denied';

const NATIVE_PUSH_TOKEN_KEY = 'jabutefy_native_fcm_token';
let nativeListenersRegistered = false;
let webSwMessageRegistered = false;

function urlBase64ToUint8Array(base64String: string): Uint8Array<ArrayBuffer> {
  const padding = '='.repeat((4 - (base64String.length % 4)) % 4);
  const base64 = (base64String + padding).replace(/-/g, '+').replace(/_/g, '/');
  const rawData = window.atob(base64);
  const buffer = new ArrayBuffer(rawData.length);
  const outputArray = new Uint8Array(buffer);
  for (let i = 0; i < rawData.length; ++i) {
    outputArray[i] = rawData.charCodeAt(i);
  }
  return outputArray;
}

function getSavedNativeToken(): string {
  try {
    return window.localStorage.getItem(NATIVE_PUSH_TOKEN_KEY) || '';
  } catch {
    return '';
  }
}

function saveNativeToken(token: string): void {
  try {
    if (token) window.localStorage.setItem(NATIVE_PUSH_TOKEN_KEY, token);
    else window.localStorage.removeItem(NATIVE_PUSH_TOKEN_KEY);
  } catch {
    // Ignore storage errors
  }
}

async function fetchPushServerConfig(): Promise<{
  webPushEnabled: boolean;
  vapidPublicKey: string | null;
  fcmEnabled: boolean;
}> {
  try {
    return await apiFetch<{
      webPushEnabled: boolean;
      vapidPublicKey: string | null;
      fcmEnabled: boolean;
    }>('/api/push/config');
  } catch {
    return { webPushEnabled: false, vapidPublicKey: null, fcmEnabled: false };
  }
}

function routeFromPushData(data: Record<string, unknown> | undefined): void {
  if (!data) return;
  const rawUrl = typeof data.url === 'string' ? data.url : '';
  if (rawUrl) {
    const parsed = parseAppUrl(rawUrl);
    if (parsed) {
      useAppStore.getState().navigate(parsed.nav, parsed.opts);
      return;
    }
  }
  const type = typeof data.type === 'string' ? data.type : '';
  const entityType = typeof data.entityType === 'string' ? data.entityType : '';
  const entityId = data.entityId ? Number(data.entityId) : null;
  const actorUsername = typeof data.actorUsername === 'string' ? data.actorUsername : null;
  const target = resolveNotificationRoute({
    type,
    entityType,
    entityId: entityId && Number.isInteger(entityId) ? entityId : null,
    actor: actorUsername ? { username: actorUsername } : null,
  });
  useAppStore.getState().navigate(target.nav, target.opts);
}

/** Sets up click/open listeners for both Web Push (SW messages) and Native FCM notifications. */
export function initPushNotificationListeners(): void {
  if (typeof window === 'undefined') return;

  if (!webSwMessageRegistered && 'serviceWorker' in navigator) {
    webSwMessageRegistered = true;
    navigator.serviceWorker.addEventListener('message', (event) => {
      const payload = event.data as { type?: string; url?: string } | null;
      if (payload?.type === 'JABUTEFY_OPEN_URL' && payload.url) {
        const parsed = parseAppUrl(payload.url);
        if (parsed) {
          useAppStore.getState().navigate(parsed.nav, parsed.opts);
        }
      }
    });
  }

  if (isNativeMobileApp() && !nativeListenersRegistered) {
    nativeListenersRegistered = true;
    const platform = getNativePlatformName() === 'ios' ? 'ios' : 'android';

    void PushNotifications.createChannel({
      id: 'jabutefy_default',
      name: 'jabutefy Activity',
      description: 'Messages, replies, reactions, and friend requests',
      importance: 4,
      visibility: 1,
      vibration: true,
    }).catch(() => {});

    void PushNotifications.addListener('registration', (token) => {
      if (!token?.value) return;
      saveNativeToken(token.value);
      if (!useAppStore.getState().token) return;
      void apiFetch('/api/push/subscribe', {
        method: 'POST',
        body: JSON.stringify({
          platform,
          fcmToken: token.value,
        }),
      }).catch(() => {});
    }).catch(() => {});

    void PushNotifications.addListener('registrationError', () => {
      // Silently ignore when Firebase google-services.json isn't present in the binary yet
    }).catch(() => {});

    void PushNotifications.addListener('pushNotificationActionPerformed', (action) => {
      routeFromPushData(action.notification?.data as Record<string, unknown> | undefined);
    }).catch(() => {});
  }
}

export async function getPushStatus(): Promise<{
  state: PushSupportState;
  subscribed: boolean;
  platform: 'web' | 'android' | 'ios';
}> {
  if (typeof window === 'undefined') {
    return { state: 'unsupported', subscribed: false, platform: 'web' };
  }

  if (isNativeMobileApp()) {
    const platform = getNativePlatformName() === 'ios' ? 'ios' : 'android';
    try {
      const config = await fetchPushServerConfig();
      const perm = await PushNotifications.checkPermissions();
      const receive = perm.receive;
      if (!config.fcmEnabled && receive !== 'granted') {
        return { state: 'unconfigured', subscribed: false, platform };
      }
      if (receive === 'denied') return { state: 'denied', subscribed: false, platform };
      if (receive === 'granted') {
        return { state: 'granted', subscribed: Boolean(getSavedNativeToken()), platform };
      }
      return { state: 'prompt', subscribed: false, platform };
    } catch {
      return { state: 'unsupported', subscribed: false, platform };
    }
  }

  if (
    !('Notification' in window) ||
    !('serviceWorker' in navigator) ||
    !('PushManager' in window) ||
    isBundledCapacitorOrigin()
  ) {
    return { state: 'unsupported', subscribed: false, platform: 'web' };
  }

  const config = await fetchPushServerConfig();
  if (!config.webPushEnabled || !config.vapidPublicKey) {
    return { state: 'unconfigured', subscribed: false, platform: 'web' };
  }

  if (Notification.permission === 'denied') {
    return { state: 'denied', subscribed: false, platform: 'web' };
  }

  try {
    const reg = await navigator.serviceWorker.ready;
    const sub = await reg.pushManager.getSubscription();
    if (Notification.permission === 'granted' && sub) {
      return { state: 'granted', subscribed: true, platform: 'web' };
    }
  } catch {
    // Ignore PushManager check failure
  }

  return {
    state: Notification.permission === 'granted' ? 'granted' : 'prompt',
    subscribed: false,
    platform: 'web',
  };
}

export async function enablePushNotifications(): Promise<{
  ok: boolean;
  reason?: string;
}> {
  if (!useAppStore.getState().token) {
    return { ok: false, reason: 'Sign in first to enable notifications.' };
  }

  if (isNativeMobileApp()) {
    try {
      const perm = await PushNotifications.requestPermissions();
      if (perm.receive !== 'granted') {
        return {
          ok: false,
          reason: 'Notification permission was denied. Enable notifications in Android settings.',
        };
      }
      await PushNotifications.register();
      return { ok: true };
    } catch {
      return {
        ok: false,
        reason: 'Push notifications require Firebase configuration (google-services.json) in the APK.',
      };
    }
  }

  if (!('Notification' in window) || !('serviceWorker' in navigator) || !('PushManager' in window)) {
    return { ok: false, reason: 'Push notifications are not supported in this browser.' };
  }

  const config = await fetchPushServerConfig();
  if (!config.webPushEnabled || !config.vapidPublicKey) {
    return {
      ok: false,
      reason: 'Web push is not configured on the server yet (missing VAPID keys).',
    };
  }

  const permission = await Notification.requestPermission();
  if (permission !== 'granted') {
    return {
      ok: false,
      reason: 'Notification permission was blocked. Allow notifications in browser site settings.',
    };
  }

  try {
    const reg = await navigator.serviceWorker.ready;
    let sub = await reg.pushManager.getSubscription();
    if (!sub) {
      sub = await reg.pushManager.subscribe({
        userVisibleOnly: true,
        applicationServerKey: urlBase64ToUint8Array(config.vapidPublicKey),
      });
    }
    const json = sub.toJSON();
    await apiFetch('/api/push/subscribe', {
      method: 'POST',
      body: JSON.stringify({
        platform: 'web',
        endpoint: json.endpoint,
        keys: {
          p256dh: json.keys?.p256dh || '',
          auth: json.keys?.auth || '',
        },
      }),
    });
    return { ok: true };
  } catch (err: any) {
    return { ok: false, reason: err?.message || 'Unable to enable push notifications.' };
  }
}

export async function disablePushNotifications(): Promise<void> {
  if (isNativeMobileApp()) {
    const token = getSavedNativeToken();
    if (token) {
      await apiFetch('/api/push/unsubscribe', {
        method: 'POST',
        body: JSON.stringify({ fcmToken: token }),
      }).catch(() => {});
      saveNativeToken('');
    }
    return;
  }

  if (typeof window === 'undefined' || !('serviceWorker' in navigator)) return;
  try {
    const reg = await navigator.serviceWorker.ready;
    const sub = await reg.pushManager.getSubscription();
    if (sub) {
      await apiFetch('/api/push/unsubscribe', {
        method: 'POST',
        body: JSON.stringify({ endpoint: sub.endpoint }),
      }).catch(() => {});
      await sub.unsubscribe().catch(() => {});
    }
  } catch {
    // Ignore unsubscribe errors
  }
}

/** Silently re-syncs existing granted push subscriptions after sign-in/refresh without prompting. */
export async function syncGrantedPushSubscription(): Promise<void> {
  if (typeof window === 'undefined' || !useAppStore.getState().token) return;

  if (isNativeMobileApp()) {
    try {
      const perm = await PushNotifications.checkPermissions();
      if (perm.receive === 'granted') {
        await PushNotifications.register();
      }
    } catch {
      // Ignore native push check errors when Firebase isn't bundled yet
    }
    return;
  }

  if (
    !('Notification' in window) ||
    Notification.permission !== 'granted' ||
    !('serviceWorker' in navigator) ||
    !('PushManager' in window) ||
    isBundledCapacitorOrigin()
  ) {
    return;
  }

  try {
    const config = await fetchPushServerConfig();
    if (!config.webPushEnabled || !config.vapidPublicKey) return;
    const reg = await navigator.serviceWorker.ready;
    const sub =
      (await reg.pushManager.getSubscription()) ??
      (await reg.pushManager.subscribe({
        userVisibleOnly: true,
        applicationServerKey: urlBase64ToUint8Array(config.vapidPublicKey),
      }));
    const json = sub.toJSON();
    if (!json.endpoint || !json.keys?.p256dh || !json.keys?.auth) return;
    await apiFetch('/api/push/subscribe', {
      method: 'POST',
      body: JSON.stringify({
        platform: 'web',
        endpoint: json.endpoint,
        keys: {
          p256dh: json.keys.p256dh,
          auth: json.keys.auth,
        },
      }),
    });
  } catch {
    // Non-fatal silent push sync error
  }
}

