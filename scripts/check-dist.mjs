// Guards on the built page: placeholders filled, every module present, no raw data embedded,
// and the only external hosts are the font CDN (CONTRACT: no external scripts).
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const html = readFileSync(fileURLToPath(new URL('../dist/index.html', import.meta.url)), 'utf8');
const problems = [];
const must = (ok, msg) => { if (!ok) problems.push(msg); };

must(!html.includes('/*CSS*/') && !html.includes('/*JS*/'), 'build left a /*CSS*/ or /*JS*/ placeholder');
for (const f of ['model.js', 'data.js', 'main.js', 'cards/headline.js', 'cards/pbs.js', 'cards/goals.js', 'cards/muscles.js', 'cards/history.js']) {
  must(html.includes(`/* ${f} */`), `module missing from bundle: ${f}`);
}
must(/<meta charset="utf-8">/i.test(html.slice(0, 1024)), 'page must declare <meta charset="utf-8"> in its first 1024 bytes (otherwise · × → render as mojibake)');
must((html.match(/<h1[\s>]/g) || []).length === 1, 'page must have exactly one <h1>');
must(!/<script[^>]+src=/i.test(html), 'external <script src> found; the page must be self-contained');
must(!/"exercise_template_id"\s*:\s*"[0-9A-F]{8}"/.test(html), 'raw Hevy workout data appears to be embedded in the page');

const hosts = new Set([...html.matchAll(/https?:\/\/([a-z0-9.-]+)/gi)].map((m) => m[1].toLowerCase()));
const allowed = new Set(['fonts.googleapis.com', 'fonts.gstatic.com', 'www.w3.org']);
for (const h of hosts) must(allowed.has(h), `unexpected external host in page: ${h}`);

const kb = html.length / 1024;
must(kb < 250, `page is ${kb.toFixed(0)} KB; budget is 250 KB`);

if (problems.length) {
  console.error(problems.map((p) => '✗ ' + p).join('\n'));
  process.exit(1);
}
console.log(`dist/index.html OK (${kb.toFixed(1)} KB, hosts: ${[...hosts].join(', ') || 'none'})`);
