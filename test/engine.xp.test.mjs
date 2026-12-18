import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import {
  GAINLINGS, CATALOG, BACKGROUNDS, MILESTONES, weekKey, goalFor, eventsFor, summarize,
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
  `goal:${week}|null|0|15`,
]
const bench = (w) => [hit(w, 'T-BENCH', 'chest', 1), hit(w, 'T-BENCH', 'arms', 0.5), hit(w, 'T-BENCH', 'shoulders', 0.5)]

const first = (g, w) => `first:${g}|${g}|3|0`
const EXPECTED = [
  ...['back', 'arms', 'legs', 'chest', 'shoulders'].map((g) => first(g)), // core: only an unsupported exercise trains it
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
  ...workouts.map((w) => `workout:${w.id}|null|0|5`),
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

test('a first-ever session earns no hit or PB; unsupported exercises earn nothing', () => {
  const evs = run()
  assert.equal(evs.some((e) => (e.kind === 'hit' || e.kind === 'pb') && (e.workoutId === 'w-push-1' || e.workoutId === 'w-legs-1')), false)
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
  assert.equal(gl(s, 'chest').xp, 17) // plus the first-session bonus, 3
  assert.equal(s.gains.earned, 10 + 10 + 10 + 15 + 15 + 5 * workouts.length)
  assert.equal(s.gains.spent, 0)
  assert.equal(s.gains.balance, 60 + 5 * workouts.length)
  assert.equal(s.goal, 3)
  assert.equal(s.nextGoal, null)
  assert.equal(s.sessionsThisWeek, 3)
  assert.equal(s.streak, 2)
})

test('summarize: mood is recovering within 48h, weak after 7 idle days, and timed sets count', () => {
  const s = sum()
  assert.equal(gl(s, 'legs').mood, 'tired') // legs 2026-12-09 17:00, 43h ago
  assert.equal(gl(s, 'chest').mood, 'tired')
  assert.equal(gl(s, 'chest').lastTrainedAt, '2026-12-10T17:00:00.000Z')
  assert.equal(gl(s, 'core').mood, 'ok') // only a plank (duration), four days ago
  assert.equal(gl(sum({ now: new Date('2026-12-15T12:00:00Z') }), 'legs').mood, 'ok')
  assert.equal(gl(sum({ workouts: [] }), 'legs').mood, 'weak')
  assert.equal(gl(sum({ workouts: [] }), 'legs').lastTrainedAt, null)
  // this week chest: bench 3 sets x1 (push-3) + incline 3x1 + dip 3x.5 + adhoc bench 3x1
  assert.equal(gl(s, 'chest').setsThisWeek, 3 + 3 + 1.5 + 3)
  // last week back: pullups w-legs-2 (3 sets) + w-legs-3 (3 sets) at 1.0
  assert.equal(gl(s, 'back').setsLastWeek, 6)
  assert.ok(gl(s, 'chest').topLifts.length <= 3)
  const later = sum({ now: new Date('2026-12-30T12:00:00Z') })
  assert.equal(gl(later, 'chest').mood, 'weak')
  assert.equal(gl(later, 'chest').bg, 'gym')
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
  assert.equal(at(74.5).form, 'toned')
  assert.equal(at(75).form, 'buff')
  assert.equal(at(191.5).form, 'buff')
  assert.equal(at(192).form, 'swole')
  assert.equal(at(192).level, 9)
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

test('stripes: levels gained within the current form; none for a legend', () => {
  const stripes = (xp) => {
    const s = summarize({
      events: [{ key: 'x', kind: 'hit', gainlingId: 'chest', xp, gains: 0, at: '2026-12-01T00:00:00Z', workoutId: null }],
      workouts: [], templates: {}, goalHistory: [], tz: 'UTC', now: NOW,
    })
    return gl(s, 'chest').stripes
  }
  // L1-3 scrawny 0-2, L4-5 toned 0-1, L6-8 buff 0-2, L9-12 swole 0-3
  assert.deepEqual([0, 3, 12, 27, 48, 75, 108, 147, 192, 243, 300, 363].map(stripes), [0, 1, 2, 0, 1, 0, 1, 2, 0, 1, 2, 3])
  assert.equal(stripes(432), 0)
})

test('xpSince: older workouts earn nothing but are still compared against', () => {
  const evs = run({ xpSince: '2026-12-07T00:00:00Z' })
  assert.equal(evs.some((e) => ['w-push-1', 'w-legs-1', 'w-legs-2', 'w-push-2', 'w-legs-3'].includes(e.workoutId)), false)
  // w-push-3's bench is compared against w-push-2, so it still hits; goal weeks before the cutoff are gone
  assert.ok(evs.some((e) => e.key === hit('w-push-3', 'T-BENCH', 'chest', 1).split('|')[0]))
  assert.deepEqual(evs.filter((e) => e.kind === 'goal').map((e) => e.key.slice(5, 15)).filter((k, i, a) => a.indexOf(k) === i), ['2026-12-07'])
  // week 11-30 had 2 earning sessions at most: no goal; week 12-07 has w-push-3, w-legs-4, w-adhoc-1 = 3
  assert.equal(evs.filter((e) => e.kind === 'goal' && e.key === 'goal:2026-12-07').length, 1)
})

test('xpSince: first bonus lands on the earliest workout that trains the muscle; sessions milestones count earning ones only', () => {
  const evs = run({ xpSince: '2026-12-07T00:00:00Z' })
  const f = Object.fromEntries(evs.filter((e) => e.kind === 'first').map((e) => [e.gainlingId, e.workoutId]))
  assert.deepEqual(f, { chest: 'w-push-3', shoulders: 'w-push-3', arms: 'w-push-3', back: 'w-legs-4', legs: 'w-legs-4' })
  assert.equal(evs.filter((e) => e.kind === 'first').every((e) => e.xp === 3 && e.gains === 0), true)
  const many = Array.from({ length: 50 }, (_, i) => ({ id: 'm' + i, start_time: new Date(Date.UTC(2026, 0, 1 + i)).toISOString(), exercises: [] }))
  assert.equal(eventsFor({ workouts: many, templates: {}, goalHistory: [], tz: 'UTC' }).some((e) => e.key === 'ms:sessions50'), true)
  assert.equal(eventsFor({ workouts: many, templates: {}, goalHistory: [], tz: 'UTC', xpSince: many[1].start_time }).some((e) => e.key === 'ms:sessions50'), false)
})

test('first bonus follows a workoutIds limit', () => {
  const only = (ids) => run({ workoutIds: ids }).filter((e) => e.kind === 'first').map((e) => e.key).sort()
  assert.deepEqual(only(['w-legs-1']), ['first:arms', 'first:back', 'first:legs'])
  assert.deepEqual(only(['w-push-1']), ['first:chest', 'first:shoulders'])
  assert.deepEqual(only(['w-adhoc-1']), [])
})

test('summarize: gains spent and balance, equipped filtered by ownership and slot', () => {
  const s = sum({ cosmetics: { owned: ['sweatband', 'cape'], equipped: { chest: { head: 'sweatband', back: 'backpack', face: 'cape' } } } })
  assert.equal(s.gains.spent, 330)
  assert.equal(s.gains.balance, s.gains.earned - 330)
  assert.deepEqual(s.owned, ['gym', 'sweatband', 'cape'])
  assert.deepEqual(gl(s, 'chest').equipped, { head: 'sweatband' })
})

test('summarize: nextGoal when the goal changes next Monday; milestones shape', () => {
  const s = sum({ goalHistory: [{ goal: 3, fromWeek: '2026-11-30' }, { goal: 4, fromWeek: '2026-12-14' }] })
  assert.equal(s.goal, 3)
  assert.equal(s.nextGoal, 4)
  assert.equal(s.milestones.length, MILESTONES.length)
  assert.deepEqual(s.milestones.find((m) => m.id === 'streak4'), { id: 'streak4', name: '4-week streak', kind: 'streak', at: 4, reward: 50, progress: 2, earned: false })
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
  assert.equal(m.gains, 50)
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

test('welcome grant: 100 Gains once, dated at xpSince; none without xpSince', () => {
  const evs = run({ xpSince: '2026-12-07T00:00:00Z' }).filter((e) => e.key === 'welcome')
  assert.deepEqual(evs.map((e) => [e.gains, e.at]), [[100, '2026-12-07T00:00:00.000Z']])
  assert.equal(run().some((e) => e.key === 'welcome'), false)
})

test('BACKGROUNDS parity with sprites.ts; gym is owned and default', async () => {
  const S = await import('../src/gainlings/sprites.ts')
  assert.deepEqual(S.backgrounds.map(({ id, slot, price }) => ({ id, slot, price })), BACKGROUNDS)
  const g = gl(sum({ cosmetics: { owned: ['beach'], equipped: { legs: { bg: 'beach' } } } }), 'legs')
  assert.equal(g.bg, 'beach')
  assert.equal(gl(sum(), 'legs').bg, 'gym')
  assert.equal(sum().gains.spent, 0)
})
