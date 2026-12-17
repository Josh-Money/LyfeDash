// Type-checks the app (tsc --noEmit), then parses every plain .mjs/.js script and test with `node --check`.
import { readdirSync, statSync, existsSync } from 'node:fs';
import { join, relative } from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url));
const files = [];

function walk(dir) {
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) walk(p);
    else if (/\.(m?js)$/.test(name)) files.push(p);
  }
}
['test', 'scripts', 'supabase'].forEach((d) => { if (existsSync(join(root, d))) walk(join(root, d)); });

let failed = 0;
const tsc = spawnSync(process.execPath, [join(root, 'node_modules', 'typescript', 'bin', 'tsc'), '--noEmit'], { cwd: root, encoding: 'utf8' });
if (tsc.status !== 0) { failed++; console.error('✗ tsc --noEmit\n' + tsc.stdout + tsc.stderr); } else console.log('tsc --noEmit OK');

for (const f of files) {
  const r = spawnSync(process.execPath, ['--check', f], { encoding: 'utf8' });
  if (r.status !== 0) {
    failed++;
    console.error('✗ ' + relative(root, f) + '\n' + r.stderr);
  }
}
console.log(`${files.length - (failed - (tsc.status !== 0 ? 1 : 0))}/${files.length} scripts parse`);
process.exit(failed ? 1 : 0);
