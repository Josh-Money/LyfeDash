// Concatenates src/ into one self-contained page: dist/index.html
import { readFileSync, writeFileSync, readdirSync, mkdirSync, existsSync, statSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const root = dirname(fileURLToPath(import.meta.url));
const src = (p) => join(root, 'src', p);
const read = (p) => readFileSync(src(p), 'utf8');
const cardFiles = (ext) =>
  readdirSync(src('cards')).filter((f) => f.endsWith(ext)).sort().map((f) => 'cards/' + f);

// Generated config: the API origin (empty = demo mode).
writeFileSync(src('config.js'), `(window.LD = window.LD || {}).config = { apiBase: ${JSON.stringify(process.env.LD_API_BASE || '')} };\n`);

const css = ['tokens.css', 'shell.css', 'settings.css', 'spot.css', 'intro.css', ...cardFiles('.css'), 'minion/minion.css'].filter((f) => existsSync(src(f))).map(read).join('\n');
const modules = ['config.js', 'model.js', 'data.js', 'minion/sprites.js', 'minion/rules.js', 'minion/minion.js', ...cardFiles('.js'), 'settings.js', 'spot.js', 'intro.js', 'main.js']
  .filter((f) => existsSync(src(f)))
  .map((f) => `/* ${f} */\n` + read(f));
const js = modules
  .filter(Boolean)
  .map((s) => s.replace(/<\/script/gi, '<\\/script'))
  .join('\n;\n');

const html = read('shell.html').replace('/*CSS*/', () => css).replace('/*JS*/', () => js);
mkdirSync(join(root, 'dist'), { recursive: true });
writeFileSync(join(root, 'dist', 'index.html'), html);
console.log('dist/index.html', (html.length / 1024).toFixed(1) + ' KB');


execFileSync(process.execPath, [join(root, 'scripts', 'seed.mjs')], { stdio: 'inherit' });
