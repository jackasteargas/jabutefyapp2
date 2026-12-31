import crypto from 'crypto';
import type { Express, Response } from 'express';
import { eq, or } from 'drizzle-orm';
import { z } from 'zod';
import { db } from '../../db/index.ts';
import { userPreferences, users } from '../../db/schema.ts';
import {
  clearSessionCookie,
  extractAuthToken,
  generateUniqueUsername,
  hashPassword,
  loadUserPermissions,
  verifyPassword,
  verifyTokenAndLoadUser,
  setSessionCookie,
  signSessionToken,
  upsertSupabaseUserWithMeta,
  optionalAuth,
  requireAuth,
  rateLimit,
  type AuthRequest,
} from '../auth.ts';
import { sanitizeSelfUser } from '../privacy.ts';
import { isSafeMediaOrHttpUrl } from '../helpers.ts';
import { validatePersonName } from '../../lib/nameValidation.ts';

const personFirstNameSchema = z.string().superRefine((val, ctx) => {
  const res = validatePersonName(val, { required: true, label: 'First name', maxLength: 60 });
  if (!res.valid) {
    ctx.addIssue({ code: z.ZodIssueCode.custom, message: res.error || 'Invalid first name' });
  }
});

const personLastNameSchema = z.string().superRefine((val, ctx) => {
  const res = validatePersonName(val, { required: false, label: 'Last name', maxLength: 60 });
  if (!res.valid) {
    ctx.addIssue({ code: z.ZodIssueCode.custom, message: res.error || 'Invalid last name' });
  }
});

const registerSchema = z.object({
  email: z.string().email().max(180),
  password: z.string().min(8).max(128),
  username: z
    .string()
    .min(3)
    .max(30)
    .regex(/^[a-zA-Z0-9_]+$/, 'Username may only contain letters, numbers, and underscores'),
  firstName: personFirstNameSchema,
  lastName: personLastNameSchema.optional().default(''),
  dateOfBirth: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/)
    .optional()
    .nullable(),
});

const loginSchema = z.object({
  identifier: z.string().min(1).max(180),
  password: z.string().min(1).max(128),
  reactivate: z.boolean().optional().default(false),
});

const updateProfileSchema = z.object({
  firstName: personFirstNameSchema.optional(),
  lastName: personLastNameSchema.optional(),
  username: z
    .string()
    .min(3)
    .max(30)
    .regex(/^[a-zA-Z0-9_]+$/, 'Username may only contain letters, numbers, and underscores')
    .optional(),
  bio: z.string().max(500).optional(),
  avatarUrl: z
    .string()
    .max(500)
    .refine(isSafeMediaOrHttpUrl, 'Avatar URL must be a valid media path or http(s) URL')
    .optional(),
  coverUrl: z
    .string()
    .max(500)
    .refine(isSafeMediaOrHttpUrl, 'Cover URL must be a valid media path or http(s) URL')
    .optional(),
  dateOfBirth: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable().optional(),
  location: z.string().max(120).optional(),
  workplace: z.string().max(120).optional(),
  education: z.string().max(120).optional(),
  website: z.string().max(200).optional(),
  privacyPosts: z.enum(['public', 'friends', 'only_me']).optional(),
  privacyFriendRequests: z.enum(['everyone', 'friends_of_friends']).optional(),
  privacyFriendsList: z.enum(['public', 'friends', 'only_me']).optional(),
  privacySearchable: z.boolean().optional(),
  privacyComments: z.enum(['everyone', 'friends']).optional(),
  showOnlineStatus: z.boolean().optional(),
  notifyLikes: z.boolean().optional(),
  notifyComments: z.boolean().optional(),
  notifyFriendRequests: z.boolean().optional(),
  notifyMessages: z.boolean().optional(),
});

let cachedGoogleProviderStatus: { checkedAt: number; enabled: boolean } | null = null;

function pickValidAuthEnv(candidates: Array<string | undefined>): string {
  for (const raw of candidates) {
    const t = (raw || '').trim();
    if (!t) continue;
    const u = t.toUpperCase();
    if (u.includes('YOUR_SUPABASE_') || u.includes('PLACEHOLDER')) continue;
    return t;
  }
  return '';
}

function isDatabaseConnectionFailure(err: unknown): boolean {
  const code = String((err as { code?: string })?.code || '');
  const msg = String((err as { message?: string })?.message || '').toLowerCase();
  return (
    code === '28P01' ||
    code === 'ECONNREFUSED' ||
    code === 'ENOTFOUND' ||
    msg.includes('password authentication failed') ||
    msg.includes('getaddrinfo') ||
    msg.includes('connect econnrefused')
  );
}

export function registerAuthRoutes(app: Express) {
  app.get('/api/auth/providers', async (_req, res: Response) => {
    const supabaseUrl = pickValidAuthEnv([
      process.env.SUPABASE_URL,
      process.env.VITE_SUPABASE_URL,
      process.env.NEXT_PUBLIC_SUPABASE_URL,
    ])
      .replace(/\/rest\/v1\/?$/i, '')
      .replace(/\/+$/, '');
    const supabaseAnon = pickValidAuthEnv([
      process.env.SUPABASE_ANON_KEY,
      process.env.VITE_SUPABASE_ANON_KEY,
      process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY,
      process.env.VITE_SUPABASE_PUBLISHABLE_KEY,
    ]);

    const configured = Boolean(supabaseUrl && supabaseAnon);
    let googleProviderReady = false;

    if (configured) {
      const now = Date.now();
      if (cachedGoogleProviderStatus && now - cachedGoogleProviderStatus.checkedAt < 60_000) {
        googleProviderReady = cachedGoogleProviderStatus.enabled;
      } else {
        try {
          const settingsRes = await fetch(`${supabaseUrl}/auth/v1/settings`, {
            headers: { apikey: supabaseAnon },
          });
          if (settingsRes.ok) {
            const settings = (await settingsRes.json()) as {
              external?: { google?: boolean };
            };
            googleProviderReady = Boolean(settings?.external?.google);
            cachedGoogleProviderStatus = { checkedAt: now, enabled: googleProviderReady };
          }
        } catch {
          googleProviderReady = false;
        }
      }
    }

    return res.json({
      googleEnabled: configured,
      googleProviderReady,
      emailEnabled: true,
      supabaseUrl: configured ? supabaseUrl : undefined,
      supabaseAnonKey: configured ? supabaseAnon : undefined,
    });
  });

  app.get('/api/auth/session', async (req, res: Response) => {
    const { token, source } = extractAuthToken(req);
    if (!token || !source) {
      return res.json({ authenticated: false, token: null, user: null });
    }
    const user = await verifyTokenAndLoadUser(token);
    if (!user || user.status !== 'active') {
      if (source === 'cookie') clearSessionCookie(res, req);
      return res.json({ authenticated: false, token: null, user: null });
    }
    const sessionToken = token.startsWith('kith.') ? token : signSessionToken(user.id, user.uid);
    if (source === 'bearer' && !token.startsWith('kith.')) {
      setSessionCookie(res, sessionToken, req);
    }
    const perms = await loadUserPermissions(user);
    return res.json({
      authenticated: true,
      token: sessionToken,
      user: { ...sanitizeSelfUser(user), ...perms },
    });
  });

  app.post('/api/auth/logout', (req, res: Response) => {
    clearSessionCookie(res, req);
    return res.json({ success: true });
  });

  app.get('/api/auth/check-username', optionalAuth, async (req: AuthRequest, res: Response) => {
    const username = String(req.query.username || '').trim().toLowerCase();
    if (!/^[a-z0-9_]{3,30}$/.test(username)) {
      return res.json({ available: false, reason: 'Use 3–30 letters, numbers, or underscores' });
    }
    try {
      const existing = await db
        .select({ id: users.id })
        .from(users)
        .where(eq(users.username, username))
        .limit(1);
      const isCurrent = Boolean(
        req.currentUser && existing.length > 0 && existing[0].id === req.currentUser.id
      );
      return res.json({
        available: existing.length === 0 || isCurrent,
        isCurrent,
      });
    } catch {
      return res.status(500).json({ error: 'Unable to check username availability' });
    }
  });

  app.post('/api/auth/register', rateLimit(10, 60_000), async (req, res: Response) => {
    const parsed = registerSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid registration data' });
    }

    const email = parsed.data.email.trim().toLowerCase();
    const username = parsed.data.username.trim().toLowerCase();

    try {
      const existing = await db
        .select({ id: users.id, email: users.email, username: users.username })
        .from(users)
        .where(or(eq(users.email, email), eq(users.username, username)));

      if (existing.length > 0) {
        const conflict = existing[0].email === email ? 'Email is already registered' : 'Username is already taken';
        return res.status(409).json({ error: conflict });
      }

      const anyUser = await db.select({ id: users.id }).from(users).limit(1);
      const isInitialAdmin = anyUser.length === 0;
      const uid = `local:${crypto.randomUUID()}`;

      const cleanFirst = validatePersonName(parsed.data.firstName, {
        required: true,
        label: 'First name',
      }).value;
      const cleanLast = validatePersonName(parsed.data.lastName, {
        required: false,
        label: 'Last name',
      }).value;

      const [created] = await db
        .insert(users)
        .values({
          uid,
          email,
          username,
          passwordHash: hashPassword(parsed.data.password),
          firstName: cleanFirst,
          lastName: cleanLast,
          dateOfBirth: parsed.data.dateOfBirth ?? null,
          role: isInitialAdmin ? 'super_admin' : 'user',
          status: 'active',
          emailVerified: false,
        })
        .returning();

      const token = signSessionToken(created.id, created.uid);
      const perms = await loadUserPermissions(created);
      setSessionCookie(res, token, req);
      return res.status(201).json({
        token,
        user: { ...sanitizeSelfUser(created), ...perms },
      });
    } catch (err) {
      console.error('Registration failed:', err);
      if (isDatabaseConnectionFailure(err)) {
        return res.status(503).json({
          error: 'Service temporarily unavailable. Please try again in a moment.',
        });
      }
      return res.status(500).json({ error: 'Registration failed. Please try again.' });
    }
  });

  app.post('/api/auth/login', rateLimit(20, 60_000), async (req, res: Response) => {
    const parsed = loginSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: 'Valid email or username and password are required' });
    }
    const rawIdentifier = parsed.data.identifier.trim().toLowerCase();
    const identifier = rawIdentifier.startsWith('@') ? rawIdentifier.slice(1) : rawIdentifier;

    try {
      const found = await db
        .select()
        .from(users)
        .where(or(eq(users.email, identifier), eq(users.username, identifier)))
        .limit(1);

      let user = found[0];
      const passwordMatchedLocally =
        Boolean(user?.passwordHash) && verifyPassword(parsed.data.password, user!.passwordHash!);
      let passwordMatchedViaSupabase = false;

      if (!passwordMatchedLocally && identifier.includes('@')) {
        const supabaseUrl = pickValidAuthEnv([
          process.env.SUPABASE_URL,
          process.env.VITE_SUPABASE_URL,
          process.env.NEXT_PUBLIC_SUPABASE_URL,
        ])
          .replace(/\/rest\/v1\/?$/i, '')
          .replace(/\/+$/, '');
        const supabaseAnon = pickValidAuthEnv([
          process.env.SUPABASE_ANON_KEY,
          process.env.VITE_SUPABASE_ANON_KEY,
          process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY,
          process.env.VITE_SUPABASE_PUBLISHABLE_KEY,
        ]);
        if (supabaseUrl && supabaseAnon) {
          try {
            const sbRes = await fetch(`${supabaseUrl}/auth/v1/token?grant_type=password`, {
              method: 'POST',
              headers: {
                'Content-Type': 'application/json',
                apikey: supabaseAnon,
              },
              body: JSON.stringify({ email: identifier, password: parsed.data.password }),
            });
            if (sbRes.ok) {
              const sbJson = (await sbRes.json()) as {
                user?: {
                  id?: string;
                  email?: string;
                  email_confirmed_at?: string | null;
                  user_metadata?: Record<string, unknown>;
                };
              };
              if (sbJson.user?.id) {
                const meta = sbJson.user.user_metadata || {};
                const synced = await upsertSupabaseUserWithMeta({
                  uid: sbJson.user.id,
                  email: sbJson.user.email || identifier,
                  name:
                    typeof meta.full_name === 'string'
                      ? meta.full_name
                      : typeof meta.name === 'string'
                        ? meta.name
                        : undefined,
                  picture:
                    typeof meta.avatar_url === 'string'
                      ? meta.avatar_url
                      : typeof meta.picture === 'string'
                        ? meta.picture
                        : undefined,
                  emailVerified: Boolean(sbJson.user.email_confirmed_at),
                });
                user = synced.user;
                passwordMatchedViaSupabase = true;
              }
            }
          } catch {
            // Fall through to standard credential check
          }
        }
      }

      const authenticated = passwordMatchedLocally || passwordMatchedViaSupabase;
      if (!user) {
        if (identifier.includes('@')) {
          const emailPrefix = identifier.split('@')[0] || 'member';
          const suggestedUsername = await generateUniqueUsername(emailPrefix);
          return res.status(404).json({
            error: 'No account found for this email. Complete sign up below.',
            code: 'ACCOUNT_NOT_FOUND',
            email: identifier,
            suggestedUsername,
          });
        }
        return res.status(404).json({
          error: 'No account found for that username. Complete sign up below.',
          code: 'ACCOUNT_NOT_FOUND',
          username: identifier,
        });
      }
      if (!authenticated && !user.passwordHash) {
        return res.status(401).json({
          error: 'This account uses Google sign-in. Click Continue with Google to sign in.',
        });
      }
      if (!authenticated) {
        return res.status(401).json({ error: 'Incorrect password. Please try again.' });
      }
      if (user.status === 'suspended') {
        return res.status(403).json({ error: 'Your account has been suspended' });
      }
      if (user.status === 'deleted') {
        return res.status(403).json({ error: 'This account is no longer active' });
      }
      if (user.status === 'deactivated') {
        if (!parsed.data.reactivate) {
          return res.status(403).json({
            error: 'Your account is currently deactivated. Reactivate it to sign back in.',
            code: 'ACCOUNT_DEACTIVATED',
          });
        }
        const [reactivated] = await db
          .update(users)
          .set({ status: 'active', lastSeenAt: new Date(), updatedAt: new Date() })
          .where(eq(users.id, user.id))
          .returning();
        user = reactivated;
      } else {
        await db.update(users).set({ lastSeenAt: new Date() }).where(eq(users.id, user.id));
      }

      const token = signSessionToken(user.id, user.uid);
      const perms = await loadUserPermissions(user);
      setSessionCookie(res, token, req);
      return res.json({
        token,
        user: { ...sanitizeSelfUser(user), ...perms },
      });
    } catch (err) {
      console.error('Login failed:', err);
      if (isDatabaseConnectionFailure(err)) {
        return res.status(503).json({
          error: 'Service temporarily unavailable. Please try again in a moment.',
        });
      }
      return res.status(500).json({ error: 'Login failed. Please try again.' });
    }
  });

  app.post('/api/auth/supabase-sync', requireAuth, async (req: AuthRequest, res: Response) => {
    if (!req.currentUser) {
      return res.status(401).json({ error: 'Unauthorized' });
    }
    const token = signSessionToken(req.currentUser.id, req.currentUser.uid);
    const perms = await loadUserPermissions(req.currentUser);
    setSessionCookie(res, token, req);
    return res.json({
      token,
      user: { ...sanitizeSelfUser(req.currentUser), ...perms },
      isNewUser: Boolean(req.isNewUser),
    });
  });

  app.get('/api/auth/me', requireAuth, async (req: AuthRequest, res: Response) => {
    if (!req.currentUser) {
      return res.status(401).json({ error: 'Unauthorized' });
    }
    const perms = await loadUserPermissions(req.currentUser);
    return res.json({ user: { ...sanitizeSelfUser(req.currentUser), ...perms } });
  });

  app.patch('/api/auth/me', requireAuth, async (req: AuthRequest, res: Response) => {
    if (!req.currentUser) return res.status(401).json({ error: 'Unauthorized' });
    const parsed = updateProfileSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid profile update' });
    }

    const updates = { ...parsed.data } as Record<string, unknown>;
    if (typeof updates.firstName === 'string') {
      updates.firstName = validatePersonName(updates.firstName, {
        required: true,
        label: 'First name',
      }).value;
    }
    if (typeof updates.lastName === 'string') {
      updates.lastName = validatePersonName(updates.lastName, {
        required: false,
        label: 'Last name',
      }).value;
    }
    if (typeof updates.username === 'string') {
      const normalized = updates.username.trim().toLowerCase();
      if (normalized !== req.currentUser.username) {
        const clash = await db
          .select({ id: users.id })
          .from(users)
          .where(eq(users.username, normalized))
          .limit(1);
        if (clash.length > 0) {
          return res.status(409).json({ error: 'Username is already taken' });
        }
      }
      updates.username = normalized;
    }

    if (typeof updates.website === 'string' && updates.website.trim() !== '') {
      const url = updates.website.trim();
      if (!/^https?:\/\//i.test(url)) {
        return res.status(400).json({ error: 'Website URL must start with http:// or https://' });
      }
    }

    try {
      const [updated] = await db
        .update(users)
        .set({ ...updates, updatedAt: new Date() })
        .where(eq(users.id, req.currentUser.id))
        .returning();
      const perms = await loadUserPermissions(updated);
      return res.json({ user: { ...sanitizeSelfUser(updated), ...perms } });
    } catch (err) {
      console.error('Update profile failed:', err);
      return res.status(500).json({ error: 'Failed to update profile' });
    }
  });

  app.post('/api/auth/verify-email', requireAuth, async (req: AuthRequest, res: Response) => {
    if (!req.currentUser) return res.status(401).json({ error: 'Unauthorized' });
    if (req.currentUser.emailVerified) {
      const perms = await loadUserPermissions(req.currentUser);
      return res.json({ user: { ...sanitizeSelfUser(req.currentUser), ...perms } });
    }
    return res.status(403).json({
      error:
        'Email verification requires confirming ownership via your identity provider email link.',
      code: 'VERIFICATION_REQUIRED',
    });
  });

  app.post('/api/auth/change-password', requireAuth, async (req: AuthRequest, res: Response) => {
    if (!req.currentUser) return res.status(401).json({ error: 'Unauthorized' });
    const schema = z.object({
      currentPassword: z.string().optional(),
      newPassword: z.string().min(8).max(128),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: 'New password must be at least 8 characters' });
    }

    if (req.currentUser.passwordHash) {
      if (
        !parsed.data.currentPassword ||
        !verifyPassword(parsed.data.currentPassword, req.currentUser.passwordHash)
      ) {
        return res.status(400).json({ error: 'Current password is incorrect' });
      }
    }

    try {
      await db
        .update(users)
        .set({ passwordHash: hashPassword(parsed.data.newPassword), updatedAt: new Date() })
        .where(eq(users.id, req.currentUser.id));
      return res.json({ success: true });
    } catch {
      return res.status(500).json({ error: 'Failed to update password' });
    }
  });

  app.post('/api/auth/deactivate', requireAuth, async (req: AuthRequest, res: Response) => {
    if (!req.currentUser) return res.status(401).json({ error: 'Unauthorized' });
    const currentPassword =
      typeof req.body?.currentPassword === 'string' ? req.body.currentPassword : '';
    if (req.currentUser.passwordHash) {
      if (!currentPassword || !verifyPassword(currentPassword, req.currentUser.passwordHash)) {
        return res.status(400).json({ error: 'Enter your current password to deactivate your account' });
      }
    }
    try {
      await db
        .update(users)
        .set({
          status: 'deactivated',
          updatedAt: new Date(),
        })
        .where(eq(users.id, req.currentUser.id));
      clearSessionCookie(res, req);
      return res.json({ success: true });
    } catch {
      return res.status(500).json({ error: 'Failed to deactivate account' });
    }
  });

  app.delete('/api/auth/me', requireAuth, async (req: AuthRequest, res: Response) => {
    if (!req.currentUser) return res.status(401).json({ error: 'Unauthorized' });
    const currentPassword =
      typeof req.body?.currentPassword === 'string' ? req.body.currentPassword : '';
    if (req.currentUser.passwordHash) {
      if (!currentPassword || !verifyPassword(currentPassword, req.currentUser.passwordHash)) {
        return res.status(400).json({ error: 'Enter your current password to delete your account' });
      }
    }
    try {
      await db
        .update(users)
        .set({
          status: 'deleted',
          bio: '',
          avatarUrl: '',
          coverUrl: '',
          updatedAt: new Date(),
        })
        .where(eq(users.id, req.currentUser.id));
      clearSessionCookie(res, req);
      return res.json({ success: true });
    } catch {
      return res.status(500).json({ error: 'Failed to delete account' });
    }
  });

  app.get('/api/auth/preferences', requireAuth, async (req: AuthRequest, res: Response) => {
    if (!req.currentUser) return res.status(401).json({ error: 'Unauthorized' });
    try {
      const rows = await db
        .select()
        .from(userPreferences)
        .where(eq(userPreferences.userId, req.currentUser.id))
        .limit(1);
      return res.json({ preferences: rows[0] || null });
    } catch {
      return res.status(500).json({ error: 'Failed to load preferences' });
    }
  });

  app.patch('/api/auth/preferences', requireAuth, async (req: AuthRequest, res: Response) => {
    if (!req.currentUser) return res.status(401).json({ error: 'Unauthorized' });
    const schema = z.object({
      darkMode: z.boolean().optional(),
      playbackSpeed: z.string().max(10).optional(),
      preferredQuality: z.string().max(16).optional(),
      autoplay: z.boolean().optional(),
      ambientMode: z.boolean().optional(),
      subtitlesEnabled: z.boolean().optional(),
      subtitleLang: z.string().max(32).optional(),
      volume: z.string().max(16).optional(),
      muted: z.boolean().optional(),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: 'Invalid preferences payload' });
    }
    try {
      const [updated] = await db
        .insert(userPreferences)
        .values({
          userId: req.currentUser.id,
          ...parsed.data,
          updatedAt: new Date(),
        })
        .onConflictDoUpdate({
          target: userPreferences.userId,
          set: {
            ...parsed.data,
            updatedAt: new Date(),
          },
        })
        .returning();
      return res.json({ preferences: updated });
    } catch {
      return res.status(500).json({ error: 'Failed to save preferences' });
    }
  });
}
