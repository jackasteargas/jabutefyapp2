import { Haptics, ImpactStyle, NotificationType } from '@capacitor/haptics';
import { isNativeMobileApp } from './mobileRuntime';

function prefersReducedMotion(): boolean {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return false;
  try {
    return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  } catch {
    return false;
  }
}

export function triggerHapticLight(): void {
  if (prefersReducedMotion()) return;
  if (isNativeMobileApp()) {
    void Haptics.impact({ style: ImpactStyle.Light }).catch(() => {});
    return;
  }
  if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
    try {
      navigator.vibrate(8);
    } catch {
      // Ignore vibration blocks
    }
  }
}

export function triggerHapticMedium(): void {
  if (prefersReducedMotion()) return;
  if (isNativeMobileApp()) {
    void Haptics.impact({ style: ImpactStyle.Medium }).catch(() => {});
    return;
  }
  if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
    try {
      navigator.vibrate(14);
    } catch {
      // Ignore vibration blocks
    }
  }
}

export function triggerHapticSuccess(): void {
  if (prefersReducedMotion()) return;
  if (isNativeMobileApp()) {
    void Haptics.notification({ type: NotificationType.Success }).catch(() => {});
    return;
  }
  if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
    try {
      navigator.vibrate([10, 30, 14]);
    } catch {
      // Ignore vibration blocks
    }
  }
}

