// Renders sprite data through the real sprites.ts engine (faces, moods, accessories) into colour grids.
// usage: node --import tsx harness.mjs <sprites.ts> <data.json|-> <out.json>
import { readFileSync, writeFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import path from 'node:path';

const [src, dataFile, outFile] = process.argv.slice(2);
let code = readFileSync(src, 'utf8');
if (dataFile !== '-') {
  const data = readFileSync(dataFile, 'utf8');
  const a = code.indexOf('const SPRITES'), b = code.indexOf('const ICONS');
  code = code.slice(0, a) + `const SPRITES: Record<string, Record<string, Sprite>> = ${data};\n` + code.slice(b);
}
const tmp = path.resolve(path.dirname(outFile), `_sprites_${path.basename(outFile, '.json')}.ts`);
writeFileSync(tmp, code);
const S = await import(pathToFileURL(tmp).href);

function grab(opts) {
  let cells = null, scale = 1;
  const canvas = {
    width: 0, height: 0,
    getContext: () => ({
      set fillStyle(v) { this._f = v; }, get fillStyle() { return this._f; },
      clearRect() { cells = Array.from({ length: canvas.height }, () => Array(canvas.width).fill(null)); },
      fillRect(x, y) { cells[y][x] = this._f; },
      imageSmoothingEnabled: false,
    }),
  };
  S.render(canvas, { ...opts, scale });
  return cells;
}

const out = {};
for (const t of S.types) {
  out[t] = {};
  for (const f of S.forms) {
    out[t][f] = {
      happy: grab({ type: t, form: f }),
      tired: grab({ type: t, form: f, mood: 'tired' }),
      dressed: grab({ type: t, form: f, equipped: { head: 'snapback', neck: 'chain', hands: 'dumbbell', back: 'cape' } }),
    };
  }
}
writeFileSync(outFile, JSON.stringify(out));
console.log('wrote', outFile);
