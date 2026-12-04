// Browser smoke test for the built page (dist/index.html).
// Loads it in Chromium at phone and desktop widths, empty and with synthetic workouts seeded into
// the local cache, and checks the things the Impeccable audit cares about plus "nothing is broken".
// No network: the page is served from a fake origin and every other request is aborted.
//
// Local run on a machine without Playwright's Chromium: LD_BROWSER_CHANNEL=msedge (or chrome) npm run smoke
import { chromium } from 'playwright';
import { readFileSync, mkdirSync } from 'node:fs';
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

// ---------- run ----------
const browser = await chromium.launch(process.env.LD_BROWSER_CHANNEL ? { channel: process.env.LD_BROWSER_CHANNEL } : {});
const failures = [];

async function scenario(name, { width, height, seed }) {
  const ctx = await browser.newContext({ viewport: { width, height }, reducedMotion: 'reduce' });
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
  await page.screenshot({ path: shots + name + '.png', fullPage: true });
  await ctx.close();

  console.log(`${problems.length ? '✗' : '✓'} ${name} ${JSON.stringify(res.counts)}`);
  problems.forEach((p) => console.log('    ' + p));
  if (problems.length) failures.push(name);
}

try {
  await scenario('phone-empty', { width: 375, height: 812, seed: false });
  await scenario('phone-seeded', { width: 375, height: 812, seed: true });
  await scenario('tablet-seeded', { width: 768, height: 1024, seed: true });
  await scenario('desktop-seeded', { width: 1280, height: 900, seed: true });
} finally {
  await browser.close();
}
if (failures.length) {
  console.error(`\n${failures.length} scenario(s) failed. Screenshots in test-results/.`);
  process.exit(1);
}
console.log('\nAll smoke scenarios passed. Screenshots in test-results/.');
