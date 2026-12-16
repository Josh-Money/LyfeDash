/* LyfeDash model: raw Hevy workouts + templates -> Model (see CONTRACT.md). Pure: no DOM, no network. */
(function () {
  // ---------- helpers ----------
  function isDumbbell(title) { return /\(Dumbbell\)/.test(title || ''); }
  function isAssisted(title) { return /\(Assisted\)/.test(title || ''); } // weight_kg is assist, not load
  function epley(w, r) { return w * (1 + r / 30); }
  function round1(n) { return Math.round(n * 10) / 10; }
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

  // ---------- build ----------
  function build(rawWorkouts, templates, opts) {
    opts = opts || {};
    templates = templates || {};
    var now = opts.now ? new Date(opts.now) : new Date();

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
      var best = null, e1 = null, bv = null, series = [], prevTop = null;
      st.perSession.forEach(function (s) {
        var d = s.workout.start, top = s[key];
        if (top != null) {
          series.push({ date: d, value: top });
          if (prevTop != null && top > prevTop) s.entries.forEach(function (e) { e.pb = true; });
          if (!best || top > best.value) best = { value: top, unit: unit, date: d };
          prevTop = prevTop == null ? top : Math.max(prevTop, top);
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
        lastDate: st.lastDate, sessions: st.perSession.length
      };
    });
    exercises.sort(function (a, b) { return b.lastDate - a.lastDate; });

    return { now: now, workouts: workouts, exercises: exercises };
  }

  var api = { build: build, isDumbbell: isDumbbell, isAssisted: isAssisted, epley: epley };
  if (typeof window !== 'undefined') { window.LD = window.LD || {}; window.LD.model = api; }
  if (typeof module !== 'undefined') module.exports = api;
})();
