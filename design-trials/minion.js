/* Muscle minion: streak pet prototype.
   Three parts, top to bottom:
   1. Sprite fallback stub (only used until minion-sprites.js exists).
   2. MinionRules: pure state + rules (no DOM). Every action returns {state, events}.
   3. UI: dashboard tile, #minion page, picker + legend dialogs, demo controls. */
(() => {
'use strict';

/* ------------------------------------------------------------------ 1. sprite fallback */
if (!window.MinionSprites) {
  const C = {chest:'#ff7a6b',back:'#4cc4ff',shoulders:'#ffd23f',arms:'#ff6fc8',legs:'#3ee0a6',core:'#8b6cff'};
  const N = {chest:'Pecky',back:'Latsy',shoulders:'Delta',arms:'Bicep Bob',legs:'Quadzilla',core:'Abby'};
  const FORMS = ['scrawny','toned','buff','swole','legend'];
  const ACC = [
    {id:'headband',slot:'head',name:'Sweatband',price:15},{id:'cap',slot:'head',name:'Snapback',price:30},
    {id:'shades',slot:'face',name:'Shades',price:40},{id:'chain',slot:'neck',name:'Gold chain',price:60},
    {id:'gloves',slot:'hands',name:'Lifting gloves',price:25},{id:'cape',slot:'back',name:'Hero cape',price:80}];
  const AC = {head:'#c9f364',face:'#111',neck:'#ffd23f',hands:'#f4f2ff',back:'#8b6cff'};
  const ctx = (cv, w, h) => { cv.width = w; cv.height = h; const x = cv.getContext('2d'); x.imageSmoothingEnabled = false; return x; };
  window.MinionSprites = {
    GRID: 32, types: Object.keys(C), forms: FORMS, __stub: true,
    meta: Object.fromEntries(Object.keys(C).map(t => [t, {name:N[t], color:C[t]}])),
    hasForm: () => true, accessories: ACC,
    render(cv, o) {
      const s = o.scale || 4, x = ctx(cv, 32*s, 32*s), f = Math.max(0, FORMS.indexOf(o.form)), w = 10 + f*3, h = 12 + f*2;
      const bx = 16 - w/2, by = 30 - h - (o.frame ? 1 : 0), p = (a,b,c,d,col) => { x.fillStyle = col; x.fillRect(a*s,b*s,c*s,d*s); };
      if (o.equipped?.back) p(bx-2, by+2, w+4, h-2, AC.back);
      p(bx, by, w, h, f === 4 ? '#ffd23f' : (C[o.type] || '#7FFFD4'));
      p(bx+2, by+3, 2, o.mood === 'tired' ? 1 : 2, '#14102b'); p(bx+w-4, by+3, 2, o.mood === 'tired' ? 1 : 2, '#14102b');
      const e = o.equipped || {};
      if (e.head) p(bx, by-2, w, 2, AC.head);
      if (e.face) p(bx+1, by+3, w-2, 2, AC.face);
      if (e.neck) p(bx+2, by+7, w-4, 1, AC.neck);
      if (e.hands) { p(bx-2, by+h-5, 2, 3, AC.hands); p(bx+w, by+h-5, 2, 3, AC.hands); }
    },
    renderGym(cv, o) {
      const s = o.scale || 4, W = o.width || 120, H = o.height || 68, x = ctx(cv, W*s, H*s);
      x.fillStyle = '#0d1513'; x.fillRect(0, 0, W*s, H*s); x.fillStyle = '#16231f'; x.fillRect(0, (H-14)*s, W*s, 14*s);
      x.fillStyle = '#2a3a35'; x.fillRect(12*s, 20*s, 3*s, 34*s); x.fillRect(W*s-15*s, 20*s, 3*s, 34*s); x.fillRect(10*s, 28*s, 22*s, 2*s);
    },
    renderIcon(cv, kind, s = 2) {
      const x = ctx(cv, 8*s, 8*s); x.fillStyle = kind === 'gains' ? '#c9f364' : kind === 'trophy' ? '#ffd23f' : '#5d6b67';
      if (kind === 'gains') { x.fillRect(2*s, 1*s, 4*s, 6*s); x.fillRect(1*s, 2*s, 6*s, 4*s); }
      else if (kind === 'trophy') { x.fillRect(1*s, 1*s, 6*s, 3*s); x.fillRect(3*s, 4*s, 2*s, 2*s); x.fillRect(2*s, 6*s, 4*s, 1*s); }
      else { x.fillRect(1*s, 4*s, 6*s, 4*s); x.fillRect(2*s, 1*s, 1*s, 3*s); x.fillRect(5*s, 1*s, 1*s, 3*s); x.fillRect(2*s, 1*s, 4*s, 1*s); }
    }
  };
}
const S = window.MinionSprites;

/* ------------------------------------------------------------------ 2. rules (pure) */
const Rules = (() => {
  const MAX_LEVEL = 12, LEGEND_STREAK = 20, GOAL_MIN = 2, GOAL_MAX = 7, GOAL_WEEK_GAINS = 5, PB_GAINS = 10;
  const FORMS = ['scrawny','toned','buff','swole'];
  const STREAK_MILESTONES = [[4,25],[8,50],[12,75],[20,100]].map(([at, reward]) =>
    ({id:'streak'+at, name:`${at}-week streak`, kind:'streak', at, reward}));
  const OTHER_MILESTONES = [
    {id:'sessions50', name:'50 sessions', kind:'sessions', at:50, reward:25},
    {id:'sessions100', name:'100 sessions', kind:'sessions', at:100, reward:50},
    {id:'volume100', name:'100 t lifted', kind:'volume', at:100, reward:25},
    {id:'volume500', name:'500 t lifted', kind:'volume', at:500, reward:50}];
  const MILESTONES = [...STREAK_MILESTONES, ...OTHER_MILESTONES];

  const clone = s => JSON.parse(JSON.stringify(s));
  const clampGoal = n => Math.min(GOAL_MAX, Math.max(GOAL_MIN, Math.round(+n) || 3));
  const formForLevel = l => FORMS[Math.min(3, Math.floor((Math.max(1, l) - 1) / 3))];

  function initialState() {
    return {v:1, started:false, goal:3, pendingGoal:null, weekNo:1, weekSessions:2,
      streak:0, missedRun:0, gains:0, pbs:0, totalSessions:46, totalVolume:92,
      active:null, retired:[], owned:[], earned:[], nextId:1};
  }
  const progressOf = (s, kind) => kind === 'streak' ? s.streak : kind === 'sessions' ? s.totalSessions : s.totalVolume;
  function gain(s, amount, reason, ev) { s.gains += amount; ev.push({type:'gains', amount, reason}); }
  function checkMilestones(s, ev) {
    for (const m of MILESTONES) if (!s.earned.includes(m.id) && progressOf(s, m.kind) >= m.at) {
      s.earned.push(m.id); ev.push({type:'milestone', id:m.id, name:m.name}); gain(s, m.reward, m.name, ev);
    }
  }
  function endWeek(s, ev) {
    s.weekNo++; s.weekSessions = 0;
    if (s.pendingGoal != null) { s.goal = s.pendingGoal; s.pendingGoal = null; ev.push({type:'goal', goal:s.goal}); }
  }
  const levelEvent = (from, to) => ({type: to > from ? 'levelUp' : 'levelDown', from, to,
    formFrom: formForLevel(from), formTo: formForLevel(to)});

  /* week ended with the goal hit: streak +1, level +1 (max 12), +5 Gains, maybe legend */
  function hitWeek(state) {
    const s = clone(state), ev = [];
    s.totalSessions += Math.max(s.weekSessions, s.goal); s.totalVolume += 8;
    s.streak++; s.missedRun = 0; ev.push({type:'streak', value:s.streak});
    const m = s.active;
    if (m) {
      m.tired = false;
      if (m.level < MAX_LEVEL) { m.level++; ev.push(levelEvent(m.level - 1, m.level)); }
    }
    gain(s, GOAL_WEEK_GAINS, 'Goal week', ev);
    checkMilestones(s, ev);
    if (m && m.level >= MAX_LEVEL && s.streak >= LEGEND_STREAK) {
      const legend = {id:m.id, type:m.type, equipped:m.equipped, retiredWeek:s.weekNo, streak:s.streak};
      s.retired.push(legend); s.active = null; ev.push({type:'legend', minion:legend});
    }
    endWeek(s, ev);
    return {state:s, events:ev};
  }
  /* week ended with the goal missed: streak 0; 1st miss is a buffer (tired, no loss), later misses -1 level (min 1) */
  function missWeek(state) {
    const s = clone(state), ev = [];
    s.totalSessions += s.weekSessions; s.totalVolume += s.weekSessions * 2;
    ev.push({type:'streakReset', from:s.streak}); s.streak = 0; s.missedRun++;
    const m = s.active;
    if (m) {
      m.tired = true;
      if (s.missedRun === 1) ev.push({type:'buffer'});
      else if (m.level > 1) { m.level--; ev.push(levelEvent(m.level + 1, m.level)); }
      else ev.push({type:'floor'});
    }
    checkMilestones(s, ev);
    endWeek(s, ev);
    return {state:s, events:ev};
  }
  function logPB(state) { const s = clone(state), ev = []; s.pbs++; gain(s, PB_GAINS, 'Personal best', ev); return {state:s, events:ev}; }
  function logSession(state) { const s = clone(state); s.weekSessions = Math.min(14, s.weekSessions + 1); return {state:s, events:[{type:'session', n:s.weekSessions}]}; }
  function addGains(state, n) { const s = clone(state), ev = []; gain(s, n, 'Demo', ev); return {state:s, events:ev}; }
  function buy(state, id, catalog) {
    const item = catalog.find(a => a.id === id);
    if (!item) return {state, events:[{type:'error', msg:'Unknown item'}]};
    if (state.owned.includes(id)) return {state, events:[{type:'error', msg:`You already own the ${item.name}.`}]};
    if (state.gains < item.price) return {state, events:[{type:'error', msg:`Need ${item.price - state.gains} more Gains for the ${item.name}.`}]};
    const s = clone(state); s.gains -= item.price; s.owned.push(id);
    return {state:s, events:[{type:'bought', id, name:item.name, price:item.price}]};
  }
  /* target: 'active' or a retired minion id. id null = take off whatever is in that slot. */
  function equip(state, target, slot, id) {
    if (id != null && !state.owned.includes(id)) return {state, events:[{type:'error', msg:'Buy it first.'}]};
    const s = clone(state), m = target === 'active' ? s.active : s.retired.find(r => r.id === target);
    if (!m) return {state, events:[{type:'error', msg:'No minion to dress.'}]};
    m.equipped = m.equipped || {};
    if (id == null) delete m.equipped[slot]; else m.equipped[slot] = id;
    return {state:s, events:[{type:'equip', target, slot, id}]};
  }
  /* before sign-up the goal applies at once; afterwards it is pending until the next week */
  function setGoal(state, n) {
    const s = clone(state), g = clampGoal(n);
    if (!s.started) s.goal = g; else s.pendingGoal = g === s.goal ? null : g;
    return {state:s, events:[{type:'goalSet', goal:g, pending:s.pendingGoal != null}]};
  }
  function pick(state, type, goal) {
    if (state.active) return {state, events:[{type:'error', msg:'You already have a minion.'}]};
    const s = clone(state);
    if (!s.started && goal != null) s.goal = clampGoal(goal);
    s.started = true; s.missedRun = 0;
    s.active = {id:'m' + s.nextId++, type, level:1, tired:false, equipped:{}};
    return {state:s, events:[{type:'picked', minionType:type}]};
  }
  return {MAX_LEVEL, LEGEND_STREAK, GOAL_MIN, GOAL_MAX, FORMS, MILESTONES, initialState, formForLevel, progressOf,
    hitWeek, missWeek, logPB, logSession, addGains, buy, equip, setGoal, pick};
})();
window.MinionRules = Rules;

/* ------------------------------------------------------------------ 3. UI */
const KEY = 'ld.minion.v1';
const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
const SLOTS = ['head','face','neck','hands','back'];
const esc = t => String(t).replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const cap = t => t.charAt(0).toUpperCase() + t.slice(1);
const $ = (sel, root = document) => root.querySelector(sel);

function load() {
  try { const s = JSON.parse(localStorage.getItem(KEY)); if (s && s.v === 1) return {...Rules.initialState(), ...s}; } catch (e) {}
  return Rules.initialState();
}
let state = load();
const save = () => { try { localStorage.setItem(KEY, JSON.stringify(state)); } catch (e) {} };

const nameOf = t => S.meta[t]?.name || cap(t);
const colorOf = t => S.meta[t]?.color || '#7FFFD4';
function safeForm(type, form) {
  const order = ['scrawny','toned','buff','swole','legend'];
  for (let i = order.indexOf(form); i >= 0; i--) if (S.hasForm(type, order[i])) return order[i];
  return 'scrawny';
}
const accById = id => S.accessories.find(a => a.id === id);

/* --- canvas registry: every minion canvas re-renders on each idle frame */
const sprites = new Map();   // canvas -> () => {type, form, mood, equipped}
let frame = 0;
function paint(cv) {
  const d = sprites.get(cv)?.(); if (!d) return;
  const css = cv.clientWidth || +cv.dataset.size || 128;
  const scale = Math.max(1, Math.round(css * (devicePixelRatio || 1) / S.GRID));
  try { S.render(cv, {type:d.type, form:safeForm(d.type, d.form), frame:d.still ? 0 : frame, mood:d.mood || 'happy', equipped:d.equipped || {}, scale}); }
  catch (e) { console.warn('minion render failed', e); }
}
function bind(cv, fn) { sprites.set(cv, fn); paint(cv); }
function paintAll() { for (const cv of sprites.keys()) { if (!cv.isConnected) sprites.delete(cv); else if (cv.offsetParent) paint(cv); } }
if (!reduce) setInterval(() => { if (document.hidden) return; frame ^= 1; paintAll(); }, 520);

const descActive = () => state.active && ({type:state.active.type, form:Rules.formForLevel(state.active.level),
  mood:state.active.tired ? 'tired' : 'happy', equipped:state.active.equipped});
const descRetired = id => () => { const r = state.retired.find(x => x.id === id); return r && {type:r.type, form:'legend', equipped:r.equipped}; };

function icon(kind, cls = 'px-ico') {
  const cv = document.createElement('canvas'); cv.className = cls; cv.setAttribute('aria-hidden', 'true');
  try { S.renderIcon(cv, kind, 3); } catch (e) {}
  return cv;
}
function drawEgg(cv) {   // our own egg; not part of the sprite contract
  const P = ['....XXXX....','...XoooXX...','..XoooooXX..','.XoooooooXX.','.Xoo##oooXX.','XoooooooooXX','Xooooo##ooXX','XoooooooooXX','Xo##oooooXXX','.XoooooooXX.','.XXoooooXXX.','..XXXXXXXX..'];
  const s = 6; cv.width = 12*s; cv.height = 12*s; const x = cv.getContext('2d');
  P.forEach((row, j) => [...row].forEach((c, i) => { if (c === '.') return;
    x.fillStyle = c === 'X' ? '#5fd6b0' : c === '#' ? '#8b6cff' : '#e9fff7'; x.fillRect(i*s, j*s, s, s); }));
}

/* --- live region + pops */
let live;
function announce(msg) { if (!msg) return; live.textContent = ''; setTimeout(() => { live.textContent = msg; }, 30); }
function pop(host, text, cls = '') {
  if (!host) return; const el = document.createElement('span');
  el.className = 'mn-pop ' + cls; el.textContent = text; el.setAttribute('aria-hidden', 'true'); host.appendChild(el);
  setTimeout(() => el.remove(), reduce ? 1400 : 1500);
}
function flash(el, cls) { if (!el) return; el.classList.remove(cls); void el.offsetWidth; el.classList.add(cls); setTimeout(() => el.classList.remove(cls), 900); }

/* --- re-render preserving focus (by data-fk) */
function setHTML(el, html) {
  const fk = el.contains(document.activeElement) ? document.activeElement.dataset.fk : null;
  el.innerHTML = html;
  if (fk) { const t = el.querySelector(`[data-fk="${CSS.escape(fk)}"]`); if (t && !t.disabled) t.focus(); else el.closest('[tabindex],section,.glass')?.focus?.(); }
}

/* ================================================================ dashboard tile */
const tile = $('#streak-tile');
function renderTile() {
  if (!tile) return;
  const n = $('#streak-n'), m = state.active;
  n.dataset.n = state.streak;
  if (tile.dataset.counted || reduce) n.textContent = state.streak;
  const cv = $('.st-mini canvas', tile), foot = $('.st-foot', tile);
  if (m) {
    const form = Rules.formForLevel(m.level);
    tile.classList.remove('is-empty');
    bind(cv, descActive);
    foot.innerHTML = `<span class="st-lv">LV ${m.level} · ${form.toUpperCase()}</span>
      <span class="st-gains"><span class="st-coin"></span><b>${state.gains}</b></span>
      <span class="st-bar" aria-hidden="true"><i style="width:${(m.level / Rules.MAX_LEVEL * 100).toFixed(1)}%"></i></span>`;
    tile.setAttribute('aria-label', `Weekly streak ${state.streak} ${state.streak === 1 ? 'week' : 'weeks'}. ${nameOf(m.type)}, level ${m.level} ${form}${m.tired ? ', tired' : ''}. ${state.gains} Gains. Open minion page`);
  } else {
    tile.classList.add('is-empty');
    sprites.delete(cv); drawEgg(cv);
    foot.innerHTML = `<span class="st-cta">${state.started ? 'Pick next minion' : 'Choose your minion'} <span aria-hidden="true">&rarr;</span></span>`;
    tile.setAttribute('aria-label', `Weekly streak ${state.streak} weeks. ${state.started ? 'Pick your next minion' : 'Choose your minion'}`);
  }
  const coin = $('.st-coin', tile); if (coin) coin.replaceWith(icon('gains', 'px-ico st-coin'));
}
if (tile) {
  // let the page's count-up run once, then we write the number directly
  new IntersectionObserver((es, io) => es.forEach(e => { if (e.isIntersecting) { io.disconnect(); setTimeout(() => { tile.dataset.counted = 1; }, 1300); } }), {threshold:.6}).observe($('#streak-n'));
}

/* ================================================================ minion page */
document.body.insertAdjacentHTML('beforeend', `
<div class="mp C" id="minion-page" hidden>
  <div class="mp-top">
    <button type="button" class="mn-btn mn-back" data-act="back"><span aria-hidden="true">&larr;</span> Dashboard</button>
    <h1 class="mp-title" tabindex="-1">Your minion</h1>
    <p class="mp-gains" aria-label="Gains balance"><span class="mp-gains-ico"></span><b class="mp-gains-n">0</b><span class="mp-gains-l">Gains</span></p>
  </div>
  <div class="mp-grid">
    <section class="glass mp-hero" aria-labelledby="mp-name">
      <div class="gym">
        <canvas class="gym-bg" aria-hidden="true"></canvas>
        <canvas class="gym-minion px" aria-hidden="true" data-size="200"></canvas>
        <div class="gym-egg" hidden><canvas class="px" aria-hidden="true"></canvas><button type="button" class="mn-btn mn-primary" data-act="open-picker">Choose your minion</button></div>
        <div class="gym-pops" aria-hidden="true"></div>
        <p class="gym-dressing" hidden></p>
      </div>
      <div class="mp-stats"></div>
    </section>
    <div class="mp-side">
      <section class="glass mp-week" aria-labelledby="mp-week-h"></section>
      <section class="glass mp-demo" aria-labelledby="mp-demo-h">
        <h2 id="mp-demo-h"><span class="demo-chip">Demo</span> Simulate weeks</h2>
        <p class="mp-sub">Not part of the real app. Use these to watch the full loop.</p>
        <div class="demo-grid">
          <button type="button" class="mn-btn" data-act="hit">Week: goal hit</button>
          <button type="button" class="mn-btn" data-act="miss">Week: missed</button>
          <button type="button" class="mn-btn" data-act="session">Log a session</button>
          <button type="button" class="mn-btn" data-act="pb">Log a PB (+10)</button>
          <button type="button" class="mn-btn" data-act="gains">+100 Gains</button>
          <button type="button" class="mn-btn mn-danger" data-act="reset">Reset demo</button>
        </div>
      </section>
      <section class="glass mp-miles" aria-labelledby="mp-miles-h"><h2 id="mp-miles-h">Milestones</h2><ul class="miles"></ul></section>
    </div>
    <section class="glass mp-store" aria-labelledby="mp-store-h">
      <h2 id="mp-store-h" class="vh">Shop and wardrobe</h2>
      <div class="tabs" role="tablist" aria-label="Shop and wardrobe">
        <button type="button" role="tab" id="tab-shop" aria-controls="panel-shop" aria-selected="true">Shop</button>
        <button type="button" role="tab" id="tab-wardrobe" aria-controls="panel-wardrobe" aria-selected="false" tabindex="-1">Wardrobe</button>
      </div>
      <div class="store-target"></div>
      <div role="tabpanel" id="panel-shop" aria-labelledby="tab-shop" tabindex="0" class="panel"></div>
      <div role="tabpanel" id="panel-wardrobe" aria-labelledby="tab-wardrobe" tabindex="0" class="panel" hidden></div>
    </section>
    <section class="glass mp-trophy" aria-labelledby="mp-trophy-h"><h2 id="mp-trophy-h">Trophy Gym</h2><p class="mp-sub">Legends retire here. Tap one to dress it from your wardrobe.</p><div class="shelf"></div></section>
  </div>
  <div class="mn-live vh" aria-live="polite" role="status"></div>
</div>
<dialog class="mn-dialog mn-picker" aria-labelledby="pk-h" aria-describedby="pk-sub">
  <form method="dialog" class="pk-form">
    <h2 id="pk-h">Choose your minion</h2>
    <p id="pk-sub" class="mp-sub"></p>
    <fieldset class="pk-grid"><legend class="vh">Minion</legend></fieldset>
    <fieldset class="pk-goal"><legend>Weekly goal <span class="mp-sub">sessions per week</span></legend><div class="pk-goals"></div></fieldset>
    <div class="pk-actions">
      <button type="button" class="mn-btn" data-act="pk-cancel">Not now</button>
      <button type="submit" class="mn-btn mn-primary" value="ok" disabled>Hatch</button>
    </div>
  </form>
</dialog>
<dialog class="mn-dialog mn-legend" aria-labelledby="lg-h">
  <div class="lg-confetti" aria-hidden="true"></div>
  <canvas class="lg-minion px" aria-hidden="true" data-size="192"></canvas>
  <h2 id="lg-h">Legend!</h2>
  <p class="lg-text mp-sub"></p>
  <button type="button" class="mn-btn mn-primary" data-act="lg-next">Retire to Trophy Gym &amp; pick next</button>
</dialog>`);

const page = $('#minion-page'), picker = $('.mn-picker'), legendDlg = $('.mn-legend');
live = $('.mn-live', page);
$('.mp-gains-ico', page).replaceWith(icon('gains', 'px-ico mp-gains-ico'));
const gymBg = $('.gym-bg', page), gymMinion = $('.gym-minion', page), gymPops = $('.gym-pops', page), hero = $('.mp-hero', page);
try { S.renderGym(gymBg, {width:160, height:90, scale:4}); } catch (e) { console.warn('renderGym failed', e); }
drawEgg($('.gym-egg canvas', page));

let dressTarget = 'active';   // UI-only: which minion the wardrobe dresses
const targetMinion = () => dressTarget === 'active' ? state.active : state.retired.find(r => r.id === dressTarget);
const targetDesc = () => dressTarget === 'active' ? descActive() : descRetired(dressTarget)();

function renderHero() {
  const m = targetMinion(), egg = $('.gym-egg', page), dressing = $('.gym-dressing', page);
  egg.hidden = !!m; gymMinion.hidden = !m;
  $('.gym-egg button', page).textContent = state.started ? 'Pick your next minion' : 'Choose your minion';
  if (m) bind(gymMinion, targetDesc); else sprites.delete(gymMinion);
  dressing.hidden = dressTarget === 'active';
  if (dressTarget !== 'active' && m) dressing.innerHTML = `Dressing legend ${esc(nameOf(m.type))}`;
  const a = state.active, st = $('.mp-stats', page);
  if (!a) {
    setHTML(st, `<h2 id="mp-name" class="mp-name">${state.started ? 'Your legend retired' : 'No minion yet'}</h2>
      <p class="mp-sub">${state.started ? `Streak carries on: ${state.streak} weeks. Pick a new minion to start at level 1.` : 'Pick one of six minions. It grows every week you hit your goal.'}</p>`);
    return;
  }
  const form = Rules.formForLevel(a.level), toL = Math.min(state.streak, Rules.LEGEND_STREAK);
  setHTML(st, `
    <h2 id="mp-name" class="mp-name">${esc(nameOf(a.type))} <span class="mp-form" style="--mc:${colorOf(a.type)}">${form}</span>${a.tired ? '<span class="mp-tired">tired</span>' : ''}</h2>
    <p class="mp-sub">${cap(a.type)} minion${a.tired ? ' · missed last week, hit your goal to perk it up' : ''}</p>
    <div class="meter"><div class="meter-row"><span>Level</span><b class="px-t">${a.level}/${Rules.MAX_LEVEL}</b></div>
      <div class="pxbar" role="progressbar" aria-label="Level" aria-valuemin="1" aria-valuemax="${Rules.MAX_LEVEL}" aria-valuenow="${a.level}"><i style="width:${a.level / Rules.MAX_LEVEL * 100}%"></i></div>
      <div class="ticks" aria-hidden="true"><span>Scrawny</span><span>Toned</span><span>Buff</span><span>Swole</span></div></div>
    <div class="meter"><div class="meter-row"><span>Streak <b class="px-t">${state.streak}</b>/${Rules.LEGEND_STREAK} to Legend</span><span class="mp-sub">${a.level < 12 ? 'also needs LV 12' : 'LV 12 reached'}</span></div>
      <div class="pxbar pxbar-legend" role="progressbar" aria-label="Streak towards Legend" aria-valuemin="0" aria-valuemax="${Rules.LEGEND_STREAK}" aria-valuenow="${toL}"><i style="width:${toL / Rules.LEGEND_STREAK * 100}%"></i></div></div>`);
}

function renderWeek() {
  const el = $('.mp-week', page), g = state.goal, shown = state.pendingGoal ?? g, done = Math.min(state.weekSessions, g);
  setHTML(el, `<h2 id="mp-week-h">Week ${state.weekNo} <span class="mp-sub">Mon to Sun</span></h2>
    <div class="meter"><div class="meter-row"><span><b class="big-n">${state.weekSessions}</b>/${g} sessions</span><span class="mp-sub">${state.weekSessions >= g ? 'Goal hit' : `${g - state.weekSessions} to go`}</span></div>
      <div class="dots" aria-hidden="true">${Array.from({length:g}, (_, i) => `<i class="${i < done ? 'on' : ''}"></i>`).join('')}</div></div>
    <div class="goal-edit"><span id="goal-l">Weekly goal</span>
      <div class="stepper" role="group" aria-labelledby="goal-l">
        <button type="button" class="mn-btn sq" data-act="goal-dec" data-fk="goal-dec" aria-label="Lower weekly goal" ${shown <= Rules.GOAL_MIN ? 'disabled' : ''}>&minus;</button>
        <output aria-live="polite">${shown}</output>
        <button type="button" class="mn-btn sq" data-act="goal-inc" data-fk="goal-inc" aria-label="Raise weekly goal" ${shown >= Rules.GOAL_MAX ? 'disabled' : ''}>+</button>
      </div></div>
    ${state.pendingGoal != null ? `<p class="pending"><span class="pend-dot" aria-hidden="true"></span>${state.pendingGoal} a week applies from next week (this week stays ${g}). <button type="button" class="linkish" data-act="goal-undo" data-fk="goal-undo">Keep ${g}</button></p>` : ''}`);
}

let tab = 'shop';
function renderStore() {
  const tgt = targetMinion(), tdesc = targetDesc();
  setHTML($('.store-target', page), dressTarget !== 'active' && tgt
    ? `<p class="dress-note">Dressing <b>${esc(nameOf(tgt.type))}</b> (Legend). <button type="button" class="linkish" data-act="dress-active" data-fk="dress-active">${state.active ? 'Back to ' + esc(nameOf(state.active.type)) : 'Done'}</button></p>` : '');
  const groups = SLOTS.map(slot => [slot, S.accessories.filter(a => a.slot === slot)]).filter(g => g[1].length);
  const shop = groups.map(([slot, items]) => `<div class="slot"><h3>${cap(slot)}</h3><ul class="items">${items.map(a => {
    const owned = state.owned.includes(a.id), short = a.price - state.gains;
    return `<li class="item${owned ? ' owned' : ''}"><canvas class="px item-pv" data-acc="${a.id}" data-size="64" aria-hidden="true"></canvas>
      <span class="item-n">${esc(a.name)}</span><span class="item-p"><span class="coin-s" aria-hidden="true"></span>${a.price}</span>
      ${owned ? `<span class="tag-owned">Owned</span>` : `<button type="button" class="mn-btn sm" data-act="buy" data-id="${a.id}" data-fk="buy-${a.id}" ${short > 0 ? 'aria-disabled="true"' : ''} aria-label="Buy ${esc(a.name)} for ${a.price} Gains${short > 0 ? `, need ${short} more` : ''}">${short > 0 ? `Need ${short}` : 'Buy'}</button>`}</li>`; }).join('')}</ul></div>`).join('');
  setHTML($('#panel-shop', page), shop || '<p class="mp-sub">The shop is empty.</p>');
  const own = groups.map(([slot, items]) => [slot, items.filter(a => state.owned.includes(a.id))]).filter(g => g[1].length);
  setHTML($('#panel-wardrobe', page), !tgt ? '<p class="mp-sub">Pick a minion to dress it.</p>' : own.length
    ? `<p class="mp-sub">Shared by all your minions, legends included. One item per slot.</p>` + own.map(([slot, items]) => `<div class="slot"><h3>${cap(slot)}</h3><ul class="items">${items.map(a => {
      const on = tgt.equipped?.[slot] === a.id;
      return `<li class="item${on ? ' on' : ''}"><canvas class="px item-pv" data-acc="${a.id}" data-size="64" aria-hidden="true"></canvas><span class="item-n">${esc(a.name)}</span>
        <button type="button" class="mn-btn sm${on ? ' mn-on' : ''}" data-act="equip" data-id="${a.id}" data-slot="${slot}" data-fk="eq-${a.id}" aria-pressed="${on}">${on ? 'Equipped' : 'Equip'}</button></li>`; }).join('')}</ul></div>`).join('')
    : `<p class="mp-sub">Nothing here yet. Buy something in the Shop; it lands here for every minion to wear.</p>`);
  page.querySelectorAll('.item-pv').forEach(cv => {
    const a = accById(cv.dataset.acc);
    bind(cv, () => { const d = targetDesc() || {type:S.types[0], form:'toned'}; return {...d, still:true, mood:'happy', equipped:{...(d.equipped || {}), [a.slot]:a.id}}; });
  });
  page.querySelectorAll('.coin-s').forEach(c => c.replaceWith(icon('gains', 'px-ico coin-s')));
}

function renderMiles() {
  setHTML($('.miles', page), Rules.MILESTONES.map(m => {
    const got = state.earned.includes(m.id), p = Math.min(Rules.progressOf(state, m.kind), m.at);
    return `<li class="${got ? 'got' : ''}"><span class="mi-ico" data-k="${got ? 'trophy' : 'lock'}"></span><span class="mi-n">${m.name}<span class="mp-sub">${got ? 'Earned' : `${p}/${m.at}${m.kind === 'volume' ? ' t' : ''}`}</span></span><span class="mi-r">+${m.reward}</span></li>`;
  }).join(''));
  page.querySelectorAll('.mi-ico').forEach(s => s.replaceWith(icon(s.dataset.k, 'px-ico mi-ico')));
}

function renderShelf() {
  const shelf = $('.shelf', page);
  setHTML(shelf, state.retired.length ? `<ul class="legends">${state.retired.map(r => `<li><button type="button" class="legend-b${dressTarget === r.id ? ' sel' : ''}" data-act="dress" data-id="${r.id}" data-fk="lg-${r.id}" aria-pressed="${dressTarget === r.id}" aria-label="Dress ${esc(nameOf(r.type))}, legend retired week ${r.retiredWeek}">
      <canvas class="px" data-size="64" aria-hidden="true"></canvas><span>${esc(nameOf(r.type))}</span></button></li>`).join('')}</ul>`
    : `<p class="shelf-empty">No legends yet. Reach LV 12 and a 20-week streak.</p>`);
  shelf.querySelectorAll('.legend-b').forEach(b => bind($('canvas', b), descRetired(b.dataset.id)));
}

function renderTop() { $('.mp-gains-n', page).textContent = state.gains; }
function renderAll() {
  if (dressTarget !== 'active' && !state.retired.some(r => r.id === dressTarget)) dressTarget = 'active';
  renderTile(); renderTop(); renderHero(); renderWeek(); renderStore(); renderMiles(); renderShelf();
  const noMinion = !state.active;
  ['hit','miss'].forEach(a => { const b = $(`[data-act="${a}"]`, page); b.disabled = noMinion; });
}

/* --- feedback for rule events */
function feedback(events) {
  const msgs = [], gainsEl = $('.mp-gains', page);
  let delay = 0; const later = fn => { const d = delay; delay += reduce ? 0 : 260; setTimeout(fn, d); };
  for (const e of events) {
    const nm = state.active ? nameOf(state.active.type) : 'Your minion';
    if (e.type === 'gains') { msgs.push(`+${e.amount} Gains (${e.reason}).`); later(() => { pop(gainsEl, `+${e.amount}`, 'p-gains'); pop(gymPops, `+${e.amount} GAINS`, 'p-gains'); flash(gainsEl, 'bump'); }); }
    else if (e.type === 'levelUp') {
      msgs.push(`${nm} levelled up to LV ${e.to}.` + (e.formTo !== e.formFrom ? ` Now ${e.formTo}!` : ''));
      later(() => { flash(hero, 'lvl-flash'); pop(gymPops, 'LV UP!', 'p-lv'); if (e.formTo !== e.formFrom) setTimeout(() => pop(gymPops, e.formTo.toUpperCase() + '!', 'p-form'), reduce ? 0 : 350); });
    }
    else if (e.type === 'levelDown') { msgs.push(`${nm} lost a level: LV ${e.to}.`); later(() => { flash(hero, 'lvl-down'); pop(gymPops, '-1 LV', 'p-down'); }); }
    else if (e.type === 'streakReset') { msgs.push(e.from ? `Week missed. Streak reset from ${e.from} to 0.` : 'Another missed week.'); if (e.from) later(() => pop(gymPops, 'STREAK 0', 'p-down')); }
    else if (e.type === 'buffer') { msgs.push(`Buffer week: no level lost, but ${nm} is tired.`); later(() => pop(gymPops, 'zZz', 'p-tired')); }
    else if (e.type === 'floor') { msgs.push(`${nm} is already at LV 1.`); later(() => pop(gymPops, 'zZz', 'p-tired')); }
    else if (e.type === 'milestone') { msgs.push(`Milestone: ${e.name}!`); later(() => pop(gymPops, e.name.toUpperCase(), 'p-mile')); }
    else if (e.type === 'goal') msgs.push(`New weekly goal: ${e.goal} sessions.`);
    else if (e.type === 'goalSet') msgs.push(e.pending ? `Goal of ${e.goal} applies from next week.` : `Weekly goal: ${e.goal}.`);
    else if (e.type === 'bought') { msgs.push(`Bought ${e.name}. It is in your wardrobe.`); later(() => pop(gainsEl, `-${e.price}`, 'p-down')); }
    else if (e.type === 'equip') { const a = e.id && accById(e.id); msgs.push(a ? `Equipped ${a.name}.` : `Took off ${e.slot} item.`); later(() => flash(hero, 'equip-pop')); }
    else if (e.type === 'session') msgs.push(`Session logged: ${e.n} this week.`);
    else if (e.type === 'error') { msgs.push(e.msg); }
    else if (e.type === 'picked') { msgs.push(`${nameOf(e.minionType)} hatched! Level 1.`); later(() => { flash(hero, 'lvl-flash'); pop(gymPops, 'HATCHED!', 'p-lv'); }); }
  }
  announce(msgs.join(' '));
  const lg = events.find(e => e.type === 'legend');
  if (lg) setTimeout(() => openLegend(lg.minion), reduce ? 0 : 900);
}
function apply(result) {
  state = result.state; save(); renderAll(); feedback(result.events);
  const err = result.events.find(e => e.type === 'error'); if (err) flash($('.mp-gains', page), 'shake');
}

/* --- legend dialog */
const lgCanvas = $('.lg-minion', legendDlg);
function openLegend(r) {
  $('.lg-text', legendDlg).textContent = `${nameOf(r.type)} hit LV 12 with a ${r.streak}-week streak and became a Legend. It retires to the Trophy Gym, keeps its outfit, and can still wear anything from your wardrobe. Your streak carries on.`;
  bind(lgCanvas, () => ({type:r.type, form:'legend', equipped:r.equipped}));
  const conf = $('.lg-confetti', legendDlg); conf.innerHTML = reduce ? '' : Array.from({length:28}, (_, i) =>
    `<i style="--x:${(i * 37) % 100}%;--d:${(i % 7) * 90}ms;--c:${['#7FFFD4','#c9f364','#8b6cff','#ffd23f'][i % 4]}"></i>`).join('');
  legendDlg.showModal(); trapFocus(legendDlg);
  $('[data-act="lg-next"]', legendDlg).focus();
}
function closeLegend() { if (legendDlg.open) legendDlg.close(); }
legendDlg.addEventListener('close', () => { if (!state.active && isOpen()) openPicker(); });

/* --- picker dialog */
let pkType = null, pkGoal = 3;
function openPicker() {
  if (picker.open || state.active) return;
  const first = !state.started;
  pkType = null; pkGoal = state.goal;
  $('#pk-h', picker).textContent = first ? 'Choose your minion' : 'Pick your next minion';
  $('#pk-sub', picker).textContent = first ? 'It grows one level every week you hit your goal. Miss a week and it gets tired.'
    : `Your legend is in the Trophy Gym. Your ${state.streak}-week streak carries on; the new minion starts at LV 1.`;
  const grid = $('.pk-grid', picker);
  grid.innerHTML = '<legend class="vh">Minion</legend>' + S.types.map(t => `<label class="pk-opt" style="--mc:${colorOf(t)}">
    <input type="radio" name="pk-type" value="${t}"><canvas class="px" data-size="96" aria-hidden="true"></canvas>
    <span class="pk-n">${esc(nameOf(t))}</span><span class="pk-m">${cap(t)}</span></label>`).join('');
  grid.querySelectorAll('.pk-opt').forEach(l => { const t = $('input', l).value; bind($('canvas', l), () => ({type:t, form:'toned'})); });
  const gf = $('.pk-goal', picker); gf.hidden = !first;
  $('.pk-goals', picker).innerHTML = Array.from({length:6}, (_, i) => i + 2).map(n =>
    `<label class="pk-g"><input type="radio" name="pk-goal" value="${n}" ${n === pkGoal ? 'checked' : ''}><span>${n}</span></label>`).join('');
  updatePickBtn();
  picker.showModal(); trapFocus(picker);
  $('input[name="pk-type"]', picker).focus();
}
function updatePickBtn() { const b = $('[type="submit"]', picker); b.disabled = !pkType; b.textContent = pkType ? `Hatch ${nameOf(pkType)}` : 'Pick a minion'; }
picker.addEventListener('change', e => {
  if (e.target.name === 'pk-type') { pkType = e.target.value; updatePickBtn(); }
  if (e.target.name === 'pk-goal') pkGoal = +e.target.value;
});
picker.addEventListener('submit', e => {
  e.preventDefault(); if (!pkType) return;
  picker.close(); dressTarget = 'active';
  page.scrollTop = 0;
  apply(Rules.pick(state, pkType, pkGoal));
  $('.mp-title', page).focus({preventScroll:true});
});

function trapFocus(dlg) {
  if (dlg.dataset.trap) return; dlg.dataset.trap = 1;
  dlg.addEventListener('keydown', e => {
    if (e.key !== 'Tab') return;
    const f = [...dlg.querySelectorAll('button:not([disabled]),input:not([disabled]),[tabindex]:not([tabindex="-1"])')]
      .filter(el => el.offsetParent && !(el.type === 'radio' && !el.checked && dlg.querySelector(`input[name="${el.name}"]:checked`)));
    if (!f.length) return; const a = f[0], z = f[f.length - 1];
    if (e.shiftKey && document.activeElement === a) { e.preventDefault(); z.focus(); }
    else if (!e.shiftKey && document.activeElement === z) { e.preventDefault(); a.focus(); }
  });
}

/* --- routing: #minion */
const dashParts = () => [...document.querySelectorAll('body > *')].filter(el => el !== page && el.tagName !== 'SCRIPT' && el.tagName !== 'DIALOG');
let savedScroll = 0, cameFromDash = false;
const isOpen = () => !page.hidden;
function route() {
  const want = location.hash === '#minion';
  if (want === isOpen()) return;
  if (want) {
    savedScroll = scrollY;
    page.hidden = false; document.documentElement.classList.add('mp-lock');
    dashParts().forEach(el => el.inert = true);
    renderAll(); page.scrollTop = 0;
    $('.mp-title', page).focus({preventScroll:true});
    if (!state.active && !legendDlg.open) setTimeout(openPicker, reduce ? 0 : 250);
  } else {
    if (picker.open) picker.close(); closeLegend();
    page.hidden = true; document.documentElement.classList.remove('mp-lock');
    dashParts().forEach(el => el.inert = false);
    renderTile();
    scrollTo(0, savedScroll); requestAnimationFrame(() => scrollTo(0, savedScroll));
    tile?.focus({preventScroll:true});
  }
}
function closePage() {
  if (cameFromDash) history.back();
  else { history.replaceState(null, '', location.pathname + location.search); route(); }
}
tile?.addEventListener('click', e => { e.preventDefault(); if (!isOpen()) { cameFromDash = true; savedScroll = scrollY; history.pushState(null, '', '#minion'); route(); } });
addEventListener('hashchange', route);
addEventListener('popstate', () => { route(); if (!isOpen()) cameFromDash = false; });
document.addEventListener('keydown', e => {
  if (e.key === 'Escape' && isOpen() && !picker.open && !legendDlg.open) { e.preventDefault(); closePage(); }
});

/* --- tabs */
const tabs = [...page.querySelectorAll('[role="tab"]')];
function selectTab(name, focus) {
  tab = name;
  tabs.forEach(t => { const on = t.id === 'tab-' + name; t.setAttribute('aria-selected', on); t.tabIndex = on ? 0 : -1; if (on && focus) t.focus(); });
  $('#panel-shop', page).hidden = name !== 'shop'; $('#panel-wardrobe', page).hidden = name !== 'wardrobe';
  paintAll();
}
tabs.forEach(t => t.addEventListener('click', () => selectTab(t.id.slice(4))));
$('.tabs', page).addEventListener('keydown', e => {
  if (e.key === 'ArrowRight' || e.key === 'ArrowLeft' || e.key === 'Home' || e.key === 'End') { e.preventDefault(); selectTab(tab === 'shop' ? 'wardrobe' : 'shop', true); }
});

/* --- actions */
let resetArmed = 0;
document.addEventListener('click', e => {
  const b = e.target.closest('[data-act]'); if (!b || !(page.contains(b) || picker.contains(b) || legendDlg.contains(b))) return;
  const act = b.dataset.act;
  if (act === 'back') closePage();
  else if (act === 'hit') apply(Rules.hitWeek(state));
  else if (act === 'miss') apply(Rules.missWeek(state));
  else if (act === 'session') apply(Rules.logSession(state));
  else if (act === 'pb') apply(Rules.logPB(state));
  else if (act === 'gains') apply(Rules.addGains(state, 100));
  else if (act === 'reset') {
    if (Date.now() - resetArmed < 4000) {
      resetArmed = 0; b.textContent = 'Reset demo'; localStorage.removeItem(KEY);
      state = Rules.initialState(); dressTarget = 'active'; renderAll(); announce('Demo reset.'); openPicker();
    } else { resetArmed = Date.now(); b.textContent = 'Tap again to reset'; setTimeout(() => { if (Date.now() - resetArmed >= 3900) b.textContent = 'Reset demo'; }, 4000); }
  }
  else if (act === 'goal-inc' || act === 'goal-dec') apply(Rules.setGoal(state, (state.pendingGoal ?? state.goal) + (act === 'goal-inc' ? 1 : -1)));
  else if (act === 'goal-undo') apply(Rules.setGoal(state, state.goal));
  else if (act === 'buy') apply(Rules.buy(state, b.dataset.id, S.accessories));
  else if (act === 'equip') {
    const tgt = targetMinion(); const on = tgt?.equipped?.[b.dataset.slot] === b.dataset.id;
    apply(Rules.equip(state, dressTarget, b.dataset.slot, on ? null : b.dataset.id));
  }
  else if (act === 'dress') {
    dressTarget = dressTarget === b.dataset.id ? 'active' : b.dataset.id; renderAll(); selectTab('wardrobe');
    const m = targetMinion(); announce(dressTarget === 'active' ? 'Dressing your active minion.' : `Dressing legend ${nameOf(m.type)}. Use the Wardrobe.`);
    if (dressTarget !== 'active') hero.scrollIntoView({behavior: reduce ? 'auto' : 'smooth', block:'start'});
  }
  else if (act === 'dress-active') { dressTarget = 'active'; renderAll(); announce('Dressing your active minion.'); }
  else if (act === 'open-picker') openPicker();
  else if (act === 'pk-cancel') picker.close();
  else if (act === 'lg-next') closeLegend();
});

renderAll();
route();
})();
