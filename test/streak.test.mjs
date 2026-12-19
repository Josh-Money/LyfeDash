import { test } from 'node:test';
import assert from 'node:assert/strict';

import { flameTier, FLAME_NAME } from '../src/lib/streak.ts';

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

import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { StreakFlame } from '../src/components/StreakFlame.tsx';

const html = (n) => renderToStaticMarkup(createElement(StreakFlame, { streak: n }));

test('StreakFlame: tier class, size and colours follow the streak', () => {
  for (const [n, tier] of [[0, 0], [2, 1], [5, 2], [9, 3], [15, 4], [25, 5]]) {
    const out = html(n), t = flameTier(n);
    assert.match(out, new RegExp(`class="flame flame-${tier}"`), `streak ${n}`);
    assert.match(out, new RegExp(`height="${t.size}"`));
    for (const c of t.colors) assert.ok(out.includes(`fill="${c}"`), `streak ${n} uses ${c}`);
  }
});

test('StreakFlame: sparks only at 20+ weeks; hidden from screen readers', () => {
  assert.ok(!html(19).includes('flame-sparks'));
  assert.ok(html(20).includes('flame-sparks'));
  assert.match(html(3), /aria-hidden="true"/);
});

test('FLAME_NAME: pink (20+ weeks) is Max', () => {
  assert.deepEqual([0, 2, 5, 9, 15, 20].map((n) => FLAME_NAME[flameTier(n).tier]), ['Out', 'Small', 'Growing', 'Green', 'Blue', 'Max']);
});
