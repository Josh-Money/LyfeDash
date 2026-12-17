import { createClient, type SupabaseClient } from 'npm:@supabase/supabase-js@2';

export type Db = SupabaseClient;

// Unwrap a supabase-js result: its data, or throw with the error (prefixed with `what` when given).
export function ok<T>(r: { data: T; error: { message: string } | null }, what?: string): T {
  if (r.error) throw new Error(what ? `${what}: ${r.error.message}` : r.error.message);
  return r.data;
}

let client: Db | null = null;

export function db(): Db {
  if (client) return client;
  const url = Deno.env.get('SUPABASE_URL');
  const key = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
  if (!url || !key) throw new Error('SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY must be set');
  client = createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
  return client;
}
