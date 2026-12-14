import { createClient, type SupabaseClient } from '@supabase/supabase-js';

export function normalizeSupabaseUrl(raw: string): string {
  return raw
    .trim()
    .replace(/\/rest\/v1\/?$/i, '')
    .replace(/\/+$/, '');
}

const buildSupabaseUrl = normalizeSupabaseUrl(import.meta.env.VITE_SUPABASE_URL || '');
const buildSupabaseAnonKey = (
  import.meta.env.VITE_SUPABASE_ANON_KEY ||
  import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY ||
  ''
).trim();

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
  const cleanKey = (anonKey || '').trim();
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
