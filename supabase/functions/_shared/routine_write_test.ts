import { assert, assertEquals, assertRejects } from 'jsr:@std/assert';
import { fakeDb } from './fake_db.ts';
import { Busy, type Group, writeRoutine } from './routine_write.ts';

const rr = { start: 8, end: 12 };
const mkRoutine = (w = 80) => ({
  id: 'R1', title: 'Push', folder_id: null,
  exercises: [{ index: 0, exercise_template_id: 'T1', superset_id: null, rest_seconds: 90, notes: '', pinned_notes: [], sets: [{ index: 0, type: 'normal', weight_kg: w, reps: 8, rep_range: rr }] }],
});
const change = { exerciseIndex: 0, templateId: 'T1', setIndex: 0, before: { weight_kg: 80, reps: 8, rep_range: rr }, after: { weight_kg: 82.5, reps: 8, rep_range: rr } };
const group = (): Group => ({ kind: 'target', summary: 'Bench 80 → 82.5', changes: [{ ...change }], workoutId: 'W1' });

function setup(routine: any, claims: boolean[] = [true]) {
  const log: string[] = [];
  const d = fakeDb({ changes: [] }, {
    rpc: { claim_routine: () => (log.push('claim'), claims.length > 1 ? claims.shift() : claims[0]), release_routine: () => (log.push('release'), null) },
  });
  const puts: any[] = [];
  const h = { get: () => Promise.resolve(routine), put: (_p: string, b: any) => (log.push('put'), puts.push(b), Promise.resolve({ routine: [mkRoutine(82.5)] })) } as any;
  const saved: any[] = [];
  const save = (_d: unknown, _u: string, r: any) => (log.push('save'), saved.push(r), Promise.resolve());
  return { d, h, log, puts, saved, save };
}

Deno.test('writes target, logs change, releases', async () => {
  const s = setup(mkRoutine());
  const r = await writeRoutine(s.d, s.h, 'u1', 'R1', () => [group()], { save: s.save });
  assertEquals(s.log, ['claim', 'save', 'put', 'save', 'release']);
  assertEquals(s.puts[0].routine.exercises[0].sets[0].weight_kg, 82.5);
  assertEquals(r.applied.length, 1);
  assertEquals(s.d.tables.changes.length, 1);
  assertEquals(s.d.tables.changes[0].kind, 'target');
  assertEquals(s.d.tables.changes[0].diff.length, 1);
  assertEquals(s.saved[1].exercises[0].sets[0].weight_kg, 82.5);
});

Deno.test('accepts a wrapped { routine } GET', async () => {
  const s = setup({ routine: mkRoutine() });
  const r = await writeRoutine(s.d, s.h, 'u1', 'R1', () => [group()], { save: s.save });
  assertEquals(r.applied.length, 1);
  assertEquals(s.saved[0].id, 'R1');
});

Deno.test('conflict: no PUT, no row, still releases', async () => {
  const s = setup(mkRoutine(85)); // edited in Hevy since the plan
  const r = await writeRoutine(s.d, s.h, 'u1', 'R1', () => [group()], { save: s.save });
  assertEquals(s.puts.length, 0);
  assertEquals(r.conflicts.length, 1);
  assertEquals(s.d.tables.changes.length, 0);
  assertEquals(s.log.at(-1), 'release');
});

Deno.test('hold group (no changes) inserts a row without PUT', async () => {
  const s = setup(mkRoutine());
  await writeRoutine(s.d, s.h, 'u1', 'R1', () => [{ kind: 'hold', summary: 'held', changes: [] }], { save: s.save });
  assertEquals(s.puts.length, 0);
  assertEquals(s.d.tables.changes[0].diff, []);
});

Deno.test('busy after 5 s of retries', async () => {
  const s = setup(mkRoutine(), [false]);
  const sleeps: number[] = [];
  await assertRejects(() => writeRoutine(s.d, s.h, 'u1', 'R1', () => [], { save: s.save, sleep: (ms) => (sleeps.push(ms), Promise.resolve()) }), Busy);
  assertEquals(sleeps, [1000, 1000, 1000, 1000, 1000]);
});

Deno.test('claim succeeds on a retry', async () => {
  const s = setup(mkRoutine(), [false, false, true]);
  await writeRoutine(s.d, s.h, 'u1', 'R1', () => [], { save: s.save, sleep: () => Promise.resolve() });
  assertEquals(s.log.filter((l) => l === 'claim').length, 3);
});

Deno.test('releases when the PUT fails', async () => {
  const s = setup(mkRoutine());
  s.h.put = () => Promise.reject(new Error('boom'));
  await assertRejects(() => writeRoutine(s.d, s.h, 'u1', 'R1', () => [group()], { save: s.save }), Error, 'boom');
  assertEquals(s.log.at(-1), 'release');
  assert(!s.d.tables.changes.length);
});
