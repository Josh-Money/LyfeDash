/* Gainlings display helpers. The server calculates XP, levels, Gains and cosmetics (see CONTRACT.md "Gainlings");
   these only name things and drive the first-connect replay animation. Exposes LD.minionRules (and module.exports for tests). */
(function () {
  'use strict';
  var MAX_LEVEL = 12, GOAL_MIN = 2, GOAL_MAX = 7;
  var FORMS = ['scrawny', 'toned', 'buff', 'swole'];
  var SLOTS = ['head', 'face', 'neck', 'hands', 'back'];
  // Same ids, names and labels as GAINLINGS in supabase/functions/_shared/engine/xp.mjs (a test checks).
  var GAINLINGS = [
    { id: 'chest', name: 'Chesty', label: 'Chest' }, { id: 'back', name: 'Wingman', label: 'Back' },
    { id: 'shoulders', name: 'Boulder', label: 'Shoulders' }, { id: 'arms', name: 'Guns', label: 'Arms' },
    { id: 'legs', name: 'Quadzilla', label: 'Legs' }, { id: 'core', name: 'Abby', label: 'Abs' }
  ];

  // Animation only: the replay needs levels along the way; the final numbers always come from the server.
  function xpForLevel(L) { return 3 * (L - 1) * (L - 1); }
  function levelFor(xp) { var L = 1; while (L < MAX_LEVEL && xp >= xpForLevel(L + 1)) L++; return L; }
  function formForLevel(L) { return FORMS[Math.min(3, Math.floor((Math.max(1, L) - 1) / 3))]; }
  // Split events (kept in order) into n time slices, so a replay lasts the same however many events there are.
  function batches(events, n) {
    var out = [], len = events.length;
    for (var i = 0; i < n; i++) out.push(events.slice(Math.floor(i * len / n), Math.floor((i + 1) * len / n)));
    return out;
  }

  var api = {
    MAX_LEVEL: MAX_LEVEL, GOAL_MIN: GOAL_MIN, GOAL_MAX: GOAL_MAX, FORMS: FORMS, SLOTS: SLOTS, GAINLINGS: GAINLINGS,
    xpForLevel: xpForLevel, levelFor: levelFor, formForLevel: formForLevel, batches: batches
  };
  if (typeof window !== 'undefined') { var LD = (window.LD = window.LD || {}); LD.minionRules = api; }
  if (typeof module !== 'undefined') module.exports = api;
})();
