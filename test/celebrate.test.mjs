import { test } from 'node:test';
import assert from 'node:assert/strict';

import * as C from '../src/cards/celebrate.logic.ts';

const goal = (week, gainlingId = null) => ({ kind: 'goal', gainlingId, xp: gainlingId ? 3 : 0, gains: gainlingId ? 0 : 15, at: week, key: gainlingId ? `goal:${week}:${gainlingId}` : `goal:${week}` });
const g = (id, level, form = 'scrawny', legend = false, stripes = 0) => ({ id, level, form, legend, stripes });

test('latestGoalWeek: newest bare goal:<week> event only', () => {
  assert.equal(C.latestGoalWeek([goal('2026-12-07'), goal('2026-12-14'), goal('2026-12-21', 'chest')]), '2026-12-14');
  assert.equal(C.latestGoalWeek([]), null);
});

test('buildQueue: goal only when newer than the seen week', () => {
  const ev = [goal('2026-12-14')];
  assert.deepEqual(C.buildQueue(ev, [], '2026-12-07', {}), [{ kind: 'goal', week: '2026-12-14' }]);
  assert.deepEqual(C.buildQueue(ev, [], '2026-12-14', {}), []);
});

test('buildQueue: every unseen goal week gets its own pop-up, oldest first', () => {
  const ev = [goal('2026-12-14'), goal('2026-11-30'), goal('2026-12-07'), goal('2026-12-07', 'chest')];
  assert.deepEqual(C.buildQueue(ev, [], '2026-11-30', {}).map((i) => i.week), ['2026-12-07', '2026-12-14']);
});

test('buildQueue: evolutions only (plain level-ups live in the Logged pop-up), order, and no change', () => {
  const prev = C.snapOf([g('chest', 3), g('back', 4, 'toned'), g('legs', 2), g('core', 11, 'swole', false, 0)]);
  const now = [g('chest', 4, 'toned'), g('back', 5, 'toned'), g('legs', 2), g('core', 12, 'swole', true, 1), g('arms', 9, 'swole')];
  const q = C.buildQueue([goal('2026-12-14')], now, '', prev);
  assert.deepEqual(q.map((i) => i.kind), ['goal', 'evo', 'evo']); // back only levelled, legs unchanged, arms unknown
  assert.equal(C.formName(q[2].to), 'Legend');
  assert.equal(C.formName(q[1].to), 'Toned');
  assert.deepEqual(C.buildQueue([], now, '', C.snapOf(now)), []);
});

test('buildQueue: a drop (delete revert) is not celebrated', () => {
  assert.deepEqual(C.buildQueue([], [g('chest', 3)], '', C.snapOf([g('chest', 5, 'toned')])), []);
});

test('sessionsIn: counts the goal week itself, not the current week', () => {
  const ws = [{ start_time: '2026-12-14T09:00:00Z' }, { start_time: '2026-12-16T09:00:00Z' }, { start_time: '2026-12-20T22:30:00Z' }, { start_time: '2026-12-21T09:00:00Z' }];
  assert.equal(C.sessionsIn(ws, '2026-12-14', 'UTC'), 3);
  assert.equal(C.sessionsIn(ws, '2026-12-21', 'UTC'), 1);
  // Sunday 22:30Z is already Monday in Sydney
  assert.equal(C.sessionsIn(ws, '2026-12-21', 'Australia/Sydney'), 2);
  assert.equal(C.weekOf('2026-12-06T23:59:00Z', 'UTC'), '2026-11-30');
});
