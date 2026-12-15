/* LyfeDash muscle minion: streak-tile sprite + #minion page + picker/legend dialogs.
   Progress comes from real workouts (LD.minionRules.derive); only choices live in settings (localStorage 'ld.minion.v2').
   API:
     LD.minion.mountTile(slotEl, model)  render sprite, level bar and Gains into slotEl; whole tile opens #minion
     LD.minion.update(model)             feed new data without a slot (re-renders the page if open)
     LD.minion.streak(model)             number: goal-week streak for that model (coerces to the last one seen)
     LD.minion.streakFor(model)          streak for a given model (no side effects)
     LD.minion.open() / close()
   ?minion-demo in the URL adds demo controls that simulate weeks on top of real data (kept apart from real settings). */
(function () {
  'use strict';
  if (typeof window === 'undefined' || typeof document === 'undefined') return;
  var LD = (window.LD = window.LD || {});
  var S = LD.minionSprites, R = LD.minionRules;
  if (!S || !R) return;

  var KEY = 'ld.minion.v2', DEMO_KEY = 'ld.minion.demo.v2', SEEN_KEY = 'ld.minion.seenLegends';
  var demoOn = /[?&]minion-demo(?:[=&]|$)/.test(location.search);
  var mq = window.matchMedia ? matchMedia('(prefers-reduced-motion: reduce)') : { matches: false };
  var reduce = function () { return mq.matches; };
  var SLOTS = R.SLOTS;
  var esc = function (t) { return String(t == null ? '' : t).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); };
  var cap = function (t) { return t.charAt(0).toUpperCase() + t.slice(1); };
  var $ = function (sel, root) { return (root || document).querySelector(sel); };
  var $$ = function (sel, root) { return Array.prototype.slice.call((root || document).querySelectorAll(sel)); };
  var nameOf = function (t) { return (S.meta[t] && S.meta[t].name) || cap(t); };
  var colorOf = function (t) { return (S.meta[t] && S.meta[t].color) || '#7FFFD4'; };
  var accById = function (id) { return S.accessories.filter(function (a) { return a.id === id; })[0]; };
  var wk = function (n) { return n + (n === 1 ? ' week' : ' weeks'); };
  var dateOfKey = function (k) { var d = R.parseKey(k); return d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short' }); };

  // Pixel font, used sparingly (labels, numbers on the page). Added once.
  if (!$('link[data-mn-font]')) {
    var lk = document.createElement('link');
    lk.rel = 'stylesheet'; lk.href = 'https://fonts.googleapis.com/css2?family=Silkscreen&display=swap';
    lk.setAttribute('data-mn-font', '');
    document.head.appendChild(lk);
  }

  // ---------- storage ----------
  function readJSON(k) { try { return JSON.parse(localStorage.getItem(k)); } catch (e) { return null; } }
  function writeJSON(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) { /* private mode */ } }
  var settings = R.normalize(readJSON(KEY));
  var demo = null;
  if (demoOn) {
    demo = readJSON(DEMO_KEY);
    if (!demo || typeof demo !== 'object' || !demo.settings) demo = null;
    demo = demo || { settings: settings, offset: 0, fake: [], missWeeks: [], bonus: 0 };
    demo.settings = R.normalize(demo.settings);
  }
  function curSettings() { return demo ? demo.settings : settings; }
  function setSettings(s) {
    if (demo) { demo.settings = s; writeJSON(DEMO_KEY, demo); } else { settings = s; writeJSON(KEY, s); }
  }
  function saveDemo() { if (demo) writeJSON(DEMO_KEY, demo); }

  // ---------- derived state ----------
  var workouts = [], modelSeen = false, d = null;
  function simNow() { var n = new Date(); if (demo && demo.offset) n.setDate(n.getDate() + 7 * demo.offset); return n; }
  function inputWorkouts(ws) {
    ws = ws || workouts;
    if (!demo) return ws;
    var miss = demo.missWeeks;
    return ws.filter(function (w) { return w && w.start && miss.indexOf(R.weekKey(w.start)) < 0; })
      .concat(demo.fake.map(function (f) { return { start: new Date(f.start), volume: f.volume || 0, exercises: [{ pb: !!f.pb }] }; }));
  }
  function compute(ws, s) { return R.derive(ws, s, simNow(), { catalog: S.accessories, bonusGains: demo ? demo.bonus : 0 }); }
  function recompute() { var prev = d; d = compute(inputWorkouts(), curSettings()); return prev; }
  recompute();

  // ---------- sprites: one registry, one idle timer ----------
  var sprites = new Map(), frame = 0, timer = 0;
  function safeForm(type, form) {
    var order = S.forms;
    for (var i = order.indexOf(form); i >= 0; i--) if (S.hasForm(type, order[i])) return order[i];
    return 'scrawny';
  }
  function paint(cv) {
    var fn = sprites.get(cv), o = fn && fn();
    if (!o) return;
    var css = cv.clientWidth || +cv.getAttribute('data-size') || 96;
    var scale = Math.max(1, Math.round(css * (window.devicePixelRatio || 1) / S.GRID));
    try {
      S.render(cv, { type: o.type, form: safeForm(o.type, o.form), frame: (o.still || reduce()) ? 0 : frame, mood: o.mood || 'happy', equipped: o.equipped || {}, scale: scale });
    } catch (e) { /* a broken sprite never breaks the page */ }
  }
  function bind(cv, fn) { sprites.set(cv, fn); paint(cv); ensureTimer(); }
  function paintAll() {
    sprites.forEach(function (_, cv) { if (!cv.isConnected) sprites.delete(cv); else if (cv.offsetParent) paint(cv); });
  }
  function ensureTimer() {
    if (timer || reduce()) return;
    timer = setInterval(function () {
      if (document.hidden || reduce()) return;
      frame ^= 1; paintAll();
      if (!sprites.size) { clearInterval(timer); timer = 0; }
    }, 520);
  }
  if (mq.addEventListener) mq.addEventListener('change', function () { frame = 0; paintAll(); ensureTimer(); });

  var descActive = function () {
    var a = d.active;
    return a && { type: a.type, form: a.form, mood: a.tired ? 'tired' : 'happy', equipped: a.equipped };
  };
  var findRetired = function (id) { return d.retired.filter(function (r) { return r.id === id; })[0]; };
  var descRetired = function (id) { return function () { var r = findRetired(id); return r && { type: r.type, form: 'legend', equipped: r.equipped }; }; };

  function icon(kind, cls) {
    var cv = document.createElement('canvas');
    cv.className = cls || 'mn-ico'; cv.setAttribute('aria-hidden', 'true');
    try { S.renderIcon(cv, kind, 3); } catch (e) { /* ignore */ }
    return cv;
  }
  function drawEgg(cv) {
    var P = ['....XXXX....', '...XoooXX...', '..XoooooXX..', '.XoooooooXX.', '.Xoo##oooXX.', 'XoooooooooXX', 'Xooooo##ooXX', 'XoooooooooXX', 'Xo##oooooXXX', '.XoooooooXX.', '.XXoooooXXX.', '..XXXXXXXX..'];
    var s = 6; cv.width = 12 * s; cv.height = 12 * s;
    var x = cv.getContext && cv.getContext('2d'); if (!x) return;
    P.forEach(function (row, j) {
      row.split('').forEach(function (c, i) {
        if (c === '.') return;
        x.fillStyle = c === 'X' ? '#5fd6b0' : c === '#' ? '#8b6cff' : '#e9fff7';
        x.fillRect(i * s, j * s, s, s);
      });
    });
  }

  // ================================================================ streak tile
  var tileSlot = null;
  function tileLabel() {
    var a = d.active, st = 'Weekly streak ' + wk(d.streak) + '. ';
    if (!a) return st + (d.started ? 'Your legend retired: pick your next minion.' : 'Choose your minion.') + ' Opens the minion page';
    return st + nameOf(a.type) + ', level ' + a.level + ' of ' + R.MAX_LEVEL + ', ' + a.form + (a.tired ? ', tired' : '') + '. ' + d.balance + ' Gains. Opens the minion page';
  }
  function renderTile() {
    var slot = tileSlot;
    if (!slot || !slot.isConnected) return;
    slot.classList.add('mn-slot');
    var a = d.active, mini = document.createElement('span'), cv = document.createElement('canvas'), foot = document.createElement('span');
    mini.className = 'mn-mini' + (a ? '' : ' is-egg'); mini.setAttribute('aria-hidden', 'true');
    cv.className = 'mn-px'; cv.setAttribute('data-size', '128'); mini.appendChild(cv);
    foot.className = 'mn-foot'; foot.setAttribute('aria-hidden', 'true');
    if (a) {
      foot.innerHTML = '<span class="mn-lv">LV ' + a.level + ' · ' + esc(a.form.toUpperCase()) + '</span>' +
        '<span class="mn-tbar"><i style="width:' + (a.level / R.MAX_LEVEL * 100).toFixed(1) + '%"></i></span>' +
        '<span class="mn-tgains"><span class="mn-coin"></span><b>' + d.balance + '</b> Gains</span>';
    } else {
      foot.innerHTML = '<span class="mn-cta">' + (d.started ? 'Pick next minion' : 'Choose your minion') + ' <span>&rarr;</span></span>';
    }
    slot.replaceChildren(mini, foot);
    var coin = $('.mn-coin', foot); if (coin) coin.replaceWith(icon('gains', 'mn-ico mn-coin'));
    if (a) bind(cv, descActive); else { sprites.delete(cv); drawEgg(cv); }

    // The whole tile opens the page: one transparent button laid over it (re-used across renders).
    var host = slot.closest('.hl-cell, .glass, .card') || slot;
    host.classList.add('mn-host');
    var hit = null;
    for (var i = 0; i < host.children.length; i++) if (host.children[i].classList.contains('mn-hit')) hit = host.children[i];
    if (!hit) { hit = document.createElement('button'); hit.type = 'button'; hit.className = 'mn-hit'; host.appendChild(hit); }
    hit.onclick = function (e) { e.preventDefault(); openFromDash(); };
    hit.setAttribute('aria-label', tileLabel());
  }

  function setModel(model) {
    if (!model) return;
    workouts = Array.isArray(model.workouts) ? model.workouts : [];
    modelSeen = true;
    var prev = recompute();
    if (isOpen()) { renderAll(); feedback(prev, d, [], true); maybeDialogs(); }
  }

  // ================================================================ page
  var page = null, picker = null, legendDlg = null, live = null, hero = null, gymPops = null;
  var dressTarget = 'active', previewItem = null, tab = 'shop';

  function build() {
    if (page) return;
    var demoHtml = demo ? '<section class="card mp-card mp-demo" aria-labelledby="mp-demo-h">' +
      '<h3 id="mp-demo-h"><span class="mn-chip">Demo</span> Simulate weeks</h3>' +
      '<p class="mn-sub">Adds made-up weeks on top of your real workouts. Your real minion is not touched.</p>' +
      '<p class="mn-sub mp-demo-at"></p>' +
      '<div class="mn-demo-grid">' +
      '<button type="button" class="mn-btn" data-act="hit">Week: goal hit</button>' +
      '<button type="button" class="mn-btn" data-act="miss">Week: missed</button>' +
      '<button type="button" class="mn-btn" data-act="session">Log a session</button>' +
      '<button type="button" class="mn-btn" data-act="pb">Log a PB session</button>' +
      '<button type="button" class="mn-btn" data-act="gains">+100 Gains</button>' +
      '<button type="button" class="mn-btn mn-danger" data-act="reset">Reset demo</button>' +
      '</div></section>' : '';
    document.body.insertAdjacentHTML('beforeend',
      '<div class="mp" id="minion-page" role="region" aria-labelledby="mp-title" hidden>' +
      '<div class="mp-top">' +
      '<button type="button" class="mn-btn mn-back" data-act="back" aria-label="Back to dashboard"><span aria-hidden="true">&larr;</span> <span class="mn-back-l">Dashboard</span></button>' +
      '<h2 class="mp-title" id="mp-title" tabindex="-1">Your minion</h2>' +
      '<p class="mp-gains"><span class="mp-gains-ico"></span><b class="mp-gains-n">0</b><span class="mp-gains-l">Gains</span></p>' +
      '</div>' +
      '<div class="mp-grid">' +
      '<section class="card mp-card mp-hero" aria-labelledby="mp-name">' +
      '<div class="mn-gym"><canvas class="mn-gym-bg mn-px" aria-hidden="true"></canvas>' +
      '<canvas class="mn-gym-minion mn-px" aria-hidden="true" data-size="200"></canvas>' +
      '<div class="mn-gym-egg" hidden><canvas class="mn-px" aria-hidden="true"></canvas><button type="button" class="mn-btn mn-primary" data-act="open-picker">Choose your minion</button></div>' +
      '<div class="mn-gym-pops" aria-hidden="true"></div><p class="mn-gym-dressing" hidden></p></div>' +
      '<div class="mp-stats"></div></section>' +
      '<div class="mp-side">' +
      '<section class="card mp-card mp-week" aria-labelledby="mp-week-h"></section>' + demoHtml +
      '<section class="card mp-card mp-miles" aria-labelledby="mp-miles-h"><h3 id="mp-miles-h">Milestones</h3><ul class="mn-miles"></ul></section>' +
      '</div>' +
      '<section class="card mp-card mp-store" aria-labelledby="mp-store-h"><h3 id="mp-store-h" class="mn-vh">Shop and wardrobe</h3>' +
      '<div class="mn-tabs" role="tablist" aria-label="Shop and wardrobe">' +
      '<button type="button" role="tab" id="mn-tab-shop" aria-controls="mn-panel-shop" aria-selected="true">Shop</button>' +
      '<button type="button" role="tab" id="mn-tab-wardrobe" aria-controls="mn-panel-wardrobe" aria-selected="false" tabindex="-1">Wardrobe</button>' +
      '</div><div class="mn-store-target"></div>' +
      '<div role="tabpanel" id="mn-panel-shop" aria-labelledby="mn-tab-shop" tabindex="0" class="mn-panel"></div>' +
      '<div role="tabpanel" id="mn-panel-wardrobe" aria-labelledby="mn-tab-wardrobe" tabindex="0" class="mn-panel" hidden></div>' +
      '</section>' +
      '<section class="card mp-card mp-trophy" aria-labelledby="mp-trophy-h"><h3 id="mp-trophy-h">Trophy Gym</h3><p class="mn-sub">Legends retire here. Pick one to dress it from your wardrobe.</p><div class="mn-shelf"></div></section>' +
      '</div>' +
      '<div class="mn-vh" aria-live="polite" role="status" data-mn-live></div>' +
      '</div>' +
      '<dialog class="mn-dialog mn-picker" aria-labelledby="mn-pk-h" aria-describedby="mn-pk-sub">' +
      '<form method="dialog" class="mn-pk-form">' +
      '<h2 id="mn-pk-h">Choose your minion</h2><p id="mn-pk-sub" class="mn-sub"></p>' +
      '<fieldset class="mn-pk-grid"><legend class="mn-vh">Minion</legend></fieldset>' +
      '<fieldset class="mn-pk-goal"><legend>Weekly goal <span class="mn-sub">sessions per week, Monday to Sunday</span></legend><div class="mn-pk-goals"></div></fieldset>' +
      '<div class="mn-pk-actions"><button type="button" class="mn-btn" data-act="pk-cancel">Not now</button>' +
      '<button type="submit" class="mn-btn mn-primary" value="ok" disabled>Pick a minion</button></div>' +
      '</form></dialog>' +
      '<dialog class="mn-dialog mn-legend" aria-labelledby="mn-lg-h">' +
      '<div class="mn-confetti" aria-hidden="true"></div>' +
      '<canvas class="mn-lg-minion mn-px" aria-hidden="true" data-size="192"></canvas>' +
      '<h2 id="mn-lg-h">Legend!</h2><p class="mn-lg-text mn-sub"></p>' +
      '<button type="button" class="mn-btn mn-primary" data-act="lg-next">Retire to Trophy Gym</button>' +
      '</dialog>');
    page = $('#minion-page'); picker = $('.mn-picker'); legendDlg = $('.mn-legend');
    live = $('[data-mn-live]', page); hero = $('.mp-hero', page); gymPops = $('.mn-gym-pops', page);
    $('.mp-gains-ico', page).replaceWith(icon('gains', 'mn-ico mp-gains-ico'));
    try { S.renderGym($('.mn-gym-bg', page), { width: 160, height: 90, scale: 4 }); } catch (e) { /* ignore */ }
    drawEgg($('.mn-gym-egg canvas', page));

    page.addEventListener('click', onAction);
    picker.addEventListener('click', onAction);
    legendDlg.addEventListener('click', onAction);
    picker.addEventListener('change', function (e) {
      if (e.target.name === 'mn-pk-type') { pkType = e.target.value; updatePickBtn(); }
      if (e.target.name === 'mn-pk-goal') pkGoal = +e.target.value;
    });
    picker.addEventListener('submit', function (e) {
      e.preventDefault();
      if (!pkType) return;
      var r = R.adopt(curSettings(), pkType, pkGoal, simNow());
      picker.close();
      if (r.error) { announce(r.error); return; }
      pickDismissed = false;
      dressTarget = 'active';
      apply(r.settings, [nameOf(pkType) + ' hatched! Level 1.']);
      page.scrollTop = 0;
      $('.mp-title', page).focus({ preventScroll: true });
    });
    picker.addEventListener('cancel', function () { pickDismissed = true; });
    legendDlg.addEventListener('close', function () {
      writeJSON(SEEN_KEY, d.retired.length);
      if (d.needsPick && isOpen() && !pickDismissed) openPicker();
    });
    var tabs = $$('[role="tab"]', page);
    tabs.forEach(function (t) { t.addEventListener('click', function () { selectTab(t.id.slice(7)); }); });
    $('.mn-tabs', page).addEventListener('keydown', function (e) {
      if (['ArrowRight', 'ArrowLeft', 'Home', 'End'].indexOf(e.key) >= 0) { e.preventDefault(); selectTab(tab === 'shop' ? 'wardrobe' : 'shop', true); }
    });
    // Live preview: hovering or focusing an item shows it on the gym minion.
    var setPv = function (id) { if (previewItem === id) return; previewItem = id; paint($('.mn-gym-minion', page)); };
    page.addEventListener('pointerover', function (e) { var it = e.target.closest && e.target.closest('[data-pv]'); setPv(it ? it.getAttribute('data-pv') : null); });
    page.addEventListener('pointerleave', function () { setPv(null); });
    page.addEventListener('focusin', function (e) { var it = e.target.closest && e.target.closest('[data-pv]'); setPv(it ? it.getAttribute('data-pv') : null); });
  }

  function announce(msg) {
    if (!msg || !live) return;
    live.textContent = '';
    setTimeout(function () { live.textContent = msg; }, 30);
  }
  function pop(host, text, cls) {
    if (!host) return;
    var el = document.createElement('span');
    el.className = 'mn-pop ' + (cls || ''); el.textContent = text; el.setAttribute('aria-hidden', 'true');
    host.appendChild(el);
    setTimeout(function () { el.remove(); }, 1500);
  }
  function flash(el, cls) {
    if (!el || reduce()) return;
    el.classList.remove(cls); void el.offsetWidth; el.classList.add(cls);
    setTimeout(function () { el.classList.remove(cls); }, 900);
  }
  // Re-render keeping focus on the same control (matched by data-fk).
  function setHTML(el, html) {
    var ae = document.activeElement, fk = el.contains(ae) && ae.getAttribute ? ae.getAttribute('data-fk') : null;
    el.innerHTML = html;
    if (fk) {
      var t = el.querySelector('[data-fk="' + fk + '"]');
      if (t && !t.disabled) t.focus({ preventScroll: true });
      else $('.mp-title', page).focus({ preventScroll: true });
    }
  }

  var targetMinion = function () { return dressTarget === 'active' ? d.active : findRetired(dressTarget); };
  var targetId = function () { var m = targetMinion(); return m && m.id; };
  var targetDesc = function () {
    var base = dressTarget === 'active' ? descActive() : descRetired(dressTarget)();
    if (!base) return null;
    if (previewItem) { var a = accById(previewItem), eq = {}; Object.keys(base.equipped || {}).forEach(function (k) { eq[k] = base.equipped[k]; }); if (a) eq[a.slot] = a.id; base.equipped = eq; }
    return base;
  };

  function renderHero() {
    var m = targetMinion(), egg = $('.mn-gym-egg', page), dressing = $('.mn-gym-dressing', page), gm = $('.mn-gym-minion', page);
    egg.hidden = !!m; gm.hidden = !m;
    $('.mn-gym-egg button', page).textContent = d.started ? 'Pick your next minion' : 'Choose your minion';
    if (m) bind(gm, targetDesc); else sprites.delete(gm);
    dressing.hidden = dressTarget === 'active';
    if (dressTarget !== 'active' && m) dressing.textContent = 'Dressing legend ' + nameOf(m.type);
    var a = d.active, st = $('.mp-stats', page);
    if (!a) {
      setHTML(st, '<h3 id="mp-name" class="mp-name">' + (d.started ? 'Your legend retired' : 'No minion yet') + '</h3>' +
        '<p class="mn-sub">' + (d.started ? 'Your streak carries on: ' + wk(d.streak) + '. Pick a new minion to start again at level 1.' : 'Pick one of six minions. It grows a level every week you hit your weekly goal.') + '</p>');
      return;
    }
    var toL = Math.min(d.streak, R.LEGEND_STREAK);
    setHTML(st,
      '<h3 id="mp-name" class="mp-name">' + esc(nameOf(a.type)) + ' <span class="mn-form" style="--mc:' + colorOf(a.type) + '">' + esc(a.form) + '</span>' + (a.tired ? '<span class="mn-tired">tired</span>' : '') + '</h3>' +
      '<p class="mn-sub">' + cap(a.type) + ' minion' + (a.tired ? ' · missed last week. Hit your goal to perk it up.' : '') + '</p>' +
      '<div class="mn-meter"><div class="mn-meter-row"><span>Level</span><b class="mn-pxt">' + a.level + '/' + R.MAX_LEVEL + '</b></div>' +
      '<div class="mn-pxbar" role="progressbar" aria-label="Level" aria-valuemin="1" aria-valuemax="' + R.MAX_LEVEL + '" aria-valuenow="' + a.level + '"><i style="width:' + (a.level / R.MAX_LEVEL * 100) + '%"></i></div>' +
      '<div class="mn-ticks" aria-hidden="true"><span>Scrawny</span><span>Toned</span><span>Buff</span><span>Swole</span></div></div>' +
      '<div class="mn-meter"><div class="mn-meter-row"><span>Streak <b class="mn-pxt">' + toL + '</b>/' + R.LEGEND_STREAK + ' to Legend</span><span class="mn-sub">' + (a.level < R.MAX_LEVEL ? 'also needs LV ' + R.MAX_LEVEL : 'LV ' + R.MAX_LEVEL + ' reached') + '</span></div>' +
      '<div class="mn-pxbar mn-pxbar-legend" role="progressbar" aria-label="Streak towards Legend" aria-valuemin="0" aria-valuemax="' + R.LEGEND_STREAK + '" aria-valuenow="' + toL + '"><i style="width:' + (toL / R.LEGEND_STREAK * 100) + '%"></i></div></div>');
  }

  function renderWeek() {
    var el = $('.mp-week', page), g = d.goal, shown = d.pendingGoal != null ? d.pendingGoal : g, n = d.weekSessions, done = Math.min(n, g);
    var dots = ''; for (var i = 0; i < g; i++) dots += '<i class="' + (i < done ? 'on' : '') + '"></i>';
    setHTML(el,
      '<h3 id="mp-week-h">This week <span class="mn-sub">from Mon ' + esc(dateOfKey(d.week)) + '</span></h3>' +
      '<div class="mn-meter"><div class="mn-meter-row"><span><b class="mn-bign">' + n + '</b>/' + g + ' sessions</span><span class="mn-sub">' + (n >= g ? 'Goal hit' : (g - n) + ' to go') + '</span></div>' +
      '<div class="mn-dots" aria-hidden="true">' + dots + '</div></div>' +
      '<div class="mn-goal-edit"><span id="mn-goal-l">Weekly goal</span>' +
      '<div class="mn-stepper" role="group" aria-labelledby="mn-goal-l">' +
      '<button type="button" class="mn-btn mn-sq" data-act="goal-dec" data-fk="goal-dec" aria-label="Lower weekly goal"' + (shown <= R.GOAL_MIN ? ' disabled' : '') + '>&minus;</button>' +
      '<output aria-live="polite">' + shown + '</output>' +
      '<button type="button" class="mn-btn mn-sq" data-act="goal-inc" data-fk="goal-inc" aria-label="Raise weekly goal"' + (shown >= R.GOAL_MAX ? ' disabled' : '') + '>+</button>' +
      '</div></div>' +
      (d.started ? '<p class="mn-sub mn-applies">Changes apply from next Monday.</p>' : '') +
      (d.pendingGoal != null ? '<p class="mn-pending"><span class="mn-pend-dot" aria-hidden="true"></span>' + d.pendingGoal + ' a week from Mon ' + esc(dateOfKey(d.nextWeek)) + ' (this week stays ' + g + '). <button type="button" class="mn-link" data-act="goal-undo" data-fk="goal-undo">Keep ' + g + '</button></p>' : ''));
    if (demo) {
      var at = $('.mp-demo-at', page);
      if (at) at.textContent = demo.offset ? 'Simulated: ' + wk(demo.offset) + ' ahead of today.' : 'Simulating from this week.';
    }
  }

  function renderStore() {
    var tgt = targetMinion();
    setHTML($('.mn-store-target', page), dressTarget !== 'active' && tgt
      ? '<p class="mn-dress-note">Dressing <b>' + esc(nameOf(tgt.type)) + '</b> (Legend). <button type="button" class="mn-link" data-act="dress-active" data-fk="dress-active">' + (d.active ? 'Back to ' + esc(nameOf(d.active.type)) : 'Done') + '</button></p>' : '');
    var groups = SLOTS.map(function (slot) { return [slot, S.accessories.filter(function (a) { return a.slot === slot; })]; }).filter(function (g) { return g[1].length; });
    var owned = d.owned;
    var shop = groups.map(function (g) {
      return '<div class="mn-slotgrp"><h4>' + cap(g[0]) + '</h4><ul class="mn-items">' + g[1].map(function (a) {
        var has = owned.indexOf(a.id) >= 0, short = a.price - d.balance;
        return '<li class="mn-item' + (has ? ' owned' : '') + '" data-pv="' + a.id + '"><canvas class="mn-px mn-item-pv" data-acc="' + a.id + '" data-size="56" aria-hidden="true"></canvas>' +
          '<span class="mn-item-n">' + esc(a.name) + '</span><span class="mn-item-p"><span class="mn-coin-s"></span>' + a.price + '</span>' +
          (has ? '<span class="mn-tag">Owned</span>'
            : '<button type="button" class="mn-btn mn-sm" data-act="buy" data-id="' + a.id + '" data-fk="buy-' + a.id + '"' + (short > 0 ? ' aria-disabled="true"' : '') +
              ' aria-label="Buy ' + esc(a.name) + ' for ' + a.price + ' Gains' + (short > 0 ? ', need ' + short + ' more' : '') + '">' + (short > 0 ? 'Need ' + short : 'Buy') + '</button>') +
          '</li>';
      }).join('') + '</ul></div>';
    }).join('');
    setHTML($('#mn-panel-shop', page), shop || '<p class="mn-sub">The shop is empty.</p>');
    var own = groups.map(function (g) { return [g[0], g[1].filter(function (a) { return owned.indexOf(a.id) >= 0; })]; }).filter(function (g) { return g[1].length; });
    setHTML($('#mn-panel-wardrobe', page), !tgt ? '<p class="mn-sub">Pick a minion to dress it.</p>' : own.length
      ? '<p class="mn-sub">Shared by all your minions, legends included. One item per slot.</p>' + own.map(function (g) {
        return '<div class="mn-slotgrp"><h4>' + cap(g[0]) + '</h4><ul class="mn-items">' + g[1].map(function (a) {
          var on = tgt.equipped && tgt.equipped[g[0]] === a.id;
          return '<li class="mn-item' + (on ? ' on' : '') + '" data-pv="' + a.id + '"><canvas class="mn-px mn-item-pv" data-acc="' + a.id + '" data-size="56" aria-hidden="true"></canvas><span class="mn-item-n">' + esc(a.name) + '</span>' +
            '<button type="button" class="mn-btn mn-sm' + (on ? ' mn-on' : '') + '" data-act="equip" data-id="' + a.id + '" data-slot="' + g[0] + '" data-fk="eq-' + a.id + '" aria-pressed="' + !!on + '" aria-label="' + (on ? 'Take off ' : 'Wear ') + esc(a.name) + '">' + (on ? 'Wearing' : 'Wear') + '</button></li>';
        }).join('') + '</ul></div>';
      }).join('')
      : '<p class="mn-sub">Nothing here yet. Buy something in the Shop; it lands here for every minion to wear.</p>');
    $$('.mn-item-pv', page).forEach(function (cv) {
      var a = accById(cv.getAttribute('data-acc'));
      bind(cv, function () {
        var base = (dressTarget === 'active' ? descActive() : descRetired(dressTarget)()) || { type: S.types[0], form: 'toned' };
        var eq = {}; Object.keys(base.equipped || {}).forEach(function (k) { eq[k] = base.equipped[k]; }); eq[a.slot] = a.id;
        return { type: base.type, form: base.form, still: true, equipped: eq };
      });
    });
    $$('.mn-coin-s', page).forEach(function (c) { c.replaceWith(icon('gains', 'mn-ico mn-coin-s')); });
  }

  function renderMiles() {
    setHTML($('.mn-miles', page), d.milestones.map(function (m) {
      return '<li class="' + (m.earned ? 'got' : '') + '"><span class="mn-mi-ico" data-k="' + (m.earned ? 'trophy' : 'lock') + '"></span>' +
        '<span class="mn-mi-n">' + esc(m.name) + '<span class="mn-sub">' + (m.earned ? 'Earned' : m.progress + '/' + m.at + (m.kind === 'volume' ? ' t' : '')) + '</span></span>' +
        '<span class="mn-mi-r">+' + m.reward + '<span class="mn-vh"> Gains</span></span></li>';
    }).join(''));
    $$('.mn-mi-ico', page).forEach(function (s) { s.replaceWith(icon(s.getAttribute('data-k'), 'mn-ico mn-mi-ico')); });
  }

  function renderShelf() {
    var shelf = $('.mn-shelf', page);
    setHTML(shelf, d.retired.length ? '<ul class="mn-legends">' + d.retired.map(function (r) {
      var sel = dressTarget === r.id;
      return '<li><button type="button" class="mn-legend-b' + (sel ? ' sel' : '') + '" data-act="dress" data-id="' + r.id + '" data-fk="lg-' + r.id + '" aria-pressed="' + sel + '" aria-label="Dress ' + esc(nameOf(r.type)) + ', legend since ' + esc(dateOfKey(r.retiredWeek)) + '">' +
        '<canvas class="mn-px" data-size="64" aria-hidden="true"></canvas><span>' + esc(nameOf(r.type)) + '</span></button></li>';
    }).join('') + '</ul>' : '<p class="mn-shelf-empty">No legends yet. Reach LV 12 with a 20-week streak.</p>');
    $$('.mn-legend-b', shelf).forEach(function (b) { bind($('canvas', b), descRetired(b.getAttribute('data-id'))); });
  }

  function renderAll() {
    if (!page) return;
    if (dressTarget !== 'active' && !findRetired(dressTarget)) dressTarget = 'active';
    $('.mp-gains-n', page).textContent = d.balance;
    $('.mp-gains', page).setAttribute('aria-label', d.balance + ' Gains');
    renderHero(); renderWeek(); renderStore(); renderMiles(); renderShelf();
    $$('[data-act="hit"],[data-act="miss"]', page).forEach(function (b) { b.disabled = !d.active; });
    renderTile();
  }

  // ---------- feedback: compare derived states ----------
  function feedback(prev, next, msgs, quiet) {
    msgs = msgs || [];
    if (!prev || !page) { announce(msgs.join(' ')); return; }
    var gainsEl = $('.mp-gains', page), delay = 0, later = function (fn) { var t = delay; delay += reduce() ? 0 : 260; setTimeout(fn, t); };
    var pa = prev.active, na = next.active, nm = na ? nameOf(na.type) : 'Your minion';
    var earned = next.gainsEarned - prev.gainsEarned;
    if (earned > 0) { msgs.push('+' + earned + ' Gains.'); later(function () { pop(gainsEl, '+' + earned, 'p-gains'); pop(gymPops, '+' + earned + ' GAINS', 'p-gains'); flash(gainsEl, 'bump'); }); }
    if (pa && na && pa.id === na.id) {
      if (na.level > pa.level) {
        msgs.push(nm + ' levelled up to LV ' + na.level + '.' + (na.form !== pa.form ? ' Now ' + na.form + '!' : ''));
        later(function () { flash(hero, 'lvl-flash'); pop(gymPops, 'LV UP!', 'p-lv'); if (na.form !== pa.form) setTimeout(function () { pop(gymPops, na.form.toUpperCase() + '!', 'p-form'); }, reduce() ? 0 : 350); });
      } else if (na.level < pa.level) {
        msgs.push(nm + ' lost a level: LV ' + na.level + '.'); later(function () { flash(hero, 'lvl-down'); pop(gymPops, '-1 LV', 'p-down'); });
      }
      if (na.tired && !pa.tired) { msgs.push(na.level === pa.level ? 'Buffer week: no level lost, but ' + nm + ' is tired.' : nm + ' is tired.'); later(function () { pop(gymPops, 'zZz', 'p-tired'); }); }
    } else if (na && (!pa || pa.id !== na.id)) {
      later(function () { flash(hero, 'lvl-flash'); pop(gymPops, 'HATCHED!', 'p-lv'); });
    }
    if (prev.streak > 0 && next.streak === 0) { msgs.push('Week missed. Streak reset from ' + prev.streak + ' to 0.'); later(function () { pop(gymPops, 'STREAK 0', 'p-down'); }); }
    next.milestones.forEach(function (m, i) {
      if (m.earned && !prev.milestones[i].earned) { msgs.push('Milestone: ' + m.name + '!'); later(function () { pop(gymPops, m.name.toUpperCase(), 'p-mile'); }); }
    });
    if (!quiet || msgs.length) announce(msgs.join(' '));
  }

  function apply(newSettings, msgs) {
    if (newSettings) setSettings(newSettings);
    var prev = recompute();
    renderAll(); feedback(prev, d, msgs);
    maybeDialogs();
  }
  function fail(msg) { announce(msg); flash($('.mp-gains', page), 'shake'); }

  // ---------- dialogs ----------
  function maybeDialogs() {
    if (!isOpen() || (picker && picker.open) || (legendDlg && legendDlg.open)) return;
    var seen = +readJSON(SEEN_KEY) || 0;
    if (d.retired.length > seen) { setTimeout(function () { openLegend(d.retired[d.retired.length - 1]); }, reduce() ? 0 : 700); return; }
    if (d.retired.length < seen) writeJSON(SEEN_KEY, d.retired.length);
    if (d.needsPick && !pickDismissed && (modelSeen || !d.started)) setTimeout(openPicker, reduce() ? 0 : 250);
  }
  function openLegend(r) {
    if (!r || legendDlg.open || !isOpen()) return;
    $('.mn-lg-text', legendDlg).textContent = nameOf(r.type) + ' hit LV 12 with a ' + r.streak + '-week streak and became a Legend. It retires to the Trophy Gym, keeps its outfit and can still wear anything in your wardrobe. Your streak carries on.';
    bind($('.mn-lg-minion', legendDlg), function () { var x = findRetired(r.id); return { type: r.type, form: 'legend', equipped: x ? x.equipped : {} }; });
    var conf = $('.mn-confetti', legendDlg), html = '';
    if (!reduce()) for (var i = 0; i < 28; i++) html += '<i style="--x:' + ((i * 37) % 100) + '%;--d:' + ((i % 7) * 90) + 'ms;--c:' + ['#7FFFD4', '#c9f364', '#8b6cff', '#ffd23f'][i % 4] + '"></i>';
    conf.innerHTML = html;
    legendDlg.showModal();
    $('[data-act="lg-next"]', legendDlg).focus();
  }
  var pkType = null, pkGoal = 3, pickDismissed = false;
  function openPicker() {
    if (!picker || picker.open || !d.needsPick || !isOpen() || legendDlg.open) return;
    var first = !d.started;
    pkType = null; pkGoal = d.goal;
    $('#mn-pk-h', picker).textContent = first ? 'Choose your minion' : 'Pick your next minion';
    $('#mn-pk-sub', picker).textContent = first ? 'It grows one level every week you hit your goal. Miss a week and it gets tired.'
      : 'Your legend is in the Trophy Gym. Your ' + d.streak + '-week streak carries on; the new minion starts at LV 1.';
    var grid = $('.mn-pk-grid', picker);
    grid.innerHTML = '<legend class="mn-vh">Minion</legend>' + S.types.map(function (t) {
      return '<label class="mn-pk-opt" style="--mc:' + colorOf(t) + '"><input type="radio" name="mn-pk-type" value="' + t + '">' +
        '<canvas class="mn-px" data-size="88" aria-hidden="true"></canvas><span class="mn-pk-n">' + esc(nameOf(t)) + '</span><span class="mn-pk-m">' + cap(t) + '</span></label>';
    }).join('');
    $$('.mn-pk-opt', grid).forEach(function (l) { var t = $('input', l).value; bind($('canvas', l), function () { return { type: t, form: 'toned' }; }); });
    $('.mn-pk-goal', picker).hidden = !first;
    var gs = ''; for (var n = R.GOAL_MIN; n <= R.GOAL_MAX; n++) gs += '<label class="mn-pk-g"><input type="radio" name="mn-pk-goal" value="' + n + '"' + (n === pkGoal ? ' checked' : '') + '><span>' + n + '</span></label>';
    $('.mn-pk-goals', picker).innerHTML = gs;
    updatePickBtn();
    picker.showModal();
    $('input[name="mn-pk-type"]', picker).focus();
  }
  function updatePickBtn() {
    var b = $('[type="submit"]', picker);
    b.disabled = !pkType; b.textContent = pkType ? 'Hatch ' + nameOf(pkType) : 'Pick a minion';
  }

  // ---------- tabs ----------
  function selectTab(name, focus) {
    tab = name;
    $$('[role="tab"]', page).forEach(function (t) {
      var on = t.id === 'mn-tab-' + name;
      t.setAttribute('aria-selected', on); t.tabIndex = on ? 0 : -1;
      if (on && focus) t.focus();
    });
    $('#mn-panel-shop', page).hidden = name !== 'shop';
    $('#mn-panel-wardrobe', page).hidden = name !== 'wardrobe';
    paintAll();
  }

  // ---------- demo ----------
  function demoAddFake(n, pb) {
    var ws = R.parseKey(d.week).getTime();
    for (var i = 0; i < n; i++) demo.fake.push({ start: new Date(ws + (demo.fake.length + 1) * 1000).toISOString(), volume: 4000, pb: !!pb });
  }
  function demoAction(act, btn) {
    if (act === 'hit') { if (d.weekSessions < d.goal) demoAddFake(d.goal - d.weekSessions); demo.offset++; }
    else if (act === 'miss') {
      var k = d.week, ws = R.parseKey(k).getTime(), we = R.parseKey(R.addWeeks(k, 1)).getTime();
      if (demo.missWeeks.indexOf(k) < 0) demo.missWeeks.push(k);
      demo.fake = demo.fake.filter(function (f) { var t = new Date(f.start).getTime(); return t < ws || t >= we; });
      demo.offset++;
    }
    else if (act === 'session') demoAddFake(1);
    else if (act === 'pb') demoAddFake(1, true);
    else if (act === 'gains') demo.bonus += 100;
    else if (act === 'reset') {
      if (btn.getAttribute('data-armed')) {
        demo = { settings: R.normalize(settings), offset: 0, fake: [], missWeeks: [], bonus: 0 };
        saveDemo(); writeJSON(SEEN_KEY, 0); dressTarget = 'active';
        recompute(); renderAll(); announce('Demo reset.'); maybeDialogs();
        return;
      }
      btn.setAttribute('data-armed', '1'); btn.textContent = 'Tap again to reset';
      setTimeout(function () { btn.removeAttribute('data-armed'); btn.textContent = 'Reset demo'; }, 4000);
      return;
    }
    saveDemo();
    apply(null, []);
  }

  // ---------- actions ----------
  function onAction(e) {
    var b = e.target.closest && e.target.closest('[data-act]');
    if (!b) return;
    var act = b.getAttribute('data-act'), r, id = b.getAttribute('data-id');
    if (act === 'back') closePage();
    else if (demo && ['hit', 'miss', 'session', 'pb', 'gains', 'reset'].indexOf(act) >= 0) demoAction(act, b);
    else if (act === 'goal-inc' || act === 'goal-dec') {
      var base = d.pendingGoal != null ? d.pendingGoal : d.goal, g = base + (act === 'goal-inc' ? 1 : -1);
      r = R.setGoal(curSettings(), g, simNow());
      apply(r.settings, [d.started ? (g === d.goal ? 'Weekly goal stays ' + g + '.' : 'Goal of ' + g + ' applies from next Monday.') : 'Weekly goal: ' + g + '.']);
    }
    else if (act === 'goal-undo') { r = R.setGoal(curSettings(), d.goal, simNow()); apply(r.settings, ['Weekly goal stays ' + d.goal + '.']); }
    else if (act === 'buy') {
      r = R.buy(curSettings(), id, d.balance, S.accessories);
      if (r.error) { fail(r.error); return; }
      var it = accById(id);
      apply(r.settings, ['Bought ' + it.name + '. It is in your wardrobe.']);
      pop($('.mp-gains', page), '-' + it.price, 'p-down');
    }
    else if (act === 'equip') {
      var tid = targetId(); if (!tid) return;
      var slot = b.getAttribute('data-slot'), tgt = targetMinion(), on = tgt.equipped && tgt.equipped[slot] === id;
      r = R.equip(curSettings(), tid, slot, on ? null : id, S.accessories);
      if (r.error) { fail(r.error); return; }
      apply(r.settings, [on ? 'Took off ' + accById(id).name + '.' : 'Wearing ' + accById(id).name + '.']);
      flash(hero, 'equip-pop');
    }
    else if (act === 'dress') {
      dressTarget = dressTarget === id ? 'active' : id;
      renderAll(); selectTab('wardrobe');
      var m = targetMinion();
      announce(dressTarget === 'active' ? 'Dressing your active minion.' : 'Dressing legend ' + nameOf(m.type) + '. Use the Wardrobe.');
      if (dressTarget !== 'active') hero.scrollIntoView({ behavior: reduce() ? 'auto' : 'smooth', block: 'start' });
    }
    else if (act === 'dress-active') { dressTarget = 'active'; renderAll(); announce('Dressing your active minion.'); }
    else if (act === 'open-picker') { pickDismissed = false; openPicker(); }
    else if (act === 'pk-cancel') { pickDismissed = true; picker.close(); }
    else if (act === 'lg-next') legendDlg.close();
  }

  // ---------- routing: #minion ----------
  var savedScroll = 0, cameFromDash = false, opener = null;
  function isOpen() { return !!page && !page.hidden; }
  function dashParts() {
    return $$('body > *').filter(function (el) { return el !== page && el.tagName !== 'SCRIPT' && el.tagName !== 'DIALOG' && el.tagName !== 'LINK' && el.tagName !== 'STYLE'; });
  }
  function route() {
    var want = location.hash === '#minion';
    if (want === isOpen()) return;
    if (want) {
      build();
      if (!cameFromDash) { savedScroll = window.scrollY; opener = document.activeElement; }
      page.hidden = false; pickDismissed = false;
      document.documentElement.classList.add('mn-lock');
      dashParts().forEach(function (el) { el.inert = true; });
      renderAll();
      page.scrollTop = 0;
      $('.mp-title', page).focus({ preventScroll: true });
      maybeDialogs();
    } else {
      if (picker.open) picker.close();
      if (legendDlg.open) legendDlg.close();
      page.hidden = true; previewItem = null;
      document.documentElement.classList.remove('mn-lock');
      dashParts().forEach(function (el) { el.inert = false; });
      renderTile();
      window.scrollTo(0, savedScroll);
      requestAnimationFrame(function () { window.scrollTo(0, savedScroll); });
      var back = (opener && opener.isConnected && opener !== document.body) ? opener : $('.mn-hit');
      if (back) back.focus({ preventScroll: true });
      cameFromDash = false;
    }
  }
  function openFromDash() {
    if (isOpen()) return;
    cameFromDash = true; savedScroll = window.scrollY; opener = $('.mn-hit');
    history.pushState(null, '', '#minion');
    route();
  }
  function closePage() {
    if (!isOpen()) return;
    if (cameFromDash) history.back();
    else { history.replaceState(null, '', location.pathname + location.search); route(); }
  }
  window.addEventListener('hashchange', route);
  window.addEventListener('popstate', route);
  document.addEventListener('keydown', function (e) {
    if (e.key === 'Escape' && isOpen() && !(picker && picker.open) && !(legendDlg && legendDlg.open)) { e.preventDefault(); closePage(); }
  });
  if (location.hash === '#minion') {
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', route); else setTimeout(route, 0);
  }

  // ---------- public API ----------
  var api = {
    mountTile: function (slotEl, model) {
      if (model) setModel(model);
      if (slotEl) { tileSlot = slotEl; renderTile(); }
    },
    update: function (model) { setModel(model); renderTile(); },
    streakFor: function (model) { return compute(inputWorkouts((model && model.workouts) || []), curSettings()).streak; },
    open: function () { openFromDash(); },
    close: closePage,
    get state() { return d; }
  };
  // streak(model) -> number for that model; used as a plain value it coerces to the last derived streak.
  var streak = function (model) { return model ? api.streakFor(model) : (d ? d.streak : 0); };
  streak.valueOf = function () { return d ? d.streak : 0; };
  streak.toString = function () { return String(streak.valueOf()); };
  api.streak = streak;
  LD.minion = api;
})();
