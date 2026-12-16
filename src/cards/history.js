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

  function render(el, model, ctx) {
    var fmt = (ctx && ctx.fmt) || {};
    var f = {
      int: fmt.int || function (n) { return Math.round(n).toLocaleString('en-GB'); },
      kg: fmt.kg || function (n) { return (Math.round(n * 10) / 10) + ' kg'; },
      perHand: fmt.perHand || function (n) { return (Math.round(n * 10) / 10) + ' kg/hand'; },
      min: fmt.min || function (n) { return Math.round(n) + ' min'; },
      date: fmt.date || function (d) { return DAYN[d.getDay()] + ' ' + d.getDate() + ' ' + MON[d.getMonth()]; }
    };
    var perHand = {};
    (model.exercises || []).forEach(function (x) { perHand[x.templateId] = !!x.perHand; });

    var cutoff = Date.now() - 28 * 86400000, n28 = 0;
    (model.workouts || []).forEach(function (w) { if (w.start.getTime() >= cutoff) n28++; });
    var root = h('section', { cls: 'card', 'aria-labelledby': 'history-h' });
    root.appendChild(h('h2', { id: 'history-h', text: n28 + (n28 === 1 ? ' session' : ' sessions') + ' in the last 4 weeks' }));
    if (!(model.workouts || []).length) root.appendChild(h('p', { cls: 'empty', text: 'No sessions yet. Your history fills in as you train.' }));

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
        root.appendChild(h('details', { cls: 'sess', 'data-key': w.id }, [sum, body]));
      });
    }
    el.replaceChildren(root);
  }
  LD.cards.history = { render: render };
  if (typeof module !== 'undefined') module.exports = LD.cards.history;
})();
