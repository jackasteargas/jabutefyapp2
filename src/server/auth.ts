import crypto from 'crypto';
import type { Request, Response, NextFunction } from 'express';
import { eq } from 'drizzle-orm';
import { db } from '../db/index.ts';
import { adminPermissions, users } from '../db/schema.ts';
import { supabaseAdmin } from '../lib/supabase-admin.ts';
import { sanitizeOAuthPersonNames } from '../lib/nameValidation.ts';
import {
  ADMIN_PERMISSIONS,
  isAdminPanelRole,
  isMainAdminRole,
  ROLE_PRESETS,
  sanitizePermissionList,
  type AdminPermission,
} from './permissions.ts';

const EPHEMERAL_SECRET = crypto.randomBytes(32).toString('hex');
function getSigningSecret(): string {
  const explicit = (process.env.SESSION_SECRET || '').trim();
  if (explicit.length >= 16) {
    return explicit;
  }
  const serverSeed = [
    process.env.SUPABASE_SERVICE_ROLE_KEY,
    process.env.DATABASE_URL,
    process.env.POSTGRES_URL,
    process.env.POSTGRES_PRISMA_URL,
    process.env.SQL_PASSWORD,
    process.env.R2_SECRET_ACCESS_KEY,
  ]
    .map((v) => (v || '').trim())
    .filter(Boolean)
    .join('|');
  if (serverSeed) {
    return crypto
      .createHmac('sha256', serverSeed)
      .update('jabutefy:session-signing-key:v1')
      .digest('hex');
  }
  return EPHEMERAL_SECRET;
}

export const SESSION_COOKIE_NAME = 'kith_session';
const SESSION_TTL_SECONDS = 60 * 60 * 24 * 7;

export function parseCookies(cookieHeader: string | undefined): Record<string, string> {
  const out: Record<string, string> = {};
  if (!cookieHeader) return out;
  for (const part of cookieHeader.split(';')) {
    const eqIdx = part.indexOf('=');
    if (eqIdx === -1) continue;
    const key = part.slice(0, eqIdx).trim();
    const val = part.slice(eqIdx + 1).trim();
    if (!key) continue;
    try {
      out[key] = decodeURIComponent(val);
    } catch {
      out[key] = val;
    }
  }
  return out;
}

function shouldUsePartitionedCookie(req?: Request): { secure: boolean; sameSiteNone: boolean } {
  const isHttps = Boolean(
    req?.secure ||
      String(req?.headers['x-forwarded-proto'] || '').includes('https') ||
      process.env.VERCEL === '1'
  );
  const fetchDest = String(req?.headers['sec-fetch-dest'] || '').toLowerCase();
  const fetchSite = String(req?.headers['sec-fetch-site'] || '').toLowerCase();
  const isIframeOrCrossSite = fetchDest === 'iframe' || fetchSite === 'cross-site';
  return {
    secure: isHttps,
    sameSiteNone: isHttps && isIframeOrCrossSite,
  };
}

export function setSessionCookie(
  res: Response,
  token: string,
  req?: Request,
  ttlSeconds = SESSION_TTL_SECONDS
) {
  const { secure, sameSiteNone } = shouldUsePartitionedCookie(req);
  const attrs = [
    `${SESSION_COOKIE_NAME}=${encodeURIComponent(token)}`,
    'Path=/',
    `Max-Age=${Math.max(0, Math.floor(ttlSeconds))}`,
    'HttpOnly',
    secure ? 'Secure' : '',
    sameSiteNone ? 'SameSite=None; Partitioned' : 'SameSite=Lax',
  ]
    .filter(Boolean)
    .join('; ');
  res.append('Set-Cookie', attrs);
}

export function clearSessionCookie(res: Response, req?: Request) {
  const { secure, sameSiteNone } = shouldUsePartitionedCookie(req);
  const attrs = [
    `${SESSION_COOKIE_NAME}=`,
    'Path=/',
    'Max-Age=0',
    'HttpOnly',
    secure ? 'Secure' : '',
    sameSiteNone ? 'SameSite=None; Partitioned' : 'SameSite=Lax',
  ]
    .filter(Boolean)
    .join('; ');
  res.append('Set-Cookie', attrs);
}

export function extractAuthToken(req: Request): {
  token: string;
  source: 'bearer' | 'cookie' | null;
} {
  const authHeader = req.headers.authorization;
  if (authHeader && authHeader.startsWith('Bearer ')) {
    const token = authHeader.slice(7).trim();
    if (token) return { token, source: 'bearer' };
  }
  const cookies = parseCookies(req.headers.cookie);
  const cookieToken = (cookies[SESSION_COOKIE_NAME] || '').trim();
  if (cookieToken) {
    return { token: cookieToken, source: 'cookie' };
  }
  return { token: '', source: null };
}

const MUTATION_METHODS = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);

export function verifyCookieCsrf(req: Request): boolean {
  if (!MUTATION_METHODS.has(req.method.toUpperCase())) return true;
  if (req.headers['x-requested-with']) return true;
  const origin = req.headers.origin;
  const expectedHost = String(req.headers['x-forwarded-host'] || req.headers.host || '')
    .split(',')[0]
    .trim()
    .toLowerCase();
  if (origin && expectedHost) {
    try {
      const originHost = new URL(origin).host.toLowerCase();
      if (originHost === expectedHost) return true;
    } catch {
      return false;
    }
  }
  return false;
}

export function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, salt, 64).toString('hex');
  return `${salt}:${derived}`;
}

export function verifyPassword(password: string, storedHash: string): boolean {
  const parts = storedHash.split(':');
  if (parts.length !== 2) return false;
  const [salt, originalHex] = parts;
  if (!salt || !originalHex) return false;
  const derived = crypto.scryptSync(password, salt, 64);
  const original = Buffer.from(originalHex, 'hex');
  if (derived.length !== original.length) return false;
  return crypto.timingSafeEqual(derived, original);
}

interface SessionPayload {
  userId: number;
  uid: string;
  exp: number;
}

export function signSessionToken(userId: number, uid: string, ttlSeconds = SESSION_TTL_SECONDS): string {
  const payload: SessionPayload = {
    userId,
    uid,
    exp: Math.floor(Date.now() / 1000) + ttlSeconds,
  };
  const encoded = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
  const sig = crypto.createHmac('sha256', getSigningSecret()).update(encoded).digest('base64url');
  return `kith.${encoded}.${sig}`;
}

export function verifySessionToken(token: string): SessionPayload | null {
  if (!token.startsWith('kith.')) return null;
  const parts = token.split('.');
  if (parts.length !== 3) return null;
  const [, encoded, sig] = parts;
  const expectedSig = crypto
    .createHmac('sha256', getSigningSecret())
    .update(encoded)
    .digest('base64url');
  const a = Buffer.from(sig);
  const b = Buffer.from(expectedSig);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
    return null;
  }
  try {
    const parsed = JSON.parse(Buffer.from(encoded, 'base64url').toString('utf8')) as SessionPayload;
    if (!parsed.exp || parsed.exp < Math.floor(Date.now() / 1000)) {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

export type DbUser = typeof users.$inferSelect;

export interface AuthRequest extends Request {
  currentUser?: DbUser;
  currentPermissions?: AdminPermission[];
  isMainAdmin?: boolean;
  currentRoleLabel?: string;
  isNewUser?: boolean;
}

function slugifyUsername(base: string): string {
  const cleaned = base
    .toLowerCase()
    .replace(/[^a-z0-9_]/g, '')
    .slice(0, 20);
  return cleaned || 'member';
}

export async function generateUniqueUsername(seed: string): Promise<string> {
  const base = slugifyUsername(seed);
  const existing = await db.select({ id: users.id }).from(users).where(eq(users.username, base));
  if (existing.length === 0) return base;
  for (let i = 0; i < 6; i++) {
    const candidate = `${base}${crypto.randomInt(100, 9999)}`;
    const check = await db.select({ id: users.id }).from(users).where(eq(users.username, candidate));
    if (check.length === 0) return candidate;
  }
  return `${base}_${crypto.randomBytes(3).toString('hex')}`;
}

export async function upsertSupabaseUserWithMeta(params: {
  uid: string;
  email: string;
  name?: string;
  picture?: string;
  emailVerified?: boolean;
}): Promise<{ user: DbUser; isNewUser: boolean }> {
  const normalizedEmail = params.email.trim().toLowerCase();
  const existingByUid = await db.select().from(users).where(eq(users.uid, params.uid));
  if (existingByUid.length > 0) {
    const current = existingByUid[0];
    const [updated] = await db
      .update(users)
      .set({
        email: normalizedEmail || current.email,
        emailVerified: params.emailVerified ?? current.emailVerified,
        lastSeenAt: new Date(),
        updatedAt: new Date(),
      })
      .where(eq(users.id, current.id))
      .returning();
    return { user: updated, isNewUser: false };
  }

  const existingByEmail = normalizedEmail
    ? await db.select().from(users).where(eq(users.email, normalizedEmail))
    : [];

  if (existingByEmail.length > 0) {
    const current = existingByEmail[0];
    // Never link or overwrite an existing account's UID unless the identity provider
    // verified ownership of the email address.
    if (!params.emailVerified) {
      throw new Error('Cannot link account: email address is not verified by identity provider');
    }
    if (current.uid && !current.uid.startsWith('local:') && current.uid !== params.uid) {
      throw new Error('Cannot link account: email is already associated with another identity');
    }
    const [updated] = await db
      .update(users)
      .set({
        uid: params.uid,
        emailVerified: true,
        lastSeenAt: new Date(),
        updatedAt: new Date(),
      })
      .where(eq(users.id, current.id))
      .returning();
    return { user: updated, isNewUser: false };
  }

  const allExisting = await db.select({ id: users.id }).from(users).limit(1);
  const configuredAdminEmail = (process.env.INITIAL_ADMIN_EMAIL || '').trim().toLowerCase();
  const isInitialAdmin =
    allExisting.length === 0 ||
    Boolean(configuredAdminEmail && params.emailVerified && normalizedEmail === configuredAdminEmail);

  const { firstName, lastName } = sanitizeOAuthPersonNames(params.name, normalizedEmail);
  const username = await generateUniqueUsername(normalizedEmail.split('@')[0] || firstName);

  const [created] = await db
    .insert(users)
    .values({
      uid: params.uid,
      username,
      email: normalizedEmail,
      firstName,
      lastName,
      avatarUrl: params.picture || '',
      emailVerified: Boolean(params.emailVerified),
      role: isInitialAdmin ? 'super_admin' : 'user',
      status: 'active',
    })
    .onConflictDoUpdate({
      target: users.uid,
      set: {
        email: normalizedEmail,
        lastSeenAt: new Date(),
        updatedAt: new Date(),
      },
    })
    .returning();

  return { user: created, isNewUser: true };
}

export async function upsertSupabaseUser(params: {
  uid: string;
  email: string;
  name?: string;
  picture?: string;
  emailVerified?: boolean;
}): Promise<DbUser> {
  const res = await upsertSupabaseUserWithMeta(params);
  return res.user;
}

async function fetchSupabaseUserFromToken(token: string): Promise<{
  id: string;
  email?: string;
  email_confirmed_at?: string | null;
  user_metadata?: Record<string, unknown>;
} | null> {
  if (supabaseAdmin) {
    try {
      const { data, error } = await supabaseAdmin.auth.getUser(token);
      if (!error && data.user) {
        return {
          id: data.user.id,
          email: data.user.email,
          email_confirmed_at: data.user.email_confirmed_at,
          user_metadata: (data.user.user_metadata || {}) as Record<string, unknown>,
        };
      }
    } catch {
      // Fall through to public /auth/v1/user verification with anon key
    }
  }

  const pickValid = (candidates: Array<string | undefined>) => {
    for (const raw of candidates) {
      const t = (raw || '').trim();
      if (!t) continue;
      const u = t.toUpperCase();
      if (u.includes('YOUR_SUPABASE_') || u.includes('PLACEHOLDER')) continue;
      return t;
    }
    return '';
  };

  const supabaseUrl = pickValid([
    process.env.SUPABASE_URL,
    process.env.VITE_SUPABASE_URL,
    process.env.NEXT_PUBLIC_SUPABASE_URL,
  ])
    .replace(/\/rest\/v1\/?$/i, '')
    .replace(/\/+$/, '');
  const supabaseAnonKey = pickValid([
    process.env.SUPABASE_ANON_KEY,
    process.env.VITE_SUPABASE_ANON_KEY,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY,
    process.env.VITE_SUPABASE_PUBLISHABLE_KEY,
  ]);

  if (!supabaseUrl || !supabaseAnonKey) return null;

  const resp = await fetch(`${supabaseUrl}/auth/v1/user`, {
    headers: {
      apikey: supabaseAnonKey,
      Authorization: `Bearer ${token}`,
    },
  });
  if (!resp.ok) return null;
  const userJson = (await resp.json()) as {
    id?: string;
    email?: string;
    email_confirmed_at?: string | null;
    user_metadata?: Record<string, unknown>;
  };
  if (!userJson?.id) return null;
  return {
    id: userJson.id,
    email: userJson.email,
    email_confirmed_at: userJson.email_confirmed_at,
    user_metadata: userJson.user_metadata || {},
  };
}

export async function verifyTokenAndLoadUserWithMeta(
  token: string
): Promise<{ user: DbUser; isNewUser: boolean } | null> {
  if (!token) return null;

  const localPayload = verifySessionToken(token);
  if (localPayload) {
    const rows = await db.select().from(users).where(eq(users.id, localPayload.userId));
    if (rows.length === 0) return null;
    if (rows[0].uid !== localPayload.uid) return null;
    return { user: rows[0], isNewUser: false };
  }

  try {
    const sbUser = await fetchSupabaseUserFromToken(token);
    if (!sbUser) return null;
    const meta = sbUser.user_metadata || {};
    const fullName =
      typeof meta.full_name === 'string'
        ? meta.full_name
        : typeof meta.name === 'string'
          ? meta.name
          : undefined;
    const picture =
      typeof meta.avatar_url === 'string'
        ? meta.avatar_url
        : typeof meta.picture === 'string'
          ? meta.picture
          : undefined;
    return await upsertSupabaseUserWithMeta({
      uid: sbUser.id,
      email: sbUser.email || `${sbUser.id}@users.jabutefy.local`,
      name: fullName,
      picture,
      emailVerified: Boolean(sbUser.email_confirmed_at),
    });
  } catch {
    return null;
  }
}

export async function verifyTokenAndLoadUser(token: string): Promise<DbUser | null> {
  const res = await verifyTokenAndLoadUserWithMeta(token);
  return res ? res.user : null;
}

export async function requireAuth(req: AuthRequest, res: Response, next: NextFunction) {
  const { token, source } = extractAuthToken(req);
  if (!token || !source) {
    return res.status(401).json({ error: 'Authentication required' });
  }
  if (source === 'cookie' && !verifyCookieCsrf(req)) {
    return res.status(403).json({ error: 'Cross-site request blocked' });
  }
  const verified = await verifyTokenAndLoadUserWithMeta(token);
  if (!verified) {
    if (source === 'cookie') clearSessionCookie(res, req);
    return res.status(401).json({ error: 'Invalid or expired session token' });
  }
  const { user, isNewUser } = verified;
  if (user.status === 'suspended') {
    return res.status(403).json({ error: 'Account has been suspended by an administrator' });
  }
  if (user.status === 'deactivated') {
    return res.status(403).json({ error: 'Account is currently deactivated', code: 'ACCOUNT_DEACTIVATED' });
  }
  if (user.status === 'deleted') {
    return res.status(403).json({ error: 'Account is no longer active' });
  }
  req.currentUser = user;
  req.isNewUser = isNewUser;
  next();
}

export async function optionalAuth(req: AuthRequest, _res: Response, next: NextFunction) {
  const { token } = extractAuthToken(req);
  if (token) {
    const user = await verifyTokenAndLoadUser(token);
    if (user && user.status === 'active') {
      req.currentUser = user;
    }
  }
  next();
}

export async function loadUserPermissions(user: DbUser): Promise<{
  isMainAdmin: boolean;
  permissions: AdminPermission[];
  roleLabel: string;
}> {
  if (isMainAdminRole(user.role)) {
    return {
      isMainAdmin: true,
      permissions: [...ADMIN_PERMISSIONS],
      roleLabel: 'Main Admin',
    };
  }
  if (!isAdminPanelRole(user.role)) {
    return {
      isMainAdmin: false,
      permissions: [],
      roleLabel: 'Member',
    };
  }
  try {
    const rows = await db
      .select()
      .from(adminPermissions)
      .where(eq(adminPermissions.userId, user.id))
      .limit(1);
    if (rows.length > 0) {
      let parsed: unknown = [];
      try {
        parsed = JSON.parse(rows[0].permissionsJson || '[]');
      } catch {
        parsed = [];
      }
      return {
        isMainAdmin: false,
        permissions: sanitizePermissionList(parsed),
        roleLabel: rows[0].roleLabel || (user.role === 'admin' ? 'Full Admin' : 'Moderator'),
      };
    }
  } catch {
    // Fallback to role preset if table lookup fails
  }
  if (user.role === 'admin') {
    return {
      isMainAdmin: false,
      permissions: [...ROLE_PRESETS.full_admin.permissions],
      roleLabel: 'Full Admin',
    };
  }
  return {
    isMainAdmin: false,
    permissions: [...ROLE_PRESETS.content_moderator.permissions],
    roleLabel: 'Content Moderator',
  };
}

export async function requireAdmin(req: AuthRequest, res: Response, next: NextFunction) {
  if (!req.currentUser) {
    return res.status(401).json({ error: 'Authentication required' });
  }
  if (!isAdminPanelRole(req.currentUser.role)) {
    return res.status(403).json({ error: 'Administrator privileges required' });
  }
  const resolved = await loadUserPermissions(req.currentUser);
  req.isMainAdmin = resolved.isMainAdmin;
  req.currentPermissions = resolved.permissions;
  req.currentRoleLabel = resolved.roleLabel;
  next();
}

export function requirePermission(permission: AdminPermission) {
  return async (req: AuthRequest, res: Response, next: NextFunction) => {
    if (!req.currentUser) {
      return res.status(401).json({ error: 'Authentication required' });
    }
    if (!isAdminPanelRole(req.currentUser.role)) {
      return res.status(403).json({ error: 'Administrator privileges required' });
    }
    if (!req.currentPermissions || req.isMainAdmin === undefined) {
      const resolved = await loadUserPermissions(req.currentUser);
      req.isMainAdmin = resolved.isMainAdmin;
      req.currentPermissions = resolved.permissions;
      req.currentRoleLabel = resolved.roleLabel;
    }
    if (!req.isMainAdmin && !req.currentPermissions.includes(permission)) {
      return res.status(403).json({ error: `Missing permission: ${permission}` });
    }
    next();
  };
}

export async function requireMainAdmin(req: AuthRequest, res: Response, next: NextFunction) {
  if (!req.currentUser) {
    return res.status(401).json({ error: 'Authentication required' });
  }
  if (!isMainAdminRole(req.currentUser.role)) {
    return res.status(403).json({ error: 'Main Admin privileges required' });
  }
  req.isMainAdmin = true;
  req.currentPermissions = [...ADMIN_PERMISSIONS];
  req.currentRoleLabel = 'Main Admin';
  next();
}

// Sliding window in-memory rate limiter
const rateBuckets = new Map<string, number[]>();

export function rateLimit(maxRequests: number, windowMs: number) {
  return (req: Request, res: Response, next: NextFunction) => {
    const key = `${req.ip || 'unknown'}:${req.path}`;
    const now = Date.now();
    if (rateBuckets.size > 1000) {
      for (const [bucketKey, timestamps] of rateBuckets.entries()) {
        const fresh = timestamps.filter((ts) => now - ts < windowMs);
        if (fresh.length === 0) rateBuckets.delete(bucketKey);
        else rateBuckets.set(bucketKey, fresh);
      }
    }
    const history = (rateBuckets.get(key) || []).filter((ts) => now - ts < windowMs);
    if (history.length >= maxRequests) {
      return res.status(429).json({ error: 'Too many requests. Please wait a moment and try again.' });
    }
    history.push(now);
    rateBuckets.set(key, history);
    next();
  };
}
