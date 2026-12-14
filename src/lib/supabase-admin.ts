import { createClient, type SupabaseClient } from '@supabase/supabase-js';

function pickValidEnv(candidates: Array<string | undefined>): string {
  for (const raw of candidates) {
    const trimmed = (raw || '').trim();
    if (!trimmed) continue;
    const upper = trimmed.toUpperCase();
    if (upper.includes('YOUR_SUPABASE_') || upper.includes('PLACEHOLDER')) continue;
    return trimmed;
  }
  return '';
}

const supabaseUrl = pickValidEnv([
  process.env.SUPABASE_URL,
  process.env.VITE_SUPABASE_URL,
  process.env.NEXT_PUBLIC_SUPABASE_URL,
])
  .replace(/\/rest\/v1\/?$/i, '')
  .replace(/\/+$/, '');
const serviceRoleKey = pickValidEnv([process.env.SUPABASE_SERVICE_ROLE_KEY]);

export const isSupabaseAdminConfigured = Boolean(supabaseUrl && serviceRoleKey);

export const supabaseAdmin: SupabaseClient | null = isSupabaseAdminConfigured
  ? createClient(supabaseUrl, serviceRoleKey, {
      auth: {
        autoRefreshToken: false,
        persistSession: false,
      },
    })
  : null;
