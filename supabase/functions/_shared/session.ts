import type { Db } from './db.ts';

const TTL_MS = 60 * 24 * 3600 * 1000;

export async function sha256hex(s: string): Promise<string> {
  const h = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s));
  return [...new Uint8Array(h)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

export function newToken(): string {
  const b = crypto.getRandomValues(new Uint8Array(32));
  return btoa(String.fromCharCode(...b)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

export async function createSession(d: Db, uid: string, now = new Date()): Promise<string> {
  const token = newToken();
  const { error } = await d.from('sessions').insert({
    token_hash: await sha256hex(token),
    hevy_user_id: uid,
    created_at: now.toISOString(),
    last_seen_at: now.toISOString(),
    expires_at: new Date(+now + TTL_MS).toISOString(),
  });
  if (error) throw new Error('createSession: ' + error.message);
  return token;
}

export async function requireSession(d: Db, req: Request, now = new Date()): Promise<string | null> {
  const token = req.headers.get('x-ld-session');
  if (!token) return null;
  const hash = await sha256hex(token);
  const { data, error } = await d.from('sessions').select('hevy_user_id, expires_at').eq('token_hash', hash).maybeSingle();
  if (error) throw new Error(error.message); // a DB error is not a sign-out
  if (!data || new Date(data.expires_at) <= now) return null;
  await d.from('sessions').update({ last_seen_at: now.toISOString(), expires_at: new Date(+now + TTL_MS).toISOString() }).eq('token_hash', hash);
  return data.hevy_user_id;
}

export async function deleteSession(d: Db, req: Request): Promise<void> {
  const token = req.headers.get('x-ld-session');
  if (token) await d.from('sessions').delete().eq('token_hash', await sha256hex(token));
}
