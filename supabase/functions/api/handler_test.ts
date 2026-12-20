import { assert, assertEquals } from 'jsr:@std/assert';
import { makeHandler } from './index.ts';
import { Busy } from '../_shared/routine_write.ts';
import { sha256hex } from '../_shared/session.ts';
import { fakeDb } from '../_shared/fake_db.ts';

const NOW = new Date('2026-12-16T12:00:00Z'); // a Wednesday
const routine = { id: 'R1', title: 'Push', exercises: [{ exercise_template_id: 'T1', title: 'Bench', sets: [{ index: 0, type: 'normal', weight_kg: 80, reps: 8, rep_range: { start: 6, end: 8 } }] }] };

async function setup(extra: Record<string, any[]> = {}, o: { rate?: boolean; write?: any; sync?: any; routine?: any } = {}) {
  const tables: Record<string, any[]> = {
    sessions: [{ token_hash: await sha256hex('tok'), hevy_user_id: 'u1', expires_at: '2027-01-01T00:00:00Z' }],
    users: [{ hevy_user_id: 'u1', username: 'jo', profile_pic: null, tz: 'UTC', goal_history: [], cosmetics: { owned: [], equipped: {} }, first_sync_at: 'x', last_sync_at: null, sync_started_at: '2026-12-16T11:58:00Z', onboarding_step: 'grow', onboarded_at: null }],
    templates: [{ hevy_user_id: 'u1', id: 'T1', data: { id: 'T1', title: 'Bench', type: 'weight_reps', equipment: 'barbell', primary_muscle_group: 'chest', secondary_muscle_groups: [] } }],
    routines: [{ hevy_user_id: 'u1', id: 'R1', data: routine, enabled: false }],
    workouts: [
      { hevy_user_id: 'u1', id: 'w1', routine_id: 'R1', start_time: '2026-12-01T10:00:00Z', data: { id: 'w1', start_time: '2026-12-01T10:00:00Z', exercises: [] } },
      { hevy_user_id: 'u1', id: 'w2', routine_id: 'R1', start_time: '2026-12-10T10:00:00Z', data: { id: 'w2', start_time: '2026-12-10T10:00:00Z', exercises: [] } },
    ],
    xp_events: [
      { hevy_user_id: 'u1', key: 'b', kind: 'goal', gainling_id: null, xp: 0, gains: 50, at: '2026-12-09T00:00:00Z' },
      { hevy_user_id: 'u1', key: 'a', kind: 'pb', gainling_id: 'chest', xp: 2, gains: 10, at: '2026-12-02T00:00:00Z' },
    ],
    ...extra,
  };
  const db = fakeDb(tables, { rpc: { take_rate: () => o.rate ?? true } });
  const calls: any[] = [];
  const writeRoutine = o.write ?? (async (_d: any, _h: any, _u: string, rid: string, build: any, opts: any) => {
    const r = o.routine ?? routine, groups = await build(r);
    calls.push({ rid, groups, opts });
    return { routine: r, rows: [], applied: groups.flatMap((g: any) => g.changes), conflicts: [] };
  });
  const handler = makeHandler({ db, hevy: () => ({}) as any, writeRoutine, incrementalSync: o.sync ?? (async () => {}), now: () => NOW });
  const call = (method: string, path: string, body?: unknown, token = 'tok') =>
    handler(new Request('http://x/functions/v1/api' + path, { method, headers: { 'x-ld-session': token }, body: body === undefined ? undefined : JSON.stringify(body) }));
  return { tables: db.tables, calls, call };
}

Deno.test('401 without a valid session', async () => {
  const { call } = await setup();
  const r = await call('GET', '/state', undefined, 'nope');
  assertEquals(r.status, 401);
  assertEquals(await r.json(), { error: 'signed_out' });
});

Deno.test('GET /state shape and ordering', async () => {
  const { call } = await setup();
  const s = await (await call('GET', '/state')).json();
  assertEquals(s.user, { id: 'u1', username: 'jo', profile_pic: null, tz: 'UTC' });
  assertEquals(s.sync.running, true);
  assertEquals(s.xpEvents.map((e: any) => e.at), ['2026-12-02T00:00:00Z', '2026-12-09T00:00:00Z']);
  assertEquals(s.workouts.map((w: any) => w.id), ['w2', 'w1']);
  assertEquals(s.routines[0].lastPerformed, '2026-12-10T10:00:00Z');
  assertEquals(s.gainlings.gains.balance, 60);
});

Deno.test('goal validates and stores next Monday', async () => {
  const { call, tables } = await setup();
  assertEquals((await call('PUT', '/goal', { goal: 8 })).status, 400);
  assertEquals((await call('PUT', '/goal', { goal: 4 })).status, 200);
  assertEquals(tables.users[0].goal_history, [{ goal: 4, fromWeek: '2026-12-21' }]);
});

Deno.test('goal immediate applies this week, and only during onboarding', async () => {
  const { call, tables } = await setup();
  assertEquals((await call('PUT', '/goal', { goal: 5, immediate: true })).status, 200);
  assertEquals(tables.users[0].goal_history, [{ goal: 5, fromWeek: '2026-12-14' }]);
  tables.users[0].onboarded_at = '2026-12-01T00:00:00Z';
  const r = await call('PUT', '/goal', { goal: 4, immediate: true });
  assertEquals([r.status, (await r.json()).error], [400, 'not_onboarding']);
  assertEquals((await call('PUT', '/goal', { goal: 4 })).status, 200); // the Monday rule still works
});

Deno.test('onboarding: step moves either way while open, is frozen once done, done is set once', async () => {
  const { call, tables } = await setup();
  const step = async (b: unknown) => (await call('POST', '/onboarding', b)).status;
  assertEquals(await step({ step: 'nope' }), 400);
  assertEquals(await step({ step: 'routines' }), 200);
  assertEquals(await step({ step: 'goal' }), 200); // Back from routines
  assertEquals(tables.users[0].onboarding_step, 'goal');
  assertEquals(await step({ step: 'grow' }), 200); // Back from the goal
  assertEquals(tables.users[0].onboarding_step, 'grow');
  await step({ step: 'routines' });
  const s = await (await call('POST', '/onboarding', { done: true })).json();
  assertEquals([s.onboarding.done, s.onboarding.step], [true, 'routines']);
  await step({ step: 'goal' }); // finished: no change
  assertEquals(tables.users[0].onboarding_step, 'routines');
  const at = tables.users[0].onboarded_at;
  assertEquals(at, NOW.toISOString());
  await call('POST', '/onboarding', { done: true });
  assertEquals(tables.users[0].onboarded_at, at);
});

Deno.test('State: onboarding, suggestedGoal, stripes and sync progress', async () => {
  const { call, tables } = await setup();
  let s = await (await call('GET', '/state')).json();
  assertEquals(s.onboarding, { done: false, step: 'grow', suggestedGoal: 2 }); // 2 workouts in the last 8 weeks, clamped up
  assertEquals(s.sync.progress, null); // first sync already done
  assertEquals(s.gainlings.gainlings[0].stripes, 0);
  Object.assign(tables.users[0], { first_sync_at: null, sync_done: 40, sync_total: 100 });
  s = await (await call('GET', '/state')).json();
  assertEquals(s.sync.progress, { done: 40, total: 100 });
  tables.users[0].sync_total = null;
  assertEquals((await (await call('GET', '/state')).json()).sync.progress, { done: 40, total: null });
  tables.workouts.length = 0;
  assertEquals((await (await call('GET', '/state')).json()).onboarding.suggestedGoal, 3);
});

Deno.test('profile tz and jump validation', async () => {
  const { call, tables } = await setup();
  assertEquals((await call('PUT', '/profile', { tz: 'Mars/Base' })).status, 400);
  assertEquals((await call('PUT', '/profile', { tz: 'Europe/London' })).status, 200);
  assertEquals(tables.users[0].tz, 'Europe/London');
  assertEquals((await call('POST', '/exercises/T1', { jump_kg: -1 })).status, 400);
  assertEquals((await call('POST', '/exercises/T1', { jump_kg: 0 })).status, 200); // 0 = no weight progression
  assertEquals((await call('POST', '/exercises/T1', { jump_kg: 5 })).status, 200);
  assertEquals((await call('POST', '/exercises/T1', { jump_kg: null })).status, 200);
  assertEquals(tables.exercise_settings[0].jump_kg, null);
});

Deno.test('shop buy and equip', async () => {
  const { call, tables } = await setup();
  assertEquals((await call('POST', '/shop/buy', { id: 'cape' })).status, 409); // 300 > 60
  assertEquals((await call('POST', '/shop/buy', { id: 'nope' })).status, 400);
  assertEquals((await call('POST', '/shop/buy', { id: 'sweatband' })).status, 200);
  assertEquals((await call('POST', '/shop/buy', { id: 'sweatband' })).status, 409);
  assertEquals((await call('POST', '/shop/equip', { gainlingId: 'chest', slot: 'face', id: 'sweatband' })).status, 400);
  assertEquals((await call('POST', '/shop/equip', { gainlingId: 'chest', slot: 'head', id: 'snapback' })).status, 409);
  assertEquals((await call('POST', '/shop/equip', { gainlingId: 'chest', slot: 'head', id: 'sweatband' })).status, 200);
  assertEquals(tables.users[0].cosmetics.equipped, { chest: { head: 'sweatband' } });
  await call('POST', '/shop/equip', { gainlingId: 'chest', slot: 'head', id: null });
  assertEquals(tables.users[0].cosmetics.equipped, { chest: {} });
});

Deno.test('two buys at once cannot both pass on the same balance', async () => {
  const { call, tables } = await setup(); // 60 Gains: sweatband 30 + towel 40 do not both fit
  const st = (await Promise.all([call('POST', '/shop/buy', { id: 'sweatband' }), call('POST', '/shop/buy', { id: 'towel' })])).map((r) => r.status).sort();
  assertEquals(st, [200, 409]);
  assertEquals(tables.users[0].cosmetics.owned.length, 1);
});

Deno.test('a buy answers with the State showing the new item and balance', async () => {
  const { call } = await setup();
  const r = await call('POST', '/shop/buy', { id: 'sweatband' });
  const j = await r.json();
  assertEquals(j.gainlings.gains.balance, 30);
  assert(j.gainlings.owned.includes('sweatband'));
});

const stall = (payload: any) => ({ prompts: [{ hevy_user_id: 'u1', id: 'p1', kind: 'stall', routine_id: 'R1', template_id: 'T1', payload, resolved_at: null }] });

Deno.test('stall: deload without targets is 400, hold resets stall and resolves', async () => {
  const { call, tables, calls } = await setup(stall({ count: 3, deload: null, range: { start: 6, end: 8 }, title: 'Bench' }));
  assertEquals((await call('POST', '/prompts/p1', { choice: 'deload' })).status, 400);
  assertEquals((await call('POST', '/prompts/p1', { choice: 'hold' })).status, 200);
  assertEquals(calls[0].groups, [{ kind: 'hold', summary: 'Bench held at current targets', changes: [] }]);
  assert(tables.exercise_settings[0].stall_reset_at);
  assert(tables.prompts[0].resolved_at);
  assertEquals((await call('POST', '/prompts/p1', { choice: 'hold' })).status, 404); // already resolved
});

Deno.test('stall: deload and range build changes', async () => {
  const deload = [{ setIndex: 0, weight_kg: 72.5, reps: 8 }];
  let t = await setup(stall({ count: 3, deload, range: { start: 6, end: 8 }, title: 'Bench' }));
  assertEquals((await t.call('POST', '/prompts/p1', { choice: 'deload' })).status, 200);
  assertEquals(t.calls[0].groups[0].kind, 'deload');
  assertEquals(t.calls[0].groups[0].changes[0].after.weight_kg, 72.5);
  t = await setup(stall({ count: 3, deload, range: { start: 6, end: 8 }, title: 'Bench' }));
  assertEquals((await t.call('POST', '/prompts/p1', { choice: 'range', range: { start: 9, end: 5 } })).status, 400);
  assertEquals((await t.call('POST', '/prompts/p1', { choice: 'range', range: { start: 4, end: 6 } })).status, 200);
  assertEquals(t.calls[0].groups[0].changes[0].after, { weight_kg: 80, reps: 4, rep_range: null }); // no history: reps = start
  assertEquals(t.tables.routines[0].ranges, { T1: { start: 4, end: 6 } });
});

Deno.test('new_exercise only accepts range', async () => {
  const { call } = await setup({ prompts: [{ hevy_user_id: 'u1', id: 'p2', kind: 'new_exercise', routine_id: 'R1', template_id: 'T1', payload: { suggestion: { start: 8, end: 12 }, title: 'Bench' }, resolved_at: null }] });
  assertEquals((await call('POST', '/prompts/p2', { choice: 'hold' })).status, 400);
  assertEquals((await call('POST', '/prompts/p2', { choice: 'range', range: { start: 8, end: 12 } })).status, 200);
});

Deno.test('setup enables the routine and resolves the prompt', async () => {
  const prompts = [{ hevy_user_id: 'u1', id: 'p3', kind: 'range_setup', routine_id: 'R1', template_id: null, payload: {}, resolved_at: null }];
  const { call, tables, calls } = await setup({ prompts });
  assertEquals((await call('POST', '/routines/R1/setup', { enabled: true, ranges: { 0: { start: 10, end: 5 } } })).status, 400);
  assertEquals((await call('POST', '/routines/R1/setup', { enabled: true, ranges: { 0: { start: 8, end: 12 } } })).status, 200);
  assertEquals(calls[0].groups[0].kind, 'range');
  assertEquals(calls[0].groups[0].changes[0].after.rep_range, null);
  assertEquals(tables.routines[0].ranges, { T1: { start: 8, end: 12 } });
  assertEquals(tables.routines[0].enabled, true);
  assertEquals(tables.routines[0].seen_template_ids, ['T1']);
  assert(tables.prompts[0].resolved_at);
});

Deno.test('setup on an enabled routine re-plans only exercises whose range changed', async () => {
  const set = { index: 0, type: 'normal', weight_kg: 80, reps: 8, rep_range: { start: 6, end: 8 } };
  const two = { ...routine, exercises: [routine.exercises[0], { exercise_template_id: 'T2', title: 'Row', sets: [{ ...set }] }] };
  const { call, tables, calls } = await setup({}, { routine: two });
  Object.assign(tables.routines[0], { enabled: true, ranges: { T1: { start: 6, end: 8 }, T2: { start: 6, end: 8 } } });
  tables.templates.push({ hevy_user_id: 'u1', id: 'T2', data: { id: 'T2', title: 'Row', type: 'weight_reps', equipment: 'barbell', primary_muscle_group: 'upper_back', secondary_muscle_groups: [] } });
  // T2 sent unchanged: without the filter it would be re-planned to 6 reps (no history: reps = start).
  assertEquals((await call('POST', '/routines/R1/setup', { enabled: true, ranges: { 0: { start: 4, end: 6 }, 1: { start: 6, end: 8 } } })).status, 200);
  assertEquals(calls[0].groups.length, 1);
  assertEquals(calls[0].groups[0].changes.map((c: any) => c.templateId), ['T1']);
  assertEquals(tables.routines[0].ranges, { T1: { start: 4, end: 6 }, T2: { start: 6, end: 8 } });
});

Deno.test('setup re-plans a Hevy range edit sync has not re-planned yet, even when the save sends that range', async () => {
  const r46 = { start: 4, end: 6 };
  const edited = { ...routine, exercises: [{ ...routine.exercises[0], sets: [{ ...routine.exercises[0].sets[0], rep_range: r46 }] }] };
  const { call, tables, calls } = await setup({}, { routine: edited });
  Object.assign(tables.routines[0], { enabled: true, ranges: { T1: { start: 6, end: 8 } } }); // stored: the old range
  assertEquals((await call('POST', '/routines/R1/setup', { enabled: true, ranges: { 0: r46 } })).status, 200);
  assertEquals(calls[0].groups[0].changes[0].after, { weight_kg: 80, reps: 4, rep_range: null }); // no history: reps = start
  assertEquals(tables.routines[0].ranges, { T1: r46 });
});

Deno.test('setup disabled writes nothing', async () => {
  const { call, tables, calls } = await setup();
  assertEquals((await call('POST', '/routines/R1/setup', { enabled: false })).status, 200);
  assertEquals(calls.length, 0);
  assertEquals(tables.routines[0].enabled, false);
});

const chg = { hevy_user_id: 'u1', id: 'c1', routine_id: 'R1', kind: 'target', summary: 'Bench up', undone_at: null, diff: [{ exerciseIndex: 0, templateId: 'T1', setIndex: 0, before: { weight_kg: 77.5, reps: 8, rep_range: null }, after: { weight_kg: 80, reps: 8, rep_range: null } }] };

Deno.test('undo: applied marks undone_at, nothing applied is 409 with conflicts', async () => {
  const t = await setup({ changes: [{ ...chg }] });
  assertEquals((await t.call('POST', '/changes/c1/undo')).status, 200);
  assertEquals(t.calls[0].opts, { mode: 'undo' });
  assertEquals(t.calls[0].groups[0].undoOf, 'c1');
  assert(t.tables.changes[0].undone_at);
  assertEquals((await t.call('POST', '/changes/c1/undo')).status, 409);

  const conflicts = [chg.diff[0]];
  const f = await setup({ changes: [{ ...chg }] }, { write: async () => ({ routine, rows: [], applied: [], conflicts }) });
  const r = await f.call('POST', '/changes/c1/undo');
  assertEquals(r.status, 409);
  assertEquals((await r.json()).conflicts, conflicts);
  assertEquals(f.tables.changes[0].undone_at, null);
});

Deno.test('compound changes cannot be undone or redone', async () => {
  const t = await setup({ changes: [{ ...chg, kind: 'compound' }] });
  const r = await t.call('POST', '/changes/c1/undo');
  assertEquals([r.status, (await r.json()).error], [400, 'not_undoable']);
  const d = await setup({ changes: [{ ...chg, kind: 'compound', undone_at: 'x' }] });
  assertEquals((await (await d.call('POST', '/changes/c1/redo')).json()).error, 'not_undoable');
  assertEquals([t.calls.length, d.calls.length], [0, 0]);
});

Deno.test('redo: forward write of the original diff, only after an undo', async () => {
  const t = await setup({ changes: [{ ...chg, undone_at: 'earlier', workout_id: 'w1' }] });
  assertEquals((await t.call('POST', '/changes/c1/redo')).status, 200);
  assertEquals(t.calls[0].opts, undefined);
  assertEquals(t.calls[0].groups, [{ kind: 'target', summary: 'Bench up', changes: chg.diff, workoutId: 'w1' }]);

  const n = await setup({ changes: [{ ...chg }] });
  const r = await n.call('POST', '/changes/c1/redo');
  assertEquals([r.status, (await r.json()).error], [409, 'not_undone']);

  const u = await setup({ changes: [{ ...chg, kind: 'undo', undone_at: 'x' }] });
  assertEquals((await (await u.call('POST', '/changes/c1/redo')).json()).error, 'not_undoable');

  const conflicts = [chg.diff[0]];
  const f = await setup({ changes: [{ ...chg, undone_at: 'earlier' }] }, { write: async () => ({ routine, rows: [], applied: [], conflicts }) });
  const x = await f.call('POST', '/changes/c1/redo');
  assertEquals(x.status, 409);
  assertEquals((await x.json()).conflicts, conflicts);
});

Deno.test('Busy and RateLimited map to 503', async () => {
  const { call } = await setup(stall({ deload: null }), { write: async () => { throw new Busy(); } });
  const r = await call('POST', '/prompts/p1', { choice: 'hold' });
  assertEquals(r.status, 503);
  assertEquals(await r.json(), { error: 'busy' });
});

Deno.test('sync runs once per window, else 429', async () => {
  let n = 0;
  const ok = await setup({}, { sync: async () => { n++; } });
  assertEquals((await ok.call('POST', '/sync')).status, 200);
  assertEquals(n, 1);
  const limited = await setup({}, { rate: false, sync: async () => { n++; } });
  assertEquals((await limited.call('POST', '/sync')).status, 429);
  assertEquals(n, 1);
});

Deno.test('logout deletes the session', async () => {
  const { call, tables } = await setup();
  assertEquals((await call('POST', '/logout')).status, 200);
  assertEquals(tables.sessions.length, 0);
});

Deno.test('DELETE /account erases the user, their rows and rate windows; the session then 401s', async () => {
  const { call, tables } = await setup({
    users: [
      { hevy_user_id: 'u1', username: 'jo', tz: 'UTC', goal_history: [], cosmetics: { owned: [], equipped: {} }, first_sync_at: 'x' },
      { hevy_user_id: 'u2', username: 'al', tz: 'UTC' },
    ],
    prompts: [{ hevy_user_id: 'u1', id: 'p1' }, { hevy_user_id: 'u2', id: 'p2' }],
    rate_windows: [{ key: 'put:u1' }, { key: 'sync:u1' }, { key: 'put:u2' }, { key: 'ip:1.2.3.4' }],
  });
  const r = await call('DELETE', '/account');
  assertEquals(r.status, 200);
  const body = await r.json();
  assertEquals(body.ok, true);
  assert(body.hevyDisconnect.includes('Apps and AI plugins'));
  for (const t of ['users', 'templates', 'routines', 'workouts', 'xp_events', 'prompts', 'sessions']) {
    assertEquals(tables[t].filter((x: any) => x.hevy_user_id === 'u1').length, 0, t);
  }
  assertEquals(tables.users.map((u: any) => u.hevy_user_id), ['u2']);
  assertEquals(tables.prompts.length, 1);
  assertEquals(tables.rate_windows.map((x: any) => x.key), ['put:u2', 'ip:1.2.3.4']);
  assertEquals((await call('GET', '/state')).status, 401);
});

const two = { ...routine, exercises: [...routine.exercises, { exercise_template_id: 'T2', title: 'Row', sets: [{ index: 0, type: 'normal', weight_kg: 50, reps: 10, rep_range: { start: 8, end: 12 } }] }] };
const withT2 = (r: any, o: any = {}) => setup({
  routines: [{ hevy_user_id: 'u1', id: 'R1', data: r, enabled: true, ranges: {} }],
  templates: [
    { hevy_user_id: 'u1', id: 'T1', data: { id: 'T1', title: 'Bench', type: 'weight_reps', equipment: 'barbell', primary_muscle_group: 'chest', secondary_muscle_groups: [] } },
    { hevy_user_id: 'u1', id: 'T2', data: { id: 'T2', title: 'Row', type: 'weight_reps', equipment: 'barbell', primary_muscle_group: 'lats', secondary_muscle_groups: [] } },
  ],
  ...o,
}, { routine: r });

Deno.test('setup writes starting targets from the last session', async () => {
  const w = (id: string, day: number) => ({ hevy_user_id: 'u1', id, routine_id: 'R1', start_time: `2026-12-${day}T10:00:00Z`, data: { id, routine_id: 'R1', start_time: `2026-12-${day}T10:00:00Z`, exercises: [{ exercise_template_id: 'T1', sets: [{ index: 0, type: 'normal', weight_kg: 80, reps: 7 }] }] } });
  const { call, calls, tables } = await setup({ workouts: [w('w3', 12), w('w4', 13)] });
  assertEquals((await call('POST', '/routines/R1/setup', { enabled: true, ranges: { 0: { start: 6, end: 10 } } })).status, 200);
  const g = calls[0].groups[0];
  assertEquals(g.changes[0].after, { weight_kg: 80, reps: 8, rep_range: null });
  assert(g.summary.startsWith('Bench 6') && g.summary.endsWith('targets 8'));
  assertEquals(tables.routines[0].ranges.T1, { start: 6, end: 10 });
});

Deno.test('setup opens a stall card for an exercise stalled 3+ sessions, and still writes its targets', async () => {
  const w = (id: string, day: number) => ({ hevy_user_id: 'u1', id, routine_id: 'R1', start_time: `2026-12-${day}T10:00:00Z`, data: { id, routine_id: 'R1', start_time: `2026-12-${day}T10:00:00Z`, exercises: [{ exercise_template_id: 'T1', sets: [{ index: 0, type: 'normal', weight_kg: 80, reps: 7 }] }] } });
  const { call, calls, tables } = await setup({ workouts: [w('w3', 11), w('w4', 12), w('w5', 13), w('w6', 14)] });
  assertEquals((await call('POST', '/routines/R1/setup', { enabled: true, ranges: { 0: { start: 6, end: 10 } } })).status, 200);
  const stalls = (tables.prompts ?? []).filter((p: any) => p.kind === 'stall');
  assertEquals(stalls.length, 1);
  assertEquals([stalls[0].template_id, stalls[0].payload.range, stalls[0].payload.title], ['T1', { start: 6, end: 10 }, 'Bench']);
  assertEquals(stalls[0].workout_id, 'w6'); // the newest session: deleting it closes the card
  assertEquals(calls[0].groups[0].changes[0].after, { weight_kg: 80, reps: 7, rep_range: null }); // held at last reps
});

Deno.test('setup rejects different ranges for two rows of the same exercise', async () => {
  const dup = { ...routine, exercises: [routine.exercises[0], { ...routine.exercises[0] }] };
  const { call, calls } = await setup({}, { routine: dup });
  const res = await call('POST', '/routines/R1/setup', { enabled: true, ranges: { 0: { start: 6, end: 10 }, 1: { start: 8, end: 12 } } });
  assertEquals(res.status, 400);
  assertEquals((await res.json()).error, 'conflicting_ranges');
  assertEquals(calls.length, 0);
});

Deno.test('answer range stores the range and writes targets for only that template', async () => {
  const t = await withT2(two, { prompts: [{ hevy_user_id: 'u1', id: 'p9', kind: 'new_exercise', routine_id: 'R1', template_id: 'T1', payload: { title: 'Bench' }, resolved_at: null }] });
  assertEquals((await t.call('POST', '/prompts/p9', { choice: 'range', range: { start: 4, end: 6 } })).status, 200);
  assertEquals(t.calls[0].groups.length, 1);
  assertEquals(t.calls[0].groups[0].changes.map((c: any) => c.templateId), ['T1']);
  assertEquals(t.tables.routines[0].ranges.T1, { start: 4, end: 6 });
});

Deno.test('State routine data has the stored ranges overlaid', async () => {
  const bare = { ...routine, exercises: [{ ...routine.exercises[0], sets: [{ index: 0, type: 'normal', weight_kg: 80, reps: 8, rep_range: null }] }] };
  const t = await setup({ routines: [{ hevy_user_id: 'u1', id: 'R1', data: bare, enabled: true, ranges: { T1: { start: 6, end: 10 } } }] });
  const s = await (await t.call('GET', '/state')).json();
  assertEquals(s.routines[0].data.exercises[0].sets[0].rep_range, { start: 6, end: 10 });
});

Deno.test('setup disabled turns an enabled routine off, without writing to Hevy', async () => {
  const { call, tables, calls } = await setup();
  tables.routines[0].enabled = true;
  assertEquals((await call('POST', '/routines/R1/setup', { enabled: false })).status, 200);
  assertEquals(calls.length, 0);
  assertEquals(tables.routines[0].enabled, false);
});

// Compounds: bench T1 lives in R1 (heavy, 90 kg x 8) and R2 (60 kg x 10).
const BENCH = { id: 'T1', title: 'Bench Press (Barbell)', type: 'weight_reps', equipment: 'barbell', primary_muscle_group: 'chest', secondary_muscle_groups: [] };
const mk = (id: string, w: number, reps: number) => ({ id, title: id, exercises: [{ index: 0, exercise_template_id: 'T1', sets: [{ index: 0, type: 'warmup', weight_kg: 40, reps: 10 }, { index: 1, type: 'normal', weight_kg: w, reps }] }] });
async function compounds(o: { history?: boolean; row?: any; failOn?: { rid: string; times: number } } = {}) {
  const r1 = mk('R1', 90, 8), r2 = mk('R2', 60, 10);
  const lift = { exercises: [{ index: 0, exercise_template_id: 'T1', sets: [{ index: 0, type: 'normal', weight_kg: 80, reps: 8 }] }] };
  const w = (id: string, rid: string, t: string, weight: number) => ({ hevy_user_id: 'u1', id, routine_id: rid, start_time: t, data: { id, routine_id: rid, start_time: t, exercises: [{ ...lift.exercises[0], sets: [{ index: 0, type: 'normal', weight_kg: weight, reps: 5 }] }] } });
  const calls: any[] = [];
  const routines: Record<string, any> = { R1: r1, R2: r2 };
  const fail = o.failOn ? { ...o.failOn } : null;
  const write = async (_d: any, _h: any, _u: string, rid: string, build: any) => {
    if (fail && fail.rid === rid && fail.times-- > 0) throw new Busy('busy');
    const groups = await build(routines[rid]);
    calls.push({ rid, groups });
    for (const c of groups.flatMap((g: any) => g.changes)) // keep the mock routine in step with what was written
      routines[rid].exercises.find((e: any) => e.exercise_template_id === c.templateId).sets = c.after.map((x: any, index: number) => ({ index, ...x }));
    return { routine: routines[rid], rows: [], applied: groups.flatMap((g: any) => g.changes), conflicts: [] };
  };
  const s = await setup({
    templates: [{ hevy_user_id: 'u1', id: 'T1', data: BENCH }],
    routines: [{ hevy_user_id: 'u1', id: 'R1', data: r1, enabled: true }, { hevy_user_id: 'u1', id: 'R2', data: r2, enabled: true }],
    workouts: o.history === false ? [] : [w('w1', 'R1', '2026-12-10T10:00:00Z', 100), w('w2', 'R2', '2026-12-12T10:00:00Z', 60)],
    compounds: o.row ? [o.row] : [],
  }, { write });
  return { ...s, calls };
}
const sets = (g: any) => g.changes[0].after.map((x: any) => [x.type, x.weight_kg, x.reps]);

Deno.test('compounds: state shape, candidates and a suggested heavy day', async () => {
  const { call } = await compounds();
  const s = await (await call('GET', '/state')).json();
  assertEquals(s.compounds, []);
  assertEquals(s.compoundCandidates.bench, [{ templateId: 'T1', title: 'Bench Press (Barbell)', routineIds: ['R1', 'R2'], prefill: true, suggestedHeavyRoutineId: 'R1' }]);
  assertEquals(s.compoundCandidates.squat, []);
});

Deno.test('compounds: first setup saves the layout, writes week 1, and State shows the block', async () => {
  const { call, calls, tables } = await compounds();
  const r = await call('PUT', '/compounds/bench', { templateId: 'T1', focus: 'very', goalKg: 130, goalDate: '2027-12-01' });
  assertEquals(r.status, 200);
  // 100 x 5 -> e1rm 116.67; week 1: ramp (bar, 40/60/75%), top 5 @ 92.5 (80%), 3 x 5 @ 82.5 (72%); R2 is the light day (3 x 5 @ 80)
  assertEquals(calls.map((c) => c.rid), ['R1', 'R2']);
  assertEquals(sets(calls[0].groups[0]), [['warmup', 20, 8], ['warmup', 45, 5], ['warmup', 70, 3], ['warmup', 87.5, 2], ['normal', 92.5, 5], ['normal', 82.5, 5], ['normal', 82.5, 5], ['normal', 82.5, 5]]);
  assertEquals(sets(calls[1].groups[0]), [['warmup', 20, 8], ['warmup', 45, 5], ['warmup', 70, 3], ['normal', 80, 5], ['normal', 80, 5], ['normal', 80, 5]]);
  assertEquals(calls[0].groups[0].summary, 'Bench Press (Barbell) block wk 1: 1×5 @ 92.5 + 3×5 @ 82.5 kg');
  const row = tables.compounds[0];
  assertEquals([row.focus, row.heavy_routine_id, row.week, row.max_kg, row.enabled], ['very', 'R1', 1, 116.67, true]);
  assertEquals(row.layout, { max: 116.67, routines: { R1: [{ weight_kg: 90, reps: 8 }], R2: [{ weight_kg: 60, reps: 10 }] }, maxes: { R1: 116.67, R2: 116.67 }, warmups: { R1: [{ weight_kg: 40, reps: 10 }], R2: [{ weight_kg: 40, reps: 10 }] } });
  const c = (await r.json()).compounds[0];
  assertEquals([c.lift, c.title, c.week, c.lightRoutineIds, c.thisWeek.light.length, c.projection.reached], ['bench', 'Bench Press (Barbell)', 1, ['R2'], 3, false]);
  assertEquals(c.thisWeek.heavy[0], { weight_kg: 92.5, reps: 5 });
});

Deno.test('compounds: changing focus rewrites the week and hands back the dropped light day; goal-only writes nothing', async () => {
  const { call, calls, tables } = await compounds();
  await call('PUT', '/compounds/bench', { templateId: 'T1', focus: 'very' });
  calls.length = 0;
  assertEquals((await call('PUT', '/compounds/bench', { templateId: 'T1', focus: 'very', goalKg: 120 })).status, 200);
  assertEquals(calls.flatMap((c) => c.groups), []); // writes run but find nothing to change, so Hevy gets no PUT
  assertEquals(tables.compounds[0].goal_kg, 120);
  calls.length = 0;
  assertEquals((await call('PUT', '/compounds/bench', { templateId: 'T1', focus: 'slightly', heavyRoutineId: 'R1' })).status, 200);
  assertEquals(calls.map((c) => c.rid), ['R2', 'R1']); // R2 handed back, R1 rewritten as the top set only (keeps its one working set)
  assertEquals(calls[0].groups[0].summary.includes('handed back'), true);
  assertEquals(calls[1].groups, []); // very and slightly give the same sets for one 5-set routine, so nothing to rewrite
  assertEquals(Object.keys(tables.compounds[0].layout.routines), ['R1']);
});

Deno.test('compounds: turning off hands each layout back scaled to the current max', async () => {
  const row = { hevy_user_id: 'u1', lift: 'bench', template_id: 'T1', focus: 'slightly', heavy_routine_id: 'R1', max_kg: 120, max_start_kg: 120, week: 2, misses: 0, goal_kg: null, goal_date: null, enabled: true,
    layout: { max: 100, routines: { R1: [{ weight_kg: 80, reps: 8 }] }, warmups: { R1: [{ weight_kg: 30, reps: 12 }] } } };
  const { call, calls, tables } = await compounds({ row });
  const r = await call('DELETE', '/compounds/bench');
  assertEquals(r.status, 200);
  assertEquals(sets(calls[0].groups[0]), [['warmup', 35, 12], ['normal', 95, 8]]); // own warm-up back too; 80 * 120/100 = 96 -> 95
  assertEquals(tables.compounds[0].enabled, false);
  assertEquals((await r.json()).compounds, []);
  assertEquals((await call('DELETE', '/compounds/bench')).status, 404);
});

Deno.test('compounds: a routine added after the max went up is handed back at its own sets, scaled once', async () => {
  const row = { hevy_user_id: 'u1', lift: 'bench', template_id: 'T1', focus: 'slightly', heavy_routine_id: 'R1', max_kg: 120, max_start_kg: 100, week: 2, misses: 0, goal_kg: null, goal_date: null, enabled: true,
    layout: { max: 100, routines: { R1: [{ weight_kg: 80, reps: 8 }] } } };
  const { call, calls, tables } = await compounds({ row });
  assertEquals((await call('PUT', '/compounds/bench', { templateId: 'T1', focus: 'very', heavyRoutineId: 'R1' })).status, 200);
  assertEquals(tables.compounds[0].layout.maxes.R2, 120); // R2 saved as 60 x 10 at a 120 kg max
  calls.length = 0;
  assertEquals((await call('DELETE', '/compounds/bench')).status, 200);
  const r2 = calls.find((c) => c.rid === 'R2');
  assertEquals(sets(r2.groups[0]).at(-1), ['normal', 60, 10]); // not 72 (scaled again from the block's 100 kg start)
  assertEquals(sets(calls.find((c) => c.rid === 'R1').groups[0]).at(-1), ['normal', 95, 8]); // R1 still scales from 100
});

Deno.test('compounds: setup saves warm-ups for a block from before they were written; inline puts them back', async () => {
  const row = { hevy_user_id: 'u1', lift: 'bench', template_id: 'T1', focus: 'very', heavy_routine_id: 'R1', max_kg: 116.67, max_start_kg: 116.67, week: 1, misses: 0, goal_kg: null, goal_date: null, enabled: true,
    layout: { max: 116.67, routines: { R1: [{ weight_kg: 90, reps: 8 }], R2: [{ weight_kg: 60, reps: 10 }] } } };
  const { call, calls, tables } = await compounds({ row });
  assertEquals((await call('PUT', '/compounds/bench', { templateId: 'T1', focus: 'very', heavyRoutineId: 'R1' })).status, 200);
  assertEquals(tables.compounds[0].layout.warmups, { R1: [{ weight_kg: 40, reps: 10 }], R2: [{ weight_kg: 40, reps: 10 }] }); // taken before the ramp
  assertEquals(sets(calls.find((c) => c.rid === 'R1').groups[0])[0], ['warmup', 20, 8]);
  calls.length = 0;
  assertEquals((await call('PUT', '/compounds/bench', { templateId: 'T1', focus: 'inline', heavyRoutineId: 'R1' })).status, 200);
  const r1 = sets(calls.find((c) => c.rid === 'R1').groups[0]);
  assertEquals(r1[0], ['warmup', 40, 10]); // the user's own warm-up is back, the ramp is gone
  assertEquals(r1.filter((x: any) => x[0] === 'warmup').length, 1);
});

Deno.test('compounds: bad input is a 400, no history is no_history, switching exercise needs turn-off', async () => {
  const { call, calls } = await compounds();
  const err = async (lift: string, b: any) => { const r = await call('PUT', '/compounds/' + lift, b); return [r.status, (await r.json()).error]; };
  const ok = { templateId: 'T1', focus: 'inline' };
  assertEquals(await err('curl', ok), [400, 'bad_lift']);
  assertEquals(await err('bench', { ...ok, focus: 'lots' }), [400, 'bad_focus']);
  assertEquals(await err('bench', { ...ok, templateId: 'nope' }), [400, 'bad_template']);
  assertEquals(await err('bench', { ...ok, heavyRoutineId: 'R9' }), [400, 'bad_heavy']);
  assertEquals(await err('bench', { ...ok, goalKg: 0 }), [400, 'bad_goal']);
  assertEquals(await err('bench', { ...ok, goalDate: '2020-01-01' }), [400, 'bad_date']);
  assertEquals(await err('bench', { ...ok, goalDate: 'soon' }), [400, 'bad_date']);
  assertEquals(calls.length, 0);
  const none = await compounds({ history: false });
  assertEquals((await none.call('PUT', '/compounds/bench', ok)).status, 400);
  assertEquals((await (await none.call('PUT', '/compounds/bench', ok)).json()).error, 'no_history');
  assertEquals(none.tables.compounds.length, 0);
});

Deno.test('compounds: a retried PUT finishes the light-day write that was busy', async () => {
  const { call, calls, tables } = await compounds({ failOn: { rid: 'R2', times: 1 } });
  const put = () => call('PUT', '/compounds/bench', { templateId: 'T1', focus: 'very' });
  assertEquals((await put()).status, 503);
  assertEquals(tables.compounds.length, 1); // saved before the writes
  calls.length = 0;
  assertEquals((await put()).status, 200);
  assertEquals(sets(calls.find((c) => c.rid === 'R2')!.groups[0]).length, 6); // 3 warm-ups + 3 light sets
});

Deno.test('compounds: a busy hand-back on very to slightly keeps the routine in the layout until a retry hands it back', async () => {
  const { call, calls, tables } = await compounds();
  await call('PUT', '/compounds/bench', { templateId: 'T1', focus: 'very' });
  const again = await compounds({ failOn: { rid: 'R2', times: 1 }, row: { ...tables.compounds[0] } });
  const put = () => again.call('PUT', '/compounds/bench', { templateId: 'T1', focus: 'slightly' });
  assertEquals((await put()).status, 503);
  assertEquals(Object.keys(again.tables.compounds[0].layout.routines).sort(), ['R1', 'R2']);
  again.calls.length = 0;
  assertEquals((await put()).status, 200);
  assertEquals(again.calls.some((c) => c.rid === 'R2'), true);
  assertEquals(Object.keys(again.tables.compounds[0].layout.routines), ['R1']);
});

Deno.test('compounds: the template must fit the lift, and the heavy routine must be on', async () => {
  const { call, tables } = await compounds();
  const r = await call('PUT', '/compounds/squat', { templateId: 'T1', focus: 'inline' }); // bench exercise for squat
  assertEquals([r.status, (await r.json()).error], [400, 'bad_template']);
  tables.templates[0].data = { ...BENCH, equipment: 'dumbbell' };
  const r2 = await call('PUT', '/compounds/bench', { templateId: 'T1', focus: 'inline' });
  assertEquals([r2.status, (await r2.json()).error], [400, 'bad_template']);
  tables.templates[0].data = BENCH;
  tables.routines[0].enabled = false;
  const r3 = await call('PUT', '/compounds/bench', { templateId: 'T1', focus: 'inline', heavyRoutineId: 'R1' });
  assertEquals([r3.status, (await r3.json()).error], [400, 'routine_off']);
});
