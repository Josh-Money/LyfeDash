import { test } from 'node:test';
import assert from 'node:assert/strict';

import { flameTier } from '../src/lib/streak.ts';

test('flameTier: grows and changes colour at the streak milestones', () => {
  const tiers = [0, 1, 3, 4, 7, 8, 11, 12, 19, 20, 50].map((n) => flameTier(n).tier);
  assert.deepEqual(tiers, [0, 1, 1, 2, 2, 3, 3, 4, 4, 5, 5]);
  assert.ok(flameTier(20).size > flameTier(4).size && flameTier(4).size > flameTier(1).size);
  assert.equal(flameTier(8).colors[1], '#7fdc3a'); // green
  assert.equal(flameTier(12).colors[1], '#3fb0ff'); // blue
  assert.equal(flameTier(20).colors[1], '#ff6ec7'); // pink
  assert.equal(flameTier(-2).tier, 0);
  assert.equal(flameTier(NaN).tier, 0);
});
