import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { sessionsFor } from '../supabase/functions/_shared/engine/common.mjs'
import {
  JUMP_KG, jumpFor, stallCount, planExercise, deloadSets, planRoutine, deloadSummary, rangeSummary, setupTargets, setupPlan, dropFor,
} from '../supabase/functions/_shared/engine/overload.mjs'

const fx = (n) => JSON.parse(readFileSync(new URL(`./fixtures/hevy/${n}.json`, import.meta.url), 'utf8'))
const workouts = fx('workouts')
const T = Object.fromEntries(fx('templates').map((t) => [t.id, t]))
const routines = Object.fromEntries(fx('routines').map((r) => [r.id, r]))
const W = Object.fromEntries(workouts.map((w) => [w.id, w]))
const plan = (routineId, workoutId, extra = {}) =>
  planRoutine({ routine: routines[routineId], workout: W[workoutId], workouts, templates: T, exerciseSettings: {}, openPromptTemplateIds: [], ...extra })

const set = (type, weight_kg, reps) => ({ type, weight_kg, reps })
const sess = (id, start, sets) => ({ workoutId: id, start, routineId: null, sets })
const rs = (index, type, weight_kg, reps, range) => ({ index, type, weight_kg, reps, rep_range: range === undefined ? { start: 6, end: 8 } : range })
const rex = (id, sets) => ({ index: 0, exercise_template_id: id, sets })

test('JUMP_KG and jumpFor', () => {
  assert.deepEqual(JUMP_KG, { barbell: 2.5, dumbbell: 2, machine: 2.5, plate: 2.5, kettlebell: 4 })
  assert.equal(jumpFor(T['T-BENCH'], null), 2.5)
  assert.equal(jumpFor(T['T-INCDB'], null), 2)
  assert.equal(jumpFor({ type: 'weight_reps', equipment: 'other', title: 'Curl (Dumbbell)' }, null), 2)
  assert.equal(jumpFor({ type: 'weight_reps', equipment: 'kettlebell', title: 'Swing' }, null), 4)
  assert.equal(jumpFor({ type: 'weight_reps', equipment: 'resistance_band', title: 'x' }, null), 0)
  assert.equal(jumpFor(T['T-ADIP'], null), -2.5)
  assert.equal(jumpFor(T['T-ADIP'], { jump_kg: 5 }), -5)
  assert.equal(jumpFor(T['T-ADIP'], { jump_kg: -1 }), -1)
  assert.equal(jumpFor(T['T-BENCH'], { jump_kg: 5 }), 5)
  assert.equal(jumpFor(T['T-BENCH'], { jump_kg: 0 }), 0)
  assert.equal(jumpFor(T['T-BENCH'], { jump_kg: null }), 2.5)
  assert.equal(jumpFor(T['T-PULLUP'], null), 0)
  assert.equal(jumpFor(T['T-PULLUP'], { jump_kg: 2 }), 0)
  assert.equal(jumpFor(T['T-PLANK'], null), 0)
})

test('stallCount', () => {
  const b = T['T-BENCH']
  const s = [
    sess('d', '2026-01-04T00:00:00Z', [set('normal', 80, 8)]),
    sess('c', '2026-01-03T00:00:00Z', [set('normal', 80, 8)]),
    sess('b', '2026-01-02T00:00:00Z', [set('normal', 80, 8)]),
    sess('a', '2026-01-01T00:00:00Z', [set('normal', 80, 8)]),
  ]
  assert.equal(stallCount(s, b, null), 3)
  assert.equal(stallCount(s, b, '2026-01-03T00:00:00Z'), 1) // only d is after the cutoff
  assert.equal(stallCount(s, b, '2026-02-01T00:00:00Z'), 0)
  assert.equal(stallCount([s[0]], b, null), 0) // needs a predecessor
  // progress breaks the run; weight add with fewer reps counts as progress
  const p = [sess('c', '2026-01-03T00:00:00Z', [set('normal', 82.5, 5)]), ...s.slice(1)]
  assert.equal(stallCount(p, b, null), 0)
  const q = [s[0], s[1], sess('b', '2026-01-02T00:00:00Z', [set('normal', 80, 9)]), s[3]]
  assert.equal(stallCount(q, b, null), 2)
})

test('rule 1: duplicate', () => {
  const sessions = [sess('w', '2026-01-02T00:00:00Z', [set('normal', 80, 8)])]
  const p = planExercise({ routineExercise: rex('T-BENCH', []), exerciseIndex: 2, template: T['T-BENCH'], sessions, workoutId: 'w', seenBefore: true })
  assert.equal(p.status, 'skip'); assert.equal(p.reason, 'duplicate'); assert.equal(p.exerciseIndex, 2)
})

test('rules 2-4: unsupported, not in workout, open prompt (in order)', () => {
  const sessions = [sess('w', '2026-01-02T00:00:00Z', [set('normal', 80, 8)])]
  const base = { exerciseIndex: 0, sessions, workoutId: 'w' }
  const re = rex('T-BENCH', [rs(1, 'normal', 80, 8)])
  assert.equal(planExercise({ ...base, routineExercise: re, template: T['T-PLANK'], openPrompt: true }).reason, 'unsupported_type')
  assert.equal(planExercise({ ...base, routineExercise: re, template: T['T-BENCH'], workoutId: 'other', openPrompt: true }).reason, 'not_in_workout')
  assert.equal(planExercise({ ...base, routineExercise: re, template: T['T-BENCH'], sessions: [], openPrompt: true }).reason, 'not_in_workout')
  assert.equal(planExercise({ ...base, routineExercise: re, template: T['T-BENCH'], openPrompt: true }).reason, 'open_prompt')
  // open_prompt wins over missing range (rule 4 before 5)
  assert.equal(planExercise({ ...base, routineExercise: rex('T-BENCH', [rs(1, 'normal', 80, 8, null)]), template: T['T-BENCH'], openPrompt: true }).reason, 'open_prompt')
})

test('rule 5: ranges', () => {
  const sessions = [sess('w', '2026-01-02T00:00:00Z', [set('normal', 80, 8)])]
  const run = (sets) => planExercise({ routineExercise: rex('T-BENCH', sets), exerciseIndex: 0, template: T['T-BENCH'], sessions, workoutId: 'w' })
  assert.equal(run([rs(0, 'normal', 80, 8, null)]).reason, 'no_range')
  assert.equal(run([rs(0, 'normal', 80, 8, { start: 6, end: null })]).reason, 'no_range')
  assert.equal(run([]).reason, 'no_range')
  assert.equal(run([rs(0, 'normal', 80, 8), rs(1, 'normal', 80, 8, null)]).reason, 'mixed_ranges')
  assert.equal(run([rs(0, 'normal', 80, 8), rs(1, 'normal', 80, 8, { start: 8, end: 12 })]).reason, 'mixed_ranges')
  // warm-up sets without range are ignored
  assert.equal(run([rs(0, 'warmup', 40, 10, null), rs(1, 'normal', 80, 8)]).status, 'add_weight')
})

test('rule 6: stall, with reset', () => {
  const squat = fx('routines').find((r) => r.id === 'r-legs').exercises[0]
  const sessions = sessionsFor(workouts, 'T-SQUAT')
  const args = { routineExercise: squat, exerciseIndex: 0, template: T['T-SQUAT'], sessions, workoutId: 'w-legs-4' }
  const p = planExercise(args)
  assert.equal(p.status, 'stall'); assert.equal(p.stall.count, 3)
  assert.deepEqual(p.targets, []); assert.equal(p.summary, null)
  const reset = planExercise({ ...args, stallResetAt: '2026-12-05T18:00:00Z' })
  assert.notEqual(reset.status, 'stall')
  // jump 0 -> deload null
  const zero = planExercise({ ...args, override: { jump_kg: 0 } })
  assert.equal(zero.status, 'stall'); assert.equal(zero.stall.deload, null)
})

test('rule 7: no_weight for weighted with unknown base', () => {
  const sessions = [sess('w', '2026-01-02T00:00:00Z', [{ type: 'normal', weight_kg: null, reps: 8 }])]
  const p = planExercise({ routineExercise: rex('T-BENCH', [rs(1, 'normal', null, 8)]), exerciseIndex: 0, template: T['T-BENCH'], sessions, workoutId: 'w' })
  assert.equal(p.reason, 'no_weight')
  // base falls back to the performed weight when the routine has none
  const sessions2 = [sess('w', '2026-01-02T00:00:00Z', [set('normal', 60, 8)])]
  const q = planExercise({ routineExercise: rex('T-BENCH', [rs(1, 'normal', null, 8)]), exerciseIndex: 0, template: T['T-BENCH'], sessions: sessions2, workoutId: 'w' })
  assert.equal(q.status, 'add_weight'); assert.equal(q.targets[0].weight_kg, 62.5)
})

test('rule 8: all at top needs weight >= base; reps-only at_top; jump 0', () => {
  const run = (re, tpl, sets, extra = {}) => planExercise({ routineExercise: re, exerciseIndex: 0, template: tpl, sessions: [sess('w', '2026-01-02T00:00:00Z', sets)], workoutId: 'w', ...extra })
  const re = rex('T-BENCH', [rs(0, 'normal', 80, 8), rs(1, 'normal', 80, 8)])
  // lifted lighter than the routine says: not at top
  assert.equal(run(re, T['T-BENCH'], [set('normal', 77.5, 8), set('normal', 77.5, 8)]).status, 'progress')
  // heavier is fine
  assert.equal(run(re, T['T-BENCH'], [set('normal', 80, 8), set('normal', 82.5, 9)]).status, 'add_weight')
  // jump 0 -> at_top
  const z = run(re, T['T-BENCH'], [set('normal', 80, 8), set('normal', 80, 8)], { override: { jump_kg: 0 } })
  assert.equal(z.status, 'at_top'); assert.deepEqual(z.targets, []); assert.equal(z.summary, null)
  // reps-only at top
  const pre = rex('T-PULLUP', [rs(0, 'normal', null, 8, { start: 6, end: 10 })])
  assert.equal(run(pre, T['T-PULLUP'], [set('normal', null, 10)]).status, 'at_top')
  // assisted: lower weight than base is still at top
  const are = rex('T-ADIP', [rs(0, 'normal', 20, 8, { start: 8, end: 12 })])
  assert.equal(run(are, T['T-ADIP'], [set('normal', 15, 12)]).status, 'add_weight')
  assert.equal(run(are, T['T-ADIP'], [set('normal', 25, 12)]).status, 'progress')
  // per-set base weights
  const mre = rex('T-BENCH', [rs(0, 'normal', 80, 8), rs(1, 'normal', 70, 8)])
  const m = run(mre, T['T-BENCH'], [set('normal', 80, 8), set('normal', 70, 8)])
  assert.deepEqual(m.targets.map((t) => t.weight_kg), [82.5, 72.5])
})

test('rule 9: progress clamps and lifts the lowest set (first on tie); a set below the range builds up from what was done', () => {
  const run = (sets, range = { start: 6, end: 8 }) => planExercise({
    routineExercise: rex('T-BENCH', sets.map((_, i) => rs(i, 'normal', 80, 8, range))),
    exerciseIndex: 0, template: T['T-BENCH'], sessions: [sess('w', '2026-01-02T00:00:00Z', sets)], workoutId: 'w',
  })
  assert.deepEqual(run([set('normal', 80, 7), set('normal', 80, 7), set('normal', 80, 8)]).targets.map((t) => t.reps), [8, 7, 8])
  assert.deepEqual(run([set('normal', 80, 4), set('normal', 80, 8), set('normal', 80, 8)]).targets.map((t) => t.reps), [5, 8, 8]) // 2 short: one more rep, not up to start
  assert.deepEqual(run([set('normal', 80, 4), set('normal', 80, 4), set('normal', 80, 8)]).targets.map((t) => t.reps), [5, 5, 8])
  // missing P[i] counts as reps 0 -> lowest
  const p = planExercise({
    routineExercise: rex('T-BENCH', [rs(0, 'normal', 80, 8), rs(1, 'normal', 80, 8)]),
    exerciseIndex: 0, template: T['T-BENCH'], sessions: [sess('w', '2026-01-02T00:00:00Z', [set('normal', 80, 8)])], workoutId: 'w',
  })
  assert.deepEqual(p.targets.map((t) => t.reps), [8, 6]) // 0 -> clamp 6, then +1 clamped to 6
})

test('a set far below the range drops to a weight where the bottom of the range is in reach', () => {
  const run = (sets, jump) => planExercise({
    routineExercise: rex('T-BENCH', sets.map((s, i) => rs(i, 'normal', s.weight_kg, 8, { start: 5, end: 8 }))),
    exerciseIndex: 0, template: T['T-BENCH'], sessions: [sess('w', '2026-01-02T00:00:00Z', sets)], workoutId: 'w', override: jump ? { jump_kg: jump } : null,
  })
  // 110 x 3 is 2 short of 5: same weight, one more rep; nothing else moves
  const close = run([set('normal', 90, 8), set('normal', 100, 8), set('normal', 110, 3)])
  assert.deepEqual(close.targets.map((t) => [t.weight_kg, t.reps]), [[90, 8], [100, 8], [110, 4]])
  // 110 x 2: Epley 1RM 117.3 -> 100.6 for 5 -> down to the 2.5 step: 100 x 5
  const far = run([set('normal', 90, 8), set('normal', 100, 8), set('normal', 110, 2)])
  assert.deepEqual(far.targets.map((t) => [t.weight_kg, t.reps]), [[90, 8], [100, 8], [100, 5]])
  assert.match(far.summary, /set 3 110 → 100 kg$/)
  assert.equal(dropFor(110, 2, 5, 2.5), 100)
  assert.equal(dropFor(20, 4, 5, 2.5), 17.5)
  assert.equal(dropFor(2.5, 2, 5, 2.5), null) // no lighter step above zero
})

test('deloadSets', () => {
  const squat = fx('routines').find((r) => r.id === 'r-legs').exercises[0]
  assert.deepEqual(deloadSets(squat, T['T-SQUAT'], null), [0, 1, 2].map((i) => ({ setIndex: i, weight_kg: 90, reps: 3 })))
  assert.equal(deloadSets(squat, T['T-SQUAT'], { jump_kg: 0 }), null)
  // 62.5 * .9 = 56.25 -> down to 55
  assert.equal(deloadSets(rex('T-SQUAT', [rs(0, 'normal', 62.5, 5, { start: 3, end: 5 })]), T['T-SQUAT'], null)[0].weight_kg, 55)
  // assisted: 20 * 1.1 = 22 -> up to 22.5
  assert.equal(deloadSets(rex('T-ADIP', [rs(0, 'normal', 20, 8, { start: 8, end: 12 })]), T['T-ADIP'], null)[0].weight_kg, 22.5)
  assert.equal(deloadSets(rex('T-PULLUP', [rs(0, 'normal', null, 8)]), T['T-PULLUP'], null), null)
})

test('deloadSets falls back to performed weights by position when routine weight is null', () => {
  const r = rex('T-SQUAT', [rs(0, 'normal', null, 5, { start: 3, end: 5 }), rs(1, 'normal', 100, 5, { start: 3, end: 5 })])
  const perf = [set('normal', 100, 5), set('normal', 110, 5)]
  assert.deepEqual(deloadSets(r, T['T-SQUAT'], null, perf).map((d) => d.weight_kg), [90, 90]) // 100*.9, routine 100*.9
  assert.equal(deloadSets(r, T['T-SQUAT'], null)[0].weight_kg, null) // 3-arg call unchanged
})

test('stall with null routine weight deloads from the performed weight', () => {
  const sessions = [
    sess('w4', '2026-01-04T00:00:00Z', [set('normal', 100, 3)]),
    sess('w3', '2026-01-03T00:00:00Z', [set('normal', 100, 3)]),
    sess('w2', '2026-01-02T00:00:00Z', [set('normal', 100, 3)]),
    sess('w1', '2026-01-01T00:00:00Z', [set('normal', 100, 3)]),
  ]
  const p = planExercise({
    routineExercise: rex('T-SQUAT', [rs(0, 'normal', null, 3, { start: 3, end: 5 })]),
    exerciseIndex: 0, template: T['T-SQUAT'], sessions, workoutId: 'w4',
  })
  assert.equal(p.status, 'stall')
  assert.deepEqual(p.stall.deload, [{ setIndex: 0, weight_kg: 90, reps: 3 }])
})

test('summaries', () => {
  const squat = fx('routines').find((r) => r.id === 'r-legs').exercises[0]
  const targets = deloadSets(squat, T['T-SQUAT'], null)
  assert.equal(deloadSummary(squat, T['T-SQUAT'], targets), 'Squat (Barbell) deload 100 → 90 kg, reps back to 3')
})

// ---- fixture "Expected Plan" table ----
const pick = (rp, i) => rp.plans[i]

test('fixture w-push-2: Bench progress 8,8,8 at 80', () => {
  const p = pick(plan('r-push', 'w-push-2'), 0)
  assert.equal(p.status, 'progress')
  assert.deepEqual(p.targets, [1, 2, 3].map((i) => ({ setIndex: i, weight_kg: 80, reps: 8 })))
  assert.equal(p.summary, 'Bench Press (Barbell) 80 kg: 8, 8, 8 → 8, 8, 8 reps')
})

test('fixture w-push-3', () => {
  const rp = plan('r-push', 'w-push-3')
  assert.equal(rp.routineId, 'r-push'); assert.equal(rp.workoutId, 'w-push-3'); assert.equal(rp.plans.length, 4)
  const [bench, inc, dip, plank] = rp.plans
  assert.equal(bench.status, 'add_weight')
  assert.deepEqual(bench.targets, [1, 2, 3].map((i) => ({ setIndex: i, weight_kg: 82.5, reps: 6 })))
  assert.equal(bench.summary, 'Bench Press (Barbell) 80 → 82.5 kg, you hit 3×8')
  assert.equal(inc.status, 'skip'); assert.equal(inc.reason, 'no_range')
  assert.equal(dip.status, 'add_weight')
  assert.deepEqual(dip.targets.map((t) => [t.weight_kg, t.reps]), [[17.5, 8], [17.5, 8], [17.5, 8]])
  assert.equal(dip.summary, 'Assisted Dip (Machine) 20 → 17.5 kg, you hit 3×12')
  assert.equal(plank.status, 'skip'); assert.equal(plank.reason, 'unsupported_type')
})

test('fixture w-legs-4', () => {
  const [squat, curl, pull, lat] = plan('r-legs', 'w-legs-4').plans
  assert.equal(squat.status, 'stall'); assert.equal(squat.stall.count, 3)
  assert.deepEqual(squat.stall.deload, [0, 1, 2].map((i) => ({ setIndex: i, weight_kg: 90, reps: 3 })))
  assert.equal(curl.status, 'add_weight')
  assert.deepEqual(curl.targets.map((t) => [t.weight_kg, t.reps]), [[26, 10], [26, 10], [26, 10]])
  assert.equal(curl.summary, 'Bicep Curl (Dumbbell) 12 → 13 kg/hand, you hit 3×12')
  assert.equal(pull.status, 'progress')
  assert.deepEqual(pull.targets.map((t) => t.reps), [10, 10, 10])
  assert.equal(pull.summary, 'Pull Up: 8, 8, 8 → 10, 10, 10 reps')
  assert.equal(lat.status, 'skip'); assert.equal(lat.reason, 'not_in_workout')
})

test('fixture w-adhoc-1 has no routine; engine ignores later workouts', () => {
  // planning push as-of w-push-2 must not see w-push-3
  const rp = plan('r-push', 'w-push-2')
  assert.equal(rp.plans[0].status, 'progress')
  assert.equal(W['w-adhoc-1'].routine_id, null)
  // entry point: the caller resolves the routine from routine_id; none matches, so planRoutine is never called
  assert.equal(routines[W['w-adhoc-1'].routine_id], undefined)
  assert.ok(!Object.values(routines).some((r) => r.id === W['w-adhoc-1'].routine_id))
})

test('settings: open prompt and per-exercise override flow through planRoutine', () => {
  const a = plan('r-push', 'w-push-3', { openPromptTemplateIds: ['T-BENCH'] })
  assert.equal(a.plans[0].reason, 'open_prompt')
  const b = plan('r-push', 'w-push-3', { exerciseSettings: { 'T-BENCH': { jump_kg: 5, stall_reset_at: null } } })
  assert.equal(b.plans[0].targets[0].weight_kg, 85)
  const c = plan('r-push', 'w-push-3', { exerciseSettings: { 'T-BENCH': { jump_kg: 0 } } })
  assert.equal(c.plans[0].status, 'at_top')
  const d = plan('r-legs', 'w-legs-4', { exerciseSettings: { 'T-SQUAT': { jump_kg: null, stall_reset_at: '2026-12-09T00:00:00Z' } } })
  assert.notEqual(d.plans[0].status, 'stall')
})

test('duplicate template in a routine', () => {
  const r = routines['r-push']
  const dup = { ...r, exercises: [r.exercises[0], { ...r.exercises[0], index: 1 }] }
  const rp = planRoutine({ routine: dup, workout: W['w-push-3'], workouts, templates: T, exerciseSettings: {}, openPromptTemplateIds: [] })
  assert.equal(rp.plans[0].status, 'add_weight')
  assert.equal(rp.plans[1].reason, 'duplicate')
})

// ---- setupTargets / setupPlan / rangeSummary ----
const sx = (type, w, reps) => set(type, w, reps)
const bench = (sets) => rex('T-BENCH', sets)
const setup = (re, sessions, template = T['T-BENCH']) => setupTargets({ routineExercise: re, exerciseIndex: 0, template, sessions, override: null })

test('setupTargets: progress uses the engine targets', () => {
  const re = bench([rs(0, 'normal', 80, 6, { start: 6, end: 8 }), rs(1, 'normal', 80, 6, { start: 6, end: 8 })])
  const t = setup(re, [sess('a', '2026-01-02T00:00:00Z', [sx('normal', 80, 7), sx('normal', 80, 6)])])
  assert.deepEqual(t, [{ setIndex: 0, weight_kg: 80, reps: 7 }, { setIndex: 1, weight_kg: 80, reps: 7 }])
})

test('setupTargets: add_weight at top of range', () => {
  const re = bench([rs(0, 'normal', 80, 6)])
  const t = setup(re, [sess('a', '2026-01-02T00:00:00Z', [sx('normal', 80, 8)])])
  assert.deepEqual(t, [{ setIndex: 0, weight_kg: 82.5, reps: 6 }])
})

test('setupTargets: plans from the weight lifted, not a target already raised from that session', () => {
  // Last session 25×12 hit the top of 8–12, so the routine was already raised to 27.5×8. Re-planning must not read
  // 27.5 as the weight that session was meant for (that turned it into 27.5×12).
  const r = { start: 8, end: 12 }
  const re = bench([rs(0, 'normal', 27.5, 8, r), rs(1, 'normal', 27.5, 8, r)])
  const t = setup(re, [sess('a', '2026-01-02T00:00:00Z', [sx('normal', 25, 12), sx('normal', 25, 12)])])
  assert.deepEqual(t, [{ setIndex: 0, weight_kg: 27.5, reps: 8 }, { setIndex: 1, weight_kg: 27.5, reps: 8 }])
})

test('setupTargets: a routine weight of 0 takes the weight lifted', () => {
  const r = { start: 5, end: 8 }
  const re = bench([rs(0, 'normal', 0, 8, r), rs(1, 'normal', 0, 8, r)])
  const t = setup(re, [sess('a', '2026-01-02T00:00:00Z', [sx('normal', 90, 8), sx('normal', 100, 5)])])
  assert.deepEqual(t, [{ setIndex: 0, weight_kg: 90, reps: 8 }, { setIndex: 1, weight_kg: 100, reps: 6 }])
})

test('setupTargets: stall falls back to last reps clamped into range, weight unchanged', () => {
  const re = bench([rs(0, 'normal', 80, 6, { start: 10, end: 14 }), rs(1, 'normal', 80, 6, { start: 10, end: 14 })])
  const same = (id, d) => sess(id, d, [sx('normal', 80, 6), sx('normal', 80, 16)])
  const t = setup(re, [same('d', '2026-01-04T00:00:00Z'), same('c', '2026-01-03T00:00:00Z'), same('b', '2026-01-02T00:00:00Z'), same('a', '2026-01-01T00:00:00Z')])
  assert.deepEqual(t, [{ setIndex: 0, weight_kg: 80, reps: 10 }, { setIndex: 1, weight_kg: 80, reps: 14 }])
})

test('setupTargets: no history -> range start, unsupported -> []', () => {
  const re = bench([rs(0, 'normal', 80, 6, { start: 10, end: 14 }), rs(1, 'warmup', 40, 5, null)])
  assert.deepEqual(setup(re, []), [{ setIndex: 0, weight_kg: 80, reps: 10 }])
  assert.deepEqual(setup(rex('T-PLANK', [rs(0, 'normal', null, 30)]), [], T['T-PLANK']), [])
})

test('setupPlan: skips duplicates, no-range and filtered ids', () => {
  const routine = { id: 'r', exercises: [
    { index: 0, ...bench([rs(0, 'normal', 80, 6)]) },
    { index: 1, ...bench([rs(0, 'normal', 80, 6)]) },
    { index: 2, ...rex('T-INCDB', [rs(0, 'normal', 20, 6, null)]) },
  ] }
  const p = setupPlan({ routine, workouts: [], templates: T, exerciseSettings: {} })
  assert.deepEqual(p.map((x) => [x.exerciseIndex, x.templateId]), [[0, 'T-BENCH']])
  assert.deepEqual(setupPlan({ routine, workouts: [], templates: T, templateIds: ['T-INCDB'] }), [])
})

test('setupPlan: stall is reported for a stalled exercise, null otherwise', () => {
  const re = bench([rs(0, 'normal', 80, 6, { start: 10, end: 14 })])
  const routine = { id: 'r', exercises: [{ index: 0, ...re }] }
  const w = (id, d) => ({ id, routine_id: 'r', start_time: d, exercises: [{ exercise_template_id: 'T-BENCH', sets: [sx('normal', 80, 10)] }] })
  const stalled = setupPlan({ routine, workouts: [w('d', '2026-01-04T00:00:00Z'), w('c', '2026-01-03T00:00:00Z'), w('b', '2026-01-02T00:00:00Z'), w('a', '2026-01-01T00:00:00Z')], templates: T, exerciseSettings: {} })
  assert.ok(stalled[0].stall && stalled[0].stall.count >= 3)
  assert.equal(setupPlan({ routine, workouts: [], templates: T, exerciseSettings: {} })[0].stall, null)
})

test('setupPlan and planRoutine read only the routine\'s own sessions', () => {
  const range = { start: 5, end: 8 }
  const routine = { id: 'A', exercises: [{ index: 0, ...bench([rs(0, 'normal', 90, 8, range), rs(1, 'normal', 110, 8, range)]) }] }
  const w = (id, rid, d, sets) => ({ id, routine_id: rid, start_time: d, exercises: [{ exercise_template_id: 'T-BENCH', sets }] })
  const a = w('a', 'A', '2026-01-01T00:00:00Z', [sx('normal', 90, 8), sx('normal', 110, 3)])
  const b = w('b', 'B', '2026-01-03T00:00:00Z', [sx('normal', 90, 8), sx('normal', 85, 8)]) // newer, from another routine
  assert.deepEqual(setupPlan({ routine, workouts: [a, b], templates: T, exerciseSettings: {} })[0].targets.map((t) => [t.weight_kg, t.reps]), [[90, 8], [110, 4]])
  const plan = planRoutine({ routine, workout: a, workouts: [a, b], templates: T, exerciseSettings: {} }).plans[0]
  assert.deepEqual(plan.targets.map((t) => [t.weight_kg, t.reps]), [[90, 8], [110, 4]])
})

test('rangeSummary: reps list, weight only when it changes', () => {
  const re = bench([rs(0, 'normal', 80, 6), rs(1, 'normal', 80, 6)])
  const same = [{ setIndex: 0, weight_kg: 80, reps: 7 }, { setIndex: 1, weight_kg: 80, reps: 6 }]
  assert.equal(rangeSummary(T['T-BENCH'], { start: 6, end: 8 }, same, re), `${T['T-BENCH'].title} 6–8, targets 7, 6`)
  const up = same.map((t) => ({ ...t, weight_kg: 82.5 }))
  assert.equal(rangeSummary(T['T-BENCH'], { start: 6, end: 8 }, up, re), `${T['T-BENCH'].title} 6–8, targets 7, 6 @ 82.5 kg`)
})
