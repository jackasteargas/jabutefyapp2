import fs from 'fs';
import path from 'path';
import type { Express, Request, Response } from 'express';
import { and, asc, eq } from 'drizzle-orm';
import { db, isDatabaseConfigured } from '../db/index.ts';
import { postMedia, posts, users } from '../db/schema.ts';

function escapeHtml(raw: string): string {
  return String(raw || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function getRequestOrigin(req: Request): string {
  const protoHeader = String(req.headers['x-forwarded-proto'] || req.protocol || 'https')
    .split(',')[0]
    .trim()
    .toLowerCase();
  const proto = protoHeader === 'http' ? 'http' : 'https';
  const host = String(req.headers['x-forwarded-host'] || req.headers.host || '')
    .split(',')[0]
    .trim();
  if (host) return `${proto}://${host}`;
  const envUrl = (process.env.APP_URL || 'https://jabutefy.vercel.app').trim().replace(/\/+$/, '');
  return envUrl || 'https://jabutefy.vercel.app';
}

function toAbsoluteUrl(rawUrl: string | null | undefined, origin: string): string {
  const trimmed = (rawUrl || '').trim();
  if (!trimmed) return '';
  if (/^https?:\/\//i.test(trimmed)) return trimmed;
  if (trimmed.startsWith('/')) return `${origin}${trimmed}`;
  return `${origin}/${trimmed}`;
}

export function buildDigitalAssetLinksPayload(
  env: Record<string, string | undefined> = process.env
): Array<{
  relation: string[];
  target: {
    namespace: string;
    package_name: string;
    sha256_cert_fingerprints: string[];
  };
}> {
  const packageName = (env.ANDROID_APP_ID || 'com.jabutefy.app').trim() || 'com.jabutefy.app';
  const rawFingerprints = (env.ANDROID_SHA256_FINGERPRINTS || '').trim();
  const fingerprints = rawFingerprints
    .split(/[\s,]+/)
    .map((fp) => fp.trim().toUpperCase())
    .filter((fp) => /^[0-9A-F]{2}(:[0-9A-F]{2}){31}$/.test(fp));

  if (fingerprints.length === 0) {
    return [];
  }

  return [
    {
      relation: ['delegate_permission/common.handle_all_urls'],
      target: {
        namespace: 'android_app',
        package_name: packageName,
        sha256_cert_fingerprints: fingerprints,
      },
    },
  ];
}

export interface OgMetadata {
  title: string;
  description: string;
  url: string;
  type: 'website' | 'article' | 'profile' | 'video.other';
  image?: string;
  video?: string;
}

export function injectOgMetadataIntoHtml(html: string, meta: OgMetadata): string {
  const safeTitle = escapeHtml(meta.title);
  const safeDesc = escapeHtml(meta.description);
  const safeUrl = escapeHtml(meta.url);
  const safeType = escapeHtml(meta.type);
  const safeImage = meta.image ? escapeHtml(meta.image) : '';
  const safeVideo = meta.video ? escapeHtml(meta.video) : '';

  const ogTags = [
    `<meta name="description" content="${safeDesc}" />`,
    `<meta property="og:site_name" content="jabutefy" />`,
    `<meta property="og:title" content="${safeTitle}" />`,
    `<meta property="og:description" content="${safeDesc}" />`,
    `<meta property="og:type" content="${safeType}" />`,
    `<meta property="og:url" content="${safeUrl}" />`,
    safeImage ? `<meta property="og:image" content="${safeImage}" />` : '',
    safeVideo ? `<meta property="og:video" content="${safeVideo}" />` : '',
    `<meta name="twitter:card" content="${safeImage ? 'summary_large_image' : 'summary'}" />`,
    `<meta name="twitter:title" content="${safeTitle}" />`,
    `<meta name="twitter:description" content="${safeDesc}" />`,
    safeImage ? `<meta name="twitter:image" content="${safeImage}" />` : '',
    `<link rel="canonical" href="${safeUrl}" />`,
  ]
    .filter(Boolean)
    .join('\n    ');

  let next = html
    .replace(/<title>[\s\S]*?<\/title>/i, `<title>${safeTitle}</title>`)
    .replace(/<meta[^>]+name=["']description["'][^>]*>\s*/gi, '')
    .replace(/<meta[^>]+property=["']og:[^"']+["'][^>]*>\s*/gi, '')
    .replace(/<meta[^>]+name=["']twitter:[^"']+["'][^>]*>\s*/gi, '');

  if (next.includes('</head>')) {
    next = next.replace('</head>', `    ${ogTags}\n  </head>`);
  }
  return next;
}

let cachedProdTemplate: string | null = null;

async function loadBaseHtmlTemplate(
  req: Request,
  isDevMode: boolean,
  transformDevHtml?: (url: string, html: string) => Promise<string>
): Promise<string | null> {
  if (isDevMode) {
    const devIndex = path.resolve(process.cwd(), 'index.html');
    if (fs.existsSync(devIndex)) {
      const raw = fs.readFileSync(devIndex, 'utf8');
      return transformDevHtml ? transformDevHtml(req.originalUrl, raw) : raw;
    }
  }

  if (cachedProdTemplate) {
    return cachedProdTemplate;
  }

  const distIndex = path.resolve(process.cwd(), 'dist', 'index.html');
  if (fs.existsSync(distIndex)) {
    cachedProdTemplate = fs.readFileSync(distIndex, 'utf8');
    return cachedProdTemplate;
  }

  // Fallback for serverless bundles without dist/index.html on local disk
  const origin = getRequestOrigin(req);
  try {
    const resp = await fetch(`${origin}/index.html`, {
      headers: { Accept: 'text/html' },
    });
    if (resp.ok) {
      const text = await resp.text();
      if (text.includes('<div id="root">')) {
        cachedProdTemplate = text;
        return cachedProdTemplate;
      }
    }
  } catch {
    // Ignore fallback fetch errors
  }

  const rootIndex = path.resolve(process.cwd(), 'index.html');
  if (fs.existsSync(rootIndex)) {
    return fs.readFileSync(rootIndex, 'utf8');
  }
  return null;
}

async function resolvePostOgMetadata(postId: number, origin: string, canonicalPath: string): Promise<OgMetadata> {
  const defaultMeta: OgMetadata = {
    title: 'jabutefy',
    description: 'Connect with friends, watch videos and reels, and discover events on jabutefy.',
    url: `${origin}${canonicalPath}`,
    type: 'website',
    image: `${origin}/assets/aistudio/Glossy_Cyan_Jabutefy_Wordmark_a753788c.png`,
  };

  if (!isDatabaseConfigured || !Number.isInteger(postId) || postId <= 0) {
    return defaultMeta;
  }

  try {
    const rows = await db
      .select()
      .from(posts)
      .where(and(eq(posts.id, postId), eq(posts.isDeleted, false)))
      .limit(1);
    const post = rows[0];
    if (!post || post.audience !== 'public' || post.moderationStatus !== 'approved') {
      return defaultMeta;
    }

    const [authorRows, mediaRows] = await Promise.all([
      db
        .select()
        .from(users)
        .where(and(eq(users.id, post.authorId), eq(users.status, 'active')))
        .limit(1),
      db
        .select()
        .from(postMedia)
        .where(eq(postMedia.postId, post.id))
        .orderBy(asc(postMedia.sortOrder))
        .limit(1),
    ]);

    const author = authorRows[0];
    if (!author) return defaultMeta;

    const fullName = `${author.firstName || ''} ${author.lastName || ''}`.trim() || author.username;
    const firstMedia = mediaRows[0];
    const snippet = (post.content || post.linkTitle || '').trim().replace(/\s+/g, ' ').slice(0, 160);
    const title = `${fullName} (@${author.username}) on jabutefy`;
    const description =
      snippet ||
      (firstMedia?.mediaType === 'video'
        ? `Watch this video by ${fullName} on jabutefy.`
        : `View this post by ${fullName} on jabutefy.`);

    const imageCandidate =
      firstMedia?.mediaType === 'image'
        ? firstMedia.url
        : firstMedia?.thumbnailUrl || post.linkImage || author.avatarUrl || '';
    const absImage = toAbsoluteUrl(imageCandidate, origin) || defaultMeta.image;
    const absVideo =
      firstMedia?.mediaType === 'video' ? toAbsoluteUrl(firstMedia.url, origin) : '';

    return {
      title,
      description,
      url: `${origin}${canonicalPath}`,
      type: firstMedia?.mediaType === 'video' ? 'video.other' : 'article',
      image: absImage,
      ...(absVideo ? { video: absVideo } : {}),
    };
  } catch {
    return defaultMeta;
  }
}

async function resolveProfileOgMetadata(username: string, origin: string): Promise<OgMetadata> {
  const cleanHandle = username.trim().toLowerCase();
  const canonicalUrl = `${origin}/@${encodeURIComponent(cleanHandle)}`;
  const defaultMeta: OgMetadata = {
    title: `@${cleanHandle} · jabutefy`,
    description: `Follow @${cleanHandle} on jabutefy.`,
    url: canonicalUrl,
    type: 'profile',
    image: `${origin}/assets/aistudio/Glossy_Cyan_Jabutefy_Wordmark_a753788c.png`,
  };

  if (!isDatabaseConfigured || !cleanHandle) {
    return defaultMeta;
  }

  try {
    const rows = await db
      .select()
      .from(users)
      .where(and(eq(users.username, cleanHandle), eq(users.status, 'active')))
      .limit(1);
    const profile = rows[0];
    if (!profile || !profile.privacySearchable) {
      return defaultMeta;
    }

    const fullName = `${profile.firstName || ''} ${profile.lastName || ''}`.trim() || profile.username;
    const bioSnippet = (profile.bio || '').trim().replace(/\s+/g, ' ').slice(0, 160);
    const absImage =
      toAbsoluteUrl(profile.avatarUrl || profile.coverUrl, origin) || defaultMeta.image;

    return {
      title: `${fullName} (@${profile.username}) · jabutefy`,
      description: bioSnippet || `See posts, videos, and reels from ${fullName} on jabutefy.`,
      url: `${origin}/@${encodeURIComponent(profile.username)}`,
      type: 'profile',
      image: absImage,
    };
  } catch {
    return defaultMeta;
  }
}

export function registerWellKnownRoutes(app: Express) {
  app.get('/.well-known/assetlinks.json', (_req: Request, res: Response) => {
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.setHeader('Cache-Control', 'public, max-age=300');
    return res.json(buildDigitalAssetLinksPayload());
  });
}

export function registerSeoRoutes(
  app: Express,
  options: {
    isDevMode?: boolean;
    transformDevHtml?: (url: string, html: string) => Promise<string>;
  } = {}
) {
  const isDevMode = Boolean(options.isDevMode);

  const sendRenderedMeta = async (req: Request, res: Response, meta: OgMetadata, next: () => void) => {
    const template = await loadBaseHtmlTemplate(req, isDevMode, options.transformDevHtml);
    if (!template) return next();
    const rendered = injectOgMetadataIntoHtml(template, meta);
    res.setHeader('Content-Type', 'text/html; charset=utf-8');
    res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate');
    return res.status(200).send(rendered);
  };

  app.get(['/post/:id', '/reels/:id', '/watch/:id', '/videos/:id'], async (req, res, next) => {
    const postId = Number(req.params.id);
    if (!Number.isInteger(postId) || postId <= 0) {
      return next();
    }
    const origin = getRequestOrigin(req);
    const meta = await resolvePostOgMetadata(postId, origin, req.path);
    return sendRenderedMeta(req, res, meta, next);
  });

  app.get(/^\/@([a-zA-Z0-9_]{1,40})\/?$/, async (req, res, next) => {
    const match = /^\/@([a-zA-Z0-9_]{1,40})\/?$/.exec(req.path);
    if (!match) return next();
    const origin = getRequestOrigin(req);
    const meta = await resolveProfileOgMetadata(match[1], origin);
    return sendRenderedMeta(req, res, meta, next);
  });

  app.get('/u/:username', async (req, res, next) => {
    const username = String(req.params.username || '').trim();
    if (!/^[a-zA-Z0-9_]{1,40}$/.test(username)) return next();
    const origin = getRequestOrigin(req);
    const meta = await resolveProfileOgMetadata(username, origin);
    return sendRenderedMeta(req, res, meta, next);
  });
}

