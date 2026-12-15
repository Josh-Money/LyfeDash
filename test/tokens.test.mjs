// Design-token guards from the Impeccable audit: text tokens meet WCAG AA on every surface,
// and no stylesheet drops text below the 13px meta floor.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';

const src = fileURLToPath(new URL('../src/', import.meta.url));
const tokens = readFileSync(join(src, 'tokens.css'), 'utf8');
const css = ['tokens.css', 'shell.css', 'spot.css', ...readdirSync(join(src, 'cards')).filter((f) => f.endsWith('.css')).map((f) => 'cards/' + f), 'hero/hero.css']
  .filter((f) => existsSync(join(src, f)))
  .map((f) => [f, readFileSync(join(src, f), 'utf8')]);

function token(name) {
  const m = new RegExp('--' + name + ':\\s*(#[0-9a-fA-F]{6})').exec(tokens);
  assert.ok(m, `token --${name} not found as a 6-digit hex`);
  return m[1];
}
function lum(hex) {
  const c = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255)
    .map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
  return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
}
function contrast(a, b) {
  const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p);
  return (x + 0.05) / (y + 0.05);
}

// Text-bearing tokens: the three inks, the accents used as text (aqua links/selected states, purple-ink muscle
// labels on the PB card, lime wins) and the warning colour.
for (const ink of ['ink', 'ink-2', 'ink-3', 'aqua', 'purple-ink', 'lime', 'warn']) {
  for (const surface of ['bg', 'panel', 'panel-2']) {
    test(`--${ink} on --${surface} meets 4.5:1`, () => {
      const r = contrast(token(ink), token(surface));
      assert.ok(r >= 4.5, `--${ink} on --${surface} is ${r.toFixed(2)}:1`);
    });
  }
}

test('dark text on lime (PB badges, star) meets 4.5:1', () => {
  assert.ok(contrast(token('bg'), token('lime')) >= 4.5);
  assert.ok(contrast(token('star-ink'), token('lime')) >= 4.5);
});

test('dark text on aquamarine (primary buttons, selected segments) meets 4.5:1', () => {
  assert.ok(contrast(token('on-accent'), token('aqua')) >= 4.5);
});

test('the glass ground stays near-black green and the glow tokens are the approved pastels', () => {
  assert.equal(token('bg').toLowerCase(), '#070a09');
  assert.equal(token('glow-core').toUpperCase(), '#A9C8EC');
  assert.equal(token('glow-mid').toUpperCase(), '#9CB59A');
});

test('per-pane accents are exposed as r,g,b triplets for the spotlight', () => {
  for (const n of ['aqua-rgb', 'purple-rgb', 'lime-rgb']) {
    assert.match(tokens, new RegExp('--' + n + ':\\s*\\d{1,3},\\d{1,3},\\d{1,3}[;}]'), `--${n} missing or not r,g,b`);
  }
});

test('no literal font size below 13px in any stylesheet', () => {
  const bad = [];
  for (const [f, text] of css) {
    for (const m of text.matchAll(/font(?:-size)?:[^;}]*?\b(\d+(?:\.\d+)?)px/g)) {
      if (parseFloat(m[1]) < 13) bad.push(`${f}: ${m[0]}`);
    }
  }
  assert.deepEqual(bad, []);
});

test('no hard-coded colours in card scripts (use tokens)', () => {
  const dir = join(src, 'cards');
  const bad = readdirSync(dir).filter((f) => f.endsWith('.js'))
    .flatMap((f) => [...readFileSync(join(dir, f), 'utf8').matchAll(/['"]#[0-9a-fA-F]{3,8}['"]/g)].map((m) => `${f}: ${m[0]}`));
  assert.deepEqual(bad, []);
});
