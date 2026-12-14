import { createClient, type SupabaseClient } from '@supabase/supabase-js';

function isPlaceholderSupabaseValue(raw: string): boolean {
  const upper = raw.toUpperCase();
  return (
    upper.includes('YOUR_SUPABASE_') ||
    upper.includes('YOUR-PROJECT') ||
    upper.includes('PLACEHOLDER')
  );
}

export function normalizeSupabaseUrl(raw: string): string {
  const cleaned = raw
    .trim()
    .replace(/\/rest\/v1\/?$/i, '')
    .replace(/\/+$/, '');
  return isPlaceholderSupabaseValue(cleaned) ? '' : cleaned;
}

function cleanSupabaseKey(raw: string): string {
  const trimmed = raw.trim();
  return !trimmed || isPlaceholderSupabaseValue(trimmed) ? '' : trimmed;
}

const buildSupabaseUrl = normalizeSupabaseUrl(import.meta.env.VITE_SUPABASE_URL || '');
const buildSupabaseAnonKey = cleanSupabaseKey(
  import.meta.env.VITE_SUPABASE_ANON_KEY ||
    import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY ||
    ''
);

export const isSupabaseConfigured = Boolean(buildSupabaseUrl && buildSupabaseAnonKey);

let clientInstance: SupabaseClient | null = isSupabaseConfigured
  ? createClient(buildSupabaseUrl, buildSupabaseAnonKey, {
      auth: {
        persistSession: true,
        autoRefreshToken: true,
        detectSessionInUrl: true,
      },
    })
  : null;

export const supabase: SupabaseClient | null = clientInstance;

export function getOrCreateSupabaseClient(url?: string, anonKey?: string): SupabaseClient | null {
  if (clientInstance) return clientInstance;
  const cleanUrl = normalizeSupabaseUrl(url || '');
  const cleanKey = cleanSupabaseKey(anonKey || '');
  if (!cleanUrl || !cleanKey) return null;
  clientInstance = createClient(cleanUrl, cleanKey, {
    auth: {
      persistSession: true,
      autoRefreshToken: true,
      detectSessionInUrl: true,
    },
  });
  return clientInstance;
}
