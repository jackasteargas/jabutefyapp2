import 'dotenv/config';
import http from 'http';
import fs from 'fs';
import path from 'path';
import express from 'express';
import { createServer as createViteServer } from 'vite';
import { createExpressApp } from './src/server/app.ts';
import { registerSeoRoutes } from './src/server/seoAndLinks.ts';
import { setupWebSocketServer } from './src/server/ws.ts';

async function startServer() {
  const app = await createExpressApp();

  const server = http.createServer(app);
  server.requestTimeout = 300_000;
  setupWebSocketServer(server);

  const isProd = process.env.NODE_ENV === 'production';
  if (!isProd) {
    const vite = await createViteServer({
      server: { middlewareMode: true, hmr: false },
      appType: 'spa',
    });
    registerSeoRoutes(app, {
      isDevMode: true,
      transformDevHtml: (url, html) => vite.transformIndexHtml(url, html),
    });
    app.use(vite.middlewares);
  } else {
    registerSeoRoutes(app);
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
    app.get('*', (req, res) => {
      const indexFile = path.resolve(distDir, 'index.html');
      if (fs.existsSync(indexFile)) {
        applyNoCacheHeaders(res);
        const envUrl = (process.env.APP_URL || '').trim().replace(/\/+$/, '');
        const rawProto = (req.get('x-forwarded-proto') || req.protocol || 'https').split(',')[0].trim().toLowerCase();
        const proto = rawProto === 'http' ? 'http' : 'https';
        const host = (req.get('x-forwarded-host') || req.get('host') || '')
          .split(',')[0]
          .trim()
          .replace(/[^a-zA-Z0-9.:-]/g, '');
        const origin = envUrl || (host ? `${proto}://${host}` : '');
        if (!origin) {
          res.sendFile(indexFile);
          return;
        }
        const rawHtml = fs.readFileSync(indexFile, 'utf8');
        let currentUrl = `${origin}/`;
        try {
          const parsedUrl = new URL(req.path || '/', origin);
          currentUrl = `${origin}${parsedUrl.pathname}`;
        } catch {
          currentUrl = `${origin}/`;
        }
        const escapeHtmlAttr = (val: string) =>
          val
            .replace(/&/g, '&amp;')
            .replace(/"/g, '&quot;')
            .replace(/'/g, '&#39;')
            .replace(/</g, '&lt;')
            .replace(/>/g, '&gt;');
        const safeCurrentUrl = escapeHtmlAttr(currentUrl);
        const bannerUrl = escapeHtmlAttr(`${origin}/src/assets/images/jabutefy_share_banner_1797712450113.jpg`);
        const resolvedHtml = rawHtml
          .replace('</head>', `<link rel="canonical" href="${safeCurrentUrl}" />\n  </head>`)
          .replace('<meta property="og:url" content="" />', `<meta property="og:url" content="${safeCurrentUrl}" />`)
          .replaceAll('content="/src/assets/images/jabutefy_share_banner_1797712450113.jpg"', `content="${bannerUrl}"`)
          .replaceAll('"/src/assets/images/jabutefy_share_banner_1797712450113.jpg"', `"${bannerUrl}"`);
        res.type('text/html').send(resolvedHtml);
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
