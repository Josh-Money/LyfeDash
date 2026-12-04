/* LyfeDash glow: raw Hevy workouts + templates -> per-region muscle glow for the hero figure (see CONTRACT.md, Phase 2 "Glow"). Pure: no DOM, no network. */
(function () {
  var HOUR = 3600000;
  var FADE_HOURS = 72;
  var FULL_SETS = 6;

  // Region order matches the .glb contract.
  var REGIONS = ['chest', 'front_delts', 'side_delts', 'rear_delts', 'biceps', 'triceps', 'forearms', 'traps',
    'upper_back', 'lats', 'lower_back', 'abdominals', 'glutes', 'quadriceps', 'hamstrings', 'adductors',
    'abductors', 'calves', 'neck'];
  var IS_REGION = {};
  REGIONS.forEach(function (r) { IS_REGION[r] = true; });

  function isDumbbell(title) { return /\(Dumbbell\)/.test(title || ''); }
  function isAssisted(title) { return /\(Assisted\)/.test(title || ''); } // weight_kg is assist, not load
  function isWorking(s) { return s && s.type !== 'warmup'; }
  function round1(n) { return Math.round(n * 10) / 10; }
  function weekStart(date) { // Monday 00:00 local
    var d = new Date(date.getFullYear(), date.getMonth(), date.getDate());
    d.setDate(d.getDate() - ((d.getDay() + 6) % 7));
    return d;
  }

  // Split shoulder credit across delt heads by exercise title. Weights sum to 1. First matching rule wins.
  var DELT_RULES = [
    [/overhead|shoulder press|front raise/i, { front_delts: 1, side_delts: 0, rear_delts: 0 }],
    [/lateral raise|upright row/i, { front_delts: 0, side_delts: 1, rear_delts: 0 }],
    [/reverse fly|face pull|rear delt/i, { front_delts: 0, side_delts: 0, rear_delts: 1 }],
    [/press|fly|dip|push[- ]?up/i, { front_delts: 1, side_delts: 0, rear_delts: 0 }],
    [/row|pull[- ]?down|pull[- ]?up/i, { front_delts: 0, side_delts: 0, rear_delts: 1 }]
  ];
  var DELT_DEFAULT = { front_delts: 0.4, side_delts: 0.4, rear_delts: 0.2 };
  function deltSplit(title) {
    var t = title || '';
    for (var i = 0; i < DELT_RULES.length; i++) {
      if (DELT_RULES[i][0].test(t)) return Object.assign({}, DELT_RULES[i][1]);
    }
    return Object.assign({}, DELT_DEFAULT);
  }

  // Hevy muscle -> { region: weight }. Unknown / full_body / cardio / other -> {}.
  function muscleRegions(muscle, title) {
    if (muscle === 'shoulders') return deltSplit(title);
    if (IS_REGION[muscle]) { var o = {}; o[muscle] = 1; return o; }
    return {};
  }

  // Template -> { region: weight } for one set: primary 1.0, each secondary 0.5, each region clamped to 1.
  function regionsFor(template, title) {
    if (!template) return {};
    var out = {};
    function add(muscle, k) {
      var m = muscleRegions(muscle, title);
      Object.keys(m).forEach(function (r) { out[r] = (out[r] || 0) + k * m[r]; });
    }
    add(template.primary, 1);
    (template.secondary || []).forEach(function (m) { add(m, 0.5); });
    Object.keys(out).forEach(function (r) {
      if (out[r] > 1) out[r] = 1;
      if (!(out[r] > 0)) delete out[r];
    });
    return out;
  }

  function fmtNum(n) { return String(round1(n)); }

  function compute(rawWorkouts, templates, now) {
    templates = templates || {};
    now = now ? new Date(now) : new Date();
    var nowT = now.getTime();
    var wsT = weekStart(now).getTime();

    // dedupe by id, keep newest updated_at
    var byId = {};
    (rawWorkouts || []).forEach(function (w) {
      if (!w || w.id == null) return;
      var prev = byId[w.id];
      if (!prev || new Date(w.updated_at || 0) >= new Date(prev.updated_at || 0)) byId[w.id] = w;
    });
    var workouts = Object.keys(byId).map(function (id) { return byId[id]; })
      .map(function (w) { return { w: w, start: new Date(w.start_time) }; })
      .filter(function (x) { return !isNaN(x.start) && x.start.getTime() <= nowT; })
      .sort(function (a, b) { return a.start - b.start; }); // oldest first

    var credit = {}, week = {}, last = {}, exByRegion = {};
    REGIONS.forEach(function (r) { credit[r] = 0; week[r] = 0; last[r] = null; exByRegion[r] = {}; });

    // per exercise template: best + last date (all history up to now)
    var exStats = {};

    workouts.forEach(function (x) {
      var w = x.w, t0 = x.start.getTime();
      var recency = Math.max(0, 1 - (nowT - t0) / HOUR / FADE_HOURS);
      var inWeek = t0 >= wsT;
      (w.exercises || []).forEach(function (e) {
        var tpl = templates[e.exercise_template_id];
        if (!tpl) return;
        var sets = (e.sets || []).filter(isWorking);
        if (!sets.length) return;
        var n = sets.length;

        var st = exStats[e.exercise_template_id];
        if (!st) st = exStats[e.exercise_template_id] = { title: e.title, perHand: false, topW: null, topR: null, last: null };
        st.title = e.title || st.title;
        st.perHand = isDumbbell(e.title);
        st.last = x.start;
        var assisted = isAssisted(e.title);
        sets.forEach(function (s) {
          if (!assisted && s.weight_kg > 0) {
            var wt = isDumbbell(e.title) ? s.weight_kg / 2 : s.weight_kg;
            if (st.topW == null || wt > st.topW) st.topW = wt;
          }
          if (s.reps != null && (st.topR == null || s.reps > st.topR)) st.topR = s.reps;
        });

        var weights = regionsFor(tpl, e.title);

        Object.keys(weights).forEach(function (r) {
          var c = weights[r] * n;
          if (!(c > 0)) return;
          credit[r] += c * recency;
          if (inWeek) week[r] += c;
          last[r] = x.start;
          exByRegion[r][e.exercise_template_id] = x.start;
        });
      });
    });

    var level = {}, detail = {};
    REGIONS.forEach(function (r) {
      level[r] = Math.min(1, credit[r] / FULL_SETS);
      var ids = Object.keys(exByRegion[r]).sort(function (a, b) { return exByRegion[r][b] - exByRegion[r][a]; }).slice(0, 3);
      detail[r] = {
        setsWeek: round1(week[r]),
        lastTrained: last[r],
        top: ids.map(function (id) {
          var st = exStats[id], best;
          if (st.topW != null) best = fmtNum(st.topW) + (st.perHand ? ' kg/hand' : ' kg');
          else best = (st.topR || 0) + ' reps';
          return { title: st.title, best: best };
        })
      };
    });
    return { level: level, detail: detail };
  }

  var api = { compute: compute, regionsFor: regionsFor, REGIONS: REGIONS, deltSplit: deltSplit };
  if (typeof window !== 'undefined') { window.LD = window.LD || {}; window.LD.glow = api; }
  if (typeof module !== 'undefined') module.exports = api;
})();
