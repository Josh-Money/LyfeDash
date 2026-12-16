/* Gainlings (the Swole Six): the home card, a detail dialog, the #gainlings view and the first-connect replay.
   Everything shown comes from the server (ctx.state.gainlings, ctx.state.xpEvents); nothing is calculated here.
   API:
     LD.cards.six.render(el, model, ctx)   the six, their levels, and the stats line
     LD.minion.replay(xpEvents) -> Promise  ~15 s: all six level from 0 XP to where they are; resolves at the end
     LD.minion.open() / close()            the Gainlings view (shop, wardrobe, weekly goal, legends, milestones) */
(function () {
  'use strict';
  if (typeof window === 'undefined' || typeof document === 'undefined') return;
  var LD = (window.LD = window.LD || {});
  var S = LD.minionSprites, R = LD.minionRules;
  if (!S || !R) return;
  LD.cards = LD.cards || {};

  var REPLAY_MS = 15000, SLICES = 60;
  var mq = window.matchMedia ? matchMedia('(prefers-reduced-motion: reduce)') : { matches: false };
  var reduce = function () { return mq.matches; };
  var esc = function (t) { return String(t == null ? '' : t).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); };
  var cap = function (t) { return t.charAt(0).toUpperCase() + t.slice(1); };
  var $ = function (sel, root) { return (root || document).querySelector(sel); };
  var $$ = function (sel, root) { return Array.prototype.slice.call((root || document).querySelectorAll(sel)); };
  var num = function (x) { return String(+(+x).toFixed(1)); };
  var colorOf = function (id) { return (S.meta[id] && S.meta[id].color) || '#7FFFD4'; };
  var accById = function (id) { return S.accessories.filter(function (a) { return a.id === id; })[0]; };
  var info = function (id) { return R.GAINLINGS.filter(function (g) { return g.id === id; })[0]; };

  // ---------- state: the last six render ----------
  var cur = null;                       // { el, ctx }
  var replaying = false, held = null;   // a render during the replay waits here
  var view = {};                        // id -> sprite description, read by the painters
  var detailId = null, dressId = 'chest', tab = 'shop', previewItem = null;

  var gl = function () { return cur && cur.ctx.state && cur.ctx.state.gainlings; };
  var ready = function (ctx) { var s = ctx && ctx.state; return !!(s && s.gainlings && s.sync && s.sync.firstSyncAt); };
  var byId = function (id) { var g = gl(); return g && g.gainlings.filter(function (x) { return x.id === id; })[0]; };
  // Before the first sync: all six at level 1.
  function listFor(ctx) {
    if (ready(ctx)) return ctx.state.gainlings.gainlings;
    return R.GAINLINGS.map(function (g) { return { id: g.id, name: g.name, label: g.label, xp: 0, level: 1, form: 'scrawny', legend: false, mood: 'ok', xpForLevel: 0, xpForNext: R.xpForLevel(2), equipped: {} }; });
  }

  // ---------- sprites: one registry, one idle timer ----------
  var sprites = new Map(), frame = 0, timer = 0;
  function safeForm(type, form) {
    for (var i = S.forms.indexOf(form); i >= 0; i--) if (S.hasForm(type, S.forms[i])) return S.forms[i];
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
  var descOf = function (id) { return function () { var v = view[id]; return v && { type: id, form: v.form, mood: v.mood, equipped: v.equipped }; }; };

  function icon(kind, cls) {
    var cv = document.createElement('canvas');
    cv.className = cls || 'mn-ico'; cv.setAttribute('aria-hidden', 'true');
    try { S.renderIcon(cv, kind, 3); } catch (e) { /* ignore */ }
    return cv;
  }
  function pop(host, text) {
    if (!host || reduce()) return;
    var el = document.createElement('span');
    el.className = 'mn-pop'; el.textContent = text; el.setAttribute('aria-hidden', 'true');
    host.appendChild(el);
    setTimeout(function () { el.remove(); }, 1500);
  }
  function flash(el, cls) {
    if (!el || reduce()) return;
    el.classList.remove(cls); void el.offsetWidth; el.classList.add(cls);
    setTimeout(function () { el.classList.remove(cls); }, 900);
  }
  var pct = function (g) { return g.xpForNext == null ? 100 : Math.max(0, Math.min(100, (g.xp - g.xpForLevel) / (g.xpForNext - g.xpForLevel) * 100)); };
  var xpText = function (g) { return g.xpForNext == null ? 'Max level' : num(g.xp - g.xpForLevel) + ' / ' + num(g.xpForNext - g.xpForLevel) + ' XP'; };
  function setView(g) { view[g.id] = { form: g.legend ? 'legend' : g.form, mood: g.mood === 'tired' ? 'tired' : 'happy', equipped: g.equipped || {} }; }

  // ================================================================ the home card
  function fillTile(t, g) {
    setView(g);
    t.classList.toggle('is-tired', g.mood === 'tired');
    $('.six-lv', t).textContent = 'LV ' + g.level;
    $('.six-mood', t).textContent = g.mood === 'tired' ? 'Tired' : 'OK';
    $('.six-bar i', t).style.width = pct(g) + '%';
    $('.six-xp', t).textContent = xpText(g);
    t.setAttribute('aria-label', g.name + ', ' + g.label + ', level ' + g.level + ', ' + (g.mood === 'tired' ? 'tired' : 'ok') + '. Open details');
  }

  function render(el, model, ctx) {
    if (replaying) { held = [el, ctx]; return; }
    cur = { el: el, ctx: ctx };
    var G = ready(ctx) ? ctx.state.gainlings : null, fmt = ctx.fmt;
    el.innerHTML = '<section class="card six" aria-labelledby="six-h"><h2 id="six-h">The Swole Six</h2>' +
      (G ? '' : '<p class="sub">Reading your Hevy history…</p>') +
      '<ul class="six-grid">' + R.GAINLINGS.map(function (g) {
        return '<li><button type="button" class="six-tile" data-gid="' + g.id + '" style="--mc:' + colorOf(g.id) + '"' + (G ? '' : ' disabled') + '>' +
          '<canvas class="mn-px" data-size="96" aria-hidden="true"></canvas>' +
          '<span class="six-name">' + esc(g.name) + '</span><span class="six-label">' + esc(g.label) + '</span>' +
          '<span class="six-row"><b class="six-lv"></b><span class="six-mood"></span></span>' +
          '<span class="six-bar" aria-hidden="true"><i></i></span><span class="six-xp"></span><span class="six-pops" aria-hidden="true"></span></button></li>';
      }).join('') + '</ul>' +
      (G ? '<p class="six-stats">' + esc(G.streak + '-week streak · ' + G.sessionsThisWeek + ' of ' + G.goal + ' sessions this week · ' + fmt.int(G.volumeThisWeek) + ' kg lifted this week') + '</p>' +
        '<button type="button" class="mn-btn six-open" data-act="open">Shop, wardrobe and weekly goal</button>' : '') +
      '</section>';
    listFor(ctx).forEach(function (g) {
      var t = $('[data-gid="' + g.id + '"]', el);
      fillTile(t, g);
      bind($('canvas', t), descOf(g.id));
    });
    el.onclick = function (e) {
      var t = e.target.closest && e.target.closest('[data-gid]');
      if (t) openDetail(t.getAttribute('data-gid'), t);
      else if (e.target.closest && e.target.closest('[data-act="open"]')) openFromDash(e.target.closest('button'));
    };
    if (detailDlg && detailDlg.open) fillDetail();
    if (isOpen()) renderPage();
    route();
  }

  // ================================================================ detail dialog
  var detailDlg = null, detailOpener = null;
  function buildDetail() {
    if (detailDlg) return;
    document.body.insertAdjacentHTML('beforeend',
      '<dialog class="mn-dialog gd" aria-labelledby="gd-h"><canvas class="mn-px gd-sprite" data-size="160" aria-hidden="true"></canvas>' +
      '<h2 id="gd-h"></h2><p class="mn-sub gd-sub"></p>' +
      '<div class="mn-meter"><div class="mn-meter-row"><b class="gd-lv"></b><span class="gd-xp"></span></div><div class="mn-pxbar" aria-hidden="true"><i></i></div></div>' +
      '<dl class="gd-facts"><div><dt>Sets this week</dt><dd class="gd-this"></dd></div><div><dt>Sets last week</dt><dd class="gd-last"></dd></div></dl>' +
      '<h3>Top lifts</h3><ul class="gd-lifts"></ul><h3>Wearing</h3><p class="gd-eq"></p>' +
      '<div class="mn-actions"><button type="button" class="mn-btn" data-act="dress">Dress up</button><button type="button" class="mn-btn mn-primary" data-act="close">Close</button></div></dialog>');
    detailDlg = $('.gd');
    bind($('.gd-sprite', detailDlg), function () { return detailId && descOf(detailId)(); });
    detailDlg.addEventListener('click', function (e) {
      var b = e.target.closest && e.target.closest('[data-act]'), act = b && b.getAttribute('data-act');
      if (act === 'dress') { var id = detailId; detailDlg.close(); dressId = id; openFromDash(detailOpener); }
      else if (act === 'close' || e.target === detailDlg) detailDlg.close();
    });
    detailDlg.addEventListener('close', function () {
      var back = (detailOpener && detailOpener.isConnected) ? detailOpener : cur && $('[data-gid="' + detailId + '"]', cur.el);
      detailId = null;
      if (back && !isOpen()) back.focus({ preventScroll: true });
    });
  }
  function fillDetail() {
    var g = byId(detailId), fmt = cur.ctx.fmt;
    if (!g) { detailDlg.close(); return; }
    setView(g);
    $('#gd-h', detailDlg).textContent = g.name;
    $('.gd-sub', detailDlg).textContent = g.label + ' · ' + cap(g.legend ? 'legend' : g.form) + (g.mood === 'tired' ? ' · Tired: not trained this week' : '');
    $('.gd-lv', detailDlg).textContent = 'LV ' + g.level;
    $('.gd-xp', detailDlg).textContent = num(g.xp) + ' XP · ' + (g.xpForNext == null ? 'max level' : num(g.xpForNext - g.xp) + ' to next level');
    $('.mn-pxbar i', detailDlg).style.width = pct(g) + '%';
    $('.gd-this', detailDlg).textContent = num(g.setsThisWeek);
    $('.gd-last', detailDlg).textContent = num(g.setsLastWeek);
    $('.gd-lifts', detailDlg).innerHTML = g.topLifts.length ? g.topLifts.map(function (l) {
      return '<li><span>' + esc(l.title) + '</span><b>' + esc(l.best.unit === 'kg' ? fmt.kg(l.best.value) : l.best.value + ' reps') + '</b></li>';
    }).join('') : '<li class="mn-sub">No lifts for this muscle group yet.</li>';
    var worn = Object.keys(g.equipped || {}).map(function (s) { var a = accById(g.equipped[s]); return a ? a.name : null; }).filter(Boolean);
    $('.gd-eq', detailDlg).textContent = worn.length ? worn.join(', ') : 'Nothing yet';
    paint($('.gd-sprite', detailDlg));
  }
  function openDetail(id, opener) {
    buildDetail();
    detailId = id; detailOpener = opener;
    fillDetail();
    if (!detailDlg.open) detailDlg.showModal();
    $('[data-act="close"]', detailDlg).focus();
  }

  // ================================================================ the Gainlings view (#gainlings)
  var page = null, live = null, gymPops = null, hero = null;
  var isOpen = function () { return !!page && !page.hidden; };

  function build() {
    if (page) return;
    document.body.insertAdjacentHTML('beforeend',
      '<div class="mp" id="gainlings-page" role="region" aria-labelledby="mp-title" hidden>' +
      '<div class="mp-top"><button type="button" class="mn-btn mn-back" data-act="back" aria-label="Back to dashboard"><span aria-hidden="true">&larr;</span> <span class="mn-back-l">Dashboard</span></button>' +
      '<h2 class="mp-title" id="mp-title" tabindex="-1">Gainlings</h2>' +
      '<p class="mp-gains"><span class="mp-gains-ico"></span><b class="mp-gains-n">0</b><span class="mp-gains-l">Gains</span></p></div>' +
      '<p class="mn-sub mp-wait" hidden>Still reading your Hevy history…</p>' +
      '<div class="mp-grid">' +
      '<section class="card mp-card mp-hero" aria-labelledby="mp-name"><div class="mn-gym"><canvas class="mn-gym-bg mn-px" aria-hidden="true"></canvas>' +
      '<canvas class="mn-gym-minion mn-px" aria-hidden="true" data-size="200"></canvas><div class="mn-gym-pops" aria-hidden="true"></div></div>' +
      '<div class="mp-stats"></div><div class="mn-chips" role="group" aria-label="Who to dress"></div></section>' +
      '<div class="mp-side"><section class="card mp-card mp-week" aria-labelledby="mp-week-h"></section>' +
      '<section class="card mp-card mp-miles" aria-labelledby="mp-miles-h"><h3 id="mp-miles-h">Milestones</h3><ul class="mn-miles"></ul></section></div>' +
      '<section class="card mp-card mp-store" aria-labelledby="mp-store-h"><h3 id="mp-store-h" class="mn-vh">Shop and wardrobe</h3>' +
      '<div class="mn-tabs" role="tablist" aria-label="Shop and wardrobe">' +
      '<button type="button" role="tab" id="mn-tab-shop" aria-controls="mn-panel-shop" aria-selected="true">Shop</button>' +
      '<button type="button" role="tab" id="mn-tab-wardrobe" aria-controls="mn-panel-wardrobe" aria-selected="false" tabindex="-1">Wardrobe</button></div>' +
      '<p class="mn-err" role="alert"></p>' +
      '<div role="tabpanel" id="mn-panel-shop" aria-labelledby="mn-tab-shop" tabindex="0" class="mn-panel"></div>' +
      '<div role="tabpanel" id="mn-panel-wardrobe" aria-labelledby="mn-tab-wardrobe" tabindex="0" class="mn-panel" hidden></div></section>' +
      '<section class="card mp-card mp-trophy" aria-labelledby="mp-trophy-h"><h3 id="mp-trophy-h">Legends</h3><p class="mn-sub">Gainlings past level 12 retire to this shelf, still growing. Pick one to dress it.</p><div class="mn-shelf"></div></section>' +
      '</div><div class="mn-vh" aria-live="polite" role="status" data-mn-live></div></div>');
    page = $('#gainlings-page'); live = $('[data-mn-live]', page); hero = $('.mp-hero', page); gymPops = $('.mn-gym-pops', page);
    $('.mp-gains-ico', page).replaceWith(icon('gains', 'mn-ico mp-gains-ico'));
    try { S.renderGym($('.mn-gym-bg', page), { width: 160, height: 90, scale: 4 }); } catch (e) { /* ignore */ }
    bind($('.mn-gym-minion', page), function () {
      var d = descOf(dressId)();
      if (d && previewItem) { var a = accById(previewItem), eq = {}; Object.keys(d.equipped || {}).forEach(function (k) { eq[k] = d.equipped[k]; }); if (a) eq[a.slot] = a.id; d.equipped = eq; }
      return d;
    });
    page.addEventListener('click', onAction);
    $$('[role="tab"]', page).forEach(function (t) { t.addEventListener('click', function () { selectTab(t.id.slice(7)); }); });
    $('.mn-tabs', page).addEventListener('keydown', function (e) {
      if (['ArrowRight', 'ArrowLeft', 'Home', 'End'].indexOf(e.key) >= 0) { e.preventDefault(); selectTab(tab === 'shop' ? 'wardrobe' : 'shop', true); }
    });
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

  function renderHero(G) {
    var g = byId(dressId) || G.gainlings[0], st = $('.mp-stats', page);
    dressId = g.id;
    setView(g);
    paint($('.mn-gym-minion', page));
    setHTML(st, '<h3 id="mp-name" class="mp-name">' + esc(g.name) + ' <span class="mn-form" style="--mc:' + colorOf(g.id) + '">' + esc(g.legend ? 'legend' : g.form) + '</span>' +
      (g.mood === 'tired' ? '<span class="mn-tired">tired</span>' : '') + '</h3><p class="mn-sub">' + esc(g.label) + ' · LV ' + g.level + ' · ' + esc(xpText(g)) + '</p>');
    setHTML($('.mn-chips', page), G.gainlings.map(function (x) {
      return '<button type="button" class="mn-chip" data-act="dress" data-id="' + x.id + '" data-fk="dr-' + x.id + '" aria-pressed="' + (x.id === dressId) + '" style="--mc:' + colorOf(x.id) + '">' + esc(x.name) + '</button>';
    }).join(''));
  }

  function renderWeek(G) {
    var el = $('.mp-week', page), shown = G.nextGoal != null ? G.nextGoal : G.goal, n = G.sessionsThisWeek, done = Math.min(n, G.goal);
    var dots = ''; for (var i = 0; i < G.goal; i++) dots += '<i class="' + (i < done ? 'on' : '') + '"></i>';
    setHTML(el,
      '<h3 id="mp-week-h">This week</h3>' +
      '<div class="mn-meter"><div class="mn-meter-row"><span><b class="mn-bign">' + n + '</b>/' + G.goal + ' sessions</span><span class="mn-sub">' + (n >= G.goal ? 'Goal hit' : (G.goal - n) + ' to go') + '</span></div>' +
      '<div class="mn-dots" aria-hidden="true">' + dots + '</div></div>' +
      '<div class="mn-goal-edit"><span id="mn-goal-l">Weekly goal</span><div class="mn-stepper" role="group" aria-labelledby="mn-goal-l">' +
      '<button type="button" class="mn-btn mn-sq" data-act="goal" data-n="' + (shown - 1) + '" data-fk="goal-dec" aria-label="Lower weekly goal"' + (shown <= R.GOAL_MIN ? ' disabled' : '') + '>&minus;</button>' +
      '<output aria-live="polite">' + shown + '</output>' +
      '<button type="button" class="mn-btn mn-sq" data-act="goal" data-n="' + (shown + 1) + '" data-fk="goal-inc" aria-label="Raise weekly goal"' + (shown >= R.GOAL_MAX ? ' disabled' : '') + '>+</button></div></div>' +
      '<p class="mn-sub mn-applies">Changes apply from Monday.</p>' +
      (G.nextGoal != null ? '<p class="mn-pending">' + G.nextGoal + ' a week from Monday (this week stays ' + G.goal + '). <button type="button" class="mn-link" data-act="goal" data-n="' + G.goal + '" data-fk="goal-keep">Keep ' + G.goal + '</button></p>' : ''));
  }

  function renderStore(G) {
    var g = byId(dressId), balance = G.gains.balance;
    var groups = R.SLOTS.map(function (slot) { return [slot, S.accessories.filter(function (a) { return a.slot === slot; })]; }).filter(function (x) { return x[1].length; });
    setHTML($('#mn-panel-shop', page), groups.map(function (x) {
      return '<div class="mn-slotgrp"><h4>' + cap(x[0]) + '</h4><ul class="mn-items">' + x[1].map(function (a) {
        var has = G.owned.indexOf(a.id) >= 0, short = a.price - balance;
        return '<li class="mn-item' + (has ? ' owned' : '') + '" data-pv="' + a.id + '"><canvas class="mn-px mn-item-pv" data-acc="' + a.id + '" data-size="56" aria-hidden="true"></canvas>' +
          '<span class="mn-item-n">' + esc(a.name) + '</span><span class="mn-item-p">' + a.price + ' Gains</span>' +
          (has ? '<span class="mn-tag">Owned</span>'
            : '<button type="button" class="mn-btn mn-sm" data-act="buy" data-id="' + a.id + '" data-fk="buy-' + a.id + '"' + (short > 0 ? ' aria-disabled="true"' : '') +
              ' aria-label="Buy ' + esc(a.name) + ' for ' + a.price + ' Gains' + (short > 0 ? ', need ' + short + ' more' : '') + '">' + (short > 0 ? 'Need ' + short : 'Buy') + '</button>') + '</li>';
      }).join('') + '</ul></div>';
    }).join(''));
    var own = groups.map(function (x) { return [x[0], x[1].filter(function (a) { return G.owned.indexOf(a.id) >= 0; })]; }).filter(function (x) { return x[1].length; });
    setHTML($('#mn-panel-wardrobe', page), own.length
      ? '<p class="mn-sub">Dressing ' + esc(g.name) + '. One item per slot; owned items can be worn by every Gainling.</p>' + own.map(function (x) {
        return '<div class="mn-slotgrp"><h4>' + cap(x[0]) + '</h4><ul class="mn-items">' + x[1].map(function (a) {
          var on = g.equipped && g.equipped[x[0]] === a.id;
          return '<li class="mn-item' + (on ? ' on' : '') + '" data-pv="' + a.id + '"><canvas class="mn-px mn-item-pv" data-acc="' + a.id + '" data-size="56" aria-hidden="true"></canvas><span class="mn-item-n">' + esc(a.name) + '</span>' +
            '<button type="button" class="mn-btn mn-sm' + (on ? ' mn-on' : '') + '" data-act="equip" data-id="' + a.id + '" data-slot="' + x[0] + '" data-fk="eq-' + a.id + '" aria-pressed="' + !!on + '" aria-label="' + (on ? 'Take off ' : 'Wear ') + esc(a.name) + '">' + (on ? 'Wearing' : 'Wear') + '</button></li>';
        }).join('') + '</ul></div>';
      }).join('')
      : '<p class="mn-sub">Nothing here yet. Buy something in the Shop; it lands here for every Gainling to wear.</p>');
    $$('.mn-item-pv', page).forEach(function (cv) {
      var a = accById(cv.getAttribute('data-acc'));
      bind(cv, function () {
        var v = view[dressId] || { form: 'toned' }, eq = {}; eq[a.slot] = a.id;
        return { type: dressId, form: v.form, still: true, equipped: eq };
      });
    });
  }

  function renderMiles(G) {
    setHTML($('.mn-miles', page), G.milestones.map(function (m) {
      return '<li class="' + (m.earned ? 'got' : '') + '"><span class="mn-mi-ico" data-k="' + (m.earned ? 'trophy' : 'lock') + '"></span>' +
        '<span class="mn-mi-n">' + esc(m.name) + '<span class="mn-sub">' + (m.earned ? 'Earned' : m.progress + '/' + m.at + (m.kind === 'volume' ? ' t' : '')) + '</span></span>' +
        '<span class="mn-mi-r">+' + m.reward + '<span class="mn-vh"> Gains</span></span></li>';
    }).join(''));
    $$('.mn-mi-ico', page).forEach(function (s) { s.replaceWith(icon(s.getAttribute('data-k'), 'mn-ico mn-mi-ico')); });
  }

  function renderShelf(G) {
    var legends = G.gainlings.filter(function (g) { return g.legend; }), shelf = $('.mn-shelf', page);
    setHTML(shelf, legends.length ? '<ul class="mn-legends">' + legends.map(function (g) {
      return '<li><button type="button" class="mn-legend-b' + (dressId === g.id ? ' sel' : '') + '" data-act="dress" data-id="' + g.id + '" data-fk="lg-' + g.id + '" aria-pressed="' + (dressId === g.id) + '" aria-label="Dress ' + esc(g.name) + ', legend">' +
        '<canvas class="mn-px" data-size="64" aria-hidden="true"></canvas><span>' + esc(g.name) + '</span></button></li>';
    }).join('') + '</ul>' : '<p class="mn-shelf-empty">No legends yet.</p>');
    $$('.mn-legend-b', shelf).forEach(function (b) { bind($('canvas', b), descOf(b.getAttribute('data-id'))); });
  }

  function renderPage() {
    var ctx = cur.ctx, ok = ready(ctx), G = ok && ctx.state.gainlings;
    $('.mp-wait', page).hidden = ok; $('.mp-grid', page).hidden = !ok;
    if (!ok) return;
    $('.mp-gains-n', page).textContent = G.gains.balance;
    $('.mp-gains', page).setAttribute('aria-label', G.gains.balance + ' Gains');
    renderHero(G); renderWeek(G); renderStore(G); renderMiles(G); renderShelf(G);
  }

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

  // The write goes through ctx.act (the page covers the header, so errors show here, not there).
  function act(promise, okMsg) {
    var err = $('.mn-err', page); err.textContent = '';
    return cur.ctx.act(promise, { quiet: true }).then(function (r) {
      if (r && r.ok) { announce(okMsg); return true; }
      err.textContent = (r && r.error && r.error.message) || 'Something went wrong. Try again';
      flash($('.mp-gains', page), 'shake');
      return false;
    });
  }
  function onAction(e) {
    var b = e.target.closest && e.target.closest('[data-act]');
    if (!b) return;
    var act_ = b.getAttribute('data-act'), id = b.getAttribute('data-id'), d = cur.ctx.data, G = gl(), it = id && accById(id);
    if (act_ === 'back') closePage();
    else if (act_ === 'dress') { dressId = id; renderPage(); announce('Dressing ' + info(id).name + '.'); }
    else if (act_ === 'goal') act(d.setGoal(+b.getAttribute('data-n')), 'Weekly goal updated. It applies from Monday.');
    else if (act_ === 'buy') {
      if (G.gains.balance < it.price) { announce('Need ' + (it.price - G.gains.balance) + ' more Gains.'); return; }
      act(d.buy(id), 'Bought ' + it.name + '. It is in your wardrobe.').then(function (ok) { if (ok) pop($('.mp-gains', page), '-' + it.price); });
    } else if (act_ === 'equip') {
      var slot = b.getAttribute('data-slot'), on = b.getAttribute('aria-pressed') === 'true';
      act(d.equip(dressId, slot, on ? null : id), (on ? 'Took off ' : 'Wearing ') + it.name + '.').then(function (ok) { if (ok) flash(hero, 'equip-pop'); });
    }
  }

  // ---------- routing: #gainlings ----------
  var savedScroll = 0, cameFromDash = false, opener = null;
  function dashParts() {
    return $$('body > *').filter(function (el) { return el !== page && !/^(SCRIPT|DIALOG|LINK|STYLE)$/.test(el.tagName); });
  }
  function route() {
    var want = location.hash === '#gainlings' && !!cur;
    if (want === isOpen()) return;
    if (want) {
      build();
      if (!cameFromDash) { savedScroll = window.scrollY; opener = document.activeElement; }
      page.hidden = false; previewItem = null;
      document.documentElement.classList.add('mn-lock');
      dashParts().forEach(function (el) { el.inert = true; });
      renderPage();
      page.scrollTop = 0;
      $('.mp-title', page).focus({ preventScroll: true });
    } else {
      page.hidden = true; previewItem = null;
      document.documentElement.classList.remove('mn-lock');
      dashParts().forEach(function (el) { el.inert = false; });
      window.scrollTo(0, savedScroll);
      requestAnimationFrame(function () { window.scrollTo(0, savedScroll); });
      var back = (opener && opener.isConnected && opener !== document.body) ? opener : cur && $('.six-open', cur.el);
      if (back) back.focus({ preventScroll: true });
      cameFromDash = false;
    }
  }
  function openFromDash(from) {
    if (isOpen() || !cur) return;
    cameFromDash = true; savedScroll = window.scrollY; opener = from || $('.six-open', cur.el);
    history.pushState(null, '', '#gainlings');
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
    if (e.key === 'Escape' && isOpen() && !(detailDlg && detailDlg.open)) { e.preventDefault(); closePage(); }
  });

  // ================================================================ first-connect replay
  // Plays xpEvents into the six on screen: all start at LV 1 / 0 XP and level as the events land, ending where
  // the server says. One slice per tick, so the run takes ~15 s however many events there are.
  function replay(events) {
    if (reduce() || replaying || !cur || !cur.el.isConnected || !events || !events.length) return Promise.resolve();
    var el = cur.el, tiles = {}, xp = {}, lv = {};
    R.GAINLINGS.forEach(function (g) { tiles[g.id] = $('[data-gid="' + g.id + '"]', el); xp[g.id] = 0; lv[g.id] = 1; });
    if (!tiles.chest) return Promise.resolve();
    var final = listFor(cur.ctx), section = $('.six', el);
    var shown = function (id, L) {
      var f = final.filter(function (g) { return g.id === id; })[0];
      fillTile(tiles[id], { id: id, name: info(id).name, label: info(id).label, level: L, xp: xp[id], xpForLevel: R.xpForLevel(L), xpForNext: L < R.MAX_LEVEL ? R.xpForLevel(L + 1) : null, form: R.formForLevel(L), mood: f ? f.mood : 'ok', legend: false, equipped: f ? f.equipped : {} });
      paint($('canvas', tiles[id]));
    };
    replaying = true; held = null;
    section.setAttribute('aria-busy', 'true');
    R.GAINLINGS.forEach(function (g) { shown(g.id, 1); });
    var skip = document.createElement('button');
    skip.type = 'button'; skip.className = 'mn-btn six-skip'; skip.textContent = 'Skip';
    section.appendChild(skip);
    var slices = R.batches(events, SLICES), i = 0;
    return new Promise(function (resolve) {
      function finish() {
        if (!replaying) return;
        clearInterval(tick);
        replaying = false;
        skip.remove();
        section.removeAttribute('aria-busy');
        var h = held; held = null;
        render(h ? h[0] : cur.el, null, h ? h[1] : cur.ctx); // the server's own numbers
        resolve();
      }
      function step() {
        if (i >= SLICES) { finish(); return; }
        slices[i++].forEach(function (e) { if (e.gainlingId in xp) xp[e.gainlingId] += e.xp; });
        R.GAINLINGS.forEach(function (g) {
          var L = R.levelFor(xp[g.id]), up = L > lv[g.id];
          lv[g.id] = L; shown(g.id, L);
          if (up) { pop($('.six-pops', tiles[g.id]), 'LV ' + L); flash(tiles[g.id], 'lvl-flash'); }
        });
      }
      var tick = setInterval(step, REPLAY_MS / SLICES);
      skip.addEventListener('click', finish);
    });
  }

  LD.cards.six = { render: render };
  LD.minion = { replay: replay, open: function () { openFromDash(); }, close: closePage };
})();
