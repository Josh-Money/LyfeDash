// Browser smoke test for the built page (dist/index.html).
// Loads it in Chromium at phone and desktop widths, empty and with synthetic workouts seeded into
// the local cache, and checks the things the Impeccable audit cares about plus "nothing is broken".
// No network: the page is served from a fake origin, three.js "from jsDelivr" is served from
// node_modules/three (same pinned version), hero.json from dist/, and every other request is aborted.
//
// Local run on a machine without Playwright's Chromium: LD_BROWSER_CHANNEL=msedge (or chrome) npm run smoke
import { chromium } from 'playwright';
import { readFileSync, mkdirSync, existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const ORIGIN = 'http://lyfedash.test';
const html = readFileSync(fileURLToPath(new URL('../../dist/index.html', import.meta.url)), 'utf8');
const THREE_CDN = 'https://cdn.jsdelivr.net/npm/three@0.187.0/';
const threeDir = fileURLToPath(new URL('../../node_modules/three/', import.meta.url));
const glbPath = fileURLToPath(new URL('../../dist/hero.json', import.meta.url));
const glb = existsSync(glbPath) ? readFileSync(glbPath) : null;
const propsPath = fileURLToPath(new URL('../../dist/props.json', import.meta.url));
const props = existsSync(propsPath) ? readFileSync(propsPath) : null;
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

// ---------- hero figure ----------
const heroState = (page) => page.evaluate(() => (window.LD && LD.hero ? LD.hero.state() : null));

// Without three.js or hero.glb the page must simply have no figure: no canvas, no reserved first screen.
async function heroAbsent(page, problems) {
  await page.waitForFunction(() => !window.LD || !LD.hero || ['failed', 'idle'].includes(LD.hero.state().status), null, { timeout: 10000 })
    .catch(() => problems.push('hero never settled into its no-figure state'));
  const r = await page.evaluate(() => ({ canvas: !!document.querySelector('#hero-stage canvas'), on: document.documentElement.classList.contains('hero-on'),
    buttons: document.querySelectorAll('.hero-regions button').length }));
  if (r.canvas) problems.push('no figure expected, but #hero-stage has a canvas');
  if (r.on) problems.push('no figure expected, but the hero first screen is still reserved (.hero-on)');
  if (r.buttons) problems.push('no figure expected, but region buttons were rendered');
}

async function heroChecks(page, problems, { motion }) {
  const ok = await page.waitForFunction((m) => { const s = window.LD && LD.hero && LD.hero.state(); return s && s.loaded && s.frames >= (m ? 5 : 1); },
    motion, { timeout: 15000 }).then(() => true, () => false);
  const st = await heroState(page);
  if (!ok) { problems.push('hero figure did not load and render: ' + JSON.stringify(st)); return; }
  if (!(await page.locator('#hero-stage canvas').count())) problems.push('#hero-stage has no canvas');
  if (st.regions < 1) problems.push('hero has no muscle regions');
  if (motion) {
    // Software WebGL is slow at desktop sizes, so wait for progress rather than a fixed frame count.
    const f0 = st.frames;
    const moved = await page.waitForFunction((f) => LD.hero.state().frames > f + 2, f0, { timeout: 8000 }).then(() => true, () => false);
    if (!moved) problems.push(`idle loop is not rendering (frames stuck at ${(await heroState(page)).frames})`);
  } else {
    // Reduced motion: the loop only runs to settle a glow change, then stops.
    await page.waitForFunction(() => !LD.hero.state().animating, null, { timeout: 8000 }).catch(() => {});
    const a = await heroState(page);
    await page.waitForTimeout(500);
    const b = await heroState(page);
    if (b.animating || b.frames !== a.frames) problems.push(`reduced motion should leave a static figure, but it keeps rendering (${a.frames} -> ${b.frames})`);
  }

  // Mouse swivel: a horizontal drag on the figure turns it and does not open a muscle panel.
  {
    await page.evaluate(() => scrollTo(0, 0));
    const fr = (await heroState(page)).figure;
    const x0 = fr.x, y0 = fr.y;
    const before = (await heroState(page)).userYaw;
    await page.mouse.move(x0, y0);
    await page.mouse.down();
    for (let i = 1; i <= 10; i++) await page.mouse.move(x0 + i * 15, y0);
    await page.waitForTimeout(150); // pause before release: no fling, so the turn is exactly the drag
    await page.mouse.up();
    const after = await heroState(page);
    const turned = after.userYaw - before;
    if (!(turned > 1.2 && turned < 2.4)) problems.push(`dragging 150px should swivel the figure ~1.8 rad, turned ${turned.toFixed(2)}`);
    if (after.panel) problems.push('a swivel drag opened the muscle panel');
  }

  // Keyboard path: the region list is labelled, shows itself on focus and opens the panel.
  const list = await page.evaluate(() => {
    const nav = document.querySelector('nav.hero-regions');
    return { label: nav && nav.getAttribute('aria-label'), n: nav ? nav.querySelectorAll('button').length : 0 };
  });
  if (!list.label) problems.push('region list has no accessible label');
  if (list.n !== st.regions) problems.push(`expected ${st.regions} region buttons, found ${list.n}`);
  if (list.n) {
    await page.evaluate(() => scrollTo(0, 0));
    await page.locator('.hero-regions button').first().focus();
    const box = await page.evaluate(() => { const r = document.activeElement.getBoundingClientRect(); const n = document.querySelector('nav.hero-regions').getBoundingClientRect(); return { h: r.height, w: r.width, nw: n.width }; });
    if (box.h < 43.5) problems.push(`focused region button is ${Math.round(box.h)}px tall (needs 44)`);
    if (box.nw < 100) problems.push('region list stays hidden when a button has focus');
    if (await page.evaluate(() => document.scrollingElement.scrollWidth > innerWidth + 1)) problems.push('horizontal scroll with the region list open');
    await page.keyboard.press('Enter');
    const dlg = await page.evaluate(() => { const d = document.querySelector('dialog.hero-panel'); const c = d && d.querySelector('.hero-close');
      return { open: !!(d && d.open), title: d && d.querySelector('h2') ? d.querySelector('h2').textContent : '', focusClose: document.activeElement === c,
        closeH: c ? c.getBoundingClientRect().height : 0, closeW: c ? c.getBoundingClientRect().width : 0 }; });
    if (!dlg.open) problems.push('Enter on a region button did not open the panel');
    else {
      if (!dlg.title) problems.push('region panel has no heading');
      if (!dlg.focusClose) problems.push('focus did not move into the region panel');
      if (dlg.closeH < 43.5 || dlg.closeW < 43.5) problems.push(`panel close button is ${Math.round(dlg.closeW)}x${Math.round(dlg.closeH)} (needs 44x44)`);
      const inPanel = await page.evaluate(audit);
      inPanel.problems.forEach((p) => problems.push('with region panel open: ' + p));
      await page.keyboard.press('Escape');
      await page.waitForFunction(() => !LD.hero.state().panel && document.activeElement.closest('.hero-regions'), null, { timeout: 2000 }).catch(() => {});
      const after = await page.evaluate(() => ({ open: document.querySelector('dialog.hero-panel').open, back: document.activeElement && document.activeElement.closest('.hero-regions') !== null }));
      if (after.open) problems.push('Escape did not close the region panel');
      if (!after.back) problems.push('closing the panel did not return focus to the region button');
    }
    await page.evaluate(() => document.activeElement && document.activeElement.blur());
    await page.waitForFunction(() => document.querySelector('nav.hero-regions').getBoundingClientRect().width <= 1, null, { timeout: 2000 })
      .catch(() => problems.push('region list stays visible after focus leaves it'));
  }

  // Pointer path: tapping the figure's upper torso opens the panel while the page is at the top.
  await page.evaluate(() => scrollTo(0, 0));
  await page.waitForFunction(() => document.querySelector('#hero-stage.tappable'), null, { timeout: 5000 }).catch(() => problems.push('hero is not tappable at the top of the page'));
  // The figure may be mid-turn, so aim at the chest's current screen position and retry a couple of times.
  let pt = null, tapped = false;
  for (let i = 0; i < 3 && !tapped; i++) {
    pt = await page.evaluate(() => LD.hero.regionPoint('chest') || LD.hero.regionPoint(LD.hero.state().regionNames[0]));
    if (!pt) break;
    const under = await page.evaluate(({ x, y }) => { const e = document.elementFromPoint(x, y); return e && (e.tagName === "CANVAS" ? "CANVAS" : e.outerHTML.slice(0, 80)); }, pt);
    if (under !== 'CANVAS') { problems.push(`the figure's chest is covered by ${under} at (${Math.round(pt.x)}, ${Math.round(pt.y)})`); break; }
    await page.mouse.click(pt.x, pt.y);
    tapped = await page.waitForFunction(() => document.querySelector('dialog.hero-panel').open, null, { timeout: 2000 }).then(() => true, () => false);
  }
  pt = pt || { x: NaN, y: NaN };
  if (!tapped) problems.push(`tapping the figure at (${Math.round(pt.x)}, ${Math.round(pt.y)}) did not open a region panel`);
  else {
    await page.locator('dialog.hero-panel .hero-close').click();
    if (await page.evaluate(() => document.querySelector('dialog.hero-panel').open)) problems.push('close button did not close the region panel');
  }

  // Scroll: the stage stays fixed, fades to ~30% and stops taking taps.
  await page.evaluate(() => scrollTo(0, innerHeight * 1.2));
  await page.waitForFunction(() => +getComputedStyle(document.getElementById('hero-stage')).opacity < 0.5, null, { timeout: 5000 }).catch(() => {});
  const sc = await page.evaluate(() => { const s = document.getElementById('hero-stage'); return { o: +getComputedStyle(s).opacity, tap: s.classList.contains('tappable'), pos: getComputedStyle(s).position }; });
  if (Math.abs(sc.o - 0.3) > 0.05) problems.push(`scrolled hero opacity is ${sc.o}, expected ~0.3`);
  if (sc.tap) problems.push('hero still takes taps after scrolling');
  if (sc.pos !== 'fixed') problems.push('hero stage is not position:fixed');
  if (await page.evaluate(() => document.scrollingElement.scrollWidth > innerWidth + 1)) problems.push('horizontal scroll with the hero figure');
  await page.evaluate(() => scrollTo(0, 0));
}

// ---------- run ----------
// SwiftShader gives headless Chromium a software WebGL context, so the figure really renders in CI.
const browser = await chromium.launch({
  ...(process.env.LD_BROWSER_CHANNEL ? { channel: process.env.LD_BROWSER_CHANNEL } : {}),
  args: ['--enable-unsafe-swiftshader', '--use-angle=swiftshader', '--ignore-gpu-blocklist'],
});
const failures = [];

async function scenario(name, { width, height, seed, motion = false, cdn = true, replay = false }) {
  const ctx = await browser.newContext({ viewport: { width, height }, reducedMotion: motion ? 'no-preference' : 'reduce' });
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push('page error: ' + e.message));
  page.on('console', (m) => { if (m.type() === 'error' && !/Failed to load resource|net::ERR_/.test(m.text())) errors.push('console error: ' + m.text()); });
  await page.route('**/*', (route) => {
    const url = route.request().url();
    if (url === ORIGIN + '/' || url === ORIGIN + '/index.html') return route.fulfill({ status: 200, contentType: 'text/html', body: html });
    if (cdn && url.startsWith(THREE_CDN)) {
      const rel = new URL(url).pathname.slice(new URL(THREE_CDN).pathname.length);
      const file = threeDir + rel;
      if (!rel.includes('..') && existsSync(file)) {
        return route.fulfill({ status: 200, contentType: 'text/javascript', headers: { 'access-control-allow-origin': '*' }, body: readFileSync(file) });
      }
    }
    if (url === ORIGIN + '/hero.json' && glb) return route.fulfill({ status: 200, contentType: 'application/json', body: glb });
    if (url === ORIGIN + '/props.json' && props) return route.fulfill({ status: 200, contentType: 'application/json', body: props });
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
  if (cdn && glb) await heroChecks(page, problems, { motion });
  else await heroAbsent(page, problems);
  if (replay) await replayChecks(page, problems, { name, figure: cdn && !!glb });
  await page.screenshot({ path: shots + name + '.png', fullPage: true });
  if (cdn && glb) {
    await page.evaluate(() => { scrollTo(0, 0); document.activeElement && document.activeElement.blur(); });
    await page.waitForFunction(() => +getComputedStyle(document.getElementById('hero-stage')).opacity > 0.98, null, { timeout: 5000 }).catch(() => {});
    await page.waitForTimeout(300);
    await page.screenshot({ path: shots + name + '-first-screen.png' });
  }
  await ctx.close();

  console.log(`${problems.length ? '✗' : '✓'} ${name} ${JSON.stringify(res.counts)}`);
  problems.forEach((p) => console.log('    ' + p));
  if (problems.length) failures.push(name);
}

// History -> Replay opens the overlay through main.js (ctx.replay), the figure performs, Esc closes it and
// the hero goes back to its normal state. With no figure the overlay still runs text-only.
async function replayChecks(page, problems, { name, figure }) {
  await page.evaluate(() => { scrollTo(0, 0); const d = document.querySelector('details.sess[data-key]'); if (d) d.open = true; });
  const btn = page.locator('details.sess[open] .sess-replay').first();
  if (!(await btn.count())) { problems.push('no Replay button in an open history session'); return; }
  await btn.click();
  const opened = await page.waitForFunction(() => document.querySelector('dialog.ov[open]'), null, { timeout: 5000 }).then(() => true, () => false);
  if (!opened) { problems.push('Replay did not open the overlay'); return; }
  if (figure) {
    const staged = await page.waitForFunction(() => { const s = LD.hero.state(); return s.staged && s.pattern; }, null, { timeout: 15000 }).then(() => true, () => false);
    if (!staged) problems.push('figure did not step forward and perform: ' + JSON.stringify(await heroState(page)));
  }
  await page.waitForTimeout(400);
  const a = await page.evaluate(audit);
  a.problems.forEach((p) => problems.push('with replay open: ' + p));
  await page.screenshot({ path: shots + name + '-replay.png' });
  await page.keyboard.press('Escape');
  const closed = await page.waitForFunction(() => !document.querySelector('dialog.ov[open]'), null, { timeout: 5000 }).then(() => true, () => false);
  if (!closed) problems.push('Esc did not close the overlay');
  if (figure) {
    const back = await page.waitForFunction(() => !LD.hero.state().staged, null, { timeout: 5000 }).then(() => true, () => false);
    if (!back) problems.push('figure stayed on stage after the overlay closed');
  }
  const seen = await page.evaluate(() => (LD.overlay.state ? LD.overlay.state().open : null));
  if (seen) problems.push('overlay state still open after close');
}

try {
  await scenario('phone-empty', { width: 375, height: 812, seed: false });
  await scenario('phone-seeded', { width: 375, height: 812, seed: true });
  await scenario('tablet-seeded', { width: 768, height: 1024, seed: true });
  await scenario('desktop-seeded', { width: 1280, height: 900, seed: true });
  await scenario('phone-hero-motion', { width: 375, height: 812, seed: true, motion: true, replay: true });
  await scenario('desktop-hero-motion', { width: 1280, height: 900, seed: true, motion: true });
  await scenario('phone-no-cdn', { width: 375, height: 812, seed: true, cdn: false, replay: true });
  await scenario('desktop-replay-reduced', { width: 1280, height: 900, seed: true, replay: true });
} finally {
  await browser.close();
}
if (failures.length) {
  console.error(`\n${failures.length} scenario(s) failed. Screenshots in test-results/.`);
  process.exit(1);
}
console.log('\nAll smoke scenarios passed. Screenshots in test-results/.');
