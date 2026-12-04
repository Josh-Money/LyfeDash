/* LyfeDash new-workout overlay: a full-screen replay of one session, performed by the hero figure.
 * Plain browser script. Exposes LD.overlay = { mount, update, play } (+ pure helpers for node tests).
 * The figure lives in the hero's fixed layer behind everything; this dialog is transparent over it
 * and carries the words on dark panels in the lower part of the screen. Every call into LD.hero,
 * LD.anim, LD.glow and LD.data is guarded: a missing or failing module leaves a text-only replay. */
(function () {
  'use strict';
  var root = typeof window !== 'undefined' ? window : {};
  var LD = (root.LD = root.LD || {});

  var STEP_MS = 4000;       // exercise screens
  var SUMMARY_MS = 6000;    // summary closes itself
  var UNSEEN_DAYS = 14;
  var HERO_WAIT_MS = 5000;  // how long an auto-play waits for the figure to finish loading
  var EXIT_MS = 320;

  /* ---------------- pure helpers (node-tested) ---------------- */

  var DAYN = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
  var MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  function round1(n) { return Math.round(n * 10) / 10; }
  function fmtOf(ctx) {
    var f = (ctx && ctx.fmt) || {};
    return {
      kg: f.kg || function (n) { return round1(n) + ' kg'; },
      perHand: f.perHand || function (n) { return round1(n) + ' kg/hand'; },
      int: f.int || function (n) { return String(Math.round(n)); },
      min: f.min || function (n) { return Math.round(n) + ' min'; },
      date: f.date || function (d) { d = new Date(d); return DAYN[d.getDay()] + ' ' + d.getDate() + ' ' + MON[d.getMonth()]; }
    };
  }

  // Which workout auto-plays. `skip` = ids already auto-played or dismissed this page load.
  // Returns null, or { id, unseen: [all unseen ids, newest first], more: N }.
  function pick(workouts, seen, now, skip) {
    if (seen == null) return null;
    var seenSet = {}, i;
    for (i = 0; i < seen.length; i++) seenSet[seen[i]] = true;
    var cutoff = +new Date(now) - UNSEEN_DAYS * 864e5;
    var unseen = (workouts || []).filter(function (w) {
      return w && w.id != null && !seenSet[w.id] && !(skip && skip[w.id]) && +new Date(w.start) >= cutoff;
    }).sort(function (a, b) { return +new Date(b.start) - +new Date(a.start); });
    if (!unseen.length) return null;
    return { id: unseen[0].id, unseen: unseen.map(function (w) { return w.id; }), more: unseen.length - 1 };
  }

  function header(w, fmt) {
    return [String(w.title || 'Workout').toUpperCase(), fmt.date(w.start), fmt.min(w.minutes || 0)].join(' · ');
  }

  // "12 × 40 kg/hand", "12 × 82.5 kg", or "12 reps" for bodyweight sets.
  function setText(s, perHand, fmt) {
    var reps = s.reps == null ? 0 : s.reps;
    if (s.weight == null || !(s.weight > 0)) return reps + (reps === 1 ? ' rep' : ' reps');
    return reps + ' × ' + (perHand ? fmt.perHand(s.weight) : fmt.kg(s.weight));
  }

  function statsByTemplate(model) {
    var m = {};
    ((model && model.exercises) || []).forEach(function (x) { m[x.templateId] = x; });
    return m;
  }

  // Headline value for a PB exercise: this session's top set in the PB's unit (so a replay of an older
  // session shows what that session lifted), falling back to the model's headline best.
  function pbValue(ex, stat, fmt) {
    var kind = stat ? stat.kind : (ex.sets || []).some(function (s) { return s.weight > 0; }) ? 'weight' : 'bodyweight';
    var perHand = !!(stat && stat.perHand);
    var top = null;
    (ex.sets || []).forEach(function (s) {
      var v = kind === 'bodyweight' ? s.reps : s.weight;
      if (v != null && (top == null || v > top)) top = v;
    });
    if (top == null && stat && stat.best) top = stat.best.value;
    if (top == null) return '';
    if (kind === 'bodyweight') return top + (top === 1 ? ' rep' : ' reps');
    return perHand ? fmt.perHand(top) : fmt.kg(top);
  }

  function goalLabel(gp, stats) {
    var g = gp.goal || {};
    if (g.label) return g.label;
    if (g.kind === 'sessionsPerWeek') return g.target + ' sessions a week';
    var st = stats[g.templateId];
    var name = st ? st.title : 'Lift';
    if (g.kind === 'reps') return name + ' · ' + g.target + ' reps';
    return name + ' · ' + g.target + ' kg' + (st && st.perHand ? '/hand' : '');
  }

  function liveText(ex, i, n, perHand, fmt) {
    var sets = (ex.sets || []).length;
    return 'Exercise ' + (i + 1) + ' of ' + n + ': ' + ex.title + (ex.pb ? ', personal best' : '') + '. ' +
      (ex.sets || []).map(function (s) { return setText(s, perHand, fmt); }).join(', ') + (sets ? '.' : 'No working sets.');
  }

  var api = { mount: mount, update: update, play: play, pick: pick, header: header, setText: setText, pbValue: pbValue,
    goalLabel: goalLabel, state: stateOf };
  LD.overlay = api;
  if (typeof module !== 'undefined') module.exports = api;
  if (typeof document === 'undefined') return;

  /* ---------------- module state ---------------- */

  var S = {
    el: null, dlg: null,
    model: null, seen: null, overrides: {}, templates: {}, ctx: null,
    handled: {},          // workout ids auto-played or dismissed this page load
    pending: false,       // an auto-play is waiting (hero loading / tab hidden)
    open: false, run: null
  };
  var reduced = root.matchMedia ? root.matchMedia('(prefers-reduced-motion: reduce)') : { matches: false };

  function stateOf() {
    var r = S.run;
    return { open: S.open, workoutId: r ? r.w.id : null, screen: r ? r.i : -1, screens: r ? r.n + 1 : 0,
      paused: r ? r.paused : false, figure: r ? r.figure : false, picker: !!(r && r.picker), handled: Object.keys(S.handled) };
  }

  function safe(fn, fallback) {
    try { return fn(); } catch (e) { console.warn('LyfeDash overlay:', e); return fallback; }
  }
  function has(obj, path) {
    var o = LD;
    for (var i = 0; i < path.length; i++) { o = o && o[path[i]]; }
    return typeof o === 'function';
  }

  function h(tag, attrs, kids) {
    var e = document.createElement(tag);
    if (attrs) for (var k in attrs) {
      if (k === 'text') e.textContent = attrs[k];
      else if (k === 'cls') e.className = attrs[k];
      else if (attrs[k] != null && attrs[k] !== false) e.setAttribute(k, attrs[k]);
    }
    (kids || []).forEach(function (c) { if (c) e.appendChild(typeof c === 'string' ? document.createTextNode(c) : c); });
    return e;
  }
  var SVGNS = 'http://www.w3.org/2000/svg';
  function icon(d) {
    var s = document.createElementNS(SVGNS, 'svg');
    s.setAttribute('viewBox', '0 0 24 24'); s.setAttribute('aria-hidden', 'true'); s.setAttribute('focusable', 'false');
    var p = document.createElementNS(SVGNS, 'path');
    p.setAttribute('d', d);
    s.appendChild(p);
    return s;
  }
  var I_PAUSE = 'M8 5v14M16 5v14', I_PLAY = 'M7 4.5v15l12.5-7.5z', I_PREV = 'M15 5l-7 7 7 7', I_NEXT = 'M9 5l7 7-7 7';

  /* ---------------- mount ---------------- */

  function mount(el) {
    if (!el || S.dlg) return;
    S.el = el;
    var d = h('dialog', { cls: 'ov', 'aria-labelledby': 'ov-title' });
    d.innerHTML =
      '<div class="ov-frame">' +
        '<header class="ov-head">' +
          '<ol class="ov-steps" aria-hidden="true"></ol>' +
          '<div class="ov-head-row">' +
            '<h2 class="ov-title" id="ov-title"></h2>' +
            '<div class="ov-ctrls">' +
              '<button type="button" class="ov-icon ov-pause" aria-label="Pause"></button>' +
              '<button type="button" class="ov-skip">Skip</button>' +
            '</div>' +
          '</div>' +
        '</header>' +
        '<div class="ov-stage"></div>' +
        '<section class="ov-panel" aria-labelledby="ov-screen-h"><div class="ov-screen"></div></section>' +
        '<p class="ov-live" aria-live="polite" aria-atomic="true"></p>' +
      '</div>';
    el.replaceChildren(d);
    S.dlg = d;
    var pause = d.querySelector('.ov-pause');
    pause.appendChild(icon(I_PAUSE));
    pause.addEventListener('click', function () { togglePause(); });
    d.querySelector('.ov-skip').addEventListener('click', function () { finish('skip'); });
    d.addEventListener('cancel', function (e) {          // Esc
      e.preventDefault();
      if (S.run && S.run.picker) closePicker(true); else finish('skip');
    });
    document.addEventListener('keydown', onKey);
    // A forced close (e.g. a second Esc the browser will not let us cancel) still counts as Skip.
    d.addEventListener('close', function () { if (S.run && !S.run.closing) finish('skip'); });
    bindGestures(d);
    document.addEventListener('visibilitychange', function () {
      if (!document.hidden && S.pending) { S.pending = false; maybeAutoPlay(); }
    });
  }

  /* ---------------- update / auto-play ---------------- */

  function update(model, opts, ctx) {
    S.model = model || null;
    opts = opts || {};
    if (opts.seen !== undefined) S.seen = opts.seen;
    S.overrides = opts.overrides || {};
    S.templates = opts.templates || {};
    S.ctx = ctx || S.ctx;
    if (S.run && S.run.picker) renderPickerList();
    maybeAutoPlay();
  }

  function maybeAutoPlay() {
    if (!S.dlg || S.open || S.pending || !S.model) return;
    var p = pick(S.model.workouts, S.seen, (S.model.now || new Date()), S.handled);
    if (!p) return;
    if (document.hidden) { S.pending = true; return; }
    S.pending = true;
    whenHeroSettled(function () {
      S.pending = false;
      if (S.open) return;
      var again = pick(S.model && S.model.workouts, S.seen, (S.model && S.model.now) || new Date(), S.handled);
      if (!again) return;
      again.unseen.forEach(function (id) { S.handled[id] = true; });
      start(again.id, { replay: false, unseen: again.unseen, more: again.more });
    });
  }

  // Give the figure a moment to finish loading so the first replay is performed, not text-only.
  function whenHeroSettled(cb) {
    var t0 = Date.now();
    (function poll() {
      var st = has(LD, ['hero', 'state']) ? safe(function () { return LD.hero.state(); }, null) : null;
      if (!st || st.status !== 'loading' || Date.now() - t0 > HERO_WAIT_MS) setTimeout(cb, 600);
      else setTimeout(poll, 150);
    })();
  }

  function play(workoutId, opts) {
    var replay = !(opts && opts.replay === false);
    if (S.open || !S.dlg) return Promise.resolve(false);
    if (!replay) {
      var p = pick(S.model && S.model.workouts, S.seen, (S.model && S.model.now) || new Date(), null);
      var unseen = p ? p.unseen : [workoutId];
      if (unseen.indexOf(workoutId) < 0) unseen = [workoutId].concat(unseen);
      unseen.forEach(function (id) { S.handled[id] = true; });
      return start(workoutId, { replay: false, unseen: unseen, more: unseen.length - 1 });
    }
    return start(workoutId, { replay: true, unseen: [], more: 0 });
  }

  /* ---------------- run ---------------- */

  function start(id, o) {
    var w = ((S.model && S.model.workouts) || []).filter(function (x) { return x.id === id; })[0];
    if (!w) return Promise.resolve(false);
    var fmt = fmtOf(S.ctx);
    var stats = statsByTemplate(S.model);
    var r = S.run = {
      w: w, fmt: fmt, stats: stats, replay: o.replay, unseen: o.unseen, more: o.more,
      n: (w.exercises || []).length, i: -1, paused: false, picker: false,
      timer: null, due: 0, left: 0, figure: false, staging: true,
      opener: document.activeElement, done: null
    };
    var promise = new Promise(function (res) { r.done = res; });
    S.open = true;

    var d = S.dlg;
    var parts = header(w, fmt).split(' · ');
    d.querySelector('.ov-title').replaceChildren(h('span', { cls: 'ov-t', text: parts[0] }), h('span', { cls: 'ov-sep', text: ' · ' }),
      h('span', { cls: 'ov-meta', text: parts.slice(1).join(' · ') }));
    var steps = d.querySelector('.ov-steps');
    steps.replaceChildren();
    for (var k = 0; k <= r.n; k++) steps.appendChild(h('li', null, [h('i')]));
    d.querySelector('.ov-screen').replaceChildren();
    d.querySelector('.ov-live').textContent = '';
    setPauseUi(false);
    // Optimistic: with a figure on the page the dialog starts clear so its step forward is visible.
    var heroOn = document.documentElement.classList.contains('hero-on') && has(LD, ['hero', 'stage']);
    d.classList.toggle('ov--clear', heroOn);
    d.classList.toggle('ov--text', !heroOn);
    d.classList.remove('ov--out');
    document.documentElement.classList.add('ov-open');
    try { d.showModal(); } catch (e) { d.setAttribute('open', ''); }
    d.querySelector('.ov-skip').focus();

    var staged = heroOn ? Promise.resolve(safe(function () { return LD.hero.stage(true); }, false)).catch(function () { return false; })
      : Promise.resolve(false);
    staged.then(function (ok) {
      if (S.run !== r) return;
      r.figure = !!ok;
      r.staging = false;
      d.classList.toggle('ov--clear', r.figure);
      d.classList.toggle('ov--text', !r.figure);
      go(0);
    });
    return promise;
  }

  function perform(spec) {
    var r = S.run;
    if (!r || !r.figure || !has(LD, ['hero', 'perform'])) return;
    safe(function () {
      var p = LD.hero.perform(spec);
      if (p && p.catch) p.catch(function (e) { console.warn('LyfeDash overlay: perform', e); });
    });
  }

  function matchFor(ex) {
    var tpl = (S.templates && S.templates[ex.templateId]) || null;
    var m = has(LD, ['anim', 'match']) ? safe(function () { return LD.anim.match(ex.title, tpl, S.overrides || {}, ex.templateId); }, null) : null;
    return { tpl: tpl, m: m || { pattern: null, variant: null, source: 'none' } };
  }

  function performExercise(ex) {
    var mt = matchFor(ex);
    if (!mt.m.pattern) { perform(null); return mt.m; }
    var regions = has(LD, ['glow', 'regionsFor']) ? safe(function () { return LD.glow.regionsFor(mt.tpl, ex.title); }, {}) : {};
    perform({ pattern: mt.m.pattern, variant: mt.m.variant, regions: regions || {} });
    return mt.m;
  }

  function go(i) {
    var r = S.run;
    if (!r || r.staging) return;
    if (i < 0) i = 0;
    if (i > r.n) { finish('done'); return; }
    if (r.picker) closePicker(false);
    var back = i < r.i;
    r.i = i;
    var screen = i < r.n ? exerciseScreen(r.w.exercises[i], i) : summaryScreen();
    // Focus inside the outgoing screen (e.g. the Next button) moves to its twin in the new one,
    // so it never drops to <body> and keyboard control keeps working.
    var host = S.dlg.querySelector('.ov-screen'), act = document.activeElement, twin = null;
    if (act && host.contains(act)) {
      twin = ['ov-next', 'ov-prev', 'ov-wrong'].filter(function (c) { return act.classList.contains(c); })[0] || 'ov-next';
    }
    swap(screen, back);
    if (twin) {
      var f = screen.querySelector('.' + twin + ':not(:disabled)') || screen.querySelector('.ov-next');
      (f || S.dlg.querySelector('.ov-skip')).focus({ preventScroll: true });
    }
    var live = S.dlg.querySelector('.ov-live');
    live.textContent = i < r.n ? liveText(r.w.exercises[i], i, r.n, !!(r.stats[r.w.exercises[i].templateId] || {}).perHand, r.fmt)
      : 'Summary. ' + S.dlg.querySelector('#ov-screen-h').textContent + '.';
    if (i < r.n) performExercise(r.w.exercises[i]); else perform(null);
    arm(i < r.n ? STEP_MS : SUMMARY_MS);
    paintSteps();
  }

  function swap(screen, back) {
    var host = S.dlg.querySelector('.ov-screen');
    screen.classList.add('ov-in');
    if (back) screen.classList.add('ov-back');
    host.replaceChildren(screen);
    S.dlg.querySelector('.ov-panel').scrollTop = 0;
    S.dlg.classList.toggle('ov--summary', screen.classList.contains('ov-summary'));
    // Next frame: drop the entry class so the CSS transition runs from the offset state.
    requestAnimationFrame(function () { requestAnimationFrame(function () { screen.classList.remove('ov-in', 'ov-back'); }); });
  }

  function arm(ms) {
    var r = S.run;
    clearTimeout(r.timer);
    r.left = ms; r.total = ms;
    if (r.paused) return;
    r.due = Date.now() + ms;
    r.timer = setTimeout(function () { if (S.run === r && !r.paused) go(r.i + 1); }, ms);
  }

  function togglePause(force) {
    var r = S.run;
    if (!r) return;
    var want = force == null ? !r.paused : force;
    if (want === r.paused) return;
    r.paused = want;
    if (want) { clearTimeout(r.timer); r.left = Math.max(0, r.due - Date.now()); }
    else if (!r.staging) {
      r.due = Date.now() + r.left;
      r.timer = setTimeout(function () { if (S.run === r && !r.paused) go(r.i + 1); }, r.left);
    }
    setPauseUi(want);
    paintSteps(true);
  }

  function setPauseUi(paused) {
    var b = S.dlg.querySelector('.ov-pause');
    b.setAttribute('aria-label', paused ? 'Play' : 'Pause');
    b.setAttribute('aria-pressed', paused ? 'true' : 'false');
    b.replaceChildren(icon(paused ? I_PLAY : I_PAUSE));
    S.dlg.classList.toggle('ov--paused', paused);
  }

  // Progress segments: done ones full, the current one fills over its remaining time.
  function paintSteps(keep) {
    var r = S.run;
    var lis = S.dlg.querySelectorAll('.ov-steps li');
    for (var k = 0; k < lis.length; k++) {
      var bar = lis[k].firstChild;
      lis[k].className = k < r.i ? 'done' : k === r.i ? 'now' : '';
      if (k !== r.i) { bar.style.animation = ''; continue; }
      if (keep) continue; // pause/resume: CSS play-state handles it
      bar.style.animation = 'none';
      void bar.offsetWidth;
      bar.style.animation = '';
      bar.style.animationDuration = r.total + 'ms';
    }
  }

  function finish(why) {
    var r = S.run;
    if (!r || r.closing) return;
    r.closing = true;
    clearTimeout(r.timer);
    if (!r.replay && r.unseen.length && has(LD, ['data', 'markSeen'])) {
      safe(function () {
        var p = LD.data.markSeen(r.unseen.slice());
        if (p && p.catch) p.catch(function (e) { console.warn('LyfeDash overlay: markSeen', e); });
      });
    }
    if (r.figure && has(LD, ['hero', 'stage'])) {
      safe(function () { var p = LD.hero.stage(false); if (p && p.catch) p.catch(function () {}); });
    }
    var d = S.dlg;
    d.classList.add('ov--out');
    document.documentElement.classList.remove('ov-open');
    setTimeout(function () {
      if (d.open) safe(function () { d.close(); });
      d.removeAttribute('open');
      d.classList.remove('ov--out', 'ov--paused');
      S.dlg.querySelector('.ov-screen').replaceChildren();
      S.open = false;
      S.run = null;
      var back = r.opener;
      if (back && back.isConnected && back.focus && back !== document.body) safe(function () { back.focus({ preventScroll: true }); });
      r.done(why);
      maybeAutoPlay();
    }, reduced.matches ? 0 : EXIT_MS);
  }

  /* ---------------- screens ---------------- */

  function exerciseScreen(ex, i) {
    var r = S.run, fmt = r.fmt;
    var stat = r.stats[ex.templateId];
    var perHand = !!(stat && stat.perHand);
    var name = h('h3', { cls: 'ov-name', id: 'ov-screen-h' }, [h('span', { text: ex.title })]);
    if (ex.pb) name.appendChild(h('span', { cls: 'badge ov-pb', text: 'PB' }));
    var sets = (ex.sets || []);
    var list = h('ol', { cls: 'ov-sets', 'aria-label': sets.length + (sets.length === 1 ? ' working set' : ' working sets') });
    sets.forEach(function (s, k) {
      list.appendChild(h('li', null, [h('span', { cls: 'ov-set-n', text: String(k + 1), 'aria-hidden': 'true' }),
        h('span', { cls: 'ov-set-v', text: setText(s, perHand, fmt) }),
        s.type === 'failure' || s.type === 'dropset' ? h('span', { cls: 'ov-set-t', text: s.type === 'failure' ? 'to failure' : 'drop set' }) : null]));
    });
    if (!sets.length) list.appendChild(h('li', { cls: 'ov-set-none', text: 'No working sets logged' }));

    var m = matchFor(ex).m;
    var label = moveLabel(m.pattern);
    var foot = h('div', { cls: 'ov-foot' }, [
      h('p', { cls: 'ov-move', text: m.pattern ? label : 'No move for this one yet' }),
      h('button', { type: 'button', cls: 'ov-link ov-wrong', 'aria-haspopup': 'true', 'aria-expanded': 'false', text: 'Wrong move?' }),
      navButtons()
    ]);
    foot.querySelector('.ov-wrong').addEventListener('click', function (e) { e.stopPropagation(); openPicker(); });
    return h('div', { cls: 'ov-card', 'data-i': String(i) }, [name, list, foot]);
  }

  function navButtons() {
    var r = S.run;
    var prev = h('button', { type: 'button', cls: 'ov-icon ov-prev', 'aria-label': 'Previous' });
    prev.appendChild(icon(I_PREV));
    var next = h('button', { type: 'button', cls: 'ov-icon ov-next', 'aria-label': r.i >= r.n ? 'Close' : 'Next' });
    next.appendChild(icon(I_NEXT));
    if (r.i <= 0) prev.disabled = true;
    prev.addEventListener('click', function (e) { e.stopPropagation(); go(S.run.i - 1); });
    next.addEventListener('click', function (e) { e.stopPropagation(); go(S.run.i + 1); });
    return h('div', { cls: 'ov-nav' }, [prev, next]);
  }

  function moveLabel(pattern) {
    if (!pattern) return '';
    var list = has(LD, ['anim', 'patterns']) ? safe(function () { return LD.anim.patterns(); }, []) : [];
    for (var k = 0; k < list.length; k++) if (list[k].id === pattern) return list[k].label;
    return pattern.replace(/_/g, ' ');
  }

  function summaryScreen() {
    var r = S.run, w = r.w, fmt = r.fmt;
    var pbs = (w.exercises || []).filter(function (x) { return x.pb; });
    var title = pbs.length ? pbs.length + (pbs.length === 1 ? ' new PB' : ' new PBs') : 'Session logged';
    var kids = [h('h3', { cls: 'ov-name', id: 'ov-screen-h', text: title })];

    kids.push(h('dl', { cls: 'ov-figs' }, [
      h('div', null, [h('dt', { text: 'Volume' }), h('dd', { cls: 'num', text: fmt.kg(w.volume || 0) })]),
      h('div', null, [h('dt', { text: 'Sets' }), h('dd', { cls: 'num', text: fmt.int(w.sets || 0) })]),
      h('div', null, [h('dt', { text: 'Time' }), h('dd', { cls: 'num', text: fmt.min(w.minutes || 0) })])
    ]));

    if (pbs.length) {
      var ul = h('ul', { cls: 'ov-pbs', 'aria-label': 'New personal bests' });
      pbs.forEach(function (x) {
        ul.appendChild(h('li', null, [h('span', { cls: 'ov-pbs-t', text: x.title }),
          h('span', { cls: 'ov-pbs-v num', text: pbValue(x, r.stats[x.templateId], fmt) })]));
      });
      kids.push(ul);
    }

    var pinned = ((S.model && S.model.goals && S.model.goals.pinned) || []);
    if (pinned.length) {
      var gl = h('ul', { cls: 'ov-goals', 'aria-label': 'Pinned goals' });
      pinned.forEach(function (gp) {
        var pct = Math.max(0, Math.min(1, gp.pct || 0));
        var bar = h('div', { cls: 'bar', role: 'progressbar', 'aria-valuemin': '0', 'aria-valuemax': '100', 'aria-valuenow': String(Math.round(pct * 100)),
          'aria-label': goalLabel(gp, r.stats) }, [h('i')]);
        bar.firstChild.style.width = (pct * 100).toFixed(1) + '%';
        gl.appendChild(h('li', null, [h('div', { cls: 'ov-goal-row' }, [h('span', { text: goalLabel(gp, r.stats) }),
          h('span', { cls: 'ov-goal-pct num' + (gp.done ? ' lime' : ''), text: gp.done ? 'Done' : Math.round(pct * 100) + '%' })]), bar]));
      });
      kids.push(gl);
    }

    if (!r.replay && r.more > 0) {
      kids.push(h('p', { cls: 'ov-more', text: '+' + r.more + (r.more === 1 ? ' more session' : ' more sessions') + ' since you last checked' }));
    }
    kids.push(h('div', { cls: 'ov-foot' }, [h('p', { cls: 'ov-move', text: 'Tap to return to the dashboard' }), navButtons()]));
    return h('div', { cls: 'ov-card ov-summary' }, kids);
  }

  /* ---------------- override picker ---------------- */

  function openPicker() {
    var r = S.run;
    if (!r || r.i >= r.n) return;
    r.wasPaused = r.paused;
    togglePause(true);
    r.picker = true;
    var card = S.dlg.querySelector('.ov-card');
    var btn = card.querySelector('.ov-wrong');
    btn.setAttribute('aria-expanded', 'true');
    var sheet = h('div', { cls: 'ov-pick', role: 'group', 'aria-labelledby': 'ov-pick-h' }, [
      h('div', { cls: 'ov-pick-head' }, [h('h4', { id: 'ov-pick-h', text: 'Which move is it?' }),
        h('button', { type: 'button', cls: 'ov-link ov-pick-close', text: 'Done' })]),
      h('p', { cls: 'ov-pick-sub', text: 'Applies to every session with this exercise.' }),
      h('ul', { cls: 'ov-pick-list' })
    ]);
    sheet.querySelector('.ov-pick-close').addEventListener('click', function (e) { e.stopPropagation(); closePicker(true); });
    sheet.addEventListener('click', function (e) { e.stopPropagation(); });
    card.appendChild(sheet);
    card.classList.add('ov-card--pick');
    renderPickerList();
    var cur = sheet.querySelector('[aria-pressed="true"]') || sheet.querySelector('.ov-pick-list button');
    if (cur) cur.focus();
  }

  function renderPickerList() {
    var r = S.run;
    var ul = S.dlg && S.dlg.querySelector('.ov-pick-list');
    if (!r || !ul || r.i >= r.n) return;
    var ex = r.w.exercises[r.i];
    var cur = (S.overrides || {})[ex.templateId] || null;
    var auto = matchFor({ title: ex.title, templateId: ex.templateId }); // includes override; recompute without
    var autoM = has(LD, ['anim', 'match']) ? safe(function () { return LD.anim.match(ex.title, auto.tpl, {}, ex.templateId); }, null) : null;
    var autoLabel = autoM && autoM.pattern ? moveLabel(autoM.pattern) : 'none';
    var list = has(LD, ['anim', 'patterns']) ? safe(function () { return LD.anim.patterns(); }, []) : [];
    var items = [{ id: null, label: 'Automatic', hint: autoLabel }].concat(list);
    var focused = document.activeElement && ul.contains(document.activeElement) ? document.activeElement.getAttribute('data-id') : undefined;
    ul.replaceChildren();
    items.forEach(function (it) {
      var b = h('button', { type: 'button', 'data-id': it.id == null ? '' : it.id, 'aria-pressed': (it.id || null) === cur ? 'true' : 'false' },
        [h('span', { text: it.label }), it.hint ? h('span', { cls: 'ov-pick-hint', text: it.hint }) : null]);
      b.addEventListener('click', function (e) { e.stopPropagation(); choose(ex, it.id || null); });
      ul.appendChild(h('li', it.id == null ? { cls: 'ov-pick-auto' } : null, [b]));
    });
    if (focused !== undefined) {
      var again = ul.querySelector('[data-id="' + (focused || '') + '"]');
      if (again) again.focus();
    }
  }

  function choose(ex, pattern) {
    var r = S.run;
    if (!r) return;
    // Apply locally at once so the figure re-performs now; the data layer's onOverrides confirms later.
    var next = Object.assign({}, S.overrides || {});
    if (pattern) next[ex.templateId] = pattern; else delete next[ex.templateId];
    S.overrides = next;
    if (has(LD, ['data', 'overrides', 'set'])) {
      safe(function () {
        var p = LD.data.overrides.set(ex.templateId, pattern);
        if (p && p.catch) p.catch(function (e) { console.warn('LyfeDash overlay: override', e); });
      });
    }
    var m = performExercise(ex);
    var moveEl = S.dlg.querySelector('.ov-card .ov-move');
    if (moveEl) moveEl.textContent = m.pattern ? moveLabel(m.pattern) : 'No move for this one yet';
    renderPickerList();
    S.dlg.querySelector('.ov-live').textContent = 'Move set to ' + (pattern ? moveLabel(pattern) : 'automatic') + '.';
  }

  function closePicker(focusBack) {
    var r = S.run;
    if (!r || !r.picker) return;
    r.picker = false;
    var card = S.dlg.querySelector('.ov-card');
    var sheet = card && card.querySelector('.ov-pick');
    if (sheet) sheet.remove();
    if (card) card.classList.remove('ov-card--pick');
    var btn = card && card.querySelector('.ov-wrong');
    if (btn) { btn.setAttribute('aria-expanded', 'false'); if (focusBack) btn.focus(); }
    // Stay paused: the user is checking the move. Play resumes the replay.
  }

  /* ---------------- input ---------------- */

  function onKey(e) {
    var r = S.run;
    if (!r || r.closing || !S.open || e.defaultPrevented || e.altKey || e.ctrlKey || e.metaKey) return;
    var inPick = r.picker && e.target.closest && e.target.closest('.ov-pick');
    if (e.key === 'ArrowRight' && !inPick) { e.preventDefault(); go(r.i + 1); }
    else if (e.key === 'ArrowLeft' && !inPick) { e.preventDefault(); go(r.i - 1); }
    else if ((e.key === ' ' || e.key === 'Spacebar') && !inPick) { e.preventDefault(); go(r.i + 1); }
  }

  function bindGestures(d) {
    var p = null;
    d.addEventListener('pointerdown', function (e) {
      if (!S.run || e.button > 0) return;
      p = { x: e.clientX, y: e.clientY, t: Date.now(), id: e.pointerId };
    });
    d.addEventListener('pointercancel', function () { p = null; });
    d.addEventListener('pointerup', function (e) {
      var r = S.run, s = p; p = null;
      if (!r || !s || s.id !== e.pointerId || r.closing) return;
      if (e.target.closest('button, a, .ov-pick, .ov-head')) return;
      var dx = e.clientX - s.x, dy = e.clientY - s.y;
      if (Math.abs(dx) > 40 && Math.abs(dx) > Math.abs(dy) * 1.3) { go(r.i + (dx < 0 ? 1 : -1)); return; }
      if (Math.abs(dx) < 10 && Math.abs(dy) < 10 && Date.now() - s.t < 600) {
        if (r.picker) { closePicker(false); return; }
        go(r.i + 1);
      }
    });
  }
})();
