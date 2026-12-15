(function () {
  var LD = (window.LD = window.LD || {});
  LD.cards = LD.cards || {};
  var esc = LD.esc || function (s) { return String(s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); };
  var MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

  function h(tag, attrs, kids) {
    var e = document.createElement(tag);
    if (attrs) for (var k in attrs) {
      if (k === 'text') e.textContent = attrs[k];
      else if (k === 'cls') e.className = attrs[k];
      else if (attrs[k] === true) e.setAttribute(k, '');
      else if (attrs[k] !== false && attrs[k] != null) e.setAttribute(k, attrs[k]);
    }
    (kids || []).forEach(function (c) { if (c) e.appendChild(typeof c === 'string' ? document.createTextNode(c) : c); });
    return e;
  }
  function shortDate(d) { return d.getDate() + ' ' + MON[d.getMonth()]; }
  function num(n) { return String(Math.round(n * 10) / 10); }

  function render(el, model, ctx) {
    var ui = el.__goalsUI || (el.__goalsUI = { editing: null, removing: null });
    var canEdit = !!(ctx && ctx.goals);
    var exById = {};
    (model.exercises || []).forEach(function (x) { exById[x.templateId] = x; });
    var pinned = (model.goals && model.goals.pinned) || [];
    var suggested = (model.goals && model.goals.suggested) || [];

    function unitFor(g) {
      if (g.kind === 'sessionsPerWeek') return 'sessions/week';
      if (g.kind === 'reps') return 'reps';
      var x = exById[g.templateId];
      return x && x.perHand ? 'kg/hand' : 'kg';
    }
    function labelFor(g) {
      if (g.label) return g.label;
      var x = exById[g.templateId], t = x ? x.title.replace(/\s*\((?!Assisted|Weighted)[^)]*\)/g, '').trim() : 'Goal';
      if (g.kind === 'sessionsPerWeek') return g.target + ' sessions/week';
      if (g.kind === 'reps') return g.target + ' ' + (t.replace(/s$/, '').toLowerCase() + 's');
      return t + ' ' + g.target + ' ' + unitFor(g);
    }

    var open = !!ui.formOpen;
    // A few picks, not the whole list: soonest projected first, then the smallest step from current.
    var PICKS = Math.max(1, 3 - pinned.length);
    var picks = suggested.slice().sort(function (a, b) {
      var pa = a.projected ? +a.projected : Infinity, pb = b.projected ? +b.projected : Infinity;
      if (pa !== pb) return pa - pb;
      return (a.target - a.current) / (a.current || 1) - (b.target - b.current) / (b.current || 1);
    }).slice(0, PICKS);
    var heading = pinned.length
      ? (pinned.filter(function (p) { return p.done; }).length + ' of ' + pinned.length + ' goals hit')
      : 'Set a goal to chase';
    var hid = 'goals-h';
    var root = h('section', { cls: 'card goals-card', 'aria-labelledby': hid });
    // The body scrolls inside the pane when it is capped beside another card (the pane's edge light stays put).
    var body = h('div', { cls: 'goals-body' });
    var head = h('div', { cls: 'goals-head' }, [h('h2', { id: hid, text: heading })]);
    if (canEdit) {
      var tog = h('button', { type: 'button', id: 'goal-toggle', cls: 'goal-create', 'aria-expanded': open ? 'true' : 'false', 'aria-controls': 'goal-form', text: open ? 'Cancel' : '+ Create your own' });
      tog.addEventListener('click', function () { ui.formOpen = !ui.formOpen; render(el, model, ctx); var k = el.querySelector('#goal-kind'); if (ui.formOpen && k) k.focus(); });
      head.appendChild(tog);
    }
    root.appendChild(head);
    root.appendChild(body);

    if (pinned.length) {
      var ul = h('ul', { cls: 'goals-list' });
      pinned.forEach(function (p) {
        var g = p.goal, u = unitFor(g), li = h('li', { cls: 'goal' });
        li.appendChild(h('div', { cls: 'goal-top' }, [
          h('span', { cls: 'goal-label', text: labelFor(g) }),
          h('span', { cls: 'goal-nums' }, [h('b', { text: num(p.current) }), ' → ' + num(g.target) + ' ' + u])
        ]));
        var bar = h('div', { cls: 'bar', role: 'progressbar', 'aria-valuemin': 0, 'aria-valuemax': 100, 'aria-valuenow': Math.round(p.pct * 100), 'aria-label': labelFor(g) + ' progress' });
        var i = h('i'); i.style.width = Math.round(Math.max(0, Math.min(1, p.pct)) * 100) + '%'; bar.appendChild(i);
        li.appendChild(bar);
        var meta = h('div', { cls: 'goal-meta' });
        if (p.done) meta.appendChild(h('span', { cls: 'badge', text: 'Done' }));
        else meta.appendChild(h('span', { text: Math.round(p.pct * 100) + '% · ' + (p.projected ? 'on pace for ' + shortDate(p.projected) : 'no pace yet') }));
        li.appendChild(meta);

        if (canEdit) {
          if (ui.editing === g.id) {
            var inp = h('input', { id: 'goal-edit-' + g.id, type: 'number', inputmode: 'decimal', step: 'any', min: '0', value: g.target, 'aria-label': 'New target in ' + u });
            var f = h('form', { cls: 'goal-edit' }, [inp, h('span', { cls: 'unit faint', text: u }),
              h('button', { type: 'submit', cls: 'primary', text: 'Save' }),
              h('button', { type: 'button', text: 'Cancel' })]);
            f.lastChild.addEventListener('click', function () { ui.editing = null; render(el, model, ctx); });
            f.addEventListener('submit', function (e) {
              e.preventDefault();
              var v = parseFloat(inp.value);
              if (!(v > 0)) { inp.focus(); return; }
              ui.editing = null; ctx.goals.update(g.id, { target: v });
            });
            li.appendChild(f);
          } else if (ui.removing === g.id) {
            var c = h('div', { cls: 'goal-confirm' }, [h('span', { text: 'Remove this goal?' }),
              h('button', { type: 'button', text: 'Remove' }), h('button', { type: 'button', text: 'Keep' })]);
            c.children[1].addEventListener('click', function () { ui.removing = null; ctx.goals.remove(g.id); });
            c.children[2].addEventListener('click', function () { ui.removing = null; render(el, model, ctx); });
            li.appendChild(c);
          } else {
            var a = h('span', { cls: 'goal-actions' }, [h('button', { type: 'button', cls: 'link', text: 'Edit', 'aria-label': 'Edit target: ' + labelFor(g) }), h('button', { type: 'button', cls: 'link', text: 'Remove', 'aria-label': 'Remove goal: ' + labelFor(g) })]);
            a.children[0].addEventListener('click', function () { ui.editing = g.id; ui.removing = null; render(el, model, ctx); var n = el.querySelector('#goal-edit-' + g.id); if (n) n.focus(); });
            a.children[1].addEventListener('click', function () { ui.removing = g.id; ui.editing = null; render(el, model, ctx); });
            meta.appendChild(a);
          }
        }
        ul.appendChild(li);
      });
      body.appendChild(ul);
    }

    if (picks.length && !open) {
      body.appendChild(h('h3', { cls: 'goals-h3', text: 'Suggested next' }));
      picks.forEach(function (s) {
        var x = exById[s.templateId], unit = s.unit === 'kg' && x && x.perHand ? 'kg/hand' : s.unit;
        var title = s.title.replace(/\s*\((?!Assisted|Weighted)[^)]*\)/g, '').trim();
        var row = h('div', { cls: 'sugg' }, [h('div', { cls: 'sugg-t' }, [
          h('b', { text: title + ' ' + num(s.current) + ' → ' + num(s.target) + ' ' + unit }),
          s.projected ? (s.projected - model.now < 864e5 ? 'on pace now' : '~' + shortDate(s.projected)) : 'no pace yet'])]);
        if (canEdit) {
          var b = h('button', { type: 'button', text: 'Pin', 'aria-label': 'Pin goal: ' + title + ' ' + num(s.target) + ' ' + unit });
          b.addEventListener('click', function () {
            ctx.goals.add({ kind: s.unit === 'reps' ? 'reps' : 'lift', templateId: s.templateId, target: s.target });
          });
          row.appendChild(b);
        }
        body.appendChild(row);
      });
    }

    if (canEdit) {
      body.appendChild(buildForm(open));
    } else {
      body.appendChild(h('p', { cls: 'goals-note', text: 'Goals can’t be saved here, so editing is off.' }));
    }
    el.replaceChildren(root);

    function buildForm(isOpen) {
      var kind = h('select', { id: 'goal-kind' }, [
        h('option', { value: 'lift', text: 'Lift (weight)' }),
        h('option', { value: 'reps', text: 'Reps (bodyweight)' }),
        h('option', { value: 'sessionsPerWeek', text: 'Sessions per week' })]);
      var exSel = h('select', { id: 'goal-exercise' });
      var exLabel = h('label', { 'for': 'goal-exercise' }, ['Exercise', exSel]);
      var target = h('input', { id: 'goal-target', type: 'number', inputmode: 'decimal', step: 'any', min: '0', required: true });
      var unit = h('span', { cls: 'unit', id: 'goal-unit' });
      var err = h('p', { cls: 'goals-note', id: 'goal-err', role: 'status' });
      var submit = h('button', { type: 'submit', cls: 'primary', text: 'Add goal' });
      var form = h('form', { cls: 'goal-form', id: 'goal-form', hidden: !isOpen }, [
        h('label', { 'for': 'goal-kind' }, ['Type', kind]), exLabel,
        h('label', { 'for': 'goal-target' }, ['Target', h('div', { cls: 'row' }, [target, unit])]), submit, err]);
      function sync() {
        var k = kind.value, isS = k === 'sessionsPerWeek';
        exLabel.hidden = isS;
        exSel.replaceChildren();
        if (!isS) (model.exercises || []).filter(function (x) { return x.kind === (k === 'lift' ? 'weight' : 'bodyweight'); })
          .forEach(function (x) { exSel.appendChild(h('option', { value: x.templateId, text: x.title })); });
        var x = exById[exSel.value];
        unit.textContent = isS ? 'sessions/week' : k === 'reps' ? 'reps' : (x && x.perHand ? 'kg/hand' : 'kg');
        err.textContent = !isS && !exSel.options.length ? 'No ' + (k === 'lift' ? 'weighted' : 'bodyweight') + ' exercises logged yet.' : '';
        submit.disabled = !isS && !exSel.options.length;
      }
      kind.addEventListener('change', sync); exSel.addEventListener('change', sync); sync();
      form.addEventListener('submit', function (e) {
        e.preventDefault();
        var v = parseFloat(target.value);
        if (!(v > 0)) { err.textContent = 'Enter a target above 0.'; target.focus(); return; }
        var g = { kind: kind.value, target: v };
        if (kind.value !== 'sessionsPerWeek') g.templateId = exSel.value;
        ui.formOpen = false;
        ctx.goals.add(g);
      });
      return form;
    }
  }
  LD.cards.goals = { render: render };
  if (typeof module !== 'undefined') module.exports = LD.cards.goals;
})();
