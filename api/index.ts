import type { IncomingMessage, ServerResponse } from 'http';
import type { Express } from 'express';
import { createExpressApp } from '../src/server/app.ts';
import { registerSeoRoutes } from '../src/server/seoAndLinks.ts';

let appPromise: Promise<Express> | null = null;

function getApp(): Promise<Express> {
  if (!appPromise) {
    appPromise = createExpressApp()
      .then((app) => {
        registerSeoRoutes(app);
        return app;
      })
      .catch((err) => {
        appPromise = null;
        throw err;
      });
  }
  return appPromise;
}

export default async function handler(req: IncomingMessage, res: ServerResponse) {
  try {
    const app = await getApp();
    return app(req as any, res as any);
  } catch (err) {
    console.error('Vercel handler error:', err);
    if (!res.headersSent) {
      res.statusCode = 500;
      res.setHeader('Content-Type', 'application/json');
      res.end(JSON.stringify({ error: 'Server initialization failed. Please try again.' }));
    }
  }
}
