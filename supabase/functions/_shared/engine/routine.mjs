// Routine round trip: Hevy routine GET -> PUT body, and apply/undo of set-level changes.
// Pure, no dependencies. See CONTRACT.md "Routine round trip".

import { round2, WORKING_TYPES } from './common.mjs'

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
    out.sets = (e.sets || []).map((s) => {
      const set = {
        type: s.type,
        weight_kg: nul(s.weight_kg),
        reps: nul(s.reps),
        distance_meters: nul(s.distance_meters),
        duration_seconds: nul(s.duration_seconds),
        custom_metric: nul(s.custom_metric),
      }
      const range = rangeCopy(nul(s.rep_range))
      if (range) set.rep_range = range // Hevy rejects rep_range: null ("Expected object"); leaving it out means no range
      return set
    })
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
      rep_range: null, // ranges live in LyfeDash; Hevy shows the fixed reps
    }
    if (!tripleEq(before, after)) out.push(makeChange(exerciseIndex, templateId, t.setIndex, before, after))
  }
  return out
}

const fullSet = (s) => ({ type: s.type, ...tripleOf(s) })
const setsEq = (a, b) => a.length === b.length && a.every((s, i) => s.type === b[i].type && tripleEq(s, b[i]))

// Replace an exercise's working sets with a list of any length; non-working sets (warm-ups) are kept.
// `warmups` (optional): replaces the warm-up sets before the first working set; omit to keep them.
export function changesFromSets(routineGet, exerciseIndex, templateId, working, warmups) {
  const ex = exerciseAt(routineGet, exerciseIndex)
  if (!ex || ex.exercise_template_id !== templateId) return []
  const before = (ex.sets || []).map(fullSet)
  const isWork = (s) => WORKING_TYPES.includes(s.type)
  const at = before.findIndex(isWork)
  const rest = before.filter((s) => !isWork(s))
  const head = at < 0 ? rest.length : before.slice(0, at).length
  const fresh = (working || []).map((w) => ({
    type: 'normal', weight_kg: nul(w.weight_kg) === null ? null : round2(w.weight_kg), reps: nul(w.reps), rep_range: rangeCopy(nul(w.rep_range)),
  }))
  const lead = warmups
    ? warmups.map((w) => ({ type: 'warmup', weight_kg: nul(w.weight_kg) === null ? null : round2(w.weight_kg), reps: nul(w.reps), rep_range: null }))
    : rest.slice(0, head)
  const after = [...lead, ...fresh, ...rest.slice(head)]
  return setsEq(before, after) ? [] : [{ kind: 'sets', exerciseIndex, templateId, before, after }]
}

export function changesFromPlan(routineGet, plan) {
  if (!plan || (plan.status !== 'add_weight' && plan.status !== 'progress')) return []
  return changesFromTargets(routineGet, plan.exerciseIndex, plan.templateId, plan.targets)
}

export function applyChanges(routineGet, changes, mode) {
  const undo = mode === 'undo'
  const work = JSON.parse(JSON.stringify(routineGet))
  const applied = []
  const conflicts = []
  for (const c of changes || []) {
    const ex = exerciseAt(work, c.exerciseIndex)
    if (c.kind === 'sets') {
      const want = undo ? c.after : c.before
      const cur = ex && ex.exercise_template_id === c.templateId ? (ex.sets || []).map(fullSet) : null
      if (!cur || !setsEq(cur, want)) { conflicts.push(c); continue }
      ex.sets = (undo ? c.before : c.after).map((s, index) => ({ index, ...fullSet(s) }))
      applied.push(c)
      continue
    }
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
