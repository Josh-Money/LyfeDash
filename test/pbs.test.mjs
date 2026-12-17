import { test } from 'node:test';
import assert from 'node:assert/strict';

import * as pbs from '../src/cards/pbs.logic.ts';

const NOW = new Date(2026, 11, 4, 18);
const day = n => new Date(NOW.getTime() - n * 86400000);
const exStat = (id, lastAgo, sessions = 1) => ({ templateId: id, title: id, best: { value: 1, unit: 'kg', date: day(lastAgo) }, lastDate: day(lastAgo), sessions });
// one workout per entry: [daysAgo, [templateIds]]
const model = (exercises, ws) => ({ now: NOW, exercises, workouts: ws.map(([ago, ids], i) => ({ id: 'w' + i, start: day(ago), exercises: ids.map(templateId => ({ templateId })) })) });
const ids = m => pbs.pick(m).map(e => e.templateId);

test('exposes pick', () => { assert.equal(typeof pbs.pick, 'function'); });

test('qualifying exercises rank by window sessions', () => {
  const ex = ['a', 'b', 'c', 'd'].map((id, i) => exStat(id, i + 1, 9));
  const ws = [];
  for (let i = 0; i < 5; i++) ws.push([i + 1, ['b']]);
  for (let i = 0; i < 3; i++) ws.push([i + 1, ['a']]);
  for (let i = 0; i < 4; i++) ws.push([i + 1, ['c']]);
  for (let i = 0; i < 2; i++) ws.push([i + 1, ['d']]); // 2 sessions: does not qualify
  assert.deepEqual(ids(model(ex, ws)), ['b', 'c', 'a']);
});

test('ties go to the most recent', () => {
  const ex = [exStat('old', 10), exStat('new', 1), exStat('mid', 5)];
  const ws = [];
  for (const id of ['old', 'new', 'mid']) for (let i = 0; i < 3; i++) ws.push([i + 1, [id]]);
  assert.deepEqual(ids(model(ex, ws)), ['new', 'mid', 'old']);
});

test('sessions older than 12 weeks do not count', () => {
  const ex = ['a', 'b', 'c', 'd'].map((id, i) => exStat(id, i + 1));
  const ws = [];
  for (const id of ['a', 'b', 'c']) for (let i = 0; i < 3; i++) ws.push([i + 1, [id]]);
  for (let i = 0; i < 3; i++) ws.push([84 + 10 + i, ['d']]); // all outside window
  assert.deepEqual(ids(model(ex, ws)).sort(), ['a', 'b', 'c']);
});

test('fewer than 3 qualifiers falls back to most recent, up to 6', () => {
  const ex = ['a', 'b', 'c', 'd', 'e', 'f', 'g'].map((id, i) => exStat(id, (i + 1) * 3));
  const ws = [];
  for (let i = 0; i < 3; i++) ws.push([i + 1, ['g']]);
  for (let i = 0; i < 3; i++) ws.push([i + 1, ['f']]); // only 2 qualify
  assert.deepEqual(ids(model(ex, ws)), ['a', 'b', 'c', 'd', 'e', 'f']);
});

test('caps at 6 when many qualify', () => {
  const names = ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h'];
  const ex = names.map((id, i) => exStat(id, i + 1));
  const ws = [];
  names.forEach(id => { for (let i = 0; i < 3; i++) ws.push([i + 1, [id]]); });
  assert.deepEqual(ids(model(ex, ws)), ['a', 'b', 'c', 'd', 'e', 'f']);
});

test('empty model gives no picks', () => { assert.deepEqual(ids(model([], [])), []); });

test('PB page: up to 4 per Gainling, picks win, a fifth pick is refused', () => {
  const L = ['a', 'b', 'c', 'd', 'e'].map((templateId) => ({ templateId }));
  const ids2 = (xs) => xs.map((e) => e.templateId);
  assert.deepEqual(ids2(pbs.shown(L, undefined)), ['a', 'b', 'c', 'd']);
  assert.deepEqual(ids2(pbs.shown(L, ['e', 'b'])), ['b', 'e']);
  assert.deepEqual(ids2(pbs.shown(L, ['gone'])), ['a', 'b', 'c', 'd']);
  assert.deepEqual(ids2(pbs.shown(L, [])), ['a', 'b', 'c', 'd']);
  let p = {};
  p = pbs.toggle(p, 'chest', 'a', p.chest || []);
  p = pbs.toggle(p, 'chest', 'b', p.chest);
  p = pbs.toggle(p, 'chest', 'c', p.chest);
  p = pbs.toggle(p, 'chest', 'd', p.chest);
  const same = pbs.toggle(p, 'chest', 'e', p.chest);
  assert.equal(same, p);
  assert.deepEqual(pbs.toggle(p, 'chest', 'b', p.chest).chest, ['a', 'c', 'd']);
});

test('PB page: heaviest first, rep-only lifts last', () => {
  const L = [{ id: 'pull', best: { value: 12, unit: 'reps' } }, { id: 'curl', best: { value: 14, unit: 'kg' } }, { id: 'squat', best: { value: 100, unit: 'kg' } }, { id: 'dip', best: { value: 20, unit: 'reps' } }];
  assert.deepEqual(pbs.byWeight(L).map((e) => e.id), ['squat', 'curl', 'dip', 'pull']);
});
