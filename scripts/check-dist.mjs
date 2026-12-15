// Guards on the built page: placeholders filled, every module present, no raw data embedded,
// the only external hosts are the font CDNs and jsDelivr for three.js (via the import map, pinned to one
// exact version), and the hero figure ships next to the page within budget.
import { readFileSync, existsSync, statSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const html = readFileSync(fileURLToPath(new URL('../dist/index.html', import.meta.url)), 'utf8');
const problems = [];
const must = (ok, msg) => { if (!ok) problems.push(msg); };

must(!html.includes('/*CSS*/') && !html.includes('/*JS*/'), 'build left a /*CSS*/ or /*JS*/ placeholder');
for (const f of ['model.js', 'glow.js', 'data.js', 'spot.js', 'intro.js', 'minion/minion.js', 'main.js', 'hero/hero.js', 'cards/headline.js', 'cards/pbs.js', 'cards/goals.js', 'cards/muscles.js', 'cards/history.js']) {
  must(html.includes(`/* ${f} */`), `module missing from bundle: ${f}`);
}
must(/<meta charset="utf-8">/i.test(html.slice(0, 1024)), 'page must declare <meta charset="utf-8"> in its first 1024 bytes (otherwise · × → render as mojibake)');
must((html.match(/<h1[\s>]/g) || []).length === 1, 'page must have exactly one <h1>');
must(!/<script[^>]+src=/i.test(html), 'external <script src> found; the page must be self-contained');
must(!/"exercise_template_id"\s*:\s*"[0-9A-F]{8}"/.test(html), 'raw Hevy workout data appears to be embedded in the page');

const hosts = new Set([...html.matchAll(/https?:\/\/([a-z0-9.-]+)/gi)].map((m) => m[1].toLowerCase()));
// fonts.cdnfonts.com serves the Alte Haas Grotesk stylesheet (and its font files).
const allowed = new Set(['fonts.googleapis.com', 'fonts.gstatic.com', 'fonts.cdnfonts.com', 'www.w3.org', 'cdn.jsdelivr.net']);
for (const h of hosts) must(allowed.has(h), `unexpected external host in page: ${h}`);

// three.js: one inline import map, before any other script, pinning three@0.187.0 exactly.
const THREE = 'https://cdn.jsdelivr.net/npm/three@0.187.0/';
const maps = [...html.matchAll(/<script type="importmap">([\s\S]*?)<\/script>/gi)];
must(maps.length === 1, `expected exactly 1 inline import map, found ${maps.length}`);
if (maps.length === 1) {
  must(html.indexOf('<script') === maps[0].index, 'the import map must come before every other <script>');
  let im = null;
  try { im = JSON.parse(maps[0][1]).imports; } catch (e) { problems.push('import map is not valid JSON: ' + e.message); }
  if (im) {
    must(im.three === THREE + 'build/three.module.js', `import map "three" must be ${THREE}build/three.module.js, got ${im.three}`);
    must(im['three/addons/'] === THREE + 'examples/jsm/', `import map "three/addons/" must be ${THREE}examples/jsm/, got ${im['three/addons/']}`);
  }
}
for (const m of html.matchAll(/cdn\.jsdelivr\.net\/npm\/([^/"'\s]+)/g)) {
  must(m[1] === 'three@0.187.0', `jsDelivr reference must be three@0.187.0 exactly, found ${m[1]}`);
}

for (const [name, budget] of [['hero', 330], ['props', 120]]) {
  const asset = fileURLToPath(new URL(`../assets/${name}.glb`, import.meta.url));
  const shipped = fileURLToPath(new URL(`../dist/${name}.json`, import.meta.url));
  if (!existsSync(asset)) continue;
  const gkb = statSync(asset).size / 1024;
  must(gkb < budget, `assets/${name}.glb is ${gkb.toFixed(0)} KB; budget is ${budget} KB`);
  must(existsSync(shipped), `assets/${name}.glb exists but the build did not write dist/${name}.json`);
  if (existsSync(shipped)) {
    const w = JSON.parse(readFileSync(shipped, 'utf8'));
    must(w.format === 'glb-base64' && Buffer.from(w.glb, 'base64').equals(readFileSync(asset)), `dist/${name}.json does not hold assets/${name}.glb byte for byte`);
  }
}

const kb = html.length / 1024;
// 400 KB since the hybrid trial: the muscle-minion pixel art (~60 KB) and its page/rules (~55 KB) ship inline.
must(kb < 400, `page is ${kb.toFixed(0)} KB; budget is 400 KB`);

if (problems.length) {
  console.error(problems.map((p) => '✗ ' + p).join('\n'));
  process.exit(1);
}
console.log(`dist/index.html OK (${kb.toFixed(1)} KB, hosts: ${[...hosts].join(', ') || 'none'})`);
