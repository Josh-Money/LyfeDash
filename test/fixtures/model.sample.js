/* Hand-written plausible Model (fake numbers) per CONTRACT.md. Exposes window.LD_SAMPLE. */
(function () {
  var now = new Date(2026, 11, 4, 18, 0);
  function iso(d) { return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); }
  var day0 = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  var dow = (day0.getDay() + 6) % 7; // Monday=0
  var start = new Date(day0); start.setDate(start.getDate() - dow - 25 * 7);
  var heat = [], seed = 7;
  function rnd() { seed = (seed * 9301 + 49297) % 233280; return seed / 233280; }
  for (var d = new Date(start); d <= day0; d.setDate(d.getDate() + 1)) {
    var w = (d.getDay() + 6) % 7, on = [0, 2, 4].indexOf(w) >= 0 ? rnd() < .75 : rnd() < .12;
    heat.push({ date: iso(d), sessions: on ? 1 : 0, volume: on ? Math.round(3000 + rnd() * 9000) : 0 });
  }
  var ex = [
    { templateId: 'bench', title: 'Bench Press (Barbell)', perHand: false, kind: 'weight', best: { value: 100, unit: 'kg', date: '2026-11-30' }, lastDate: '2026-11-30', sessions: 30 },
    { templateId: 'incline', title: 'Incline Press (Dumbbell)', perHand: true, kind: 'weight', best: { value: 30, unit: 'kg', date: '2026-11-30' }, lastDate: '2026-11-30', sessions: 20 },
    { templateId: 'squat', title: 'Squat (Barbell)', perHand: false, kind: 'weight', best: { value: 140, unit: 'kg', date: '2026-11-27' }, lastDate: '2026-11-27', sessions: 25 },
    { templateId: 'pullup', title: 'Pull Up', perHand: false, kind: 'bodyweight', best: { value: 12, unit: 'reps', date: '2026-12-02' }, lastDate: '2026-12-02', sessions: 22 },
    { templateId: 'dip', title: 'Dip', perHand: false, kind: 'bodyweight', best: { value: 15, unit: 'reps', date: '2026-12-02' }, lastDate: '2026-12-02', sessions: 18 }
  ];
  function S(w, r) { return { weight: w, reps: r, type: 'normal' }; }
  var titles = ['Push A', 'Pull A', 'Legs', 'Push B', 'Pull B', 'Legs B', 'Push A', 'Pull A', 'Legs', 'Push B'];
  var workouts = titles.map(function (t, i) {
    var s = new Date(day0); s.setDate(s.getDate() - 2 * i - (i > 3 ? 1 : 0)); s.setHours(17, 30);
    var mins = 48 + (i * 7) % 25;
    return { id: 'w' + i, title: t, start: s, end: new Date(s.getTime() + mins * 60000), minutes: mins, volume: 6000 + i * 530, sets: 14,
      exercises: [
        { templateId: 'bench', title: 'Bench Press (Barbell)', pb: i === 0, sets: [S(60, 10), S(90, 6), S(100, 5), S(95, 6)] },
        { templateId: 'incline', title: 'Incline Press (Dumbbell)', pb: i === 0 || i === 3, sets: [S(28, 10), S(30, 8), S(30, 7)] },
        { templateId: 'pullup', title: 'Pull Up', pb: false, sets: [S(null, 12), S(null, 10), S(null, 9)] }
      ] };
  });
  function dt(s) { return new Date(s + 'T12:00:00'); }
  window.LD_SAMPLE = {
    now: now, workouts: workouts, exercises: ex, heat: heat,
    headline: {}, muscles: { week: {}, lastWeek: {} },
    goals: {
      pinned: [
        { goal: { id: 'g1', kind: 'lift', templateId: 'bench', target: 120, createdAt: 1 }, current: 100, pct: .83, done: false, projected: dt('2027-02-14') },
        { goal: { id: 'g2', kind: 'reps', templateId: 'pullup', target: 15, createdAt: 1 }, current: 12, pct: .8, done: false, projected: null },
        { goal: { id: 'g3', kind: 'sessionsPerWeek', target: 4, createdAt: 1 }, current: 3, pct: .75, done: false, projected: null },
        { goal: { id: 'g4', kind: 'lift', templateId: 'squat', target: 140, createdAt: 1 }, current: 140, pct: 1, done: true, projected: null }
      ],
      suggested: [
        { templateId: 'incline', title: 'Incline Press (Dumbbell)', current: 30, target: 32, unit: 'kg', projected: dt('2027-01-12') },
        { templateId: 'dip', title: 'Dip', current: 15, target: 17, unit: 'reps', projected: null }
      ]
    }
  };
})();
