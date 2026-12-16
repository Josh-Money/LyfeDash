import { assertEquals } from 'jsr:@std/assert';
import { fakeDb } from '../_shared/fake_db.ts';
import { makeHandler } from './handler.ts';
import { Reauth } from '../_shared/hevy.ts';

const SECRET = 'shh';
const NOW = new Date('2026-01-01T00:00:00Z');
async function sign(body: string) {
  const k = await crypto.subtle.importKey('raw', new TextEncoder().encode(SECRET), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const mac = new Uint8Array(await crypto.subtle.sign('HMAC', k, new TextEncoder().encode(body)));
  return 'sha256=' + [...mac].map((b) => b.toString(16).padStart(2, '0')).join('');
}
const evt = { type: 'workout.created', workoutId: 'W1', userId: 'u1' };

async function run(o: { body?: any; sig?: string | null; events?: any[]; users?: any[]; fail?: boolean } = {}) {
  const d = fakeDb({ users: o.users ?? [{ hevy_user_id: 'u1' }], webhook_events: o.events ?? [] }, { defaults: { webhook_events: { attempts: 0 } } });
  const processed: string[] = [];
  const pending: Promise<unknown>[] = [];
  const handler = makeHandler({
    db: () => d, secret: () => SECRET, now: () => NOW,
    process: (u, w) => { processed.push(u + ':' + w); return o.fail ? Promise.reject(new Error('bad')) : Promise.resolve(); },
    waitUntil: (p) => pending.push(p),
  });
  const body = JSON.stringify(o.body ?? evt);
  const headers: Record<string, string> = {};
  const sig = o.sig === undefined ? await sign(body) : o.sig;
  if (sig) headers['hevy-signature'] = sig;
  const res = await handler(new Request('http://x/webhook', { method: 'POST', body, headers }));
  await Promise.all(pending);
  return { res, d, processed };
}

Deno.test('bad or missing signature: 401, nothing happens', async () => {
  for (const sig of [null, 'sha256=00', 'sha256=zz', await sign('other')]) {
    const r = await run({ sig });
    assertEquals(r.res.status, 401);
    assertEquals(r.processed, []);
  }
});

Deno.test('valid event: 200, processes, marks processed', async () => {
  const r = await run();
  assertEquals(r.res.status, 200);
  assertEquals(r.processed, ['u1:W1']);
  const e = r.d.tables.webhook_events[0];
  assertEquals([e.attempts, e.error, e.processed_at], [1, null, NOW.toISOString()]);
});

Deno.test('ignored: other type, unknown user, garbage body', async () => {
  assertEquals((await run({ body: { ...evt, type: 'workout.deleted' } })).processed, []);
  const u = await run({ users: [] });
  assertEquals([u.res.status, u.processed], [200, []]);
  const g = await run({ body: 'not json{' });
  assertEquals(g.res.status, 200);
});

Deno.test('already processed or claimed: 200, not rerun', async () => {
  const done = await run({ events: [{ workout_id: 'W1', hevy_user_id: 'u1', processed_at: 'x', attempts: 1 }] });
  assertEquals(done.processed, []);
  const busy = await run({ events: [{ workout_id: 'W1', hevy_user_id: 'u1', attempts: 1, claimed_until: '2026-01-01T00:01:00Z' }] });
  assertEquals([busy.res.status, busy.processed], [200, []]);
});

Deno.test('expired claim is retaken', async () => {
  const r = await run({ events: [{ workout_id: 'W1', hevy_user_id: 'u1', attempts: 1, claimed_until: '2025-12-31T00:00:00Z' }] });
  assertEquals(r.processed, ['u1:W1']);
  assertEquals(r.d.tables.webhook_events[0].attempts, 2);
});

Deno.test('failure: still 200, error recorded, claim cleared', async () => {
  const r = await run({ fail: true });
  assertEquals(r.res.status, 200);
  const e = r.d.tables.webhook_events[0];
  assertEquals([e.error, e.claimed_until, e.processed_at ?? null], ['bad', null, null]);
});

Deno.test('Reauth mid-process: 200, nothing recorded for the erased user', async () => {
  const d = fakeDb({ users: [{ hevy_user_id: 'u1' }], webhook_events: [] }, { defaults: { webhook_events: { attempts: 0 } } });
  const pending: Promise<unknown>[] = [];
  const handler = makeHandler({
    db: () => d, secret: () => SECRET, now: () => NOW, waitUntil: (p) => pending.push(p),
    process: () => { d.tables.users.length = 0; d.tables.webhook_events.length = 0; return Promise.reject(new Reauth('refresh rejected')); },
  });
  const body = JSON.stringify(evt);
  const res = await handler(new Request('http://x/webhook', { method: 'POST', body, headers: { 'hevy-signature': await sign(body) } }));
  await Promise.all(pending);
  assertEquals(res.status, 200);
  assertEquals(d.tables.webhook_events.length, 0);
});
