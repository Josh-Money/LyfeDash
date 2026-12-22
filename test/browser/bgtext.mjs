// Browser test: no background decor (stars, clouds, bubbles, windows) may obstruct any text.
// Every visible text node, for every background in both themes at 375x812 and 1280x800, on the preloader, the five app pages,
// the signed-out pages and the sign-up steps, at the top, middle and bottom of each page, must sit on glass (backdrop-filter),
// on an opaque surface, or have no decor rect intersecting it. No visible text may have a text-shadow. Decor must also stay out of the top 150px header band.
// Needs a build: npm run build. Local run without Playwright's Chromium: LD_BROWSER_CHANNEL=msedge npm run test:bgtext
import { chromium } from 'playwright';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join, relative, extname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildSeed } from '../../scripts/seed.mjs';

const ORIGIN = 'http://lyfedash.test', API = 'http://api.lyfedash.test';
const distDir = fileURLToPath(new URL('../../dist/', import.meta.url));
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml' };
const files = new Map();
(function walk(d) {
  for (const n of readdirSync(d)) {
    const p = join(d, n);
    if (statSync(p).isDirectory()) walk(p);
    else files.set('/' + relative(distDir, p).replace(/\\/g, '/'), { body: readFileSync(p), type: TYPES[extname(p)] || 'application/octet-stream' });
  }
})(distDir);
files.set('/', files.get('/index.html'));

const BGS = ['hills', 'city', 'mountains', 'underwater', 'desert', 'gym', 'offwhite', 'lilac', 'mint', 'sky'];
const SIZES = [[375, 812], [1280, 800]];
const BAND = 150;
// LD_ONLY=welcome limits the contrast check to pages whose label starts with it (a quick local loop); the decor check always runs.
const ONLY = process.env.LD_ONLY || '';
const browser = await chromium.launch({ ...(process.env.LD_BROWSER_CHANNEL ? { channel: process.env.LD_BROWSER_CHANNEL } : {}) });
const failures = [];
let scans = 0, texts = 0;

// Runs in the page: the visible text that sits uncovered, and the decor rect (if any) behind it.
const scanInPage = () => {
  const opaque = (cs) => { const m = /rgba?\(([^)]*)\)/.exec(cs.backgroundColor); if (!m) return cs.backgroundColor !== 'transparent'; const p = m[1].split(/[ ,\/]+/).filter(Boolean); return p.length < 4 || +p[3] >= 0.85; };
  const covered = (el) => {
    for (let e = el; e && e !== document.body; e = e.parentElement) { const cs = getComputedStyle(e); if ((cs.backdropFilter && cs.backdropFilter !== 'none') || opaque(cs)) return 'surface'; }
    return '';
  };
  const decor = [...document.querySelectorAll('[data-decor] rect')].map((r) => r.getBoundingClientRect());
  const bad = [], w = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  let n = 0;
  for (let t; (t = w.nextNode());) {
    const s = t.textContent.trim(), el = t.parentElement;
    if (!s || !el || /^(SCRIPT|STYLE)$/.test(el.tagName) || el.closest('.sr-only')) continue;
    const r = document.createRange(); r.selectNodeContents(t);
    const rs = [...r.getClientRects()].filter((q) => q.width > 2 && q.height > 2 && q.bottom > 0 && q.top < innerHeight && q.right > 0 && q.left < innerWidth);
    if (!rs.length) continue;
    n++;
    if (getComputedStyle(el).textShadow !== 'none') bad.push('text-shadow on text: ' + JSON.stringify(s.slice(0, 40)));
    if (covered(el)) continue;
    const hit = decor.some((d) => rs.some((q) => d.left < q.right && d.right > q.left && d.top < q.bottom && d.bottom > q.top));
    if (!hit) continue;
    const ch = []; for (let e = el; e && ch.length < 6; e = e.parentElement) ch.push(getComputedStyle(e).backdropFilter + e.tagName + '.' + String(e.className?.baseVal ?? e.className).slice(0, 20));
    bad.push('decor behind uncovered text: ' + JSON.stringify(s.slice(0, 40)) + ' in ' + ch.join('<'));
  }
  return { bad, n, band: decor.filter((d) => d.top < 148).length };
};

// Contrast, step 1 (in the page): every visible text run with its colour, then hide all text so a screenshot shows only what is behind it.
const collectText = () => {
  const items = [], w = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  const rgba = (c) => { const p = (/rgba?\(([^)]*)\)/.exec(c)?.[1] || '0 0 0').split(/[ ,\/]+/).filter(Boolean).map(Number); return [p[0], p[1], p[2], p.length > 3 ? p[3] : 1]; };
  for (let t; (t = w.nextNode());) {
    const s = t.textContent.trim(), el = t.parentElement;
    if (!s || !el || /^(SCRIPT|STYLE)$/.test(el.tagName) || el.closest('[aria-disabled="true"],:disabled,[aria-hidden="true"],.sr-only')) continue;
    const cs = getComputedStyle(el);
    // checkVisibility: false inside a closed <details>, whose rows still report rects.
    if (cs.visibility !== 'visible' || !el.checkVisibility({ contentVisibilityAuto: true })) continue;
    const r = document.createRange(); r.selectNodeContents(t);
    // Skip runs another element covers (the floating nav bar, a dialog): what is behind them is not what the reader sees.
    const mine = (x, y) => { const e = document.elementFromPoint(x, y); return !!e && (el.contains(e) || e.contains(el)); };
    const rects = [...r.getClientRects()].filter((q) => q.width > 2 && q.height > 4 && q.top >= 0 && q.bottom <= innerHeight && q.left >= 0 && q.right <= innerWidth
      && mine(q.left + 1, q.top + q.height / 2) && mine(q.right - 1, q.top + q.height / 2) && mine(q.left + q.width / 2, q.bottom - 1) && mine(q.left + q.width / 2, q.top + 1))
      .map((q) => [q.left, q.top, q.width, q.height]);
    if (!rects.length) continue;
    let a = 1; for (let e = el; e; e = e.parentElement) a *= parseFloat(getComputedStyle(e).opacity);
    const fill = cs.webkitTextFillColor && !/currentcolor/i.test(cs.webkitTextFillColor) ? cs.webkitTextFillColor : cs.color;
    const fg = rgba(fill); fg[3] *= a;
    if (fg[3] < 0.05) continue;
    const px = parseFloat(cs.fontSize), large = px >= 24 || (px >= 18.6 && +cs.fontWeight >= 700);
    items.push({ s: s.slice(0, 40), rects, fg, large });
  }
  const st = document.createElement('style'); st.id = 'ld-hide-text';
  st.textContent = '*,*::before,*::after{color:transparent!important;-webkit-text-fill-color:transparent!important;text-decoration-color:transparent!important;transition:none!important}';
  document.head.appendChild(st);
  return items;
};
// Contrast, step 2 (in the page): measure each run against the screenshot with text hidden. Fails below WCAG AA (4.5, large text 3)
// at the 10th percentile of the pixels behind it, so a few stray pixels of pixel art do not fail it but a busy patch does.
const measure = async ([png, items]) => {
  document.getElementById('ld-hide-text')?.remove();
  const img = new Image(); img.src = 'data:image/png;base64,' + png; await img.decode();
  const cv = document.createElement('canvas'); cv.width = img.width; cv.height = img.height;
  const g = cv.getContext('2d'); g.drawImage(img, 0, 0);
  const d = g.getImageData(0, 0, cv.width, cv.height).data, sc = img.width / innerWidth;
  const lin = (v) => { v /= 255; return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; };
  const lum = (r, gg, b) => 0.2126 * lin(r) + 0.7152 * lin(gg) + 0.0722 * lin(b);
  const bad = [];
  for (const it of items) {
    const cs = [];
    for (const [x, y, w, h] of it.rects) for (let yy = y + 1; yy < y + h - 1; yy += 2) for (let xx = x + 1; xx < x + w - 1; xx += 2) {
      const i = (Math.floor(yy * sc) * cv.width + Math.floor(xx * sc)) * 4, a = it.fg[3];
      const br = d[i], bg = d[i + 1], bb = d[i + 2];
      const L1 = lum(a * it.fg[0] + (1 - a) * br, a * it.fg[1] + (1 - a) * bg, a * it.fg[2] + (1 - a) * bb), L2 = lum(br, bg, bb);
      cs.push((Math.max(L1, L2) + 0.05) / (Math.min(L1, L2) + 0.05));
    }
    if (!cs.length) continue;
    cs.sort((p, q) => p - q);
    const c = cs[Math.floor(cs.length * 0.1)], need = it.large ? 3 : 4.5;
    if (c < need) bad.push(`low contrast ${c.toFixed(2)} (needs ${need}): ${JSON.stringify(it.s)} rgba(${it.fg.map((v) => +v.toFixed(2)).join(',')})`);
  }
  return bad;
};
async function contrast(page) {
  const items = await page.evaluate(collectText);
  await frame(page);
  const png = (await page.screenshot({ animations: 'disabled' })).toString('base64');
  return page.evaluate(measure, [png, items]);
}

// a few frames: Backdrop recomputes its keep-out zones on the frame after a DOM change
const frame = (page) => page.evaluate(() => new Promise((r) => { let n = 0; const f = () => (++n > 5 ? r() : requestAnimationFrame(f)); f(); }));
const setBg = async (page, bg) => { await page.evaluate((b) => { localStorage.setItem('ld.bg', b); dispatchEvent(new Event('ld-bg')); }, bg); await frame(page); };

// Scan at the top, middle and bottom of the current page, for every background.
async function scanAll(ctx, label, stops = true) {
  const { page, theme, w, h } = ctx;
  for (const bg of BGS) {
    await setBg(page, bg);
    const max = await page.evaluate(() => document.scrollingElement.scrollHeight - innerHeight);
    for (const y of stops && max > 4 ? [0, Math.round(max / 2), max] : [0]) {
      await page.evaluate((v) => scrollTo(0, v), y); await frame(page);
      const r = await page.evaluate(scanInPage);
      scans++; texts += r.n;
      if (r.band && y === 0) r.bad.push(`${r.band} decor rect(s) in the top ${BAND}px band`);
      if (!ONLY || label.startsWith(ONLY)) r.bad.push(...await contrast(page));
      for (const b of [...new Set(r.bad)]) failures.push(`${label} | bg ${bg} | ${theme} | ${w}x${h} | scroll ${y} | ${b}`);
    }
    await page.evaluate(() => scrollTo(0, 0));
  }
}

async function open({ w, h, theme, apiBase, api, session, pre = true, reduce = false }) {
  const c = await browser.newContext({ viewport: { width: w, height: h }, reducedMotion: reduce ? 'reduce' : 'no-preference' });
  const page = await c.newPage();
  page.on('pageerror', (e) => failures.push('page error: ' + e.message));
  await page.route('**/*', (route) => {
    const u = new URL(route.request().url());
    if (api && u.origin === apiBase) return api(route, u);
    const f = u.origin === ORIGIN && files.get(u.pathname);
    return f ? route.fulfill({ status: 200, contentType: f.type, body: f.body }) : route.abort();
  });
  await page.addInitScript(([t, p, s, b]) => { localStorage.setItem('ld.theme', t); if (p) sessionStorage.setItem('ld.pre', '1'); if (s) localStorage.setItem('ld.session', 'test-session'); if (b) window.__LD_API_BASE__ = b; }, [theme, pre, !!session, apiBase]);
  return { c, page, theme, w, h };
}

function fakeApi(s) {
  return (route, u) => {
    const req = route.request(), cors = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*' };
    if (req.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: cors });
    const body = req.postData() ? JSON.parse(req.postData()) : {}, key = req.method() + ' ' + u.pathname;
    if (key === 'POST /api/onboarding') { if (body.step) s.onboarding.step = body.step; if (body.done) s.onboarding.done = true; }
    if (key === 'POST /api/sync') return route.fulfill({ status: 429, contentType: 'application/json', headers: cors, body: '{"error":"rate_limited"}' });
    const m = /^\/api\/routines\/(.+)\/setup$/.exec(u.pathname);
    if (m) { s.prompts = s.prompts.filter((p) => p.routine_id !== m[1]); s.routines.find((r) => r.id === m[1]).enabled = true; }
    return route.fulfill({ status: 200, contentType: 'application/json', headers: cors, body: JSON.stringify(s) });
  };
}
function firstRunState() {
  const s = buildSeed(), setup = s.prompts.find((p) => p.kind === 'range_setup');
  s.routines.forEach((r) => { r.enabled = false; });
  s.prompts = ['demo-r-push', 'demo-r-pull'].map((id) => ({ ...setup, id: 'p-' + id, routine_id: id }));
  s.onboarding = { done: false, step: 'grow', suggestedGoal: 4 };
  s.sync = { firstSyncAt: null, lastSyncAt: null, running: true, progress: { done: 240, total: 812 } };
  return s;
}

const wait = (p, sel) => p.waitForSelector(sel, { timeout: 10000 }).catch(() => failures.push('never appeared: ' + sel));
try {
  for (const [w, h] of SIZES) for (const theme of ['light', 'dark']) {
    // Preloader: a fresh session per background.
    let x = await open({ w, h, theme, pre: false });
    await x.page.goto(ORIGIN + '/?demo');
    for (const bg of BGS) {
      await x.page.evaluate((b) => { sessionStorage.removeItem('ld.pre'); localStorage.setItem('ld.bg', b); }, bg);
      await x.page.reload(); await wait(x.page, '[data-testid=preloader]'); await frame(x.page);
      const r = await x.page.evaluate(scanInPage); scans++; texts += r.n;
      if (r.band) r.bad.push(`${r.band} decor rect(s) in the top ${BAND}px band`);
      if (!ONLY || 'preloader'.startsWith(ONLY)) r.bad.push(...await contrast(x.page));
      for (const b of [...new Set(r.bad)]) failures.push(`preloader | bg ${bg} | ${theme} | ${w}x${h} | ${b}`);
    }
    await x.c.close();

    // The five app pages (demo data).
    x = await open({ w, h, theme });
    await x.page.goto(ORIGIN + '/?demo#/home');
    for (const [pg, card] of [['home', 'six'], ['squad', 'squad'], ['lifts', 'history'], ['pbs', 'pbs'], ['settings', 'settings']]) {
      await x.page.evaluate((p) => { location.hash = '#/' + p; }, pg);
      await wait(x.page, `[data-testid=card-${card}]`); await x.page.waitForTimeout(250);
      await scanAll(x, pg);
    }
    await x.c.close();

    // Signed out: connect page and privacy policy.
    x = await open({ w, h, theme, apiBase: API });
    await x.page.goto(ORIGIN + '/');
    await wait(x.page, '[data-testid=connect]'); await scanAll(x, 'welcome');
    await x.page.locator('[data-testid=connect] [aria-label="Light theme"]').focus(); await x.page.keyboard.press('Enter');
    await x.page.waitForFunction(() => document.documentElement.classList.contains('dark')).catch(() => failures.push('the dial did not darken Connect'));
    await scanAll(x, 'welcome, dial dark');
    await x.page.evaluate(() => { location.hash = '#/privacy'; });
    await wait(x.page, '[data-testid=privacy]'); await scanAll(x, 'privacy');
    await x.c.close();

    // Sign-up steps (the flow behind ?preview is the same Onboarding component): reading history, goal, overload, routines.
    const s = firstRunState();
    x = await open({ w, h, theme, apiBase: API, api: fakeApi(s), session: true, reduce: true });
    await x.page.goto(ORIGIN + '/');
    await wait(x.page, '[data-testid=parade-end]'); await scanAll(x, 'signup: how they grow');
    s.sync = { ...s.sync, firstSyncAt: '2026-12-01T00:00:00Z', running: false, progress: null };
    await x.page.getByRole('button', { name: 'Skip', exact: true }).click();
    await wait(x.page, '[data-testid=goal-n]'); await scanAll(x, 'signup: goal');
    await x.page.getByRole('button', { name: 'Next' }).click();
    await wait(x.page, '[data-screen=explain]'); await scanAll(x, 'signup: overload');
    await x.page.getByRole('button', { name: 'Choose routines' }).click();
    await x.page.waitForFunction(() => /1 of 2/.test(document.body.innerText), null, { timeout: 5000 }).catch(() => failures.push('routine step did not open'));
    await scanAll(x, 'signup: routine');
    await x.c.close();
    console.log(`done ${w}x${h} ${theme}: ${scans} scans, ${texts} text nodes so far`);
  }
} finally {
  await browser.close();
}
console.log(`\n${scans} scans over ${texts} visible text nodes (${BGS.length} backgrounds x 2 themes x ${SIZES.length} sizes).`);
if (failures.length) {
  console.error(`${failures.length} failure(s):\n` + failures.join('\n'));
  process.exit(1);
}
console.log('No decor obstructs any text, and all text passes WCAG AA contrast.');
