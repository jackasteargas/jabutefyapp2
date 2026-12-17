import 'dotenv/config';
import http from 'http';
import fs from 'fs';
import path from 'path';
import express from 'express';
import { lt } from 'drizzle-orm';
import { createServer as createViteServer } from 'vite';
import { db, isDatabaseConfigured } from './src/db/index.ts';
import { stories } from './src/db/schema.ts';
import { createExpressApp } from './src/server/app.ts';
import { setupWebSocketServer } from './src/server/ws.ts';

async function startServer() {
  const app = await createExpressApp();

  // Background story cleanup every 15 minutes (removes stories expired > 24h ago)
  const cleanupTimer = setInterval(async () => {
    if (!isDatabaseConfigured) return;
    try {
      const cutoff = new Date(Date.now() - 24 * 3_600_000);
      await db.delete(stories).where(lt(stories.expiresAt, cutoff));
    } catch {
      // Non-fatal background task
    }
  }, 15 * 60_000);
  cleanupTimer.unref();

  const server = http.createServer(app);
  server.requestTimeout = 300_000;
  setupWebSocketServer(server);

  const isProd = process.env.NODE_ENV === 'production';
  if (!isProd) {
    const vite = await createViteServer({
      server: { middlewareMode: true, hmr: false },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    const applyNoCacheHeaders = (res: express.Response) => {
      res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate');
      res.setHeader('Pragma', 'no-cache');
      res.setHeader('Expires', '0');
    };
    app.use(
      express.static(distDir, {
        setHeaders: (res, filePath) => {
          const normalized = filePath.replace(/\\/g, '/');
          if (
            normalized.endsWith('.html') ||
            normalized.endsWith('/sw.js') ||
            normalized.endsWith('/version.json') ||
            normalized.endsWith('/manifest.webmanifest')
          ) {
            applyNoCacheHeaders(res);
          } else if (normalized.includes('/assets/')) {
            res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
          }
        },
      })
    );
    app.get('*', (_req, res) => {
      const indexFile = path.resolve(distDir, 'index.html');
      if (fs.existsSync(indexFile)) {
        applyNoCacheHeaders(res);
        res.sendFile(indexFile);
      } else {
        res.status(404).send('Build not found');
      }
    });
  }

  const portArgIdx = process.argv.findIndex((a) => a === '--port' || a.startsWith('--port='));
  let cliPort: number | undefined;
  if (portArgIdx !== -1) {
    const arg = process.argv[portArgIdx];
    const raw = arg.includes('=') ? arg.split('=')[1] : process.argv[portArgIdx + 1];
    const parsed = Number(raw);
    if (Number.isInteger(parsed) && parsed > 0) cliPort = parsed;
  }

  const PORT = cliPort ?? (isProd ? Number(process.env.PORT || 3000) : 3000);
  server.listen(PORT, '0.0.0.0', () => {
    console.log(`Jabutefy server listening on port ${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
