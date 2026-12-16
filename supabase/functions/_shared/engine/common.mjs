// Shared engine definitions. Pure: no clock, network or randomness.

export const WORKING_TYPES = ['normal', 'failure']

const EPS = 0.01

export function workingSets(sets) {
  return (sets || []).filter((s) => s && WORKING_TYPES.includes(s.type) && s.reps > 0)
}

export function isDumbbell(template) {
  if (!template) return false
  return template.equipment === 'dumbbell' || /\(Dumbbell\)/.test(template.title || '')
}

export function isAssisted(template) {
  return !!template && template.type === 'bodyweight_assisted_reps'
}

export function isWeighted(template) {
  return !!template && (template.type === 'weight_reps' || template.type === 'bodyweight_assisted_reps')
}

export function isRepsOnly(template) {
  return !!template && (template.type === 'reps_only' || template.type === 'bodyweight_reps')
}

export function isSupported(template) {
  return isWeighted(template) || isRepsOnly(template)
}

// Best working weight: max weight_kg (null = 0), or min for assisted. null when no working sets.
export function top(sets, template) {
  const w = workingSets(sets)
  if (!w.length) return null
  const ws = w.map((s) => s.weight_kg ?? 0)
  return isAssisted(template) ? Math.min(...ws) : Math.max(...ws)
}

// Sum of reps over working sets at the top weight (±0.01).
export function repsAtTop(sets, template) {
  const t = top(sets, template)
  if (t === null) return 0
  return workingSets(sets)
    .filter((s) => Math.abs((s.weight_kg ?? 0) - t) <= EPS)
    .reduce((a, s) => a + s.reps, 0)
}

// "Target hit": cur beat prev on this exercise.
export function progressed(prev, cur, template) {
  if (!isSupported(template)) return false
  const p = workingSets(prev)
  const c = workingSets(cur)
  if (!p.length || !c.length) return false
  if (isRepsOnly(template)) {
    const sum = (a) => a.reduce((n, s) => n + s.reps, 0)
    return sum(c) > sum(p)
  }
  const tp = top(p, template)
  const tc = top(c, template)
  const better = isAssisted(template) ? tp - tc : tc - tp
  if (better > EPS) return true
  if (Math.abs(tc - tp) <= EPS) return repsAtTop(c, template) > repsAtTop(p, template)
  return false
}

// One entry per workout containing the template, newest first.
export function sessionsFor(workouts, templateId) {
  const out = []
  for (const w of workouts || []) {
    const ex = (w.exercises || []).filter((e) => e.exercise_template_id === templateId)
    if (!ex.length) continue
    out.push({
      workoutId: w.id,
      start: w.start_time,
      routineId: w.routine_id ?? null,
      sets: ex.flatMap((e) => e.sets || []),
    })
  }
  out.sort((a, b) => Date.parse(b.start) - Date.parse(a.start))
  return out
}

export const GROUP_OF = {
  chest: 'chest',
  lats: 'back',
  upper_back: 'back',
  lower_back: 'back',
  traps: 'back',
  shoulders: 'shoulders',
  biceps: 'arms',
  triceps: 'arms',
  forearms: 'arms',
  quadriceps: 'legs',
  hamstrings: 'legs',
  glutes: 'legs',
  calves: 'legs',
  adductors: 'legs',
  abductors: 'legs',
  abdominals: 'core',
}

export function round2(n) {
  return Math.round((n + Number.EPSILON) * 100) / 100
}

export function fmtKg(n) {
  return String(round2(n))
}
