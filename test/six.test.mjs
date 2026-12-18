import { test } from 'node:test';
import assert from 'node:assert/strict';
import { routinesFor } from '../src/cards/six.logic.ts';

const T = { sq: { primary_muscle_group: 'quadriceps' }, rdl: { primary_muscle_group: 'hamstrings' }, bp: { primary_muscle_group: 'chest' }, ab: { primary_muscle_group: 'abdominals' } };
const r = (id, ids, last = null) => ({ id, title: id, lastPerformed: last, data: { exercises: ids.map((t) => ({ exercise_template_id: t, title: t, sets: [] })) } });

test('a routine counts when at least half its exercises hit the muscle group', () => {
  const list = [r('legs', ['sq', 'rdl', 'ab']), r('push', ['bp', 'bp', 'sq']), r('half', ['sq', 'bp'])];
  assert.deepEqual(routinesFor('legs', list, T).map((x) => x.id), ['legs', 'half']);
});

test('ties go to the most recently performed routine', () => {
  const list = [r('old', ['sq'], '2026-01-01T00:00:00Z'), r('new', ['rdl'], '2026-12-01T00:00:00Z')];
  assert.deepEqual(routinesFor('legs', list, T).map((x) => x.id), ['new', 'old']);
});

test('no routines, empty routines and unknown templates give nothing', () => {
  assert.deepEqual(routinesFor('legs', undefined, T), []);
  assert.deepEqual(routinesFor('legs', [r('empty', [])], T), []);
  assert.deepEqual(routinesFor('legs', [r('x', ['zz'])], T), []);
});

test("the Gains popup's amounts match the backend's Gains rules", async () => {
  const { readFileSync } = await import('node:fs');
  const xp = readFileSync(new URL('../supabase/functions/_shared/engine/xp.mjs', import.meta.url), 'utf8');
  const header = readFileSync(new URL('../src/components/Header.tsx', import.meta.url), 'utf8');
  const val = (name) => Number(new RegExp(name + '\\s*=\\s*(\\d+)').exec(xp)[1]);
  const shown = Object.fromEntries([...header.matchAll(/\['([^']+)', (\d+)\]/g)].map((m) => [m[1], Number(m[2])]));
  assert.deepEqual(shown, { 'Log a session': val('WORKOUT_GAINS'), 'Set a PB': val('PB_GAINS'), 'Hit your weekly goal': val('GOAL_GAINS') });
});
