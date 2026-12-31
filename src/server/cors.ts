import type { Request, Response, NextFunction } from 'express';

const CAPACITOR_ALLOWED_ORIGINS = [
  'https://localhost',
  'http://localhost',
  'capacitor://localhost',
  'ionic://localhost',
];

function normalizeOriginCandidate(raw: string): string | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  try {
    const parsed = new URL(trimmed);
    if (
      parsed.protocol === 'http:' ||
      parsed.protocol === 'https:' ||
      parsed.protocol === 'capacitor:' ||
      parsed.protocol === 'ionic:'
    ) {
      return `${parsed.protocol}//${parsed.host}`.toLowerCase();
    }
    return null;
  } catch {
    return null;
  }
}

export function buildAllowedCorsOrigins(env: Record<string, string | undefined> = process.env): Set<string> {
  const allowed = new Set<string>(CAPACITOR_ALLOWED_ORIGINS);

  const candidates: string[] = [];
  if (env.APP_URL) {
    candidates.push(env.APP_URL);
  }
  if (env.ALLOWED_ORIGINS) {
    candidates.push(...env.ALLOWED_ORIGINS.split(','));
  }

  for (const item of candidates) {
    const normalized = normalizeOriginCandidate(item);
    if (normalized) {
      allowed.add(normalized);
    }
  }

  return allowed;
}

export function isOriginAllowed(
  originHeader: string | undefined,
  hostHeader: string | undefined,
  allowedOrigins: Set<string>
): string | null {
  if (!originHeader) return null;
  const normalized = normalizeOriginCandidate(originHeader);
  if (!normalized) return null;

  if (allowedOrigins.has(normalized)) {
    return originHeader;
  }

  // Allow arbitrary localhost/127.0.0.1 ports only outside production
  if (process.env.NODE_ENV !== 'production') {
    try {
      const parsed = new URL(originHeader);
      const hostname = parsed.hostname.toLowerCase();
      if (
        (parsed.protocol === 'http:' ||
          parsed.protocol === 'https:' ||
          parsed.protocol === 'capacitor:' ||
          parsed.protocol === 'ionic:') &&
        (hostname === 'localhost' || hostname === '127.0.0.1')
      ) {
        return originHeader;
      }
    } catch {
      return null;
    }
  }

  // Always allow exact same-host requests (handles reverse proxies & dynamic preview domains)
  const expectedHost = String(hostHeader || '')
    .split(',')[0]
    .trim()
    .toLowerCase();
  if (expectedHost) {
    try {
      const originHost = new URL(originHeader).host.toLowerCase();
      if (originHost === expectedHost) {
        return originHeader;
      }
    } catch {
      return null;
    }
  }

  return null;
}

export function createCorsMiddleware(env: Record<string, string | undefined> = process.env) {
  const allowedOrigins = buildAllowedCorsOrigins(env);

  return (req: Request, res: Response, next: NextFunction) => {
    const rawOrigin = typeof req.headers.origin === 'string' ? req.headers.origin : undefined;
    if (!rawOrigin) {
      return next();
    }

    const hostHeader = String(req.headers['x-forwarded-host'] || req.headers.host || '');
    const matchedOrigin = isOriginAllowed(rawOrigin, hostHeader, allowedOrigins);

    if (!matchedOrigin) {
      if (req.method === 'OPTIONS') {
        return res.status(403).json({ error: 'Origin not allowed' });
      }
      return next();
    }

    res.setHeader('Access-Control-Allow-Origin', matchedOrigin);
    res.setHeader('Vary', 'Origin');
    res.setHeader('Access-Control-Allow-Credentials', 'true');
    res.setHeader(
      'Access-Control-Allow-Headers',
      'Authorization, Content-Type, X-Requested-With, Range'
    );
    res.setHeader(
      'Access-Control-Allow-Methods',
      'GET, POST, PUT, PATCH, DELETE, HEAD, OPTIONS'
    );
    res.setHeader(
      'Access-Control-Expose-Headers',
      'Content-Length, Content-Range, Accept-Ranges'
    );

    if (req.method === 'OPTIONS') {
      return res.status(204).end();
    }

    next();
  };
}
