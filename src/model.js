/* LyfeDash model: raw Hevy workouts + templates -> Model (see CONTRACT.md). Pure: no DOM, no network. */
(function () {
  var DAY = 86400000;

  // ---------- helpers ----------
  function isDumbbell(title) { return /\(Dumbbell\)/.test(title || ''); }
  function isAssisted(title) { return /\(Assisted\)/.test(title || ''); } // weight_kg is assist, not load
  function epley(w, r) { return w * (1 + r / 30); }
  function round1(n) { return Math.round(n * 10) / 10; }
  function startOfDay(d) { return new Date(d.getFullYear(), d.getMonth(), d.getDate()); }
  function addDays(d, n) { var x = new Date(d); x.setDate(x.getDate() + n); return x; } // local-calendar safe across DST
  function weekStart(date) { // Monday 00:00 local
    var d = startOfDay(new Date(date));
    return addDays(d, -((d.getDay() + 6) % 7));
  }
  function dayKey(d) {
    return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
  }
  function isWorking(s) { return s && s.type !== 'warmup'; }

  var GROUPS = {
    chest: 'chest',
    upper_back: 'back', lats: 'back', lower_back: 'back', traps: 'back',
    shoulders: 'shoulders',
    biceps: 'biceps', forearms: 'biceps',
    triceps: 'triceps',
    quadriceps: 'legs', hamstrings: 'legs', glutes: 'legs', calves: 'legs', adductors: 'legs', abductors: 'legs',
    abdominals: 'core', obliques: 'core'
  };
  var BASE_GROUPS = ['chest', 'back', 'shoulders', 'biceps', 'triceps', 'legs'];

  // Least-squares fit of value over time; returns Date when target is reached, or null.
  function project(series, target, now) {
    var from = now.getTime() - 56 * DAY;
    var pts = series.filter(function (p) { return p.date.getTime() >= from && p.date.getTime() <= now.getTime(); });
    if (pts.length < 3) return null;
    var n = pts.length, sx = 0, sy = 0, sxx = 0, sxy = 0;
    pts.forEach(function (p) { var x = p.date.getTime() / DAY; sx += x; sy += p.value; sxx += x * x; sxy += x * p.value; });
    var den = n * sxx - sx * sx;
    if (den === 0) return null;
    var slope = (n * sxy - sx * sy) / den;
    if (!(slope > 0)) return null;
    var intercept = (sy - slope * sx) / n;
    var t = ((target - intercept) / slope) * DAY;
    return new Date(Math.max(t, now.getTime()));
  }

  function nextTarget(best, unit, perHand) {
    if (unit === 'reps') return best + 2;
    var step = perHand ? (best >= 20 ? 2 : 1) : 2.5;
    // Smallest round step at least half a step above best (52.2 -> 55, not 52.5).
    return round1(Math.ceil((best + step / 2) / step - 1e-9) * step);
  }

  // ---------- build ----------
  function build(rawWorkouts, templates, opts) {
    opts = opts || {};
    templates = templates || {};
    var now = opts.now ? new Date(opts.now) : new Date();
    var goals = opts.goals || [];

    // dedupe by id, keep newest updated_at
    var byId = {};
    (rawWorkouts || []).forEach(function (w) {
      if (!w || w.id == null) return;
      var prev = byId[w.id];
      if (!prev || new Date(w.updated_at || 0) >= new Date(prev.updated_at || 0)) byId[w.id] = w;
    });

    var workouts = Object.keys(byId).map(function (id) {
      var w = byId[id];
      var start = new Date(w.start_time), end = new Date(w.end_time || w.start_time);
      var volume = 0, nsets = 0;
      var exercises = [];
      (w.exercises || []).forEach(function (e) {
        var ph = isDumbbell(e.title), assisted = isAssisted(e.title);
        var sets = (e.sets || []).filter(isWorking).map(function (s) {
          var raw = !assisted && s.weight_kg > 0 ? s.weight_kg : null;
          volume += (raw || 0) * (s.reps || 0);
          return { weight: raw == null ? null : (ph ? raw / 2 : raw), reps: s.reps == null ? null : s.reps, type: s.type };
        });
        if (!sets.length) return;
        nsets += sets.length;
        exercises.push({ templateId: e.exercise_template_id, title: e.title, sets: sets, pb: false });
      });
      return {
        id: w.id, title: w.title, start: start, end: end,
        minutes: Math.max(0, Math.round((end - start) / 60000)),
        volume: volume, sets: nsets, exercises: exercises
      };
    });
    workouts.sort(function (a, b) { return b.start - a.start; });

    // ---------- exercises ----------
    var stats = {}, order = [];
    workouts.slice().reverse().forEach(function (w) { // oldest first
      w.exercises.forEach(function (e) {
        if (!e.templateId) return;
        var st = stats[e.templateId];
        if (!st) {
          st = stats[e.templateId] = { templateId: e.templateId, title: e.title, perHand: isDumbbell(e.title),
            hasWeight: false, perSession: [], lastDate: null, sessionIds: {} };
          order.push(st);
        }
        st.title = e.title; // latest title wins
        var topW = null, topR = null, bestE = null, bestV = null;
        e.sets.forEach(function (s) {
          var r = s.reps || 0;
          if (s.weight != null) {
            st.hasWeight = true;
            if (topW == null || s.weight > topW) topW = s.weight;
            if (r >= 1 && r <= 12) { var x = epley(s.weight, r); if (bestE == null || x > bestE) bestE = x; }
            if (r >= 1) { var v = s.weight * r; if (!bestV || v > bestV.value) bestV = { value: v, weight: s.weight, reps: r }; }
          }
          if (s.reps != null && (topR == null || s.reps > topR)) topR = s.reps;
        });
        var sess = st.sessionIds[w.id];
        if (!sess) { sess = st.sessionIds[w.id] = { workout: w, entries: [], topW: null, topR: null, e1rm: null, vol: null }; st.perSession.push(sess); }
        sess.entries.push(e);
        if (topW != null && (sess.topW == null || topW > sess.topW)) sess.topW = topW;
        if (topR != null && (sess.topR == null || topR > sess.topR)) sess.topR = topR;
        if (bestE != null && (sess.e1rm == null || bestE > sess.e1rm)) sess.e1rm = bestE;
        if (bestV && (!sess.vol || bestV.value > sess.vol.value)) sess.vol = bestV;
        st.lastDate = w.start;
      });
    });

    var exercises = order.map(function (st) {
      var kind = st.hasWeight ? 'weight' : 'bodyweight';
      var unit = kind === 'weight' ? 'kg' : 'reps';
      var key = kind === 'weight' ? 'topW' : 'topR';
      var best = null, e1 = null, bv = null, series = [], repsSeries = [], prevTop = null, bestReps = null;
      st.perSession.forEach(function (s) {
        var d = s.workout.start, top = s[key];
        if (top != null) {
          series.push({ date: d, value: top });
          if (prevTop != null && top > prevTop) s.entries.forEach(function (e) { e.pb = true; });
          if (!best || top > best.value) best = { value: top, unit: unit, date: d };
          prevTop = prevTop == null ? top : Math.max(prevTop, top);
        }
        if (s.topR != null) {
          repsSeries.push({ date: d, value: s.topR });
          if (bestReps == null || s.topR > bestReps) bestReps = s.topR;
        }
        if (s.e1rm != null && (!e1 || s.e1rm > e1.value)) e1 = { value: s.e1rm, date: d };
        if (s.vol && (!bv || s.vol.value > bv.value)) bv = { value: s.vol.value, weight: s.vol.weight, reps: s.vol.reps, date: d };
      });
      return {
        templateId: st.templateId, title: st.title, perHand: st.perHand, kind: kind,
        group: (templates[st.templateId] && GROUPS[templates[st.templateId].primary]) || null,
        primary: (templates[st.templateId] && templates[st.templateId].primary) || null,
        best: best || { value: 0, unit: unit, date: st.lastDate },
        e1rm: kind === 'weight' && e1 ? { value: round1(e1.value), date: e1.date } : null,
        bestSetVolume: kind === 'weight' && bv ? { value: round1(bv.value), weight: bv.weight, reps: bv.reps, date: bv.date } : null,
        series: series,
        lastDate: st.lastDate, sessions: st.perSession.length,
        _reps: repsSeries, _bestReps: bestReps || 0
      };
    });
    exercises.sort(function (a, b) { return b.lastDate - a.lastDate; });

    // ---------- headline ----------
    var ws = weekStart(now), lws = addDays(ws, -7);
    var nowT = now.getTime();
    var lastWeekCut = addDays(now, -7).getTime();
    var monthStart = new Date(now.getFullYear(), now.getMonth(), 1);
    var past = workouts.filter(function (w) { return w.start.getTime() <= nowT; });
    function inRange(w, a, b) { var t = w.start.getTime(); return t >= a && t <= b; }
    var thisWeek = past.filter(function (w) { return inRange(w, ws.getTime(), nowT); });
    var lastWeekTD = past.filter(function (w) { return inRange(w, lws.getTime(), lastWeekCut); });
    var lastWeekFull = past.filter(function (w) { var t = w.start.getTime(); return t >= lws.getTime() && t < ws.getTime(); });
    function sumVol(list) { return list.reduce(function (s, w) { return s + w.volume; }, 0); }

    var weeksWith = {};
    past.forEach(function (w) { weeksWith[dayKey(weekStart(w.start))] = true; });
    var streak = 0, cursor = weeksWith[dayKey(ws)] ? ws : lws;
    while (weeksWith[dayKey(cursor)]) { streak++; cursor = addDays(cursor, -7); }

    var last10 = past.slice(0, 10);
    var headline = {
      sessionsThisWeek: thisWeek.length,
      sessionsThisMonth: past.filter(function (w) { return w.start >= monthStart; }).length,
      streakWeeks: streak,
      volumeThisWeek: sumVol(thisWeek),
      volumeLastWeekToDate: sumVol(lastWeekTD),
      avgSessionMin: last10.length ? Math.round(last10.reduce(function (s, w) { return s + w.minutes; }, 0) / last10.length) : null
    };

    // Weekly series for the headline charts: the last 8 Mon-Sun weeks, oldest first, the current (partial) week last.
    var weeks = [];
    for (var k = 7; k >= 0; k--) {
      var wa = addDays(ws, -7 * k), wb = addDays(wa, 7);
      var inWeek = past.filter(function (w) { var t = w.start.getTime(); return t >= wa.getTime() && t < wb.getTime(); });
      weeks.push({ start: wa, sessions: inWeek.length, volume: sumVol(inWeek) });
    }
    function avgMin(list) { return list.length ? Math.round(list.reduce(function (s, w) { return s + w.minutes; }, 0) / list.length) : null; }
    headline.weeks = weeks;
    headline.avgSessionMinWeek = avgMin(thisWeek);
    headline.avgSessionMinMonth = avgMin(past.filter(function (w) { return w.start >= monthStart; }));
    headline.avgSessionMinYear = avgMin(past.filter(function (w) { return w.start >= new Date(now.getFullYear(), 0, 1); }));

    // ---------- muscles ----------
    function muscleSets(list) {
      var out = {};
      BASE_GROUPS.forEach(function (g) { out[g] = 0; });
      list.forEach(function (w) {
        w.exercises.forEach(function (e) {
          var t = templates[e.templateId];
          if (!t) return;
          var n = e.sets.length;
          var g = GROUPS[t.primary];
          if (g) out[g] = (out[g] || 0) + n;
          (t.secondary || []).forEach(function (m) { var g2 = GROUPS[m]; if (g2) out[g2] = (out[g2] || 0) + 0.5 * n; });
        });
      });
      if (!out.core) delete out.core;
      return out;
    }
    var muscles = { week: muscleSets(thisWeek), lastWeek: muscleSets(lastWeekFull) };

    // ---------- heat ----------
    var today = startOfDay(now), heatStart = addDays(ws, -25 * 7);
    var heatMap = {}, heat = [];
    for (var d = heatStart; d <= today; d = addDays(d, 1)) {
      var cell = { date: dayKey(d), sessions: 0, volume: 0 };
      heatMap[cell.date] = cell; heat.push(cell);
    }
    past.forEach(function (w) { var c = heatMap[dayKey(w.start)]; if (c) { c.sessions++; c.volume += w.volume; } });

    // ---------- goals ----------
    var exById = {};
    exercises.forEach(function (e) { exById[e.templateId] = e; });
    var goalTemplates = {};
    var pinned = goals.map(function (g) {
      var ex = g.templateId != null ? exById[g.templateId] : null;
      var current = 0, projected = null, target = Number(g.target) || 0;
      if (g.kind === 'sessionsPerWeek') {
        current = headline.sessionsThisWeek;
      } else if (g.kind === 'lift') {
        goalTemplates[g.templateId] = true;
        if (ex && ex.kind === 'weight') { current = ex.best.value; projected = project(ex.series, target, now); }
      } else if (g.kind === 'reps') {
        goalTemplates[g.templateId] = true;
        if (ex) { current = ex._bestReps; projected = project(ex._reps, target, now); }
      }
      var done = target > 0 && current >= target;
      return { goal: g, current: current, pct: target > 0 ? Math.max(0, Math.min(1, current / target)) : 0, done: done, projected: done ? null : projected };
    });

    var suggested = exercises.filter(function (e) { return !goalTemplates[e.templateId]; }).map(function (e) {
      var unit = e.best.unit, target = nextTarget(e.best.value, unit, e.perHand);
      return { templateId: e.templateId, title: e.title, current: e.best.value, target: target, unit: unit, projected: project(e.series, target, now) };
    });

    exercises.forEach(function (e) { delete e._reps; delete e._bestReps; });

    return {
      now: now, workouts: workouts, headline: headline, exercises: exercises,
      muscles: muscles, heat: heat, goals: { pinned: pinned, suggested: suggested }
    };
  }

  var api = { build: build, weekStart: weekStart, isDumbbell: isDumbbell, isAssisted: isAssisted, epley: epley, dayKey: dayKey, nextTarget: nextTarget };
  if (typeof window !== 'undefined') { window.LD = window.LD || {}; window.LD.model = api; }
  if (typeof module !== 'undefined') module.exports = api;
})();
