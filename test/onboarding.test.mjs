// Sign-up screens: the overload demo must match the real engine, and the growth scene the real levels.
import test from 'node:test';
import assert from 'node:assert/strict';
import { DEMO, DEMO_RANGE, GROWTH, rangesOf, repTop, setEnd } from '../src/components/onboarding.logic.ts';
import { formForLevel } from '../src/gainlings/rules.ts';
import { planExercise } from '../supabase/functions/_shared/engine/overload.mjs';

test('the overload demo shows what the engine really writes', () => {
  const template = { id: 'b', title: 'Bench Press (Barbell)', type: 'weight_reps', equipment: 'barbell' };
  DEMO.forEach((s, i) => {
    const sets = (reps) => reps.map((r, index) => ({ index, type: 'normal', weight_kg: s.kg, reps: r, rep_range: DEMO_RANGE }));
    const p = planExercise({
      routineExercise: { exercise_template_id: 'b', sets: sets(s.did) }, exerciseIndex: 0, template,
      sessions: [{ workoutId: 'w', start: '2026-12-01T10:00:00Z', sets: sets(s.did) }], workoutId: 'w',
    });
    assert.deepEqual(p.targets.map((t) => [t.weight_kg, t.reps]), s.next.map((r) => [s.nextKg, r]), 'session ' + (i + 1));
  });
});

test('the growth scene uses the level each form really starts at', () => {
  for (const g of GROWTH.slice(0, 4)) {
    assert.equal(formForLevel(g.level), g.form);
    if (g.level > 1) assert.notEqual(formForLevel(g.level - 1), g.form);
  }
});

test('setEnd pushes the other end instead of crossing it', () => {
  assert.deepEqual(setEnd({ start: 8, end: 12 }, 'end', 13), { start: 8, end: 13 });
  assert.deepEqual(setEnd({ start: 8, end: 12 }, 'start', 14), { start: 14, end: 14 });
  assert.deepEqual(setEnd({ start: 8, end: 12 }, 'end', 5), { start: 5, end: 5 });
});

test('the slider always reaches the range it opens with', () => {
  assert.equal(repTop({ start: 8, end: 12 }), 20);
  assert.equal(repTop({ start: 15, end: 25 }), 50);
});

test('rangesOf sends every row, edited or not', () => {
  const rows = [{ exerciseIndex: 0, start: 6, end: 10 }, { exerciseIndex: 2, start: 8, end: 12 }];
  assert.deepEqual(rangesOf(rows, { 2: { start: 5, end: 8 } }), { 0: { start: 6, end: 10 }, 2: { start: 5, end: 8 } });
});
