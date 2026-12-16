// LD.settings.open(ctx): the settings dialog. Every write goes through ctx.act with quiet:true (the header is behind the modal).
(function () {
  const LD = (window.LD = window.LD || {});
  const DISCONNECT = 'Disconnect LyfeDash in Hevy: Profile settings > Apps and AI plugins';

  function el(tag, props, ...kids) {
    const e = document.createElement(tag);
    Object.assign(e, props);
    e.append(...kids);
    return e;
  }
  const isDumbbell = (t) => !!t && (t.equipment === 'dumbbell' || /\(dumbbell\)/i.test(t.title || ''));

  // Templates in enabled routines, first-seen order.
  function jumpRows(state) {
    const seen = new Map();
    for (const r of state.routines || []) {
      if (!r.enabled) continue;
      for (const ex of (r.data && r.data.exercises) || []) {
        const id = ex.exercise_template_id;
        if (id && !seen.has(id)) seen.set(id, (state.templates || {})[id] || { title: ex.title || id });
      }
    }
    return seen;
  }

  function open(ctx) {
    const state = ctx.state || {};
    const msg = el('p', { className: 'set-msg', role: 'status' });
    const say = (t) => { msg.textContent = t || ''; };
    // Runs an action; shows its error here and resolves true on success.
    const run = async (promise) => {
      say('');
      const r = await ctx.act(promise, { quiet: true });
      if (!r.ok) say((r.error && r.error.message) || 'Something went wrong');
      return r.ok;
    };

    const dlg = el('dialog', { className: 'set-dlg' });
    dlg.setAttribute('aria-labelledby', 'set-h');
    const body = el('div');

    const sync = el('button', { type: 'button', textContent: 'Sync now' });
    sync.onclick = async () => { if (await run(ctx.data.syncNow())) say('Sync started'); };

    const jumps = el('div');
    const rows = jumpRows(state);
    if (!rows.size) jumps.append(el('p', { className: 'faint', textContent: 'Turn on a routine to set weight jumps.' }));
    let n = 0;
    for (const [id, t] of rows) {
      const db = isDumbbell(t);
      const cur = (state.exerciseSettings || {})[id] && state.exerciseSettings[id].jump_kg;
      const inp = el('input', { type: 'number', min: '0', step: '0.25', inputMode: 'decimal', id: 'set-j' + n, placeholder: 'default' });
      const shown = (v) => (v == null ? '' : String(db ? v / 2 : v));
      inp.value = shown(cur);
      inp.onchange = async () => {
        const raw = inp.value.trim();
        const v = raw === '' ? null : Number(raw);
        if (v !== null && !(v >= 0)) { inp.value = shown(cur); return say('Enter a weight of 0 or more'); }
        await run(ctx.data.setJump(id, v === null ? null : db ? v * 2 : v));
      };
      jumps.append(el('div', { className: 'set-row' },
        el('label', { htmlFor: 'set-j' + n, textContent: (t.title || id) + (db ? ' (kg per hand)' : ' (kg)') }), inp));
      n++;
    }

    const out = el('button', { type: 'button', textContent: 'Log out' });
    out.onclick = async () => {
      if (!(await run(ctx.data.logout()))) return;
      localStorage.removeItem('ld.session');
      location.replace(location.pathname);
    };

    const del = el('button', { type: 'button', className: 'set-danger', textContent: 'Delete my data' });
    const confirmBox = el('div', { hidden: true });
    const yes = el('button', { type: 'button', className: 'set-danger', textContent: 'Yes, delete everything' });
    const no = el('button', { type: 'button', textContent: 'Cancel' });
    confirmBox.append(
      el('p', { textContent: 'This erases your LyfeDash data (XP, Gainlings, changes). It cannot be undone. Your Hevy account is not touched.' }),
      el('p', { textContent: DISCONNECT }),
      el('div', { className: 'set-actions' }, yes, no));
    del.onclick = () => { confirmBox.hidden = false; del.hidden = true; yes.focus(); };
    no.onclick = () => { confirmBox.hidden = true; del.hidden = false; del.focus(); };
    yes.onclick = async () => {
      if (!(await run(ctx.data.deleteAccount()))) return;
      localStorage.removeItem('ld.session');
      body.replaceChildren(el('h2', { id: 'set-h', textContent: 'Data deleted' }), el('p', { textContent: DISCONNECT }));
      const done = el('button', { type: 'button', className: 'primary', textContent: 'Done' });
      done.onclick = () => location.replace(location.pathname);
      body.append(done);
      dlg.addEventListener('close', () => location.replace(location.pathname));
      done.focus();
    };

    const close = el('button', { type: 'button', textContent: 'Close' });
    close.onclick = () => dlg.close();
    body.append(
      el('h2', { id: 'set-h', textContent: 'Settings' }),
      el('p', { textContent: (state.user && state.user.username) || '' }),
      el('div', { className: 'set-actions' }, sync),
      el('h3', { textContent: 'Weight jump per exercise' }),
      el('p', { className: 'faint', textContent: 'How much a target goes up. Blank uses the default.' }),
      jumps,
      el('h3', { textContent: 'Account' }),
      el('div', { className: 'set-actions' }, out, del),
      confirmBox, msg,
      el('div', { className: 'set-actions' }, close));
    dlg.append(body);
    dlg.addEventListener('close', () => dlg.remove());
    document.body.append(dlg);
    dlg.showModal();
  }

  LD.settings = { open };
})();
