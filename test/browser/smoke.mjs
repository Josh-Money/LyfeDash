// Browser smoke test for the built site (every file in dist/).
// Served from a fake origin; every other request (fonts included) is aborted. No real data, no network.
// Cases at 360x800 and 1280x900: demo, signed out (and its privacy page), the guided first-run flow against a fake API.
//
// Local run on a machine without Playwright's Chromium: LD_BROWSER_CHANNEL=msedge (or chrome) npm run smoke
import { chromium } from 'playwright';
import { readFileSync, readdirSync, statSync, mkdirSync } from 'node:fs';
import { join, relative, extname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildSeed } from '../../scripts/seed.mjs';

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

async function run(name, { width, height, path = '/', apiBase, session, api, reduce = false, dark = false }, check) {
  const ctx = await browser.newContext({ viewport: { width, height }, colorScheme: dark ? 'dark' : 'light', reducedMotion: reduce ? 'reduce' : 'no-preference' });
  const page = await ctx.newPage();
  const problems = [];
  page.on('pageerror', (e) => problems.push('page error: ' + e.message));
  page.on('console', (m) => { if (m.type() === 'error' && !/Failed to load resource|net::ERR_/.test(m.text())) problems.push('console error: ' + m.text()); });
  await page.route('**/*', (route) => {
    const u = new URL(route.request().url());
    if (api && u.origin === apiBase) return api(route, u);
    const f = u.origin === ORIGIN && files.get(u.pathname);
    return f ? route.fulfill({ status: 200, contentType: f.type, body: f.body }) : route.abort();
  });
  if (session) await page.addInitScript(() => localStorage.setItem('ld.session', 'test-session'));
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

// In Settings when signed in, never in the demo.
const ACCOUNT_ONLY = ['Preview sign-up', 'Log out', 'Delete my data'];

async function demo(page, problems) {
  // Home: open prompts pop up as a stack (the demo has 3, one a stall with Deload pre-selected).
  await page.waitForSelector('[data-testid=prompt-stack]', { timeout: 10000 }).catch(() => {});
  await page.waitForTimeout(300);
  const r = await page.evaluate(() => ({
    deload: !!document.querySelector('[data-testid=prompt-stack] input[type=radio][value=deload]:checked'),
    cards: document.querySelectorAll('[data-testid=prompt-stack] article').length,
    errors: [...document.querySelectorAll('.card-error')].map((e) => e.textContent),
    text: document.body.innerText,
  }));
  if (!r.deload) problems.push('stall pop-up with Deload pre-selected not found');
  if (r.cards < 2) problems.push(`expected a stack of prompt pop-ups, got ${r.cards}`);
  r.errors.forEach((e) => problems.push('card error: ' + e));
  if (/card could not draw/i.test(r.text)) problems.push('"card could not draw" shown');
  // Dismiss each front card in turn; the stack closes after the last.
  for (let i = 0; i < r.cards; i++) {
    await page.locator('[data-testid=prompt-stack] article[data-depth="0"] .ui-ns__close').click().catch(() => {});
    await page.waitForTimeout(450);
  }
  if (await page.locator('[data-testid=prompt-stack]').count()) problems.push('prompt stack still open after dismissing every card');
  if (!(await page.locator('[data-testid=bell]').count())) problems.push('no bell to reopen prompts');
  if (await page.locator('[data-testid=header-settings]').count()) problems.push('Settings button shown in the demo header');
  // Per-exercise Undo lives on Lifts.
  await go(page, 'lifts');
  await page.waitForSelector('[data-testid=card-history]', { timeout: 3000 }).catch(() => {});
  await page.evaluate(() => document.querySelectorAll('[data-testid=card-history] details').forEach((d) => { d.open = true; }));
  // A bench row links to the Compounds block; the page shows the demo's bench block.
  if (!(await page.locator('[data-testid=card-history] a[href="#/compounds"]').count())) problems.push('no Block link to Compounds on the Lifts page');
  await go(page, 'compounds');
  await page.waitForFunction(() => /Week 2 of 4/.test(document.body.innerText), null, { timeout: 3000 }).catch(() => problems.push('Compounds: "Week 2 of 4" missing'));
  if (!/Goal 120/.test(await text(page))) problems.push('Compounds: goal line missing');
  if (!(await page.getByRole('heading', { level: 1, name: 'Compounds' }).count())) problems.push('Compounds: big title missing');
  await go(page, 'lifts');
  await page.waitForSelector('[data-testid=card-history]', { timeout: 3000 }).catch(() => {});
  await page.evaluate(() => document.querySelectorAll('[data-testid=card-history] details').forEach((d) => { d.open = true; }));
  const undo = page.locator('[data-testid=card-history] button[aria-label^="Undo:"]').first();
  if (!(await undo.count())) return problems.push('no Undo button to test a demo write');
  await undo.click();
  await page.waitForFunction(() => /Demo: connect Hevy to use this/.test(document.body.innerText), null, { timeout: 3000 })
    .catch(() => problems.push('demo write did not show "Demo: connect Hevy to use this"'));
  // Home is three doors; each must point at its page.
  await go(page, 'home');
  for (const d of ['squad', 'lifts', 'compounds', 'pbs']) if ((await page.locator(`[data-testid=door-${d}]`).getAttribute('href', { timeout: 2000 }).catch(() => null)) !== '#/' + d) problems.push(`Home door to ${d} missing`);
  // Each nav item is its own page: click it, then its card must draw.
  for (const [nav, card] of [['lifts', 'history'], ['squad', 'squad'], ['pbs', 'pbs'], ['settings', 'settings'], ['home', 'home']]) {
    await go(page, nav);
    const ok = await page.waitForFunction((c) => document.querySelector(`[data-testid=card-${c}]`)?.textContent.trim(), card, { timeout: 3000 }).then(() => true, () => false);
    if (!ok) problems.push(`nav ${nav}: card-${card} missing or empty`);
    if (await page.locator('.card-error').count()) problems.push(`nav ${nav}: card error shown`);
    if (nav === 'settings') for (const t of ACCOUNT_ONLY) if (await page.getByText(t, { exact: true }).count()) problems.push(`${t} shown in the demo`);
  }
  // The header's Home button: only off Home, and only while the sidebar is hidden.
  const homeBtn = page.locator('[data-testid=header-home]');
  if (await homeBtn.count()) problems.push('Home button shown on Home');
  await go(page, 'lifts');
  if (page.viewportSize().width >= 1100) {
    if (await homeBtn.isVisible()) problems.push('Home button shown beside the docked sidebar');
    await page.click('[data-testid=collapse]');
    await page.waitForTimeout(250);
  }
  if (!(await homeBtn.isVisible())) return problems.push('no Home button off Home with the sidebar hidden');
  const overlap = await page.evaluate(() => {
    const r = [...document.querySelectorAll('header a, header button, [data-testid=streak-pill]')].filter((e) => e.getClientRects().length).map((e) => e.getBoundingClientRect()).sort((a, b) => a.left - b.left);
    return r.some((x, i) => i > 0 && x.left < r[i - 1].right - 1);
  });
  if (overlap) problems.push('header buttons overlap off Home');
  await homeBtn.click();
  await page.waitForSelector('[data-testid=card-home]', { timeout: 3000 }).catch(() => problems.push('Home button did not open Home'));
}

// Opens the side menu when it is not docked (phones), then picks a page; the menu closes after.
async function go(page, nav) {
  const menu = page.locator('[data-testid=menu]');
  if (await menu.isVisible()) { await menu.click(); await page.waitForTimeout(250); }
  await page.click(`[data-testid=nav-${nav}]`);
  await page.waitForTimeout(250);
}

async function signedOut(page, problems) {
  await page.waitForSelector('[data-testid=connect]', { timeout: 10000 }).catch(() => problems.push('connect panel not visible'));
  const link = await page.evaluate(() => { const a = document.querySelector('[data-testid=connect-link]'); return a && { t: a.getAttribute('aria-label'), href: a.getAttribute('href') }; });
  if (!link || link.t !== 'Connect Hevy' || !/api\.lyfedash\.test\/oauth\/start/.test(link.href)) problems.push('Connect Hevy link missing or wrong: ' + JSON.stringify(link));
  if (await page.locator('[data-testid=home]').count()) problems.push('home mounts present while signed out');
  // Connect opens off-white even for a dark system; its dial darkens it and saves the choice.
  const dark = () => page.evaluate(() => [document.documentElement.classList.contains('dark'), localStorage.getItem('ld.theme')].join());
  if ((await dark()) !== 'false,') problems.push('Connect did not open light: ' + await dark());
  await page.locator('[data-testid=connect] [aria-label="Light theme"]').focus(); await page.keyboard.press('Enter');
  await page.waitForFunction(() => document.documentElement.classList.contains('dark'), null, { timeout: 5000 }).catch(() => {}); // it switches partway through its turn
  if ((await dark()) !== 'true,dark') problems.push('the dial did not switch Connect to dark: ' + await dark());
  const privacy = page.locator('[data-testid=connect] a', { hasText: 'Privacy policy' });
  if (!(await privacy.count())) return problems.push('no Privacy policy link under the connect button');
  await privacy.click();
  await page.waitForSelector('[data-testid=privacy]', { timeout: 3000 }).catch(() => problems.push('privacy page did not open'));
  if (!/Delete account/.test(await page.locator('body').innerText())) problems.push('privacy page does not say how to delete');
}

// A fake Hevy-backed API for the signed-in flow. `s` is the State it serves; writes change it like the server would.
function fakeApi(s, log) {
  return (route, u) => {
    const req = route.request(), cors = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*' };
    if (req.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: cors });
    const body = req.postData() ? JSON.parse(req.postData()) : {}, key = req.method() + ' ' + u.pathname;
    log.push({ key, body });
    const ok = () => route.fulfill({ status: 200, contentType: 'application/json', headers: cors, body: JSON.stringify(s) });
    if (key === 'POST /api/onboarding') { if (body.step) s.onboarding.step = body.step; if (body.done) s.onboarding.done = true; }
    if (key === 'POST /api/sync') return route.fulfill({ status: 429, contentType: 'application/json', headers: cors, body: '{"error":"rate_limited"}' });
    const m = /^\/api\/routines\/(.+)\/setup$/.exec(u.pathname);
    if (m) { s.prompts = s.prompts.filter((p) => p.routine_id !== m[1]); s.routines.find((r) => r.id === m[1]).enabled = true; }
    return ok();
  };
}
function firstRunState(sync) {
  const s = buildSeed();
  const setup = s.prompts.find((p) => p.kind === 'range_setup');
  s.routines.forEach((r) => { r.enabled = false; });
  s.prompts = ['demo-r-push', 'demo-r-pull'].map((id) => ({ ...setup, id: 'p-' + id, routine_id: id }));
  s.onboarding = { done: false, step: 'grow', suggestedGoal: 4 };
  s.sync = { firstSyncAt: null, lastSyncAt: null, running: true, progress: { done: 240, total: 812 }, ...sync };
  return s;
}

const text = (page) => page.locator('body').innerText();
async function onboarding(page, problems, { s, log }) {
  await page.waitForSelector('[data-testid=onboarding]', { timeout: 10000 }).catch(() => problems.push('onboarding did not open'));
  const t = await text(page);
  if (!/240 of 812 workouts/.test(t)) problems.push('sync counter missing: ' + t.slice(0, 200));
  if (await page.locator('[data-testid^=nav-]').count()) problems.push('bottom nav shown during onboarding');
  s.sync = { ...s.sync, firstSyncAt: '2026-12-01T00:00:00Z', running: false, progress: null };
  await page.getByRole('button', { name: 'Skip', exact: true }).click();
  await page.waitForSelector('[data-testid=goal-n]', { timeout: 5000 }).catch(() => problems.push('Skip did not open the goal'));
  // Sign-up is always off-white and light, whatever the app is set to (this run asks for dark).
  const look = await page.evaluate(() => [document.querySelector('[data-testid=backdrop]').dataset.bg, document.documentElement.classList.contains('dark')]);
  if (look[0] !== 'offwhite' || look[1]) problems.push('sign-up is not plain off-white: ' + look);
  await page.getByRole('button', { name: 'Back', exact: true }).click();
  await page.waitForSelector('[data-step=grow]', { timeout: 5000 }).catch(() => problems.push('Back on the goal step did not open step 1'));
  await page.getByRole('button', { name: 'Continue', exact: true }).click();
  await page.waitForSelector('[data-testid=goal-n]', { timeout: 5000 }).catch(() => problems.push('Continue after Back did not reopen the goal'));
  if ((await page.locator('[data-testid=goal-n]').innerText()) !== '4') problems.push('goal not pre-filled with the suggested 4');
  await page.getByRole('button', { name: 'Raise weekly goal' }).click();
  await page.getByRole('button', { name: 'Next' }).click();
  await page.waitForSelector('[data-screen=explain]', { timeout: 5000 }).catch(() => problems.push('goal Next did not open the overload screen'));
  await page.getByRole('button', { name: 'Choose routines' }).click();
  const g = log.find((c) => c.key === 'PUT /api/goal');
  if (!g || g.body.goal !== 5 || g.body.immediate !== true) problems.push('goal not saved as immediate 5: ' + JSON.stringify(g));
  if (!/1 of 2/.test(await text(page))) problems.push('routine progress "1 of 2" missing');
  // A changed rep range must survive leaving the routines screen and coming back.
  const reps1 = page.locator('[data-testid=reps]').first(), before = await reps1.innerText();
  await page.getByRole('slider', { name: /^Highest reps/ }).first().press('ArrowRight');
  const edited = await reps1.innerText();
  if (edited === before) problems.push('the arrow key did not change the rep range');
  await page.getByRole('button', { name: 'Not this one' }).click();
  await page.waitForFunction(() => /2 of 2/.test(document.body.innerText), null, { timeout: 3000 }).catch(() => problems.push('Not this one did not move to 2 of 2'));
  await page.getByRole('button', { name: 'Back', exact: true }).click();
  await page.waitForFunction(() => /1 of 2/.test(document.body.innerText), null, { timeout: 3000 }).catch(() => problems.push('Back did not return to 1 of 2'));
  await page.getByRole('button', { name: 'Back', exact: true }).click();
  await page.waitForSelector('[data-screen=explain]', { timeout: 5000 }).catch(() => problems.push('Back from the first routine did not open the overload screen'));
  await page.getByRole('button', { name: 'Back', exact: true }).click();
  await page.waitForSelector('[data-step=goal]', { timeout: 5000 }).catch(() => problems.push('Back from the overload screen did not open the goal step'));
  if ((await page.locator('[data-testid=goal-n]').innerText()) !== '5') problems.push('goal step forgot the chosen 5');
  await page.getByRole('button', { name: 'Next' }).click();
  await page.getByRole('button', { name: 'Choose routines' }).click();
  await page.waitForFunction(() => /1 of 2/.test(document.body.innerText), null, { timeout: 5000 }).catch(() => problems.push('Next after Back did not reopen routines at 1 of 2'));
  if ((await reps1.innerText()) !== edited) problems.push(`the changed rep range was lost on Back: ${await reps1.innerText()}, expected ${edited}`);
  await page.getByRole('button', { name: 'Not this one' }).click();
  await page.waitForFunction(() => /2 of 2/.test(document.body.innerText), null, { timeout: 3000 }).catch(() => problems.push('Not this one did not move to 2 of 2 (second pass)'));
  // Drag the top of the first rep range along; what it shows is what gets saved.
  const range = page.locator('.ob-range').first(), shown = page.locator('[data-testid=reps]').first(), was = +(await shown.innerText()).split('–')[1];
  await range.scrollIntoViewIfNeeded();
  const b = await range.boundingBox(), px = (n) => b.x + 24 + (n - 1) / 19 * (b.width - 48) + 12, y = b.y + b.height / 2;
  await page.mouse.move(px(was), y); await page.mouse.down(); await page.mouse.move(px(was + 2), y, { steps: 6 }); await page.mouse.up();
  const top = +(await shown.innerText()).split('–')[1];
  if (top <= was) problems.push('dragging the handle did not raise the rep range');
  await page.getByRole('slider', { name: /^Lowest reps/ }).first().press('ArrowRight');
  await page.getByRole('button', { name: 'Turn on' }).click();
  await page.waitForSelector('[data-testid=home]', { timeout: 5000 }).catch(() => problems.push('flow did not end on Home'));
  if (!log.some((c) => c.key === 'POST /api/onboarding' && c.body.done)) problems.push('finish was not sent');
  // Signed in: the header has a Settings shortcut and no Hevy connect badge (demo shows the badge instead).
  if (!(await page.locator('[data-testid=header-settings]').count())) problems.push('no Settings button in the signed-in header');
  if (await page.locator('[data-testid=demo-login]').count()) problems.push('Hevy badge shown in the signed-in header');
  await page.evaluate(() => { location.hash = '#/settings'; }); // by address: Home's pop-ups cover the header here
  for (const t of ACCOUNT_ONLY) await page.getByText(t, { exact: true }).waitFor({ timeout: 3000 }).catch(() => problems.push(`${t} missing from signed-in Settings`));
  const setups = log.filter((c) => /\/setup$/.test(c.key));
  if (setups.length !== 1) problems.push('only the routine turned on should be written');
  else if (Object.values(setups[0].body.ranges)[0]?.end !== top) problems.push('the raised rep range was not saved: ' + JSON.stringify(setups[0].body));
}

async function onboardingFailed(page, problems) {
  await page.waitForSelector('[data-testid=onboarding]', { timeout: 10000 }).catch(() => problems.push('onboarding did not open'));
  await page.getByText("Couldn't read your Hevy history").waitFor({ timeout: 5000 }).catch(() => problems.push('failure state missing'));
  await page.getByRole('button', { name: 'Try again' }).click();
  await page.getByText('Wait a minute and try again.').waitFor({ timeout: 3000 }).catch(() => problems.push('429 message missing'));
  if (await page.getByRole('button', { name: 'Continue anyway' }).count()) problems.push('Continue anyway shown after one failure');
}

async function onboardingReduced(page, problems) {
  await page.waitForSelector('[data-testid=parade-end]', { timeout: 10000 }).catch(() => problems.push('reduced motion: parade should show at once'));
  const t = await text(page);
  if (!/Your turn/.test(t) || !/Dedication truly paid off/.test(t)) problems.push('reduced motion: parade lines missing');
}

const API = 'http://api.lyfedash.test';
const withApi = (state, extra) => { const log = []; return { apiBase: API, session: true, api: fakeApi(state, log), ...extra, ctx: { s: state, log } }; };
try {
  for (const [width, height] of [[320, 700], ...sizes]) await run('demo', { width, height, path: '/?demo' }, demo);
  for (const [width, height] of sizes) await run('signed-out', { width, height, dark: true, apiBase: API }, signedOut);
  for (const [width, height] of sizes) {
    const o = withApi(firstRunState());
    await run('onboarding', { width, height, dark: true, ...o }, (p, pr) => onboarding(p, pr, o.ctx));
  }
  const failed = withApi(firstRunState({ running: false, progress: null }));
  await run('onboarding-failed', { width: 360, height: 800, ...failed }, onboardingFailed);
  await run('onboarding-reduced', { width: 360, height: 800, reduce: true, ...withApi(firstRunState()) }, onboardingReduced);
} finally {
  await browser.close();
}
if (failures.length) {
  console.error(`\n${failures.length} scenario(s) failed: ${failures.join(', ')}. Screenshots in test-results/.`);
  process.exit(1);
}
console.log('\nAll smoke scenarios passed. Screenshots in test-results/.');
