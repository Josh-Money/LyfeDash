import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import {
  DEFAULT_RANGE, needsRange, inferRange, setupCard, newExercises, rangesInHevy, withRanges,
} from '../supabase/functions/_shared/engine/ranges.mjs'

const load = (f) => JSON.parse(readFileSync(new URL(`./fixtures/hevy/${f}`, import.meta.url), 'utf8'))
const templates = Object.fromEntries(load('templates.json').map((t) => [t.id, t]))
const routines = Object.fromEntries(load('routines.json').map((r) => [r.id, r]))
const workouts = load('workouts.json')
const upTo = (id) => {
  const cut = Date.parse(workouts.find((w) => w.id === id).start_time)
  return workouts.filter((w) => Date.parse(w.start_time) <= cut)
}

// Synthetic workouts: one exercise, one working set per entry of `reps`, newest = last arg index 0.
const mk = (repsBySession) =>
  repsBySession.map((reps, i) => ({
    id: `w${i}`,
    start_time: new Date(Date.UTC(2026, 0, 30 - i)).toISOString(),
    exercises: [{ exercise_template_id: 'T', sets: reps.map((r) => ({ type: 'normal', reps: r, weight_kg: 10 })) }],
  }))

test('DEFAULT_RANGE is 8-12', () => assert.deepEqual(DEFAULT_RANGE, { start: 8, end: 12 }))

test('inferRange: odd count median', () => {
  // session maxes 10, 12, 8 -> median 10
  assert.deepEqual(inferRange('T', mk([[10, 9], [12], [8]])), { start: 8, end: 12, basis: 'history' })
})

test('inferRange: even count median rounds with Math.round', () => {
  // maxes 9, 10 -> 9.5 -> 10
  assert.deepEqual(inferRange('T', mk([[9], [10]])), { start: 8, end: 12, basis: 'history' })
})

test('inferRange: only the last 6 sessions count', () => {
  const ws = mk([[10], [10], [10], [10], [10], [10], [30], [30], [30]])
  assert.deepEqual(inferRange('T', ws), { start: 8, end: 12, basis: 'history' })
})

test('inferRange: start floors at 1', () => {
  assert.deepEqual(inferRange('T', mk([[2]])), { start: 1, end: 4, basis: 'history' })
})

test('inferRange: no sessions gives default basis', () => {
  assert.deepEqual(inferRange('T', []), { start: 8, end: 12, basis: 'default' })
  assert.deepEqual(inferRange('NOPE', mk([[10]])), { start: 8, end: 12, basis: 'default' })
})

test('needsRange: full uniform range is false, missing is true, mixed is true', () => {
  const t = { type: 'weight_reps' }
  const set = (type, rr) => ({ index: 0, type, rep_range: rr })
  const r = (a, b) => ({ start: a, end: b })
  assert.equal(needsRange({ sets: [set('normal', r(6, 8)), set('normal', r(6, 8))] }, t), false)
  assert.equal(needsRange({ sets: [set('warmup', null), set('normal', r(6, 8))] }, t), false)
  assert.equal(needsRange({ sets: [set('normal', null)] }, t), true)
  assert.equal(needsRange({ sets: [set('normal', r(6, 8)), set('normal', null)] }, t), true)
  assert.equal(needsRange({ sets: [set('normal', r(6, 8)), set('failure', r(8, 10))] }, t), true)
  assert.equal(needsRange({ sets: [set('normal', { start: 6, end: null })] }, t), true)
})

test('needsRange: unsupported template is false', () => {
  assert.equal(needsRange({ sets: [{ type: 'normal', rep_range: null }] }, templates['T-PLANK']), false)
})

test('setupCard: Incline DB row is history 8-12 after w-push-3', () => {
  const card = setupCard(routines['r-push'], upTo('w-push-3'), templates)
  assert.equal(card.routineId, 'r-push')
  assert.equal(card.title, routines['r-push'].title)
  assert.equal(card.rows.length, 1)
  const row = card.rows[0]
  assert.equal(row.templateId, 'T-INCDB')
  assert.equal(row.exerciseIndex, 1)
  assert.equal(row.title, 'Incline Bench Press (Dumbbell)')
  assert.deepEqual([row.start, row.end, row.basis], [8, 12, 'history'])
})

test('newExercises: Lateral Raise is new to legs; inferRange defaults', () => {
  const legs = routines['r-legs']
  const seen = ['T-SQUAT', 'T-CURLDB', 'T-PULLUP']
  assert.deepEqual(newExercises(legs, seen, templates), ['T-LATRAISE'])
  assert.deepEqual(newExercises(legs, [...seen, 'T-LATRAISE'], templates), [])
  assert.deepEqual(inferRange('T-LATRAISE', upTo('w-legs-4')), { start: 8, end: 12, basis: 'default' })
})

const R = (sets) => ({ id: 'r', exercises: [{ index: 0, exercise_template_id: 'A', sets }, { index: 1, exercise_template_id: 'B', sets: [{ index: 0, type: 'normal', rep_range: { start: 5, end: 8 } }, { index: 1, type: 'normal', rep_range: null }] }] })
const rr = (a, b) => ({ start: a, end: b })

test('rangesInHevy: only exercises whose working sets share one full range', () => {
  const r = R([{ index: 0, type: 'warmup', rep_range: null }, { index: 1, type: 'normal', rep_range: rr(6, 8) }, { index: 2, type: 'failure', rep_range: rr(6, 8) }])
  assert.deepEqual(rangesInHevy(r), { A: rr(6, 8) }) // B is partial -> excluded
  r.exercises[0].sets[2].rep_range = rr(6, 9)
  assert.deepEqual(rangesInHevy(r), {}) // mixed -> excluded
})

test('withRanges: Hevy wins over stored, warmups untouched, input not mutated', () => {
  const r = R([{ index: 0, type: 'warmup', rep_range: null }, { index: 1, type: 'normal', rep_range: rr(6, 8) }, { index: 2, type: 'normal', rep_range: rr(6, 8) }])
  const snap = JSON.stringify(r)
  const out = withRanges(r, { A: rr(1, 2), B: rr(10, 14) })
  assert.equal(JSON.stringify(r), snap)
  assert.equal(out.exercises[0].sets[0].rep_range, null)
  assert.deepEqual(out.exercises[0].sets[1].rep_range, rr(6, 8))
  assert.ok(out.exercises[1].sets.every((s) => s.rep_range.start === 10 && s.rep_range.end === 14))
  assert.notEqual(out.exercises[0], r.exercises[0])
})
