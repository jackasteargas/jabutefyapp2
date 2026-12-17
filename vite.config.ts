import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import fs from 'fs';
import path from 'path';
import {defineConfig, loadEnv} from 'vite';

function normalizeLiveServerUrl(raw?: string): string {
  const trimmed = (raw || '').trim();
  if (!trimmed) return '';
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return '';
    if (/^ais-(dev|pre)-/i.test(parsed.hostname)) return '';
    return parsed.origin + parsed.pathname.replace(/\/+$/, '');
  } catch {
    return '';
  }
}

export default defineConfig(({mode}) => {
  const env = loadEnv(mode, process.cwd(), '');
  const liveServerUrl =
    normalizeLiveServerUrl(env.CAPACITOR_SERVER_URL) ||
    normalizeLiveServerUrl(env.VITE_API_BASE_URL);
  const appBuildId =
    (
      process.env.VERCEL_GIT_COMMIT_SHA ||
      process.env.VERCEL_DEPLOYMENT_ID ||
      `build-${Date.now()}`
    ).trim();

  return {
    define: {
      __CAPACITOR_SERVER_URL__: JSON.stringify(liveServerUrl),
      __APP_BUILD_ID__: JSON.stringify(appBuildId),
    },
    plugins: [
      react(),
      tailwindcss(),
      // Copies src/assets into dist/, writes version.json, and injects build-time live URL into offline.html
      {
        name: 'copy-unbundled-src-assets',
        apply: 'build',
        closeBundle(error?: Error): void {
          if (error) {
            return;
          }
          const distDir = path.resolve(__dirname, 'dist');
          const srcAssets = path.resolve(__dirname, 'src/assets');
          const distAssets = path.resolve(distDir, 'src/assets');
          if (fs.existsSync(distDir) && fs.existsSync(srcAssets)) {
            fs.cpSync(srcAssets, distAssets, {recursive: true, force: true});
          }

          if (fs.existsSync(distDir)) {
            fs.writeFileSync(
              path.resolve(distDir, 'version.json'),
              JSON.stringify({buildId: appBuildId}),
              'utf8'
            );
          }

          const offlineHtmlPath = path.resolve(distDir, 'offline.html');
          if (fs.existsSync(offlineHtmlPath)) {
            const rawHtml = fs.readFileSync(offlineHtmlPath, 'utf8');
            const updatedHtml = rawHtml.replaceAll('__JABUTEFY_LIVE_URL__', liveServerUrl);
            if (updatedHtml !== rawHtml) {
              fs.writeFileSync(offlineHtmlPath, updatedHtml, 'utf8');
            }
          }
        },
      },
    ],
    resolve: {
      alias: {
        '@': path.resolve(__dirname, '.'),
      },
    },
    server: {
      host: '0.0.0.0',
      port: 3000,
      allowedHosts: true as const,
      // HMR is disabled in AI Studio via DISABLE_HMR env var.
      // Do not modify—file watching is disabled to prevent flickering during agent edits.
      hmr: process.env.DISABLE_HMR !== 'true',
      // Disable file watching when DISABLE_HMR is true to save CPU during agent edits.
      watch: process.env.DISABLE_HMR === 'true' ? null : {},
    },
  };
});
