import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const G = require('../src/glow.js');

// ---------- fixture helpers (synthetic data only) ----------
const L = (y, mo, d, h = 12, mi = 0) => new Date(y, mo - 1, d, h, mi);
const NOW = L(2026, 12, 4, 18); // Friday 18:00 local
const hoursAgo = (h) => new Date(NOW.getTime() - h * 3600000);
let seq = 0;
function W(start, exercises, { id, updated } = {}) {
  return {
    id: id || 'w' + ++seq, title: 'T', routine_id: null,
    start_time: start.toISOString(), end_time: new Date(start.getTime() + 3600000).toISOString(),
    updated_at: (updated || start).toISOString(), created_at: start.toISOString(),
    exercises: exercises.map((e, i) => ({ index: i, title: e[0], exercise_template_id: e[1], superset_id: null, notes: '',
      sets: e[2].map((st, j) => ({ index: j, type: st[2] || 'normal', weight_kg: st[0], reps: st[1], distance_meters: null, duration_seconds: null, rpe: null })) }))
  };
}
const ex = (title, id, sets) => [title, id, sets];
const n = (k, w = 100, r = 5) => Array.from({ length: k }, () => [w, r]);
const TEMPLATES = {
  curl: { title: 'Bicep Curl (Barbell)', primary: 'biceps', secondary: [], equipment: 'barbell' },
  bench: { title: 'Bench Press (Barbell)', primary: 'chest', secondary: ['triceps', 'shoulders'], equipment: 'barbell' },
  pullup: { title: 'Pull Up', primary: 'lats', secondary: ['biceps', 'upper_back'], equipment: 'none' },
  ohp: { title: 'Overhead Press (Barbell)', primary: 'shoulders', secondary: ['triceps'], equipment: 'barbell' },
  lat: { title: 'Lateral Raise (Dumbbell)', primary: 'shoulders', secondary: [], equipment: 'dumbbell' },
  shrug: { title: 'Shrug (Barbell)', primary: 'traps', secondary: [], equipment: 'barbell' },
  burpee: { title: 'Burpee', primary: 'full_body', secondary: ['cardio'], equipment: 'none' },
  hammer: { title: 'Hammer Curl (Dumbbell)', primary: 'biceps', secondary: ['forearms'], equipment: 'dumbbell' },
  preacher: { title: 'Preacher Curl (Machine)', primary: 'biceps', secondary: [], equipment: 'machine' },
  chin: { title: 'Chin Up', primary: 'lats', secondary: ['biceps'], equipment: 'none' }
};
const run = (ws, now = NOW) => G.compute(ws, TEMPLATES, now);
const close = (a, b) => assert.ok(Math.abs(a - b) < 1e-9, `${a} != ${b}`);

// ---------- API shape ----------
test('REGIONS matches the contract order', () => {
  assert.deepEqual(G.REGIONS, ['chest', 'front_delts', 'side_delts', 'rear_delts', 'biceps', 'triceps', 'forearms',
    'traps', 'upper_back', 'lats', 'lower_back', 'abdominals', 'glutes', 'quadriceps', 'hamstrings', 'adductors',
    'abductors', 'calves', 'neck']);
});

test('empty input: every region 0, null lastTrained, empty top', () => {
  for (const out of [G.compute([], {}, NOW), G.compute(null, null, NOW)]) {
    assert.deepEqual(Object.keys(out.level), G.REGIONS);
    assert.deepEqual(Object.keys(out.detail), G.REGIONS);
    for (const r of G.REGIONS) {
      assert.equal(out.level[r], 0);
      assert.deepEqual(out.detail[r], { setsWeek: 0, lastTrained: null, top: [] });
    }
  }
});

// ---------- recency ----------
test('recency fade: 0h full, 36h half, >=72h zero', () => {
  close(run([W(hoursAgo(0), [ex('Bicep Curl (Barbell)', 'curl', n(3))])]).level.biceps, 3 / 6);
  close(run([W(hoursAgo(36), [ex('Bicep Curl (Barbell)', 'curl', n(3))])]).level.biceps, 1.5 / 6);
  assert.equal(run([W(hoursAgo(72), [ex('Bicep Curl (Barbell)', 'curl', n(3))])]).level.biceps, 0);
  assert.equal(run([W(hoursAgo(100), [ex('Bicep Curl (Barbell)', 'curl', n(3))])]).level.biceps, 0);
});

test('level clamps at 6 fresh sets', () => {
  assert.equal(run([W(hoursAgo(0), [ex('Bicep Curl (Barbell)', 'curl', n(6))])]).level.biceps, 1);
  assert.equal(run([W(hoursAgo(0), [ex('Bicep Curl (Barbell)', 'curl', n(10))])]).level.biceps, 1);
  close(run([W(hoursAgo(0), [ex('Bicep Curl (Barbell)', 'curl', n(5))])]).level.biceps, 5 / 6);
});

// ---------- credit ----------
test('primary 1.0, each secondary 0.5', () => {
  const out = run([W(hoursAgo(0), [ex('Pull Up', 'pullup', n(4, null, 8))])]);
  close(out.level.lats, 4 / 6);
  close(out.level.biceps, 2 / 6);
  close(out.level.upper_back, 2 / 6);
  assert.equal(out.detail.lats.setsWeek, 4);
  assert.equal(out.detail.biceps.setsWeek, 2);
});

test('warm-up sets are excluded', () => {
  const out = run([W(hoursAgo(0), [ex('Bicep Curl (Barbell)', 'curl', [[20, 10, 'warmup'], [40, 8], [35, 10, 'failure'], [30, 12, 'dropset']])])]);
  close(out.level.biceps, 3 / 6);
  assert.equal(out.detail.biceps.setsWeek, 3);
  // only-warm-up exercise contributes nothing
  const w2 = run([W(hoursAgo(0), [ex('Bicep Curl (Barbell)', 'curl', [[20, 10, 'warmup']])])]);
  assert.equal(w2.level.biceps, 0);
  assert.equal(w2.detail.biceps.lastTrained, null);
  assert.deepEqual(w2.detail.biceps.top, []);
});

test('duplicate workout ids keep the newest updated_at', () => {
  const s = hoursAgo(0);
  const a = W(s, [ex('Bicep Curl (Barbell)', 'curl', n(2))], { id: 'x', updated: hoursAgo(0) });
  const b = W(s, [ex('Bicep Curl (Barbell)', 'curl', n(5))], { id: 'x', updated: new Date(NOW.getTime() + 60000) });
  for (const ws of [[a, b], [b, a]]) {
    const out = run(ws);
    close(out.level.biceps, 5 / 6);
    assert.equal(out.detail.biceps.setsWeek, 5);
  }
});

test('unknown template ids, full_body and cardio are ignored', () => {
  const out = run([W(hoursAgo(0), [ex('Mystery', 'nope', n(5)), ex('Burpee', 'burpee', n(5, null, 10))])]);
  for (const r of G.REGIONS) {
    assert.equal(out.level[r], 0);
    assert.equal(out.detail[r].lastTrained, null);
    assert.deepEqual(out.detail[r].top, []);
  }
});

// ---------- shoulders ----------
test('deltSplit: each title rule', () => {
  const F = { front_delts: 1, side_delts: 0, rear_delts: 0 };
  const S = { front_delts: 0, side_delts: 1, rear_delts: 0 };
  const R = { front_delts: 0, side_delts: 0, rear_delts: 1 };
  const cases = [
    ['Overhead Press (Barbell)', F], ['Seated Shoulder Press (Machine)', F], ['Front Raise (Dumbbell)', F],
    ['Lateral Raise (Dumbbell)', S], ['Upright Row (Barbell)', S],
    ['Reverse Fly (Dumbbell)', R], ['Face Pull (Cable)', R], ['Rear Delt Row (Machine)', R],
    ['Bench Press (Barbell)', F], ['Chest Fly (Machine)', F], ['Triceps Dip', F], ['Push Up', F], ['Push-Up', F],
    ['Bent Over Row (Barbell)', R], ['Lat Pulldown (Cable)', R], ['Pull Up', R],
    ['Arnold Shrug Thing', { front_delts: 0.4, side_delts: 0.4, rear_delts: 0.2 }], [undefined, { front_delts: 0.4, side_delts: 0.4, rear_delts: 0.2 }]
  ];
  for (const [title, want] of cases) {
    const got = G.deltSplit(title);
    assert.deepEqual(got, want, String(title));
    close(got.front_delts + got.side_delts + got.rear_delts, 1);
  }
});

test('shoulder credit is split across delt regions by exercise title', () => {
  const out = run([W(hoursAgo(0), [
    ex('Overhead Press (Barbell)', 'ohp', n(2)),          // primary shoulders -> front 2
    ex('Lateral Raise (Dumbbell)', 'lat', n(3, 10, 12)),  // primary shoulders -> side 3
    ex('Bench Press (Barbell)', 'bench', n(2)),           // secondary shoulders -> front 1
    ex('Pull Up', 'pullup', n(2, null, 8))                // no shoulders in template
  ])]);
  assert.equal(out.detail.front_delts.setsWeek, 3);
  assert.equal(out.detail.side_delts.setsWeek, 3);
  assert.equal(out.detail.rear_delts.setsWeek, 0);
  close(out.level.front_delts, 3 / 6);
  close(out.level.side_delts, 3 / 6);
  assert.equal(out.level.rear_delts, 0);
  assert.equal(out.detail.rear_delts.lastTrained, null);
  // default split applies when the title matches no rule
  const tpl = { arm: { title: 'Arm Circles', primary: 'shoulders', secondary: [] } };
  const d = G.compute([W(hoursAgo(0), [ex('Arm Circles', 'arm', n(5, null, 20))])], tpl, NOW).detail;
  assert.deepEqual([d.front_delts.setsWeek, d.side_delts.setsWeek, d.rear_delts.setsWeek], [2, 2, 1]);
});

// ---------- detail ----------
test('setsWeek uses the Monday-start local week, unaffected by recency', () => {
  const out = run([
    W(L(2026, 11, 29, 23, 30), [ex('Bicep Curl (Barbell)', 'curl', n(4))]), // Sun: last week
    W(L(2026, 11, 30, 0, 30), [ex('Bicep Curl (Barbell)', 'curl', n(2))]),  // Mon: this week, > 72h old
    W(L(2026, 12, 3, 9), [ex('Pull Up', 'pullup', n(3, null, 8))])          // biceps secondary 1.5
  ]);
  assert.equal(out.detail.biceps.setsWeek, 3.5);
  assert.equal(out.detail.lats.setsWeek, 3);
  close(out.level.biceps, (1.5 * (1 - 33 / 72)) / 6);
});

test('setsWeek rounds to 1 dp', () => {
  const tpl = { arm: { title: 'Arm Circles', primary: 'shoulders', secondary: [] } };
  const d = G.compute([W(hoursAgo(0), [ex('Arm Circles', 'arm', n(1, null, 20))])], tpl, NOW).detail;
  assert.equal(d.front_delts.setsWeek, 0.4);
  assert.equal(d.rear_delts.setsWeek, 0.2);
});

test('lastTrained is the start of the most recent workout hitting the region', () => {
  const t1 = L(2026, 11, 20, 9), t2 = L(2026, 12, 2, 7);
  const out = run([
    W(t2, [ex('Pull Up', 'pullup', n(2, null, 8))]),
    W(t1, [ex('Bicep Curl (Barbell)', 'curl', n(2))]),
    W(L(2026, 12, 6, 9), [ex('Shrug (Barbell)', 'shrug', n(2))]) // future: ignored
  ]);
  assert.deepEqual(out.detail.biceps.lastTrained, t2);
  assert.deepEqual(out.detail.lats.lastTrained, t2);
  assert.equal(out.detail.chest.lastTrained, null);
  assert.equal(out.detail.traps.lastTrained, null);
  assert.ok(out.detail.biceps.lastTrained instanceof Date);
});

test('top lifts: up to 3, most recent first, best display strings', () => {
  const out = run([
    W(L(2026, 11, 10), [ex('Bicep Curl (Barbell)', 'curl', [[60, 5], [50, 8]])]),
    W(L(2026, 11, 17), [ex('Bicep Curl (Barbell)', 'curl', [[55, 5], [70, 2, 'warmup']])]),
    W(L(2026, 11, 3), [ex('Preacher Curl (Machine)', 'preacher', [[30, 10]])]), // oldest: dropped (max 3)
    W(L(2026, 11, 24), [ex('Hammer Curl (Dumbbell)', 'hammer', [[40, 8], [45, 5]])]),
    W(L(2026, 12, 1), [ex('Chin Up', 'chin', [[null, 10], [0, 12], [null, 8]])])
  ]);
  assert.deepEqual(out.detail.biceps.top, [
    { title: 'Chin Up', best: '12 reps' },
    { title: 'Hammer Curl (Dumbbell)', best: '22.5 kg/hand' },
    { title: 'Bicep Curl (Barbell)', best: '60 kg' }
  ]);
  assert.deepEqual(out.detail.forearms.top, [{ title: 'Hammer Curl (Dumbbell)', best: '22.5 kg/hand' }]);
  assert.deepEqual(out.detail.lats.top, [{ title: 'Chin Up', best: '12 reps' }]);

  const db = run([W(hoursAgo(1), [ex('Hammer Curl (Dumbbell)', 'hammer', [[40, 8]])])]);
  assert.deepEqual(db.detail.biceps.top, [{ title: 'Hammer Curl (Dumbbell)', best: '20 kg/hand' }]);
});

test('top lifts reorder when an older exercise is done again', () => {
  const out = run([
    W(L(2026, 11, 20), [ex('Bicep Curl (Barbell)', 'curl', n(1, 40, 8))]),
    W(L(2026, 11, 25), [ex('Preacher Curl (Machine)', 'preacher', n(1, 30, 8))]),
    W(L(2026, 12, 2), [ex('Bicep Curl (Barbell)', 'curl', n(1, 45, 8))])
  ]);
  assert.deepEqual(out.detail.biceps.top.map(t => t.title), ['Bicep Curl (Barbell)', 'Preacher Curl (Machine)']);
  assert.equal(out.detail.biceps.top[0].best, '45 kg');
});

// ---------- regionsFor (Phase 3) ----------
test('regionsFor: no template -> {}', () => {
  assert.deepEqual(G.regionsFor(null, 'Bench Press (Barbell)'), {});
  assert.deepEqual(G.regionsFor(undefined, 'x'), {});
});

test('regionsFor: primary 1.0, secondaries 0.5, shoulders split by title', () => {
  assert.deepEqual(G.regionsFor(TEMPLATES.bench, 'Bench Press (Barbell)'), { chest: 1, triceps: 0.5, front_delts: 0.5 });
  assert.deepEqual(G.regionsFor(TEMPLATES.lat, 'Lateral Raise (Dumbbell)'), { side_delts: 1 });
  assert.deepEqual(G.regionsFor(TEMPLATES.pullup, 'Pull Up'), { lats: 1, biceps: 0.5, upper_back: 0.5 });
  assert.deepEqual(G.regionsFor({ primary: 'shoulders', secondary: [] }, 'Mystery'), { front_delts: 0.4, side_delts: 0.4, rear_delts: 0.2 });
});

test('regionsFor: full_body / cardio / other map to nothing', () => {
  assert.deepEqual(G.regionsFor(TEMPLATES.burpee, 'Burpee'), {});
  assert.deepEqual(G.regionsFor({ primary: 'other', secondary: ['cardio'] }, 'X'), {});
});

test('regionsFor: clamps each region to 1', () => {
  assert.deepEqual(G.regionsFor({ primary: 'biceps', secondary: ['biceps', 'forearms'] }, 'Curl'), { biceps: 1, forearms: 0.5 });
  const r = G.regionsFor({ primary: 'shoulders', secondary: ['shoulders'] }, 'Overhead Press');
  assert.deepEqual(r, { front_delts: 1 });
});

test('regionsFor agrees with compute: one fresh set credits level = weight / 6', () => {
  const r = G.regionsFor(TEMPLATES.bench, 'Bench Press (Barbell)');
  const out = run([W(NOW, [ex('Bench Press (Barbell)', 'bench', n(1))])]);
  for (const reg of G.REGIONS) close(out.level[reg], (r[reg] || 0) / 6);
});
