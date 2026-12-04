(function () {
  var LD = (window.LD = window.LD || {});
  LD.cards = LD.cards || {};
  var MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  var DAYN = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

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
  function parse(s) { var p = s.split('-'); return new Date(+p[0], +p[1] - 1, +p[2]); }
  function iso(d) { return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); }

  function render(el, model, ctx) {
    var fmt = (ctx && ctx.fmt) || {};
    var f = {
      int: fmt.int || function (n) { return Math.round(n).toLocaleString('en-GB'); },
      kg: fmt.kg || function (n) { return (Math.round(n * 10) / 10) + ' kg'; },
      perHand: fmt.perHand || function (n) { return (Math.round(n * 10) / 10) + ' kg/hand'; },
      min: fmt.min || function (n) { return Math.round(n) + ' min'; },
      date: fmt.date || function (d) { return DAYN[d.getDay()] + ' ' + d.getDate() + ' ' + MON[d.getMonth()]; }
    };
    var heat = model.heat || [];
    var perHand = {};
    (model.exercises || []).forEach(function (x) { perHand[x.templateId] = !!x.perHand; });

    var last28 = heat.slice(-28), n28 = 0;
    last28.forEach(function (d) { n28 += d.sessions; });
    var root = h('section', { cls: 'card', 'aria-labelledby': 'history-h' });
    root.appendChild(h('h2', { id: 'history-h', text: n28 + (n28 === 1 ? ' session' : ' sessions') + ' in the last 4 weeks' }));
    root.appendChild(h('p', { cls: 'sub', text: 'Last 26 weeks, darker means more volume.' }));

    if (heat.length) {
      var vols = heat.filter(function (d) { return d.volume > 0; }).map(function (d) { return d.volume; }).sort(function (a, b) { return a - b; });
      function q(p) { return vols.length ? vols[Math.min(vols.length - 1, Math.floor(p * vols.length))] : 0; }
      var q1 = q(.25), q2 = q(.5), q3 = q(.75);
      function level(d) {
        if (!d.sessions && !d.volume) return 0;
        if (d.volume <= q1) return 1;
        return d.volume <= q2 ? 2 : d.volume <= q3 ? 3 : 4;
      }
      var first = parse(heat[0].date), lead = (first.getDay() + 6) % 7;
      var grid = h('div', { cls: 'heat', role: 'img', 'aria-label': 'Training calendar, ' + n28 + ' sessions in the last 4 weeks' });
      var months = h('div', { cls: 'heat-months', 'aria-hidden': 'true' });
      var todayIso = heat[heat.length - 1].date, lastMonth = -1, lastLabelCol = -10;
      var cells = [];
      for (var i = 0; i < lead; i++) cells.push(null);
      heat.forEach(function (d) { cells.push(d); });
      cells.forEach(function (d, idx) {
        var col = Math.floor(idx / 7), row = idx % 7;
        if (!d) { grid.appendChild(h('i', { cls: 'pad' })); return; }
        var dt = parse(d.date);
        if (row === 0 || idx === lead) {
          if (dt.getMonth() !== lastMonth && col - lastLabelCol >= 3) {
            var s = h('span', { text: MON[dt.getMonth()] }); s.style.gridColumn = String(col + 1);
            months.appendChild(s); lastLabelCol = col;
          }
          lastMonth = dt.getMonth();
        }
        var c = h('i', { cls: 'l' + level(d) + (d.date === todayIso ? ' today' : ''), title: f.date(dt) + (d.sessions ? ': ' + f.int(d.volume) + ' kg' : '') });
        if (!level(d)) c.className = d.date === todayIso ? 'today' : '';
        grid.appendChild(c);
      });
      root.appendChild(months);
      root.appendChild(grid);
      root.appendChild(h('div', { cls: 'heat-legend', 'aria-hidden': 'true' }, ['Less', h('i'), h('i', { cls: 'l1' }), h('i', { cls: 'l2' }), h('i', { cls: 'l3' }), h('i', { cls: 'l4' }), 'More']));
    } else {
      root.appendChild(h('p', { cls: 'empty', text: 'No sessions yet. Your calendar fills in as you train.' }));
    }

    var recent = (model.workouts || []).slice(0, 8);
    if (recent.length) {
      root.appendChild(h('h3', { cls: 'sess-h', text: 'Recent sessions' }));
      recent.forEach(function (w) {
        var pbs = w.exercises.filter(function (x) { return x.pb; }).length;
        var sum = h('summary', null, [h('div', { cls: 'sess-main' }, [
          h('span', { cls: 'sess-title', text: w.title }),
          h('span', { cls: 'sess-sub', text: f.date(w.start) + ' · ' + f.min(w.minutes) + ' · ' + f.int(w.volume) + ' kg' })])]);
        if (pbs) sum.insertBefore(h('span', { cls: 'badge', text: pbs + ' PB' }), sum.firstChild.nextSibling);
        var body = h('div', { cls: 'sess-body' });
        w.exercises.forEach(function (x) {
          var ph = perHand[x.templateId];
          var txt = x.sets.map(function (s) {
            return s.weight == null ? s.reps + ' reps' : (ph ? f.perHand(s.weight) : f.kg(s.weight)) + ' × ' + s.reps;
          }).join(' · ');
          body.appendChild(h('div', null, [
            h('div', { cls: 'sess-ex-t' }, [x.title, x.pb ? h('span', { cls: 'badge', text: 'PB' }) : null]),
            h('p', { cls: 'sess-sets', text: txt })]));
        });
        if (ctx && typeof ctx.replay === 'function') {
          var rb = h('button', { type: 'button', cls: 'sess-replay', 'aria-label': 'Replay ' + w.title + ', ' + f.date(w.start), text: 'Replay' });
          rb.addEventListener('click', function () { ctx.replay(w.id); });
          body.appendChild(rb);
        }
        root.appendChild(h('details', { cls: 'sess', 'data-key': w.id }, [sum, body]));
      });
    }
    el.replaceChildren(root);
  }
  LD.cards.history = { render: render };
  if (typeof module !== 'undefined') module.exports = LD.cards.history;
})();
