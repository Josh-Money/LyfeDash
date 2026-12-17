// Design-token guards on src/index.css: the light set (@theme) and the dark set (.dark) both exist
// and their text colours meet WCAG AA on the card and page surfaces.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const css = readFileSync(fileURLToPath(new URL('../src/index.css', import.meta.url)), 'utf8');
const block = (re) => { const m = re.exec(css); assert.ok(m, 'missing block ' + re); return m[1]; };
const light = block(/@theme\s*\{([^}]*)\}/);
const dark = block(/\.dark\s*\{([^}]*)\}/);
const token = (set, name) => {
  const m = new RegExp('--color-' + name + ':\\s*(#[0-9a-fA-F]{6})').exec(set);
  assert.ok(m, `--color-${name} not found as a 6-digit hex`);
  return m[1];
};
function lum(hex) {
  const c = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255)
    .map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
  return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
}
const contrast = (a, b) => { const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05); };

test('light and dark sets define the same surface and ink tokens', () => {
  for (const n of ['bg', 'card', 'ink', 'muted', 'line', 'dash', 'track']) { token(light, n); token(dark, n); }
});

test('light set matches the mockup values', () => {
  assert.equal(token(light, 'bg').toLowerCase(), '#fbfaf6');
  assert.equal(token(light, 'ink').toLowerCase(), '#14102b');
  assert.equal(token(light, 'lime').toLowerCase(), '#c9f364');
});

for (const [name, set] of [['light', light], ['dark', dark]]) {
  for (const ink of ['ink', 'muted']) {
    for (const surface of ['bg', 'card']) {
      test(`${name}: --color-${ink} on --color-${surface} meets 4.5:1`, () => {
        // dark inherits lime from @theme; only ink/muted/bg/card are redefined there
        const r = contrast(token(set, ink), token(set, surface));
        assert.ok(r >= 4.5, `${r.toFixed(2)}:1`);
      });
    }
  }
}

test('ink on lime (wins, primary button) meets 4.5:1', () => {
  assert.ok(contrast(token(light, 'ink'), token(light, 'lime')) >= 4.5);
});

test('no font-size literal below 13px in index.css', () => {
  const bad = [...css.matchAll(/font(?:-size)?:[^;}]*?\b(\d+(?:\.\d+)?)px/g)].filter((m) => parseFloat(m[1]) < 13);
  assert.deepEqual(bad.map((m) => m[0]), []);
});
