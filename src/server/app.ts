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
import { openApiSpec } from './openapi.ts';
import { isDatabaseConfigured } from '../db/index.ts';
import { isR2Configured } from './storage.ts';

export async function createExpressApp(): Promise<Express> {
  await ensureAdminSchema();

  const app = express();
  app.set('trust proxy', true);
  app.use(createCorsMiddleware());
  app.use(express.json({ limit: '4mb' }));

  // Basic security headers (avoiding X-Frame-Options so embedded previews work)
  app.use((_req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    next();
  });

  app.get('/api/health', (_req, res) => {
    const dbReady = isDatabaseConfigured;
    const r2Ready = isR2Configured();
    res.json({
      status: 'ok',
      service: 'jabutefy-api',
      runtime: process.env.VERCEL ? 'vercel' : 'node',
      databaseConfigured: dbReady,
      databaseProvider: dbReady ? 'supabase_postgres' : 'unconfigured',
      r2Configured: r2Ready,
      storageProvider: r2Ready ? 'cloudflare_r2' : 'unconfigured',
    });
  });

  app.get('/api/docs', (_req, res) => {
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

  return app;
}
