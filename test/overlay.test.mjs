// Pure logic of the new-workout overlay: which workout auto-plays, header and set formatting.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const ov = require('../src/overlay/overlay.js');

const NOW = new Date(2026, 11, 4, 12, 0);
const day = (n) => new Date(+NOW - n * 864e5);
const W = (id, daysAgo) => ({ id, title: 'Pull A', start: day(daysAgo), minutes: 45, exercises: [] });

test('nothing auto-plays until seen has loaded', () => {
  assert.equal(ov.pick([W('a', 1)], null, NOW), null);
  assert.equal(ov.pick([W('a', 1)], undefined, NOW), null);
});

test('newest unseen within 14 days plays; the rest count as +N', () => {
  const ws = [W('old', 20), W('b', 3), W('a', 1), W('c', 5)];
  assert.deepEqual(ov.pick(ws, [], NOW), { id: 'a', unseen: ['a', 'b', 'c'], more: 2 });
  assert.deepEqual(ov.pick(ws, ['a'], NOW), { id: 'b', unseen: ['b', 'c'], more: 1 });
  assert.equal(ov.pick([W('old', 15)], [], NOW), null);
  assert.equal(ov.pick(ws, ['a', 'b', 'c'], NOW), null);
});

test('workouts handled this page load are not picked again', () => {
  const ws = [W('a', 1), W('b', 2)];
  assert.equal(ov.pick(ws, [], NOW, { a: true, b: true }), null);
  assert.equal(ov.pick(ws, [], NOW, { a: true }).id, 'b');
});

const fmt = {
  kg: (n) => n + ' kg', perHand: (n) => n + ' kg/hand', int: String, min: (n) => n + ' min',
  date: () => 'Tue 1 Dec',
};

test('header reads TITLE · date · minutes', () => {
  assert.equal(ov.header({ title: 'Pull A', start: NOW, minutes: 45 }, fmt), 'PULL A · Tue 1 Dec · 45 min');
});

test('sets: per hand for dumbbells, reps only for bodyweight', () => {
  assert.equal(ov.setText({ weight: 40, reps: 12 }, true, fmt), '12 × 40 kg/hand');
  assert.equal(ov.setText({ weight: 82.5, reps: 5 }, false, fmt), '5 × 82.5 kg');
  assert.equal(ov.setText({ weight: null, reps: 10 }, false, fmt), '10 reps');
  assert.equal(ov.setText({ weight: 0, reps: 1 }, false, fmt), '1 rep');
});

test('PB value is the session top set in the PB unit', () => {
  const ex = { sets: [{ weight: 30, reps: 10 }, { weight: 32, reps: 8 }] };
  assert.equal(ov.pbValue(ex, { kind: 'weight', perHand: true, best: { value: 34 } }, fmt), '32 kg/hand');
  const bw = { sets: [{ weight: null, reps: 10 }, { weight: null, reps: 12 }] };
  assert.equal(ov.pbValue(bw, { kind: 'bodyweight', perHand: false }, fmt), '12 reps');
});

test('goal labels', () => {
  const stats = { T1: { title: 'Bench Press (Barbell)', perHand: false } };
  assert.equal(ov.goalLabel({ goal: { kind: 'lift', templateId: 'T1', target: 100 } }, stats), 'Bench Press (Barbell) · 100 kg');
  assert.equal(ov.goalLabel({ goal: { kind: 'sessionsPerWeek', target: 4 } }, stats), '4 sessions a week');
  assert.equal(ov.goalLabel({ goal: { kind: 'reps', label: '15 pull-ups', target: 15 } }, stats), '15 pull-ups');
});
