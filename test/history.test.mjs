import { test } from 'node:test';
import assert from 'node:assert/strict';
import { actionFor, changeFor, hevyRoutineUrl, listed, planFor, planOwners, rangesOf } from '../src/cards/history.logic.ts';

const set = (w, r, type = 'normal') => ({ type, weight_kg: w, reps: r });
const ex = (t, sets) => ({ exercise_template_id: t, title: t, sets });

test('the plan marks weight and reps that went up or down against the set done at the same position', () => {
  const done = [ex('bench', [set(72.5, 10), set(72.5, 10)]), ex('dip', [set(null, 12)])];
  const routine = { data: { exercises: [ex('dip', [set(null, 13)]), ex('bench', [set(75, 6), set(72.5, 10), set(70, 8)])] } };
  const [bench, dip] = planFor(done, routine);
  assert.deepEqual(bench.map((s) => [s.dw, s.dr]), [[1, -1], [0, 0], [0, 0]]); // third set: nothing done to compare
  assert.deepEqual(dip.map((s) => [s.weight_kg, s.reps, s.dw, s.dr]), [[null, 13, 0, 1]]);
});

test('an exercise missing from the routine has no plan, and repeats match in order', () => {
  const done = [ex('a', [set(10, 5)]), ex('b', [set(1, 1)]), ex('a', [set(20, 5)])];
  const routine = { data: { exercises: [ex('a', [set(10, 6)]), ex('a', [set(20, 5)])] } };
  const p = planFor(done, routine);
  assert.equal(p[1], null);
  assert.deepEqual([p[0][0].dr, p[2][0].dr], [1, 0]);
});

test('only the newest workout of each enabled routine owns the plan', () => {
  const routines = [{ id: 'r1', enabled: true }, { id: 'r2', enabled: false }];
  const ws = [
    { id: 'w1', routine_id: 'r1', start_time: '2026-12-01T10:00:00Z' },
    { id: 'w2', routine_id: 'r1', start_time: '2026-12-08T10:00:00Z' },
    { id: 'w3', routine_id: 'r2', start_time: '2026-12-09T10:00:00Z' },
    { id: 'w4', routine_id: null, start_time: '2026-12-10T10:00:00Z' },
  ];
  assert.deepEqual([...planOwners(ws, routines).keys()], ['w2']);
});

test('warm-ups are left out on both sides, and listed() drops exercises with only warm-ups', () => {
  const done = [ex('a', [set(20, 10, 'warmup'), set(60, 8)])];
  const routine = { data: { exercises: [ex('a', [set(20, 10, 'warmup'), set(62.5, 8)])] } };
  assert.deepEqual(planFor(done, routine)[0].map((s) => [s.weight_kg, s.dw, s.dr]), [[62.5, 1, 0]]);
  assert.deepEqual(listed([ex('w', [set(20, 10, 'warmup')]), ex('a', [set(60, 8)])]).map((e) => e.exercise_template_id), ['a']);
});

test('rangesOf gives each exercise its range from the first working set that has one', () => {
  const r = { data: { exercises: [
    { exercise_template_id: 'a', sets: [{ type: 'warmup', rep_range: { start: 15, end: 20 } }, { type: 'normal', rep_range: { start: 8, end: 12 } }] },
    { exercise_template_id: 'b', sets: [{ type: 'normal', rep_range: null }] },
    { exercise_template_id: 'c', sets: [{ type: 'normal', rep_range: { start: 5, end: 5 } }] },
    { exercise_template_id: 'a', sets: [{ type: 'normal', rep_range: { start: 1, end: 3 } }] },
  ] } };
  assert.deepEqual([...rangesOf(r)], [['a', '8–12'], ['c', '5']]);
  assert.equal(rangesOf(undefined).size, 0);
});

test('changeFor finds the newest non-undo write for the exercise in that workout; actionFor picks Undo or Redo', () => {
  const c = (id, at, extra = {}) => ({ id, workout_id: 'w1', kind: 'target', created_at: at, undone_at: null, diff: [{ templateId: 'bench' }], ...extra });
  const list = [c('old', '2026-12-01T10:00:00Z'), c('new', '2026-12-01T10:05:00Z', { undone_at: 'x' }), c('u', '2026-12-01T10:09:00Z', { kind: 'undo' }),
    c('other', '2026-12-01T10:07:00Z', { workout_id: 'w2' }), c('dip', '2026-12-01T10:08:00Z', { diff: [{ templateId: 'dip' }] })];
  assert.equal(changeFor(list, 'w1', 'bench').id, 'new');
  assert.equal(changeFor(list, 'w1', 'curl'), undefined);
  assert.equal(actionFor(list[1]), 'redo');
  assert.equal(actionFor(list[0]), 'undo');
  assert.equal(actionFor({ kind: 'hold', diff: [{}] }), null);
  assert.equal(actionFor({ kind: 'target', diff: [] }), null);
  assert.equal(actionFor(undefined), null);
});

test('strayEdits keeps only undoable edits made outside a session that no shown exercise row can carry', async () => {
  const { strayEdits } = await import('../src/cards/history.logic.ts');
  const now = Date.parse('2026-12-19T12:00:00Z'), at = (d) => new Date(now - d * 86400000).toISOString();
  const c = (id, d, t, extra = {}) => ({ id, routine_id: 'r1', workout_id: null, kind: 'deload', diff: [{ templateId: t }], created_at: at(d), undone_at: null, ...extra });
  const rows = [{ routineId: 'r1', since: at(5), templateIds: new Set(['bench']) }];
  const list = [c('onRow', 1, 'bench'), c('newEx', 1, 'fly'), c('beforeSession', 6, 'bench'), c('noSession', 2, 'bench', { routine_id: 'r2' }),
    c('session', 1, 'fly', { workout_id: 'w1' }), c('hold', 1, 'fly', { kind: 'hold' }), c('old', 20, 'fly')];
  assert.deepEqual(strayEdits(list, rows, now).map((x) => x.id), ['newEx', 'noSession', 'beforeSession']);
  assert.deepEqual(strayEdits(undefined, [], now), []);
});

test('changeFor with a plan also picks edits made outside a session to that routine since the workout', () => {
  const c = (id, at, extra = {}) => ({ id, routine_id: 'r1', workout_id: null, kind: 'deload', created_at: at, undone_at: null, diff: [{ templateId: 'bench' }], ...extra });
  const plan = { routineId: 'r1', since: '2026-12-10T10:00:00Z' };
  const list = [c('session', '2026-12-10T11:00:00Z', { workout_id: 'w1', kind: 'target' }), c('loose', '2026-12-12T10:00:00Z'),
    c('before', '2026-12-13T10:00:00Z', { created_at: '2026-12-09T10:00:00Z' }), c('otherRoutine', '2026-12-14T10:00:00Z', { routine_id: 'r2' })];
  assert.equal(changeFor(list, 'w1', 'bench', plan).id, 'loose');
  assert.equal(changeFor(list, 'w1', 'bench').id, 'session');
  assert.equal(changeFor([list[2]], 'w1', 'bench', plan), undefined);
});

test('hevyRoutineUrl: the app link on touch, the edit page on a computer, the routine list for a demo id', () => {
  const id = 'b459cba5-cd6d-463c-abd6-54f8eafcadcb';
  assert.equal(hevyRoutineUrl(id, true), 'https://hevy.com/routine/' + id);
  assert.equal(hevyRoutineUrl(id, false), 'https://hevy.com/edit-routine/' + id);
  assert.equal(hevyRoutineUrl('demo-r-push', true), 'https://hevy.com/routines');
});
