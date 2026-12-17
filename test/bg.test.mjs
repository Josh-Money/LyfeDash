import { test } from 'node:test';
import assert from 'node:assert/strict';

import { BG_OPTIONS, BG_DEFAULT, INK, parseBg } from '../src/lib/bg.ts';
import { artFor, CELL, PHONE, THUMB, TOP } from '../src/components/bgArt.ts';

test('option list: ten unique ids, basics are Ink in dark', () => {
  assert.equal(new Set(BG_OPTIONS.map((o) => o.id)).size, 10);
  assert.equal(BG_OPTIONS.filter((o) => o.world).length, 6);
  for (const o of BG_OPTIONS.filter((o) => !o.world)) assert.equal(o.dark, INK);
});

test('parseBg falls back to hills for unknown or missing values', () => {
  assert.equal(BG_DEFAULT, 'hills');
  assert.equal(parseBg('mint'), 'mint');
  for (const v of [null, undefined, '', 'space', 42]) assert.equal(parseBg(v), 'hills');
});

const SIZES = [[THUMB.cols * CELL, THUMB.rows * CELL], [375, 812], [768, 1024], [1280, 800], [1920, 1080]];

test('art: every option draws in both themes at every size, inside the grid, under the rect cap', () => {
  for (const [vw, vh] of SIZES) {
    const cols = Math.ceil(vw / CELL), rows = Math.ceil(vh / CELL);
    for (const o of BG_OPTIONS) for (const dark of [false, true]) {
      const { sky, rects } = artFor(o.id, dark, cols, rows);
      assert.ok(sky);
      assert.equal(rects.length > 0, o.world);
      for (const [x, y, w, h] of rects) assert.ok(x >= 0 && y >= 0 && x + w <= cols && y + h <= rows && w > 0 && h > 0);
      assert.ok(rects.length < 2500, `${o.id} ${dark} ${vw}x${vh}: ${rects.length}`);
    }
  }
  assert.equal(artFor('lilac', true).sky, INK);
});

test('art: deterministic and memoised; default grid is the phone grid', () => {
  const a = artFor('city', false, 160, 100), b = artFor('city', false, 160, 100);
  assert.equal(a, b);
  assert.deepEqual(a.rects, structuredClone(a.rects));
  assert.equal(artFor('hills', false).cols, PHONE.cols);
  assert.ok(artFor('hills', false, 160, 100).rects.length > artFor('hills', false).rects.length);
});

test('art: no decor in the 150px header band, at any size, in any world', () => {
  for (const [vw, vh] of SIZES) for (const o of BG_OPTIONS) for (const dark of [false, true]) {
    const { decor } = artFor(o.id, dark, Math.ceil(vw / CELL), Math.ceil(vh / CELL));
    for (const [, y] of decor) assert.ok(y >= TOP, `${o.id} ${dark} ${vw}x${vh}: decor at row ${y}`);
  }
  assert.ok(artFor('gym', true, 160, 100).decor.length > 0);
});
