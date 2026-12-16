(function () {
  const LD = (window.LD = window.LD || {});
  LD.cards = LD.cards || {};
  if (!LD.esc) {
    const map = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
    LD.esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => map[c]);
  }

  const nf1 = new Intl.NumberFormat(undefined, { maximumFractionDigits: 1 });
  const nf0 = new Intl.NumberFormat(undefined, { maximumFractionDigits: 0 });
  const df = new Intl.DateTimeFormat('en-GB', { weekday: 'short', day: 'numeric', month: 'short' });
  const rtf = new Intl.RelativeTimeFormat(undefined, { numeric: 'auto' });
  const fmt = {
    kg: (n) => nf1.format(n) + ' kg',
    perHand: (n) => nf1.format(n) + ' kg/hand',
    int: (n) => nf0.format(n),
    date: (d) => df.format(new Date(d)).replace(',', ''),
    min: (n) => nf0.format(n) + ' min',
    rel(d) {
      const s = (new Date(d) - Date.now()) / 1000;
      const a = Math.abs(s);
      if (a < 60) return 'just now';
      if (a < 3600) return rtf.format(Math.round(s / 60), 'minute');
      if (a < 86400) return rtf.format(Math.round(s / 3600), 'hour');
      return rtf.format(Math.round(s / 86400), 'day');
    },
  };
  LD.fmt = fmt;

  const CARDS = ['six', 'next', 'changes', 'pbs', 'history'];
  const $ = (id) => document.getElementById(id);
  let state = null;                 // latest State
  let status = { state: 'loading' };
  let flashMsg = '';                // act error shown in the header for 6 s
  let flashTimer = 0;
  let phase = 'none';               // first-connect replay: none -> running -> done
  let dirty = false;                // cards need a redraw
  let queued = false;

  // Raw Hevy templates -> the model's shape.
  function modelTemplates(raw) {
    const out = {};
    for (const id of Object.keys(raw || {})) {
      const t = raw[id];
      out[id] = { title: t.title, primary: t.primary_muscle_group, secondary: t.secondary_muscle_groups, equipment: t.equipment, type: t.type };
    }
    return out;
  }

  // Keep what the user was doing across a redraw: open sessions and horizontal swipe position.
  function captureUi(el) {
    return {
      open: Array.from(el.querySelectorAll('details[open][data-key]'), (d) => d.getAttribute('data-key')),
      scroll: Array.from(el.querySelectorAll('.pbs-row'), (r) => r.scrollLeft),
    };
  }
  function restoreUi(el, ui) {
    for (const key of ui.open) {
      const d = el.querySelector('details[data-key="' + CSS.escape(key) + '"]');
      if (d) d.open = true;
    }
    el.querySelectorAll('.pbs-row').forEach((r, i) => { if (ui.scroll[i]) r.scrollLeft = ui.scroll[i]; });
  }

  function drawCard(name, model, ctx) {
    const el = document.getElementById('card-' + name);
    const card = LD.cards[name];
    if (!el || !card) return;
    try {
      const ui = captureUi(el);
      card.render(el, model, ctx);
      restoreUi(el, ui);
    } catch (e) {
      console.error(name, e);
      el.innerHTML = '<section class="card"><p class="card-error"></p></section>';
      el.querySelector('p').textContent = 'This card could not draw: ' + (e && e.message);
    }
  }

  function flash(msg) {
    flashMsg = msg;
    clearTimeout(flashTimer);
    flashTimer = setTimeout(() => { flashMsg = ''; renderStatus(); }, 6000);
    renderStatus();
  }

  function makeCtx() {
    return {
      fmt, state, status, data: LD.data, demo: !!(LD.data && LD.data.demo), showSetup: phase === 'done',
      act(promise, opts) {
        return Promise.resolve(promise).then((st) => {
          if (st && typeof st === 'object' && st.user) { state = st; dirty = true; schedule(); }
          return { ok: true, state: st };
        }, (error) => {
          if (!(opts && opts.quiet) && !(error && error.status === 401)) flash((error && error.message) || 'Something went wrong');
          return { ok: false, error };
        });
      },
    };
  }

  function renderStatus() {
    const el = $('status');
    const signedOut = status.state === 'signed_out';
    const demo = !!(LD.data && LD.data.demo);
    el.textContent = flashMsg || (!signedOut && status.message) || (status.state === 'syncing' ? 'Syncing…' : '');
    $('demo-badge').hidden = !demo;
    $('settings-btn').hidden = signedOut || !state;
  }

  function render() {
    queued = false;
    const signedOut = status.state === 'signed_out';
    $('connect').hidden = !signedOut;
    $('home').hidden = signedOut;
    renderStatus();
    if (signedOut) $('connect-msg').textContent = status.message || '';
    if (signedOut || !state || !dirty) return;
    dirty = false;
    // Replay gate: the six level up on screen first; setup cards wait until it ends.
    let replay = false;
    if (phase === 'none' && state.sync && state.sync.firstSyncAt) {
      const key = 'ld.replayed.' + ((LD.data && LD.data.demo) ? 'demo' : state.user && state.user.id);
      if (localStorage.getItem(key) && !/[?&]replay\b/.test(location.search)) phase = 'done';
      else { phase = 'running'; replay = key; }
    }
    const ctx = makeCtx();
    let model;
    try {
      model = LD.model.build(state.workouts || [], modelTemplates(state.templates), { now: new Date() });
    } catch (e) {
      console.error('model', e);
      return;
    }
    for (const name of CARDS) drawCard(name, model, ctx);
    if (replay) {
      const finish = () => { localStorage.setItem(replay, '1'); phase = 'done'; dirty = true; schedule(); };
      const play = LD.minion && LD.minion.replay;
      Promise.resolve(play ? play(state.xpEvents || []) : null).then(finish, finish);
    }
  }

  function schedule() {
    if (!queued) { queued = true; requestAnimationFrame(render); }
  }

  function boot() {
    $('settings-btn').onclick = () => LD.settings && LD.settings.open(makeCtx());
    if (LD.data) {
      $('connect-link').href = $('demo-connect').href = LD.data.connectUrl || '#';
      LD.data.start({
        onState(st, s) { state = st; if (s) status = s; dirty = true; schedule(); },
        onStatus(s) { status = s; schedule(); },
      });
    }
    schedule();
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
  else boot();
})();
