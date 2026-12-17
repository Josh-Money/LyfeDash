import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import {
  GAINLINGS, CATALOG, MILESTONES, weekKey, goalFor, eventsFor, summarize,
} from '../supabase/functions/_shared/engine/xp.mjs'

const require = createRequire(import.meta.url)
const fx = (n) => JSON.parse(readFileSync(new URL(`./fixtures/hevy/${n}.json`, import.meta.url), 'utf8'))
const workouts = fx('workouts')
const T = Object.fromEntries(fx('templates').map((t) => [t.id, t]))
const run = (extra = {}) => eventsFor({ workouts, templates: T, goalHistory: [], tz: 'UTC', ...extra })
const flat = (evs) => evs.map((e) => `${e.key}|${e.gainlingId}|${e.xp}|${e.gains}`).sort()

const SIX = ['chest', 'back', 'shoulders', 'arms', 'legs', 'core']
const hit = (w, t, g, xp) => `hit:${w}:${t}:${g}|${g}|${xp}|0`
const goal = (week) => [
  ...SIX.map((g) => `goal:${week}:${g}|${g}|3|0`),
  `goal:${week}|null|0|5`,
]
const bench = (w) => [hit(w, 'T-BENCH', 'chest', 1), hit(w, 'T-BENCH', 'arms', 0.5), hit(w, 'T-BENCH', 'shoulders', 0.5)]

const EXPECTED = [
  ...bench('w-push-2'),
  hit('w-push-2', 'T-INCDB', 'chest', 1), hit('w-push-2', 'T-INCDB', 'shoulders', 0.5), hit('w-push-2', 'T-INCDB', 'arms', 0.5),
  hit('w-push-2', 'T-ADIP', 'arms', 1), hit('w-push-2', 'T-ADIP', 'chest', 0.5), hit('w-push-2', 'T-ADIP', 'shoulders', 0.5),
  ...goal('2026-11-30'),
  hit('w-legs-2', 'T-CURLDB', 'arms', 1),
  hit('w-legs-2', 'T-PULLUP', 'back', 1), hit('w-legs-2', 'T-PULLUP', 'arms', 0.5),
  'pb:w-legs-2:T-PULLUP|back|2|10',
  hit('w-legs-3', 'T-CURLDB', 'arms', 1),
  hit('w-legs-3', 'T-PULLUP', 'back', 1), hit('w-legs-3', 'T-PULLUP', 'arms', 0.5),
  'pb:w-legs-3:T-PULLUP|back|2|10',
  ...bench('w-push-3'),
  hit('w-push-3', 'T-INCDB', 'chest', 1), hit('w-push-3', 'T-INCDB', 'shoulders', 0.5), hit('w-push-3', 'T-INCDB', 'arms', 0.5),
  hit('w-push-3', 'T-ADIP', 'arms', 1), hit('w-push-3', 'T-ADIP', 'chest', 0.5), hit('w-push-3', 'T-ADIP', 'shoulders', 0.5),
  hit('w-legs-4', 'T-CURLDB', 'arms', 1),
  hit('w-legs-4', 'T-PULLUP', 'back', 1), hit('w-legs-4', 'T-PULLUP', 'arms', 0.5),
  ...bench('w-adhoc-1'),
  'pb:w-adhoc-1:T-BENCH|chest|2|10',
  ...goal('2026-12-07'),
].sort()

test('eventsFor over the fixtures yields exactly the contract table', () => {
  assert.deepEqual(flat(run()), EXPECTED)
})

test('keys are unique and idempotent across runs', () => {
  const a = run(), b = run()
  assert.equal(new Set(a.map((e) => e.key)).size, a.length)
  assert.deepEqual(a, b)
})

test('goal events are timed at the session that reached the goal; no milestones', () => {
  const evs = run()
  assert.equal(evs.find((e) => e.key === 'goal:2026-11-30').at, '2026-12-03T17:00:00Z')
  assert.equal(evs.find((e) => e.key === 'goal:2026-12-07:chest').at, '2026-12-10T17:00:00Z')
  assert.equal(evs.filter((e) => e.kind === 'milestone').length, 0)
})

test('workoutIds limits hit and pb only; goals are still checked', () => {
  const evs = run({ workoutIds: ['w-adhoc-1'] })
  assert.deepEqual(flat(evs.filter((e) => e.kind === 'hit' || e.kind === 'pb')),
    [...bench('w-adhoc-1'), 'pb:w-adhoc-1:T-BENCH|chest|2|10'].sort())
  assert.equal(evs.filter((e) => e.kind === 'goal').length, 14)
  assert.deepEqual(run({ workoutIds: [] }).filter((e) => e.kind !== 'goal'), [])
})

test('first sessions earn nothing; unsupported exercises earn nothing', () => {
  const evs = run()
  assert.equal(evs.some((e) => e.workoutId === 'w-push-1' || e.workoutId === 'w-legs-1'), false)
  assert.equal(evs.some((e) => /T-PLANK|T-SQUAT/.test(e.key)), false)
})

test('weekKey: Monday start, DST change and non-UTC zones', () => {
  assert.equal(weekKey('2026-12-06T23:59:00Z', 'UTC'), '2026-11-30') // Sunday
  assert.equal(weekKey('2026-12-07T00:00:00Z', 'UTC'), '2026-12-07') // Monday
  // Sydney is UTC+11: Sunday 14:00Z is already Monday local.
  assert.equal(weekKey('2026-12-06T14:00:00Z', 'Australia/Sydney'), '2026-12-07')
  assert.equal(weekKey('2026-12-06T14:00:00Z', 'UTC'), '2026-11-30')
  // New York: Monday 03:00Z is still Sunday local.
  assert.equal(weekKey('2026-12-07T03:00:00Z', 'America/New_York'), '2026-11-30')
  // DST ends in New York on 2026-11-01 (Sunday); week of Mon 2026-10-26 spans it.
  assert.equal(weekKey('2026-11-01T12:00:00Z', 'America/New_York'), '2026-10-26')
  assert.equal(weekKey('2026-11-02T04:59:00Z', 'America/New_York'), '2026-10-26') // Sunday 23:59 EST
  assert.equal(weekKey('2026-11-02T05:00:00Z', 'America/New_York'), '2026-11-02')
  // DST starts in London on 2026-03-29.
  assert.equal(weekKey('2026-03-29T12:00:00Z', 'Europe/London'), '2026-03-23')
  assert.equal(weekKey('2026-03-29T23:30:00Z', 'Europe/London'), '2026-03-30') // 00:30 BST Monday
})

test('goalFor: default 3, history, clamp', () => {
  assert.equal(goalFor([], '2026-12-07'), 3)
  assert.equal(goalFor(undefined, '2026-12-07'), 3)
  const h = [{ goal: 4, fromWeek: '2026-12-07' }, { goal: 5, fromWeek: '2026-12-21' }]
  assert.equal(goalFor(h, '2026-11-30'), 3) // before the first entry: the default
  assert.equal(goalFor(h, '2026-12-14'), 4)
  assert.equal(goalFor(h, '2026-12-21'), 5)
  assert.equal(goalFor([{ goal: 1, fromWeek: '2026-01-05' }], '2026-12-07'), 2)
  assert.equal(goalFor([{ goal: 0, fromWeek: '2026-01-05' }], '2026-12-07'), 2)
  assert.equal(goalFor([{ goal: null, fromWeek: '2026-01-05' }], '2026-12-07'), 3)
  assert.equal(goalFor([{ goal: NaN, fromWeek: '2026-01-05' }], '2026-12-07'), 3)
  assert.equal(goalFor([{ goal: 99, fromWeek: '2026-01-05' }], '2026-12-07'), 7)
})

test('goalHistory changes which week reaches its goal', () => {
  const evs = run({ goalHistory: [{ goal: 2, fromWeek: '2026-11-30' }] })
  assert.equal(evs.find((e) => e.key === 'goal:2026-11-30').at, '2026-12-02T17:00:00Z')
})

// ---------- summarize ----------
const NOW = new Date('2026-12-11T12:00:00Z') // Friday of week 2026-12-07
const sum = (extra = {}) => summarize({
  events: run(), workouts, templates: T, goalHistory: [], cosmetics: { owned: [], equipped: {} }, tz: 'UTC', now: NOW, ...extra,
})
const gl = (s, id) => s.gainlings.find((g) => g.id === id)

test('summarize: xp, level, balance, streak, mood, sets', () => {
  const s = sum()
  assert.deepEqual(s.gainlings.map((g) => g.id), SIX)
  // chest: hits 2.5 (push-2) + 2.5 (push-3) + 1 (adhoc), PB 2, two goal weeks 6
  assert.equal(gl(s, 'chest').xp, 14)
  assert.equal(s.gains.earned, 10 + 10 + 10 + 5 + 5)
  assert.equal(s.gains.spent, 0)
  assert.equal(s.gains.balance, 40)
  assert.equal(s.goal, 3)
  assert.equal(s.nextGoal, null)
  assert.equal(s.sessionsThisWeek, 3)
  assert.equal(s.streak, 2)
})

test('summarize: mood and set counts follow the week', () => {
  const s = sum()
  assert.equal(gl(s, 'legs').mood, 'ok')
  assert.equal(gl(s, 'chest').mood, 'ok')
  assert.equal(gl(s, 'core').mood, 'tired')
  // this week chest: bench 3 sets x1 (push-3) + incline 3x1 + dip 3x.5 + adhoc bench 3x1
  assert.equal(gl(s, 'chest').setsThisWeek, 3 + 3 + 1.5 + 3)
  // last week back: pullups w-legs-2 (3 sets) + w-legs-3 (3 sets) at 1.0
  assert.equal(gl(s, 'back').setsLastWeek, 6)
  assert.ok(gl(s, 'chest').topLifts.length <= 3)
  const later = sum({ now: new Date('2026-12-30T12:00:00Z') })
  assert.equal(gl(later, 'chest').mood, 'tired')
})

test('summarize: levels and legend thresholds', () => {
  const at = (xp) => {
    const s = summarize({
      events: [{ key: 'x', kind: 'hit', gainlingId: 'chest', xp, gains: 0, at: '2026-12-01T00:00:00Z', workoutId: null }],
      workouts: [], templates: {}, goalHistory: [], tz: 'UTC', now: NOW,
    })
    return gl(s, 'chest')
  }
  assert.equal(at(0).level, 1)
  assert.equal(at(2.5).level, 1)
  assert.equal(at(3).level, 2)
  assert.equal(at(3).xpForLevel, 3)
  assert.equal(at(3).xpForNext, 12)
  assert.equal(at(27).level, 4)
  assert.equal(at(27).form, 'toned')
  assert.equal(at(26.5).level, 3)
  assert.equal(at(108).level, 7)
  assert.equal(at(243).level, 10)
  assert.equal(at(363).level, 12)
  assert.equal(at(363).form, 'swole')
  assert.equal(at(363).xpForNext, null)
  assert.equal(at(431.5).level, 12)
  assert.equal(at(431.5).legend, false)
  assert.equal(at(432).legend, true)
  assert.equal(at(432).level, 12)
})

test('summarize: gains spent and balance, equipped filtered by ownership and slot', () => {
  const s = sum({ cosmetics: { owned: ['sweatband', 'cape'], equipped: { chest: { head: 'sweatband', back: 'backpack', face: 'cape' } } } })
  assert.equal(s.gains.spent, 330)
  assert.equal(s.gains.balance, s.gains.earned - 330)
  assert.deepEqual(s.owned, ['sweatband', 'cape'])
  assert.deepEqual(gl(s, 'chest').equipped, { head: 'sweatband' })
})

test('summarize: nextGoal when the goal changes next Monday; milestones shape', () => {
  const s = sum({ goalHistory: [{ goal: 3, fromWeek: '2026-11-30' }, { goal: 4, fromWeek: '2026-12-14' }] })
  assert.equal(s.goal, 3)
  assert.equal(s.nextGoal, 4)
  assert.equal(s.milestones.length, MILESTONES.length)
  assert.deepEqual(s.milestones.find((m) => m.id === 'streak4'), { id: 'streak4', name: '4-week streak', kind: 'streak', at: 4, reward: 25, progress: 2, earned: false })
})

test('streak milestone fires when the streak reaches it', () => {
  const base = Date.parse('2026-01-05T10:00:00Z') // a Monday
  const ws = []
  for (let wk = 0; wk < 4; wk++) for (let d = 0; d < 3; d++) {
    ws.push({ id: `s${wk}-${d}`, start_time: new Date(base + (wk * 7 + d) * 864e5).toISOString(), exercises: [] })
  }
  const evs = eventsFor({ workouts: ws, templates: {}, goalHistory: [], tz: 'UTC' })
  const m = evs.find((e) => e.key === 'ms:streak4')
  assert.ok(m)
  assert.equal(m.gains, 25)
  assert.equal(m.gainlingId, null)
  assert.equal(m.at, ws[11].start_time) // third session of week 4
})

test('CATALOG parity with sprites.ts, and GAINLINGS order', async () => {
  const S = await import('../src/gainlings/sprites.ts')
  assert.deepEqual(CATALOG.map((c) => c.id).sort(), S.accessories.map((a) => a.id).sort())
  for (const c of CATALOG) {
    const a = S.accessories.find((x) => x.id === c.id)
    assert.equal(a.slot, c.slot)
    assert.equal(a.price, c.price)
  }
  assert.deepEqual(GAINLINGS.map((g) => g.id), SIX)
  assert.equal(GAINLINGS[0].name, 'Chesty')
  assert.equal(GAINLINGS[5].label, 'Abs')
})
