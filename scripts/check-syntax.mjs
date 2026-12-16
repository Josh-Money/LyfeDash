// Parses every source and test script with `node --check` so a syntax slip fails fast,
// before the build concatenates everything into one page (where one bad file blanks the lot).
import { readdirSync, statSync, existsSync } from 'node:fs';
import { join, relative } from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url));
const dirs = ['src', 'test', 'scripts', 'supabase'];
const files = [join(root, 'build.mjs')];

function walk(dir) {
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) walk(p);
    else if (/\.(m?js)$/.test(name)) files.push(p);
  }
}
dirs.forEach((d) => { if (existsSync(join(root, d))) walk(join(root, d)); });

let failed = 0;
for (const f of files) {
  const r = spawnSync(process.execPath, ['--check', f], { encoding: 'utf8' });
  if (r.status !== 0) {
    failed++;
    console.error('✗ ' + relative(root, f) + '\n' + r.stderr);
  }
}
console.log(`${files.length - failed}/${files.length} files parse`);
process.exit(failed ? 1 : 0);
