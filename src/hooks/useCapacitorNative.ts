import { useEffect } from 'react';
import { App as CapApp } from '@capacitor/app';
import { Browser } from '@capacitor/browser';
import { SplashScreen } from '@capacitor/splash-screen';
import { StatusBar, Style } from '@capacitor/status-bar';
import { apiFetch } from '../lib/api';
import { parseAppUrl } from '../lib/appRoutes';
import { isNativeMobileApp, syncNativeRootClasses } from '../lib/mobileRuntime';
import { getOrCreateSupabaseClient } from '../lib/supabase';
import { useAppStore } from '../store/useAppStore';

export function useCapacitorNative() {
  const darkMode = useAppStore((s) => s.darkMode);
  const authReady = useAppStore((s) => s.authReady);

  // Dismiss native splash cleanly once auth bootstrap completes
  useEffect(() => {
    if (!isNativeMobileApp() || !authReady) return;
    void SplashScreen.hide({ fadeOutDuration: 200 }).catch(() => {});
  }, [authReady]);

  // Sync Android/iOS status bar appearance & root native styling classes (no-op on web)
  useEffect(() => {
    syncNativeRootClasses();
    if (!isNativeMobileApp()) return;
    try {
      void StatusBar.setOverlaysWebView({ overlay: true }).catch(() => {});
      void StatusBar.setStyle({
        style: darkMode ? Style.Dark : Style.Light,
      }).catch(() => {});
      void StatusBar.setBackgroundColor({
        color: darkMode ? '#000000' : '#EFF4FA',
      }).catch(() => {});
      void StatusBar.show().catch(() => {});
    } catch {
      // Ignore if plugin is unavailable
    }
  }, [darkMode]);

  // Wire hardware back button & OAuth deep links exclusively on native Capacitor
  useEffect(() => {
    if (!isNativeMobileApp()) return;

    let disposed = false;
    let backHandle: { remove: () => Promise<void> } | null = null;
    let urlHandle: { remove: () => Promise<void> } | null = null;
    let resumeHandle: { remove: () => Promise<void> } | null = null;

    const setupListeners = async () => {
      try {
        const backListener = await CapApp.addListener('backButton', ({ canGoBack }) => {
          const state = useAppStore.getState();

          if (state.authModalOpen) {
            state.closeAuthModal();
            return;
          }
          if (state.inspectPostId !== null) {
            state.closePostInspector();
            return;
          }
          if (typeof document !== 'undefined' && document.querySelector('[role="dialog"], [aria-modal="true"]')) {
            window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
            return;
          }
          if (state.activeNav === 'create') {
            state.closeCreate();
            return;
          }
          if (state.activeNav === 'menu') {
            state.toggleMobileMenu();
            return;
          }
          if (state.activeNav === 'reels') {
            state.leaveReels();
            return;
          }
          if (state.navHistory.length > 0 || state.activeNav !== 'home') {
            state.goBack();
            return;
          }
          if (canGoBack) {
            window.history.back();
            return;
          }
          void CapApp.exitApp().catch(() => {});
        });

        if (disposed) {
          await backListener.remove();
        } else {
          backHandle = backListener;
        }
      } catch {
        // Ignore listener registration errors
      }

      try {
        const urlListener = await CapApp.addListener('appUrlOpen', async ({ url }) => {
          if (!url) return;
          try {
            const parsed = new URL(url);
            const code = parsed.searchParams.get('code');
            const hashParams = new URLSearchParams(parsed.hash.replace(/^#/, ''));
            const accessToken = hashParams.get('access_token');
            const refreshToken = hashParams.get('refresh_token');
            const oauthError =
              parsed.searchParams.get('error_description') ||
              hashParams.get('error_description') ||
              parsed.searchParams.get('error') ||
              hashParams.get('error');

            if (oauthError) {
              void Browser.close().catch(() => {});
              useAppStore.getState().openAuthModal(`Sign-in error: ${oauthError}`);
              return;
            }
            if (!code && !accessToken) {
              if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
                const route = parseAppUrl(parsed.pathname + parsed.search);
                if (route) {
                  useAppStore.getState().navigate(route.nav, route.opts);
                }
              }
              return;
            }

            void Browser.close().catch(() => {});

            let client = getOrCreateSupabaseClient();
            if (!client) {
              const providers = await apiFetch<{
                supabaseUrl?: string;
                supabaseAnonKey?: string;
              }>('/api/auth/providers');
              client = getOrCreateSupabaseClient(providers.supabaseUrl, providers.supabaseAnonKey);
            }
            if (!client) return;

            if (code) {
              await client.auth.exchangeCodeForSession(code);
            } else if (accessToken && refreshToken) {
              await client.auth.setSession({
                access_token: accessToken,
                refresh_token: refreshToken,
              });
            }
          } catch {
            // Ignore malformed deep link URLs
          }
        });

        if (disposed) {
          await urlListener.remove();
        } else {
          urlHandle = urlListener;
        }
      } catch {
        // Ignore deep link registration errors
      }
      try {
        const resumeListener = await CapApp.addListener('resume', () => {
          void StatusBar.setOverlaysWebView({ overlay: true }).catch(() => {});
          void StatusBar.show().catch(() => {});
        });

        if (disposed) {
          await resumeListener.remove();
        } else {
          resumeHandle = resumeListener;
        }
      } catch {
        // Ignore resume listener registration errors
      }
    };

    void setupListeners();

    return () => {
      disposed = true;
      if (backHandle) {
        void backHandle.remove().catch(() => {});
      }
      if (urlHandle) {
        void urlHandle.remove().catch(() => {});
      }
      if (resumeHandle) {
        void resumeHandle.remove().catch(() => {});
      }
    };
  }, []);
}
