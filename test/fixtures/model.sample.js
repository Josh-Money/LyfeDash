/* Hand-written plausible Model (fake numbers) per CONTRACT.md. Exposes window.LD_SAMPLE. */
(function () {
  var now = new Date(2026, 11, 4, 18, 0);
  var day0 = new Date(now.getFullYear(), now.getMonth(), now.getDate());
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
  window.LD_SAMPLE = {
    now: now, workouts: workouts, exercises: ex
  };
})();
