/* LyfeDash muscle minion: rules. Pure (no DOM, no storage): real workouts + settings -> minion state.
   Everything is re-derived from data each time, so levels, streak and Gains can never drift.

   Settings (persisted by minion.js under localStorage 'ld.minion.v2'):
     { v: 2,
       adoptions:   [{ type, week }],          // append-only; week = Monday key 'YYYY-MM-DD'; minion id = 'm' + index
       goalHistory: [{ goal, fromWeek }],      // sessions/week from that Monday on; a change applies from next Monday
       owned:       [accessoryId],             // shared wardrobe
       equipped:    { [minionId]: { [slot]: accessoryId } } }

   derive(workouts, settings, now, opts) -> see the return statement at the end of derive().
   workouts: Model.workouts (start: Date|string, volume kg, exercises[].pb). Weeks run Monday to Sunday, local time. */
(function () {
  'use strict';

  var MAX_LEVEL = 12, LEGEND_STREAK = 20, GOAL_MIN = 2, GOAL_MAX = 7, DEFAULT_GOAL = 3;
  var GOAL_WEEK_GAINS = 5, PB_GAINS = 10;
  var FORMS = ['scrawny', 'toned', 'buff', 'swole'];
  var TYPES = ['chest', 'back', 'shoulders', 'arms', 'legs', 'core'];
  var SLOTS = ['head', 'face', 'neck', 'hands', 'back'];
  // Same ids and prices as the sprite library; minion.js passes the library's list as opts.catalog.
  var CATALOG = [
    { id: 'sweatband', slot: 'head', price: 30 }, { id: 'snapback', slot: 'head', price: 120 },
    { id: 'shades', slot: 'face', price: 80 }, { id: 'moustache', slot: 'face', price: 50 },
    { id: 'chain', slot: 'neck', price: 200 }, { id: 'towel', slot: 'neck', price: 40 },
    { id: 'dumbbell', slot: 'hands', price: 60 }, { id: 'shaker', slot: 'hands', price: 90 },
    { id: 'cape', slot: 'back', price: 300 }, { id: 'backpack', slot: 'back', price: 150 }
  ];
  var MILESTONES = [
    { id: 'streak4', name: '4-week streak', kind: 'streak', at: 4, reward: 25 },
    { id: 'streak8', name: '8-week streak', kind: 'streak', at: 8, reward: 50 },
    { id: 'streak12', name: '12-week streak', kind: 'streak', at: 12, reward: 75 },
    { id: 'streak20', name: '20-week streak', kind: 'streak', at: 20, reward: 100 },
    { id: 'sessions50', name: '50 sessions', kind: 'sessions', at: 50, reward: 25 },
    { id: 'sessions100', name: '100 sessions', kind: 'sessions', at: 100, reward: 50 },
    { id: 'volume100', name: '100 t lifted', kind: 'volume', at: 100, reward: 25 },
    { id: 'volume500', name: '500 t lifted', kind: 'volume', at: 500, reward: 50 }
  ];

  // ---------- weeks ----------
  function pad(n) { return (n < 10 ? '0' : '') + n; }
  function weekStart(date) {
    var d = new Date(date);
    d = new Date(d.getFullYear(), d.getMonth(), d.getDate());
    d.setDate(d.getDate() - ((d.getDay() + 6) % 7));
    return d;
  }
  function keyOf(d) { return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()); }
  function weekKey(date) { return keyOf(weekStart(date)); }
  function parseKey(k) { var p = String(k).split('-'); return new Date(+p[0], +p[1] - 1, +p[2]); }
  function addWeeks(k, n) { var d = parseKey(k); d.setDate(d.getDate() + 7 * n); return keyOf(d); }

  // ---------- small helpers ----------
  function clampGoal(n) { n = Math.round(+n); return isFinite(n) && n ? Math.min(GOAL_MAX, Math.max(GOAL_MIN, n)) : DEFAULT_GOAL; }
  function formForLevel(l) { return FORMS[Math.min(3, Math.floor((Math.max(1, l) - 1) / 3))]; }
  function isKey(k) { return typeof k === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(k); }

  function normalize(s) {
    s = s && typeof s === 'object' ? s : {};
    var out = { v: 2, adoptions: [], goalHistory: [], owned: [], equipped: {} };
    (Array.isArray(s.adoptions) ? s.adoptions : []).forEach(function (a) {
      if (a && TYPES.indexOf(a.type) >= 0 && isKey(a.week)) out.adoptions.push({ type: a.type, week: a.week });
    });
    (Array.isArray(s.goalHistory) ? s.goalHistory : []).forEach(function (g) {
      if (g && isKey(g.fromWeek)) out.goalHistory.push({ goal: clampGoal(g.goal), fromWeek: g.fromWeek });
    });
    out.goalHistory.sort(function (a, b) { return a.fromWeek < b.fromWeek ? -1 : a.fromWeek > b.fromWeek ? 1 : 0; });
    (Array.isArray(s.owned) ? s.owned : []).forEach(function (id) {
      if (typeof id === 'string' && out.owned.indexOf(id) < 0) out.owned.push(id);
    });
    var eq = s.equipped && typeof s.equipped === 'object' ? s.equipped : {};
    Object.keys(eq).forEach(function (mid) {
      var slots = eq[mid] && typeof eq[mid] === 'object' ? eq[mid] : {}, o = {};
      SLOTS.forEach(function (slot) { if (typeof slots[slot] === 'string') o[slot] = slots[slot]; });
      out.equipped[mid] = o;
    });
    return out;
  }

  // Goal for a week: last entry starting on or before it; weeks before the first entry use the first entry.
  function goalFor(history, key) {
    var g = history.length ? history[0].goal : DEFAULT_GOAL;
    for (var i = 0; i < history.length; i++) if (history[i].fromWeek <= key) g = history[i].goal;
    return g;
  }

  function priceMap(catalog) {
    var m = {};
    (catalog || CATALOG).forEach(function (a) { m[a.id] = a; });
    return m;
  }

  // ---------- derive ----------
  function derive(workouts, settings, now, opts) {
    opts = opts || {};
    var s = normalize(settings), nowD = now ? new Date(now) : new Date(), cur = weekKey(nowD);
    var items = priceMap(opts.catalog);

    // Per-week sessions and PBs; lifetime totals. Workouts after `now` are ignored.
    var weeks = {}, totalSessions = 0, totalVolume = 0, first = cur;
    (workouts || []).forEach(function (w) {
      if (!w || w.start == null) return;
      var st = new Date(w.start);
      if (isNaN(st) || st > nowD) return;
      var k = weekKey(st), wk = weeks[k] || (weeks[k] = { n: 0, pbs: 0 });
      wk.n++;
      (w.exercises || []).forEach(function (e) { if (e && e.pb) wk.pbs++; });
      totalSessions++;
      totalVolume += +w.volume || 0;
      if (k < first) first = k;
    });
    var firstAdopt = s.adoptions.length ? s.adoptions[0].week : null;
    if (firstAdopt && firstAdopt < first) first = firstAdopt;

    var streak = 0, maxStreakAdopted = 0, missedRun = 0, active = null, nextAdopt = 0, retired = [];
    var pbCount = 0, goalWeeks = 0;

    function activate(key) {
      while (!active && nextAdopt < s.adoptions.length && s.adoptions[nextAdopt].week <= key) {
        var a = s.adoptions[nextAdopt];
        active = { id: 'm' + nextAdopt, type: a.type, level: 1, tired: false, adoptedWeek: a.week };
        nextAdopt++;
        missedRun = 0;
      }
    }

    // Replay week by week. Streak runs over all history; level, misses and Gains only from the first adoption.
    for (var key = first; key <= cur; key = addWeeks(key, 1)) {
      var adopted = firstAdopt != null && key >= firstAdopt;
      var wk = weeks[key] || { n: 0, pbs: 0 }, goal = goalFor(s.goalHistory, key);
      if (adopted) {
        if (key === firstAdopt && streak > maxStreakAdopted) maxStreakAdopted = streak; // a streak carried into adoption counts
        activate(key); pbCount += wk.pbs;
      }
      var hit = wk.n >= goal;
      if (key === cur && !hit) break;            // the unfinished week never counts as a miss
      if (hit) {
        streak++;
        if (adopted) {
          missedRun = 0;
          goalWeeks++;
          if (streak > maxStreakAdopted) maxStreakAdopted = streak;
          if (active) {
            active.tired = false;
            if (active.level < MAX_LEVEL) active.level++;
            if (active.level >= MAX_LEVEL && streak >= LEGEND_STREAK) {
              retired.push({ id: active.id, type: active.type, form: 'legend', adoptedWeek: active.adoptedWeek, retiredWeek: key, streak: streak });
              active = null;
            }
          }
        }
      } else {
        streak = 0;
        if (adopted) {
          missedRun++;
          if (active) {
            active.tired = true;
            if (missedRun >= 2 && active.level > 1) active.level--;
          }
        }
      }
      if (adopted) activate(key);                // a pick made after this week's legend retired
    }
    if (firstAdopt != null) activate(cur);

    var started = firstAdopt != null && firstAdopt <= cur;
    var totalT = totalVolume / 1000;
    var milestones = MILESTONES.map(function (m) {
      var progress = m.kind === 'streak' ? (started ? Math.max(streak, 0) : 0) : m.kind === 'sessions' ? totalSessions : Math.floor(totalT);
      var reached = m.kind === 'streak' ? maxStreakAdopted >= m.at : progress >= m.at;
      return { id: m.id, name: m.name, kind: m.kind, at: m.at, reward: m.reward, progress: Math.min(progress, m.at), earned: started && reached };
    });

    var milestoneGains = milestones.reduce(function (t, m) { return t + (m.earned ? m.reward : 0); }, 0);
    var bonus = Math.max(0, Math.round(+opts.bonusGains || 0));
    var gainsEarned = pbCount * PB_GAINS + goalWeeks * GOAL_WEEK_GAINS + milestoneGains + bonus;
    var gainsSpent = s.owned.reduce(function (t, id) { return t + (items[id] ? items[id].price : 0); }, 0);

    var eqFor = function (id) {
      var e = s.equipped[id] || {}, o = {};
      Object.keys(e).forEach(function (slot) {
        var it = items[e[slot]];
        if (it && it.slot === slot && s.owned.indexOf(e[slot]) >= 0) o[slot] = e[slot];
      });
      return o;
    };
    if (active) {
      active.form = formForLevel(active.level);
      active.equipped = eqFor(active.id);
    }
    retired.forEach(function (r) { r.equipped = eqFor(r.id); });

    var goalNow = goalFor(s.goalHistory, cur), nextKey = addWeeks(cur, 1), goalNext = goalFor(s.goalHistory, nextKey);
    return {
      active: active,                          // { id, type, level, form, tired, equipped, adoptedWeek } | null
      streak: streak,                          // consecutive hit weeks, incl. the current week once it is hit
      missedRun: missedRun,                    // consecutive missed weeks (after adoption)
      retired: retired,                        // [{ id, type, form:'legend', adoptedWeek, retiredWeek, streak, equipped }]
      gainsEarned: gainsEarned, gainsSpent: gainsSpent, balance: gainsEarned - gainsSpent,
      pbCount: pbCount, goalWeeks: goalWeeks,
      milestones: milestones,                  // [{ id, name, kind, at, reward, progress, earned }]
      weekSessions: (weeks[cur] || { n: 0 }).n,
      goal: goalNow,                           // this week's goal
      pendingGoal: goalNext !== goalNow ? goalNext : null,
      needsPick: !active,                      // nothing adopted yet, or a legend retired and no next pick
      started: started,                        // at least one adoption
      totalSessions: totalSessions, totalVolumeT: totalT,
      week: cur, nextWeek: nextKey,
      owned: s.owned.slice()
    };
  }

  // ---------- settings changes (pure: return new settings, or { error }) ----------
  function adopt(settings, type, goal, now) {
    var s = normalize(settings), cur = weekKey(now || new Date());
    if (TYPES.indexOf(type) < 0) return { error: 'Unknown minion.' };
    if (!s.adoptions.length) s.goalHistory = [{ goal: clampGoal(goal == null ? DEFAULT_GOAL : goal), fromWeek: cur }];
    s.adoptions.push({ type: type, week: cur });
    return { settings: s };
  }

  // Before the first adoption the goal applies at once; afterwards from next Monday.
  function setGoal(settings, n, now) {
    var s = normalize(settings), cur = weekKey(now || new Date()), g = clampGoal(n);
    if (!s.adoptions.length) { s.goalHistory = [{ goal: g, fromWeek: cur }]; return { settings: s }; }
    var next = addWeeks(cur, 1);
    s.goalHistory = s.goalHistory.filter(function (e) { return e.fromWeek < next; });
    if (goalFor(s.goalHistory, cur) !== g) s.goalHistory.push({ goal: g, fromWeek: next });
    return { settings: s };
  }

  function buy(settings, id, balance, catalog) {
    var s = normalize(settings), it = priceMap(catalog)[id];
    if (!it) return { error: 'Unknown item.' };
    if (s.owned.indexOf(id) >= 0) return { error: 'You already own that.' };
    if (balance < it.price) return { error: 'Need ' + (it.price - balance) + ' more Gains.' };
    s.owned.push(id);
    return { settings: s };
  }

  // id null takes off whatever is in that slot. One item per slot.
  function equip(settings, minionId, slot, id, catalog) {
    var s = normalize(settings);
    if (SLOTS.indexOf(slot) < 0) return { error: 'Unknown slot.' };
    if (id != null) {
      var it = priceMap(catalog)[id];
      if (!it || it.slot !== slot) return { error: 'That does not go there.' };
      if (s.owned.indexOf(id) < 0) return { error: 'Buy it first.' };
    }
    var e = s.equipped[minionId] || (s.equipped[minionId] = {});
    if (id == null) delete e[slot]; else e[slot] = id;
    return { settings: s };
  }

  var api = {
    MAX_LEVEL: MAX_LEVEL, LEGEND_STREAK: LEGEND_STREAK, GOAL_MIN: GOAL_MIN, GOAL_MAX: GOAL_MAX, DEFAULT_GOAL: DEFAULT_GOAL,
    PB_GAINS: PB_GAINS, GOAL_WEEK_GAINS: GOAL_WEEK_GAINS,
    FORMS: FORMS, TYPES: TYPES, SLOTS: SLOTS, CATALOG: CATALOG, MILESTONES: MILESTONES,
    weekKey: weekKey, addWeeks: addWeeks, parseKey: parseKey, formForLevel: formForLevel, clampGoal: clampGoal,
    normalize: normalize, goalFor: goalFor, derive: derive, adopt: adopt, setGoal: setGoal, buy: buy, equip: equip
  };
  if (typeof window !== 'undefined') { var LD = (window.LD = window.LD || {}); LD.minionRules = api; }
  if (typeof module !== 'undefined') module.exports = api;
})();
