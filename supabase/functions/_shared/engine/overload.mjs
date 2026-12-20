// Progressive-overload engine. Pure: no clock, network or randomness.
import {
  WORKING_TYPES, workingSets, isDumbbell, isAssisted, isWeighted, isRepsOnly,
  isSupported, progressed, sessionsFor, round2, fmtKg,
} from './common.mjs'

const EPS = 0.01
const clamp = (n, lo, hi) => Math.min(hi, Math.max(lo, n))

export const JUMP_KG = { barbell: 2.5, dumbbell: 2, machine: 2.5, plate: 2.5, kettlebell: 4 } // combined kg

// Combined kg per jump. Assisted is negative. 0 = no weight progression.
export function jumpFor(template, override) {
  if (!template || !isSupported(template) || isRepsOnly(template)) return 0
  let j
  if (override && override.jump_kg !== null && override.jump_kg !== undefined) {
    j = Number(override.jump_kg)
  } else if (isAssisted(template)) {
    j = 2.5
  } else if (isDumbbell(template)) {
    j = JUMP_KG.dumbbell
  } else {
    j = JUMP_KG[template.equipment] ?? 0
  }
  if (!Number.isFinite(j) || j === 0) return 0
  return isAssisted(template) ? -Math.abs(j) : Math.abs(j)
}

// Consecutive non-progressed sessions from newest. Only sessions after sinceISO count; the
// predecessor used for comparison may be older than the cutoff.
export function stallCount(sessions, template, sinceISO) {
  const since = sinceISO ? Date.parse(sinceISO) : null
  let count = 0
  for (let i = 0; i < sessions.length - 1; i++) {
    if (since !== null && !(Date.parse(sessions[i].start) > since)) break
    if (progressed(sessions[i + 1].sets, sessions[i].sets, template)) break
    count++
  }
  return count
}

const workingRoutineSets = (routineExercise) =>
  (routineExercise.sets || []).filter((s) => WORKING_TYPES.includes(s.type))

const fullRange = (s) => s.rep_range && Number.isFinite(s.rep_range.start) && Number.isFinite(s.rep_range.end)

// -> { range: {start,end} } | { reason: 'no_range' | 'mixed_ranges' }
function rangeOf(routineExercise) {
  const R = workingRoutineSets(routineExercise)
  const withRange = R.filter(fullRange)
  if (!withRange.length) return { reason: 'no_range' }
  const { start, end } = withRange[0].rep_range
  if (withRange.length !== R.length || withRange.some((s) => s.rep_range.start !== start || s.rep_range.end !== end)) {
    return { reason: 'mixed_ranges' }
  }
  return { range: { start, end } }
}

// Best weight of a list of kg values (min for assisted).
const topW = (ws, template) => (isAssisted(template) ? Math.min(...ws) : Math.max(...ws))

const perHand = (kg, template) => (isDumbbell(template) ? kg / 2 : kg)
const unitOf = (template) => (isDumbbell(template) ? 'kg/hand' : 'kg')

export function deloadSets(routineExercise, template, override, performedSets) {
  const jump = jumpFor(template, override)
  if (jump === 0) return null
  const step = Math.abs(jump)
  const rr = rangeOf(routineExercise)
  const first = workingRoutineSets(routineExercise).find(fullRange)
  const start = rr.range ? rr.range.start : first ? first.rep_range.start : null
  return workingRoutineSets(routineExercise).map((s, i) => {
    let w = null
    const bw = s.weight_kg ?? performedSets?.[i]?.weight_kg ?? null
    if (bw !== null) {
      w = isAssisted(template)
        ? Math.ceil((bw * 1.1) / step - 1e-9) * step
        : Math.floor((bw * 0.9) / step + 1e-9) * step
      w = round2(w)
    }
    return { setIndex: s.index, weight_kg: w, reps: start }
  })
}

// A set this many reps short of the range or fewer keeps its weight and asks for one more rep.
export const BELOW_CLOSE = 2

// The weight (combined kg, a whole number of steps, below what was lifted) at which `reps` reps at `lifted` predicts
// `want` reps, by the Epley estimate of a one-rep max. null when no lighter step fits.
export function dropFor(lifted, reps, want, step) {
  const oneRm = lifted * (1 + reps / 30)
  const w = round2(Math.floor(oneRm / (1 + want / 30) / step + 1e-9) * step)
  return w > 0 && w < lifted - EPS ? w : null
}

const skip = (exerciseIndex, templateId, reason) =>
  ({ exerciseIndex, templateId, status: 'skip', reason, targets: [], summary: null })

export function planExercise({ routineExercise, exerciseIndex, template, sessions, override, stallResetAt, workoutId, seenBefore, openPrompt }) {
  const templateId = routineExercise.exercise_template_id
  if (seenBefore) return skip(exerciseIndex, templateId, 'duplicate')
  if (!isSupported(template)) return skip(exerciseIndex, templateId, 'unsupported_type')
  const newest = sessions && sessions[0]
  if (!newest || newest.workoutId !== workoutId || !workingSets(newest.sets).length) {
    return skip(exerciseIndex, templateId, 'not_in_workout')
  }
  if (openPrompt) return skip(exerciseIndex, templateId, 'open_prompt')

  const rr = rangeOf(routineExercise)
  if (!rr.range) return skip(exerciseIndex, templateId, rr.reason)
  const { start, end } = rr.range

  const count = stallCount(sessions, template, stallResetAt ?? null)
  if (count >= 3) {
    return {
      exerciseIndex, templateId, status: 'stall', targets: [], summary: null,
      stall: { count, deload: deloadSets(routineExercise, template, override, workingSets(newest.sets)) },
    }
  }

  const P = workingSets(newest.sets)
  const R = workingRoutineSets(routineExercise)
  const weighted = isWeighted(template)
  const base = R.map((r, i) => r.weight_kg ?? P[i]?.weight_kg ?? null)
  if (weighted && base.some((b) => b === null || b === undefined)) return skip(exerciseIndex, templateId, 'no_weight')

  const reps = R.map((_, i) => P[i]?.reps ?? 0)
  const jump = jumpFor(template, override)
  const title = template.title
  const assisted = isAssisted(template)

  const allTop = reps.every((r) => r >= end) && (!weighted || R.every((_, i) => {
    const w = P[i]?.weight_kg ?? 0
    return assisted ? w <= base[i] + EPS : w >= base[i] - EPS
  }))

  if (allTop) {
    if (jump === 0) return { exerciseIndex, templateId, status: 'at_top', targets: [], summary: null }
    const targets = R.map((r, i) => ({ setIndex: r.index, weight_kg: round2(base[i] + jump), reps: start }))
    const before = fmtKg(perHand(topW(base, template), template))
    const after = fmtKg(perHand(topW(targets.map((t) => t.weight_kg), template), template))
    return {
      exerciseIndex, templateId, status: 'add_weight', targets,
      summary: `${title} ${before} → ${after} ${unitOf(template)}, you hit ${R.length}×${end}`,
    }
  }

  // A set done below the range is built back up from what was done, not lifted to the bottom of the range:
  // up to BELOW_CLOSE reps short, same weight and one more rep; further short, a lighter weight where the bottom of the
  // range is in reach (Epley estimate). That is the progression this time, so no other set gets a rep.
  const next = reps.map((r) => clamp(r, start, end))
  const weights = base.slice()
  const drops = []
  const below = reps.map((r, i) => (P[i] && r < start ? i : -1)).filter((i) => i >= 0)
  for (const i of below) {
    next[i] = reps[i] + 1
    const lifted = P[i].weight_kg
    if (!weighted || assisted || jump === 0 || start - reps[i] <= BELOW_CLOSE || !(lifted > 0)) continue
    const w = dropFor(lifted, reps[i], start, Math.abs(jump))
    if (w === null) continue
    weights[i] = w
    next[i] = start
    drops.push(i)
  }
  if (!below.length) {
    let low = 0
    for (let i = 1; i < reps.length; i++) if (reps[i] < reps[low]) low = i
    next[low] = clamp(reps[low] + 1, start, end)
  }
  const targets = R.map((r, i) => ({ setIndex: r.index, weight_kg: weighted ? weights[i] : (r.weight_kg ?? null), reps: next[i] }))
  const cur = R.map((r) => (r.reps === null || r.reps === undefined ? '?' : r.reps)).join(', ')
  const to = next.join(', ')
  const lead = weighted
    ? `${title} ${fmtKg(perHand(topW(base, template), template))} ${unitOf(template)}:`
    : `${title}:`
  const tail = drops.map((i) => `, set ${i + 1} ${fmtKg(perHand(P[i].weight_kg, template))} → ${fmtKg(perHand(weights[i], template))} ${unitOf(template)}`).join('')
  return { exerciseIndex, templateId, status: 'progress', targets, summary: `${lead} ${cur} → ${to} reps${tail}` }
}

// routineExercise's current top weight -> deload targets, as a change-log line.
export function deloadSummary(routineExercise, template, targets) {
  const before = workingRoutineSets(routineExercise).map((s) => s.weight_kg).filter((w) => w !== null && w !== undefined)
  const after = (targets || []).map((t) => t.weight_kg).filter((w) => w !== null && w !== undefined)
  const b = fmtKg(perHand(topW(before, template), template))
  const a = fmtKg(perHand(topW(after, template), template))
  return `${template.title} deload ${b} → ${a} ${unitOf(template)}, reps back to ${targets[0].reps}`
}

// Starting targets for an exercise whose range was just set: plan from the newest session as if
// it had just ended; otherwise last session's reps clamped into the range, routine weight kept.
export function setupTargets(args) {
  return setupFor(args).targets
}

// targets plus stall ({count, deload} when the newest session ends a stall, else null)
function setupFor({ routineExercise, exerciseIndex, template, sessions, override, stallResetAt = null }) {
  if (!isSupported(template)) return { targets: [], stall: null }
  const { range } = rangeOf(routineExercise)
  if (!range) return { targets: [], stall: null }
  // The routine's weights may already be the targets that session set (a jump after hitting the top), so planning
  // against them would read the session as short of its weight. Plan from the weight lifted in each set instead.
  const P0 = workingSets(sessions?.[0]?.sets)
  let k = 0
  const asLifted = {
    ...routineExercise,
    sets: (routineExercise.sets || []).map((s) => {
      if (!WORKING_TYPES.includes(s.type)) return s
      const w = P0[k++]?.weight_kg
      return w === null || w === undefined ? s : { ...s, weight_kg: w }
    }),
  }
  const p = planExercise({
    routineExercise: asLifted, exerciseIndex, template, sessions, override,
    stallResetAt, workoutId: sessions?.[0]?.workoutId, seenBefore: false, openPrompt: false,
  })
  if (p.status === 'progress' || p.status === 'add_weight') return { targets: p.targets, stall: null }
  const P = workingSets(sessions?.[0]?.sets)
  const targets = workingRoutineSets(routineExercise).map((s, i) => ({
    setIndex: s.index,
    weight_kg: s.weight_kg ?? null,
    reps: P.length ? clamp(P[i]?.reps ?? range.start, range.start, range.end) : range.start,
  }))
  // workoutId: the session that ends the stall, so deleting it in Hevy closes the card
  return { targets, stall: p.status === 'stall' ? { ...p.stall, workoutId: sessions[0].workoutId } : null }
}

// A routine is planned from its own sessions: the same lift in two routines (a heavy day and a volume day) moves on its own.
const ownSessions = (workouts, routine, keepId) =>
  (routine && routine.id ? (workouts || []).filter((w) => w.routine_id === routine.id || w.id === keepId) : workouts || [])

export function setupPlan({ routine, workouts, templates, exerciseSettings, templateIds }) {
  workouts = ownSessions(workouts, routine)
  const only = templateIds ? new Set(templateIds) : null
  const seen = new Set()
  const out = []
  routine.exercises.forEach((e, i) => {
    const id = e.exercise_template_id
    if (seen.has(id) || (only && !only.has(id))) return
    seen.add(id)
    if (!rangeOf(e).range) return
    const exerciseIndex = e.index ?? i
    const { targets, stall } = setupFor({
      routineExercise: e, exerciseIndex, template: templates[id],
      sessions: sessionsFor(workouts, id), override: (exerciseSettings && exerciseSettings[id]) || null,
      stallResetAt: (exerciseSettings && exerciseSettings[id] && exerciseSettings[id].stall_reset_at) || null,
    })
    out.push({ exerciseIndex, templateId: id, targets, stall })
  })
  return out
}

// routineExercise (optional) lets the summary show a weight change.
export function rangeSummary(template, range, targets, routineExercise) {
  let s = `${template.title} ${range.start}–${range.end}`
  if (!targets?.length) return s
  s += `, targets ${targets.map((t) => t.reps).join(', ')}`
  const R = workingRoutineSets(routineExercise || {})
  const ws = targets.map((t) => t.weight_kg).filter((w) => w !== null && w !== undefined)
  const changed = targets.some((t) => {
    const r = R.find((x) => x.index === t.setIndex)
    return r && t.weight_kg !== null && t.weight_kg !== undefined && Math.abs(t.weight_kg - (r.weight_kg ?? 0)) > EPS
  })
  return changed ? `${s} @ ${fmtKg(perHand(topW(ws, template), template))} ${unitOf(template)}` : s
}

export function planRoutine({ routine, workout, workouts, templates, exerciseSettings, openPromptTemplateIds }) {
  const cutoff = Date.parse(workout.start_time)
  const pool = ownSessions(workouts, routine, workout.id).filter((w) => Date.parse(w.start_time) <= cutoff)
  if (!pool.some((w) => w.id === workout.id)) pool.push(workout)
  const open = new Set(openPromptTemplateIds || [])
  const seen = new Set()
  const plans = routine.exercises.map((e, i) => {
    const id = e.exercise_template_id
    const dup = seen.has(id)
    seen.add(id)
    const st = (exerciseSettings && exerciseSettings[id]) || null
    return planExercise({
      routineExercise: e,
      exerciseIndex: e.index ?? i,
      template: templates[id],
      sessions: sessionsFor(pool, id),
      override: st,
      stallResetAt: st ? st.stall_reset_at ?? null : null,
      workoutId: workout.id,
      seenBefore: dup,
      openPrompt: open.has(id),
    })
  })
  return { routineId: routine.id, workoutId: workout.id, plans }
}
