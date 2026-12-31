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
  const raw = process.env.CAPACITOR_SERVER_URL;
  const trimmed = (raw || '').trim();
  if (!trimmed) return undefined;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return undefined;
    if (/^ais-(dev|pre)-/i.test(parsed.hostname)) return undefined;
    return parsed.origin + parsed.pathname.replace(/\/+$/, '');
  } catch {
    return undefined;
  }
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
    cleartext: false,
  },
  android: {
    allowMixedContent: false,
  },
  plugins: {
    StatusBar: {
      overlaysWebView: true,
    },
    SystemBars: {
      insetsHandling: 'native',
      initialViewportFitValueHint: 'cover',
      hidden: false,
    },
    SplashScreen: {
      launchAutoHide: true,
      launchShowDuration: 0,
      launchFadeOutDuration: 150,
      backgroundColor: '#000000',
    },
    PushNotifications: {
      presentationOptions: ['badge', 'sound', 'alert'],
    },
  },
};

export default config;
