import { test } from 'node:test';
import assert from 'node:assert/strict';

import * as L from '../src/cards/logged.logic.ts';

const w = (id, start_time) => ({ id, start_time });
const ev = (kind, gainlingId, xp, gains, at, workoutId = null, key) => ({ kind, gainlingId, xp, gains, at, workoutId, key });

test('unseen: only workouts after the seen time, newest first', () => {
  const ws = [w('a', '2026-12-01T10:00:00Z'), w('c', '2026-12-05T10:00:00Z'), w('b', '2026-12-03T10:00:00Z')];
  assert.deepEqual(L.unseen(ws, '2026-12-01T10:00:00Z').map(x => x.id), ['c', 'b']);
  assert.deepEqual(L.unseen(ws, '2026-12-05T10:00:00Z'), []);
});

const A = w('a', '2026-12-01T10:00:00Z'), B = w('b', '2026-12-03T10:00:00Z');
const events = [
  ev('hit', 'chest', 10, 0, A.start_time, 'a'),
  ev('workout', null, 0, 5, A.start_time, 'a'),
  ev('hit', 'chest', 4, 0, B.start_time, 'b'),
  ev('pb', 'chest', 6, 10, B.start_time, 'b', 'pb:b:tmpl1'),
  ev('hit', 'back', 3, 0, B.start_time, 'b'),
  ev('workout', null, 0, 5, B.start_time, 'b'),
  ev('goal', 'chest', 5, 0, B.start_time),
  ev('goal', null, 0, 20, B.start_time),
  ev('goal', null, 0, 20, '2026-12-09T00:00:00Z'),
];

test('eventsOf and gainsOf: workout, pb and goal events', () => {
  assert.equal(L.eventsOf(B, events).length, 6);
  assert.equal(L.gainsOf(L.eventsOf(B, events)), 35);
});

test('perGainling: delta, before, level-up and PB lift', () => {
  const rows = L.perGainling(B, events, (id) => (id === 'chest' ? 2 : 1));
  const chest = rows.find(r => r.id === 'chest');
  assert.deepEqual([chest.delta, chest.before, chest.after], [15, 10, 25]);
  assert.deepEqual([chest.from, chest.to, chest.pb], [2, 2, 'tmpl1']); // capped at the current level 2
  const back = rows.find(r => r.id === 'back');
  assert.deepEqual([back.delta, back.before, back.from, back.to, back.pb], [3, 0, 1, 1, null]);
});

test('perGainling: crossing a threshold is a level-up', () => {
  const evs = [ev('hit', 'legs', 2, 0, A.start_time, 'a'), ev('hit', 'legs', 2, 0, B.start_time, 'b')];
  const [r] = L.perGainling(B, evs, () => 2); // level 2 starts at 3 XP
  assert.deepEqual([r.from, r.to], [1, 2]);
});

test('changesOf: this workout, not holds, undos or undone', () => {
  const c = (id, workout_id, kind, undone_at = null) => ({ id, workout_id, kind, undone_at });
  assert.deepEqual(L.changesOf(B, [c(1, 'b', 'progress'), c(2, 'b', 'hold'), c(3, 'a', 'progress'), c(4, 'b', 'undo'), c(5, 'b', 'progress', 'x')]).map(x => x.id), [1]);
});
