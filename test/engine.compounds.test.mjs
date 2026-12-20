import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  LIFTS, STEP_KG, ROUND_KG, BARBELL, liftOf, e1rm, roundDown, startMax, pickHeavy,
  WAVE, weekSets, warmupSets, afterSession, projection, handBack,
} from '../supabase/functions/_shared/engine/compounds.mjs'

const DAY = 86400000
const NOW = Date.parse('2026-12-20T00:00:00Z')
const ago = (d) => new Date(NOW - d * DAY).toISOString()
const wk = (id, routine_id, d, sets, tpl = 'T') => ({
  id, routine_id, start_time: ago(d),
  exercises: [{ exercise_template_id: tpl, sets: sets.map(([w, r, type = 'normal']) => ({ type, weight_kg: w, reps: r })) }],
})

test('constants and liftOf', () => {
  assert.deepEqual(LIFTS, ['squat', 'bench', 'deadlift'])
  assert.deepEqual(STEP_KG, { bench: 2.5, squat: 5, deadlift: 5 })
  assert.equal(ROUND_KG, 2.5)
  assert.equal(liftOf({ title: 'Bench Press (Barbell)' }), 'bench')
  assert.equal(liftOf({ title: 'Bench Press (Dumbbell)' }), null)
  assert.equal(liftOf(null), null)
})

test('e1rm is Epley, 1 rep is the weight', () => {
  assert.equal(e1rm(100, 1), 100)
  assert.equal(e1rm(100, 5), 116.67)
  assert.equal(e1rm(110, 3), 121)
})

test('roundDown to 2.5 with float tolerance', () => {
  assert.equal(roundDown(87.4), 85)
  assert.equal(roundDown(87.5), 87.5)
  assert.equal(roundDown(87.5 - 1e-10), 87.5)
  assert.equal(roundDown(2.5 * 3 - 1e-9), 7.5)
})

test('startMax: best e1rm of 1-10 rep working sets, routine, 6 weeks', () => {
  const ws = [
    wk('a', 'R1', 10, [[100, 5], [60, 15], [200, 1, 'warmup'], [0, 8]]),
    wk('b', 'R1', 50, [[120, 3]]), // outside 6 weeks (42d)
    wk('c', 'R2', 5, [[150, 3]]),
  ]
  assert.equal(startMax(ws, 'T', 'R1', NOW), 116.67)
  assert.equal(startMax(ws, 'T', null, NOW), 165)
  assert.equal(startMax(ws, 'T', 'R1', new Date(NOW).toISOString()), 116.67)
  assert.equal(startMax(ws, 'X', 'R1', NOW), null)
  assert.equal(startMax([], 'T', 'R1', NOW), null)
})

test('pickHeavy: heaviest routine in last 4 weeks, ties to most recent', () => {
  const ws = [
    wk('a', 'R1', 3, [[100, 5]]),
    wk('b', 'R2', 10, [[110, 3]]),
    wk('c', 'R3', 40, [[200, 1]]), // too old
  ]
  assert.equal(pickHeavy(ws, 'T', NOW), 'R2')
  ws.push(wk('d', 'R1', 1, [[110, 2]]))
  assert.equal(pickHeavy(ws, 'T', NOW), 'R1')
  assert.equal(pickHeavy([], 'T', NOW), null)
})

test('WAVE', () => {
  assert.deepEqual(WAVE, [
    { reps: 5, pct: 0.8 }, { reps: 4, pct: 0.85 }, { reps: 3, pct: 0.9 }, { reps: 5, pct: 0.7 },
  ])
})

const n = (weight_kg, reps) => ({ weight_kg, reps })

test('heavy/very: top set plus 2-3 short back-offs that climb with the wave', () => {
  const r = [n(60, 8)]
  const w = (week) => weekSets({ focus: 'very', week, max: 100, day: 'heavy', routineWorking: r })
  assert.deepEqual(w(1), [n(80, 5), n(70, 5), n(70, 5), n(70, 5)]) // 72% of 100 rounds down to 70
  assert.deepEqual(w(2), [n(85, 4), n(75, 4), n(75, 4), n(75, 4)])
  assert.deepEqual(w(3), [n(90, 3), n(80, 3), n(80, 3)])
  assert.deepEqual(w(4), [n(70, 5), n(60, 5), n(60, 5)])
})

test('heavy/slightly: keeps set count, top set then back-offs', () => {
  const r = [n(1, 8), n(1, 8), n(1, 3), n(1, 8)]
  assert.deepEqual(weekSets({ focus: 'slightly', week: 1, max: 100, day: 'heavy', routineWorking: r }),
    [n(80, 5), n(70, 5), n(70, 5), n(70, 5)])
  assert.deepEqual(weekSets({ focus: 'slightly', week: 4, max: 100, day: 'heavy', routineWorking: r }),
    [n(70, 5), n(60, 5), n(60, 5), n(60, 5)])
  assert.deepEqual(weekSets({ focus: 'slightly', week: 3, max: 100, day: 'heavy', routineWorking: [n(1, 5)] }), [n(90, 3)])
  assert.equal(weekSets({ focus: 'slightly', week: 3, max: 100, day: 'heavy', routineWorking: [] }).length, 1)
})

test('heavy/inline: only the heaviest set changes, rest null', () => {
  const r = [n(90, 8), n(100, 8), n(110, 3), n(90, 8)]
  assert.deepEqual(weekSets({ focus: 'inline', week: 2, max: 120, day: 'heavy', routineWorking: r }),
    [null, null, n(100, 4), null])
  // tie: first heaviest
  assert.deepEqual(weekSets({ focus: 'inline', week: 1, max: 100, day: 'heavy', routineWorking: [n(100, 5), n(100, 5)] }),
    [n(80, 5), null])
  // all null weights: last set
  assert.deepEqual(weekSets({ focus: 'inline', week: 1, max: 100, day: 'heavy', routineWorking: [n(null, 8), n(null, 8)] }),
    [null, n(80, 5)])
})

test('light day: short sets below the heavy day, deload 2x5 @60%', () => {
  const l = (week) => weekSets({ focus: 'very', week, max: 100, day: 'light', routineWorking: [] })
  assert.deepEqual(l(1), [n(70, 5), n(70, 5), n(70, 5)])
  assert.deepEqual(l(2), [n(70, 5), n(70, 5), n(70, 5)])
  assert.deepEqual(l(3), [n(75, 4), n(75, 4), n(75, 4)])
  assert.deepEqual(l(4), [n(60, 5), n(60, 5)])
})

test('warm-up ramp: bar, then 40/60/75% of max, 85% before the triple; deadlift skips the bar', () => {
  assert.deepEqual(warmupSets({ lift: 'bench', week: 1, max: 100, day: 'heavy' }), [n(20, 8), n(40, 5), n(60, 3), n(75, 2)])
  assert.deepEqual(warmupSets({ lift: 'bench', week: 3, max: 100, day: 'heavy' }), [n(20, 8), n(40, 5), n(60, 3), n(75, 2), n(85, 1)])
  assert.deepEqual(warmupSets({ lift: 'bench', week: 4, max: 100, day: 'heavy' }), [n(20, 8), n(40, 5), n(60, 3)])
  assert.deepEqual(warmupSets({ lift: 'deadlift', week: 1, max: 200, day: 'heavy' }), [n(80, 5), n(120, 3), n(150, 2)])
  assert.deepEqual(warmupSets({ lift: 'squat', week: 1, max: 100, day: 'light' }), [n(20, 8), n(40, 5), n(60, 3)])
  // the bar is left out when it isn't lighter than the first working set (max 20 -> 80% = 15 kg)
  assert.deepEqual(warmupSets({ lift: 'bench', week: 1, max: 20, day: 'heavy' }), [n(7.5, 5), n(10, 3)])
  // a light max: steps at or under the bar are dropped, nothing reaches the first working set
  assert.deepEqual(warmupSets({ lift: 'bench', week: 1, max: 40, day: 'heavy' }), [n(20, 8), n(22.5, 3)]) // 75% = 30 = the top set, so it's dropped
})

test('weights never below 2.5', () => {
  assert.equal(weekSets({ focus: 'very', week: 1, max: 1, day: 'heavy', routineWorking: [] })[0].weight_kg, 2.5)
})

const blk = (o = {}) => ({
  lift: 'bench', templateId: 'T', focus: 'very', heavyRoutineId: 'R1', max: 100, maxStart: 100,
  week: 1, misses: 0, goalKg: null, goalDate: null, layout: [], enabled: true, ...o,
})

test('afterSession: light day changes nothing', () => {
  const b = blk()
  const r = afterSession(b, [n(10, 1)], 'light')
  assert.equal(r.outcome, 'none')
  assert.deepEqual(r.block, b)
})

test('afterSession: hit advances the week without mutating', () => {
  const b = blk()
  const r = afterSession(b, [n(80, 5), n(70, 8)], 'heavy')
  assert.equal(r.outcome, 'advance')
  assert.equal(r.block.week, 2)
  assert.equal(b.week, 1)
  assert.equal(afterSession(blk({ week: 2 }), [n(85, 6)], 'heavy').outcome, 'advance')
})

test('afterSession: first miss repeats, second miss resets from best set', () => {
  const miss = [n(80, 3), n(70, 8)]
  const r1 = afterSession(blk(), miss, 'heavy')
  assert.equal(r1.outcome, 'repeat')
  assert.equal(r1.block.week, 1)
  assert.equal(r1.block.misses, 1)
  const r2 = afterSession(r1.block, miss, 'heavy')
  assert.equal(r2.outcome, 'reset')
  assert.equal(r2.block.max, 88.67) // best of e1rm(80,3), e1rm(70,8)
  assert.equal(r2.block.maxStart, 88.67)
  assert.equal(r2.block.week, 1)
  assert.equal(r2.block.misses, 0)
})

test('afterSession: reset never raises max, and falls back to 90% with no sets', () => {
  const b = blk({ misses: 1 })
  assert.equal(afterSession(b, [n(100, 10)], 'heavy').block.max, 100)
  assert.equal(afterSession(b, [], 'heavy').block.max, 90)
})

test('afterSession: finished block adds the step per lift', () => {
  const r = afterSession(blk({ week: 4 }), [], 'heavy')
  assert.equal(r.outcome, 'new_block')
  assert.equal(r.block.max, 102.5)
  assert.equal(r.block.maxStart, 102.5)
  assert.equal(r.block.week, 1)
  assert.equal(r.block.misses, 0)
  const s = afterSession(blk({ lift: 'squat', week: 4, maxStart: 140, max: 140 }), [n(1, 1)], 'heavy')
  assert.equal(s.block.max, 145)
  assert.equal(afterSession(blk({ lift: 'deadlift', week: 4, maxStart: 180, max: 180 }), [], 'heavy').block.max, 185)
})

test('projection', () => {
  const goalDate = new Date(NOW + 20 * 7 * DAY).toISOString()
  assert.deepEqual(projection({ max: 100, goalKg: 110, goalDate, lift: 'bench', now: NOW }),
    { reached: false, blocksNeeded: 4, weeksNeeded: 16, weeksLeft: 20, onTrack: true })
  assert.equal(projection({ max: 100, goalKg: 120, goalDate, lift: 'bench', now: NOW }).onTrack, false)
  assert.deepEqual(projection({ max: 100, goalKg: 110, lift: 'squat', now: NOW }),
    { reached: false, blocksNeeded: 2, weeksNeeded: 8, weeksLeft: null, onTrack: null })
  assert.deepEqual(projection({ max: 110, goalKg: 110, lift: 'squat', now: NOW }),
    { reached: true, blocksNeeded: 0, weeksNeeded: 0, weeksLeft: null, onTrack: null })
  assert.deepEqual(projection({ max: 100, lift: 'squat', now: NOW }),
    { reached: false, blocksNeeded: null, weeksNeeded: null, weeksLeft: null, onTrack: null })
})

test('handBack scales weights by max ratio, keeps null weights and reps', () => {
  assert.deepEqual(handBack([n(90, 8), n(110, 3), n(null, 10)], 110, 100), [n(97.5, 8), n(120, 3), n(null, 10)])
  assert.deepEqual(handBack([n(100, 5)], 100, 100), [n(100, 5)])
})
