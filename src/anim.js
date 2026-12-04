/* LyfeDash anim: exercise -> animation pattern/variant matching and rep timing (see CONTRACT.md, Phase 3 "LD.anim"). Pure: no DOM, no network. */
(function () {
  var CYCLE = 2.0, ECC = 1.2, CON = 0.8;

  function stage() {
    var LD = (typeof window !== 'undefined' && window.LD) || (typeof globalThis !== 'undefined' && globalThis.LD) || null;
    if (LD && LD.stage) return LD.stage;
    if (typeof require === 'function') return require('../assets/stage.json');
    return { patterns: {} };
  }
  function allPatterns() { return (stage() || {}).patterns || {}; }

  // Title rules: lower-cased title, first hit wins (contract order).
  var TITLE_RULES = [
    [/straight arm/, 'Straight_Arm_Pulldown'],
    [/reverse fly|rear delt|face pull/, 'Reverse_Fly'],
    [/fly|crossover|pec deck|butterfly/, 'Fly'],
    [/lateral raise|upright row/, 'Lateral_Raise'],
    [/shrug/, 'Shrug'],
    [/\bdip/, 'Dip'],
    [/push ?up/, 'Push_Up'],
    [/pull ?up|chin ?up/, 'Pull_Up'],
    [/pulldown|pull down/, 'Pulldown'],
    [/\brow\b/, 'Row'],
    [/overhead press|shoulder press|military|arnold/, 'Press_Overhead'],
    [/incline.*(press|bench)/, 'Press_Incline'],
    [/bench press|chest press|floor press/, 'Press_Flat'],
    [/katana|extension|skull ?crusher|french press/, 'Extension_Overhead'],
    [/pushdown|pressdown/, 'Pushdown'],
    [/curl|\b21s\b/, 'Curl']
  ];
  var MUSCLE = {
    chest: 'Press_Flat', shoulders: 'Press_Overhead', triceps: 'Pushdown', biceps: 'Curl', forearms: 'Curl',
    upper_back: 'Row', lats: 'Row', traps: 'Shrug'
  };
  // Variant rules on the lower-cased title, first hit wins.
  var VARIANT_RULES = [
    [/rope/, 'rope'],
    [/low cable|low-to-high|low to high/, 'cable_low'],
    [/\(barbell\)/, 'barbell'],
    [/\(dumbbell\)/, 'dumbbell'],
    [/smith/, 'smith'],
    [/\(cable\)|cable/, 'cable'],
    [/machine|pec deck/, 'machine']
  ];
  var EQUIPMENT = { barbell: 'barbell', dumbbell: 'dumbbell', cable: 'cable', machine: 'machine', none: 'bodyweight' };

  function has(o, k) { return o != null && Object.prototype.hasOwnProperty.call(o, k); }

  function pickVariant(pattern, t, template) {
    var p = allPatterns()[pattern];
    var variants = (p && p.variants) || {};
    var keys = Object.keys(variants);
    var dflt = keys.length ? keys[0] : null;
    var want = null;
    for (var i = 0; i < VARIANT_RULES.length; i++) {
      if (VARIANT_RULES[i][0].test(t)) { want = VARIANT_RULES[i][1]; break; }
    }
    if (want == null && template && has(EQUIPMENT, template.equipment)) want = EQUIPMENT[template.equipment];
    return want != null && has(variants, want) ? want : dflt;
  }

  function match(title, template, overrides, templateId) {
    var pats = allPatterns();
    var t = String(title || '').toLowerCase();
    var pattern = null, source = 'none';
    var ov = overrides && templateId != null && has(overrides, templateId) ? overrides[templateId] : null;
    if (typeof ov === 'string' && has(pats, ov)) { pattern = ov; source = 'override'; }
    if (!pattern) {
      for (var i = 0; i < TITLE_RULES.length; i++) {
        if (TITLE_RULES[i][0].test(t)) { pattern = TITLE_RULES[i][1]; source = 'rule'; break; }
      }
    }
    if (!pattern && template && has(MUSCLE, template.primary)) { pattern = MUSCLE[template.primary]; source = 'muscle'; }
    if (pattern && !has(pats, pattern)) { pattern = null; source = 'none'; } // stage missing a pattern
    if (!pattern) return { pattern: null, variant: null, source: 'none' };
    return { pattern: pattern, variant: pickVariant(pattern, t, template), source: source };
  }

  function patterns() {
    var pats = allPatterns();
    return Object.keys(pats).map(function (id) { return { id: id, label: pats[id].label || id }; });
  }

  function ease(x) { return x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2; }

  function rep(tSeconds) {
    var t = Number(tSeconds) || 0;
    var u = ((t % CYCLE) + CYCLE) % CYCLE;
    if (u < ECC) {
      var e = ease(u / ECC);
      return { actionTime: e, pulse: 1 - e };
    }
    var c = ease((u - ECC) / CON);
    return { actionTime: 1 + c, pulse: c };
  }

  var api = { match: match, patterns: patterns, rep: rep };
  if (typeof window !== 'undefined') { window.LD = window.LD || {}; window.LD.anim = api; }
  if (typeof module !== 'undefined') module.exports = api;
})();
