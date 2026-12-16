import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import {
  WORKING_TYPES, workingSets, isDumbbell, isAssisted, isWeighted, isRepsOnly, isSupported,
  top, repsAtTop, progressed, sessionsFor, GROUP_OF, round2, fmtKg,
} from '../supabase/functions/_shared/engine/common.mjs'

const fx = (n) => JSON.parse(readFileSync(new URL(`./fixtures/hevy/${n}.json`, import.meta.url), 'utf8'))
const workouts = fx('workouts')
const T = Object.fromEntries(fx('templates').map((t) => [t.id, t]))
const set = (type, weight_kg, reps) => ({ type, weight_kg, reps })

test('WORKING_TYPES and workingSets', () => {
  assert.deepEqual(WORKING_TYPES, ['normal', 'failure'])
  const sets = [set('warmup', 20, 10), set('normal', 50, 5), set('dropset', 30, 8), set('failure', 50, 3), set('normal', 50, 0), set('normal', 50, null)]
  assert.deepEqual(workingSets(sets), [sets[1], sets[3]])
})

test('template predicates', () => {
  assert.equal(isDumbbell(T['T-INCDB']), true)
  assert.equal(isDumbbell({ equipment: 'none', title: 'Curl (Dumbbell)' }), true)
  assert.equal(isDumbbell(T['T-BENCH']), false)
  assert.equal(isAssisted(T['T-ADIP']), true)
  assert.equal(isAssisted(T['T-BENCH']), false)
  assert.equal(isWeighted(T['T-BENCH']), true)
  assert.equal(isWeighted(T['T-ADIP']), true)
  assert.equal(isWeighted(T['T-PULLUP']), false)
  assert.equal(isRepsOnly(T['T-PULLUP']), true)
  assert.equal(isRepsOnly({ type: 'reps_only' }), true)
  assert.equal(isSupported(T['T-PLANK']), false)
  assert.equal(isSupported(T['T-PULLUP']), true)
  assert.equal(isSupported(T['T-BENCH']), true)
})

test('top and repsAtTop', () => {
  const sets = [set('warmup', 100, 5), set('normal', 80, 8), set('normal', 82.5, 5), set('normal', 82.5, 4)]
  assert.equal(top(sets, T['T-BENCH']), 82.5)
  assert.equal(repsAtTop(sets, T['T-BENCH']), 9)
  const as = [set('normal', 20, 8), set('normal', 15, 6), set('normal', 15, 5)]
  assert.equal(top(as, T['T-ADIP']), 15)
  assert.equal(repsAtTop(as, T['T-ADIP']), 11)
  assert.equal(top([set('normal', null, 8)], T['T-PULLUP']), 0)
  assert.equal(top([set('warmup', 5, 5)], T['T-BENCH']), null)
  assert.equal(repsAtTop([], T['T-BENCH']), 0)
})

test('progressed: weighted', () => {
  const b = T['T-BENCH']
  const prev = [set('normal', 80, 8), set('normal', 80, 8)]
  assert.equal(progressed(prev, [set('normal', 82.5, 5)], b), true) // heavier, fewer reps
  assert.equal(progressed(prev, [set('normal', 80, 8), set('normal', 80, 9)], b), true)
  assert.equal(progressed(prev, [set('normal', 80, 8), set('normal', 80, 8)], b), false)
  assert.equal(progressed(prev, [set('normal', 77.5, 12)], b), false)
  assert.equal(progressed(prev, [set('warmup', 90, 5)], b), false)
  assert.equal(progressed([], prev, b), false)
})

test('progressed: assisted lower is better', () => {
  const a = T['T-ADIP']
  const prev = [set('normal', 20, 8)]
  assert.equal(progressed(prev, [set('normal', 17.5, 6)], a), true)
  assert.equal(progressed(prev, [set('normal', 22.5, 12)], a), false)
  assert.equal(progressed(prev, [set('normal', 20, 9)], a), true)
})

test('progressed: reps-only and unsupported', () => {
  const p = T['T-PULLUP']
  assert.equal(progressed([set('normal', null, 8), set('normal', null, 8)], [set('normal', null, 8), set('normal', null, 9)], p), true)
  assert.equal(progressed([set('normal', null, 8)], [set('normal', null, 8)], p), false)
  assert.equal(progressed([set('normal', null, 8)], [set('normal', null, 7)], p), false)
  assert.equal(progressed([set('normal', null, 8)], [set('normal', null, 20)], T['T-PLANK']), false)
})

test('sessionsFor: newest first, joins duplicate exercise', () => {
  const s = sessionsFor(workouts, 'T-BENCH')
  assert.deepEqual(s.map((x) => x.workoutId), ['w-adhoc-1', 'w-push-3', 'w-push-2', 'w-push-1'])
  assert.equal(s[0].routineId, null)
  assert.equal(s[1].routineId, 'r-push')
  assert.equal(s[1].start, '2026-12-07T17:00:00Z')
  assert.equal(s[1].sets.length, 4)
  const dup = [{ id: 'x', start_time: '2026-01-01T00:00:00Z', routine_id: null, exercises: [
    { exercise_template_id: 'A', sets: [{ type: 'normal', reps: 1 }] },
    { exercise_template_id: 'B', sets: [{ type: 'normal', reps: 9 }] },
    { exercise_template_id: 'A', sets: [{ type: 'normal', reps: 2 }] }] }]
  assert.deepEqual(sessionsFor(dup, 'A')[0].sets.map((x) => x.reps), [1, 2])
  assert.deepEqual(sessionsFor(dup, 'Z'), [])
})

test('GROUP_OF', () => {
  assert.equal(GROUP_OF.chest, 'chest')
  for (const m of ['lats', 'upper_back', 'lower_back', 'traps']) assert.equal(GROUP_OF[m], 'back')
  assert.equal(GROUP_OF.shoulders, 'shoulders')
  for (const m of ['biceps', 'triceps', 'forearms']) assert.equal(GROUP_OF[m], 'arms')
  for (const m of ['quadriceps', 'hamstrings', 'glutes', 'calves', 'adductors', 'abductors']) assert.equal(GROUP_OF[m], 'legs')
  assert.equal(GROUP_OF.abdominals, 'core')
  for (const m of ['neck', 'cardio', 'full_body', 'other']) assert.equal(GROUP_OF[m], undefined)
})

test('round2 and fmtKg', () => {
  assert.equal(round2(82.504), 82.5)
  assert.equal(round2(1.005 + 0.0001), 1.01)
  assert.equal(fmtKg(80), '80')
  assert.equal(fmtKg(82.5), '82.5')
  assert.equal(fmtKg(12.50), '12.5')
  assert.equal(fmtKg(0.1 + 0.2), '0.3')
})
