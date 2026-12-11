import 'dotenv/config';
import express, { type Express } from 'express';
import { ensureAdminSchema } from './adminSchemaBootstrap.ts';
import { registerAuthRoutes } from './routes/authRoutes.ts';
import { registerMediaRoutes } from './media.ts';
import { registerSocialRoutes } from './routes/socialRoutes.ts';
import { registerVideoRoutes } from './routes/videoRoutes.ts';
import { registerCommunityRoutes } from './routes/communityRoutes.ts';
import { registerAdminRoutes } from './routes/adminRoutes.ts';
import { openApiSpec } from './openapi.ts';
import { isDatabaseConfigured } from '../db/index.ts';
import { registerDevMockRoutes } from './devMockRoutes.ts';

export async function createExpressApp(): Promise<Express> {
  await ensureAdminSchema();

  const app = express();
  app.set('trust proxy', true);
  app.use(express.json({ limit: '4mb' }));

  // Basic security headers (avoiding X-Frame-Options so embedded previews work)
  app.use((_req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    next();
  });

  app.get('/api/health', (_req, res) => {
    res.json({
      status: 'ok',
      service: 'jabutefy-api',
      runtime: process.env.VERCEL ? 'vercel' : 'node',
      databaseConfigured: isDatabaseConfigured,
      mockMode: !isDatabaseConfigured,
    });
  });

  app.get('/api/docs', (_req, res) => {
    res.json(openApiSpec);
  });

  // TEMPORARY DEV MOCK — delete this block (and src/server/devMockRoutes.ts) once done testing
  if (!isDatabaseConfigured) {
    registerDevMockRoutes(app);
    return app;
  }

  registerAuthRoutes(app);
  registerMediaRoutes(app);
  registerSocialRoutes(app);
  registerVideoRoutes(app);
  registerCommunityRoutes(app);
  registerAdminRoutes(app);

  return app;
}
