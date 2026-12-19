import { test } from 'node:test';
import assert from 'node:assert/strict';
import { inBell, promptTitle, prune, unseen } from '../src/cards/prompts.logic.ts';

const routines = [{ id: 'r1', title: 'Push' }];

test('prompt titles match the old cards', () => {
  assert.equal(promptTitle({ kind: 'stall', routine_id: 'r1', payload: { title: 'Squat', count: 3 } }, routines), 'Squat has stalled for 3 sessions');
  assert.equal(promptTitle({ kind: 'new_exercise', routine_id: 'r1', payload: { title: 'Fly' } }, routines), 'New in Push: Fly. Rep range?');
  assert.equal(promptTitle({ kind: 'new_exercise', routine_id: 'x', payload: { title: 'Fly' } }, routines), 'New in your routine: Fly. Rep range?');
  assert.equal(promptTitle({ kind: 'range_setup', routine_id: 'r1', payload: { title: 'Pull', rows: [{}] } }, routines), 'Set up Pull');
  assert.equal(promptTitle({ kind: 'range_setup', routine_id: 'r1', payload: { title: 'Pull', rows: [] } }, routines), 'Pull: Ranges already set');
});

test('only never-dismissed prompts pop up', () => {
  const open = [{ id: 'a' }, { id: 'b' }, { id: 'c' }];
  assert.deepEqual(unseen(open, ['b']), ['a', 'c']);
  assert.deepEqual(unseen(open, ['a', 'b', 'c']), []);
});

test('hidden prompts leave the bell; answered ones are forgotten', () => {
  const open = [{ id: 'a' }, { id: 'b' }];
  assert.deepEqual(inBell(open, ['a']).map((p) => p.id), ['b']);
  assert.deepEqual(prune(['a', 'gone'], open), ['a']);
});
