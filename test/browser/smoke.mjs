// Browser smoke test for the built page (dist/index.html).
// Loads it in Chromium at phone and desktop widths, empty and with synthetic workouts seeded into
// the local cache, and checks the things the Impeccable audit cares about plus "nothing is broken".
// No network: the page is served from a fake origin and every other request is aborted.
// (The 3D figure was removed in the hybrid trial; the check below makes sure none of it comes back.)
//
// Local run on a machine without Playwright's Chromium: LD_BROWSER_CHANNEL=msedge (or chrome) npm run smoke
import { chromium } from 'playwright';
import { readFileSync, mkdirSync, existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const ORIGIN = 'http://lyfedash.test';
const html = readFileSync(fileURLToPath(new URL('../../dist/index.html', import.meta.url)), 'utf8');
const shots = fileURLToPath(new URL('../../test-results/', import.meta.url));
mkdirSync(shots, { recursive: true });

// ---------- synthetic data (never real Hevy data) ----------
const T = {
  '79D0BB3A': { title: 'Bench Press (Barbell)', primary: 'chest', secondary: ['triceps'], equipment: 'barbell' },
  '9930DF71': { title: 'Seated Overhead Press (Dumbbell)', primary: 'shoulders', secondary: ['triceps'], equipment: 'dumbbell' },
  ROW00001: { title: 'Bent Over Row (Barbell)', primary: 'upper_back', secondary: ['lats', 'biceps'], equipment: 'barbell' },
  SQUAT001: { title: 'Squat (Barbell)', primary: 'quadriceps', secondary: ['glutes'], equipment: 'barbell' },
  CURL0001: { title: 'Bicep Curl (Dumbbell)', primary: 'biceps', secondary: [], equipment: 'dumbbell' },
  PUSHD001: { title: 'Triceps Pushdown', primary: 'triceps', secondary: [], equipment: 'cable' },
  PULLUP01: { title: 'Pull Up', primary: 'lats', secondary: ['biceps'], equipment: 'none' },
};
const PLAN = [
  ['Push', [['79D0BB3A', 60, 8], ['9930DF71', 36, 10], ['PUSHD001', 30, 12]]],
  ['Pull', [['ROW00001', 60, 8], ['CURL0001', 24, 10], ['PULLUP01', null, 8]]],
  ['Legs', [['SQUAT001', 80, 6]]],
];
function workouts(now) {
  const out = [];
  for (let i = 0; i < 36; i++) {
    const start = new Date(now);
    start.setDate(start.getDate() - Math.round(i * 2.3));
    start.setHours(18, 0, 0, 0);
    if (start > now) start.setDate(start.getDate() - 1);
    const [title, exs] = PLAN[i % PLAN.length];
    const grow = (36 - i) * 1.25; // older sessions lighter, so the newest set PBs
    out.push({
      id: 'syn-' + i, title, routine_id: null,
      start_time: start.toISOString(), end_time: new Date(+start + (50 + (i % 4) * 5) * 60000).toISOString(),
      updated_at: start.toISOString(), created_at: start.toISOString(),
      exercises: exs.map(([id, kg, reps], k) => ({
        index: k, title: T[id].title, exercise_template_id: id, superset_id: null, notes: '',
        sets: [0, 1, 2].map((j) => ({ index: j, type: j === 0 && kg ? 'warmup' : 'normal',
          weight_kg: kg == null ? null : kg + grow - (j === 0 ? 20 : 0), reps: reps + (j === 2 ? -1 : 0),
          distance_meters: null, duration_seconds: null, rpe: null })),
      })),
    });
  }
  return out;
}

// ---------- checks run inside the page ----------
function audit() {
  const out = { problems: [], counts: {} };
  const P = (m) => out.problems.push(m);
  const visible = (e) => { const r = e.getBoundingClientRect(); return r.width > 0 && r.height > 0 && getComputedStyle(e).visibility !== 'hidden'; };

  const h1 = document.querySelectorAll('h1');
  if (h1.length !== 1) P(`expected exactly 1 <h1>, found ${h1.length}`);
  for (const id of ['headline', 'pbs', 'goals', 'muscles', 'history']) {
    const el = document.getElementById('card-' + id);
    if (!el || !el.querySelector('.card')) P(`card-${id} did not render a .card`);
  }
  document.querySelectorAll('.card-error').forEach((e) => P('card error: ' + e.textContent));

  const se = document.scrollingElement;
  if (se.scrollWidth > innerWidth + 1) P(`horizontal page scroll: ${se.scrollWidth}px content in ${innerWidth}px viewport`);

  const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  const small = new Set();
  for (let n; (n = walker.nextNode());) {
    const e = n.parentElement;
    if (!n.textContent.trim() || !e || !visible(e)) continue;
    const fs = parseFloat(getComputedStyle(e).fontSize);
    if (fs < 13) small.add(`${e.tagName.toLowerCase()}.${e.className} (${fs}px)`);
  }
  small.forEach((s) => P('text below 13px: ' + s));

  document.querySelectorAll('button, summary, a[href], select, input:not([type=hidden])').forEach((e) => {
    if (!visible(e)) return;
    const r = e.getBoundingClientRect();
    if (r.height < 44 - 0.5) P(`touch target under 44px tall: ${e.tagName.toLowerCase()} "${(e.textContent || e.name || '').trim().slice(0, 30)}" (${Math.round(r.height)}px)`);
  });

  document.querySelectorAll('input, select, textarea').forEach((e) => {
    if (e.type === 'hidden' || !visible(e)) return;
    const labelled = e.labels?.length || e.getAttribute('aria-label') || e.getAttribute('aria-labelledby');
    if (!labelled) P(`form control without a label: ${e.tagName.toLowerCase()}#${e.id}`);
  });
  document.querySelectorAll('button').forEach((b) => {
    if (visible(b) && !(b.textContent.trim() || b.getAttribute('aria-label'))) P('button with no accessible name');
  });

  const garbled = (document.body.innerText.match(/[ÂÃâ][\u0080-¿‘-›€™]/g) || []);
  if (garbled.length) P(`mojibake in page text (wrong charset?): ${[...new Set(garbled)].join(' ')}`);

  const ids = [...document.querySelectorAll('[id]')].map((e) => e.id);
  ids.filter((id, i) => ids.indexOf(id) !== i).forEach((id) => P('duplicate id: ' + id));

  out.counts = {
    pbItems: document.querySelectorAll('.pbs-item').length,
    sparklines: document.querySelectorAll('.pbs-spark svg .spark-line').length,
    sessions: document.querySelectorAll('details.sess[data-key]').length,
    muscleRows: document.querySelectorAll('.mu-row').length,
    heatCells: document.querySelectorAll('.heat i').length,
  };
  return out;
}

// The hero / headline first screen starts below the intro screen (LD.intro); scrollTo(0, 0) is now the intro.
// Runs inside the page.
function toHeroTop() { scrollTo(0, window.LD && LD.intro ? LD.intro.offset() : 0); }

// ---------- intro + logo ----------
// The logo fills the intro screen, docks into the top-left corner after scrolling, and undocks again on the way back.
async function introChecks(page, problems, { motion }) {
  if (!(await page.evaluate(() => !!(window.LD && LD.intro && document.querySelector('.ld-intro'))))) { problems.push('intro screen (LD.intro, .ld-intro) is missing'); return; }
  const look = () => page.evaluate(() => {
    const r = document.querySelector('.ld-logo-in').getBoundingClientRect();
    const o = (sel) => +getComputedStyle(document.querySelector(sel)).opacity;
    return { x: r.left, y: r.top, w: r.width, h: r.height, vw: innerWidth, vh: innerHeight, tag: o('.ld-tagline'), cue: o('.ld-cue'), scrim: o('.ld-scrim'),
      gem: getComputedStyle(document.querySelector('.ld-gem svg')).animationName, bounce: getComputedStyle(document.querySelector('.ld-cue svg')).animationName };
  });
  const settle = () => page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
  await page.evaluate(() => scrollTo(0, 0)); await settle();
  const big = await look();
  if (big.w < big.vw * 0.5 && big.h < big.vh * 0.2) problems.push(`intro logo should fill the first screen, it is ${Math.round(big.w)}x${Math.round(big.h)}`);
  if (big.w > big.vw * 0.85) problems.push(`intro logo is wider than ~80% of the screen (${Math.round(big.w)}px of ${big.vw})`);
  if (big.h > big.vh * 0.31) problems.push(`intro logo is taller than 30% of the screen (${Math.round(big.h)}px of ${big.vh})`);
  if (Math.abs(big.x + big.w / 2 - big.vw / 2) > 8) problems.push('intro logo is not centred');
  if (big.tag < 0.95 || big.cue < 0.95) problems.push('tagline / chevron not visible on the intro screen');
  if (big.scrim > 0.05) problems.push('top scrim is showing on the intro screen');
  if (!motion && (big.gem !== 'none' || big.bounce !== 'none')) problems.push(`reduced motion: diamond spin (${big.gem}) / chevron bounce (${big.bounce}) should be off`);
  if (motion && (big.gem === 'none' || big.bounce === 'none')) problems.push('diamond spin / chevron bounce missing with motion allowed');

  await page.evaluate(() => scrollTo(0, LD.intro.offset())); await settle();
  const small = await look();
  // On narrow phones the intro logo is capped by width (80%), so with a wide fallback font it is only ~2x its docked size.
  if (!(small.h < big.h * 0.6)) problems.push(`logo did not shrink after scrolling (${Math.round(big.h)}px -> ${Math.round(small.h)}px)`);
  if (small.x > Math.max(40, small.vw * 0.05 + 4) || small.y > 40) problems.push(`docked logo is not in the top-left corner (${Math.round(small.x)}, ${Math.round(small.y)})`);
  if (small.tag > 0.05 || small.cue > 0.05) problems.push('tagline / chevron still visible after scrolling past the intro');
  if (small.scrim < 0.95) problems.push(`top scrim behind the docked logo is at ${small.scrim}`);
  const link = await page.evaluate(() => { const a = document.querySelector('h1 a.ld-logo'); return a && { href: a.getAttribute('href'), h: a.getBoundingClientRect().height }; });
  if (!link || link.href !== '#top') problems.push('logo is not a link to #top inside the <h1>');
  else if (link.h < 43.5) problems.push(`docked logo link is ${Math.round(link.h)}px tall (needs 44)`);

  await page.evaluate(() => scrollTo(0, 0)); await settle();
  const back = await look();
  if (Math.abs(back.h - big.h) > 1) problems.push('logo did not grow back when scrolling to the top');
}

// ---------- headline tiles ----------
// Sessions / Volume charts cover their tile and select weeks; Avg session's Wk / Mo / Yr toggle changes the figure.
async function headlineChecks(page, problems, { motion }) {
  await page.evaluate(toHeroTop);
  await page.waitForTimeout(motion ? 1400 : 200); // count-ups finish (1.1 s) once the tiles are in view
  const exp = await page.evaluate(() => {
    const c = JSON.parse(localStorage.getItem('ld.cache.v1'));
    const h = LD.model.build(c.workouts, c.templates, { now: new Date() }).headline;
    return { sessions: h.sessionsThisWeek, volume: Math.round(h.volumeThisWeek), weeks: h.weeks.map((w) => w.sessions),
      avg: [h.avgSessionMinWeek, h.avgSessionMinMonth, h.avgSessionMinYear] };
  });
  const nums = await page.evaluate(() => ({
    sessions: document.querySelector('.hl-sess .hl-big').textContent, volume: document.querySelector('.hl-vol .hl-big').textContent,
    avg: document.querySelector('.hl-avg-t .hl-big').textContent }));
  if (nums.sessions !== String(exp.sessions)) problems.push(`sessions tile shows ${nums.sessions}, expected ${exp.sessions}`);
  if (nums.volume !== exp.volume.toLocaleString('en-US')) problems.push(`volume tile shows ${nums.volume}, expected ${exp.volume}`);

  // Sessions chart: opens over the tile on hover, 8 weekly bars, one can be selected, Escape closes, selection resets.
  const tile = page.locator('.hl-sess');
  await tile.hover();
  await page.waitForTimeout(motion ? 700 : 100);
  const open = await page.evaluate(() => {
    const t = document.querySelector('.hl-sess'), pop = t.querySelector('.hl-pop'), tr = t.getBoundingClientRect(), pr = pop.getBoundingClientRect();
    const cols = [...t.querySelectorAll('.hl-col')];
    return { open: t.classList.contains('open'), vis: getComputedStyle(pop).visibility, covers: Math.abs(pr.width - tr.width) < 3 && Math.abs(pr.height - tr.height) < 3,
      n: cols.length, sel: cols.findIndex((c) => c.getAttribute('aria-pressed') === 'true'), h: cols.map((c) => c.querySelector('.hl-bar').getBoundingClientRect().height),
      title: t.querySelector('.hl-pop-t').textContent };
  });
  if (!open.open || open.vis !== 'visible') problems.push('hovering the sessions tile did not open its chart');
  if (!open.covers) problems.push('sessions chart does not cover its tile');
  if (open.n !== 8) problems.push(`sessions chart should have 8 weekly bars, has ${open.n}`);
  if (open.sel !== 7) problems.push(`sessions chart should start on this week (bar 8), selected ${open.sel + 1}`);
  if (!/sessions per week/i.test(open.title) || !/avg/.test(open.title)) problems.push(`sessions chart title is "${open.title}"`);
  exp.weeks.forEach((v, i) => { if (v > 0 && !(open.h[i] > 0)) problems.push(`week ${i + 1} has ${v} sessions but its bar has no height`); });
  if (open.n === 8) {
    await tile.locator('.hl-col').nth(2).click();
    const sel = await page.evaluate(() => [...document.querySelectorAll('.hl-sess .hl-col')].map((c) => c.classList.contains('sel') && c.getAttribute('aria-pressed') === 'true'));
    if (!sel[2] || sel.filter(Boolean).length !== 1) problems.push('clicking a week bar did not select (only) that week');
    await page.keyboard.press('Escape');
    await page.waitForTimeout(50);
    const closed = await page.evaluate(() => ({ open: document.querySelector('.hl-sess').classList.contains('open'),
      sel: [...document.querySelectorAll('.hl-sess .hl-col')].findIndex((c) => c.getAttribute('aria-pressed') === 'true') }));
    if (closed.open) problems.push('Escape did not close the sessions chart');
    if (closed.sel !== 7) problems.push('closing the chart did not reset the selection to this week');
  }
  await page.mouse.move(1, 1);
  // Keyboard: focusing the tile opens it, Tab reaches a bar, Enter selects it.
  await page.locator('.hl-vol').focus();
  await page.waitForTimeout(50);
  const kb = await page.evaluate(() => document.querySelector('.hl-vol').classList.contains('open'));
  if (!kb) problems.push('focusing the volume tile did not open its chart');
  else {
    await page.keyboard.press('Tab');
    const onBar = await page.evaluate(() => document.activeElement.classList.contains('hl-col') && !!document.activeElement.closest('.hl-vol'));
    if (!onBar) problems.push('Tab from the volume tile did not reach a week bar');
    await page.keyboard.press('Enter');
    const first = await page.evaluate(() => document.querySelector('.hl-vol .hl-col').getAttribute('aria-pressed'));
    if (first !== 'true') problems.push('Enter on a week bar did not select it');
    const a = await page.evaluate(audit);
    a.problems.forEach((p) => problems.push('with the volume chart open: ' + p));
    await page.keyboard.press('Escape');
    if (await page.evaluate(() => document.querySelector('.hl-vol').classList.contains('open'))) problems.push('Escape did not close the volume chart');
  }
  await page.evaluate(() => document.activeElement && document.activeElement.blur());

  // Avg session toggle: radiogroup, the figure follows the period (arrow keys move it too).
  const shown = () => page.evaluate(() => document.querySelector('.hl-avg-t .hl-big').textContent);
  const want = (v) => (v == null ? '–' : String(v));
  const seg = page.locator('.hl-avg-t [role=radiogroup] [role=radio]');
  if ((await seg.count()) !== 3) { problems.push('avg session toggle should have 3 radios'); return; }
  await seg.nth(1).click();
  await page.waitForTimeout(motion ? 650 : 50);
  if ((await shown()) !== want(exp.avg[1])) problems.push(`Mo shows ${await shown()} min, expected ${want(exp.avg[1])}`);
  if ((await seg.nth(1).getAttribute('aria-checked')) !== 'true') problems.push('Mo is not marked checked');
  await page.keyboard.press('ArrowRight');
  await page.waitForTimeout(motion ? 650 : 50);
  if ((await shown()) !== want(exp.avg[2])) problems.push(`Yr (arrow key) shows ${await shown()} min, expected ${want(exp.avg[2])}`);
  await seg.nth(0).click();
  await page.waitForTimeout(motion ? 650 : 50);
  if ((await shown()) !== want(exp.avg[0])) problems.push(`Wk shows ${await shown()} min, expected ${want(exp.avg[0])}`);
  const fit = await page.evaluate(() => { const s = document.querySelector('.hl-avg-t .hl-seg').getBoundingClientRect(), t = document.querySelector('.hl-avg-t').getBoundingClientRect(); return s.right <= t.right + 0.5 && s.left >= t.left - 0.5; });
  if (!fit) problems.push('avg session toggle does not fit inside its tile');
}

// ---------- no 3D figure ----------
// The page has no 3D figure: no canvas, no reserved first screen, no region buttons.
async function heroAbsent(page, problems) {
  await page.waitForFunction(() => !window.LD || !LD.hero || ['failed', 'idle'].includes(LD.hero.state().status), null, { timeout: 10000 })
    .catch(() => problems.push('hero never settled into its no-figure state'));
  const r = await page.evaluate(() => ({ canvas: !!document.querySelector('#hero-stage canvas'), on: document.documentElement.classList.contains('hero-on'),
    buttons: document.querySelectorAll('.hero-regions button').length }));
  if (r.canvas) problems.push('no figure expected, but #hero-stage has a canvas');
  if (r.on) problems.push('no figure expected, but the hero first screen is still reserved (.hero-on)');
  if (r.buttons) problems.push('no figure expected, but region buttons were rendered');
}


// ---------- run ----------
// Screenshots use animations: 'disabled' so endless CSS animations (logo diamond, chevron, breathing glow,
// minion idle) never hold up the screenshot frame.
const browser = await chromium.launch({
  ...(process.env.LD_BROWSER_CHANNEL ? { channel: process.env.LD_BROWSER_CHANNEL } : {}),
});
const failures = [];

async function scenario(name, { width, height, seed, motion = false, replay = false }) {
  if (process.env.LD_SMOKE_ONLY && !process.env.LD_SMOKE_ONLY.split(',').includes(name)) return; // local: run some scenarios
  const ctx = await browser.newContext({ viewport: { width, height }, reducedMotion: motion ? 'no-preference' : 'reduce' });
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push('page error: ' + e.message));
  page.on('console', (m) => { if (m.type() === 'error' && !/Failed to load resource|net::ERR_/.test(m.text())) errors.push('console error: ' + m.text()); });
  await page.route('**/*', (route) => {
    const url = route.request().url();
    if (url === ORIGIN + '/' || url === ORIGIN + '/index.html') return route.fulfill({ status: 200, contentType: 'text/html', body: html });
    return route.abort();
  });
  if (seed) {
    const now = new Date();
    const cache = JSON.stringify({ workouts: workouts(now), templates: T, storedAt: +now - 3600e3 });
    await page.addInitScript((c) => localStorage.setItem('ld.cache.v1', c), cache);
  }
  await page.goto(ORIGIN + '/');
  await page.waitForFunction(() => document.querySelector('#card-history .card'), null, { timeout: 10000 });
  await page.waitForTimeout(300); // let rAF renders and ResizeObservers settle

  const res = await page.evaluate(audit);
  const problems = [...errors, ...res.problems];
  await introChecks(page, problems, { motion });
  if (seed) await headlineChecks(page, problems, { motion });
  if (seed) {
    const c = res.counts;
    if (c.pbItems < 4) problems.push(`expected PB cards for seeded lifts, got ${c.pbItems}`);
    if (c.sparklines < 1) problems.push('expected sparklines on PB cards, got none');
    if (c.sessions < 3) problems.push(`expected recent sessions in history, got ${c.sessions}`);
    if (c.muscleRows < 6) problems.push(`expected ≥6 muscle rows, got ${c.muscleRows}`);
    if (c.heatCells < 26 * 7 - 7) problems.push(`heatmap looks short: ${c.heatCells} cells`);

    // Pinning a suggested goal goes through LD.data.goals -> onGoals -> a full redraw of every card in main.js.
    // That is the real redraw path, so it also proves an open history session survives a redraw.
    const key = await page.evaluate(() => { const d = document.querySelector('details.sess[data-key]'); d.open = true; return d.dataset.key; });
    const pin = page.locator('.sugg button').first();
    if (!(await pin.count())) problems.push('no suggested goal to pin');
    else {
      await pin.click();
      await page.waitForFunction(() => document.querySelector('.goal button.link'), null, { timeout: 5000 }).catch(() => {});
      const pinned = await page.evaluate(() => document.querySelectorAll('.goal button.link').length);
      if (pinned < 2) problems.push(`pinned goal should show Edit and Remove, found ${pinned} link buttons`);
      const stillOpen = await page.evaluate((k) => document.querySelector(`details.sess[data-key="${k}"]`)?.open === true, key);
      if (!stillOpen) problems.push('open history session was closed by the redraw after pinning a goal');
      const after = await page.evaluate(audit);
      after.problems.forEach((p) => problems.push('after pinning a goal: ' + p));
    }

    // Goals UI: opening the create form must render a labelled form without errors.
    const toggle = page.locator('#goal-toggle');
    if (await toggle.count()) {
      await toggle.click();
      const formOk = await page.evaluate(() => { const f = document.getElementById('goal-form'); return !!f && !f.hidden; });
      if (!formOk) problems.push('"Create your own" did not open the goal form');
      const again = await page.evaluate(audit);
      again.problems.forEach((p) => problems.push('with goal form open: ' + p));
    }
  }
  await heroAbsent(page, problems);
  if (replay) await replayChecks(page, problems, { name });
  await page.screenshot({ path: shots + name + '.png', fullPage: true, animations: 'disabled' });
  await ctx.close();

  console.log(`${problems.length ? '✗' : '✓'} ${name} ${JSON.stringify(res.counts)}`);
  problems.forEach((p) => console.log('    ' + p));
  if (problems.length) failures.push(name);
}

// History -> Replay opens the text-only overlay through main.js (ctx.replay) and Esc closes it.
async function replayChecks(page, problems, { name }) {
  await page.evaluate(() => { scrollTo(0, window.LD && LD.intro ? LD.intro.offset() : 0); const d = document.querySelector('details.sess[data-key]'); if (d) d.open = true; });
  const btn = page.locator('details.sess[open] .sess-replay').first();
  if (!(await btn.count())) { problems.push('no Replay button in an open history session'); return; }
  await btn.click();
  const opened = await page.waitForFunction(() => document.querySelector('dialog.ov[open]'), null, { timeout: 5000 }).then(() => true, () => false);
  if (!opened) { problems.push('Replay did not open the overlay'); return; }
  await page.waitForTimeout(400);
  const a = await page.evaluate(audit);
  a.problems.forEach((p) => problems.push('with replay open: ' + p));
  await page.screenshot({ path: shots + name + '-replay.png', animations: 'disabled' });
  await page.keyboard.press('Escape');
  const closed = await page.waitForFunction(() => !document.querySelector('dialog.ov[open]'), null, { timeout: 5000 }).then(() => true, () => false);
  if (!closed) problems.push('Esc did not close the overlay');
  const seen = await page.evaluate(() => (LD.overlay.state ? LD.overlay.state().open : null));
  if (seen) problems.push('overlay state still open after close');
}

try {
  await scenario('phone-empty', { width: 375, height: 812, seed: false });
  await scenario('phone-seeded', { width: 375, height: 812, seed: true });
  await scenario('phone-360-seeded', { width: 360, height: 740, seed: true });
  await scenario('tablet-seeded', { width: 768, height: 1024, seed: true });
  await scenario('desktop-seeded', { width: 1280, height: 900, seed: true });
  await scenario('phone-motion', { width: 375, height: 812, seed: true, motion: true, replay: true });
  await scenario('desktop-motion', { width: 1280, height: 900, seed: true, motion: true });
  await scenario('desktop-replay-reduced', { width: 1280, height: 900, seed: true, replay: true });
} finally {
  await browser.close();
}
if (failures.length) {
  console.error(`\n${failures.length} scenario(s) failed. Screenshots in test-results/.`);
  process.exit(1);
}
console.log('\nAll smoke scenarios passed. Screenshots in test-results/.');
