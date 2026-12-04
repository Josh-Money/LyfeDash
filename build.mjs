// Concatenates src/ into one self-contained page: dist/index.html
import { readFileSync, writeFileSync, readdirSync, mkdirSync, existsSync, copyFileSync, statSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = dirname(fileURLToPath(import.meta.url));
const src = (p) => join(root, 'src', p);
const read = (p) => readFileSync(src(p), 'utf8');
const cardFiles = (ext) =>
  readdirSync(src('cards')).filter((f) => f.endsWith(ext)).sort().map((f) => 'cards/' + f);

const css = ['tokens.css', 'shell.css', ...cardFiles('.css'), 'hero/hero.css'].filter((f) => existsSync(src(f))).map(read).join('\n');
const js = ['model.js', 'glow.js', 'data.js', ...cardFiles('.js'), 'hero/hero.js', 'main.js']
  .filter((f) => existsSync(src(f)))
  .map((f) => `/* ${f} */\n` + read(f).replace(/<\/script/gi, '<\\/script'))
  .join('\n;\n');

const html = read('shell.html').replace('/*CSS*/', () => css).replace('/*JS*/', () => js);
mkdirSync(join(root, 'dist'), { recursive: true });
writeFileSync(join(root, 'dist', 'index.html'), html);
console.log('dist/index.html', (html.length / 1024).toFixed(1) + ' KB');

// The figure ships next to the page (published from files); the page fetches it as ./hero.glb.
const glb = join(root, 'assets', 'hero.glb');
if (existsSync(glb)) {
  copyFileSync(glb, join(root, 'dist', 'hero.glb'));
  console.log('dist/hero.glb', (statSync(glb).size / 1024).toFixed(1) + ' KB');
} else {
  console.log('assets/hero.glb not found; page will run without the figure');
}
