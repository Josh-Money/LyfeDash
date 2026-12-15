// Concatenates src/ into one self-contained page: dist/index.html
import { readFileSync, writeFileSync, readdirSync, mkdirSync, existsSync, statSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = dirname(fileURLToPath(import.meta.url));
const src = (p) => join(root, 'src', p);
const read = (p) => readFileSync(src(p), 'utf8');
const cardFiles = (ext) =>
  readdirSync(src('cards')).filter((f) => f.endsWith(ext)).sort().map((f) => 'cards/' + f);

const css = ['tokens.css', 'shell.css', 'spot.css', 'intro.css', ...cardFiles('.css'), 'minion/minion.css', 'overlay/overlay.css'].filter((f) => existsSync(src(f))).map(read).join('\n');
// assets/stage.json (patterns, props, cameras) is inlined as LD.stage ahead of the modules that read it.
const stagePath = join(root, 'assets', 'stage.json');
const stageJs = existsSync(stagePath)
  ? `/* assets/stage.json */\n(window.LD = window.LD || {}).stage = ${JSON.stringify(JSON.parse(readFileSync(stagePath, 'utf8')))};`
  : null;
const modules = ['model.js', 'glow.js', 'anim.js', 'data.js', 'minion/sprites.js', 'minion/rules.js', 'minion/minion.js', ...cardFiles('.js'), 'overlay/overlay.js', 'spot.js', 'intro.js', 'main.js']
  .filter((f) => existsSync(src(f)))
  .map((f) => `/* ${f} */\n` + read(f));
const js = [stageJs, ...modules]
  .filter(Boolean)
  .map((s) => s.replace(/<\/script/gi, '<\\/script'))
  .join('\n;\n');

const html = read('shell.html').replace('/*CSS*/', () => css).replace('/*JS*/', () => js);
mkdirSync(join(root, 'dist'), { recursive: true });
writeFileSync(join(root, 'dist', 'index.html'), html);
console.log('dist/index.html', (html.length / 1024).toFixed(1) + ' KB');

