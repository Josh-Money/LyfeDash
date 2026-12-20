// Compounds: 4-week training blocks for squat / bench / deadlift. Pure: pass `now` in.
import { workingSets, round2 } from './common.mjs'

export const LIFTS = ['squat', 'bench', 'deadlift']
export const STEP_KG = { bench: 2.5, squat: 5, deadlift: 5 }
export const ROUND_KG = 2.5
export const BARBELL = { bench: 'Bench Press (Barbell)', squat: 'Squat (Barbell)', deadlift: 'Deadlift (Barbell)' }
export const WAVE = [
  { reps: 5, pct: 0.8 },
  { reps: 4, pct: 0.85 },
  { reps: 3, pct: 0.9 },
  { reps: 5, pct: 0.7 },
]

const DAY = 86400000
const WEEK = 7 * DAY
const ms = (t) => (typeof t === 'number' ? t : Date.parse(t))

export function liftOf(template) {
  return LIFTS.find((l) => BARBELL[l] === template?.title) ?? null
}

export function e1rm(weight, reps) {
  return reps === 1 ? weight : round2(weight * (1 + reps / 30))
}

export function roundDown(kg) {
  return Math.floor(kg / ROUND_KG + 1e-9) * ROUND_KG
}

const kg = (x) => Math.max(ROUND_KG, roundDown(x))

// Working sets of one exercise per workout within [now - windowMs, now].
function recent(workouts, templateId, now, windowMs) {
  const from = ms(now) - windowMs
  return (workouts || []).flatMap((w) => {
    const t = Date.parse(w.start_time)
    if (!(t >= from && t <= ms(now))) return []
    const sets = (w.exercises || [])
      .filter((e) => e.exercise_template_id === templateId)
      .flatMap((e) => workingSets(e.sets))
    return sets.length ? [{ routineId: w.routine_id ?? null, t, sets }] : []
  })
}

export function startMax(workouts, templateId, routineId, now) {
  let best = null
  for (const s of recent(workouts, templateId, now, 6 * WEEK)) {
    if (routineId !== null && s.routineId !== routineId) continue
    for (const x of s.sets) {
      if (!(x.weight_kg > 0) || x.reps < 1 || x.reps > 10) continue
      const v = e1rm(x.weight_kg, x.reps)
      if (best === null || v > best) best = v
    }
  }
  return best
}

export function pickHeavy(workouts, templateId, now) {
  let best = null
  for (const s of recent(workouts, templateId, now, 4 * WEEK)) {
    if (s.routineId === null) continue
    const w = Math.max(...s.sets.map((x) => x.weight_kg ?? 0))
    if (best === null || w > best.w || (w === best.w && s.t > best.t)) best = { w, t: s.t, id: s.routineId }
  }
  return best ? best.id : null
}

const set = (w, reps) => ({ weight_kg: kg(w), reps })
const rep = (c, x) => Array.from({ length: c }, () => x)

export function weekSets({ focus, week, max, day, routineWorking }) {
  const deload = week === 4
  const back = deload ? set(max * 0.6, 5) : set(max * 0.7, 8)
  if (day === 'light') return deload ? rep(2, set(max * 0.6, 8)) : rep(3, set(max * 0.7, 8))
  const { reps, pct } = WAVE[week - 1]
  const top = set(max * pct, reps)
  if (focus === 'very') return [top, ...rep(deload ? 2 : 4, back)]
  const rw = routineWorking || []
  if (focus === 'slightly') return [top, ...rep(Math.max(1, rw.length) - 1, back)]
  // inline: only the heaviest set (first on tie; last when no weights) moves
  let idx = rw.length - 1
  if (rw.some((s) => s.weight_kg != null)) {
    idx = 0
    rw.forEach((s, i) => { if ((s.weight_kg ?? -1) > (rw[idx].weight_kg ?? -1)) idx = i })
  }
  return rw.map((_, i) => (i === idx ? top : null))
}

export function afterSession(block, performedWorking, day) {
  if (day === 'light') return { block: { ...block }, outcome: 'none' }
  const { reps, pct } = WAVE[block.week - 1]
  const target = kg(block.max * pct)
  const hit =
    block.week === 4 || (performedWorking || []).some((s) => (s.weight_kg ?? 0) >= target - 0.01 && s.reps >= reps)
  if (hit && block.week < 4) return { block: { ...block, week: block.week + 1 }, outcome: 'advance' }
  if (hit) {
    const max = block.maxStart + STEP_KG[block.lift]
    return { block: { ...block, max, maxStart: max, week: 1, misses: 0 }, outcome: 'new_block' }
  }
  if (block.misses === 0) return { block: { ...block, misses: 1 }, outcome: 'repeat' }
  const bests = (performedWorking || []).filter((s) => s.weight_kg > 0).map((s) => e1rm(s.weight_kg, s.reps))
  const max = bests.length ? Math.min(block.max, Math.max(...bests)) : roundDown(block.max * 0.9)
  return { block: { ...block, max, maxStart: max, week: 1, misses: 0 }, outcome: 'reset' }
}

export function projection({ max, goalKg, goalDate, lift, now }) {
  if (goalKg == null) return { reached: false, blocksNeeded: null, weeksNeeded: null, weeksLeft: null, onTrack: null }
  const reached = max >= goalKg
  const blocksNeeded = reached ? 0 : Math.ceil((goalKg - max) / STEP_KG[lift])
  const weeksNeeded = blocksNeeded * 4
  const weeksLeft = goalDate ? Math.floor((ms(goalDate) - ms(now)) / WEEK) : null
  return { reached, blocksNeeded, weeksNeeded, weeksLeft, onTrack: weeksLeft == null ? null : weeksNeeded <= weeksLeft }
}

export function handBack(layout, max, maxAtSave) {
  return layout.map((s) => ({
    weight_kg: s.weight_kg == null ? null : roundDown((s.weight_kg * max) / maxAtSave),
    reps: s.reps,
  }))
}
