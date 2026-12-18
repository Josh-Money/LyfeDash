// Gainlings: XP / Gains events, summary, catalog. Pure: no clock (now is passed), no network, no randomness.
import {
  WORKING_TYPES, workingSets, top, progressed, sessionsFor, GROUP_OF, isSupported, isWeighted, isAssisted, isDumbbell,
  round2,
} from './common.mjs'

export const GAINLINGS = [
  { id: 'chest', name: 'Chesty', label: 'Chest' },
  { id: 'back', name: 'Wingman', label: 'Back' },
  { id: 'shoulders', name: 'Boulder', label: 'Shoulders' },
  { id: 'arms', name: 'Guns', label: 'Arms' },
  { id: 'legs', name: 'Quadzilla', label: 'Legs' },
  { id: 'core', name: 'Abby', label: 'Abs' },
]

// Same ids and prices as src/minion/sprites.js (a parity test checks).
export const CATALOG = [
  { id: 'sweatband', slot: 'head', price: 30 }, { id: 'snapback', slot: 'head', price: 120 },
  { id: 'shades', slot: 'face', price: 80 }, { id: 'moustache', slot: 'face', price: 50 },
  { id: 'chain', slot: 'neck', price: 200 }, { id: 'towel', slot: 'neck', price: 40 },
  { id: 'dumbbell', slot: 'hands', price: 60 }, { id: 'shaker', slot: 'hands', price: 90 },
  { id: 'cape', slot: 'back', price: 300 }, { id: 'backpack', slot: 'back', price: 150 },
]

// Backgrounds: slot 'bg', one per Gainling. 'gym' is free and everyone owns it. Same ids and prices as BACKGROUNDS in sprites.ts (a test checks).
export const BACKGROUNDS = [
  { id: 'gym', slot: 'bg', price: 0 }, { id: 'beach', slot: 'bg', price: 40 }, { id: 'park', slot: 'bg', price: 60 },
  { id: 'dojo', slot: 'bg', price: 80 }, { id: 'space', slot: 'bg', price: 100 }, { id: 'arcade', slot: 'bg', price: 120 },
]

export const MILESTONES = [
  { id: 'streak4', name: '4-week streak', kind: 'streak', at: 4, reward: 50 },
  { id: 'streak8', name: '8-week streak', kind: 'streak', at: 8, reward: 100 },
  { id: 'streak12', name: '12-week streak', kind: 'streak', at: 12, reward: 150 },
  { id: 'streak20', name: '20-week streak', kind: 'streak', at: 20, reward: 250 },
  { id: 'sessions50', name: '50 sessions', kind: 'sessions', at: 50, reward: 150 },
  { id: 'sessions100', name: '100 sessions', kind: 'sessions', at: 100, reward: 300 },
  { id: 'volume100', name: '100 t lifted', kind: 'volume', at: 100, reward: 25 },
  { id: 'volume500', name: '500 t lifted', kind: 'volume', at: 500, reward: 100 },
  { id: 'volume1000', name: '1,000 t lifted', kind: 'volume', at: 1000, reward: 200 },
  { id: 'volume5000', name: '5,000 t lifted', kind: 'volume', at: 5000, reward: 500 },
]

const MAX_LEVEL = 12
const LEGEND_XP = 432 // would-be L13: 3 * 12^2
const FORMS = ['scrawny', 'toned', 'buff', 'swole']
const GOAL_MIN = 2, GOAL_MAX = 7, DEFAULT_GOAL = 3
const HIT_PRIMARY = 1, HIT_SECONDARY = 0.5, PB_XP = 2, PB_GAINS = 10, GOAL_XP = 3, GOAL_GAINS = 15, FIRST_XP = 3, WORKOUT_GAINS = 5, WELCOME_GAINS = 100
const HOUR = 3600e3, RECOVER_MS = 48 * HOUR, WEAK_MS = 7 * 24 * HOUR
const EPS = 0.01

// ---------- weeks ----------
const fmtCache = new Map()
function fmtFor(tz) {
  let f = fmtCache.get(tz)
  if (!f) {
    f = new Intl.DateTimeFormat('en-CA', { timeZone: tz || 'UTC', year: 'numeric', month: '2-digit', day: '2-digit' })
    fmtCache.set(tz, f)
  }
  return f
}
const pad = (n) => (n < 10 ? '0' : '') + n
const keyOfUTC = (d) => `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`

// Monday ('YYYY-MM-DD') of the week containing instant `iso`, in IANA zone tz. Weeks run Mon-Sun.
export function weekKey(iso, tz) {
  const t = iso instanceof Date ? iso : new Date(iso)
  const p = {}
  for (const part of fmtFor(tz).formatToParts(t)) p[part.type] = part.value
  const d = new Date(Date.UTC(+p.year, +p.month - 1, +p.day))
  d.setUTCDate(d.getUTCDate() - ((d.getUTCDay() + 6) % 7))
  return keyOfUTC(d)
}

export function addWeeks(key, n) {
  const [y, m, d] = key.split('-').map(Number)
  const dt = new Date(Date.UTC(y, m - 1, d))
  dt.setUTCDate(dt.getUTCDate() + 7 * n)
  return keyOfUTC(dt)
}

function clampGoal(n) {
  n = n === null || n === undefined || n === "" ? NaN : Math.round(+n)
  return Number.isFinite(n) ? Math.min(GOAL_MAX, Math.max(GOAL_MIN, n)) : DEFAULT_GOAL
}

// goalHistory: [{ goal, fromWeek }]. Last entry starting on or before `week`; weeks before the first use the first.
export function goalFor(goalHistory, week) {
  const h = [...(goalHistory || [])].sort((a, b) => (a.fromWeek < b.fromWeek ? -1 : a.fromWeek > b.fromWeek ? 1 : 0))
  let g = DEFAULT_GOAL // weeks before the first change keep the default: a change never rewrites the past
  for (const e of h) if (e.fromWeek <= week) g = e.goal
  return clampGoal(g)
}

// ---------- helpers ----------
const byStart = (a, b) => Date.parse(a.start_time) - Date.parse(b.start_time)

// { gainlingId: weight } for one template: primary 1.0, secondaries 0.5, each Gainling once.
function creditsFor(tpl) {
  const out = {}
  const prim = GROUP_OF[tpl?.primary_muscle_group]
  if (prim) out[prim] = HIT_PRIMARY
  for (const m of tpl?.secondary_muscle_groups || []) {
    const g = GROUP_OF[m]
    if (g && !(g in out)) out[g] = HIT_SECONDARY
  }
  return out
}

function maxSetReps(sets) {
  return workingSets(sets).reduce((m, s) => Math.max(m, s.reps), 0)
}

function isPB(prevSessions, cur, tpl) {
  if (!prevSessions.length) return false
  if (!workingSets(cur).length) return false
  if (isWeighted(tpl)) {
    const t = top(cur, tpl)
    const prevTops = prevSessions.map((s) => top(s.sets, tpl)).filter((x) => x !== null)
    if (!prevTops.length) return false
    const best = isAssisted(tpl) ? Math.min(...prevTops) : Math.max(...prevTops)
    return (isAssisted(tpl) ? best - t : t - best) > EPS
  }
  const best = Math.max(0, ...prevSessions.map((s) => maxSetReps(s.sets)))
  return maxSetReps(cur) > best
}

function volumeOf(w, templates) {
  let v = 0
  for (const e of w.exercises || []) {
    if (isAssisted(templates[e.exercise_template_id])) continue
    for (const s of workingSets(e.sets)) v += (s.weight_kg > 0 ? s.weight_kg : 0) * s.reps
  }
  return v
}

// Sessions grouped by week, oldest first. weeks: Map key -> sorted workouts.
function groupWeeks(workouts, tz) {
  const m = new Map()
  for (const w of [...workouts].sort(byStart)) {
    const k = weekKey(w.start_time, tz)
    if (!m.has(k)) m.set(k, [])
    m.get(k).push(w)
  }
  return m
}

// ---------- events ----------
export function eventsFor({ workouts, templates, goalHistory, tz, workoutIds, xpSince }) {
  workouts = workouts || []
  templates = templates || {}
  const events = []
  const only = workoutIds ? new Set(workoutIds) : null
  const sorted = [...workouts].sort(byStart)
  // Older workouts are only what newer ones are compared against; they earn nothing.
  const cut = xpSince ? Date.parse(xpSince) : -Infinity
  const earning = sorted.filter((w) => Date.parse(w.start_time) >= cut)

  // hits and PBs
  const sessionCache = new Map()
  const sessions = (tid) => {
    if (!sessionCache.has(tid)) sessionCache.set(tid, sessionsFor(workouts, tid))
    return sessionCache.get(tid)
  }
  for (const w of earning) {
    if (only && !only.has(w.id)) continue
    const seen = new Set()
    for (const e of w.exercises || []) {
      const tid = e.exercise_template_id
      if (seen.has(tid)) continue
      seen.add(tid)
      const tpl = templates[tid]
      if (!isSupported(tpl)) continue
      const list = sessions(tid) // newest first
      const i = list.findIndex((s) => s.workoutId === w.id)
      if (i < 0 || i === list.length - 1) continue // first-ever session: no hit, no PB
      const cur = list[i]
      const older = list.slice(i + 1)
      if (progressed(older[0].sets, cur.sets, tpl)) {
        for (const [g, wt] of Object.entries(creditsFor(tpl))) {
          events.push({ key: `hit:${w.id}:${tid}:${g}`, kind: 'hit', gainlingId: g, xp: wt, gains: 0, at: w.start_time, workoutId: w.id })
        }
      }
      if (isPB(older, cur.sets, tpl)) {
        const g = GROUP_OF[tpl.primary_muscle_group]
        if (g) events.push({ key: `pb:${w.id}:${tid}`, kind: 'pb', gainlingId: g, xp: PB_XP, gains: PB_GAINS, at: w.start_time, workoutId: w.id })
      }
    }
  }

  // first session bonus: the earliest earning workout that trains the Gainling's muscle, primary or secondary
  for (const g of GAINLINGS) {
    const w = earning.find((w) => (w.exercises || []).some((e) => {
      const tpl = templates[e.exercise_template_id]
      return isSupported(tpl) && g.id in creditsFor(tpl)
    }))
    if (w && (!only || only.has(w.id))) events.push({ key: `first:${g.id}`, kind: 'first', gainlingId: g.id, xp: FIRST_XP, gains: 0, at: w.start_time, workoutId: w.id })
  }

  // 100 Gains at sign-up (one-off; only when xpSince is known), then +5 per workout after it
  if (xpSince) events.push({ key: 'welcome', kind: 'welcome', gainlingId: null, xp: 0, gains: WELCOME_GAINS, at: new Date(xpSince).toISOString(), workoutId: null })
  for (const w of earning) {
    if (only && !only.has(w.id)) continue
    events.push({ key: `workout:${w.id}`, kind: 'workout', gainlingId: null, xp: 0, gains: WORKOUT_GAINS, at: w.start_time, workoutId: w.id })
  }

  // goal weeks + streak milestones, replayed week by week
  const weeks = groupWeeks(earning, tz)
  const keys = [...weeks.keys()]
  const milestoneAt = {}
  if (keys.length) {
    let streak = 0
    for (let k = keys[0]; k <= keys[keys.length - 1]; k = addWeeks(k, 1)) {
      const ws = weeks.get(k) || []
      const goal = goalFor(goalHistory, k)
      if (ws.length >= goal) {
        const at = ws[goal - 1].start_time
        for (const g of GAINLINGS) {
          events.push({ key: `goal:${k}:${g.id}`, kind: 'goal', gainlingId: g.id, xp: GOAL_XP, gains: 0, at, workoutId: null })
        }
        events.push({ key: `goal:${k}`, kind: 'goal', gainlingId: null, xp: 0, gains: GOAL_GAINS, at, workoutId: null })
        streak++
        for (const m of MILESTONES) if (m.kind === 'streak' && streak >= m.at && !milestoneAt[m.id]) milestoneAt[m.id] = at
      } else streak = 0
    }
  }

  // session and volume milestones
  let n = 0, vol = 0
  for (const w of earning) {
    n++
    vol += volumeOf(w, templates)
    for (const m of MILESTONES) {
      if (milestoneAt[m.id]) continue
      if (m.kind === 'sessions' && n >= m.at) milestoneAt[m.id] = w.start_time
      if (m.kind === 'volume' && vol / 1000 >= m.at) milestoneAt[m.id] = w.start_time
    }
  }
  for (const m of MILESTONES) {
    if (milestoneAt[m.id]) events.push({ key: `ms:${m.id}`, kind: 'milestone', gainlingId: null, xp: 0, gains: m.reward, at: milestoneAt[m.id], workoutId: null })
  }

  events.sort((a, b) => Date.parse(a.at) - Date.parse(b.at))
  return events
}

// ---------- summary ----------
const xpForLevel = (L) => 3 * (L - 1) * (L - 1)
function levelFor(xp) {
  let L = 1
  while (L < MAX_LEVEL && xp >= xpForLevel(L + 1)) L++
  return L
}
// Forms last 3, 2, 3 then 4 levels (about weeks 0, 3, 9, 24 at four sessions a week); a stripe per level gained within a form.
const FORM_FROM = [1, 4, 6, 9]
const formIndex = (L) => FORM_FROM.filter((from) => Math.max(1, L) >= from).length - 1
const formForLevel = (L) => FORMS[formIndex(L)]

function bestFor(sets, tpl) {
  if (isWeighted(tpl)) {
    const t = top(sets, tpl)
    if (t === null) return null
    return { value: round2(isDumbbell(tpl) ? t / 2 : t), unit: 'kg' }
  }
  const r = maxSetReps(sets)
  return r > 0 ? { value: r, unit: 'reps' } : null
}

export function summarize({ events, workouts, templates, goalHistory, cosmetics, tz, now, xpSince }) {
  events = events || []
  workouts = workouts || []
  templates = templates || {}
  const nowD = now instanceof Date ? now : new Date(now)
  const cur = weekKey(nowD, tz)
  const last = addWeeks(cur, -1)
  const owned = [...new Set(['gym', ...((cosmetics && cosmetics.owned) || [])])]
  const equippedAll = (cosmetics && cosmetics.equipped) || {}
  const bySlot = Object.fromEntries([...CATALOG, ...BACKGROUNDS].map((c) => [c.id, c]))

  const xpOf = Object.fromEntries(GAINLINGS.map((g) => [g.id, 0]))
  let earned = 0
  for (const e of events) {
    if (e.gainlingId && e.gainlingId in xpOf) xpOf[e.gainlingId] += e.xp
    earned += e.gains
  }
  const spent = owned.reduce((t, id) => t + (bySlot[id] ? bySlot[id].price : 0), 0)

  // workouts up to now
  const past = workouts.filter((w) => Date.parse(w.start_time) <= nowD.getTime())
  const counted = xpSince ? past.filter((w) => Date.parse(w.start_time) >= Date.parse(xpSince)) : past // goals, streak and totals count only these
  const weeks = groupWeeks(counted, tz)

  const setsThis = {}, setsLast = {}
  const sessionsThisWeek = (weeks.get(cur) || []).length
  let volumeThisWeek = 0
  for (const w of weeks.get(cur) || []) volumeThisWeek += volumeOf(w, templates)
  for (const w of past) {
    const k = weekKey(w.start_time, tz)
    if (k !== cur && k !== last) continue
    for (const e of w.exercises || []) {
      const tpl = templates[e.exercise_template_id]
      if (!isSupported(tpl)) continue
      const n = workingSets(e.sets).length
      if (!n) continue
      for (const [g, wt] of Object.entries(creditsFor(tpl))) {
        const target = k === cur ? setsThis : setsLast
        target[g] = (target[g] || 0) + n * wt
      }
    }
  }

  // mood: last time each group got working sets (timed exercises like planks count here, not for XP)
  const lastAt = {}
  for (const w of past) {
    const t = Date.parse(w.start_time)
    for (const e of w.exercises || []) {
      const tpl = templates[e.exercise_template_id]
      if (!tpl || !(e.sets || []).some((s) => s && WORKING_TYPES.includes(s.type) && (s.reps > 0 || s.duration_seconds > 0))) continue
      for (const g of Object.keys(creditsFor(tpl))) if (!(lastAt[g] >= t)) lastAt[g] = t
    }
  }

  // top lifts per Gainling: exercises whose primary maps to it, most sessions first, then most recent
  const stats = {}
  for (const w of past) {
    for (const e of w.exercises || []) {
      const tid = e.exercise_template_id
      const tpl = templates[tid]
      if (!isSupported(tpl)) continue
      const g = GROUP_OF[tpl.primary_muscle_group]
      if (!g) continue
      const b = bestFor(e.sets, tpl)
      if (!b) continue
      const s = stats[tid] || (stats[tid] = { templateId: tid, title: tpl.title, g, best: b, n: 0, last: 0, seen: new Set() })
      if (!s.seen.has(w.id)) { s.seen.add(w.id); s.n++ }
      s.last = Math.max(s.last, Date.parse(w.start_time))
      const better = isAssisted(tpl) ? b.value < s.best.value : b.value > s.best.value
      if (better) s.best = b
    }
  }

  const gainlings = GAINLINGS.map((g) => {
    const xp = round2(xpOf[g.id])
    const level = levelFor(xp)
    const eq = {}
    const e = equippedAll[g.id] || {}
    for (const slot of Object.keys(e)) {
      const it = bySlot[e[slot]]
      if (it && it.slot === slot && owned.includes(e[slot])) eq[slot] = e[slot]
    }
    const lifts = Object.values(stats).filter((s) => s.g === g.id)
      .sort((a, b) => b.n - a.n || b.last - a.last).slice(0, 3)
      .map((s) => ({ templateId: s.templateId, title: s.title, best: s.best }))
    const ago = nowD.getTime() - lastAt[g.id]
    const bg = eq.bg || 'gym'
    delete eq.bg
    return {
      id: g.id, name: g.name, label: g.label, xp, level, form: formForLevel(level), legend: xp >= LEGEND_XP,
      stripes: xp >= LEGEND_XP ? 0 : level - FORM_FROM[formIndex(level)],
      mood: ago < RECOVER_MS ? 'tired' : ago < WEAK_MS ? 'ok' : 'weak', // NaN (never trained) is 'weak'
      lastTrainedAt: lastAt[g.id] ? new Date(lastAt[g.id]).toISOString() : null, bg,
      xpForLevel: xpForLevel(level), xpForNext: level < MAX_LEVEL ? xpForLevel(level + 1) : null,
      setsThisWeek: setsThis[g.id] || 0, setsLastWeek: setsLast[g.id] || 0,
      topLifts: lifts, equipped: eq,
    }
  })

  // streak: consecutive goal weeks ending with last week, plus the current week if already hit
  const hit = (k) => (weeks.get(k) || []).length >= goalFor(goalHistory, k)
  let streak = hit(cur) ? 1 : 0
  for (let k = last; hit(k); k = addWeeks(k, -1)) streak++

  const goal = goalFor(goalHistory, cur)
  const ng = goalFor(goalHistory, addWeeks(cur, 1))
  const have = new Set(events.map((e) => e.key))
  let totalSessions = counted.length, totalVolume = 0
  for (const w of counted) totalVolume += volumeOf(w, templates)
  const milestones = MILESTONES.map((m) => {
    const progress = m.kind === 'streak' ? streak : m.kind === 'sessions' ? totalSessions : Math.floor(totalVolume / 1000)
    return { id: m.id, name: m.name, kind: m.kind, at: m.at, reward: m.reward, progress: Math.min(progress, m.at), earned: have.has(`ms:${m.id}`) }
  })

  return {
    gainlings, goal, nextGoal: ng !== goal ? ng : null, streak, sessionsThisWeek, volumeThisWeek: round2(volumeThisWeek),
    gains: { balance: earned - spent, earned, spent }, owned, milestones,
  }
}
