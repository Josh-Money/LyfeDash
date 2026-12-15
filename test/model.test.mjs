import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const M = require('../src/model.js');

// ---------- fixture helpers (synthetic data only) ----------
// Local-time date: L(2026, 12, 4, 18) = Fri 4 Dec 2026 18:00 local.
const L = (y, mo, d, h = 12, mi = 0) => new Date(y, mo - 1, d, h, mi);
const NOW = L(2026, 12, 4, 18); // Friday
let seq = 0;
function W(start, exercises, { minutes = 60, id, updated } = {}) {
  const s = start;
  return {
    id: id || 'w' + ++seq, title: 'T', routine_id: null,
    start_time: s.toISOString(), end_time: new Date(s.getTime() + minutes * 60000).toISOString(),
    updated_at: (updated || s).toISOString(), created_at: s.toISOString(),
    exercises: exercises.map((e, i) => ({ index: i, title: e[0], exercise_template_id: e[1], superset_id: null, notes: '',
      sets: e[2].map((st, j) => ({ index: j, type: st[2] || 'normal', weight_kg: st[0], reps: st[1], distance_meters: null, duration_seconds: null, rpe: null })) }))
  };
}
const BENCH = ['Bench Press (Barbell)', 'bench'];
const DB = ['Shoulder Press (Dumbbell)', 'dbpress'];
const PULL = ['Pull Up', 'pullup'];
const ex = (def, sets) => [def[0], def[1], sets];
const TEMPLATES = {
  bench: { title: 'Bench Press (Barbell)', primary: 'chest', secondary: ['triceps', 'shoulders'], equipment: 'barbell' },
  dbpress: { title: 'Shoulder Press (Dumbbell)', primary: 'shoulders', secondary: ['triceps'], equipment: 'dumbbell' },
  pullup: { title: 'Pull Up', primary: 'lats', secondary: ['biceps', 'upper_back'], equipment: 'none' },
  crunch: { title: 'Crunch', primary: 'abdominals', secondary: [], equipment: 'none' },
  squat: { title: 'Squat (Barbell)', primary: 'quadriceps', secondary: ['glutes', 'forearms'], equipment: 'barbell' }
};
const build = (ws, goals = [], now = NOW) => M.build(ws, TEMPLATES, { now, goals });
const exOf = (m, id) => m.exercises.find(e => e.templateId === id);

// ---------- helpers ----------
test('weekStart is Monday 00:00 local', () => {
  assert.deepEqual(M.weekStart(NOW), L(2026, 11, 30, 0));
  assert.deepEqual(M.weekStart(L(2026, 11, 30, 0, 0)), L(2026, 11, 30, 0)); // Monday itself
  assert.deepEqual(M.weekStart(L(2026, 12, 6, 23, 59)), L(2026, 11, 30, 0)); // Sunday night
  assert.deepEqual(M.weekStart(L(2026, 12, 7, 0, 0)), L(2026, 12, 7, 0));
});

test('isDumbbell and epley', () => {
  assert.equal(M.isDumbbell('Incline Press (Dumbbell)'), true);
  assert.equal(M.isDumbbell('Bench Press (Barbell)'), false);
  assert.ok(Math.abs(M.epley(100, 3) - 110) < 1e-9);
});

// ---------- sets / volume ----------
test('warm-up sets are excluded from sets, volume and PBs', () => {
  const m = build([W(L(2026, 12, 1), [ex(BENCH, [[140, 1, 'warmup'], [60, 10, 'warmup'], [100, 5], [90, 8, 'failure']])])]);
  const w = m.workouts[0];
  assert.equal(w.sets, 2);
  assert.equal(w.volume, 100 * 5 + 90 * 8);
  assert.equal(w.exercises[0].sets.length, 2);
  assert.equal(exOf(m, 'bench').best.value, 100);
  assert.equal(m.headline.volumeThisWeek, 1220);
});

test('exercise with only warm-up sets produces no ExerciseStat', () => {
  const m = build([W(L(2026, 12, 1), [ex(BENCH, [[60, 10, 'warmup']]), ex(PULL, [[null, 8]])])]);
  assert.equal(exOf(m, 'bench'), undefined);
  assert.ok(exOf(m, 'pullup'));
});

test('dumbbell weights are halved for display, volume stays combined', () => {
  const m = build([W(L(2026, 12, 1), [ex(DB, [[40, 10], [44, 6]])])]);
  const e = exOf(m, 'dbpress');
  assert.equal(e.perHand, true);
  assert.equal(e.best.value, 22);
  assert.equal(e.best.unit, 'kg');
  assert.deepEqual(m.workouts[0].exercises[0].sets.map(s => s.weight), [20, 22]);
  assert.equal(m.workouts[0].volume, 40 * 10 + 44 * 6);
  assert.equal(e.bestSetVolume.value, 200); // 20 * 10 per hand
  assert.equal(e.bestSetVolume.weight, 20);
  assert.equal(e.e1rm.value, 26.7); // 20/hand x10 (26.67) beats 22/hand x6 (26.4)
});

test('bodyweight exercise: reps PB, no e1rm / set volume, zero volume', () => {
  const m = build([
    W(L(2026, 11, 20), [ex(PULL, [[null, 8], [0, 10]])]),
    W(L(2026, 12, 1), [ex(PULL, [[null, 12], [null, 9]])])
  ]);
  const e = exOf(m, 'pullup');
  assert.equal(e.kind, 'bodyweight');
  assert.equal(e.best.unit, 'reps');
  assert.equal(e.best.value, 12);
  assert.deepEqual(e.best.date, L(2026, 12, 1));
  assert.equal(e.e1rm, null);
  assert.equal(e.bestSetVolume, null);
  assert.deepEqual(e.series.map(p => p.value), [10, 12]);
  assert.equal(m.workouts[0].volume, 0);
  assert.equal(m.workouts[0].exercises[0].sets[0].weight, null);
});

test('e1RM only considers sets with reps <= 12', () => {
  const m = build([W(L(2026, 12, 1), [ex(BENCH, [[80, 20], [90, 12], [100, 1]])])]);
  const e = exOf(m, 'bench');
  // 80x20 would be 133.3; 90x12 = 126; 100x1 = 103.3
  assert.equal(e.e1rm.value, 126);
  assert.equal(e.bestSetVolume.value, 1600); // set volume not limited by reps
});

test('e1RM is null when no weighted set has reps <= 12', () => {
  const m = build([W(L(2026, 12, 1), [ex(BENCH, [[50, 15]])])]);
  assert.equal(exOf(m, 'bench').e1rm, null);
});

// ---------- dedupe / ordering ----------
test('dedupe by id keeps newest updated_at; workouts newest first', () => {
  const a = W(L(2026, 12, 1), [ex(BENCH, [[100, 5]])], { id: 'x', updated: L(2026, 12, 1, 13) });
  const b = W(L(2026, 12, 1), [ex(BENCH, [[105, 5]])], { id: 'x', updated: L(2026, 12, 2, 9) });
  const c = W(L(2026, 12, 3), [ex(BENCH, [[90, 5]])], { id: 'y' });
  const m = build([b, c, a]);
  assert.equal(m.workouts.length, 2);
  assert.deepEqual(m.workouts.map(w => w.id), ['y', 'x']);
  assert.equal(m.workouts[1].exercises[0].sets[0].weight, 105);
  assert.equal(exOf(m, 'bench').best.value, 105);
});

test('minutes, sessions count, exercises sorted by last performed desc', () => {
  const m = build([
    W(L(2026, 11, 25), [ex(PULL, [[null, 8]]), ex(BENCH, [[100, 5]])], { minutes: 45 }),
    W(L(2026, 12, 2), [ex(PULL, [[null, 9]])], { minutes: 50.4 })
  ]);
  assert.deepEqual(m.exercises.map(e => e.templateId), ['pullup', 'bench']);
  assert.equal(exOf(m, 'pullup').sessions, 2);
  assert.deepEqual(exOf(m, 'pullup').lastDate, L(2026, 12, 2));
  assert.equal(m.workouts[0].minutes, 50);
  assert.equal(m.headline.avgSessionMin, 48);
});

// ---------- headline ----------
test('week starts Monday local: Sunday counts as last week', () => {
  const m = build([
    W(L(2026, 11, 29, 23, 30), [ex(BENCH, [[100, 5]])]), // Sun
    W(L(2026, 11, 30, 0, 30), [ex(BENCH, [[100, 5]])])   // Mon
  ]);
  assert.equal(m.headline.sessionsThisWeek, 1);
  assert.equal(m.workouts.length, 2);
});

test('sessionsThisMonth uses calendar month', () => {
  const m = build([W(L(2026, 11, 30), [ex(BENCH, [[100, 5]])]), W(L(2026, 12, 2), [ex(BENCH, [[100, 5]])])]);
  assert.equal(m.headline.sessionsThisMonth, 1);
  assert.equal(m.headline.sessionsThisWeek, 2);
});

test('streak includes current week when it has a session', () => {
  const m = build([
    W(L(2026, 12, 2), [ex(BENCH, [[100, 5]])]),
    W(L(2026, 11, 26), [ex(BENCH, [[100, 5]])]),
    W(L(2026, 11, 17), [ex(BENCH, [[100, 5]])]),
    W(L(2026, 11, 3), [ex(BENCH, [[100, 5]])]) // gap week of 9 Nov
  ]);
  assert.equal(m.headline.streakWeeks, 3);
});

test('streak ends last week when current week is empty', () => {
  const m = build([
    W(L(2026, 11, 26), [ex(BENCH, [[100, 5]])]),
    W(L(2026, 11, 17), [ex(BENCH, [[100, 5]])])
  ]);
  assert.equal(m.headline.streakWeeks, 2);
  assert.equal(build([W(L(2026, 11, 17), [ex(BENCH, [[100, 5]])])]).headline.streakWeeks, 0);
});

test('volumeLastWeekToDate cuts off at the same weekday and time', () => {
  const m = build([
    W(L(2026, 11, 23, 9), [ex(BENCH, [[100, 1]])]),   // last Mon: in
    W(L(2026, 11, 27, 17), [ex(BENCH, [[100, 2]])]),  // last Fri 17:00 (< 18:00): in
    W(L(2026, 11, 27, 19), [ex(BENCH, [[100, 4]])]),  // last Fri 19:00: out
    W(L(2026, 11, 28, 10), [ex(BENCH, [[100, 8]])]),  // last Sat: out
    W(L(2026, 12, 1), [ex(BENCH, [[50, 10]])])        // this week
  ]);
  assert.equal(m.headline.volumeLastWeekToDate, 300);
  assert.equal(m.headline.volumeThisWeek, 500);
});

// ---------- muscles ----------
test('muscle credit: primary 1, secondary 0.5, mapped to display groups', () => {
  const m = build([
    W(L(2026, 12, 1), [ex(BENCH, [[100, 5], [100, 5]]), ex(PULL, [[null, 8], [null, 8], [null, 8, 'warmup']])]),
    W(L(2026, 11, 24), [ex(['Squat (Barbell)', 'squat'], [[100, 5]])])
  ]);
  const wk = m.muscles.week;
  assert.equal(wk.chest, 2);
  assert.equal(wk.triceps, 1);
  assert.equal(wk.shoulders, 1);
  assert.equal(wk.back, 2 + 1);  // lats primary 2 + upper_back secondary 2*0.5
  assert.equal(wk.biceps, 1);
  assert.equal(wk.legs, 0);
  assert.equal('core' in wk, false);
  assert.equal(m.muscles.lastWeek.legs, 1.5); // quads 1 + glutes 0.5
  assert.equal(m.muscles.lastWeek.biceps, 0.5); // forearms -> biceps
});

test('core appears only when > 0', () => {
  const m = build([W(L(2026, 12, 1), [ex(['Crunch', 'crunch'], [[null, 20], [null, 20]])])]);
  assert.equal(m.muscles.week.core, 2);
});

// ---------- pb flag ----------
test('pb flag marks the session that beat every earlier session', () => {
  const m = build([
    W(L(2026, 11, 10), [ex(BENCH, [[100, 5]])], { id: 'a' }),
    W(L(2026, 11, 17), [ex(BENCH, [[95, 5]])], { id: 'b' }),
    W(L(2026, 11, 24), [ex(BENCH, [[100, 5]])], { id: 'c' }), // ties, not a PB
    W(L(2026, 12, 1), [ex(BENCH, [[102.5, 3]])], { id: 'd' })
  ]);
  const pb = Object.fromEntries(m.workouts.map(w => [w.id, w.exercises[0].pb]));
  assert.deepEqual(pb, { a: false, b: false, c: false, d: true });
  assert.deepEqual(exOf(m, 'bench').best.date, L(2026, 12, 1));
  assert.deepEqual(exOf(m, 'bench').series.map(p => p.value), [100, 95, 100, 102.5]);
});

// ---------- suggestions ----------
test('suggestion targets: 2.5 kg, per-hand 1 kg / 2 kg, reps +2', () => {
  assert.equal(M.nextTarget(100, 'kg', false), 102.5);
  assert.equal(M.nextTarget(101, 'kg', false), 102.5);
  assert.equal(M.nextTarget(52.2, 'kg', false), 55);
  assert.equal(M.nextTarget(44.2, 'kg', false), 47.5);
  assert.equal(M.nextTarget(17, 'kg', true), 18);
  assert.equal(M.nextTarget(17.5, 'kg', true), 18);
  assert.equal(M.nextTarget(20, 'kg', true), 22);
  assert.equal(M.nextTarget(21, 'kg', true), 22);
  assert.equal(M.nextTarget(12, 'reps', false), 14);

  const m = build([W(L(2026, 12, 1), [ex(BENCH, [[100, 5]]), ex(DB, [[34, 8]]), ex(PULL, [[null, 12]])])]);
  const s = Object.fromEntries(m.goals.suggested.map(x => [x.templateId, x]));
  assert.deepEqual([s.bench.current, s.bench.target, s.bench.unit], [100, 102.5, 'kg']);
  assert.deepEqual([s.dbpress.current, s.dbpress.target], [17, 18]);
  assert.deepEqual([s.pullup.current, s.pullup.target, s.pullup.unit], [12, 14, 'reps']);
  assert.equal(s.bench.projected, null); // < 3 points
});

test('suggestion projection: linear fit when >= 3 rising points, null otherwise', () => {
  const rising = [L(2026, 11, 13), L(2026, 11, 20), L(2026, 11, 27)].map((d, i) => W(d, [ex(BENCH, [[95 + i * 2.5, 5]])]));
  const m = build(rising);
  const s = m.goals.suggested[0];
  assert.equal(s.target, 102.5);
  assert.ok(s.projected instanceof Date);
  // 2.5 kg/week from 100 on 27 Nov -> 102.5 around 4 Dec (clamped to >= now)
  assert.ok(s.projected >= NOW && s.projected - NOW < 2 * 86400000);

  const flat = [L(2026, 11, 13), L(2026, 11, 20), L(2026, 11, 27)].map(d => W(d, [ex(BENCH, [[100, 5]])]));
  assert.equal(build(flat).goals.suggested[0].projected, null);

  const two = rising.slice(0, 2);
  assert.equal(build(two).goals.suggested[0].projected, null);

  // points older than 8 weeks are ignored
  const old = [L(2026, 8, 1), L(2026, 8, 8), L(2026, 11, 27)].map((d, i) => W(d, [ex(BENCH, [[90 + i * 5, 5]])]));
  assert.equal(build(old).goals.suggested[0].projected, null);
});

// ---------- goals ----------
test('goal progress: lift, reps, sessionsPerWeek; pinned exercise not suggested', () => {
  const ws = [
    W(L(2026, 11, 13), [ex(BENCH, [[95, 5]]), ex(PULL, [[null, 8]])]),
    W(L(2026, 11, 20), [ex(BENCH, [[97.5, 5]]), ex(PULL, [[null, 10]])]),
    W(L(2026, 12, 1), [ex(BENCH, [[100, 5]]), ex(PULL, [[null, 11]]), ex(DB, [[30, 10]])]),
    W(L(2026, 12, 3), [ex(DB, [[32, 10]])])
  ];
  const goals = [
    { id: 'g1', kind: 'lift', templateId: 'bench', target: 120, createdAt: 1 },
    { id: 'g2', kind: 'reps', templateId: 'pullup', target: 10, createdAt: 1 },
    { id: 'g3', kind: 'sessionsPerWeek', target: 4, createdAt: 1 },
    { id: 'g4', kind: 'lift', templateId: 'nope', target: 50, createdAt: 1 }
  ];
  const m = build(ws, goals);
  const [g1, g2, g3, g4] = m.goals.pinned;
  assert.equal(g1.goal, goals[0]);
  assert.equal(g1.current, 100);
  assert.equal(g1.pct, 100 / 120);
  assert.equal(g1.done, false);
  assert.ok(g1.projected instanceof Date && g1.projected > NOW);

  assert.equal(g2.current, 11);
  assert.equal(g2.pct, 1);
  assert.equal(g2.done, true);
  assert.equal(g2.projected, null);

  assert.equal(g3.current, 2);
  assert.equal(g3.pct, 0.5);
  assert.equal(g3.done, false);
  assert.equal(g3.projected, null);

  assert.deepEqual([g4.current, g4.pct, g4.done, g4.projected], [0, 0, false, null]);

  assert.deepEqual(m.goals.suggested.map(s => s.templateId), ['dbpress']);
});

test('lift goal on a dumbbell exercise uses per-hand weight', () => {
  const m = build([W(L(2026, 12, 1), [ex(DB, [[40, 8]])])], [{ id: 'g', kind: 'lift', templateId: 'dbpress', target: 25, createdAt: 1 }]);
  assert.equal(m.goals.pinned[0].current, 20);
  assert.equal(m.goals.pinned[0].pct, 0.8);
});

// ---------- heat / empty ----------
test('heat covers 26 weeks to today, Monday-aligned, with per-day totals', () => {
  const m = build([W(L(2026, 12, 1, 9), [ex(BENCH, [[100, 5]])]), W(L(2026, 12, 1, 18), [ex(BENCH, [[50, 2]])])]);
  assert.equal(m.heat.length, 25 * 7 + 5);
  assert.equal(m.heat[0].date, '2026-06-08');
  assert.equal(new Date(2026, 5, 8).getDay(), 1);
  assert.equal(m.heat.at(-1).date, '2026-12-04');
  const d = m.heat.find(h => h.date === '2026-12-01');
  assert.deepEqual([d.sessions, d.volume], [2, 600]);
});

test('empty input yields an empty but well-formed model', () => {
  const m = M.build([], {}, { now: NOW, goals: [{ id: 'g', kind: 'sessionsPerWeek', target: 3, createdAt: 1 }] });
  assert.deepEqual(m.workouts, []);
  assert.deepEqual(m.exercises, []);
  assert.equal(m.headline.sessionsThisWeek, 0);
  assert.equal(m.headline.streakWeeks, 0);
  assert.equal(m.headline.avgSessionMin, null);
  assert.equal(m.muscles.week.chest, 0);
  assert.equal(m.goals.pinned[0].pct, 0);
  assert.deepEqual(m.goals.suggested, []);
});

// ---------- real-data edge cases ----------
test('(Assisted) exercises: assist weight ignored, bodyweight reps PB, zero volume', () => {
  const ASSIST = ['Pull Up (Assisted)', 'apull'];
  const m = build([
    W(L(2026, 11, 24), [ex(ASSIST, [[30, 8], [30, 10]])]),
    W(L(2026, 12, 1), [ex(ASSIST, [[20, 9], [40, 12]])])
  ]);
  const e = exOf(m, 'apull');
  assert.equal(M.isAssisted('Triceps Dip (Assisted)'), true);
  assert.equal(e.kind, 'bodyweight');
  assert.deepEqual([e.best.value, e.best.unit], [12, 'reps']);
  assert.equal(e.e1rm, null);
  assert.equal(e.bestSetVolume, null);
  assert.equal(e.perHand, false);
  assert.equal(m.workouts[0].volume, 0);
  assert.deepEqual(m.workouts[0].exercises[0].sets.map(s => s.weight), [null, null]);
  assert.equal(m.workouts[0].exercises[0].pb, true);
  assert.equal(m.goals.suggested[0].unit, 'reps');
  assert.equal(m.goals.suggested[0].target, 14);
});

test('weight 0 sets on a weighted exercise count as bodyweight reps; kind stays weight', () => {
  const WD = ['Triceps Dip (Weighted)', 'wdip'];
  const m = build([W(L(2026, 12, 1), [ex(WD, [[0, 15], [10, 8], [0, 12]])])], [
    { id: 'r', kind: 'reps', templateId: 'wdip', target: 20, createdAt: 1 }
  ]);
  const e = exOf(m, 'wdip');
  assert.equal(e.kind, 'weight');
  assert.deepEqual([e.best.value, e.best.unit], [10, 'kg']);
  assert.equal(e.e1rm.value, Math.round(M.epley(10, 8) * 10) / 10);
  assert.equal(e.bestSetVolume.value, 80);
  assert.deepEqual(m.workouts[0].exercises[0].sets.map(s => s.weight), [null, 10, null]);
  assert.equal(m.workouts[0].volume, 80);
  assert.equal(m.goals.pinned[0].current, 15); // reps goal sees the bodyweight set
});

test('normal, dropset and failure sets all count; only warmup is excluded', () => {
  const m = build([W(L(2026, 12, 1), [ex(BENCH, [[40, 10, 'warmup'], [100, 5, 'normal'], [80, 8, 'dropset'], [90, 6, 'failure']])])]);
  const w = m.workouts[0];
  assert.deepEqual(w.exercises[0].sets.map(s => s.type), ['normal', 'dropset', 'failure']);
  assert.equal(w.sets, 3);
  assert.equal(w.volume, 500 + 640 + 540);
});

// ---------- headline charts: weekly series + average session by period ----------
test('headline.weeks: last 8 Monday weeks oldest first, current week last, sessions and volume', () => {
  const m = build([
    W(L(2026, 12, 3), [ex(BENCH, [[100, 5]])]),            // this week (Mon 30 Nov)
    W(L(2026, 12, 1), [ex(BENCH, [[100, 2]])]),            // this week
    W(L(2026, 11, 29, 20), [ex(BENCH, [[50, 10]])]),       // Sunday: last week
    W(L(2026, 10, 11), [ex(BENCH, [[40, 10]])]),           // Sun 11 Oct: before the oldest week, outside
    W(L(2026, 10, 12), [ex(BENCH, [[40, 10]])]),           // Mon 12 Oct: oldest week shown
    W(L(2026, 12, 5), [ex(BENCH, [[999, 1]])]),            // future (after now): ignored
  ]);
  const wk = m.headline.weeks;
  assert.equal(wk.length, 8);
  assert.deepEqual(wk[0].start, L(2026, 10, 12, 0));
  assert.deepEqual(wk[7].start, L(2026, 11, 30, 0));
  assert.deepEqual(wk.map((w) => w.sessions), [1, 0, 0, 0, 0, 0, 1, 2]);
  assert.equal(wk[7].volume, 700);
  assert.equal(wk[6].volume, 500);
  assert.equal(wk[0].volume, 400);
  assert.equal(wk[7].sessions, m.headline.sessionsThisWeek);
  assert.equal(wk[7].volume, m.headline.volumeThisWeek);
});

test('avgSessionMin by week / month / year: calendar periods, rounded, null when empty', () => {
  const m = build([
    W(L(2026, 12, 2), [ex(BENCH, [[100, 5]])], { minutes: 50 }),   // this week + month + year
    W(L(2026, 12, 3), [ex(BENCH, [[100, 5]])], { minutes: 55 }),   // this week + month + year
    W(L(2026, 11, 20), [ex(BENCH, [[100, 5]])], { minutes: 70 }),  // year only
    W(L(2025, 12, 20), [ex(BENCH, [[100, 5]])], { minutes: 200 }), // last year: never counted
  ]);
  const h = m.headline;
  assert.equal(h.avgSessionMinWeek, 53); // 52.5 rounds up
  assert.equal(h.avgSessionMinMonth, 53);
  assert.equal(h.avgSessionMinYear, Math.round((50 + 55 + 70) / 3));
  const e = M.build([], {}, { now: NOW });
  assert.equal(e.headline.avgSessionMinWeek, null);
  assert.equal(e.headline.avgSessionMinMonth, null);
  assert.equal(e.headline.avgSessionMinYear, null);
  assert.equal(e.headline.weeks.length, 8);
  assert.ok(e.headline.weeks.every((w) => w.sessions === 0 && w.volume === 0));
});
