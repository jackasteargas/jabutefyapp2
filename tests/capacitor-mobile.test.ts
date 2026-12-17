import http from 'http';
import express from 'express';
import { describe, expect, it } from 'vitest';
import {
  NATIVE_OAUTH_CALLBACK_URL,
  getFetchCredentials,
  getOAuthRedirectUrl,
  normalizeApiBaseUrl,
  resolveApiMediaTree,
  resolveApiUrl,
  resolveMediaUrl,
  resolveWsUrl,
} from '../src/lib/mobileRuntime.ts';
import { buildAllowedCorsOrigins, createCorsMiddleware } from '../src/server/cors.ts';

describe('Mobile Runtime & Web Preservation', () => {
  it('normalizes valid HTTP/HTTPS API base URLs and rejects invalid ones', () => {
    expect(normalizeApiBaseUrl('https://api.jabutefy.com///')).toBe('https://api.jabutefy.com');
    expect(normalizeApiBaseUrl('http://10.0.2.2:3000/')).toBe('http://10.0.2.2:3000');
    expect(normalizeApiBaseUrl('javascript:alert(1)')).toBe('');
    expect(normalizeApiBaseUrl('not-a-url')).toBe('');
    expect(normalizeApiBaseUrl('')).toBe('');
  });

  it('preserves 100% unchanged relative URLs and credentials on standard web builds', () => {
    const sample = {
      post: {
        id: 1,
        author: { avatarUrl: '/api/media/file/avatar.jpg' },
        media: [{ url: '/api/media/file/video.mp4', thumbnailUrl: '/api/media/file/thumb.jpg' }],
      },
    };

    expect(resolveApiUrl('/api/posts/feed', '', false)).toBe('/api/posts/feed');
    expect(resolveMediaUrl('/api/media/file/avatar.jpg', '', false)).toBe(
      '/api/media/file/avatar.jpg'
    );
    expect(resolveApiMediaTree(sample, '', false)).toBe(sample);
    expect(
      resolveWsUrl('tok123', '', false, { protocol: 'https:', host: 'jabutefy.example.com' })
    ).toBe('wss://jabutefy.example.com/ws?token=tok123');
    expect(getFetchCredentials('', false)).toBe('same-origin');
    expect(getOAuthRedirectUrl(false, 'https://jabutefy.example.com')).toBe(
      'https://jabutefy.example.com'
    );
  });

  it('resolves remote API, media, WebSocket, and OAuth callback URLs inside Capacitor', () => {
    const apiBase = 'https://api.jabutefy.com';

    expect(resolveApiUrl('/api/auth/login', apiBase, true)).toBe(
      'https://api.jabutefy.com/api/auth/login'
    );
    // Bundled local assets remain relative inside the APK
    expect(resolveApiUrl('/assets/aistudio/logo.png', apiBase, true)).toBe(
      '/assets/aistudio/logo.png'
    );
    expect(resolveMediaUrl('/api/media/file/clip.mp4', apiBase, true)).toBe(
      'https://api.jabutefy.com/api/media/file/clip.mp4'
    );

    const payload = {
      user: { avatarUrl: '/api/media/file/u1.png', coverUrl: '/src/assets/cover.jpg' },
      posts: [{ media: [{ url: '/api/media/file/p1.mp4' }] }],
    };
    const resolved = resolveApiMediaTree(payload, apiBase, true);
    expect(resolved.user.avatarUrl).toBe('https://api.jabutefy.com/api/media/file/u1.png');
    expect(resolved.user.coverUrl).toBe('/src/assets/cover.jpg');
    expect(resolved.posts[0].media[0].url).toBe('https://api.jabutefy.com/api/media/file/p1.mp4');

    expect(resolveWsUrl('abc', apiBase, true)).toBe('wss://api.jabutefy.com/ws?token=abc');
    expect(getFetchCredentials(apiBase, true)).toBe('omit');
    expect(getOAuthRedirectUrl(true, 'https://localhost')).toBe(NATIVE_OAUTH_CALLBACK_URL);
  });
});

describe('Capacitor Backend CORS Allowlist', () => {
  it('allows Capacitor WebView origins and configured domains without wildcard', async () => {
    const origins = buildAllowedCorsOrigins({
      APP_URL: 'https://jabutefy.example.com',
      ALLOWED_ORIGINS: 'https://staging.jabutefy.example.com',
    });
    expect(origins.has('https://localhost')).toBe(true);
    expect(origins.has('capacitor://localhost')).toBe(true);
    expect(origins.has('https://jabutefy.example.com')).toBe(true);
    expect(origins.has('https://staging.jabutefy.example.com')).toBe(true);
    expect(origins.has('*')).toBe(false);

    const app = express();
    app.use(
      createCorsMiddleware({
        APP_URL: 'https://jabutefy.example.com',
      })
    );
    app.get('/api/ping', (_req, res) => res.json({ ok: true }));

    const server = http.createServer(app);
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));

    try {
      const addr = server.address();
      const port = typeof addr === 'object' && addr ? addr.port : 0;
      const base = `http://127.0.0.1:${port}`;

      const preflightAllowed = await fetch(`${base}/api/ping`, {
        method: 'OPTIONS',
        headers: { Origin: 'https://localhost' },
      });
      expect(preflightAllowed.status).toBe(204);
      expect(preflightAllowed.headers.get('access-control-allow-origin')).toBe('https://localhost');
      expect(preflightAllowed.headers.get('access-control-allow-credentials')).toBe('true');
      expect(preflightAllowed.headers.get('access-control-allow-headers')).toContain('Range');
      expect(preflightAllowed.headers.get('access-control-expose-headers')).toContain('Content-Range');

      const preflightBlocked = await fetch(`${base}/api/ping`, {
        method: 'OPTIONS',
        headers: { Origin: 'https://evil.example.net' },
      });
      expect(preflightBlocked.status).toBe(403);
      expect(preflightBlocked.headers.get('access-control-allow-origin')).toBeNull();

      const preflightLoopbackPort = await fetch(`${base}/api/ping`, {
        method: 'OPTIONS',
        headers: { Origin: 'http://localhost:5173' },
      });
      expect(preflightLoopbackPort.status).toBe(204);
      expect(preflightLoopbackPort.headers.get('access-control-allow-origin')).toBe(
        'http://localhost:5173'
      );
    } finally {
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  });

  it('detects missing API base URL only in bundled native Capacitor builds, not live server.url APKs', async () => {
    const {
      isBundledCapacitorOrigin,
      isMissingNativeApiBaseUrl,
      shouldUseRemoteApiOrigin,
    } = await import('../src/lib/mobileRuntime.ts');

    expect(isBundledCapacitorOrigin('https://localhost')).toBe(true);
    expect(isBundledCapacitorOrigin('capacitor://localhost')).toBe(true);
    expect(isBundledCapacitorOrigin('https://jabutefy.com')).toBe(false);
    expect(isBundledCapacitorOrigin('http://10.0.2.2:3000')).toBe(false);

    // Bundled native APK without VITE_API_BASE_URL still warns
    expect(isMissingNativeApiBaseUrl('', false)).toBe(false);
    expect(isMissingNativeApiBaseUrl('', true, 'https://localhost')).toBe(true);
    expect(isMissingNativeApiBaseUrl('https://api.jabutefy.com', true, 'https://localhost')).toBe(false);

    // Live hosted Capacitor APK (server.url) works with empty VITE_API_BASE_URL and uses same-origin calls
    expect(isMissingNativeApiBaseUrl('', true, 'https://jabutefy.com')).toBe(false);
    expect(shouldUseRemoteApiOrigin('https://jabutefy.com', true, 'https://jabutefy.com')).toBe(false);
    expect(getFetchCredentials('', true, 'https://jabutefy.com')).toBe('same-origin');
    expect(getFetchCredentials('https://jabutefy.com', true, 'https://jabutefy.com')).toBe('same-origin');
  });

  it('activates capacitor-android styling classes only on native Android APK', async () => {
    const { isAndroidNativeApp, syncNativeRootClasses } = await import('../src/lib/mobileRuntime.ts');

    const classes = new Set<string>();
    const fakeDoc = {
      documentElement: {
        classList: {
          toggle: (name: string, force?: boolean) => {
            if (force) classes.add(name);
            else classes.delete(name);
            return classes.has(name);
          },
        },
      },
    } as unknown as Document;

    expect(isAndroidNativeApp(false, 'web')).toBe(false);
    expect(isAndroidNativeApp(false, 'android')).toBe(false);
    expect(isAndroidNativeApp(true, 'ios')).toBe(false);
    expect(isAndroidNativeApp(true, 'android')).toBe(true);

    // Web browser receives zero native styling classes
    syncNativeRootClasses(fakeDoc, false, 'web');
    expect(classes.has('capacitor-native')).toBe(false);
    expect(classes.has('capacitor-android')).toBe(false);

    // Android APK activates native readability and layout classes
    syncNativeRootClasses(fakeDoc, true, 'android');
    expect(classes.has('capacitor-native')).toBe(true);
    expect(classes.has('capacitor-android')).toBe(true);
  });

  it('defaults UI display scale to medium and syncs root data-ui-scale across presets', async () => {
    const {
      isValidUiScalePreset,
      loadUiScalePreset,
      saveUiScalePreset,
      syncUiScaleAttribute,
    } = await import('../src/lib/mobileRuntime.ts');

    const store = new Map<string, string>();
    const fakeStorage = {
      getItem: (key: string) => store.get(key) ?? null,
      setItem: (key: string, val: string) => {
        store.set(key, val);
      },
    };
    const fakeDoc = {
      documentElement: {
        dataset: {} as Record<string, string>,
      },
    } as unknown as Document;

    expect(isValidUiScalePreset('small')).toBe(true);
    expect(isValidUiScalePreset('medium')).toBe(true);
    expect(isValidUiScalePreset('large')).toBe(true);
    expect(isValidUiScalePreset('xlarge')).toBe(true);
    expect(isValidUiScalePreset('tiny')).toBe(false);

    // Defaults to medium when unset or invalid
    expect(loadUiScalePreset(fakeStorage)).toBe('medium');
    store.set('jabutefy_ui_scale', 'invalid');
    expect(loadUiScalePreset(fakeStorage)).toBe('medium');

    // Syncs and persists selected scale
    expect(saveUiScalePreset('large', fakeStorage, fakeDoc)).toBe('large');
    expect(loadUiScalePreset(fakeStorage)).toBe('large');
    expect(fakeDoc.documentElement.dataset.uiScale).toBe('large');

    syncUiScaleAttribute(fakeDoc, 'xlarge');
    expect(fakeDoc.documentElement.dataset.uiScale).toBe('xlarge');
  });
});
