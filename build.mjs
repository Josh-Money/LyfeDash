// Concatenates src/ into one self-contained page: dist/index.html
import { readFileSync, writeFileSync, readdirSync, mkdirSync, existsSync, statSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = dirname(fileURLToPath(import.meta.url));
const src = (p) => join(root, 'src', p);
const read = (p) => readFileSync(src(p), 'utf8');
const cardFiles = (ext) =>
  readdirSync(src('cards')).filter((f) => f.endsWith(ext)).sort().map((f) => 'cards/' + f);

const css = ['tokens.css', 'shell.css', 'spot.css', 'intro.css', ...cardFiles('.css'), 'minion/minion.css', 'hero/hero.css', 'overlay/overlay.css'].filter((f) => existsSync(src(f))).map(read).join('\n');
// assets/stage.json (patterns, props, cameras) is inlined as LD.stage ahead of the modules that read it.
const stagePath = join(root, 'assets', 'stage.json');
const stageJs = existsSync(stagePath)
  ? `/* assets/stage.json */\n(window.LD = window.LD || {}).stage = ${JSON.stringify(JSON.parse(readFileSync(stagePath, 'utf8')))};`
  : null;
const modules = ['model.js', 'glow.js', 'anim.js', 'data.js', 'minion/sprites.js', 'minion/rules.js', 'minion/minion.js', ...cardFiles('.js'), 'hero/hero.js', 'overlay/overlay.js', 'spot.js', 'intro.js', 'main.js']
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

// The figure and the props ship next to the page (published from files). The artifact host does not serve
// .glb, so each is wrapped as base64 in dist/<name>.json, which the page fetches and decodes.
for (const name of ['hero', 'props']) {
  const glb = join(root, 'assets', name + '.glb');
  if (existsSync(glb)) {
    const json = JSON.stringify({ format: 'glb-base64', glb: readFileSync(glb).toString('base64') });
    writeFileSync(join(root, 'dist', name + '.json'), json);
    console.log('dist/' + name + '.json', (json.length / 1024).toFixed(1) + ' KB', '(' + name + '.glb ' + (statSync(glb).size / 1024).toFixed(1) + ' KB)');
  } else {
    console.log('assets/' + name + '.glb not found; page will run without it');
  }
}
