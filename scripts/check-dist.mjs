// Guards on the built site (dist/): charset, seed shape, no raw Hevy data, only allowed external hosts, size budget.
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

const dist = fileURLToPath(new URL('../dist/', import.meta.url));
const problems = [];
const must = (ok, msg) => { if (!ok) problems.push(msg); };

const all = [];
(function walk(d) { for (const n of readdirSync(d)) { const p = join(d, n); statSync(p).isDirectory() ? walk(p) : all.push(p); } })(dist);
const rel = (p) => relative(dist, p).replace(/\\/g, '/');
const text = all.filter((p) => /\.(html|js|css|json|svg)$/.test(p));

let html = '';
try { html = readFileSync(join(dist, 'index.html'), 'utf8'); } catch { must(false, 'dist/index.html missing'); }
must(/<meta charset="utf-8">/i.test(html.slice(0, 1024)), 'index.html must declare <meta charset="utf-8"> in its first 1024 bytes (otherwise · × → render as mojibake)');
must(/<script[^>]+type="module"[^>]+src="[^"]+"/i.test(html), 'index.html must load the app bundle');

// The demo seed must parse and have every State key.
try {
  const seed = JSON.parse(readFileSync(join(dist, 'seed.json'), 'utf8'));
  for (const k of ['user', 'sync', 'gainlings', 'xpEvents', 'workouts', 'templates', 'routines', 'exerciseSettings', 'changes', 'prompts']) must(k in seed, `dist/seed.json is missing State key: ${k}`);
} catch (e) { must(false, 'dist/seed.json missing or invalid: ' + e.message); }

// No raw Hevy workout data in anything but the (synthetic) seed.
for (const p of text) {
  if (rel(p) === 'seed.json') continue;
  must(!/"exercise_template_id"\s*:\s*"[0-9A-F]{8}"/.test(readFileSync(p, 'utf8')), `raw Hevy workout data appears to be embedded in ${rel(p)}`);
}

// Hosts: the font CDN (and the live API when LD_API_BASE is set) are the only places the site may call; the rest are URLs in library comments. hevy.com is the Lifts page's link out to Hevy (a link the user taps, never fetched).
const allowed = new Set(['fonts.googleapis.com', 'fonts.gstatic.com', 'www.w3.org', 'reactjs.org', 'react.dev', 'tailwindcss.com', 'developers.hevy.com', 'hevy.com']);
// developers.hevy.com: Hevy's official "Works with Hevy" badges, loaded as images.
if (process.env.LD_API_BASE) allowed.add(new URL(process.env.LD_API_BASE).host);
const hosts = new Set();
for (const p of text) for (const m of readFileSync(p, 'utf8').matchAll(/https?:\/\/([a-z0-9.-]+)/gi)) hosts.add(m[1].toLowerCase());
for (const h of hosts) must(allowed.has(h), `unexpected external host in dist: ${h}`);

// Size budget: total JS + CSS under 525 KB raw (React and ReactDOM are ~190 KB of it; ~135 KB gzipped today).
// 450 -> 475 with the goal/evolution pop-ups and XP explainer (+~10 KB raw, ~3 KB gzipped).
// 475 -> 485 with the side menu and Home's three doors (+~10 KB raw).
// 485 -> 500 with the Compounds page and setup form (+~11 KB raw).
// 500 -> 510 with page titles + icons and the Compounds door on Home (+~4 KB raw).
// 510 -> 525 with the full-screen animated sign-up (+~12 KB raw).
const assets = all.filter((p) => /\.(js|css)$/.test(p));
const kb = assets.reduce((n, p) => n + statSync(p).size, 0) / 1024;
must(kb < 525, `JS + CSS is ${kb.toFixed(0)} KB; budget is 525 KB`);

if (problems.length) {
  console.error(problems.map((p) => '✗ ' + p).join('\n'));
  process.exit(1);
}
console.log(`dist OK (${all.length} files, JS+CSS ${kb.toFixed(1)} KB, hosts: ${[...hosts].join(', ') || 'none'})`);
