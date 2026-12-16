// Routine round trip: Hevy routine GET -> PUT body, and apply/undo of set-level changes.
// Pure, no dependencies. See CONTRACT.md "Routine round trip".

import { round2 } from './common.mjs'

const EPS = 0.01
const nul = (v) => (v === undefined ? null : v)

function weightEq(a, b) {
  a = nul(a); b = nul(b)
  if (a === null || b === null) return a === b
  return Math.abs(a - b) <= EPS
}
function rangeEq(a, b) {
  a = nul(a); b = nul(b)
  if (a === null || b === null) return a === b
  return a.start === b.start && a.end === b.end
}
function repsEq(a, b) { return nul(a) === nul(b) }
function tripleEq(a, b) {
  return weightEq(a.weight_kg, b.weight_kg) && repsEq(a.reps, b.reps) && rangeEq(a.rep_range, b.rep_range)
}
function rangeCopy(r) { return r ? { start: r.start, end: r.end } : null }
function tripleOf(set) {
  return { weight_kg: nul(set.weight_kg), reps: nul(set.reps), rep_range: rangeCopy(nul(set.rep_range)) }
}

function exerciseAt(routine, exerciseIndex) {
  const list = routine.exercises || []
  return list.find((e) => e.index === exerciseIndex) || (list.every((e) => e.index === undefined) ? list[exerciseIndex] : undefined)
}
function setAt(exercise, setIndex) {
  const list = exercise.sets || []
  return list.find((s) => s.index === setIndex) || (list.every((s) => s.index === undefined) ? list[setIndex] : undefined)
}

export function toPutBody(routineGet) {
  const routine = { title: routineGet.title, folder_id: nul(routineGet.folder_id) }
  if ('notes' in routineGet) routine.notes = routineGet.notes
  routine.exercises = (routineGet.exercises || []).map((e) => {
    const out = {
      exercise_template_id: e.exercise_template_id,
      superset_id: nul(e.superset_id),
      rest_seconds: nul(e.rest_seconds),
    }
    if (Array.isArray(e.pinned_notes) && e.pinned_notes.length > 0) {
      out.pinned_notes = e.pinned_notes.map((n) => ({ content: n.content }))
    } else if (typeof e.notes === 'string' && e.notes !== '') {
      out.notes = e.notes
    }
    out.sets = (e.sets || []).map((s) => ({
      type: s.type,
      weight_kg: nul(s.weight_kg),
      reps: nul(s.reps),
      distance_meters: nul(s.distance_meters),
      duration_seconds: nul(s.duration_seconds),
      custom_metric: nul(s.custom_metric),
      rep_range: rangeCopy(nul(s.rep_range)),
    }))
    return out
  })
  return { routine }
}

function makeChange(exerciseIndex, templateId, setIndex, before, after) {
  return { exerciseIndex, templateId, setIndex, before, after }
}

export function changesFromTargets(routineGet, exerciseIndex, templateId, targets) {
  const ex = exerciseAt(routineGet, exerciseIndex)
  if (!ex || ex.exercise_template_id !== templateId) return []
  const out = []
  for (const t of targets || []) {
    const set = setAt(ex, t.setIndex)
    if (!set) continue
    const before = tripleOf(set)
    const after = {
      weight_kg: t.weight_kg === undefined || t.weight_kg === null ? before.weight_kg : round2(t.weight_kg),
      reps: t.reps === undefined ? before.reps : t.reps,
      rep_range: before.rep_range,
    }
    if (!tripleEq(before, after)) out.push(makeChange(exerciseIndex, templateId, t.setIndex, before, after))
  }
  return out
}

export function changesFromPlan(routineGet, plan) {
  if (!plan || (plan.status !== 'add_weight' && plan.status !== 'progress')) return []
  return changesFromTargets(routineGet, plan.exerciseIndex, plan.templateId, plan.targets)
}

export function changesFromRanges(routineGet, exerciseIndex, templateId, rangeTargets) {
  const ex = exerciseAt(routineGet, exerciseIndex)
  if (!ex || ex.exercise_template_id !== templateId) return []
  const out = []
  for (const t of rangeTargets || []) {
    const set = setAt(ex, t.setIndex)
    if (!set) continue
    const before = tripleOf(set)
    const after = { weight_kg: before.weight_kg, reps: before.reps, rep_range: rangeCopy(t.rep_range) }
    if (!tripleEq(before, after)) out.push(makeChange(exerciseIndex, templateId, t.setIndex, before, after))
  }
  return out
}

export function applyChanges(routineGet, changes, mode) {
  const undo = mode === 'undo'
  const work = JSON.parse(JSON.stringify(routineGet))
  const applied = []
  const conflicts = []
  for (const c of changes || []) {
    const ex = exerciseAt(work, c.exerciseIndex)
    const set = ex && ex.exercise_template_id === c.templateId ? setAt(ex, c.setIndex) : undefined
    const expect = undo ? c.after : c.before
    const next = undo ? c.before : c.after
    if (!set || !tripleEq(tripleOf(set), expect)) { conflicts.push(c); continue }
    set.weight_kg = nul(next.weight_kg)
    set.reps = nul(next.reps)
    set.rep_range = rangeCopy(nul(next.rep_range))
    applied.push(c)
  }
  return { body: toPutBody(work), applied, conflicts }
}
