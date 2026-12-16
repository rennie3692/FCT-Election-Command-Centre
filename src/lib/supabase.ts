import { createClient, type SupabaseClient } from '@supabase/supabase-js';

const rawUrl = (import.meta.env.VITE_SUPABASE_URL as string | undefined)?.trim() ?? '';
const rawAnonKey = (import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined)?.trim() ?? '';

export const isSupabaseConfigured: boolean =
  Boolean(rawUrl && rawAnonKey) &&
  rawUrl.startsWith('https://') &&
  !rawUrl.includes('your-project-ref');

export const supabaseConfigStatus = {
  hasUrl: Boolean(rawUrl),
  hasAnonKey: Boolean(rawAnonKey),
  isValidUrl: rawUrl.startsWith('https://') && !rawUrl.includes('your-project-ref'),
  urlPreview: rawUrl ? rawUrl.replace(/^(https:\/\/[^.]+).*/, '$1.supabase.co') : null,
};

let clientInstance: SupabaseClient | null = null;

export function getSupabaseClient(): SupabaseClient {
  if (!isSupabaseConfigured) {
    throw new Error(
      'Supabase is not configured. Set VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY in your environment variables.'
    );
  }
  if (!clientInstance) {
    clientInstance = createClient(rawUrl, rawAnonKey, {
      auth: {
        persistSession: true,
        autoRefreshToken: true,
        detectSessionInUrl: false,
      },
      realtime: {
        params: {
          eventsPerSecond: 5,
        },
      },
    });
  }
  return clientInstance;
}
