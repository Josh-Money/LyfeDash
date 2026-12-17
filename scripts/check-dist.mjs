// Guards on the built page: placeholders filled, every module present, no raw data embedded,
// the only external hosts are the font CDNs, and no three.js / import map (the 3D figure was removed).
import { readFileSync, existsSync, statSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const html = readFileSync(fileURLToPath(new URL('../dist/index.html', import.meta.url)), 'utf8');
const problems = [];
const must = (ok, msg) => { if (!ok) problems.push(msg); };

must(!html.includes('/*CSS*/') && !html.includes('/*JS*/'), 'build left a /*CSS*/ or /*JS*/ placeholder');
for (const f of ['config.js', 'model.js', 'data.js', 'minion/sprites.js', 'minion/rules.js', 'minion/minion.js', 'cards/next.js', 'cards/changes.js', 'cards/pbs.js', 'cards/history.js', 'settings.js', 'spot.js', 'intro.js', 'main.js']) {
  must(html.includes(`/* ${f} */`), `module missing from bundle: ${f}`);
}
// The demo seed must parse and have every State key.
try {
  const seed = JSON.parse(readFileSync(fileURLToPath(new URL('../dist/seed.json', import.meta.url)), 'utf8'));
  for (const k of ['user', 'sync', 'gainlings', 'xpEvents', 'workouts', 'templates', 'routines', 'exerciseSettings', 'changes', 'prompts']) must(k in seed, `dist/seed.json is missing State key: ${k}`);
} catch (e) { must(false, 'dist/seed.json missing or invalid: ' + e.message); }
must(/<meta charset="utf-8">/i.test(html.slice(0, 1024)), 'page must declare <meta charset="utf-8"> in its first 1024 bytes (otherwise · × → render as mojibake)');
must((html.match(/<h1[\s>]/g) || []).length === 1, 'page must have exactly one <h1>');
must(!/<script[^>]+src=/i.test(html), 'external <script src> found; the page must be self-contained');
must(!/"exercise_template_id"\s*:\s*"[0-9A-F]{8}"/.test(html), 'raw Hevy workout data appears to be embedded in the page');

const hosts = new Set([...html.matchAll(/https?:\/\/([a-z0-9.-]+)/gi)].map((m) => m[1].toLowerCase()));
// fonts.cdnfonts.com serves the Alte Haas Grotesk stylesheet (and its font files).
const allowed = new Set(['fonts.googleapis.com', 'fonts.gstatic.com', 'fonts.cdnfonts.com', 'www.w3.org']);
if (process.env.LD_API_BASE) allowed.add(new URL(process.env.LD_API_BASE).host); // the live API is the one host the page may call
for (const h of hosts) must(allowed.has(h), `unexpected external host in page: ${h}`);

// The 3D figure was removed in the hybrid trial: no import map, no three.js, nothing from jsDelivr.
must(!/<script type="importmap">/i.test(html), 'unexpected import map: the page no longer loads three.js');

const kb = html.length / 1024;
// 350 KB since the hybrid trial: the muscle-minion pixel art (~60 KB) and its page/rules (~55 KB) ship inline; the 3D figure is gone.
must(kb < 350, `page is ${kb.toFixed(0)} KB; budget is 350 KB`);

if (problems.length) {
  console.error(problems.map((p) => '✗ ' + p).join('\n'));
  process.exit(1);
}
console.log(`dist/index.html OK (${kb.toFixed(1)} KB, hosts: ${[...hosts].join(', ') || 'none'})`);
