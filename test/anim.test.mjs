import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const A = require('../src/anim.js');
const STAGE = require('../assets/stage.json');

// Fields of the user's real Hevy templates the matching table needs (copied from data/templates.json,
// which is git-ignored). title -> [equipment, primary]
const TPL = {
  'Seated Cable Row - V Grip (Cable)': ['machine', 'upper_back'],
  'Seated Cable Row - Bar Wide Grip': ['machine', 'upper_back'],
  'Iso-Lateral Row (Machine)': ['machine', 'upper_back'],
  'Chest Supported Incline Row (Dumbbell)': ['dumbbell', 'upper_back'],
  'Behind the Back Curl (Cable)': ['machine', 'biceps'],
  'Bicep Curl (Cable)': ['machine', 'biceps'],
  'Hammer Curl (Cable)': ['machine', 'biceps'],
  '21s Bicep Curl': ['barbell', 'biceps'],
  'Preacher Curl (Barbell)': ['barbell', 'biceps'],
  'Seated Incline Curl (Dumbbell)': ['dumbbell', 'biceps'],
  'Hammer Preacher Curl': ['dumbbell', 'biceps'],
  'Straight Arm Lat Pulldown (Cable)': ['machine', 'lats'],
  'Lat Pulldown (Cable)': ['machine', 'lats'],
  'Pull Up': ['machine', 'lats'],
  'Pull Up (Assisted)': ['machine', 'lats'],
  'Single Arm Triceps Pushdown (Cable)': ['machine', 'triceps'],
  'Triceps Pushdown': ['machine', 'triceps'],
  'Triceps Rope Pushdown': ['machine', 'triceps'],
  'Triceps Extension (Cable)': ['machine', 'triceps'],
  'Single Arm Tricep Extension (Cable)': ['other', 'triceps'],
  'Katana Tricep Pushdowns': ['other', 'triceps'],
  'Triceps Dip': ['machine', 'triceps'],
  'Triceps Dip (Weighted)': ['machine', 'triceps'],
  'Triceps Dip (Assisted)': ['machine', 'triceps'],
  'Bench Press (Barbell)': ['barbell', 'chest'],
  'Incline Bench Press (Dumbbell)': ['dumbbell', 'chest'],
  'Incline Bench Press (Barbell)': ['barbell', 'chest'],
  'Incline Bench Press (Smith Machine)': ['machine', 'chest'],
  'Seated Overhead Press (Dumbbell)': ['dumbbell', 'shoulders'],
  'Shoulder Press (Machine Plates)': ['machine', 'shoulders'],
  'Seated Shoulder Press (Machine)': ['machine', 'shoulders'],
  'Cable Fly Crossovers': ['machine', 'chest'],
  'Low Cable Fly Crossovers': ['machine', 'chest'],
  'Butterfly (Pec Deck)': ['machine', 'chest'],
  'Reverse Fly Single Arm (Cable)': ['machine', 'shoulders'],
  'Lateral Raise (Cable)': ['machine', 'shoulders'],
  'Lateral Raise (Dumbbell)': ['dumbbell', 'shoulders'],
  'Shrug (Dumbbell)': ['dumbbell', 'traps'],
  'Push Up': ['none', 'chest']
};
const tpl = (title) => ({ title, equipment: TPL[title][0], primary: TPL[title][1], secondary: [] });

// The contract's matching table.
const TABLE = [
  [['Seated Cable Row - V Grip (Cable)', 'Seated Cable Row - Bar Wide Grip'], 'Row', 'cable'],
  [['Iso-Lateral Row (Machine)'], 'Row', 'machine'],
  [['Chest Supported Incline Row (Dumbbell)'], 'Row', 'dumbbell'],
  [['Behind the Back Curl (Cable)', 'Bicep Curl (Cable)', 'Hammer Curl (Cable)'], 'Curl', 'cable'],
  [['21s Bicep Curl', 'Preacher Curl (Barbell)'], 'Curl', 'barbell'],
  [['Seated Incline Curl (Dumbbell)', 'Hammer Preacher Curl'], 'Curl', 'dumbbell'],
  [['Straight Arm Lat Pulldown (Cable)'], 'Straight_Arm_Pulldown', 'cable'],
  [['Lat Pulldown (Cable)'], 'Pulldown', 'cable'],
  [['Pull Up', 'Pull Up (Assisted)'], 'Pull_Up', 'bodyweight'],
  [['Single Arm Triceps Pushdown (Cable)', 'Triceps Pushdown'], 'Pushdown', 'cable'],
  [['Triceps Rope Pushdown'], 'Pushdown', 'rope'],
  [['Triceps Extension (Cable)', 'Single Arm Tricep Extension (Cable)', 'Katana Tricep Pushdowns'], 'Extension_Overhead', 'cable'],
  [['Triceps Dip', 'Triceps Dip (Weighted)', 'Triceps Dip (Assisted)'], 'Dip', 'bodyweight'],
  [['Bench Press (Barbell)'], 'Press_Flat', 'barbell'],
  [['Incline Bench Press (Dumbbell)'], 'Press_Incline', 'dumbbell'],
  [['Incline Bench Press (Barbell)'], 'Press_Incline', 'barbell'],
  [['Incline Bench Press (Smith Machine)'], 'Press_Incline', 'smith'],
  [['Seated Overhead Press (Dumbbell)'], 'Press_Overhead', 'dumbbell'],
  [['Shoulder Press (Machine Plates)', 'Seated Shoulder Press (Machine)'], 'Press_Overhead', 'machine'],
  [['Cable Fly Crossovers'], 'Fly', 'cable'],
  [['Low Cable Fly Crossovers'], 'Fly', 'cable_low'],
  [['Butterfly (Pec Deck)'], 'Fly', 'cable'],
  [['Reverse Fly Single Arm (Cable)'], 'Reverse_Fly', 'cable'],
  [['Lateral Raise (Cable)'], 'Lateral_Raise', 'cable'],
  [['Lateral Raise (Dumbbell)'], 'Lateral_Raise', 'dumbbell'],
  [['Shrug (Dumbbell)'], 'Shrug', 'dumbbell'],
  [['Push Up'], 'Push_Up', 'bodyweight']
];

for (const [titles, pattern, variant] of TABLE) {
  for (const title of titles) {
    test(`match: ${title} -> ${pattern} / ${variant}`, () => {
      assert.deepEqual(A.match(title, tpl(title), {}, 'id'), { pattern, variant, source: 'rule' });
    });
  }
}

test('every fixture title is covered by the table', () => {
  const covered = new Set(TABLE.flatMap((r) => r[0]));
  assert.deepEqual(Object.keys(TPL).filter((t) => !covered.has(t)), []);
});

test('title matching is case-insensitive', () => {
  assert.deepEqual(A.match('LAT PULLDOWN (CABLE)', null, null, null), { pattern: 'Pulldown', variant: 'cable', source: 'rule' });
});

// ---------- overrides ----------
test('override naming a known pattern wins over title rules', () => {
  const r = A.match('Bench Press (Barbell)', tpl('Bench Press (Barbell)'), { X1: 'Press_Incline' }, 'X1');
  assert.deepEqual(r, { pattern: 'Press_Incline', variant: 'barbell', source: 'override' });
});

test('override variant still comes from the title/equipment, falling back to the default', () => {
  const r = A.match('Lateral Raise (Dumbbell)', tpl('Lateral Raise (Dumbbell)'), { X: 'Dip' }, 'X');
  assert.deepEqual(r, { pattern: 'Dip', variant: 'bodyweight', source: 'override' });
});

test('override naming an unknown pattern is ignored', () => {
  const r = A.match('Bench Press (Barbell)', tpl('Bench Press (Barbell)'), { X1: 'Squat' }, 'X1');
  assert.deepEqual(r, { pattern: 'Press_Flat', variant: 'barbell', source: 'rule' });
});

test('override for another template id is ignored', () => {
  const r = A.match('Bench Press (Barbell)', tpl('Bench Press (Barbell)'), { X2: 'Curl' }, 'X1');
  assert.equal(r.source, 'rule');
});

test('override applies even without a template or title rule', () => {
  assert.deepEqual(A.match('Squat (Barbell)', null, { S: 'Shrug' }, 'S'), { pattern: 'Shrug', variant: 'barbell', source: 'override' });
});

// ---------- primary-muscle fallback ----------
test('primary-muscle fallback', () => {
  const cases = { chest: 'Press_Flat', shoulders: 'Press_Overhead', triceps: 'Pushdown', biceps: 'Curl', forearms: 'Curl',
    upper_back: 'Row', lats: 'Row', traps: 'Shrug' };
  for (const [primary, pattern] of Object.entries(cases)) {
    const r = A.match('Mystery Move', { primary, secondary: [], equipment: 'other' }, {}, 'm');
    assert.equal(r.pattern, pattern, primary);
    assert.equal(r.source, 'muscle', primary);
    assert.equal(r.variant, Object.keys(STAGE.patterns[pattern].variants)[0], primary);
  }
});

test('fallback variant uses template equipment', () => {
  assert.deepEqual(A.match('Mystery Move', { primary: 'chest', equipment: 'dumbbell' }, {}, 'm'),
    { pattern: 'Press_Flat', variant: 'dumbbell', source: 'muscle' });
});

test('legs, core, cardio and unknown -> null pattern and variant', () => {
  for (const primary of ['quadriceps', 'hamstrings', 'glutes', 'calves', 'abdominals', 'cardio', 'full_body']) {
    assert.deepEqual(A.match('Squat (Barbell)', { primary, equipment: 'barbell' }, {}, 'q'),
      { pattern: null, variant: null, source: 'none' }, primary);
  }
  assert.deepEqual(A.match('Squat (Barbell)', null, null, null), { pattern: null, variant: null, source: 'none' });
  assert.deepEqual(A.match('', null, undefined, undefined), { pattern: null, variant: null, source: 'none' });
});

// ---------- patterns() ----------
test('patterns() lists stage.json patterns in key order with labels', () => {
  const ps = A.patterns();
  assert.deepEqual(ps.map((p) => p.id), Object.keys(STAGE.patterns));
  assert.deepEqual(ps.map((p) => p.id), ['Press_Flat', 'Press_Incline', 'Press_Overhead', 'Fly', 'Reverse_Fly', 'Pushdown',
    'Extension_Overhead', 'Lateral_Raise', 'Dip', 'Row', 'Pulldown', 'Pull_Up', 'Straight_Arm_Pulldown', 'Curl', 'Shrug', 'Push_Up']);
  for (const p of ps) assert.equal(p.label, STAGE.patterns[p.id].label);
  assert.equal(ps[0].label, 'Flat press');
});

// ---------- rep(t) ----------
const close = (a, b, msg) => assert.ok(Math.abs(a - b) < 1e-9, `${msg || ''} ${a} != ${b}`);

test('rep at key points', () => {
  let r = A.rep(0); close(r.actionTime, 0); close(r.pulse, 1);
  r = A.rep(0.6); close(r.actionTime, 0.5); close(r.pulse, 0.5);
  r = A.rep(1.2); close(r.actionTime, 1); close(r.pulse, 0);
  r = A.rep(1.6); close(r.actionTime, 1.5); close(r.pulse, 0.5);
  r = A.rep(2); close(r.actionTime, 0); close(r.pulse, 1);
});

test('rep is ease-in-out cubic within each half', () => {
  close(A.rep(0.3).actionTime, 4 * 0.25 ** 3); // ease(0.25)
  close(A.rep(1.2 + 0.6).actionTime, 1 + (1 - (0.5) ** 3 / 2)); // ease(0.75)
});

test('rep is monotonic within each half and stays in range', () => {
  let prev = -1;
  for (let t = 0; t < 1.2; t += 0.01) {
    const r = A.rep(t);
    assert.ok(r.actionTime >= prev, `ecc ${t}`); prev = r.actionTime;
    assert.ok(r.pulse >= 0 && r.pulse <= 1);
  }
  prev = 0.999;
  for (let t = 1.2; t < 2; t += 0.01) {
    const r = A.rep(t);
    assert.ok(r.actionTime >= prev, `con ${t}`); prev = r.actionTime;
    assert.ok(r.actionTime >= 1 && r.actionTime <= 2);
    assert.ok(r.pulse >= 0 && r.pulse <= 1);
  }
});

test('rep wraps negative and large t', () => {
  for (const t of [0.3, 0.9, 1.5, 1.9]) {
    for (const k of [-3, -1, 1, 50]) {
      const a = A.rep(t), b = A.rep(t + 2 * k);
      close(a.actionTime, b.actionTime, `t=${t} k=${k}`); close(a.pulse, b.pulse, `t=${t} k=${k}`);
    }
  }
  close(A.rep(-0.8).actionTime, A.rep(1.2).actionTime);
});
