import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const R = require('../src/minion/rules.js');

// ---------- helpers (synthetic data only) ----------
// Weeks are counted from a fixed Monday. W0 = Mon 5 Jan 2026.
const MON0 = new Date(2026, 0, 5);
const day = (week, d = 1, h = 12) => new Date(MON0.getFullYear(), MON0.getMonth(), MON0.getDate() + week * 7 + d, h);
const key = (week) => R.weekKey(day(week, 0));
let seq = 0;
const wo = (week, d = 1, { pb = 0, volume = 1000 } = {}) => ({
  id: 'w' + ++seq, start: day(week, d), minutes: 60, volume,
  exercises: Array.from({ length: Math.max(1, pb) }, (_, i) => ({ templateId: 't' + i, pb: i < pb }))
});
// n sessions in a week (Mon, Tue, ...).
const sessions = (week, n, opts) => Array.from({ length: n }, (_, i) => wo(week, i, opts));
// weeks: array of session counts starting at week `from`.
const plan = (counts, from = 0) => counts.flatMap((n, i) => sessions(from + i, n));
const settings = (adoptions, goal = 3, extra = {}) => ({
  v: 2, adoptions: adoptions.map(([type, week]) => ({ type, week: key(week) })),
  goalHistory: adoptions.length ? [{ goal, fromWeek: key(adoptions[0][1]) }] : [], owned: [], equipped: {}, ...extra
});
const at = (week, d = 6, h = 20) => day(week, d, h); // Sunday evening of that week by default

// ---------- weeks ----------
test('weekKey is the local Monday', () => {
  assert.equal(R.weekKey(new Date(2026, 0, 11, 23)), '2026-01-05'); // Sunday
  assert.equal(R.weekKey(new Date(2026, 0, 5, 0, 0)), '2026-01-05'); // Monday 00:00
  assert.equal(R.addWeeks('2026-03-23', 1), '2026-03-30');           // across DST
});

// ---------- nothing adopted ----------
test('no adoption: needsPick, no Gains, streak still counts goal weeks with the default goal', () => {
  const d = R.derive(plan([3, 3, 1]), {}, at(2, 2));
  assert.equal(d.needsPick, true);
  assert.equal(d.started, false);
  assert.equal(d.active, null);
  assert.equal(d.streak, 2);
  assert.equal(d.balance, 0);
  assert.equal(d.goal, 3);
  assert.equal(d.weekSessions, 1);
});

// ---------- growth ----------
test('goal hit: +1 level and +5 Gains per week', () => {
  const d = R.derive(plan([3, 3, 3, 0]), settings([['arms', 0]]), at(3, 1));
  assert.equal(d.active.type, 'arms');
  assert.equal(d.active.id, 'm0');
  assert.equal(d.active.level, 4);
  assert.equal(d.active.form, 'toned');
  assert.equal(d.streak, 3);
  assert.equal(d.goalWeeks, 3);
  assert.equal(d.gainsEarned, 15);
  assert.equal(d.balance, 15);
});

test('current unfinished week counts only once the goal is reached, never as a miss', () => {
  const s = settings([['legs', 0]]);
  let d = R.derive(plan([3, 2]), s, at(1, 3));
  assert.equal(d.active.level, 2);
  assert.equal(d.streak, 1);
  assert.equal(d.active.tired, false);
  assert.equal(d.missedRun, 0);
  assert.equal(d.weekSessions, 2);
  d = R.derive(plan([3, 3]), s, at(1, 3));
  assert.equal(d.active.level, 3);
  assert.equal(d.streak, 2);
});

test('forms change every 3 levels; level caps at 12', () => {
  assert.deepEqual([1, 3, 4, 6, 7, 9, 10, 12].map(R.formForLevel), ['scrawny', 'scrawny', 'toned', 'toned', 'buff', 'buff', 'swole', 'swole']);
  const d = R.derive(plan(Array(15).fill(3)), settings([['core', 0]]), at(15, 0));
  // 15 hit weeks: level 12 (capped), streak 15 < 20 so still active
  assert.equal(d.active.level, 12);
  assert.equal(d.streak, 15);
  assert.equal(d.active.form, 'swole');
});

test('adoption week counts; weeks before adoption do not level the minion', () => {
  const d = R.derive(plan([3, 3, 3, 3]), settings([['chest', 2]]), at(3));
  assert.equal(d.active.level, 3);   // weeks 2 and 3
  assert.equal(d.streak, 4);         // streak runs over all history
  assert.equal(d.goalWeeks, 2);
});

// ---------- misses ----------
test('first missed week is a buffer (tired, streak 0), each further miss -1 level, min 1', () => {
  const s = settings([['back', 0]]);
  // 5 hits -> level 6, then misses
  let d = R.derive(plan([3, 3, 3, 3, 3, 0]), s, at(6, 0));
  assert.equal(d.active.level, 6);
  assert.equal(d.active.tired, true);
  assert.equal(d.streak, 0);
  assert.equal(d.missedRun, 1);
  d = R.derive(plan([3, 3, 3, 3, 3, 0, 1]), s, at(7, 0));
  assert.equal(d.active.level, 5);
  assert.equal(d.missedRun, 2);
  d = R.derive(plan([3, 3, 3, 3, 3, 0, 1, 0, 0]), s, at(9, 0));
  assert.equal(d.active.level, 3);
  d = R.derive(plan([3, 3, 3, 3, 3]), s, at(20, 0));
  assert.equal(d.active.level, 1);   // floor
  assert.equal(d.missedRun, 15);
});

test('a hit after misses clears tired and the buffer restarts', () => {
  const s = settings([['back', 0]]);
  const d = R.derive(plan([3, 3, 0, 0, 3, 0]), s, at(6, 0));
  // L2,L3, buffer, L2, hit L3, buffer (no loss)
  assert.equal(d.active.level, 3);
  assert.equal(d.active.tired, true);
  assert.equal(d.missedRun, 1);
  const d2 = R.derive(plan([3, 3, 0, 0, 3]), s, at(5, 0));
  assert.equal(d2.active.tired, false);
  assert.equal(d2.streak, 1);
});

// ---------- legend ----------
test('level 12 and a 20-week streak -> Legend retires; needsPick; streak continues', () => {
  const s = settings([['arms', 0]]);
  const d = R.derive(plan(Array(21).fill(3)), s, at(21, 1));
  assert.equal(d.active, null);
  assert.equal(d.needsPick, true);
  assert.equal(d.retired.length, 1);
  assert.equal(d.retired[0].id, 'm0');
  assert.equal(d.retired[0].type, 'arms');
  assert.equal(d.retired[0].retiredWeek, key(19));
  assert.equal(d.retired[0].streak, 20);
  assert.equal(d.streak, 21);         // week 20 still counted
  assert.equal(d.goalWeeks, 21);      // goal weeks still pay while waiting for a pick
});

test('long pre-adoption streak: Legend as soon as level 12 is reached', () => {
  const d = R.derive(plan(Array(25).fill(3)), settings([['legs', 13]]), at(24));
  assert.equal(d.retired.length, 1);
  assert.equal(d.retired[0].retiredWeek, key(23)); // 11 hits after adoption week -> L12 in week 23
});

test('next adoption after a legend starts at level 1; a pick in the retirement week starts counting next week', () => {
  const ws = plan(Array(23).fill(3));
  const s = settings([['arms', 0], ['chest', 19]]);
  const d = R.derive(ws, s, at(22));
  assert.equal(d.retired.length, 1);
  assert.equal(d.active.type, 'chest');
  assert.equal(d.active.id, 'm1');
  assert.equal(d.active.level, 4);    // weeks 20, 21, 22
  assert.equal(d.needsPick, false);
  // picked during the same week the legend retired (current week): active immediately at level 1
  const d2 = R.derive(plan(Array(20).fill(3)), s, at(19, 6));
  assert.equal(d2.retired.length, 1);
  assert.equal(d2.active.type, 'chest');
  assert.equal(d2.active.level, 1);
});

// ---------- goal changes ----------
test('goal change applies from next Monday; goalHistory drives each week', () => {
  let s = settings([['arms', 0]], 3);
  const r = R.setGoal(s, 5, at(1, 2));
  s = r.settings;
  assert.deepEqual(s.goalHistory.at(-1), { goal: 5, fromWeek: key(2) });
  let d = R.derive(plan([3, 3]), s, at(1, 3));
  assert.equal(d.goal, 3);
  assert.equal(d.pendingGoal, 5);
  d = R.derive(plan([3, 3, 4]), s, at(2, 6));
  assert.equal(d.goal, 5);
  assert.equal(d.pendingGoal, null);
  assert.equal(d.streak, 2);           // week 2 not hit yet (4/5), not a miss
  d = R.derive(plan([3, 3, 4, 0]), s, at(3, 1));
  assert.equal(d.streak, 0);           // week 2 missed with 4/5
  assert.equal(d.active.tired, true);
});

test('setGoal: back to the current goal cancels the pending change; clamps 2..7; before adoption applies at once', () => {
  let s = settings([['arms', 0]], 3);
  s = R.setGoal(s, 9, at(0, 2)).settings;
  assert.equal(s.goalHistory.at(-1).goal, 7);
  s = R.setGoal(s, 3, at(0, 2)).settings;
  assert.equal(s.goalHistory.length, 1);
  const pre = R.setGoal({}, 1, at(0)).settings;
  assert.deepEqual(pre.goalHistory, [{ goal: 2, fromWeek: key(0) }]);
});

test('adopt sets the first goal for this week; later adoptions keep goal history', () => {
  let s = R.adopt({}, 'shoulders', 4, at(0, 2)).settings;
  assert.deepEqual(s.adoptions, [{ type: 'shoulders', week: key(0) }]);
  assert.deepEqual(s.goalHistory, [{ goal: 4, fromWeek: key(0) }]);
  s = R.adopt(s, 'core', 6, at(5)).settings;
  assert.equal(s.adoptions.length, 2);
  assert.equal(s.goalHistory.length, 1);
  assert.ok(R.adopt(s, 'dragon', 3, at(5)).error);
});

// ---------- gains ----------
test('PBs after adoption pay +10 each; earlier PBs do not', () => {
  const ws = [wo(0, 0, { pb: 2 }), wo(1, 0, { pb: 1 }), wo(1, 1, { pb: 2 })];
  const d = R.derive(ws, settings([['arms', 1]]), at(1, 3));
  assert.equal(d.pbCount, 3);
  assert.equal(d.gainsEarned, 30);   // week 1 has 2 sessions < 3: no goal week yet
});

test('milestones: streak 4/8/12/20, sessions 50/100, volume 100t/500t', () => {
  const ws = plan(Array(8).fill(3)); // 24 sessions, 24 t
  const d = R.derive(ws, settings([['arms', 0]]), at(7));
  const m = Object.fromEntries(d.milestones.map((x) => [x.id, x]));
  assert.equal(m.streak4.earned, true);
  assert.equal(m.streak8.earned, true);
  assert.equal(m.streak12.earned, false);
  assert.equal(m.streak12.progress, 8);
  assert.equal(m.sessions50.earned, false);
  assert.equal(m.sessions50.progress, 24);
  assert.equal(m.volume100.progress, 24);
  assert.equal(d.gainsEarned, 8 * 5 + 25 + 50);
  // a streak milestone stays earned after the streak breaks
  const d2 = R.derive(plan([...Array(4).fill(3), 0, 0]), settings([['arms', 0]]), at(6, 1));
  assert.equal(d2.milestones.find((x) => x.id === 'streak4').earned, true);
});

test('lifetime milestones count all sessions and volume, but only pay once adopted', () => {
  const big = Array.from({ length: 100 }, (_, i) => wo(Math.floor(i / 7), i % 7, { volume: 5100 })); // 510 t
  const none = R.derive(big, {}, at(15));
  assert.equal(none.gainsEarned, 0);
  assert.ok(none.milestones.every((m) => !m.earned));
  const d = R.derive(big, settings([['arms', 15]]), at(15));
  const ids = d.milestones.filter((m) => m.earned).map((m) => m.id).sort();
  assert.deepEqual(ids, ['sessions100', 'sessions50', 'volume100', 'volume500']);
  assert.equal(d.gainsEarned, 25 + 50 + 25 + 50);
});

test('balance = earned - spent from owned prices, so it cannot drift', () => {
  const s = settings([['arms', 0]], 3, { owned: ['sweatband'] });
  const d = R.derive(plan(Array(8).fill(3)), s, at(7)); // 115 earned
  assert.equal(d.gainsSpent, 30);
  assert.equal(d.balance, 85);
  assert.equal(R.derive(plan(Array(8).fill(3)), s, at(7), { bonusGains: 100 }).balance, 185);
});

test('buy: needs balance, no duplicates, unknown ids rejected', () => {
  const s = settings([['arms', 0]]);
  assert.match(R.buy(s, 'cape', 100).error, /200 more/);
  const r = R.buy(s, 'cape', 300);
  assert.deepEqual(r.settings.owned, ['cape']);
  assert.ok(R.buy(r.settings, 'cape', 999).error);
  assert.ok(R.buy(s, 'nope', 999).error);
});

test('equip: one per slot, shared wardrobe, only owned items, retired minions too', () => {
  let s = settings([['arms', 0]], 3, { owned: ['sweatband', 'snapback', 'shades'] });
  assert.ok(R.equip(s, 'm0', 'head', 'cape').error);       // wrong slot
  assert.ok(R.equip(s, 'm0', 'back', 'cape').error);       // not owned
  s = R.equip(s, 'm0', 'head', 'sweatband').settings;
  s = R.equip(s, 'm0', 'head', 'snapback').settings;       // replaces
  s = R.equip(s, 'm0', 'face', 'shades').settings;
  s = R.equip(s, 'm1', 'face', 'shades').settings;         // same item on another minion
  let d = R.derive(plan([3]), s, at(0));
  assert.deepEqual(d.active.equipped, { head: 'snapback', face: 'shades' });
  s = R.equip(s, 'm0', 'head', null).settings;
  d = R.derive(plan([3]), s, at(0));
  assert.deepEqual(d.active.equipped, { face: 'shades' });
  // retired legends keep their outfit
  const d2 = R.derive(plan(Array(20).fill(3)), s, at(19));
  assert.deepEqual(d2.retired[0].equipped, { face: 'shades' });
});

test('equipped items that are no longer owned are dropped; bad settings are tolerated', () => {
  const s = settings([['arms', 0]], 3, { owned: [], equipped: { m0: { head: 'sweatband' } } });
  assert.deepEqual(R.derive([], s, at(0)).active.equipped, {});
  const d = R.derive(null, { adoptions: [{ type: 'x', week: 'bad' }], goalHistory: 'no' }, at(0));
  assert.equal(d.needsPick, true);
  assert.equal(d.goal, 3);
});

test('workouts after now are ignored; start may be an ISO string', () => {
  const ws = [...plan([3]), { start: day(5).toISOString(), volume: 1, exercises: [{ pb: true }] }];
  const d = R.derive(ws.map((w) => ({ ...w, start: new Date(w.start).toISOString() })), settings([['arms', 0]]), at(0));
  assert.equal(d.totalSessions, 3);
  assert.equal(d.pbCount, 0);
  assert.equal(d.active.level, 2);
});

test('rules catalog matches the sprite library (ids, slots, prices) and every type has all five forms', () => {
  const S = require('../src/minion/sprites.js');
  assert.deepEqual(R.CATALOG, S.accessories.map(({ id, slot, price }) => ({ id, slot, price })));
  assert.deepEqual(R.TYPES, S.types);
  for (const t of S.types) for (const f of S.forms) assert.ok(S.hasForm(t, f), t + ' ' + f);
});

test('a streak carried into the adoption week earns its streak milestones', () => {
  const d = R.derive(plan([3, 3, 3, 3, 3, 1]), settings([['arms', 5]]), at(5, 2));
  assert.equal(d.streak, 5);
  assert.equal(d.milestones.find((x) => x.id === 'streak4').earned, true);
  assert.equal(d.milestones.find((x) => x.id === 'streak8').earned, false);
  assert.equal(d.gainsEarned, 25);
});
