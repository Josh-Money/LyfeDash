import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildBody, formDefaults, goalText, heavySets, setText } from '../src/cards/compounds.logic.ts';

const P = { reached: false, blocksNeeded: 2, weeksNeeded: 8, weeksLeft: 12, onTrack: true };

test('goalText covers none, reached, on track, behind', () => {
  assert.equal(goalText({ goalKg: null, goalDate: null, projection: P }), 'No goal set');
  assert.equal(goalText({ goalKg: 120, goalDate: '2027-03-01', projection: P }), 'Goal 120 kg by 1 Mar: on track');
  assert.equal(goalText({ goalKg: 120, goalDate: null, projection: { ...P, reached: true } }), 'Goal 120 kg: reached');
  assert.equal(goalText({ goalKg: 120, goalDate: '2027-03-01', projection: { ...P, onTrack: false, weeksNeeded: 14, weeksLeft: 10 } }), 'Goal 120 kg by 1 Mar: behind, ~14 weeks at this pace, 10 weeks left');
});

test('heavySets drops null sets; inline notes the rest is the routine', () => {
  const heavy = [null, { weight_kg: 100, reps: 5 }, null];
  assert.deepEqual(heavySets({ focus: 'inline', thisWeek: { heavy, light: null } }), { sets: ['100 kg × 5'], note: 'Other sets: your routine' });
  assert.equal(heavySets({ focus: 'slightly', thisWeek: { heavy: [{ weight_kg: 62.5, reps: 8 }], light: null } }).note, '');
  assert.equal(setText({ weight_kg: 62.5, reps: 8 }), '62.5 kg × 8');
});

const cands = [{ templateId: 'a', title: 'A', routineIds: ['r1', 'r2'], prefill: false, suggestedHeavyRoutineId: 'r1' }, { templateId: 'b', title: 'B', routineIds: ['r2'], prefill: true, suggestedHeavyRoutineId: 'r2' }];

test('formDefaults prefills the barbell candidate; no candidates is off', () => {
  assert.deepEqual(formDefaults(cands), { on: true, templateId: 'b', focus: 'slightly', heavyRoutineId: 'r2', goalKg: '', goalDate: '' });
  assert.equal(formDefaults([]).on, false);
  const cur = { templateId: 'a', focus: 'very', heavyRoutineId: 'r1', goalKg: 120, goalDate: '2027-03-01' };
  assert.equal(formDefaults(cands, cur).goalKg, '120');
});

test('buildBody validates the goal and date', () => {
  const f = formDefaults(cands);
  assert.deepEqual(buildBody(f, '2026-12-20'), { body: { templateId: 'b', focus: 'slightly', heavyRoutineId: 'r2' } });
  assert.deepEqual(buildBody({ ...f, goalKg: '0' }, '2026-12-20'), { error: 'Goal must be a positive weight' });
  assert.deepEqual(buildBody({ ...f, goalDate: '2026-12-20' }, '2026-12-20'), { error: 'Pick a date in the future' });
  assert.equal(buildBody({ ...f, goalKg: '110', goalDate: '2027-01-01' }, '2026-12-20').body.goalKg, 110);
  assert.deepEqual(buildBody({ ...f, templateId: '' }, 'x'), { error: 'Pick an exercise' });
});
