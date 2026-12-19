import { assert, assertEquals, assertRejects } from 'jsr:@std/assert';
import { fakeDb } from './fake_db.ts';
import { fullSync, incrementalSync, runCron, type Deps } from './sync.ts';
import { RateLimited, Reauth } from './hevy.ts';
import { Busy } from './routine_write.ts';

const NOW = new Date('2026-06-01T12:00:00Z');
const tpl = (id: string) => ({ id, title: 'T ' + id, type: 'weight_reps', primary_muscle_group: 'chest', secondary_muscle_groups: [], equipment: 'barbell', is_custom: false });
const wk = (id: string, start: string, tid = 'T1', kg = 50) => ({
  id, routine_id: 'r1', start_time: start, updated_at: start,
  exercises: [{ index: 0, exercise_template_id: tid, sets: [{ index: 0, type: 'normal', weight_kg: kg, reps: 10 }] }],
});
const routine = (tids: string[]) => ({
  id: 'r1', title: 'Push', updated_at: '2026-05-30T00:00:00Z',
  exercises: tids.map((t, i) => ({ index: i, exercise_template_id: t, sets: [{ index: 0, type: 'normal', weight_kg: 50, reps: 10, rep_range: null }] })),
});
const user = { hevy_user_id: 'u1', goal_history: [], tz: 'UTC', first_sync_at: null, events_since: null };

function fakeHevy(routes: Record<string, (q: any) => any>) {
  const calls: string[] = [];
  const hevy = () => ({
    get: (p: string, q?: any) => {
      calls.push(p);
      const f = routes[p] ?? ((_: any) => { const m = p.match(/exercise_templates\/(.+)/); if (m) return tpl(m[1]); throw new Error('no route ' + p); });
      return Promise.resolve(f(q));
    },
    put: () => Promise.reject(new Error('no puts in sync')),
  }) as any;
  return { hevy, calls };
}
const deps = (db: any, hevy: any, extra: Partial<Deps> = {}): Deps => ({ d: db, hevy, now: () => NOW, ...extra });

Deno.test('fullSync: pages, templates, xp, events_since, one range_setup per routine, all off', async () => {
  const db = fakeDb({ users: [user] });
  const tables = db.tables;
  const { hevy } = fakeHevy({
    '/v1/workouts': (q) => ({ page_count: 2, workouts: q.page === 1 ? [wk('a', '2026-05-01T10:00:00Z')] : [wk('b', '2026-05-08T10:00:00Z', 'T1', 60)] }),
    '/v1/routines': () => ({ page_count: 1, routines: [routine(['T1']), { ...routine(['T1']), id: 'r2' }] }),
  });
  await fullSync('u1', deps(db, hevy));
  assertEquals(tables.workouts.length, 2);
  assertEquals(tables.templates.length, 1);
  assert(tables.xp_events.length > 0);
  const u = tables.users[0];
  assertEquals(u.events_since, '2026-05-08T10:00:00Z');
  assertEquals(u.first_sync_at, NOW.toISOString());
  assertEquals(u.last_sync_at, NOW.toISOString());
  assertEquals(tables.prompts.map((p) => p.kind), ['range_setup', 'range_setup']);
  assertEquals(tables.prompts[0].payload.routineId, 'r1');
  assertEquals(tables.routines.every((r) => !r.enabled && r.seen_template_ids.length === 1), true);
  await fullSync('u1', deps(db, hevy)); // a re-run does not re-open setup
  assertEquals(tables.prompts.length, 2);
});

Deno.test('fullSync: writes progress from the workout count and clears it on finish', async () => {
  const db = fakeDb({ users: [user] });
  const seen: any[] = [];
  const { hevy } = fakeHevy({
    '/v1/workouts/count': () => ({ workout_count: 2 }),
    '/v1/workouts': (q) => { seen.push({ ...db.tables.users[0] }); return { page_count: 2, workouts: [wk('w' + q.page, '2026-05-0' + q.page + 'T10:00:00Z')] }; },
    '/v1/routines': () => ({ page_count: 1, routines: [] }),
  });
  await fullSync('u1', deps(db, hevy));
  assertEquals([seen[0].sync_done, seen[0].sync_total], [0, 2]);
  assertEquals(seen[1].sync_done, 1); // written after page 1, seen when page 2 is asked for
  assertEquals([db.tables.users[0].sync_done, db.tables.users[0].sync_total], [null, null]);
});

Deno.test('fullSync: no count leaves the total null; a failure clears progress and sync_started_at', async () => {
  const db = fakeDb({ users: [user] });
  const { hevy } = fakeHevy({
    '/v1/workouts': () => ({ page_count: 1, workouts: [wk('a', '2026-05-01T10:00:00Z')] }),
    '/v1/routines': () => { throw new Error('boom'); },
  });
  await assertRejects(() => fullSync('u1', deps(db, hevy)), Error, 'boom');
  const u = db.tables.users[0];
  assertEquals([u.sync_done, u.sync_total, u.sync_started_at], [null, null, null]);
});

Deno.test('fullSync: only workouts after xp_since earn XP', async () => {
  const db = fakeDb({ users: [{ ...user, xp_since: '2026-05-05T00:00:00Z' }] });
  const { hevy } = fakeHevy({
    '/v1/workouts': () => ({ page_count: 1, workouts: [wk('a', '2026-05-01T10:00:00Z'), wk('b', '2026-05-08T10:00:00Z', 'T1', 60)] }),
    '/v1/routines': () => ({ page_count: 1, routines: [] }),
  });
  await fullSync('u1', deps(db, hevy));
  const keys = db.tables.xp_events.map((e) => e.key).sort();
  // a is history: compared against, earns nothing (no workout:a). welcome = sign-up Gains, workout:b = +5 for b.
  assertEquals(keys, ['first:chest', 'hit:b:T1:chest', 'pb:b:T1', 'welcome', 'workout:b']);
});

Deno.test('incrementalSync: updated upserts + xp, deleted drops row only, new_exercise prompt once', async () => {
  const db = fakeDb({
    users: [{ ...user, first_sync_at: 'x', events_since: '2026-05-01T00:00:00Z' }],
    workouts: [
      { hevy_user_id: 'u1', id: 'old', data: wk('old', '2026-04-01T10:00:00Z') },
      { hevy_user_id: 'u1', id: 'gone', data: wk('gone', '2026-04-02T10:00:00Z') },
    ],
    templates: [{ hevy_user_id: 'u1', id: 'T1', data: tpl('T1') }],
    xp_events: [{ hevy_user_id: 'u1', key: 'hit:gone:T1:x', kind: 'hit' }],
    routines: [{ hevy_user_id: 'u1', id: 'r1', data: {}, enabled: true, seen_template_ids: ['T1'] }],
  });
  const tables = db.tables;
  let seenSince = '';
  const { hevy } = fakeHevy({
    '/v1/workouts/events': (q) => { seenSince = q.since; return { page_count: 1, events: [{ type: 'updated', workout: wk('new', '2026-05-20T10:00:00Z') }, { type: 'deleted', id: 'gone', deleted_at: '2026-05-21T00:00:00Z' }] }; },
    '/v1/routines': () => ({ page_count: 1, routines: [routine(['T1', 'T2'])] }),
  });
  await incrementalSync('u1', deps(db, hevy));
  assertEquals(seenSince, '2026-05-01T00:00:00Z');
  assertEquals(tables.workouts.map((w) => w.id).sort(), ['new', 'old']);
  assert(tables.xp_events.some((e) => e.key === 'hit:gone:T1:x')); // XP stays
  const p = tables.prompts;
  assertEquals(p.length, 1);
  assertEquals([p[0].kind, p[0].template_id, p[0].payload.title], ['new_exercise', 'T2', 'T T2']);
  assertEquals(tables.routines[0].seen_template_ids, ['T1', 'T2']);
  assertEquals(tables.users[0].events_since, '2026-05-21T00:00:00Z');
  assertEquals(tables.users[0].last_sync_at, NOW.toISOString());
  await incrementalSync('u1', deps(db, hevy)); // seen now covers T2: nothing new
  assertEquals(tables.prompts.length, 1);
});

Deno.test('incrementalSync tolerates an already-open prompt (partial unique index)', async () => {
  const db = fakeDb({
    users: [{ ...user, first_sync_at: 'x', events_since: '2026-05-01T00:00:00Z' }],
    templates: [{ hevy_user_id: 'u1', id: 'T1', data: tpl('T1') }, { hevy_user_id: 'u1', id: 'T2', data: tpl('T2') }],
    routines: [{ hevy_user_id: 'u1', id: 'r1', data: {}, enabled: true, seen_template_ids: ['T1'] }],
    prompts: [{ id: 'p', hevy_user_id: 'u1', kind: 'new_exercise', routine_id: 'r1', template_id: 'T2', resolved_at: null }],
  });
  const tables = db.tables;
  const { hevy } = fakeHevy({ '/v1/workouts/events': () => ({ page_count: 1, events: [] }), '/v1/routines': () => ({ page_count: 1, routines: [routine(['T1', 'T2'])] }) });
  await incrementalSync('u1', deps(db, hevy));
  assertEquals(tables.prompts.length, 1);
});

Deno.test('incrementalSync: a routine created after first sync gets one off range_setup card; known ones none', async () => {
  const db = fakeDb({
    users: [{ ...user, first_sync_at: 'x', events_since: '2026-05-01T00:00:00Z' }],
    templates: [{ hevy_user_id: 'u1', id: 'T1', data: tpl('T1') }],
    routines: [{ hevy_user_id: 'u1', id: 'r1', data: {}, enabled: false, seen_template_ids: ['T1'] }],
  });
  const tables = db.tables;
  const { hevy } = fakeHevy({
    '/v1/workouts/events': () => ({ page_count: 1, events: [] }),
    '/v1/routines': () => ({ page_count: 1, routines: [routine(['T1']), { ...routine(['T1', 'T2']), id: 'r2' }] }),
  });
  await incrementalSync('u1', deps(db, hevy));
  assertEquals(tables.prompts.map((p) => [p.kind, p.routine_id, p.payload.routineId]), [['range_setup', 'r2', 'r2']]);
  const r2 = tables.routines.find((r) => r.id === 'r2');
  assertEquals([r2.enabled ?? false, r2.seen_template_ids], [false, ['T1', 'T2']]);
  assert(tables.templates.some((t) => t.id === 'T2'));
  await incrementalSync('u1', deps(db, hevy)); // now known: no second card
  assertEquals(tables.prompts.length, 1);
});

Deno.test('incrementalSync before first_sync_at opens setup once (fullSync only)', async () => {
  const db = fakeDb({ users: [user] });
  const { hevy } = fakeHevy({
    '/v1/workouts': () => ({ page_count: 1, workouts: [] }),
    '/v1/routines': () => ({ page_count: 1, routines: [routine(['T1'])] }),
  });
  await incrementalSync('u1', deps(db, hevy));
  assertEquals(db.tables.prompts.length, 1);
});

Deno.test('runCron: pending writes and webhook events, failures isolated, Reauth skips the user', async () => {
  const past = '2026-06-01T11:00:00Z', future = '2026-06-01T13:00:00Z';
  const usr = { ...user, first_sync_at: 'x', events_since: '2026-05-01T00:00:00Z' };
  const db = fakeDb({
    users: [{ ...usr, hevy_user_id: 'bad' }, usr, { ...usr, hevy_user_id: 'u2' }],
    pending_writes: [
      { id: 'p1', hevy_user_id: 'u1', workout_id: 'w1', attempts: 0, next_try_at: past },
      { id: 'p2', hevy_user_id: 'u1', workout_id: 'wFail', attempts: 1, next_try_at: past },
      { id: 'p3', hevy_user_id: 'u1', workout_id: 'wLater', attempts: 0, next_try_at: future },
    ],
    webhook_events: [
      { workout_id: 'e1', hevy_user_id: 'u1', processed_at: null, attempts: 0, claimed_until: null },
      { workout_id: 'e2', hevy_user_id: 'u1', processed_at: null, attempts: 1, claimed_until: past },
      { workout_id: 'e3', hevy_user_id: 'u1', processed_at: null, attempts: 0, claimed_until: future }, // held by the webhook
      { workout_id: 'e4', hevy_user_id: 'u1', processed_at: null, attempts: 5, claimed_until: null }, // given up
      { workout_id: 'eFail', hevy_user_id: 'u1', processed_at: null, attempts: 0, claimed_until: null },
      { workout_id: 'eBad', hevy_user_id: 'bad', processed_at: null, attempts: 0, claimed_until: null },
    ],
  });
  const tables = db.tables;
  const done: string[] = [];
  const mk = (uid: string) => ({
    get: (p: string) => {
      if (uid === 'bad') throw new Reauth('x');
      if (uid === 'u2' && p.includes('events')) throw new Error('hevy down'); // one user failing must not stop the rest
      return Promise.resolve(p.includes('events') ? { page_count: 1, events: [] } : { page_count: 1, routines: [] });
    },
  }) as any;
  await runCron(deps(db, mk, {
    process: (uid, wid) => { if (wid.endsWith('Fail')) return Promise.reject(new Error('boom')); done.push(`${uid}:${wid}`); return Promise.resolve(); },
  }));
  assertEquals(done.sort(), ['u1:e1', 'u1:e2', 'u1:w1']);
  assertEquals(tables.pending_writes.map((p) => p.id).sort(), ['p2', 'p3']);
  const p2 = tables.pending_writes.find((p) => p.id === 'p2');
  assertEquals([p2.attempts, p2.next_try_at], [2, '2026-06-01T12:10:00.000Z']);
  const ev = Object.fromEntries(tables.webhook_events.map((e) => [e.workout_id, e]));
  assertEquals([ev.e1.processed_at, ev.e1.attempts], [NOW.toISOString(), 1]);
  assertEquals(ev.e2.processed_at, NOW.toISOString());
  assertEquals(ev.e3.processed_at ?? null, null);
  assertEquals(ev.e4.attempts, 5);
  assertEquals([ev.eFail.attempts, ev.eFail.claimed_until ?? null, ev.eFail.error], [1, null, 'boom']);
  assertEquals(ev.eBad.attempts, 0); // Reauth user skipped
});

Deno.test('runCron never throws', async () => {
  await runCron({ d: { from: () => { throw new Error('db down'); } } as any, process: () => Promise.resolve() });
});

Deno.test('runCron: Reauth from process (user erased mid-run) skips the user, the next user still runs', async () => {
  const usr = { ...user, first_sync_at: 'x', events_since: '2026-05-01T00:00:00Z' };
  const db = fakeDb({
    users: [{ ...usr, hevy_user_id: 'gone' }, usr],
    webhook_events: [
      { workout_id: 'g1', hevy_user_id: 'gone', processed_at: null, attempts: 0, claimed_until: null },
      { workout_id: 'g2', hevy_user_id: 'gone', processed_at: null, attempts: 0, claimed_until: null },
      { workout_id: 'k1', hevy_user_id: 'u1', processed_at: null, attempts: 0, claimed_until: null },
    ],
  });
  const seen: string[] = [];
  const mk = () => ({ get: (p: string) => Promise.resolve(p.includes('events') ? { page_count: 1, events: [] } : { page_count: 1, routines: [] }) }) as any;
  await runCron(deps(db, mk, { process: (uid, wid) => { seen.push(wid); return uid === 'gone' ? Promise.reject(new Reauth('x')) : Promise.resolve(); } }));
  assertEquals(seen, ['g1', 'k1']); // g2 never attempted
});

Deno.test('a failed sync clears sync_started_at so State.sync.running goes false', async () => {
  const db = fakeDb({ users: [{ ...user, first_sync_at: 'x', events_since: '2026-05-01T00:00:00Z', last_sync_at: '2026-05-31T00:00:00Z' }] });
  const { hevy } = fakeHevy({ '/v1/workouts/events': () => { throw new Error('hevy down'); } });
  let threw = false;
  try { await incrementalSync('u1', deps(db, hevy)); } catch { threw = true; }
  assert(threw);
  assertEquals(db.tables.users[0].sync_started_at, null);
  assertEquals(db.tables.users[0].last_sync_at, '2026-05-31T00:00:00Z');
});

const delSetup = (extra: Record<string, any[]> = {}) => {
  const diff = [{ exerciseIndex: 0, templateId: 'T1', setIndex: 0, before: {}, after: {} }];
  const db = fakeDb({
    users: [{ ...user, first_sync_at: 'x', events_since: '2026-05-01T00:00:00Z' }],
    templates: [{ hevy_user_id: 'u1', id: 'T1', data: tpl('T1') }],
    routines: [{ hevy_user_id: 'u1', id: 'r1', data: {}, enabled: true, seen_template_ids: ['T1'] }],
    changes: [
      { hevy_user_id: 'u1', id: 'c1', routine_id: 'r1', workout_id: 'gone', kind: 'target', summary: 'Bench up', diff, undone_at: null, created_at: '1' },
      { hevy_user_id: 'u1', id: 'c2', routine_id: 'r1', workout_id: 'other', kind: 'target', summary: 'Other', diff, undone_at: null, created_at: '2' },
      { hevy_user_id: 'u1', id: 'c3', routine_id: 'r1', workout_id: 'gone', kind: 'target', summary: 'Done', diff, undone_at: 'earlier', created_at: '3' },
    ],
    prompts: [
      { id: 'p1', hevy_user_id: 'u1', kind: 'stall', routine_id: 'r1', template_id: 'T1', workout_id: 'gone', resolved_at: null },
      { id: 'p2', hevy_user_id: 'u1', kind: 'new_exercise', routine_id: 'r1', template_id: 'T2', workout_id: null, resolved_at: null },
    ],
    xp_events: ['hit', 'pb', 'goal'].map((k) => ({ hevy_user_id: 'u1', key: k + ':gone', kind: k, workout_id: k === 'goal' ? null : 'gone' })),
    ...extra,
  });
  const { hevy } = fakeHevy({
    '/v1/workouts/events': () => ({ page_count: 1, events: [{ type: 'deleted', id: 'gone', deleted_at: '2026-05-21T00:00:00Z' }] }),
    '/v1/routines': () => ({ page_count: 1, routines: [routine(['T1'])] }),
  });
  return { db, hevy };
};

Deno.test('incrementalSync: a deleted workout undoes its change, resolves its card, drops its hit/pb XP', async () => {
  const { db, hevy } = delSetup();
  const calls: any[] = [];
  const write = (_d: any, _h: any, _u: any, rid: string, build: any, opts: any) => {
    const g = build({});
    calls.push({ rid, g, opts });
    return Promise.resolve({ applied: g[0].changes, conflicts: [], rows: [], routine: {} });
  };
  await incrementalSync('u1', deps(db, hevy, { write: write as any }));
  assertEquals(calls.length, 1); // c2 is another workout's, c3 already undone
  assertEquals(calls[0].opts, { mode: 'undo' });
  assertEquals([calls[0].g[0].summary, calls[0].g[0].undoOf], ['Undid (workout deleted): Bench up', 'c1']);
  const ch = db.tables.changes;
  assertEquals([ch[0].undone_at, ch[1].undone_at, ch[2].undone_at], [NOW.toISOString(), null, 'earlier']);
  const p = db.tables.prompts;
  assertEquals([p[0].resolved_at, p[0].resolution, p[1].resolved_at], [NOW.toISOString(), { dismissed: 'workout deleted' }, null]);
  assertEquals(db.tables.xp_events.map((e) => e.kind), []); // goal:gone is not earned by the remaining (no) workouts
  assertEquals(db.tables.users[0].events_since, '2026-05-21T00:00:00Z');
});

Deno.test('incrementalSync: RateLimited from the undo leaves events_since where it was', async () => {
  const { db, hevy } = delSetup();
  const write = () => Promise.reject(new RateLimited('x'));
  await assertRejects(() => incrementalSync('u1', deps(db, hevy, { write: write as any })), RateLimited);
  assertEquals(db.tables.users[0].events_since, '2026-05-01T00:00:00Z');
  assertEquals(db.tables.changes[0].undone_at, null);
});

Deno.test('incrementalSync: a new routine workout is queued as a webhook event; known, edited or ad-hoc ones are not', async () => {
  const db = fakeDb({
    users: [{ ...user, first_sync_at: 'x', events_since: '2026-05-01T00:00:00Z' }],
    workouts: [{ hevy_user_id: 'u1', id: 'old', data: wk('old', '2026-04-01T10:00:00Z') }],
    templates: [{ hevy_user_id: 'u1', id: 'T1', data: tpl('T1') }],
    routines: [{ hevy_user_id: 'u1', id: 'r1', data: {}, enabled: true, seen_template_ids: ['T1'] }],
    webhook_events: [{ workout_id: 'seen', hevy_user_id: 'u1', attempts: 0, processed_at: '2026-05-10T00:00:00Z' }],
  });
  const adhoc = { ...wk('adhoc', '2026-05-21T10:00:00Z'), routine_id: null };
  const { hevy } = fakeHevy({
    '/v1/workouts/events': () => ({ page_count: 1, events: [wk('new', '2026-05-20T10:00:00Z'), wk('old', '2026-04-01T10:00:00Z'), adhoc, wk('seen', '2026-05-10T10:00:00Z')].map((w) => ({ type: 'updated', workout: w })) }),
    '/v1/routines': () => ({ page_count: 1, routines: [routine(['T1'])] }),
  });
  await incrementalSync('u1', deps(db, hevy));
  const ev = db.tables.webhook_events;
  assertEquals(ev.map((e) => e.workout_id).sort(), ['new', 'seen']);
  assertEquals(ev.find((e) => e.workout_id === 'seen')!.processed_at, '2026-05-10T00:00:00Z'); // left alone
  // the cron run then processes it
  const done: string[] = [];
  await runCron({ d: db, hevy, now: () => NOW, process: (_u, w) => (done.push(w), Promise.resolve()) });
  assertEquals(done, ['new']);
});

Deno.test('runCron: least recently started first, and starts no user after the time budget', async () => {
  const usr = { ...user, first_sync_at: 'x', events_since: '2026-05-01T00:00:00Z' };
  const db = fakeDb({
    users: [
      { ...usr, hevy_user_id: 'recent', sync_started_at: '2026-06-01T09:00:00Z' },
      { ...usr, hevy_user_id: 'never', sync_started_at: null },
      { ...usr, hevy_user_id: 'old', sync_started_at: '2026-05-01T00:00:00Z' },
    ],
  });
  const order: string[] = [];
  let t = NOW.getTime();
  const hevy = (uid: string) => ({
    get: (p: string) => {
      if (p === '/v1/workouts/events') { order.push(uid); t += 60_000; } // each user takes a minute
      return Promise.resolve(p === '/v1/workouts/events' ? { page_count: 1, events: [] } : { page_count: 1, routines: [] });
    },
  }) as any;
  await runCron({ d: db, hevy, now: () => new Date(t), process: () => Promise.resolve() });
  assertEquals(order, ['never', 'old']); // 'recent' waits for the next run
});

Deno.test('runCron: a sync still paging at the deadline stops, keeps events_since, and goes to the back next run', async () => {
  const usr = { ...user, first_sync_at: 'x', events_since: '2026-05-01T00:00:00Z' };
  const db = fakeDb({
    users: [
      { ...usr, hevy_user_id: 'big', sync_started_at: '2026-05-01T00:00:00Z' },
      { ...usr, hevy_user_id: 'small', sync_started_at: '2026-05-02T00:00:00Z' },
    ],
  });
  let t = NOW.getTime();
  const pagesSeen: Record<string, number> = {};
  const hevy = (uid: string) => ({
    get: (p: string, q: any) => {
      if (p === '/v1/workouts/events') {
        pagesSeen[uid] = (pagesSeen[uid] ?? 0) + 1;
        t += 30_000; // each page is slow
        return Promise.resolve({ page_count: uid === 'big' ? 50 : 1, events: [] });
      }
      return Promise.resolve({ page_count: 1, routines: [] });
    },
  }) as any;
  const run = () => runCron({ d: db, hevy, now: () => new Date(t), process: () => Promise.resolve() });
  await run();
  const big = db.tables.users.find((u) => u.hevy_user_id === 'big')!;
  assertEquals(pagesSeen.big, 4); // pages 1-4 by 120 s; page 5 not started (budget 100 s)
  assertEquals(big.events_since, '2026-05-01T00:00:00Z'); // unchanged: the next run redoes it
  assert(big.sync_started_at > '2026-05-02T00:00:00Z'); // kept, so it is now the most recent start
  assertEquals(pagesSeen.small, undefined);
  t += 3 * 3600_000;
  await run(); // next run: 'small' first
  assertEquals(pagesSeen.small, 1);
});

Deno.test('incrementalSync: a queued webhook row for a workout deleted since is dropped', async () => {
  const db = fakeDb({
    users: [{ ...user, first_sync_at: 'x', events_since: '2026-05-01T00:00:00Z' }],
    webhook_events: [
      { workout_id: 'gone', hevy_user_id: 'u1', attempts: 0, processed_at: null },
      { workout_id: 'done', hevy_user_id: 'u1', attempts: 1, processed_at: '2026-05-02T00:00:00Z' },
    ],
  });
  const { hevy } = fakeHevy({
    '/v1/workouts/events': () => ({ page_count: 1, events: [{ type: 'deleted', id: 'gone', deleted_at: '2026-05-21T00:00:00Z' }, { type: 'deleted', id: 'done', deleted_at: '2026-05-21T00:00:00Z' }] }),
    '/v1/routines': () => ({ page_count: 1, routines: [] }),
  });
  await incrementalSync('u1', deps(db, hevy));
  assertEquals(db.tables.webhook_events.map((e) => e.workout_id), ['done']);
});

Deno.test('runCron: a first sync retried by the cron is not cut by the deadline', async () => {
  const db = fakeDb({ users: [{ ...user, hevy_user_id: 'u1', first_sync_at: null }] });
  let t = NOW.getTime();
  const seen: number[] = [];
  const hevy = () => ({
    get: (p: string, q: any) => {
      t += 30_000;
      if (p === '/v1/workouts') { seen.push(q.page); return Promise.resolve({ page_count: 6, workouts: [] }); }
      return Promise.resolve({ page_count: 1, routines: [] });
    },
  }) as any;
  await runCron({ d: db, hevy, now: () => new Date(t), process: () => Promise.resolve() });
  assertEquals(seen, [1, 2, 3, 4, 5, 6]);
  assert(db.tables.users[0].first_sync_at);
});

Deno.test('incrementalSync: deleting the workout that earned a first bonus moves it to the next one', async () => {
  const row = (w: any) => ({ hevy_user_id: 'u1', id: w.id, routine_id: w.routine_id, start_time: w.start_time, updated_at: w.updated_at, data: w });
  const db = fakeDb({
    users: [{ ...user, first_sync_at: '2026-05-01T00:00:00Z', events_since: '2026-05-01T00:00:00Z', xp_since: '2026-05-05T00:00:00Z' }],
    workouts: [row(wk('gone', '2026-05-08T10:00:00Z')), row(wk('next', '2026-05-10T10:00:00Z'))],
    templates: [{ hevy_user_id: 'u1', id: 'T1', data: tpl('T1') }],
    xp_events: [{ hevy_user_id: 'u1', key: 'first:chest', kind: 'first', gainling_id: 'chest', xp: 3, workout_id: 'gone' }],
  });
  const { hevy } = fakeHevy({
    '/v1/workouts/events': () => ({ page_count: 1, events: [{ type: 'deleted', id: 'gone', deleted_at: '2026-05-21T00:00:00Z' }] }),
    '/v1/routines': () => ({ page_count: 1, routines: [] }),
  });
  await incrementalSync('u1', deps(db, hevy));
  const first = db.tables.xp_events.filter((e) => e.kind === 'first');
  assertEquals(first.map((e) => [e.key, e.workout_id]), [['first:chest', 'next']]);
});

// Week of 2026-05-04: goal is 3. `gone` is deleted; ids a, b stay.
const rewardSetup = (opts: { weekDays?: string[]; cosmetics?: any; xp?: any[] } = {}) => {
  const days = opts.weekDays ?? ['2026-05-04', '2026-05-05'];
  const row = (id: string, day: string) => { const w = wk(id, day + 'T10:00:00Z'); return { hevy_user_id: 'u1', id, routine_id: w.routine_id, start_time: w.start_time, updated_at: w.updated_at, data: w }; };
  const ev = (key: string, kind: string, gains: number) => ({ hevy_user_id: 'u1', key, kind, gains, workout_id: null });
  const db = fakeDb({
    users: [{ ...user, first_sync_at: 'x', events_since: '2026-05-01T00:00:00Z', cosmetics: opts.cosmetics ?? { owned: [], equipped: {} } }],
    workouts: days.map((d, i) => row('w' + i, d)),
    templates: [{ hevy_user_id: 'u1', id: 'T1', data: tpl('T1') }],
    xp_events: [ev('welcome', 'welcome', 100), ev('goal:2026-05-04', 'goal', 15), ev('goal:2026-05-04:chest', 'goal', 0), ev('ms:sessions50', 'milestone', 150), ...(opts.xp ?? [])],
  });
  const { hevy } = fakeHevy({
    '/v1/workouts/events': () => ({ page_count: 1, events: [{ type: 'deleted', id: 'gone', deleted_at: '2026-05-21T00:00:00Z' }] }),
    '/v1/routines': () => ({ page_count: 1, routines: [] }),
  });
  return { db, hevy };
};
const keys = (db: any) => db.tables.xp_events.map((e: any) => e.key);

Deno.test('delete: a week that falls below goal loses its goal rewards; a milestone no longer reached is dropped', async () => {
  const { db, hevy } = rewardSetup(); // 2 workouts left, goal 3
  await incrementalSync('u1', deps(db, hevy));
  assertEquals(keys(db), ['welcome']);
});

Deno.test('delete: a goal week still met keeps its rewards (no-op), and cosmetics stay put', async () => {
  const cosmetics = { owned: ['shades'], equipped: { chest: { face: 'shades' } } };
  const { db, hevy } = rewardSetup({ weekDays: ['2026-05-04', '2026-05-05', '2026-05-06'], cosmetics });
  await incrementalSync('u1', deps(db, hevy));
  assertEquals(keys(db).includes('goal:2026-05-04'), true);
  assertEquals(db.tables.users[0].cosmetics, cosmetics);
});

Deno.test('delete: negative Gains remove bought items newest first (free ones skipped) and unequip them', async () => {
  // welcome 100 + goal 15 = 115; owned costs 80 + 30 = 110. Losing the goal leaves 100: sweatband (newest priced) goes, 80 <= 100.
  const cosmetics = { owned: ['shades', 'sweatband', 'gym'], equipped: { chest: { head: 'sweatband', face: 'shades' } } };
  const { db, hevy } = rewardSetup({ cosmetics });
  await incrementalSync('u1', deps(db, hevy));
  assertEquals(db.tables.users[0].cosmetics, { owned: ['shades', 'gym'], equipped: { chest: { face: 'shades' } } });
});

Deno.test('delete: a lost purchase that still leaves a balance below zero removes more items; idempotent on rerun', async () => {
  const cosmetics = { owned: ['shades', 'sweatband'], equipped: {} };
  const { db, hevy } = rewardSetup({ cosmetics, xp: [] });
  db.tables.xp_events.splice(0, 1); // no welcome: gains left = 0 once the goal goes
  await incrementalSync('u1', deps(db, hevy));
  assertEquals(db.tables.users[0].cosmetics.owned, []);
  await incrementalSync('u1', deps(db, hevy));
  assertEquals(db.tables.users[0].cosmetics.owned, []);
});

Deno.test('delete: a cosmetics write that keeps missing ends as Busy', async () => {
  const { db, hevy } = rewardSetup({ cosmetics: { owned: ['cape'], equipped: {} } });
  const from = db.from;
  db.from = ((t: string) => { const b = from(t); if (t === 'users') { const u = b.update; b.update = (v: any) => v.cosmetics ? u({ ...v, hevy_user_id: 'nobody' }).eq('hevy_user_id', 'nobody') : u(v); } return b; }) as any;
  await assertRejects(() => incrementalSync('u1', deps(db, hevy)), Error, 'cosmetics busy');
});

Deno.test('incrementalSync: a range changed in Hevy re-plans only that exercise and stores it; busy retries next sync', async () => {
  const r68 = { start: 6, end: 8 }, r812 = { start: 8, end: 12 };
  const inHevy = {
    ...routine(['T1', 'T2']),
    exercises: [
      { index: 0, exercise_template_id: 'T1', sets: [{ index: 0, type: 'normal', weight_kg: 50, reps: 11, rep_range: r68 }] },
      { index: 1, exercise_template_id: 'T2', sets: [{ index: 0, type: 'normal', weight_kg: 50, reps: 11, rep_range: r812 }] },
    ],
  };
  const db = fakeDb({
    users: [{ ...user, first_sync_at: 'x', events_since: '2026-05-01T00:00:00Z' }],
    workouts: [{ hevy_user_id: 'u1', id: 'w1', routine_id: 'r1', start_time: '2026-05-20T10:00:00Z', data: wk('w1', '2026-05-20T10:00:00Z', 'T1') }],
    templates: [{ hevy_user_id: 'u1', id: 'T1', data: tpl('T1') }, { hevy_user_id: 'u1', id: 'T2', data: tpl('T2') }],
    routines: [{ hevy_user_id: 'u1', id: 'r1', data: {}, enabled: true, seen_template_ids: ['T1', 'T2'], ranges: { T1: r812, T2: r812 } }],
  });
  const { hevy } = fakeHevy({
    '/v1/workouts/events': () => ({ page_count: 1, events: [] }),
    '/v1/routines': () => ({ page_count: 1, routines: [inHevy] }),
  });
  const calls: any[] = [];
  let busy = true;
  const write = async (_d: any, _h: any, _u: any, rid: string, build: any) => {
    if (busy) throw new Busy('routine busy');
    const groups = await build(structuredClone(inHevy));
    calls.push({ rid, groups });
    return { applied: groups.flatMap((g: any) => g.changes), conflicts: [], rows: [], routine: inHevy };
  };

  await incrementalSync('u1', deps(db, hevy, { write: write as any }));
  assertEquals(db.tables.routines[0].ranges, { T1: r812, T2: r812 }); // busy: not stored, so the next sync retries

  busy = false;
  await incrementalSync('u1', deps(db, hevy, { write: write as any }));
  assertEquals(calls.length, 1);
  assertEquals(calls[0].groups.length, 1); // T2's range is the stored one: left alone
  // 50×10 tops 6–8: weight up, reps back to 6. The range is cleared in Hevy.
  assertEquals(calls[0].groups[0].changes.map((c: any) => [c.templateId, c.after]), [['T1', { weight_kg: 52.5, reps: 6, rep_range: null }]]);
  assertEquals(db.tables.routines[0].ranges, { T1: r68, T2: r812 });

  await incrementalSync('u1', deps(db, hevy, { write: write as any })); // stored now matches Hevy: no write
  assertEquals(calls.length, 1);
});
