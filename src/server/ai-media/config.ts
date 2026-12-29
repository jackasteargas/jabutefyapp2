import { eq } from 'drizzle-orm';
import { db, isDatabaseConfigured } from '../../db/index.ts';
import { systemSettings } from '../../db/schema.ts';
import type { AiMediaPolicySettings, ExternalDetectorProvider } from './types.ts';

const SETTINGS_KEY = 'ai_media_detection_settings';
const CACHE_TTL_MS = 15_000;

export const DEFAULT_AI_MEDIA_SETTINGS: AiMediaPolicySettings = {
  enabled: true,
  borderlineThreshold: 50,
  autoRejectThreshold: 80,
  inspectMetadataC2pa: true,
  inspectVisualModel: true,
  externalProvider: 'none',
  updatedAt: new Date(0).toISOString(),
};

let settingsCache: { value: AiMediaPolicySettings; expiresAt: number } | null = null;

function clampInt(raw: unknown, fallback: number, min: number, max: number): number {
  const n = typeof raw === 'number' ? raw : Number(raw);
  if (!Number.isFinite(n)) return fallback;
  return Math.min(max, Math.max(min, Math.round(n)));
}

function normalizeProvider(raw: unknown): ExternalDetectorProvider {
  if (raw === 'sightengine' || raw === 'hive' || raw === 'none') return raw;
  return 'none';
}

export function normalizeAiMediaSettings(
  raw: Partial<AiMediaPolicySettings> | null | undefined
): AiMediaPolicySettings {
  const d = DEFAULT_AI_MEDIA_SETTINGS;
  const borderlineThreshold = clampInt(raw?.borderlineThreshold, d.borderlineThreshold, 10, 95);
  const autoRejectThreshold = Math.max(
    borderlineThreshold + 5,
    clampInt(raw?.autoRejectThreshold, d.autoRejectThreshold, 20, 100)
  );
  return {
    enabled: typeof raw?.enabled === 'boolean' ? raw.enabled : d.enabled,
    borderlineThreshold,
    autoRejectThreshold: Math.min(100, autoRejectThreshold),
    inspectMetadataC2pa:
      typeof raw?.inspectMetadataC2pa === 'boolean'
        ? raw.inspectMetadataC2pa
        : d.inspectMetadataC2pa,
    inspectVisualModel:
      typeof raw?.inspectVisualModel === 'boolean'
        ? raw.inspectVisualModel
        : d.inspectVisualModel,
    externalProvider: normalizeProvider(raw?.externalProvider),
    updatedAt:
      typeof raw?.updatedAt === 'string' && raw.updatedAt
        ? raw.updatedAt
        : new Date().toISOString(),
  };
}

export function invalidateAiMediaSettingsCache() {
  settingsCache = null;
}

export async function getAiMediaSettings(): Promise<AiMediaPolicySettings> {
  if (settingsCache && Date.now() < settingsCache.expiresAt) {
    return settingsCache.value;
  }
  if (!isDatabaseConfigured) {
    return DEFAULT_AI_MEDIA_SETTINGS;
  }
  try {
    const rows = await db
      .select()
      .from(systemSettings)
      .where(eq(systemSettings.key, SETTINGS_KEY))
      .limit(1);
    const parsed = rows[0]?.value ? JSON.parse(rows[0].value) : null;
    const normalized = normalizeAiMediaSettings(parsed);
    settingsCache = { value: normalized, expiresAt: Date.now() + CACHE_TTL_MS };
    return normalized;
  } catch {
    return DEFAULT_AI_MEDIA_SETTINGS;
  }
}

export async function saveAiMediaSettings(
  patch: Partial<AiMediaPolicySettings>
): Promise<AiMediaPolicySettings> {
  const current = await getAiMediaSettings();
  const merged = normalizeAiMediaSettings({
    ...current,
    ...patch,
    updatedAt: new Date().toISOString(),
  });
  if (isDatabaseConfigured) {
    await db
      .insert(systemSettings)
      .values({
        key: SETTINGS_KEY,
        value: JSON.stringify(merged),
        updatedAt: new Date(),
      })
      .onConflictDoUpdate({
        target: systemSettings.key,
        set: { value: JSON.stringify(merged), updatedAt: new Date() },
      });
  }
  settingsCache = { value: merged, expiresAt: Date.now() + CACHE_TTL_MS };
  return merged;
}

export function isExternalProviderConfigured(provider: ExternalDetectorProvider): boolean {
  if (provider === 'sightengine') {
    return Boolean(
      (process.env.SIGHTENGINE_API_USER || '').trim() &&
        (process.env.SIGHTENGINE_API_SECRET || '').trim()
    );
  }
  if (provider === 'hive') {
    return Boolean((process.env.HIVE_AI_API_KEY || '').trim());
  }
  return false;
}

