import { test } from 'node:test';
import assert from 'node:assert/strict';
import { liftsLines, squadLines, newestPb, compoundsLines } from '../src/cards/home.logic.ts';

const NOW = Date.parse('2026-12-19T12:00:00Z');
const daysAgo = (n) => new Date(NOW - n * 86400000).toISOString();

test('lifts door names the next routine and when it was last done', () => {
  assert.deepEqual(liftsLines({ title: 'Push', lastPerformed: daysAgo(3) }, NOW), { line: 'Push is next', sub: 'Last done 3 days ago' });
  assert.equal(liftsLines({ title: 'Pull', lastPerformed: daysAgo(1) }, NOW).sub, 'Last done yesterday');
  assert.equal(liftsLines({ title: 'Legs', lastPerformed: null }, NOW).sub, 'Not done yet');
  assert.equal(liftsLines(null, NOW).line, 'No routine is on yet');
});

test('squad door counts moods and names the longest-waiting Mite', () => {
  const r = squadLines([
    { name: 'Chesty', mood: 'tired', lastTrainedAt: daysAgo(1) },
    { name: 'Abby', mood: 'weak', lastTrainedAt: daysAgo(9) },
    { name: 'Guns', mood: 'weak', lastTrainedAt: daysAgo(8) },
    { name: 'Wingman', mood: 'ok', lastTrainedAt: daysAgo(4) },
  ], NOW);
  assert.equal(r.line, '1 recovering, 1 ready, 2 missing you');
  assert.equal(r.sub, 'Abby last trained 9 days ago');
  assert.equal(squadLines([{ name: 'Wingman', mood: 'ok', lastTrainedAt: daysAgo(2) }], NOW).sub, 'Everyone is in shape');
  assert.equal(squadLines([], NOW).line, 'Your Mites are waiting');
});

test('newest PB is the most recent best', () => {
  const a = { title: 'Bench', best: { value: 80, unit: 'kg', date: new Date(daysAgo(10)) } };
  const b = { title: 'RDL', best: { value: 85, unit: 'kg', date: new Date(daysAgo(2)) } };
  assert.equal(newestPb([a, b]).title, 'RDL');
  assert.equal(newestPb([]), null);
});

test('compoundsLines: invite when empty, weeks when running', () => {
  assert.equal(compoundsLines([]).line, 'Set up a training block');
  assert.deepEqual(compoundsLines([{ lift: 'bench', week: 2 }]), { line: 'Bench week 2', sub: 'Week 2 of 4' });
  assert.deepEqual(compoundsLines([{ lift: 'squat', week: 4 }, { lift: 'bench', week: 1 }]), { line: 'Squat week 4, Bench week 1', sub: 'Deload week' });
});
