import test from 'node:test';
import assert from 'node:assert/strict';
import { resolveSupabaseConfig } from './supabase';

test('resolveSupabaseConfig handles missing, invalid, and valid Vite Supabase env vars', () => {
  assert.deepEqual(resolveSupabaseConfig({}), {
    url: null,
    publishableKey: null,
    isConfigured: false,
  });

  assert.deepEqual(
    resolveSupabaseConfig({
      VITE_SUPABASE_URL: 'not-a-url',
      VITE_SUPABASE_PUBLISHABLE_KEY: 'sb_publishable_test',
    }),
    {
      url: null,
      publishableKey: 'sb_publishable_test',
      isConfigured: false,
    }
  );

  assert.deepEqual(
    resolveSupabaseConfig({
      VITE_SUPABASE_URL: 'https://example.supabase.co',
      VITE_SUPABASE_PUBLISHABLE_KEY: 'sb_publishable_test_key',
    }),
    {
      url: 'https://example.supabase.co',
      publishableKey: 'sb_publishable_test_key',
      isConfigured: true,
    }
  );
});
