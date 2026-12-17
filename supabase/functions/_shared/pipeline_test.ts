import { assertEquals, assertRejects } from 'jsr:@std/assert';
import { fakeDb } from './fake_db.ts';
import { RateLimited } from './hevy.ts';
import { processWorkout } from './pipeline.ts';
import { Busy, writeRoutine } from './routine_write.ts';
import { incrementalSync } from './sync.ts';

const rr = { start: 8, end: 12 };
const tpl = { T1: { id: 'T1', title: 'Bench', type: 'weight_reps', equipment: 'barbell', primary_muscle_group: 'chest', secondary_muscle_groups: [] } };
const routine = {
  id: 'R1', title: 'Push', folder_id: null,
  exercises: [{ index: 0, exercise_template_id: 'T1', superset_id: null, rest_seconds: 90, notes: '', pinned_notes: [], sets: [{ index: 0, type: 'normal', weight_kg: 80, reps: 8, rep_range: rr }] }],
};
const wk = (id: string, day: number, reps: number, weight = 80) => ({
  id, routine_id: 'R1', start_time: `2026-01-${String(day).padStart(2, '0')}T10:00:00Z`,
  exercises: [{ index: 0, exercise_template_id: 'T1', sets: [{ index: 0, type: 'normal', weight_kg: weight, reps }] }],
});

function setup(o: { workouts: any[]; enabled?: boolean; get?: (p: string) => any; prompts?: any[] }) {
  const d = fakeDb(
    { routines: [{ hevy_user_id: 'u1', id: 'R1', enabled: o.enabled ?? true }], exercise_settings: [], prompts: o.prompts ?? [], pending_writes: [], changes: [] },
    { unique: { prompts: ['hevy_user_id', 'kind', 'routine_id', 'template_id'] }, rpc: { claim_routine: () => true } },
  );
  const calls: string[] = [];
  const puts: any[] = [];
  const h = {
    get: (p: string) => { calls.push('get ' + p); return Promise.resolve(o.get ? o.get(p) : p.includes('workouts') ? o.workouts.at(-1) : structuredClone(routine)); },
    put: (_p: string, b: any) => (puts.push(b), Promise.resolve(b)),
  } as any;
  const store = {
    upsertWorkouts: () => (calls.push('upsert'), Promise.resolve()),
    ensureTemplates: () => (calls.push('templates'), Promise.resolve()),
    insertXp: () => (calls.push('xp'), Promise.resolve()),
    loadWorkouts: () => Promise.resolve(o.workouts),
    loadTemplates: () => Promise.resolve(tpl),
  } as any;
  const write = (d2: any, h2: any, u: string, r: string, b: any, opts: any = {}) => writeRoutine(d2, h2, u, r, b, { ...opts, save: () => Promise.resolve() });
  return { d, h, store, calls, puts, deps: { d, h, store, write, now: () => new Date('2026-02-01T00:00:00Z') } };
}

Deno.test('all sets at the top: raises weight and logs it', async () => {
  const s = setup({ workouts: [wk('W1', 1, 12)] });
  await processWorkout('u1', 'W1', s.deps);
  assertEquals(s.calls.slice(0, 4), ['get /v1/workouts/W1', 'upsert', 'templates', 'xp']);
  assertEquals(s.puts[0].routine.exercises[0].sets[0].weight_kg, 82.5);
  assertEquals(s.d.tables.changes.length, 1);
  assertEquals(s.d.tables.changes[0].workout_id, 'W1');
});

Deno.test('disabled routine: XP only, no routine read', async () => {
  const s = setup({ workouts: [wk('W1', 1, 12)], enabled: false });
  await processWorkout('u1', 'W1', s.deps);
  assertEquals(s.calls.includes('xp'), true);
  assertEquals(s.calls.some((c) => c.includes('routines')), false);
});

Deno.test('ad-hoc workout (no routine_id): stops after XP', async () => {
  const w = { ...wk('W1', 1, 12), routine_id: null };
  const s = setup({ workouts: [w] });
  await processWorkout('u1', 'W1', s.deps);
  assertEquals(s.puts.length, 0);
});

Deno.test('stall opens one prompt, even when run twice', async () => {
  const s = setup({ workouts: [wk('W1', 1, 8), wk('W2', 2, 8), wk('W3', 3, 8), wk('W4', 4, 8)] });
  await processWorkout('u1', 'W4', s.deps);
  await processWorkout('u1', 'W4', s.deps);
  const p = s.d.tables.prompts;
  assertEquals(p.length, 1);
  assertEquals(p[0].payload.range, rr);
  assertEquals(p[0].payload.title, 'Bench');
  assertEquals(p[0].workout_id, 'W4');
  assertEquals(s.puts.length, 0);
});

Deno.test('RateLimited queues a pending write and does not throw', async () => {
  const s = setup({ workouts: [wk('W1', 1, 12)], get: (p) => { if (p.includes('routines')) throw new RateLimited('x'); return wk('W1', 1, 12); } });
  await processWorkout('u1', 'W1', s.deps);
  const q = s.d.tables.pending_writes;
  assertEquals(q.length, 1);
  assertEquals([q[0].routine_id, q[0].workout_id, q[0].next_try_at], ['R1', 'W1', '2026-02-01T00:05:00.000Z']);
});

Deno.test('Busy queues a pending write', async () => {
  const s = setup({ workouts: [wk('W1', 1, 12)] });
  await processWorkout('u1', 'W1', { ...s.deps, write: () => Promise.reject(new Busy('b')) });
  assertEquals(s.d.tables.pending_writes.length, 1);
});

Deno.test('other errors are rethrown', async () => {
  const s = setup({ workouts: [wk('W1', 1, 12)], get: () => { throw new Error('boom'); } });
  await assertRejects(() => processWorkout('u1', 'W1', s.deps), Error, 'boom');
});

Deno.test('routine created after the last sync: GET it, open one off range_setup card, no write', async () => {
  const r2 = { ...structuredClone(routine), id: 'R2' };
  const w = { ...wk('W1', 1, 12), routine_id: 'R2' };
  const s = setup({ workouts: [w], get: (p) => p === '/v1/routines/R2' ? { routine: r2 } : p.includes('exercise_templates') ? tpl.T1 : w });
  await processWorkout('u1', 'W1', s.deps);
  assertEquals(s.d.tables.prompts.map((p) => [p.kind, p.routine_id, p.payload.routineId]), [['range_setup', 'R2', 'R2']]);
  const row = s.d.tables.routines.find((r) => r.id === 'R2');
  assertEquals([row.enabled ?? false, row.seen_template_ids], [false, ['T1']]);
  assertEquals(s.puts.length, 0);
  await processWorkout('u1', 'W1', s.deps); // known now: nothing more
  assertEquals(s.d.tables.prompts.length, 1);
  // a later sync listing the same routine does not open a second card
  s.d.tables.users.push({ hevy_user_id: 'u1', first_sync_at: 'x', events_since: '2026-01-01T00:00:00Z', goal_history: [], tz: 'UTC' });
  const hv = { get: (p: string) => Promise.resolve(p === '/v1/workouts/events' ? { page_count: 1, events: [] } : p === '/v1/routines' ? { page_count: 1, routines: [r2] } : tpl.T1) } as any;
  await incrementalSync('u1', { d: s.d, hevy: () => hv, now: () => new Date('2026-02-01T00:00:00Z') });
  assertEquals(s.d.tables.prompts.length, 1);
});

Deno.test('known routine in processWorkout opens no setup card', async () => {
  const s = setup({ workouts: [wk('W1', 1, 8)], enabled: false });
  await processWorkout('u1', 'W1', s.deps);
  assertEquals(s.d.tables.prompts.length, 0);
});

Deno.test('Hevy range is saved into ranges; writes fixed reps and clears rep_range', async () => {
  const s = setup({ workouts: [wk('W1', 1, 12)] });
  await processWorkout('u1', 'W1', s.deps);
  assertEquals(s.d.tables.routines[0].ranges, { T1: rr });
  const set = s.puts[0].routine.exercises[0].sets[0];
  assertEquals([set.weight_kg, set.reps, 'rep_range' in set], [82.5, 8, false]); // no range: key left out (Hevy rejects null)
});

Deno.test('stored range drives the plan when Hevy has none', async () => {
  const s = setup({ workouts: [wk('W1', 1, 12)], get: (p) => p.includes('workouts') ? wk('W1', 1, 12) : { ...structuredClone(routine), exercises: [{ ...routine.exercises[0], sets: [{ ...routine.exercises[0].sets[0], rep_range: null }] }] } });
  s.d.tables.routines[0].ranges = { T1: rr };
  await processWorkout('u1', 'W1', s.deps);
  assertEquals(s.puts[0].routine.exercises[0].sets[0].weight_kg, 82.5);
  assertEquals(s.d.tables.routines[0].ranges, { T1: rr });
});

Deno.test('an older workout processed after a newer one of the same routine writes nothing', async () => {
  // W2 (newer) already raised the targets; a queued retry of W1 must not put them back.
  const s = setup({ workouts: [wk('W1', 1, 12), wk('W2', 2, 12, 82.5)], get: (p) => p.includes('workouts') ? wk('W1', 1, 12) : structuredClone(routine) });
  await processWorkout('u1', 'W1', s.deps);
  assertEquals(s.calls.includes('xp'), true); // XP still counts
  assertEquals(s.puts.length, 0);
  assertEquals(s.d.tables.changes.length, 0);
  assertEquals(s.d.tables.prompts.length, 0);
});

Deno.test('a newer workout of another routine does not block the write', async () => {
  const other = { ...wk('W9', 5, 8), routine_id: 'R9' };
  const s = setup({ workouts: [wk('W1', 1, 12), other], get: (p) => p.includes('workouts') ? wk('W1', 1, 12) : structuredClone(routine) });
  await processWorkout('u1', 'W1', s.deps);
  assertEquals(s.puts.length, 1);
});

Deno.test('an exercise the newer workout skipped still moves on from the older one', async () => {
  // Routine has bench (T1) and row (T2). W2 (newer) did only the row; a late W1 with both must still write bench, not row.
  const two = { ...structuredClone(routine), exercises: [routine.exercises[0], { ...structuredClone(routine.exercises[0]), index: 1, exercise_template_id: 'T2' }] };
  const both = (id: string, day: number) => ({ ...wk(id, day, 12), exercises: [wk(id, day, 12).exercises[0], { index: 1, exercise_template_id: 'T2', sets: [{ index: 0, type: 'normal', weight_kg: 80, reps: 12 }] }] });
  const rowOnly = { ...wk('W2', 2, 12), exercises: [{ index: 0, exercise_template_id: 'T2', sets: [{ index: 0, type: 'normal', weight_kg: 82.5, reps: 8 }] }] };
  const s = setup({ workouts: [both('W1', 1), rowOnly], get: (p) => p.includes('workouts') ? both('W1', 1) : structuredClone(two) });
  s.store.loadTemplates = () => Promise.resolve({ ...tpl, T2: { ...tpl.T1, id: 'T2', title: 'Row' } });
  await processWorkout('u1', 'W1', s.deps);
  const sets = s.puts[0].routine.exercises.map((e: any) => e.sets[0].weight_kg);
  assertEquals(sets, [82.5, 80]); // bench raised from W1; row left as W2 set it
});
