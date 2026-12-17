import type { Db } from './db.ts';
import { forgetUser } from './forget.ts';

export class RateLimited extends Error {}
export class Reauth extends Error {}
export type TokenResponse = { access_token: string; refresh_token: string; expires_in: number; token_type?: string; user_id?: string | number; username?: string; profile_pic?: string };
export type Tokens = { access_token: string; access_expires_at: string; refresh_token: string; refreshing_until: string | null };
export interface Store {
  takeRate(key: string, max: number, windowS: number): Promise<boolean>;
  claimRefresh(uid: string, leaseS: number): Promise<boolean>;
  readTokens(uid: string): Promise<Tokens | null>;
  saveTokens(uid: string, t: TokenResponse, now: Date): Promise<void>;
  forgetUser(uid: string): Promise<void>; // refresh rejected: the connection is over, erase the user's data
}

const BASE = 'https://api.hevyapp.com';
const TOKEN_URL = 'https://hevy.com/api/token';

function check<T>(r: { data: T; error: { message: string } | null }, what: string): T {
  if (r.error) throw new Error(`${what}: ${r.error.message}`);
  return r.data;
}

export function dbStore(d: Db): Store {
  return {
    async takeRate(key, max, windowS) {
      return check(await d.rpc('take_rate', { p_key: key, p_max: max, p_window_s: windowS }), 'take_rate') === true;
    },
    async claimRefresh(uid, leaseS) {
      return check(await d.rpc('claim_refresh', { p_uid: uid, p_lease_s: leaseS }), 'claim_refresh') === true;
    },
    async readTokens(uid) {
      return check(
        await d.from('tokens').select('access_token, access_expires_at, refresh_token, refreshing_until').eq('hevy_user_id', uid).maybeSingle(),
        'read tokens',
      ) as Tokens | null;
    },
    async saveTokens(uid, t, now) {
      check(
        await d.from('tokens').upsert({
          hevy_user_id: uid,
          access_token: t.access_token,
          refresh_token: t.refresh_token,
          access_expires_at: new Date(now.getTime() + t.expires_in * 1000).toISOString(),
          refreshing_until: null,
          updated_at: now.toISOString(),
        }),
        'save tokens',
      );
    },
    forgetUser: (uid) => forgetUser(d, uid),
  };
}

export async function saveTokens(d: Db, uid: string, t: TokenResponse): Promise<void> {
  await dbStore(d).saveTokens(uid, t, new Date());
}

function tokenPost(params: Record<string, string>, f: typeof fetch): Promise<Response> {
  return f(TOKEN_URL, {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ ...params, client_id: Deno.env.get('HEVY_CLIENT_ID')!, client_secret: Deno.env.get('HEVY_CLIENT_SECRET')! }),
    signal: AbortSignal.timeout(20_000), // must end inside the 30 s refresh claim, so no second worker reuses the refresh token
  });
}

export async function exchangeCode(code: string, deps: { fetch?: typeof fetch } = {}): Promise<TokenResponse> {
  const r = await tokenPost({ grant_type: 'authorization_code', code }, deps.fetch ?? fetch);
  if (!r.ok) throw new Error(`token exchange failed: ${r.status}`);
  return await r.json();
}

export function hevy(
  uid: string,
  deps: { store?: Store; fetch?: typeof fetch; now?: () => Date; sleep?: (ms: number) => Promise<void> } = {},
) {
  const f = deps.fetch ?? fetch;
  const now = deps.now ?? (() => new Date());
  const sleep = deps.sleep ?? ((ms: number) => new Promise<void>((r) => setTimeout(r, ms)));
  let store = deps.store;
  const st = async () => store ??= dbStore((await import('./db.ts')).db());

  const fresh = (t: Tokens, stale?: string) =>
    t.access_token !== stale && new Date(t.access_expires_at).getTime() > now().getTime() + 60_000;

  // Returns a usable access token; `stale` is the token that just failed or is about to expire.
  async function refresh(s: Store, stale: string): Promise<string> {
    if (!await s.claimRefresh(uid, 30)) {
      for (let i = 0; i < 12; i++) {
        await sleep(250);
        const t = await s.readTokens(uid);
        if (t && fresh(t, stale)) return t.access_token;
      }
      throw new Error('refresh_busy');
    }
    const cur = await s.readTokens(uid);
    if (!cur) throw new Reauth('no tokens');
    if (fresh(cur, stale)) return cur.access_token; // another worker refreshed just before our claim
    const r = await tokenPost({ grant_type: 'refresh_token', refresh_token: cur.refresh_token }, f);
    // Only invalid_grant means the user's grant is gone (revoked or expired). Other 400/401s (invalid_client from a
    // mistyped secret, invalid_request) are our fault: erasing on them would wipe every user on the next cron.
    if ((r.status === 400 || r.status === 401) && (await r.json().catch(() => null))?.error === 'invalid_grant') {
      await s.forgetUser(uid);
      throw new Reauth('refresh rejected');
    }
    if (!r.ok) throw new Error(`token refresh failed: ${r.status}`);
    const nt: TokenResponse = await r.json();
    await s.saveTokens(uid, nt, now()); // save before use: refresh tokens are single use
    return nt.access_token;
  }

  async function call(method: 'GET' | 'PUT', path: string, query?: Record<string, string | number>, body?: unknown): Promise<any> {
    const s = await st();
    const isRoutinePut = method === 'PUT' && path.startsWith('/v1/routines/');
    const take = async () => {
      if (!await s.takeRate('ip', 900, 300) || (isRoutinePut && !await s.takeRate('put:' + uid, 18, 300))) {
        throw new RateLimited('rate limited');
      }
    };
    const url = BASE + path + (query ? '?' + new URLSearchParams(Object.entries(query).map(([k, v]) => [k, String(v)])) : '');
    const send = (token: string) =>
      f(url, {
        method,
        headers: { authorization: `Bearer ${token}`, ...(body !== undefined && { 'content-type': 'application/json' }) },
        body: body === undefined ? undefined : JSON.stringify(body),
        signal: AbortSignal.timeout(20_000), // a hung Hevy call must not run the cron past the platform's wall clock
      });

    await take();
    const t = await s.readTokens(uid);
    if (!t) throw new Reauth('no tokens');
    let token = fresh(t) ? t.access_token : await refresh(s, t.access_token);
    let r = await send(token);
    if (r.status === 401) {
      token = await refresh(s, token);
      await take();
      r = await send(token);
    }
    if (r.status === 429) throw new RateLimited('hevy 429');
    if (!r.ok) throw new Error(`hevy ${method} ${path} failed: ${r.status} ${(await r.text().catch(() => '')).slice(0, 300)}`); // Hevy's validation message, never a token
    const text = await r.text();
    return text ? JSON.parse(text) : null;
  }

  return {
    get: (path: string, query?: Record<string, string | number>) => call('GET', path, query),
    put: (path: string, body: unknown) => call('PUT', path, undefined, body),
  };
}
