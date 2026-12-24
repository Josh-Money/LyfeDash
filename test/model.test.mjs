import { test } from 'node:test';
import assert from 'node:assert/strict';

import * as M from '../src/lib/model.ts';
import { weightText } from '../src/cards/next.logic.ts';
import { isDumbbell as engineIsDumbbell } from '../supabase/functions/_shared/engine/common.mjs';

// ---------- fixture helpers (synthetic data only) ----------
// Local-time date: L(2026, 12, 4, 18) = Fri 4 Dec 2026 18:00 local.
const L = (y, mo, d, h = 12, mi = 0) => new Date(y, mo - 1, d, h, mi);
const NOW = L(2026, 12, 4, 18); // Friday
let seq = 0;
function W(start, exercises, { minutes = 60, id, updated } = {}) {
  const s = start;
  return {
    id: id || 'w' + ++seq, title: 'T', routine_id: null,
    start_time: s.toISOString(), end_time: new Date(s.getTime() + minutes * 60000).toISOString(),
    updated_at: (updated || s).toISOString(), created_at: s.toISOString(),
    exercises: exercises.map((e, i) => ({ index: i, title: e[0], exercise_template_id: e[1], superset_id: null, notes: '',
      sets: e[2].map((st, j) => ({ index: j, type: st[2] || 'normal', weight_kg: st[0], reps: st[1], distance_meters: null, duration_seconds: null, rpe: null })) }))
  };
}
const BENCH = ['Bench Press (Barbell)', 'bench'];
const DB = ['Shoulder Press (Dumbbell)', 'dbpress'];
const PULL = ['Pull Up', 'pullup'];
const ex = (def, sets) => [def[0], def[1], sets];
const TEMPLATES = {
  bench: { title: 'Bench Press (Barbell)', primary: 'chest', secondary: ['triceps', 'shoulders'], equipment: 'barbell' },
  dbpress: { title: 'Shoulder Press (Dumbbell)', primary: 'shoulders', secondary: ['triceps'], equipment: 'dumbbell' },
  pullup: { title: 'Pull Up', primary: 'lats', secondary: ['biceps', 'upper_back'], equipment: 'none' },
  crunch: { title: 'Crunch', primary: 'abdominals', secondary: [], equipment: 'none' },
  squat: { title: 'Squat (Barbell)', primary: 'quadriceps', secondary: ['glutes', 'forearms'], equipment: 'barbell' }
};
const build = (ws, now = NOW) => M.build(ws, TEMPLATES, { now });
const exOf = (m, id) => m.exercises.find(e => e.templateId === id);

test('isDumbbell and epley', () => {
  for (const [t, want] of [
    [{ equipment: 'other', title: 'Incline Press (Dumbbell)' }, true], [{ equipment: 'dumbbell', title: 'My Curl' }, true],
    [{ equipment: 'barbell', title: 'Bench Press (Barbell)' }, false], [{ title: 'My Curl' }, false], [null, false],
  ]) {
    assert.equal(M.isDumbbell(t), want);
    assert.equal(engineIsDumbbell(t), want); // mirrors common.mjs
  }
  assert.ok(Math.abs(M.epley(100, 3) - 110) < 1e-9);
});

// ---------- sets / volume ----------
test('warm-up sets are excluded from sets, volume and PBs', () => {
  const m = build([W(L(2026, 12, 1), [ex(BENCH, [[140, 1, 'warmup'], [60, 10, 'warmup'], [100, 5], [90, 8, 'failure']])])]);
  const w = m.workouts[0];
  assert.equal(w.sets, 2);
  assert.equal(w.volume, 100 * 5 + 90 * 8);
  assert.equal(w.exercises[0].sets.length, 2);
  assert.equal(exOf(m, 'bench').best.value, 100);
});

test('exercise with only warm-up sets produces no ExerciseStat', () => {
  const m = build([W(L(2026, 12, 1), [ex(BENCH, [[60, 10, 'warmup']]), ex(PULL, [[null, 8]])])]);
  assert.equal(exOf(m, 'bench'), undefined);
  assert.ok(exOf(m, 'pullup'));
});

test('dumbbell weights are halved for display, volume stays combined', () => {
  const m = build([W(L(2026, 12, 1), [ex(DB, [[40, 10], [44, 6]])])]);
  const e = exOf(m, 'dbpress');
  assert.equal(e.perHand, true);
  assert.equal(e.best.value, 22);
  assert.equal(e.best.unit, 'kg');
  assert.deepEqual(m.workouts[0].exercises[0].sets.map(s => s.weight), [20, 22]);
  assert.equal(m.workouts[0].volume, 40 * 10 + 44 * 6);
  assert.equal(e.bestSetVolume.value, 200); // 20 * 10 per hand
  assert.equal(e.bestSetVolume.weight, 20);
  assert.equal(e.e1rm.value, 26.7); // 20/hand x10 (26.67) beats 22/hand x6 (26.4)
});

test('a dumbbell exercise without "(Dumbbell)" in its title is per hand too, like its next target', () => {
  const tpl = { title: 'My Curl', primary: 'biceps', secondary: [], equipment: 'dumbbell' };
  const m = M.build([W(L(2026, 12, 1), [ex(['My Curl', 'mycurl'], [[40, 10]])])], { mycurl: tpl }, { now: NOW });
  const e = exOf(m, 'mycurl'), f = { kg: (n) => n + ' kg', perHand: (n) => n + ' kg/hand' };
  assert.equal(e.perHand, true);
  assert.equal(m.workouts[0].exercises[0].sets[0].weight, 20);
  assert.equal(f.perHand(e.best.value), weightText(40, tpl, f));
});

test('bodyweight exercise: reps PB, no e1rm / set volume, zero volume', () => {
  const m = build([
    W(L(2026, 11, 20), [ex(PULL, [[null, 8], [0, 10]])]),
    W(L(2026, 12, 1), [ex(PULL, [[null, 12], [null, 9]])])
  ]);
  const e = exOf(m, 'pullup');
  assert.equal(e.kind, 'bodyweight');
  assert.equal(e.best.unit, 'reps');
  assert.equal(e.best.value, 12);
  assert.deepEqual(e.best.date, L(2026, 12, 1));
  assert.equal(e.e1rm, null);
  assert.equal(e.bestSetVolume, null);
  assert.deepEqual(e.series.map(p => p.value), [10, 12]);
  assert.equal(m.workouts[0].volume, 0);
  assert.equal(m.workouts[0].exercises[0].sets[0].weight, null);
});

test('e1RM only considers sets with reps <= 12', () => {
  const m = build([W(L(2026, 12, 1), [ex(BENCH, [[80, 20], [90, 12], [100, 1]])])]);
  const e = exOf(m, 'bench');
  // 80x20 would be 133.3; 90x12 = 126; 100x1 = 103.3
  assert.equal(e.e1rm.value, 126);
  assert.equal(e.bestSetVolume.value, 1600); // set volume not limited by reps
});

test('e1RM is null when no weighted set has reps <= 12', () => {
  const m = build([W(L(2026, 12, 1), [ex(BENCH, [[50, 15]])])]);
  assert.equal(exOf(m, 'bench').e1rm, null);
});

// ---------- dedupe / ordering ----------
test('dedupe by id keeps newest updated_at; workouts newest first', () => {
  const a = W(L(2026, 12, 1), [ex(BENCH, [[100, 5]])], { id: 'x', updated: L(2026, 12, 1, 13) });
  const b = W(L(2026, 12, 1), [ex(BENCH, [[105, 5]])], { id: 'x', updated: L(2026, 12, 2, 9) });
  const c = W(L(2026, 12, 3), [ex(BENCH, [[90, 5]])], { id: 'y' });
  const m = build([b, c, a]);
  assert.equal(m.workouts.length, 2);
  assert.deepEqual(m.workouts.map(w => w.id), ['y', 'x']);
  assert.equal(m.workouts[1].exercises[0].sets[0].weight, 105);
  assert.equal(exOf(m, 'bench').best.value, 105);
});

test('minutes, sessions count, exercises sorted by last performed desc', () => {
  const m = build([
    W(L(2026, 11, 25), [ex(PULL, [[null, 8]]), ex(BENCH, [[100, 5]])], { minutes: 45 }),
    W(L(2026, 12, 2), [ex(PULL, [[null, 9]])], { minutes: 50.4 })
  ]);
  assert.deepEqual(m.exercises.map(e => e.templateId), ['pullup', 'bench']);
  assert.equal(exOf(m, 'pullup').sessions, 2);
  assert.deepEqual(exOf(m, 'pullup').lastDate, L(2026, 12, 2));
  assert.equal(m.workouts[0].minutes, 50);
});

// ---------- pb flag ----------
test('pb flag marks the session that beat every earlier session', () => {
  const m = build([
    W(L(2026, 11, 10), [ex(BENCH, [[100, 5]])], { id: 'a' }),
    W(L(2026, 11, 17), [ex(BENCH, [[95, 5]])], { id: 'b' }),
    W(L(2026, 11, 24), [ex(BENCH, [[100, 5]])], { id: 'c' }), // ties, not a PB
    W(L(2026, 12, 1), [ex(BENCH, [[102.5, 3]])], { id: 'd' })
  ]);
  const pb = Object.fromEntries(m.workouts.map(w => [w.id, w.exercises[0].pb]));
  assert.deepEqual(pb, { a: false, b: false, c: false, d: true });
  assert.deepEqual(exOf(m, 'bench').best.date, L(2026, 12, 1));
  assert.deepEqual(exOf(m, 'bench').series.map(p => p.value), [100, 95, 100, 102.5]);
});

test('empty input yields an empty but well-formed model', () => {
  const m = M.build([], {}, { now: NOW });
  assert.deepEqual(m.workouts, []);
  assert.deepEqual(m.exercises, []);
});

// ---------- real-data edge cases ----------
test('(Assisted) exercises: assist weight ignored, bodyweight reps PB, zero volume', () => {
  const ASSIST = ['Pull Up (Assisted)', 'apull'];
  const m = build([
    W(L(2026, 11, 24), [ex(ASSIST, [[30, 8], [30, 10]])]),
    W(L(2026, 12, 1), [ex(ASSIST, [[20, 9], [40, 12]])])
  ]);
  const e = exOf(m, 'apull');
  assert.equal(M.isAssisted('Triceps Dip (Assisted)'), true);
  assert.equal(e.kind, 'bodyweight');
  assert.deepEqual([e.best.value, e.best.unit], [12, 'reps']);
  assert.equal(e.e1rm, null);
  assert.equal(e.bestSetVolume, null);
  assert.equal(e.perHand, false);
  assert.equal(m.workouts[0].volume, 0);
  assert.deepEqual(m.workouts[0].exercises[0].sets.map(s => s.weight), [null, null]);
  assert.equal(m.workouts[0].exercises[0].pb, true);
});

test('weight 0 sets on a weighted exercise count as bodyweight reps; kind stays weight', () => {
  const WD = ['Triceps Dip (Weighted)', 'wdip'];
  const m = build([W(L(2026, 12, 1), [ex(WD, [[0, 15], [10, 8], [0, 12]])])]);
  const e = exOf(m, 'wdip');
  assert.equal(e.kind, 'weight');
  assert.deepEqual([e.best.value, e.best.unit], [10, 'kg']);
  assert.equal(e.e1rm.value, Math.round(M.epley(10, 8) * 10) / 10);
  assert.equal(e.bestSetVolume.value, 80);
  assert.deepEqual(m.workouts[0].exercises[0].sets.map(s => s.weight), [null, 10, null]);
  assert.equal(m.workouts[0].volume, 80);
});

test('normal, dropset and failure sets all count; only warmup is excluded', () => {
  const m = build([W(L(2026, 12, 1), [ex(BENCH, [[40, 10, 'warmup'], [100, 5, 'normal'], [80, 8, 'dropset'], [90, 6, 'failure']])])]);
  const w = m.workouts[0];
  assert.deepEqual(w.exercises[0].sets.map(s => s.type), ['normal', 'dropset', 'failure']);
  assert.equal(w.sets, 3);
  assert.equal(w.volume, 500 + 640 + 540);
});
