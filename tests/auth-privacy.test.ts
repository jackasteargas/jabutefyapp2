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
});
