// Browser smoke test for the built page (dist/index.html + dist/seed.json).
// Served from a fake origin; every other request (fonts included) is aborted. No real data, no network.
// Cases at 360x800 and 1280x900: demo, demo first visit (360 only), signed out.
//
// Local run on a machine without Playwright's Chromium: LD_BROWSER_CHANNEL=msedge (or chrome) npm run smoke
import { chromium } from 'playwright';
import { readFileSync, mkdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const ORIGIN = 'http://lyfedash.test';
const dist = (f) => readFileSync(fileURLToPath(new URL('../../dist/' + f, import.meta.url)), 'utf8');
const html = dist('index.html');
const seed = dist('seed.json');
// config.js is inlined in the bundle, so signed-out is tested by rewriting its apiBase in the served html.
const signedOutHtml = html.replace(/apiBase:\s*""/, 'apiBase: "http://api.lyfedash.test"');
if (signedOutHtml === html) throw new Error('could not find apiBase in dist/index.html');
const shots = fileURLToPath(new URL('../../test-results/', import.meta.url));
mkdirSync(shots, { recursive: true });

const browser = await chromium.launch({ ...(process.env.LD_BROWSER_CHANNEL ? { channel: process.env.LD_BROWSER_CHANNEL } : {}) });
const failures = [];
const sizes = [[360, 800], [1280, 900]];

async function run(name, { width, height, path = '/', page: body = html, replayed = true, reduce = false }, check) {
  const ctx = await browser.newContext({ viewport: { width, height }, reducedMotion: reduce ? 'reduce' : 'no-preference' });
  const page = await ctx.newPage();
  const problems = [];
  page.on('pageerror', (e) => problems.push('page error: ' + e.message));
  page.on('console', (m) => { if (m.type() === 'error' && !/Failed to load resource|net::ERR_/.test(m.text())) problems.push('console error: ' + m.text()); });
  await page.route('**/*', (route) => {
    const u = new URL(route.request().url());
    if (u.origin === ORIGIN && (u.pathname === '/' || u.pathname === '/index.html')) return route.fulfill({ status: 200, contentType: 'text/html', body });
    if (u.origin === ORIGIN && u.pathname === '/seed.json') return route.fulfill({ status: 200, contentType: 'application/json', body: seed });
    return route.abort();
  });
  if (replayed) await page.addInitScript(() => localStorage.setItem('ld.replayed.demo', '1'));
  await page.goto(ORIGIN + path);
  await check(page, problems);
  const se = await page.evaluate(() => [document.scrollingElement.scrollWidth, innerWidth]);
  if (se[0] > se[1]) problems.push(`horizontal scroll: ${se[0]}px content in ${se[1]}px viewport`);
  await page.screenshot({ path: `${shots}${name}-${width}.png`, fullPage: true, animations: 'disabled' });
  await ctx.close();
  console.log(`${problems.length ? '✗' : '✓'} ${name} ${width}x${height}`);
  problems.forEach((p) => console.log('    ' + p));
  if (problems.length) failures.push(`${name} ${width}`);
}

async function demo(page, problems) {
  await page.waitForSelector('#card-six .six-tile', { timeout: 10000 });
  await page.waitForTimeout(300);
  const r = await page.evaluate(() => ({
    empty: ['six', 'next', 'changes', 'pbs', 'history'].filter((id) => !document.getElementById('card-' + id)?.textContent.trim()),
    tiles: document.querySelectorAll('#card-six .six-tile').length,
    deload: !!document.querySelector('#card-next input[type=radio][value=deload]:checked'),
    errors: [...document.querySelectorAll('.card-error')].map((e) => e.textContent),
    text: document.body.innerText,
  }));
  if (r.empty.length) problems.push('empty mounts: ' + r.empty.join(', '));
  if (r.tiles !== 6) problems.push(`expected 6 Gainling tiles, got ${r.tiles}`);
  if (!r.deload) problems.push('stall card with Deload pre-selected not found');
  r.errors.forEach((e) => problems.push('card error: ' + e));
  if (/card could not draw/i.test(r.text)) problems.push('"card could not draw" shown');
  if (/minion/i.test(r.text)) problems.push('the word "minion" is visible');
  const undo = page.locator('#card-changes button', { hasText: 'Undo' }).first();
  if (!(await undo.count())) return problems.push('no Undo button to test a demo write');
  await undo.click();
  await page.waitForFunction(() => /Demo: connect Hevy to use this/.test(document.body.innerText), null, { timeout: 3000 })
    .catch(() => problems.push('demo write did not show "Demo: connect Hevy to use this"'));
}

async function firstVisit(page, problems, reduce) {
  await page.waitForSelector('#card-six .six-tile', { timeout: 10000 });
  await page.waitForTimeout(500);
  const has = await page.evaluate(() => !!document.querySelector('#card-next .nx-prompt h3') && /Set up|ranges already set/i.test(document.querySelector('#card-next').textContent));
  if (reduce && !has) problems.push('reduced motion: range_setup card should be present after load');
  if (!reduce && has) problems.push('range_setup card visible while the replay runs');
}

async function signedOut(page, problems) {
  await page.waitForSelector('#connect:not([hidden])', { timeout: 10000 }).catch(() => problems.push('#connect panel not visible'));
  const link = await page.evaluate(() => { const a = document.querySelector('#connect-link'); return a && { t: a.textContent.trim(), href: a.getAttribute('href') }; });
  if (!link || link.t !== 'Connect Hevy' || !/api\.lyfedash\.test\/oauth\/start/.test(link.href)) problems.push('Connect Hevy link missing or wrong: ' + JSON.stringify(link));
  if (await page.evaluate(() => !document.getElementById('home').hidden)) problems.push('home mounts visible while signed out');
}

try {
  for (const [width, height] of sizes) await run('demo', { width, height, path: '/?demo' }, demo);
  await run('demo-first-visit', { width: 360, height: 800, path: '/?demo', replayed: false }, (p, pr) => firstVisit(p, pr, false));
  await run('demo-first-visit-reduced', { width: 360, height: 800, path: '/?demo', replayed: false, reduce: true }, (p, pr) => firstVisit(p, pr, true));
  for (const [width, height] of sizes) await run('signed-out', { width, height, page: signedOutHtml, replayed: false }, signedOut);
} finally {
  await browser.close();
}
if (failures.length) {
  console.error(`\n${failures.length} scenario(s) failed: ${failures.join(', ')}. Screenshots in test-results/.`);
  process.exit(1);
}
console.log('\nAll smoke scenarios passed. Screenshots in test-results/.');
