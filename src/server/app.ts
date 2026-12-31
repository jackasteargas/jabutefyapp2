import 'dotenv/config';
import express, { type Express } from 'express';
import { createCorsMiddleware } from './cors.ts';
import { ensureAdminSchema } from './adminSchemaBootstrap.ts';
import { registerAuthRoutes } from './routes/authRoutes.ts';
import { registerMediaRoutes } from './media.ts';
import { registerSocialRoutes } from './routes/socialRoutes.ts';
import { registerVideoRoutes } from './routes/videoRoutes.ts';
import { registerCommunityRoutes } from './routes/communityRoutes.ts';
import { registerAdminRoutes } from './routes/adminRoutes.ts';
import { primeSmartStudioCache, registerSmartStudioRoutes } from './smart-studio/index.ts';
import { registerAiMediaRoutes } from './ai-media/index.ts';
import { registerPushRoutes } from './routes/pushRoutes.ts';
import { registerGiftRoutes } from './routes/giftRoutes.ts';
import { requireAuth, requireMainAdmin } from './auth.ts';
import { registerWellKnownRoutes } from './seoAndLinks.ts';
import { openApiSpec } from './openapi.ts';
import { isDatabaseConfigured } from '../db/index.ts';
import { isR2Configured } from './storage.ts';

export async function createExpressApp(): Promise<Express> {
  await ensureAdminSchema();
  await primeSmartStudioCache().catch(() => {});

  const app = express();
  app.disable('x-powered-by');
  app.set('trust proxy', 1);
  app.use(createCorsMiddleware());
  app.use(
    express.json({
      limit: '4mb',
      verify: (req, _res, buf) => {
        if ((req as express.Request).originalUrl?.startsWith('/api/webhooks/paystack')) {
          (req as express.Request & { rawBody?: Buffer }).rawBody = Buffer.from(buf);
        }
      },
    })
  );

  app.use((_req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('X-Frame-Options', 'DENY');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    res.setHeader('Permissions-Policy', 'camera=(self), microphone=(self), geolocation=()');
    if (process.env.NODE_ENV === 'production' || process.env.VERCEL === '1') {
      res.setHeader('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
    }
    next();
  });

  app.get('/api/health', (_req, res) => {
    const dbReady = isDatabaseConfigured;
    const r2Ready = isR2Configured();
    res.json({
      status: dbReady && r2Ready ? 'ok' : 'degraded',
    });
  });

  app.get('/robots.txt', (req, res) => {
    const envUrl = (process.env.APP_URL || '').trim().replace(/\/+$/, '');
    const rawProto = (req.get('x-forwarded-proto') || req.protocol || 'https').split(',')[0].trim().toLowerCase();
    const proto = rawProto === 'http' ? 'http' : 'https';
    const host = (req.get('x-forwarded-host') || req.get('host') || '')
      .split(',')[0]
      .trim()
      .replace(/[^a-zA-Z0-9.:-]/g, '');
    const origin = envUrl || (host ? `${proto}://${host}` : '');
    const lines = [
      'User-agent: *',
      'Allow: /',
      'Disallow: /api/',
      ...(origin ? [`Sitemap: ${origin}/sitemap.xml`] : []),
    ];
    res.type('text/plain').send(`${lines.join('\n')}\n`);
  });

  app.get('/sitemap.xml', (req, res) => {
    const envUrl = (process.env.APP_URL || '').trim().replace(/\/+$/, '');
    const rawProto = (req.get('x-forwarded-proto') || req.protocol || 'https').split(',')[0].trim().toLowerCase();
    const proto = rawProto === 'http' ? 'http' : 'https';
    const host = (req.get('x-forwarded-host') || req.get('host') || '')
      .split(',')[0]
      .trim()
      .replace(/[^a-zA-Z0-9.:-]/g, '');
    const origin = envUrl || (host ? `${proto}://${host}` : 'https://jabutefy.com');
    const lastmod = new Date().toISOString().split('T')[0];
    const xml = [
      '<?xml version="1.0" encoding="UTF-8"?>',
      '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">',
      '  <url>',
      `    <loc>${origin}/</loc>`,
      `    <lastmod>${lastmod}</lastmod>`,
      '    <changefreq>daily</changefreq>',
      '    <priority>1.0</priority>',
      '  </url>',
      '</urlset>',
    ].join('\n');
    res.type('application/xml').send(`${xml}\n`);
  });

  app.get('/api/docs', requireAuth, requireMainAdmin, (_req, res) => {
    res.json(openApiSpec);
  });

  app.use('/api', (req, res, next) => {
    if (req.path === '/auth/providers') {
      return next();
    }
    if (!isDatabaseConfigured) {
      return res.status(503).json({
        error: 'Service is temporarily unavailable. Please try again shortly.',
        code: 'DATABASE_NOT_CONFIGURED',
      });
    }
    next();
  });

  registerAuthRoutes(app);
  registerMediaRoutes(app);
  registerSocialRoutes(app);
  registerVideoRoutes(app);
  registerCommunityRoutes(app);
  registerAdminRoutes(app);
  registerSmartStudioRoutes(app);
  registerAiMediaRoutes(app);
  registerPushRoutes(app);
  registerGiftRoutes(app);
  registerWellKnownRoutes(app);

  return app;
}
