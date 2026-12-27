import { Share } from '@capacitor/share';
import { isNativeMobileApp } from './mobileRuntime';
import { triggerHapticLight } from './haptics';

export interface SharePayload {
  title: string;
  text?: string;
  url: string;
  dialogTitle?: string;
}

export async function shareContentNativeOrWeb(
  payload: SharePayload
): Promise<'shared' | 'copied' | 'cancelled' | 'failed'> {
  triggerHapticLight();

  if (isNativeMobileApp()) {
    try {
      await Share.share({
        title: payload.title,
        text: payload.text || payload.title,
        url: payload.url,
        dialogTitle: payload.dialogTitle || 'Share via',
      });
      return 'shared';
    } catch (err: any) {
      const msg = String(err?.message || '').toLowerCase();
      if (msg.includes('cancel') || msg.includes('dismiss')) {
        return 'cancelled';
      }
      // Fall through to Web Share / clipboard if native plugin unavailable
    }
  }

  if (typeof navigator !== 'undefined' && typeof navigator.share === 'function') {
    try {
      await navigator.share({
        title: payload.title,
        text: payload.text,
        url: payload.url,
      });
      return 'shared';
    } catch (err: any) {
      if (err?.name === 'AbortError') return 'cancelled';
    }
  }

  if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
    try {
      await navigator.clipboard.writeText(payload.url);
      return 'copied';
    } catch {
      return 'failed';
    }
  }

  return 'failed';
}

