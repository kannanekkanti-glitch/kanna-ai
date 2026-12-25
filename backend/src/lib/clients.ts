import { createClient, SupabaseClient } from '@supabase/supabase-js';
import OpenAI from 'openai';
import { env } from '../config/env';

let openaiInstance: OpenAI | null = null;
let supabaseAdminInstance: SupabaseClient | null = null;

export function getOpenAIClient(): OpenAI {
  if (!env.OPENAI_API_KEY) {
    throw Object.assign(
      new Error('OpenAI API key is not configured on the server. Set OPENAI_API_KEY in backend/.env.'),
      { statusCode: 503 }
    );
  }
  if (!openaiInstance) {
    openaiInstance = new OpenAI({ apiKey: env.OPENAI_API_KEY });
  }
  return openaiInstance;
}

/**
 * User-scoped Supabase client that respects Row-Level Security (RLS).
 */
export function createUserSupabaseClient(accessToken: string): SupabaseClient {
  if (!env.SUPABASE_URL || !env.SUPABASE_ANON_KEY) {
    throw Object.assign(
      new Error('Supabase is not configured on the server. Set SUPABASE_URL and SUPABASE_ANON_KEY.'),
      { statusCode: 503 }
    );
  }
  return createClient(env.SUPABASE_URL, env.SUPABASE_ANON_KEY, {
    global: {
      headers: {
        Authorization: `Bearer ${accessToken}`,
      },
    },
    auth: {
      autoRefreshToken: false,
      persistSession: false,
    },
  });
}

/**
 * Server-only admin client for privileged operations (account deletion,
 * reading server-only calendar_integrations table).
 */
export function getSupabaseAdmin(): SupabaseClient {
  if (!env.SUPABASE_URL || !env.SUPABASE_SERVICE_ROLE_KEY) {
    throw Object.assign(
      new Error('Supabase service role key is not configured on the server.'),
      { statusCode: 503 }
    );
  }
  if (!supabaseAdminInstance) {
    supabaseAdminInstance = createClient(env.SUPABASE_URL, env.SUPABASE_SERVICE_ROLE_KEY, {
      auth: {
        autoRefreshToken: false,
        persistSession: false,
      },
    });
  }
  return supabaseAdminInstance;
}
