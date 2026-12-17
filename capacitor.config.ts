import fs from 'fs';
import path from 'path';
import dotenv from 'dotenv';
import type { CapacitorConfig } from '@capacitor/cli';

for (const filename of ['.env.production', '.env']) {
  const filePath = path.resolve(process.cwd(), filename);
  if (fs.existsSync(filePath)) {
    dotenv.config({ path: filePath, override: false });
  }
}

function resolveCapacitorServerUrl(): string | undefined {
  const candidates = [process.env.CAPACITOR_SERVER_URL, process.env.VITE_API_BASE_URL];
  for (const raw of candidates) {
    const trimmed = (raw || '').trim();
    if (!trimmed) continue;
    try {
      const parsed = new URL(trimmed);
      if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') continue;
      if (/^ais-(dev|pre)-/i.test(parsed.hostname)) continue;
      return parsed.origin + parsed.pathname.replace(/\/+$/, '');
    } catch {
      continue;
    }
  }
  return undefined;
}

const liveServerUrl = resolveCapacitorServerUrl();

const config: CapacitorConfig = {
  appId: 'com.jabutefy.app',
  appName: 'jabutefy',
  webDir: 'dist',
  server: {
    ...(liveServerUrl ? { url: liveServerUrl } : {}),
    errorPath: 'offline.html',
    androidScheme: 'https',
    cleartext: true,
  },
  android: {
    allowMixedContent: true,
  },
  plugins: {
    StatusBar: {
      overlaysWebView: false,
    },
  },
};

export default config;
