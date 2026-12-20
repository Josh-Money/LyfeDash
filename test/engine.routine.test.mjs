import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { planRoutine } from '../supabase/functions/_shared/engine/overload.mjs'
import {
  toPutBody, changesFromPlan, changesFromTargets, applyChanges, changesFromSets,
} from '../supabase/functions/_shared/engine/routine.mjs'

const routines = JSON.parse(readFileSync(new URL('./fixtures/hevy/routines.json', import.meta.url), 'utf8'))
const fresh = (id) => JSON.parse(JSON.stringify(routines.find((r) => r.id === id)))
const SET_KEYS = ['type', 'weight_kg', 'reps', 'distance_meters', 'duration_seconds', 'custom_metric'].sort()

test('toPutBody on every fixture routine', () => {
  for (const r of routines) {
    const { routine } = toPutBody(r)
    assert.equal(routine.title, r.title)
    assert.equal(routine.folder_id, r.folder_id)
    assert.ok(!('notes' in routine), 'GET has no notes key, so none sent')
    for (const k of ['index', 'id', 'created_at', 'updated_at']) assert.ok(!(k in routine))
    assert.equal(routine.exercises.length, r.exercises.length)
    r.exercises.forEach((e, i) => {
      const o = routine.exercises[i]
      assert.equal(o.exercise_template_id, e.exercise_template_id)
      assert.equal(o.superset_id, e.superset_id)
      assert.equal(o.rest_seconds, e.rest_seconds)
      for (const k of ['index', 'id', 'title']) assert.ok(!(k in o))
      assert.equal(o.sets.length, e.sets.length)
      o.sets.forEach((s, j) => {
        // Hevy rejects rep_range: null, so the key is present only when the set has a range
        assert.deepEqual(Object.keys(s).filter((k) => k !== 'rep_range').sort(), SET_KEYS)
        assert.equal('rep_range' in s, !!e.sets[j].rep_range)
        assert.equal(s.type, e.sets[j].type)
        assert.equal(s.weight_kg, e.sets[j].weight_kg ?? null)
      })
    })
  }
})

test('toPutBody: missing keys become null (no range: no key), order kept, routine notes copied only if present', () => {
  const get = {
    title: 'T', folder_id: 5, notes: 'routine note',
    exercises: [
      { exercise_template_id: 'B', sets: [{ type: 'normal' }, { type: 'warmup', weight_kg: 1 }] },
      { exercise_template_id: 'A', sets: [] },
    ],
  }
  const { routine } = toPutBody(get)
  assert.equal(routine.notes, 'routine note')
  assert.deepEqual(routine.exercises.map((e) => e.exercise_template_id), ['B', 'A'])
  assert.deepEqual(routine.exercises[0].sets[0], {
    type: 'normal', weight_kg: null, reps: null, distance_meters: null, duration_seconds: null, custom_metric: null,
  })
  assert.equal(routine.exercises[0].superset_id, null)
  assert.equal(routine.exercises[0].rest_seconds, null)
})

test('pinned_notes vs notes cases', () => {
  const mk = (extra) => toPutBody({ title: 't', folder_id: null, exercises: [{ exercise_template_id: 'X', sets: [], ...extra }] }).routine.exercises[0]
  // fixture bench: both set -> pinned wins, notes dropped
  const bench = toPutBody(fresh('r-push')).routine.exercises[0]
  assert.deepEqual(bench.pinned_notes, [{ content: 'Pause on the chest.' }])
  assert.ok(!('notes' in bench))
  // non-empty pinned, notes differ
  let e = mk({ notes: 'other', pinned_notes: [{ id: 'z', content: 'a', created_at: 'x' }] })
  assert.deepEqual(e.pinned_notes, [{ content: 'a' }]); assert.ok(!('notes' in e))
  // empty pinned + non-empty notes -> notes only
  e = mk({ notes: 'hello', pinned_notes: [] })
  assert.equal(e.notes, 'hello'); assert.ok(!('pinned_notes' in e))
  // pinned missing + notes
  e = mk({ notes: 'hello' })
  assert.equal(e.notes, 'hello'); assert.ok(!('pinned_notes' in e))
  // neither
  e = mk({ notes: null, pinned_notes: [] })
  assert.ok(!('notes' in e) && !('pinned_notes' in e))
  e = mk({ notes: '' })
  assert.ok(!('notes' in e) && !('pinned_notes' in e))
})

test('changesFromPlan at the targets only clears the range (w-push-2 bench)', () => {
  const plan = {
    exerciseIndex: 0, templateId: 'T-BENCH', status: 'progress',
    targets: [1, 2, 3].map((setIndex) => ({ setIndex, weight_kg: 80, reps: 8 })),
  }
  const ch = changesFromPlan(fresh('r-push'), plan)
  assert.equal(ch.length, 3)
  assert.ok(ch.every((c) => c.before.weight_kg === c.after.weight_kg && c.before.reps === c.after.reps && c.after.rep_range === null))
})

test('changesFromPlan ignores non-actionable statuses', () => {
  const plan = { exerciseIndex: 0, templateId: 'T-BENCH', status: 'stall', targets: [{ setIndex: 1, weight_kg: 1, reps: 1 }] }
  assert.deepEqual(changesFromPlan(fresh('r-push'), plan), [])
})

const addWeightPlan = {
  exerciseIndex: 0, templateId: 'T-BENCH', status: 'add_weight',
  targets: [1, 2, 3].map((setIndex) => ({ setIndex, weight_kg: 82.5, reps: 6 })),
}

test('changesFromPlan add_weight: full triples, warm-up untouched', () => {
  const ch = changesFromPlan(fresh('r-push'), addWeightPlan)
  assert.equal(ch.length, 3)
  assert.deepEqual(ch[0], {
    exerciseIndex: 0, templateId: 'T-BENCH', setIndex: 1,
    before: { weight_kg: 80, reps: 8, rep_range: { start: 6, end: 8 } },
    after: { weight_kg: 82.5, reps: 6, rep_range: null },
  })
  assert.ok(!ch.some((c) => c.setIndex === 0))
})

test('forward apply updates only target sets and keeps the rest of the body', () => {
  const r = fresh('r-push')
  const ch = changesFromPlan(r, addWeightPlan)
  const { body, applied, conflicts } = applyChanges(r, ch, 'forward')
  assert.equal(applied.length, 3); assert.equal(conflicts.length, 0)
  const sets = body.routine.exercises[0].sets
  assert.deepEqual(sets.map((s) => s.weight_kg), [40, 82.5, 82.5, 82.5])
  assert.deepEqual(sets.map((s) => s.reps), [10, 6, 6, 6])
  assert.deepEqual(sets.map((s) => 'rep_range' in s), [false, false, false, false])
  // input untouched
  assert.equal(r.exercises[0].sets[1].weight_kg, 80)
  // other exercises identical to plain toPutBody
  assert.deepEqual(body.routine.exercises.slice(1), toPutBody(r).routine.exercises.slice(1))
})

test('conflict when Hevy-side value changed; others still applied', () => {
  const r = fresh('r-push')
  const ch = changesFromPlan(r, addWeightPlan)
  r.exercises[0].sets[2].weight_kg = 85 // user edited in Hevy
  const { body, applied, conflicts } = applyChanges(r, ch, 'forward')
  assert.deepEqual(conflicts.map((c) => c.setIndex), [2])
  assert.deepEqual(applied.map((c) => c.setIndex), [1, 3])
  assert.equal(body.routine.exercises[0].sets[2].weight_kg, 85)
  assert.equal(body.routine.exercises[0].sets[1].weight_kg, 82.5)
})

test('conflict when template changed at that index, set missing, or range edited', () => {
  const r = fresh('r-push')
  const ch = changesFromPlan(r, addWeightPlan)
  const swapped = fresh('r-push'); swapped.exercises[0].exercise_template_id = 'OTHER'
  assert.equal(applyChanges(swapped, ch, 'forward').conflicts.length, 3)
  const short = fresh('r-push'); short.exercises[0].sets.length = 2
  assert.equal(applyChanges(short, ch, 'forward').conflicts.length, 2)
  const ranged = fresh('r-push'); ranged.exercises[0].sets[1].rep_range = { start: 6, end: 10 }
  assert.deepEqual(applyChanges(ranged, ch, 'forward').conflicts.map((c) => c.setIndex), [1])
})

test('weights compare within 0.01', () => {
  const r = fresh('r-push')
  const ch = changesFromPlan(r, addWeightPlan)
  r.exercises[0].sets[1].weight_kg = 80.005
  assert.equal(applyChanges(r, ch, 'forward').conflicts.length, 0)
})

test('undo restores before; undo conflicts if edited since', () => {
  const r = fresh('r-push')
  const ch = changesFromPlan(r, addWeightPlan)
  const fwd = applyChanges(r, ch, 'forward')
  // rebuild a GET from the PUT body view: apply onto a GET-shaped copy
  const after = fresh('r-push')
  for (const c of ch) { const s = after.exercises[0].sets[c.setIndex]; s.weight_kg = c.after.weight_kg; s.reps = c.after.reps; s.rep_range = c.after.rep_range }
  const back = applyChanges(after, ch, 'undo')
  assert.equal(back.conflicts.length, 0)
  assert.deepEqual(back.body, toPutBody(r))
  assert.deepEqual(fwd.body.routine.exercises[0].sets.map((s) => s.weight_kg), [40, 82.5, 82.5, 82.5])
  // undo on the unchanged routine is all conflicts
  assert.equal(applyChanges(r, ch, 'undo').conflicts.length, 3)
  // edited since
  after.exercises[0].sets[3].reps = 5
  assert.deepEqual(applyChanges(after, ch, 'undo').conflicts.map((c) => c.setIndex), [3])
})

test('changesFromTargets clears the range; undo restores it', () => {
  const r = fresh('r-push')
  const ex = r.exercises[1]
  ex.sets.forEach((s) => { s.rep_range = { start: 8, end: 12 } })
  const ch = changesFromTargets(r, 1, 'T-INCDB', [{ setIndex: 0, weight_kg: 50, reps: 11 }])
  assert.equal(ch.length, 1)
  assert.deepEqual(ch[0].before.rep_range, { start: 8, end: 12 })
  assert.equal(ch[0].after.rep_range, null)
  const fwd = applyChanges(r, ch, 'forward')
  assert.ok(!('rep_range' in fwd.body.routine.exercises[1].sets[0]))
  assert.deepEqual(fwd.body.routine.exercises[1].sets[1].rep_range, { start: 8, end: 12 })
  const back = JSON.parse(JSON.stringify(r))
  back.exercises[1].sets[0] = { ...back.exercises[1].sets[0], weight_kg: 50, reps: 11, rep_range: null }
  assert.deepEqual(applyChanges(back, ch, 'undo').body.routine.exercises[1].sets[0].rep_range, { start: 8, end: 12 })
})

test('changesFromTargets (deload) on legs squat', () => {
  const r = fresh('r-legs')
  const targets = [0, 1, 2].map((setIndex) => ({ setIndex, weight_kg: 90, reps: 3 }))
  const ch = changesFromTargets(r, 0, 'T-SQUAT', targets)
  assert.equal(ch.length, 3)
  assert.equal(ch[0].after.weight_kg, 90)
  assert.equal(ch[0].after.reps, 3)
  const { body } = applyChanges(r, ch, 'forward')
  assert.deepEqual(body.routine.exercises[0].sets.map((s) => s.weight_kg), [90, 90, 90])
})

test('null target weight (reps-only) keeps routine weight', () => {
  const r = fresh('r-legs')
  const ch = changesFromTargets(r, 2, 'T-PULLUP', [0, 1, 2].map((setIndex) => ({ setIndex, weight_kg: null, reps: 10 })))
  assert.equal(ch.length, 3)
  assert.equal(ch[0].before.weight_kg, null)
  assert.equal(ch[0].after.weight_kg, null)
  assert.equal(ch[0].after.reps, 10)
})

test('integration: w-push-2 bench plan against the push routine only clears the range', () => {
  const fx = (n) => JSON.parse(readFileSync(new URL(`./fixtures/hevy/${n}.json`, import.meta.url), 'utf8'))
  const workouts = fx('workouts')
  const templates = Object.fromEntries(fx('templates').map((t) => [t.id, t]))
  const routine = fresh('r-push')
  const rp = planRoutine({ routine, workout: workouts.find((w) => w.id === 'w-push-2'), workouts, templates, exerciseSettings: {}, openPromptTemplateIds: [] })
  assert.equal(rp.plans[0].status, 'progress')
  const ch = changesFromPlan(routine, rp.plans[0])
  assert.ok(ch.every((c) => c.after.rep_range === null && c.before.reps === c.after.reps))
})

test('changesFromSets: 4 working sets to 5, warm-up kept, undo restores exactly', () => {
  const r = fresh('r-push')
  const ex = r.exercises[0]
  ex.sets.push({ ...ex.sets[3], index: 4 })
  const beforeSets = JSON.parse(JSON.stringify(ex.sets))
  const work = [100, 105, 110, 115, 120].map((w) => ({ weight_kg: w, reps: 5 }))
  const ch = changesFromSets(r, 0, 'T-BENCH', work)
  assert.equal(ch.length, 1)
  assert.equal(ch[0].kind, 'sets'); assert.equal(ch[0].templateId, 'T-BENCH')
  assert.deepEqual(JSON.parse(JSON.stringify(ch)), ch) // jsonb-safe
  const fwd = applyChanges(r, ch, 'forward')
  assert.equal(fwd.conflicts.length, 0)
  const sets = fwd.body.routine.exercises[0].sets
  assert.deepEqual(sets.map((s) => s.type), ['warmup', 'normal', 'normal', 'normal', 'normal', 'normal'])
  assert.deepEqual(sets.map((s) => s.weight_kg), [40, 100, 105, 110, 115, 120])
  assert.deepEqual(sets[1], { type: 'normal', weight_kg: 100, reps: 5, distance_meters: null, duration_seconds: null, custom_metric: null })
  // undo from the written state
  const written = JSON.parse(JSON.stringify(r))
  written.exercises[0].sets = sets.map((s, i) => ({ index: i, rep_range: null, ...s }))
  const back = applyChanges(written, ch, 'undo')
  assert.equal(back.conflicts.length, 0)
  assert.deepEqual(back.body.routine.exercises[0].sets.map((s) => [s.type, s.weight_kg, s.reps, s.rep_range ?? null]),
    beforeSets.map((s) => [s.type, s.weight_kg, s.reps, s.rep_range ?? null]))
  // edited in Hevy since: conflict, nothing changed
  const edited = JSON.parse(JSON.stringify(r)); edited.exercises[0].sets[2].reps = 3
  const c = applyChanges(edited, ch, 'forward')
  assert.equal(c.conflicts.length, 1); assert.equal(c.applied.length, 0)
  assert.equal(c.body.routine.exercises[0].sets.length, 5)
})

test('changesFromSets: no-op, missing exercise, template mismatch, mixed with per-set changes', () => {
  const r = fresh('r-push')
  const cur = r.exercises[0].sets.filter((s) => s.type === 'normal').map((s) => ({ weight_kg: s.weight_kg, reps: s.reps }))
  const same = changesFromSets(r, 0, 'T-BENCH', cur)
  // routine sets carry rep_range, so identical weight/reps still changes (range cleared)
  assert.ok(same.length <= 1)
  assert.deepEqual(changesFromSets(r, 9, 'T-BENCH', cur), [])
  assert.deepEqual(changesFromSets(r, 0, 'NOPE', cur), [])
  const sets = changesFromSets(r, 0, 'T-BENCH', [{ weight_kg: 90, reps: 5 }])
  const per = changesFromTargets(r, 1, 'T-INCDB', [{ setIndex: 0, weight_kg: 50, reps: 11 }])
  const out = applyChanges(r, [...sets, ...per], 'forward')
  assert.equal(out.applied.length, 2)
  assert.equal(out.body.routine.exercises[0].sets.length, 2)
  assert.equal(out.body.routine.exercises[1].sets[0].weight_kg, 50)
})
