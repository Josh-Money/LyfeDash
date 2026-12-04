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

  // seen stays null until LD.data has loaded it: the overlay never auto-plays before that.
  const state = { workouts: [], templates: {}, goals: [], seen: null, overrides: {}, stale: { storedAt: null, state: 'snapshot' } };
  const CARDS = ['headline', 'pbs', 'goals', 'muscles', 'history'];
  let queued = false;
  let lastSig = null;
  let lastModel = null;

  // What the data cards depend on. Freshness (stale) only touches the headline, so it is left out.
  // The hour is in so week rollover and the "last week so far" comparison still move on a quiet day.
  function signature() {
    const now = new Date();
    const ws = state.workouts.map((w) => w.id + '@' + (w.updated_at || '')).sort().join('|');
    return [ws, Object.keys(state.templates).length, JSON.stringify(state.goals),
      now.getFullYear(), now.getMonth(), now.getDate(), now.getHours()].join('#');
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

  function render() {
    queued = false;
    const ctx = makeCtx();
    const sig = signature();
    if (sig === lastSig && lastModel) {
      // Same data: only the freshness line in the headline can have changed.
      drawCard('headline', lastModel, ctx);
      renderStatus();
      return;
    }
    let model;
    try {
      model = LD.model.build(state.workouts, state.templates, { now: new Date(), goals: state.goals });
    } catch (e) {
      console.error('model', e);
      return;
    }
    lastSig = sig;
    lastModel = model;
    for (const name of CARDS) drawCard(name, model, ctx);
    updateHero(model, ctx);
    updateOverlay();
    renderStatus();
  }

  function makeCtx() {
    const replay = LD.overlay && LD.overlay.play ? (id) => LD.overlay.play(id, { replay: true }) : undefined;
    return { fmt, goals: LD.data && LD.data.goals ? LD.data.goals : null, stale: state.stale, replay };
  }

  // Called after every redraw and straight from onSeen / onOverrides, which the redraw signature leaves out.
  function updateOverlay() {
    if (!LD.overlay || !LD.overlay.update || !lastModel) return;
    try {
      LD.overlay.update(lastModel, { seen: state.seen, overrides: state.overrides, templates: state.templates }, makeCtx());
    } catch (e) {
      console.error('overlay', e);
    }
  }

  // The figure is optional: no LD.glow / LD.hero (or a failure inside them) never touches the cards.
  function updateHero(model, ctx) {
    if (!LD.hero || !LD.hero.update || !LD.glow || !LD.glow.compute) return;
    try {
      LD.hero.update(LD.glow.compute(state.workouts, state.templates, new Date()), model, ctx);
    } catch (e) {
      console.error('hero', e);
    }
  }
  function schedule() {
    if (!queued) { queued = true; requestAnimationFrame(render); }
  }

  function renderStatus() {
    const el = document.getElementById('status');
    if (!el) return;
    const s = state.stale;
    el.textContent = '';
    // Freshness lives in the headline card; the header only carries problems and the approval action.
    if (s.state === 'offline' && s.message) el.append(s.message);
    if (s.needsApproval && LD.data && LD.data.approve) {
      const b = document.createElement('button');
      b.type = 'button';
      b.textContent = 'Allow Hevy';
      b.onclick = () => LD.data.approve();
      el.append(b);
    }
  }

  function boot() {
    if (LD.hero && LD.hero.mount) {
      try { LD.hero.mount(document.getElementById('hero-stage')); } catch (e) { console.info('LyfeDash hero: not mounted', e); }
    }
    if (LD.overlay && LD.overlay.mount) {
      try { LD.overlay.mount(document.getElementById('overlay')); } catch (e) { console.error('overlay: not mounted', e); }
    }
    render();
    if (!LD.data || !LD.data.start) return;
    LD.data.start({
      onWorkouts(workouts, templates, stale) {
        state.workouts = workouts || [];
        state.templates = templates || {};
        if (stale) state.stale = stale;
        schedule();
      },
      onGoals(goals) { state.goals = goals || []; schedule(); },
      onStatus(stale) { state.stale = stale; schedule(); },
      onSeen(ids) { state.seen = ids || []; updateOverlay(); },
      onOverrides(map) { state.overrides = map || {}; updateOverlay(); },
    });
    setInterval(renderStatus, 60000);
    // Glow fades with time (72 h), not only with new data: recompute it every 10 min while the page stays open.
    setInterval(() => {
      if (document.hidden || !lastModel) return;
      updateHero(lastModel, makeCtx());
    }, 600000);
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
  else boot();
})();
