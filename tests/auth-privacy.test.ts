import { describe, expect, it } from 'vitest';
import {
  extractAuthToken,
  hashPassword,
  parseCookies,
  verifyCookieCsrf,
  verifyPassword,
  signSessionToken,
  verifySessionToken,
} from '../src/server/auth.ts';
import type { Request } from 'express';
import {
  canCommentOnAuthorPost,
  canViewFriendsList,
  canViewPost,
  sanitizeUserPublic,
} from '../src/server/privacy.ts';
import { isSafeMediaOrHttpUrl } from '../src/server/helpers.ts';
import type { DbUser } from '../src/server/auth.ts';

function makeMockUser(overrides: Partial<DbUser> = {}): DbUser {
  const now = new Date();
  return {
    id: 1,
    uid: 'local:1',
    username: 'alex',
    email: 'alex@example.com',
    passwordHash: 'salt:secret_hash',
    firstName: 'Alex',
    lastName: 'Morgan',
    bio: 'Photographer',
    avatarUrl: '',
    coverUrl: '',
    dateOfBirth: null,
    location: 'London',
    workplace: '',
    education: '',
    website: '',
    role: 'user',
    status: 'active',
    isVerified: false,
    emailVerified: true,
    privacyPosts: 'friends',
    privacyFriendRequests: 'everyone',
    privacyFriendsList: 'friends',
    privacySearchable: true,
    privacyComments: 'everyone',
    showOnlineStatus: true,
    notifyLikes: true,
    notifyComments: true,
    notifyFriendRequests: true,
    notifyMessages: true,
    lastSeenAt: now,
    createdAt: now,
    updatedAt: now,
    ...overrides,
  };
}

describe('Authentication & Token Security', () => {
  it('hashes and verifies passwords with scrypt timing-safe comparison', () => {
    const hash = hashPassword('StrongPass123!');
    expect(hash).toContain(':');
    expect(verifyPassword('StrongPass123!', hash)).toBe(true);
    expect(verifyPassword('WrongPass123!', hash)).toBe(false);
  });

  it('signs and verifies HMAC session tokens and rejects tampered tokens', () => {
    const token = signSessionToken(42, 'local:abc', 3600);
    const payload = verifySessionToken(token);
    expect(payload).not.toBeNull();
    expect(payload?.userId).toBe(42);
    expect(payload?.uid).toBe('local:abc');

    const tampered = token.slice(0, -4) + 'XXXX';
    expect(verifySessionToken(tampered)).toBeNull();
  });

  it('rejects expired session tokens', () => {
    const expired = signSessionToken(10, 'local:exp', -10);
    expect(verifySessionToken(expired)).toBeNull();
  });

  it('extracts Bearer tokens and HttpOnly session cookies accurately', () => {
    const token = signSessionToken(7, 'local:cookie', 3600);
    expect(parseCookies(`foo=bar; kith_session=${encodeURIComponent(token)}`)).toEqual({
      foo: 'bar',
      kith_session: token,
    });

    const bearerReq = {
      headers: { authorization: `Bearer ${token}`, cookie: 'kith_session=other' },
    } as unknown as Request;
    expect(extractAuthToken(bearerReq)).toEqual({ token, source: 'bearer' });

    const cookieReq = {
      headers: { cookie: `kith_session=${encodeURIComponent(token)}` },
    } as unknown as Request;
    expect(extractAuthToken(cookieReq)).toEqual({ token, source: 'cookie' });
  });

  it('enforces CSRF protection for cookie-authenticated state mutations', () => {
    const blocked = {
      method: 'POST',
      headers: { host: 'app.example.com', origin: 'https://evil.example.com' },
    } as unknown as Request;
    expect(verifyCookieCsrf(blocked)).toBe(false);

    const sameOrigin = {
      method: 'POST',
      headers: { host: 'app.example.com', origin: 'https://app.example.com' },
    } as unknown as Request;
    expect(verifyCookieCsrf(sameOrigin)).toBe(true);

    const customHeader = {
      method: 'DELETE',
      headers: { 'x-requested-with': 'XMLHttpRequest' },
    } as unknown as Request;
    expect(verifyCookieCsrf(customHeader)).toBe(true);

    const safeGet = {
      method: 'GET',
      headers: {},
    } as unknown as Request;
    expect(verifyCookieCsrf(safeGet)).toBe(true);
  });
});

describe('Privacy & Sanitization Rules', () => {
  it('strips passwordHash and private email from public user summaries', () => {
    const user = makeMockUser();
    const summary = sanitizeUserPublic(user, new Set([1])) as unknown as Record<string, unknown>;
    expect(summary.passwordHash).toBeUndefined();
    expect(summary.email).toBeUndefined();
    expect(summary.isOnline).toBe(true);
    expect(summary.fullName).toBe('Alex Morgan');
    expect(summary.isVerified).toBe(false);
  });

  it('rejects fake verification symbols and digits in person names', async () => {
    const { validatePersonName, sanitizeOAuthPersonNames } = await import(
      '../src/lib/nameValidation.ts'
    );
    expect(validatePersonName('Alex', { required: true }).valid).toBe(true);
    expect(validatePersonName("O'Connor-Smith Jr.", { required: true }).valid).toBe(true);
    expect(validatePersonName('Alex ✓', { required: true }).valid).toBe(false);
    expect(validatePersonName('Alex ✅', { required: true }).valid).toBe(false);
    expect(validatePersonName('Alex123', { required: true }).valid).toBe(false);
    expect(sanitizeOAuthPersonNames('Alex ✓ Morgan ✔', 'alex@example.com')).toEqual({
      firstName: 'Alex',
      lastName: 'Morgan',
    });
  });

  it('hides online status when showOnlineStatus is false', () => {
    const user = makeMockUser({ showOnlineStatus: false });
    const summary = sanitizeUserPublic(user, new Set([1]));
    expect(summary.isOnline).toBe(false);
    expect(summary.lastSeenAt).toBe('');
  });

  it('enforces post audience and block boundaries', () => {
    const friendIds = new Set([2]);
    const blockedIds = new Set([3]);

    expect(
      canViewPost({
        viewerId: 1,
        authorId: 2,
        audience: 'friends',
        authorPrivacyPosts: 'friends',
        friendIds,
        blockedIds,
      })
    ).toBe(true);

    expect(
      canViewPost({
        viewerId: 1,
        authorId: 99,
        audience: 'friends',
        authorPrivacyPosts: 'friends',
        friendIds,
        blockedIds,
      })
    ).toBe(false);

    expect(
      canViewPost({
        viewerId: 1,
        authorId: 3,
        audience: 'public',
        authorPrivacyPosts: 'public',
        friendIds,
        blockedIds,
      })
    ).toBe(false);

    expect(
      canViewPost({
        viewerId: 1,
        authorId: 1,
        audience: 'only_me',
        authorPrivacyPosts: 'only_me',
        friendIds,
        blockedIds,
      })
    ).toBe(true);
  });

  it('enforces friends list and comment privacy settings', () => {
    const privateUser = makeMockUser({
      id: 5,
      privacyFriendsList: 'only_me',
      privacyComments: 'friends',
    });
    expect(canViewFriendsList(99, privateUser, new Set([5]), new Set())).toBe(false);
    expect(canViewFriendsList(5, privateUser, new Set(), new Set())).toBe(true);

    expect(canCommentOnAuthorPost(99, privateUser, new Set(), new Set())).toBe(false);
    expect(canCommentOnAuthorPost(99, privateUser, new Set([5]), new Set())).toBe(true);
  });

  it('rejects javascript: and traversal URLs while allowing safe media paths and https URLs', () => {
    expect(isSafeMediaOrHttpUrl('')).toBe(true);
    expect(isSafeMediaOrHttpUrl('/api/media/file/abc123.jpg')).toBe(true);
    expect(isSafeMediaOrHttpUrl('/src/assets/images/cover.jpg')).toBe(true);
    expect(isSafeMediaOrHttpUrl('https://example.com/photo.png')).toBe(true);
    expect(isSafeMediaOrHttpUrl('javascript:alert(1)')).toBe(false);
    expect(isSafeMediaOrHttpUrl('data:text/html,<script>alert(1)</script>')).toBe(false);
    expect(isSafeMediaOrHttpUrl('/api/media/file/../../etc/passwd')).toBe(false);
  });

  it('derives a stable signing secret from private server env vars when SESSION_SECRET is unset', () => {
    const prevSession = process.env.SESSION_SECRET;
    const prevDb = process.env.DATABASE_URL;
    try {
      delete process.env.SESSION_SECRET;
      process.env.DATABASE_URL = 'postgres://user:pass@db.example.com:5432/jabutefy';
      const tokenA = signSessionToken(99, 'local:stable', 3600);
      const verifiedA = verifySessionToken(tokenA);
      expect(verifiedA?.userId).toBe(99);
      expect(verifiedA?.uid).toBe('local:stable');
    } finally {
      if (prevSession === undefined) delete process.env.SESSION_SECRET;
      else process.env.SESSION_SECRET = prevSession;
      if (prevDb === undefined) delete process.env.DATABASE_URL;
      else process.env.DATABASE_URL = prevDb;
    }
  });
});

describe('Production Backend, Storage & Schema Safety', () => {
  it('validates Cloudflare R2 object keys and rejects path traversal', async () => {
    const { normalizeSafeR2ObjectKey } = await import('../src/server/media.ts');
    expect(normalizeSafeR2ObjectKey('42/17341234_abc.mp4')).toBe('42/17341234_abc.mp4');
    expect(normalizeSafeR2ObjectKey('/42/photo%20name.jpg')).toBeNull();
    expect(normalizeSafeR2ObjectKey('../../etc/passwd')).toBeNull();
    expect(normalizeSafeR2ObjectKey('42/../99/secret.png')).toBeNull();
    expect(normalizeSafeR2ObjectKey('42\\secret.png')).toBeNull();
    expect(normalizeSafeR2ObjectKey('')).toBeNull();
  });

  it('reports missing Cloudflare R2 configuration keys without throwing', async () => {
    const { getMissingR2ConfigKeys, isR2Configured } = await import('../src/server/storage.ts');
    const prev = {
      R2_ACCOUNT_ID: process.env.R2_ACCOUNT_ID,
      R2_ACCESS_KEY_ID: process.env.R2_ACCESS_KEY_ID,
      R2_SECRET_ACCESS_KEY: process.env.R2_SECRET_ACCESS_KEY,
      R2_BUCKET_NAME: process.env.R2_BUCKET_NAME,
    };
    try {
      delete process.env.R2_ACCOUNT_ID;
      delete process.env.R2_ACCESS_KEY_ID;
      delete process.env.R2_SECRET_ACCESS_KEY;
      delete process.env.R2_BUCKET_NAME;
      expect(isR2Configured()).toBe(false);
      expect(getMissingR2ConfigKeys()).toEqual([
        'R2_ACCOUNT_ID',
        'R2_ACCESS_KEY_ID',
        'R2_SECRET_ACCESS_KEY',
        'R2_BUCKET_NAME',
      ]);
    } finally {
      for (const [k, v] of Object.entries(prev)) {
        if (v === undefined) delete process.env[k];
        else process.env[k] = v;
      }
    }
  });

  it('includes all 41 PostgreSQL tables in supabase/schema.sql', async () => {
    const fs = await import('fs');
    const path = await import('path');
    const sqlText = fs.readFileSync(path.resolve(process.cwd(), 'supabase/schema.sql'), 'utf8');
    const tables = sqlText.match(/CREATE TABLE IF NOT EXISTS public\./g) || [];
    expect(tables.length).toBe(45);
    expect(sqlText).toContain('CREATE TABLE IF NOT EXISTS public.gift_bundles');
    expect(sqlText).toContain('CREATE TABLE IF NOT EXISTS public.gift_orders');
    expect(sqlText).toContain('CREATE TABLE IF NOT EXISTS public.creator_wallets');
    expect(sqlText).toContain('CREATE TABLE IF NOT EXISTS public.wallet_ledger');
    expect(sqlText).toContain('CREATE TABLE IF NOT EXISTS public.push_subscriptions');
    expect(sqlText).toContain('CREATE TABLE IF NOT EXISTS public.post_ratings');
  });

  it('reports accurate health and enforces real database mode without mock fallback under VERCEL=1', async () => {
    const http = await import('http');
    const { isDatabaseConfigured } = await import('../src/db/index.ts');
    const { createExpressApp } = await import('../src/server/app.ts');

    const prevVercel = process.env.VERCEL;
    process.env.VERCEL = '1';
    const app = await createExpressApp();
    const server = http.createServer(app);
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));

    try {
      const addr = server.address();
      const port = typeof addr === 'object' && addr ? addr.port : 0;
      const base = `http://127.0.0.1:${port}`;

      const healthRes = await fetch(`${base}/api/health`);
      expect(healthRes.status).toBe(200);
      const health = (await healthRes.json()) as Record<string, unknown>;
      expect(['ok', 'degraded']).toContain(health.status);
      expect(health.runtime).toBeUndefined();
      expect(health.databaseProvider).toBeUndefined();
      expect(health.storageProvider).toBeUndefined();

      const feedRes = await fetch(`${base}/api/posts/feed?filter=home&limit=15`);
      if (isDatabaseConfigured) {
        expect(feedRes.status).toBe(200);
        const feedData = (await feedRes.json()) as { posts: unknown[] };
        expect(Array.isArray(feedData.posts)).toBe(true);
      } else {
        expect(feedRes.status).toBe(503);
        const feedData = (await feedRes.json()) as { code: string; error: string };
        expect(feedData.code).toBe('DATABASE_NOT_CONFIGURED');
      }
    } finally {
      await new Promise<void>((resolve) => server.close(() => resolve()));
      if (prevVercel === undefined) delete process.env.VERCEL;
      else process.env.VERCEL = prevVercel;
    }
  }, 20_000);
});
