import 'jsr:@supabase/functions-js/edge-runtime.d.ts';
import { db, type Db } from '../_shared/db.ts';
import { exchangeCode, saveTokens } from '../_shared/hevy.ts';
import { redirect } from '../_shared/http.ts';
import { createSession, newToken } from '../_shared/session.ts';
import { fullSync } from '../_shared/sync.ts';

declare const EdgeRuntime: { waitUntil(p: Promise<unknown>): void }; // deno check does not see the jsr d.ts global; runtime provides it

const SCOPES = 'read-workout read-routine modify-routine read-exercise'; // contract lists scopes but not the param name; `scope` assumed
const STATE_TTL_MS = 10 * 60 * 1000;
// The state is also kept in a cookie on the browser that called /oauth/start, so a callback URL
// sent to someone else cannot sign them in to the sender's Hevy account (login CSRF).
const COOKIE = 'ld_oauth_state';
const cookieOf = (req: Request) =>
  req.headers.get('cookie')?.split(';').map((c) => c.trim().split('=')).find(([k]) => k === COOKIE)?.[1] ?? '';
const withCookie = (res: Response, value: string, maxAge: number) => {
  res.headers.append('set-cookie', `${COOKIE}=${value}; Path=/; Max-Age=${maxAge}; HttpOnly; Secure; SameSite=Lax`);
  return res;
};

Deno.serve(async (req) => {
  const url = new URL(req.url);
  const app = Deno.env.get('LD_APP_ORIGIN')!;
  const fail = (code: string) => redirect(`${app}/#auth_error=${code}`);
  try {
    const d = db();
    if (url.pathname.endsWith('/oauth/start')) {
      const state = newToken();
      await d.from('oauth_states').delete().lt('created_at', new Date(Date.now() - STATE_TTL_MS).toISOString());
      const { error } = await d.from('oauth_states').insert({ state });
      if (error) throw new Error(error.message);
      const q = new URLSearchParams({
        client_id: Deno.env.get('HEVY_CLIENT_ID')!,
        redirect_uri: Deno.env.get('HEVY_REDIRECT_URI')!,
        state,
        scope: SCOPES,
      });
      return withCookie(redirect(`https://hevy.com/oauth/authorize?${q}`), state, STATE_TTL_MS / 1000);
    }
    if (url.pathname.endsWith('/oauth/callback')) {
      const res = await callback(url, req, d, app, fail);
      return withCookie(res, '', 0); // single use: clear the cookie on every outcome
    }
    return new Response('not found', { status: 404 });
  } catch (e) {
    console.error('oauth error', (e as Error)?.message);
    return withCookie(fail('server'), '', 0);
  }
});

async function callback(url: URL, req: Request, d: Db, app: string, fail: (code: string) => Response): Promise<Response> {
  const state = url.searchParams.get('state') ?? '';
  const code = url.searchParams.get('code') ?? '';
  const { data } = await d.from('oauth_states').delete().eq('state', state).select(); // consumed on every path
  const err = url.searchParams.get('error');
  if (err) return fail(err === 'access_denied' ? 'access_denied' : 'oauth_error');
  const row = data?.[0];
  if (!row || Date.now() - new Date(row.created_at).getTime() > STATE_TTL_MS) return fail('bad_state');
  if (cookieOf(req) !== state) return fail('bad_state'); // callback must come back to the browser that started
  let t;
  try { t = await exchangeCode(code); } catch { return fail('exchange_failed'); }
  if (t.user_id == null || t.user_id === '') return fail('exchange_failed');
  const uid = String(t.user_id);
  const { error } = await d.from('users').upsert({ hevy_user_id: uid, username: t.username, profile_pic: t.profile_pic, sync_started_at: new Date().toISOString() }); // running at once; never names xp_since, onboarding_step or onboarded_at, so a reconnect keeps them
  if (error) throw new Error(error.message);
  await saveTokens(d, uid, t);
  const token = await createSession(d, uid);
  EdgeRuntime.waitUntil(fullSync(uid).catch((e) => console.error('first sync failed', e?.message)));
  return redirect(`${app}/#s=${token}`);
}
