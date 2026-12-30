import { createClient, type SupabaseClient } from '@supabase/supabase-js';

export interface SupabaseEnvConfig {
  url: string | null;
  publishableKey: string | null;
  isConfigured: boolean;
}

/**
 * Resolves and validates public Supabase client configuration from Vite env vars.
 * Keeps the app safe when variables have not yet been supplied in the host.
 */
export function resolveSupabaseConfig(env: {
  VITE_SUPABASE_URL?: string;
  VITE_SUPABASE_PUBLISHABLE_KEY?: string;
}): SupabaseEnvConfig {
  const url = (env.VITE_SUPABASE_URL || '').trim();
  const publishableKey = (env.VITE_SUPABASE_PUBLISHABLE_KEY || '').trim();
  const isValidUrl = url.startsWith('https://') || url.startsWith('http://');
  const isConfigured = Boolean(isValidUrl && publishableKey);

  return {
    url: isValidUrl ? url : null,
    publishableKey: publishableKey || null,
    isConfigured,
  };
}

const viteEnv = import.meta.env as Partial<ImportMetaEnv> | undefined;

const resolvedConfig = resolveSupabaseConfig({
  VITE_SUPABASE_URL: viteEnv?.VITE_SUPABASE_URL,
  VITE_SUPABASE_PUBLISHABLE_KEY: viteEnv?.VITE_SUPABASE_PUBLISHABLE_KEY,
});

export const supabaseUrl = resolvedConfig.url;
export const supabasePublishableKey = resolvedConfig.publishableKey;
export const isSupabaseConfigured = resolvedConfig.isConfigured;

export const supabase: SupabaseClient | null =
  resolvedConfig.isConfigured && resolvedConfig.url && resolvedConfig.publishableKey
    ? createClient(resolvedConfig.url, resolvedConfig.publishableKey)
    : null;

/**
 * Returns the initialized Supabase client or throws a clear error when
 * VITE_SUPABASE_URL / VITE_SUPABASE_PUBLISHABLE_KEY are not yet configured.
 */
export function getSupabaseClient(): SupabaseClient {
  if (!supabase) {
    throw new Error(
      'Supabase client is not configured. Set VITE_SUPABASE_URL and VITE_SUPABASE_PUBLISHABLE_KEY in your environment.'
    );
  }
  return supabase;
}
