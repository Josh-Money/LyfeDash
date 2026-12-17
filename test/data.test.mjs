// node --import tsx --test test/data.test.mjs: runs src/lib/data.ts
// with injected fetch / storage / location / history / clock, plus a shape check of the demo seed.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as D from '../src/lib/data.ts';
import { buildSeed } from '../scripts/seed.mjs';

const ZONE = Intl.DateTimeFormat().resolvedOptions().timeZone;
const plain = (x) => JSON.parse(JSON.stringify(x));
const tick = () => new Promise((r) => setTimeout(r, 0));
const flush = async () => { for (let i = 0; i < 5; i++) await tick(); };

const mkState = (over = {}) => ({
  user: { id: 'u1', username: 'x', profile_pic: null, tz: ZONE },
  sync: { firstSyncAt: '2026-01-01T00:00:00Z', lastSyncAt: '2026-01-01T00:00:00Z', running: false },
  gainlings: {}, xpEvents: [], workouts: [], templates: {}, routines: [], exerciseSettings: {}, changes: [], prompts: [], ...over,
});

// routes: { 'GET /api/state': body | (call) => body | { status, body } }
function env({ apiBase = 'https://api.test', hash = '', search = '', session = null, routes = {} } = {}) {
  const store = new Map(session ? [['ld.session', session]] : []);
  const storage = { getItem: (k) => (store.has(k) ? store.get(k) : null), setItem: (k, v) => store.set(k, String(v)), removeItem: (k) => store.delete(k) };
  const calls = [], states = [], statuses = [], replaced = [], timers = [];
  let t = 1000000;
  const fetch = async (url, init = {}) => {
    const key = (init.method || 'GET') + ' ' + url.replace(apiBase, '');
    calls.push({ key, headers: init.headers, body: init.body });
    let r = routes[key];
    if (typeof r === 'function') r = r({ key, body: init.body });
    if (r === 'offline') throw new TypeError('fetch failed');
    if (r === undefined) r = { status: 404, body: { error: 'not_found' } };
    const res = r && r.status ? r : { status: 200, body: r };
    return { ok: res.status < 400, status: res.status, json: async () => res.body };
  };
  const opts = {
    apiBase, fetch, storage, now: () => t, setTimeout: (fn, ms) => timers.push({ fn, ms }),
    location: { hash, search, pathname: '/app/' }, history: { replaceState: (...a) => replaced.push(a) },
    onState: (s, st) => states.push(plain(s)), onStatus: (s) => statuses.push(plain(s)),
  };
  const step = async () => { const x = timers.shift(); t += x.ms; x.fn(); await flush(); };
  return { data: D, opts, calls, states, statuses, replaced, timers, storage, step, clock: () => t };
}

test('#s= fragment is stored, removed from the URL, and sent as X-LD-Session', async () => {
  const e = env({ hash: '#s=abc-DEF_1', routes: { 'GET /api/state': mkState() } });
  await e.data.start(e.opts);
  assert.equal(e.storage.getItem('ld.session'), 'abc-DEF_1');
  assert.deepEqual(plain(e.replaced), [[null, '', '/app/']]);
  assert.equal(e.calls[0].headers['X-LD-Session'], 'abc-DEF_1');
  assert.equal(e.states.length, 1);
  assert.equal(e.statuses.at(-1).state, 'live');
  assert.equal(e.data.data.connectUrl, 'https://api.test/oauth/start');
});

test('no session means signed_out; #auth_error= is reported and removed', async () => {
  let e = env();
  await e.data.start(e.opts);
  assert.deepEqual(e.statuses, [{ state: 'signed_out' }]);
  assert.equal(e.calls.length, 0);
  e = env({ hash: '#auth_error=access_denied' });
  await e.data.start(e.opts);
  assert.deepEqual(e.statuses, [{ state: 'signed_out', message: 'Hevy sign-in was cancelled' }]);
  assert.equal(e.replaced.length, 1);
  e = env({ hash: '#auth_error=bad_state' });
  await e.data.start(e.opts);
  assert.equal(e.statuses[0].message, 'Hevy sign-in failed. Try again');
});

test('demo mode (no apiBase, or ?demo) reads seed.json and rejects every action', async () => {
  for (const o of [{ apiBase: '' }, { search: '?demo' }]) {
    const e = env({ ...o, session: 's', routes: { 'GET /seed.json': mkState() } });
    await e.data.start(e.opts);
    assert.equal(e.data.data.demo, true);
    assert.ok(e.calls[0].key.endsWith('seed.json'));
    assert.deepEqual(e.statuses, [{ state: 'demo' }]);
    assert.equal(e.states.length, 1);
    await assert.rejects(e.data.buy('cape'), (err) => err.status === 0 && err.error === 'demo' && err.message === 'Demo: connect Hevy to use this');
    assert.equal(e.calls.length, 1);
  }
});

test('401 clears the session and reports signed_out', async () => {
  const e = env({ session: 'tok', routes: { 'GET /api/state': { status: 401, body: { error: 'signed_out' } } } });
  await e.data.start(e.opts);
  assert.equal(e.storage.getItem('ld.session'), null);
  assert.equal(e.statuses.at(-1).state, 'signed_out');
  assert.equal(e.states.length, 0);
});

test('actions resolve to the new State; failures carry status, error and a short message', async () => {
  const e = env({
    session: 'tok',
    routes: {
      'GET /api/state': mkState(),
      'POST /api/changes/c1/undo': { status: 409, body: { error: 'conflict', conflicts: [{ a: 1 }] } },
      'POST /api/changes/c2/undo': () => mkState({ changes: [{ id: 'c2' }] }),
      'POST /api/sync': { status: 429, body: { error: 'too_soon' } },
      'PUT /api/goal': { status: 503, body: { error: 'busy' } },
      'POST /api/shop/buy': { status: 429, body: { error: 'rate_limited' } },
      'POST /api/shop/equip': 'offline',
    },
  });
  await e.data.start(e.opts);
  const s = await e.data.undo('c2');
  assert.equal(s.changes[0].id, 'c2');
  await assert.rejects(e.data.undo('c1'), (x) => x.status === 409 && x.error === 'conflict' && x.message === 'Nothing to undo: the routine changed in Hevy' && x.conflicts.length === 1);
  await assert.rejects(e.data.setGoal(4), (x) => x.status === 503 && x.message === 'Hevy is busy. Try again in a moment');
  await assert.rejects(e.data.buy('cape'), (x) => x.status === 429 && x.message === 'Hevy is rate limiting us. Try again in a few minutes');
  await assert.rejects(e.data.equip('chest', 'head', 'cape'), (x) => x.status === 0 && x.message === 'You are offline');
  await assert.rejects(e.data.syncNow(), (x) => x.status === 429 && /moment ago/.test(x.message));
  assert.equal(JSON.parse(e.calls.find((c) => c.key === 'PUT /api/goal').body).goal, 4);
});

test('onState fires only when the State changed', async () => {
  let n = 0;
  const e = env({ session: 'tok', routes: { 'GET /api/state': () => mkState({ sync: { firstSyncAt: 'x', lastSyncAt: 'x', running: n++ < 3 } }, ) } });
  await e.data.start(e.opts); // running: true
  assert.equal(e.states.length, 1);
  assert.equal(e.statuses.at(-1).state, 'syncing');
  assert.equal(e.timers[0].ms, 5000);
  await e.step(); // identical State, still running
  assert.equal(e.states.length, 1);
  await e.step(); // running
  await e.step(); // running: false, a change
  assert.equal(e.states.length, 2);
  assert.equal(e.statuses.at(-1).state, 'live');
  assert.equal(e.timers.length, 0);
});

test('first-sync polling runs every 3 s and stops after 2 minutes with status offline', async () => {
  const e = env({ session: 'tok', routes: { 'GET /api/state': mkState({ sync: { firstSyncAt: null, lastSyncAt: null, running: true } }) } });
  await e.data.start(e.opts);
  assert.equal(e.statuses.at(-1).state, 'syncing');
  assert.equal(e.timers[0].ms, 3000);
  let guard = 0;
  while (e.timers.length && guard++ < 100) await e.step();
  const fetches = e.calls.filter((c) => c.key === 'GET /api/state').length;
  assert.ok(fetches >= 40 && fetches <= 42, 'fetches: ' + fetches);
  assert.equal(e.statuses.at(-1).state, 'offline');
  assert.match(e.statuses.at(-1).message, /Reload/);
  assert.equal(e.timers.length, 0);
});

test('a differing browser zone is sent once via PUT /api/profile; its failure is ignored', async () => {
  const e = env({ session: 'tok', routes: { 'GET /api/state': () => mkState({ user: { id: 'u1', tz: 'Mars/Phobos' }, sync: { firstSyncAt: 'x', lastSyncAt: 'x', running: true } }), 'PUT /api/profile': { status: 400, body: { error: 'bad_tz' } } } });
  await e.data.start(e.opts);
  await e.step();
  await e.step();
  await flush();
  assert.equal(e.calls.filter((c) => c.key === 'PUT /api/profile').length, 1);
  assert.equal(JSON.parse(e.calls.find((c) => c.key === 'PUT /api/profile').body).tz, ZONE);
});

test('the State returned by the time zone PUT is applied', async () => {
  const st = (tz, streak) => mkState({ user: { id: 'u1', tz }, sync: { firstSyncAt: 'x', lastSyncAt: 'x', running: false }, gainlings: { streak } });
  const e = env({ session: 'tok', routes: { 'GET /api/state': () => st('Mars/Phobos', 1), 'PUT /api/profile': () => st(ZONE, 2) } });
  await e.data.start(e.opts);
  await flush();
  assert.equal(e.states.length, 2);
  assert.equal(e.states[1].user.tz, ZONE);
  assert.equal(e.states[1].gainlings.streak, 2);
});

test('logout ends the session', async () => {
  const e = env({ session: 'tok', routes: { 'GET /api/state': mkState(), 'POST /api/logout': { ok: true } } });
  await e.data.start(e.opts);
  await e.data.logout();
  assert.equal(e.storage.getItem('ld.session'), null);
});

test('demo seed has the State shape, six Gainlings and the planned prompts', () => {
  const s = buildSeed(new Date('2026-12-16T12:00:00Z'));
  for (const k of Object.keys(mkState())) assert.ok(k in s, 'missing ' + k);
  assert.equal(s.gainlings.gainlings.length, 6);
  assert.ok(s.sync.firstSyncAt);
  assert.equal(s.routines.length, 3);
  assert.equal(s.routines.filter((r) => r.enabled).length, 2);
  assert.deepEqual(s.prompts.map((p) => p.kind).sort(), ['new_exercise', 'range_setup', 'stall']);
  assert.ok(s.changes.some((c) => c.undone_at) && s.changes.some((c) => c.kind === 'undo'));
  assert.ok(s.gainlings.gains.balance >= 0);
  assert.ok(JSON.stringify(s).length < 400 * 1024);
});

test('onboarding writes: step, done, and an immediate goal; a retried first sync gets a fresh polling window', async () => {
  const run = { firstSyncAt: null, lastSyncAt: null, running: true, progress: { done: 1, total: 5 } };
  let running = true;
  const st = (o) => mkState({ sync: { ...run, running }, ...o });
  const e = env({
    session: 'tok',
    routes: {
      'GET /api/state': () => st(),
      'POST /api/onboarding': ({ body }) => st({ onboarding: { done: !!JSON.parse(body).done, step: JSON.parse(body).step || 'goal', suggestedGoal: 3 } }),
      'PUT /api/goal': () => st(),
      'POST /api/sync': () => { running = true; return st(); },
    },
  });
  await e.data.start(e.opts);
  await e.data.onboardingStep('goal');
  await e.data.finishOnboarding();
  await e.data.setGoal(5, true);
  await e.data.setGoal(4);
  const body = (k, i = 0) => JSON.parse(e.calls.filter((c) => c.key === k)[i].body);
  assert.deepEqual(body('POST /api/onboarding', 0), { step: 'goal' });
  assert.deepEqual(body('POST /api/onboarding', 1), { done: true });
  assert.deepEqual(body('PUT /api/goal', 0), { goal: 5, immediate: true });
  assert.deepEqual(body('PUT /api/goal', 1), { goal: 4 });
  // Polling gives up after 2 minutes of a failed first sync; Try again (running again) restarts the window.
  running = false;
  for (let i = 0; i < 45 && (await e.step().then(() => true, () => false)); i++);
  assert.equal(e.statuses.at(-1).state, 'offline');
  await e.data.syncNow();
  assert.equal(e.statuses.at(-1).state, 'syncing');
});
