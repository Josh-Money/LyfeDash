import { test } from 'node:test';
import assert from 'node:assert/strict';

import * as R from '../src/gainlings/rules.ts';
import * as S from '../src/gainlings/sprites.ts';
const X = await import('../supabase/functions/_shared/engine/xp.mjs');

test('sprite library matches the engine catalog (ids, slots, prices) and every type has all five forms', () => {
  assert.deepEqual(S.accessories.map(({ id, slot, price }) => ({ id, slot, price })), X.CATALOG);
  assert.deepEqual(S.types, X.GAINLINGS.map((g) => g.id));
  for (const t of S.types) for (const f of S.forms) assert.ok(S.hasForm(t, f), t + ' ' + f);
  assert.deepEqual([...new Set(X.CATALOG.map((c) => c.slot))].sort(), [...R.SLOTS].sort());
});

test('names and labels match the engine and the sprite library', () => {
  assert.deepEqual(R.GAINLINGS, X.GAINLINGS);
  for (const g of X.GAINLINGS) assert.equal(S.meta[g.id].name, g.name);
});

test('XP curve and forms follow the contract (L1 0, L2 3, L4 27, L7 108, L10 243, L12 363; forms start at 1, 4, 6, 9)', () => {
  for (const [L, xp] of [[1, 0], [2, 3], [4, 27], [7, 108], [10, 243], [12, 363]]) assert.equal(R.xpForLevel(L), xp);
  assert.deepEqual([1, 3, 4, 5, 6, 8, 9, 12].map(R.formForLevel), ['scrawny', 'scrawny', 'toned', 'toned', 'buff', 'buff', 'swole', 'swole']);
  assert.deepEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12].map(R.stripesFor), [0, 1, 2, 0, 1, 0, 1, 2, 0, 1, 2, 3]);
});

test('form and stripe helpers agree with the engine summary', () => {
  for (const xp of [0, 2.5, 3, 26.5, 27, 75, 108, 192, 242, 363, 431, 500]) {
    const g = X.summarize({ events: [{ key: 'k', kind: 'hit', gainlingId: 'arms', xp, gains: 0, at: '2026-12-01T10:00:00Z', workoutId: 'w' }], workouts: [], templates: {}, goalHistory: [], cosmetics: {}, tz: 'UTC', now: new Date('2026-12-02T10:00:00Z') }).gainlings.find((x) => x.id === 'arms');
    assert.equal(R.xpForLevel(g.level), g.xpForLevel);
    assert.equal(g.xpForNext, g.level < R.MAX_LEVEL ? R.xpForLevel(g.level + 1) : null);
    assert.equal(R.formForLevel(g.level), g.form, 'form at ' + xp);
    assert.equal(g.legend ? 0 : R.stripesFor(g.level), g.stripes, 'stripes at ' + xp);
  }
});

test('GROUP_OF matches the backend and gainlingsFor credits primary then secondaries once', async () => {
  const C = await import('../supabase/functions/_shared/engine/common.mjs');
  assert.deepEqual(R.GROUP_OF, C.GROUP_OF);
  assert.deepEqual(R.gainlingsFor({ primary_muscle_group: 'lats', secondary_muscle_groups: ['biceps', 'upper_back', 'obliques'] }), ['back', 'arms']);
  assert.deepEqual(R.gainlingsFor(undefined), []);
});
