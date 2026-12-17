// Browser smoke test for the built site (every file in dist/).
// Served from a fake origin; every other request (fonts included) is aborted. No real data, no network.
// Cases at 360x800 and 1280x900: demo, demo first visit (360 only), signed out.
//
// Local run on a machine without Playwright's Chromium: LD_BROWSER_CHANNEL=msedge (or chrome) npm run smoke
import { chromium } from 'playwright';
import { readFileSync, readdirSync, statSync, mkdirSync } from 'node:fs';
import { join, relative, extname } from 'node:path';
import { fileURLToPath } from 'node:url';

const ORIGIN = 'http://lyfedash.test';
const distDir = fileURLToPath(new URL('../../dist/', import.meta.url));
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml' };
const files = new Map(); // url path -> { body, type }
(function walk(d) {
  for (const n of readdirSync(d)) {
    const p = join(d, n);
    if (statSync(p).isDirectory()) walk(p);
    else files.set('/' + relative(distDir, p).replace(/\\/g, '/'), { body: readFileSync(p), type: TYPES[extname(p)] || 'application/octet-stream' });
  }
})(distDir);
files.set('/', files.get('/index.html'));
const shots = fileURLToPath(new URL('../../test-results/', import.meta.url));
mkdirSync(shots, { recursive: true });

const browser = await chromium.launch({ ...(process.env.LD_BROWSER_CHANNEL ? { channel: process.env.LD_BROWSER_CHANNEL } : {}) });
const failures = [];
const sizes = [[360, 800], [1280, 900]];

async function run(name, { width, height, path = '/', apiBase, replayed = true, reduce = false }, check) {
  const ctx = await browser.newContext({ viewport: { width, height }, reducedMotion: reduce ? 'reduce' : 'no-preference' });
  const page = await ctx.newPage();
  const problems = [];
  page.on('pageerror', (e) => problems.push('page error: ' + e.message));
  page.on('console', (m) => { if (m.type() === 'error' && !/Failed to load resource|net::ERR_/.test(m.text())) problems.push('console error: ' + m.text()); });
  await page.route('**/*', (route) => {
    const u = new URL(route.request().url());
    const f = u.origin === ORIGIN && files.get(u.pathname);
    return f ? route.fulfill({ status: 200, contentType: f.type, body: f.body }) : route.abort();
  });
  if (replayed) await page.addInitScript(() => localStorage.setItem('ld.replayed.demo', '1'));
  if (apiBase) await page.addInitScript((b) => { window.__LD_API_BASE__ = b; }, apiBase);
  await page.goto(ORIGIN + path);
  await check(page, problems);
  const r = await page.evaluate(() => ({ w: [document.scrollingElement.scrollWidth, innerWidth], h1: document.querySelectorAll('h1').length, text: document.body.innerText }));
  if (r.w[0] > r.w[1]) problems.push(`horizontal scroll: ${r.w[0]}px content in ${r.w[1]}px viewport`);
  if (r.h1 !== 1) problems.push(`expected exactly one <h1>, got ${r.h1}`);
  if (/minion/i.test(r.text)) problems.push('the word "minion" is visible');
  await page.screenshot({ path: `${shots}${name}-${width}.png`, fullPage: true, animations: 'disabled' });
  await ctx.close();
  console.log(`${problems.length ? '✗' : '✓'} ${name} ${width}x${height}`);
  problems.forEach((p) => console.log('    ' + p));
  if (problems.length) failures.push(`${name} ${width}`);
}

async function demo(page, problems) {
  await page.waitForSelector('[data-testid=six-tile]', { timeout: 10000 });
  await page.waitForTimeout(300);
  const r = await page.evaluate(() => ({
    empty: ['six', 'next', 'changes'].filter((id) => !document.querySelector(`[data-testid=card-${id}]`)?.textContent.trim()),
    tiles: document.querySelectorAll('[data-testid=six-tile]').length,
    deload: !!document.querySelector('[data-testid=card-next] input[type=radio][value=deload]:checked'),
    errors: [...document.querySelectorAll('.card-error')].map((e) => e.textContent),
    text: document.body.innerText,
  }));
  if (r.empty.length) problems.push('empty mounts: ' + r.empty.join(', '));
  if (r.tiles !== 6) problems.push(`expected 6 Gainling tiles, got ${r.tiles}`);
  if (!r.deload) problems.push('stall card with Deload pre-selected not found');
  r.errors.forEach((e) => problems.push('card error: ' + e));
  if (/card could not draw/i.test(r.text)) problems.push('"card could not draw" shown');
  const undo = page.locator('[data-testid=card-changes] button', { hasText: 'Undo' }).first();
  if (!(await undo.count())) return problems.push('no Undo button to test a demo write');
  await undo.click();
  await page.waitForFunction(() => /Demo: connect Hevy to use this/.test(document.body.innerText), null, { timeout: 3000 })
    .catch(() => problems.push('demo write did not show "Demo: connect Hevy to use this"'));
  // Each nav tab is its own page: click it, then its card must draw.
  for (const [nav, card] of [['lifts', 'history'], ['squad', 'squad'], ['pbs', 'pbs'], ['settings', 'settings'], ['home', 'six']]) {
    await page.click(`[data-testid=nav-${nav}]`);
    const ok = await page.waitForFunction((c) => document.querySelector(`[data-testid=card-${c}]`)?.textContent.trim(), card, { timeout: 3000 }).then(() => true, () => false);
    if (!ok) problems.push(`nav ${nav}: card-${card} missing or empty`);
    if (await page.locator('.card-error').count()) problems.push(`nav ${nav}: card error shown`);
  }
}

async function firstVisit(page, problems, reduce) {
  await page.waitForSelector('[data-testid=six-tile]', { timeout: 10000 });
  await page.waitForTimeout(500);
  const has = await page.evaluate(() => /Set up|ranges already set/i.test(document.querySelector('[data-testid=card-next]').textContent));
  if (reduce && !has) problems.push('reduced motion: range_setup card should be present after load');
  if (!reduce && has) problems.push('range_setup card visible while the replay runs');
}

async function signedOut(page, problems) {
  await page.waitForSelector('[data-testid=connect]', { timeout: 10000 }).catch(() => problems.push('connect panel not visible'));
  const link = await page.evaluate(() => { const a = document.querySelector('[data-testid=connect-link]'); return a && { t: a.getAttribute('aria-label'), href: a.getAttribute('href') }; });
  if (!link || link.t !== 'Connect Hevy' || !/api\.lyfedash\.test\/oauth\/start/.test(link.href)) problems.push('Connect Hevy link missing or wrong: ' + JSON.stringify(link));
  if (await page.locator('[data-testid=home]').count()) problems.push('home mounts present while signed out');
}

try {
  for (const [width, height] of sizes) await run('demo', { width, height, path: '/?demo' }, demo);
  await run('demo-first-visit', { width: 360, height: 800, path: '/?demo', replayed: false }, (p, pr) => firstVisit(p, pr, false));
  await run('demo-first-visit-reduced', { width: 360, height: 800, path: '/?demo', replayed: false, reduce: true }, (p, pr) => firstVisit(p, pr, true));
  for (const [width, height] of sizes) await run('signed-out', { width, height, apiBase: 'http://api.lyfedash.test', replayed: false }, signedOut);
} finally {
  await browser.close();
}
if (failures.length) {
  console.error(`\n${failures.length} scenario(s) failed: ${failures.join(', ')}. Screenshots in test-results/.`);
  process.exit(1);
}
console.log('\nAll smoke scenarios passed. Screenshots in test-results/.');
