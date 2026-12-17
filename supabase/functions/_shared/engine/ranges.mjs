// Rep-range inference and new-exercise detection. Pure: no clock, network or randomness.
import { WORKING_TYPES, workingSets, isSupported, sessionsFor } from './common.mjs'

export const DEFAULT_RANGE = { start: 8, end: 12 }

const workingRoutineSets = (routineExercise) =>
  (routineExercise.sets || []).filter((s) => WORKING_TYPES.includes(s.type))

const fullRange = (s) => !!s.rep_range && Number.isFinite(s.rep_range.start) && Number.isFinite(s.rep_range.end)

// Mirrors overload.mjs rule 5: no_range and mixed_ranges both need a range.
export function needsRange(routineExercise, template) {
  if (!isSupported(template)) return false
  const R = workingRoutineSets(routineExercise)
  const withRange = R.filter(fullRange)
  if (!withRange.length || withRange.length !== R.length) return true
  const { start, end } = withRange[0].rep_range
  return withRange.some((s) => s.rep_range.start !== start || s.rep_range.end !== end)
}

export function inferRange(templateId, workouts) {
  const maxes = sessionsFor(workouts, templateId)
    .map((s) => workingSets(s.sets).map((x) => x.reps))
    .filter((r) => r.length)
    .slice(0, 6)
    .map((r) => Math.max(...r))
    .sort((a, b) => a - b)
  if (!maxes.length) return { ...DEFAULT_RANGE, basis: 'default' }
  const n = maxes.length
  const med = n % 2 ? maxes[(n - 1) / 2] : (maxes[n / 2 - 1] + maxes[n / 2]) / 2
  const m = Math.round(med)
  return { start: Math.max(1, m - 2), end: m + 2, basis: 'history' }
}

export function setupCard(routine, workouts, templates) {
  const rows = []
  routine.exercises.forEach((e, i) => {
    const template = templates[e.exercise_template_id]
    if (!needsRange(e, template)) return
    const r = inferRange(e.exercise_template_id, workouts)
    rows.push({
      exerciseIndex: e.index ?? i,
      templateId: e.exercise_template_id,
      title: template.title,
      start: r.start,
      end: r.end,
      basis: r.basis,
    })
  })
  return { routineId: routine.id, title: routine.title, rows }
}

export function newExercises(routine, seenTemplateIds, templates) {
  const seen = new Set(seenTemplateIds || [])
  const out = []
  for (const e of routine.exercises) {
    const id = e.exercise_template_id
    if (seen.has(id) || out.includes(id)) continue
    if (needsRange(e, templates[id])) out.push(id)
  }
  return out
}

// Ranges Hevy itself carries: every working set of the exercise has the same full range.
export function rangesInHevy(routine) {
  const out = {}
  for (const e of routine.exercises || []) {
    const R = workingRoutineSets(e)
    if (!R.length || !R.every(fullRange)) continue
    const { start, end } = R[0].rep_range
    if (R.every((s) => s.rep_range.start === start && s.rep_range.end === end)) out[e.exercise_template_id] = { start, end }
  }
  return out
}

// Deep copy with stored ranges laid over working sets; Hevy's own ranges win.
export function withRanges(routine, stored) {
  const map = { ...stored, ...rangesInHevy(routine) }
  const out = JSON.parse(JSON.stringify(routine))
  for (const e of out.exercises || []) {
    const r = map[e.exercise_template_id]
    if (r) for (const s of workingRoutineSets(e)) s.rep_range = { start: r.start, end: r.end }
  }
  return out
}
