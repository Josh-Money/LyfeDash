// node --test test/data.test.mjs — runs src/data.js in a fresh vm context per test
// against fake window.claude capabilities (db / mcp / user).
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const SRC = fs.readFileSync(path.join(here, '..', 'src', 'data.js'), 'utf8');
const plain = (x) => JSON.parse(JSON.stringify(x));
const tick = (ms = 0) => new Promise((r) => setTimeout(r, ms));

function fakeStorage(init = {}) {
  const m = new Map(Object.entries(init));
  return { getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)), removeItem: (k) => m.delete(k), _m: m };
}

function fakeDb(docs = {}) {
  const store = new Map(Object.entries(docs).map(([k, v]) => [k, structuredClone(v)]));
  const writes = [];
  const snap = (p) => ({ id: p.split('/').pop(), exists: store.has(p), data: () => (store.has(p) ? structuredClone(store.get(p)) : undefined), metadata: { fromCache: false, hasPendingWrites: false } });
  const listeners = new Map();
  const ref = (p) => {
    if (p.split('/').length % 2) throw new TypeError('odd segments: ' + p);
    return {
      id: p.split('/').pop(), path: p,
      get: async () => snap(p),
      set: async (d) => { writes.push({ path: p, data: structuredClone(d) }); store.set(p, structuredClone(d)); (listeners.get(p) || []).forEach((f) => f(snap(p))); },
      onSnapshot(next) { const l = listeners.get(p) || []; l.push(next); listeners.set(p, l); queueMicrotask(() => next(snap(p))); return () => {}; },
    };
  };
  return { api: Object.freeze({ doc: ref }), store, writes };
}

function fakeMcp(handler) {
  const calls = [];
  const watches = [];
  const api = Object.freeze({
    callTool: async (server, tool, input, opts) => {
      input = plain(input); opts = plain(opts || {});
      calls.push({ server, tool, input, opts });
      return handler(tool, input);
    },
    watchTool(server, tool, input, h, opts) {
      input = plain(input); opts = plain(opts || {});
      watches.push({ server, tool, input, opts });
      queueMicrotask(async () => {
        try { h({ type: 'data', result: await handler(tool, input) }); }
        catch (e) { h({ type: 'error', error: e }); }
      });
      return () => {};
    },
    invalidate: async () => {},
  });
  return { api, calls, watches };
}

function load({ claude, storage } = {}) {
  const ctx = { console, setTimeout, clearTimeout, queueMicrotask, Promise, JSON, Date, Math, localStorage: storage || fakeStorage() };
  ctx.window = ctx;
  if (claude) ctx.claude = claude;
  vm.createContext(ctx);
  vm.runInContext(SRC, ctx);
  return ctx;
}
function claudeWith(caps) {
  return { use: async (n) => (n in caps ? caps[n] : null) };
}
function recorder() {
  const r = { workouts: [], goals: [], status: [] };
  r.handlers = {
    // JSON round-trip: values come from another vm realm (deepStrictEqual checks prototypes).
    onWorkouts: (w, t, s) => r.workouts.push(plain({ w, t, s })),
    onGoals: (g) => r.goals.push(plain(g)),
    onStatus: (s) => r.status.push(plain(s)),
  };
  r.last = () => r.workouts[r.workouts.length - 1];
  return r;
}

const W = (id, updated, exs = []) => ({ id, title: 'W' + id, start_time: updated, end_time: updated, updated_at: updated, exercises: exs });
const day = (n) => new Date(Date.UTC(2026, 10, n)).toISOString();
const page = (n, count, ws) => ({ payload: { page: n, page_count: count, workouts: ws } });

test('null capabilities and no window.claude still deliver localStorage / empty state', async () => {
  // No window.claude at all, empty storage -> one empty delivery + goals [].
  let r = recorder();
  let ctx = load({});
  await ctx.LD.data.start(r.handlers, { dbTimeoutMs: 50 });
  assert.equal(r.workouts.length, 1);
  assert.deepEqual(r.workouts[0].w, []);
  assert.deepEqual(r.goals.at(-1), []);
  assert.equal(r.status.at(-1).state, 'offline');

  // Every capability null, but cached data present.
  const storage = fakeStorage({ 'ld.cache.v1': JSON.stringify({ workouts: [W('a', day(1))], templates: { t1: { title: 'Bench' } }, storedAt: 123 }) });
  r = recorder();
  ctx = load({ claude: claudeWith({}), storage });
  await ctx.LD.data.start(r.handlers, { dbTimeoutMs: 50 });
  assert.deepEqual(r.workouts[0].w.map((w) => w.id), ['a']);
  assert.equal(r.workouts[0].t.t1.title, 'Bench');
  assert.equal(r.status.at(-1).state, 'snapshot');
  assert.equal(r.status.at(-1).storedAt, 123);
});

test('snapshot renders first, then live page 1 merges with dedupe by newest updated_at', async () => {
  const db = fakeDb({ 'snapshot/main': { workouts: [W('a', day(1)), W('b', day(2))], templates: {}, takenAt: day(3) } });
  const mcp = fakeMcp(async (tool) => {
    assert.equal(tool, 'get_user_workouts');
    await tick(5);
    return page(1, 3, [W('c', day(4)), { ...W('b', day(2)), updated_at: day(5), title: 'edited' }, W('a', '2020-01-01T00:00:00Z')]);
  });
  const storage = fakeStorage();
  const r = recorder();
  const ctx = load({ claude: claudeWith({ db: db.api, mcp: mcp.api }), storage });
  await ctx.LD.data.start(r.handlers, { dbTimeoutMs: 200 });
  await tick(30);
  const snapDelivery = r.workouts.find((x) => x.w.length === 2);
  assert.ok(snapDelivery, 'snapshot delivered before live');
  const last = r.last();
  assert.deepEqual(last.w.map((w) => w.id).sort(), ['a', 'b', 'c']);
  assert.equal(last.w.find((w) => w.id === 'b').title, 'edited');
  assert.equal(last.w.find((w) => w.id === 'a').updated_at, day(1), 'older copy does not overwrite');
  assert.equal(last.s.state, 'live');
  assert.equal(mcp.watches[0].opts.refetchInterval, 180000);
  assert.deepEqual(mcp.watches[0].input, { page: 1, pageSize: 10 });
  assert.equal(mcp.calls.length, 0, 'overlap on page 1 -> no backfill');
  assert.ok(JSON.parse(storage.getItem('ld.cache.v1')).workouts.length === 3, 'cached to localStorage');
});

test('multi-page backfill stops at the first page that overlaps known data', async () => {
  const db = fakeDb({ 'snapshot/main': { workouts: [W('old1', day(1))], templates: {}, takenAt: day(1) } });
  const pages = {
    1: page(1, 6, [W('n1', day(20)), W('n2', day(19))]),
    2: page(2, 6, [W('n3', day(18)), W('n4', day(17))]),
    3: page(3, 6, [W('n5', day(16)), W('old1', day(1))]),
    4: page(4, 6, [W('never', day(0))]),
  };
  const mcp = fakeMcp(async (tool, input) => pages[input.page]);
  const r = recorder();
  const ctx = load({ claude: claudeWith({ db: db.api, mcp: mcp.api }) });
  await ctx.LD.data.start(r.handlers, { dbTimeoutMs: 200 });
  await tick(30);
  assert.deepEqual(mcp.calls.map((c) => c.input.page), [2, 3]);
  assert.deepEqual(r.last().w.map((w) => w.id).sort(), ['n1', 'n2', 'n3', 'n4', 'n5', 'old1']);
});

test('missing templates are looked up once via search_hevy_exercises', async () => {
  const ex = (id, title) => ({ index: 0, title, exercise_template_id: id, sets: [] });
  const db = fakeDb({ 'snapshot/main': {
    workouts: [W('a', day(1), [ex('T1', 'Bench Press (Barbell)'), ex('T2', 'Pull Up')])],
    templates: { T1: { title: 'Bench Press (Barbell)', primary: 'chest', secondary: ['triceps'], equipment: 'barbell' } },
    takenAt: day(1),
  } });
  const mcp = fakeMcp(async (tool, input) => {
    if (tool === 'get_user_workouts') return page(1, 1, [W('a', day(1), [ex('T1', 'Bench Press (Barbell)'), ex('T2', 'Pull Up')])]);
    assert.deepEqual(input, { queries: ['Pull Up'] });
    return { payload: { searches: { 'Pull Up': { results: [
      { id: 'X9', title: 'Pull Up (Assisted)', primary_muscle_group: 'lats', secondary_muscle_groups: [], equipment: 'machine' },
      { id: 'T2', title: 'Pull Up', primary_muscle_group: 'lats', secondary_muscle_groups: ['biceps', 'upper_back'], equipment: 'none' },
    ] } } } };
  });
  const r = recorder();
  const ctx = load({ claude: claudeWith({ db: db.api, mcp: mcp.api }) });
  await ctx.LD.data.start(r.handlers, { dbTimeoutMs: 200 });
  await tick(30);
  const searches = mcp.calls.filter((c) => c.tool === 'search_hevy_exercises');
  assert.equal(searches.length, 1);
  assert.deepEqual(r.last().t.T2, { title: 'Pull Up', primary: 'lats', secondary: ['biceps', 'upper_back'], equipment: 'none' });
  assert.equal(r.last().t.T1.primary, 'chest');
});

test('goal add / markSeen persist to data/users/<id>/state, one write per change', async () => {
  const db = fakeDb({ 'data/users/u-42/state': { goals: [], seen: ['w0'] } });
  const user = { id: async () => 'u-42' };
  const r = recorder();
  const ctx = load({ claude: claudeWith({ db: db.api, user }) });
  await ctx.LD.data.start(r.handlers, { dbTimeoutMs: 200 });
  const g = plain(await ctx.LD.data.goals.add({ kind: 'lift', templateId: 'T1', target: 120 }));
  assert.ok(g.id && g.createdAt);
  assert.equal(db.writes.length, 1);
  db.writes.forEach((w) => { w.data = plain(w.data); });
  assert.equal(db.writes[0].path, 'data/users/u-42/state');
  assert.deepEqual(db.writes[0].data.goals.map((x) => x.target), [120]);
  assert.deepEqual(db.writes[0].data.seen, ['w0'], 'seen preserved');
  assert.equal(r.goals.at(-1).length, 1);

  await ctx.LD.data.goals.update(g.id, { target: 125 });
  await ctx.LD.data.markSeen(['w0']); // no change -> no write
  await ctx.LD.data.markSeen(['w1']);
  await ctx.LD.data.goals.remove('nope'); // no change -> no write
  assert.equal(db.writes.length, 3);
  db.writes.forEach((w) => { w.data = plain(w.data); });
  assert.equal(db.writes[1].data.goals[0].target, 125);
  assert.deepEqual(db.writes[2].data.seen, ['w0', 'w1']);
});

test('needs_reauth sets the reconnect message and keeps the snapshot data', async () => {
  const db = fakeDb({ 'snapshot/main': { workouts: [W('a', day(1))], templates: {}, takenAt: day(1) } });
  const mcp = fakeMcp(async () => { throw { code: 'needs_reauth', server: 'Hevy', message: 'expired' }; });
  const r = recorder();
  const ctx = load({ claude: claudeWith({ db: db.api, mcp: mcp.api }) });
  await ctx.LD.data.start(r.handlers, { dbTimeoutMs: 200 });
  await tick(20);
  const s = r.status.at(-1);
  assert.equal(s.state, 'offline');
  assert.equal(s.message, 'Reconnect Hevy in claude.ai Settings → Connectors');
  assert.deepEqual(r.last().w.map((w) => w.id), ['a']);
});

test('approval_required flags needsApproval and approve() makes one callTool', async () => {
  let allowed = false;
  const mcp = fakeMcp(async () => {
    if (!allowed) throw { code: 'approval_required', message: 'needs approval' };
    return page(1, 1, [W('z', day(9))]);
  });
  const r = recorder();
  const ctx = load({ claude: claudeWith({ mcp: mcp.api }) });
  await ctx.LD.data.start(r.handlers, { dbTimeoutMs: 50 });
  await tick(10);
  assert.equal(r.status.at(-1).needsApproval, true);
  allowed = true;
  assert.equal(await ctx.LD.data.approve(), true);
  assert.equal(mcp.calls.filter((c) => c.tool === 'get_user_workouts').length, 1);
  assert.equal(r.status.at(-1).state, 'live');
  assert.equal(r.status.at(-1).needsApproval, undefined);
  assert.deepEqual(r.last().w.map((w) => w.id), ['z']);
});

test('chunked snapshot (parts) is read from snapshot/<part>', async () => {
  const db = fakeDb({
    'snapshot/main': { parts: ['w0', 'w1'], templates: {}, takenAt: day(1) },
    'snapshot/w0': { workouts: [W('a', day(1))] },
    'snapshot/w1': { workouts: [W('b', day(2))] },
  });
  const r = recorder();
  const ctx = load({ claude: claudeWith({ db: db.api }) });
  await ctx.LD.data.start(r.handlers, { dbTimeoutMs: 200 });
  assert.deepEqual(r.last().w.map((w) => w.id), ['b', 'a']);
  assert.equal(r.status.at(-1).state, 'snapshot');
  assert.equal(r.status.at(-1).storedAt, Date.parse(day(1)));
});

function stateRecorder() {
  const r = recorder();
  r.seen = []; r.overrides = [];
  r.handlers.onSeen = (s) => r.seen.push(plain(s));
  r.handlers.onOverrides = (o) => r.overrides.push(plain(o));
  return r;
}
const user42 = { id: async () => 'u-42' };
const STATE = 'data/users/u-42/state';

test('overrides set / remove persist and fire onOverrides', async () => {
  const db = fakeDb({ [STATE]: { goals: [], seen: [], overrides: {} } });
  const r = stateRecorder();
  const ctx = load({ claude: claudeWith({ db: db.api, user: user42 }) });
  await ctx.LD.data.start(r.handlers, { dbTimeoutMs: 200 });
  assert.deepEqual(r.overrides, [{}], 'fired once on load');
  assert.equal(typeof ctx.LD.data.overrides.set, 'function');

  await ctx.LD.data.overrides.set('T1', 'curl');
  assert.equal(db.writes.length, 1);
  assert.deepEqual(plain(db.writes[0].data.overrides), { T1: 'curl' });
  assert.deepEqual(r.overrides.at(-1), { T1: 'curl' });

  await ctx.LD.data.overrides.set('T1', 'curl'); // no change -> no write, no callback
  assert.equal(db.writes.length, 1);
  assert.equal(r.overrides.length, 2);

  await ctx.LD.data.overrides.set('T2', 'press');
  await ctx.LD.data.overrides.set('T1', null);
  assert.equal(db.writes.length, 3);
  assert.deepEqual(plain(db.store.get(STATE).overrides), { T2: 'press' });
  assert.deepEqual(r.overrides.at(-1), { T2: 'press' });
  assert.equal(r.goals.length, 0, 'overrides changes do not fire onGoals');
});

test('overrides survive goals add / update / remove and markSeen', async () => {
  const db = fakeDb({ [STATE]: { goals: [], seen: ['w0'], overrides: { T1: 'curl' } } });
  const r = stateRecorder();
  const ctx = load({ claude: claudeWith({ db: db.api, user: user42 }) });
  await ctx.LD.data.start(r.handlers, { dbTimeoutMs: 200 });
  const g = plain(await ctx.LD.data.goals.add({ kind: 'lift', templateId: 'T1', target: 100 }));
  await ctx.LD.data.goals.update(g.id, { target: 110 });
  await ctx.LD.data.markSeen(['w1']);
  await ctx.LD.data.goals.remove(g.id);
  assert.equal(db.writes.length, 4);
  db.writes.forEach((w) => assert.deepEqual(plain(w.data.overrides), { T1: 'curl' }));
  assert.deepEqual(plain(db.store.get(STATE)), { goals: [], seen: ['w0', 'w1'], overrides: { T1: 'curl' } });
  assert.deepEqual(r.overrides, [{ T1: 'curl' }], 'onOverrides only on load');
});

test('onSeen fires after load and after markSeen, never before load', async () => {
  // State doc arrives late: nothing fired until it does.
  const db = fakeDb({ [STATE]: { goals: [], seen: ['w0'] } });
  const slow = { doc: (p) => {
    const ref = db.api.doc(p);
    if (p !== STATE) return ref;
    return { ...ref, onSnapshot(next, err) { setTimeout(() => ref.onSnapshot(next, err), 40); return () => {}; } };
  } };
  const r = stateRecorder();
  const ctx = load({ claude: claudeWith({ db: slow, user: user42 }) });
  const started = ctx.LD.data.start(r.handlers, { dbTimeoutMs: 500 });
  await tick(15);
  assert.equal(r.seen.length, 0, 'not before state loads');
  await started;
  assert.deepEqual(r.seen, [['w0']]);
  await ctx.LD.data.markSeen(['w0']); // no change -> no callback
  assert.equal(r.seen.length, 1);
  await ctx.LD.data.markSeen(['w1', 'w2']);
  assert.deepEqual(r.seen.at(-1), ['w0', 'w1', 'w2']);
  assert.equal(r.seen.length, 2);

  // A remote change to seen fires again.
  await db.api.doc(STATE).set({ goals: [], seen: ['w0', 'w1', 'w2', 'w3'], overrides: { T9: 'row' } });
  await tick(5);
  assert.deepEqual(r.seen.at(-1), ['w0', 'w1', 'w2', 'w3']);
  assert.deepEqual(r.overrides.at(-1), { T9: 'row' });
});

test('no db: onSeen never fires, onOverrides fires {} once', async () => {
  const r = stateRecorder();
  const ctx = load({ claude: claudeWith({ user: user42 }) });
  await ctx.LD.data.start(r.handlers, { dbTimeoutMs: 50 });
  assert.equal(r.seen.length, 0);
  assert.deepEqual(r.overrides, [{}]);
  assert.deepEqual(r.goals.at(-1), []);
});

test('old state docs without overrides load as {} (and new users get seen [])', async () => {
  let db = fakeDb({ [STATE]: { goals: [{ id: 'g1', kind: 'lift', target: 1 }], seen: ['w0'] } });
  let r = stateRecorder();
  let ctx = load({ claude: claudeWith({ db: db.api, user: user42 }) });
  await ctx.LD.data.start(r.handlers, { dbTimeoutMs: 200 });
  assert.deepEqual(r.overrides, [{}]);
  assert.deepEqual(r.seen, [['w0']]);
  assert.equal(r.goals.at(-1).length, 1);
  await ctx.LD.data.markSeen(['w1']);
  assert.deepEqual(plain(db.writes[0].data), { goals: [{ id: 'g1', kind: 'lift', target: 1 }], seen: ['w0', 'w1'], overrides: {} });

  db = fakeDb({});
  r = stateRecorder();
  ctx = load({ claude: claudeWith({ db: db.api, user: user42 }) });
  await ctx.LD.data.start(r.handlers, { dbTimeoutMs: 200 });
  assert.deepEqual(r.seen, [[]]);
  assert.deepEqual(r.overrides, [{}]);
});
