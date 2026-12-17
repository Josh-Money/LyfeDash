import { assert, assertEquals, assertRejects } from 'jsr:@std/assert';
import { hevy, RateLimited, Reauth, type Store, type Tokens, type TokenResponse } from './hevy.ts';

const NOW = new Date('2026-01-01T00:00:00Z');
const at = (s: number) => new Date(NOW.getTime() + s * 1000).toISOString();

function setup(opts: { tokens?: Tokens | null; claim?: boolean; rateOk?: (k: string) => boolean } = {}) {
  Deno.env.set('HEVY_CLIENT_ID', 'cid');
  Deno.env.set('HEVY_CLIENT_SECRET', 'sec');
  const log: string[] = [];
  let tokens: Tokens | null = opts.tokens === undefined
    ? { access_token: 'A1', access_expires_at: at(3600), refresh_token: 'R1', refreshing_until: null }
    : opts.tokens;
  const store: Store = {
    takeRate: (k) => (log.push('rate:' + k), Promise.resolve(opts.rateOk?.(k) ?? true)),
    claimRefresh: () => (log.push('claim'), Promise.resolve(opts.claim ?? true)),
    readTokens: () => Promise.resolve(tokens),
    saveTokens: (_u, t: TokenResponse, now) => {
      log.push('save');
      tokens = { access_token: t.access_token, refresh_token: t.refresh_token, access_expires_at: new Date(now.getTime() + t.expires_in * 1000).toISOString(), refreshing_until: null };
      return Promise.resolve();
    },
    forgetUser: () => (log.push('forget'), tokens = null, Promise.resolve()),
  };
  const calls: { url: string; auth: string | null }[] = [];
  const fakeFetch = (handler: (url: string, n: number) => Response) => {
    let n = 0;
    return ((url: string, init?: RequestInit) => {
      const auth = new Headers(init?.headers).get('authorization');
      calls.push({ url, auth });
      log.push(url.includes('/api/token') ? 'post-token' : 'api:' + auth);
      return Promise.resolve(handler(url, n++));
    }) as typeof fetch;
  };
  const mk = (h: (url: string, n: number) => Response) =>
    hevy('u1', { store, fetch: fakeFetch(h), now: () => NOW, sleep: () => Promise.resolve() });
  return { log, calls, mk, setTokens: (t: Tokens | null) => (tokens = t) };
}
const json = (o: unknown, status = 200) => new Response(JSON.stringify(o), { status });
const newTokens = { access_token: 'A2', refresh_token: 'R2', expires_in: 3600 };

Deno.test('get adds bearer and takes ip rate', async () => {
  const s = setup();
  assertEquals(await s.mk(() => json({ ok: 1 })).get('/v1/workouts', { page: 1 }), { ok: 1 });
  assertEquals(s.log, ['rate:ip', 'api:Bearer A1']);
  assertEquals(s.calls[0].url, 'https://api.hevyapp.com/v1/workouts?page=1');
});

Deno.test('routine PUT takes both rate keys; empty body is null', async () => {
  const s = setup();
  assertEquals(await s.mk(() => new Response(null, { status: 200 })).put('/v1/routines/r1', { routine: {} }), null);
  assertEquals(s.log.slice(0, 2), ['rate:ip', 'rate:put:u1']);
});

Deno.test('rate refused throws RateLimited', async () => {
  const s = setup({ rateOk: (k) => k !== 'ip' });
  await assertRejects(() => s.mk(() => json({})).get('/v1/x'), RateLimited);
  assertEquals(s.calls.length, 0);
});

Deno.test('no tokens throws Reauth', async () => {
  const s = setup({ tokens: null });
  await assertRejects(() => s.mk(() => json({})).get('/v1/x'), Reauth);
});

Deno.test('near expiry refreshes and saves before the API call', async () => {
  const s = setup({ tokens: { access_token: 'A1', access_expires_at: at(30), refresh_token: 'R1', refreshing_until: null } });
  await s.mk((url) => url.includes('/api/token') ? json(newTokens) : json({ ok: 1 })).get('/v1/x');
  assertEquals(s.log, ['rate:ip', 'claim', 'post-token', 'save', 'api:Bearer A2']);
});

Deno.test('401 refreshes and retries once', async () => {
  const s = setup();
  const h = (url: string, n: number) => url.includes('/api/token') ? json(newTokens) : n === 0 ? json({}, 401) : json({ ok: 1 });
  assertEquals(await s.mk(h).get('/v1/x'), { ok: 1 });
  assertEquals(s.log, ['rate:ip', 'api:Bearer A1', 'claim', 'post-token', 'save', 'rate:ip', 'api:Bearer A2']);
});

Deno.test('refresh 400 invalid_grant forgets the user and throws Reauth', async () => {
  const s = setup({ tokens: { access_token: 'A1', access_expires_at: at(10), refresh_token: 'R1', refreshing_until: null } });
  await assertRejects(() => s.mk(() => json({ error: 'invalid_grant' }, 400)).get('/v1/x'), Reauth);
  assert(s.log.includes('forget'));
});

for (const [status, body] of [[401, { error: 'invalid_client' }], [400, { error: 'invalid_request' }], [400, 'not json']] as const) {
  Deno.test(`refresh ${status} ${JSON.stringify(body)} keeps the user and throws a plain error`, async () => {
    const s = setup({ tokens: { access_token: 'A1', access_expires_at: at(10), refresh_token: 'R1', refreshing_until: null } });
    const res = () => typeof body === 'string' ? new Response(body, { status }) : json(body, status);
    const e = await assertRejects(() => s.mk(res).get('/v1/x'));
    assert(!(e instanceof Reauth));
    assert(!s.log.includes('forget'));
  });
}

Deno.test('429 throws RateLimited', async () => {
  const s = setup();
  await assertRejects(() => s.mk(() => new Response(null, { status: 429 })).get('/v1/x'), RateLimited);
});

Deno.test('claim refused then another worker refreshed: uses theirs, no refresh post', async () => {
  let sleeps = 0;
  const c = hevy('u1', {
    store: (() => {
      // wrap: after first sleep the other worker's tokens appear
      return {
        takeRate: () => Promise.resolve(true),
        claimRefresh: () => Promise.resolve(false),
        readTokens: () => Promise.resolve(sleeps === 0
          ? { access_token: 'A1', access_expires_at: at(10), refresh_token: 'R1', refreshing_until: at(30) }
          : { access_token: 'A9', access_expires_at: at(3600), refresh_token: 'R9', refreshing_until: null }),
        saveTokens: () => Promise.reject(new Error('should not save')),
        forgetUser: () => Promise.reject(new Error('should not forget')),
      } as Store;
    })(),
    fetch: ((url: string, init?: RequestInit) => {
      assert(!url.includes('/api/token'));
      assertEquals(new Headers(init?.headers).get('authorization'), 'Bearer A9');
      return Promise.resolve(json({ ok: 1 }));
    }) as typeof fetch,
    now: () => NOW,
    sleep: () => (sleeps++, Promise.resolve()),
  });
  assertEquals(await c.get('/v1/x'), { ok: 1 });
  assertEquals(sleeps, 1);
});
