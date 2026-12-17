import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
globalThis.window = globalThis.window || {};
const next = require('../src/cards/next.js');
const changes = require('../src/cards/changes.js');

const NOW = Date.UTC(2026, 11, 16);
const ago = n => new Date(NOW - n * 86400000).toISOString();
const rt = (id, enabled, lastPerformed, updated) => ({ id, enabled, lastPerformed, data: { updated_at: updated } });
const fmt = { kg: n => n + ' kg', perHand: n => n + ' kg/hand' };

test('next routine: least recently performed within 28 days', () => {
  const r = [rt('a', true, ago(2)), rt('b', true, ago(9)), rt('c', true, ago(40)), rt('d', false, ago(20))];
  assert.equal(next.nextRoutine(r, NOW).id, 'b');
});

test('next routine: none recent falls back to most recently updated enabled', () => {
  const r = [rt('a', true, ago(40), ago(30)), rt('b', true, null, ago(3)), rt('c', false, null, ago(1))];
  assert.equal(next.nextRoutine(r, NOW).id, 'b');
});

test('next routine: none enabled gives null', () => {
  assert.equal(next.nextRoutine([rt('a', false, ago(1))], NOW), null);
});

test('stall default: deload when offered, hold when deload is null or empty', () => {
  assert.equal(next.defaultChoice({ deload: [{ setIndex: 0, weight_kg: 90, reps: 5 }] }), 'deload');
  assert.equal(next.defaultChoice({ deload: null }), 'hold');
  assert.equal(next.defaultChoice({ deload: [] }), 'hold');
});

test('range validation: integers, 1 <= start <= end <= 50', () => {
  assert.ok(next.validRange('8', '12'));
  assert.ok(next.validRange(1, 50));
  for (const [s, e] of [[0, 5], [5, 4], [1, 51], [1.5, 8], ['', 8], ['a', 8]]) assert.equal(next.validRange(s, e), false, s + '-' + e);
});

test('dumbbell weights show per hand (combined / 2)', () => {
  const db = { equipment: 'dumbbell', title: 'Curl' };
  assert.equal(next.weightText(40, db, fmt), '20 kg/hand');
  assert.equal(next.weightText(40, { equipment: 'barbell', title: 'Bench' }, fmt), '40 kg');
  assert.ok(next.isDumbbell({ equipment: 'other', title: 'Press (Dumbbell)' }));
  const rg = { start: 10, end: 14 };
  assert.equal(next.setText({ weight_kg: 40, reps: 13, rep_range: rg }, db, fmt), '20 kg/hand × 13');
  assert.equal(next.rangeText({ weight_kg: 40, reps: 13, rep_range: rg }), '10–14');
  assert.equal(next.setText({ weight_kg: 59, reps: 13 }, null, fmt), '59 kg × 13');
  assert.equal(next.rangeText({ weight_kg: 59, reps: 13 }), '');
  assert.equal(next.setText({ weight_kg: null, reps: 13, rep_range: rg }, null, fmt), '13');
  assert.equal(next.setText({ weight_kg: null, reps: 10 }, null, fmt), '10 reps');
});

test('changes: undo rules and the 10-row cap', () => {
  assert.ok(changes.canUndo({ kind: 'target' }));
  assert.ok(changes.canUndo({ kind: 'deload' }));
  assert.equal(changes.canUndo({ kind: 'hold' }), false);
  assert.equal(changes.canUndo({ kind: 'undo' }), false);
  assert.equal(changes.canUndo({ kind: 'target', undone_at: ago(1) }), false);
  const list = Array.from({ length: 14 }, (_, i) => i);
  assert.equal(changes.visible(list, false).length, 10);
  assert.equal(changes.visible(list, true).length, 14);
});
