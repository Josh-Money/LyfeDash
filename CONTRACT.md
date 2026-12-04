# LyfeDash Phase 1 — build contract

Read `SPEC.md` first. This file fixes the seams between modules so each can be built independently.

## Layout of the repo

```
src/
  tokens.css          shared design tokens + base styles (owner: shell)
  shell.html          page skeleton: <title>, meta, font links, section mounts (owner: shell)
  model.js            pure data model: workouts -> Model (owner: model)
  data.js             snapshot from db, live Hevy refresh, goals persistence (owner: data)
  cards/headline.js   2x2 headline numbers
  cards/pbs.js        PB board
  cards/goals.js      pinned + suggested goals (editing UI)
  cards/muscles.js    weekly sets per muscle group
  cards/history.js    calendar heatmap + recent sessions
  main.js             boot: wires data -> model -> cards (owner: shell)
build.mjs             concatenates src into dist/index.html (single file; no external scripts besides CDN)
test/*.test.mjs       node:test unit tests (node 22, no deps)
data/                 raw Hevy snapshot, gitignored, NEVER embedded in the page
```

All JS files are plain browser scripts (no import/export, no bundler). Each file wraps itself in an IIFE and attaches exactly one global under `window.LD`:
`LD.model`, `LD.data`, `LD.cards.headline`, etc. For node tests, files also do `if (typeof module !== 'undefined') module.exports = <thing>`.

## Raw input: Hevy workout (from `get_user_workouts`)

```js
{ id, title, routine_id, start_time, end_time, updated_at, created_at,  // ISO strings
  exercises: [{ index, title, exercise_template_id, superset_id, notes,
    sets: [{ index, type /* "normal"|"warmup"|"dropset"|"failure" */, weight_kg /* number|null */,
             reps, distance_meters, duration_seconds, rpe }] }] }
```
Weights are always kg. Dumbbell exercises (`/\(Dumbbell\)/` in title) store the COMBINED weight of both dumbbells.

## Exercise templates (from `search_hevy_exercises`)

`templates: { [exercise_template_id]: { title, primary: "upper_back", secondary: ["lats","biceps"], equipment } }`

Hevy muscle names: chest, shoulders, biceps, triceps, forearms, upper_back, lats, lower_back, traps, abdominals, quadriceps, hamstrings, glutes, calves, adductors, abductors, neck, cardio, full_body, other.

Display groups for Phase 1 (weekly sets card):
- Chest = chest; Back = upper_back, lats, lower_back, traps; Shoulders = shoulders; Biceps = biceps (+ forearms); Triceps = triceps; Legs = quadriceps, hamstrings, glutes, calves, adductors, abductors. Abdominals etc. = Core (show only if > 0).

## Model (output of `LD.model.build(workouts, templates, { now: Date, goals: Goal[] })`)

Workouts arrive unordered and may contain duplicates (same id; keep the newest `updated_at`). All dates are computed in the viewer's local time zone. Week starts Monday.

```js
Model = {
  now: Date,
  workouts: Workout[],            // deduped, newest first
  headline: {
    sessionsThisWeek, sessionsThisMonth,
    streakWeeks,                  // consecutive weeks (incl. current if it has >=1 session, else ending last week) with >=1 session
    volumeThisWeek, volumeLastWeekToDate, // kg; working sets only; last week compared at the same weekday+time
    avgSessionMin                 // mean duration of last 10 sessions, minutes, rounded
  },
  exercises: ExerciseStat[],      // one per exercise_template_id with >=1 working set; sorted by last performed desc
  muscles: { week: { [group]: sets }, lastWeek: { [group]: sets } },  // primary 1.0, each secondary 0.5
  heat: [{ date: "YYYY-MM-DD", sessions, volume }],   // one per day, last 26 weeks to today
  goals: { pinned: GoalProgress[], suggested: Suggestion[] }
}

Workout = { id, title, start: Date, end: Date, minutes, volume, sets /* working */, exercises: [{ templateId, title, sets: Set[], pb: bool }] }
// pb: true if this session set a new headline PB for that exercise (beat every earlier session)

ExerciseStat = {
  templateId, title, perHand: bool,           // perHand = dumbbell, all display weights already /2
  kind: "weight" | "bodyweight",              // bodyweight = no set ever had weight_kg > 0
  best: { value, unit: "kg" | "reps", date },  // headline: heaviest (per hand if dumbbell) or most reps
  e1rm: { value, date } | null,               // Epley w*(1+r/30), r<=12 only, per hand if dumbbell; null for bodyweight
  bestSetVolume: { value, weight, reps, date } | null, // per hand if dumbbell
  series: [{ date, value }],                  // per-session top value (same unit as best), oldest first, for sparkline
  lastDate, sessions                          // count of sessions containing it
}
Set = { weight /* display, per hand if dumbbell, or null */, reps, type }

Goal = { id, kind: "lift" | "reps" | "sessionsPerWeek", templateId?, target: number, label?: string, createdAt }
GoalProgress = { goal, current, pct /* 0..1 clamp */, done: bool, projected: Date | null }
Suggestion = { templateId, title, current, target, unit, projected: Date | null }
// target: next sensible round number above best: kg -> next multiple of 2.5 (per-hand dumbbells: next 1 kg step... use 2 kg if best >= 20), reps -> best+2
// projected: linear fit of series over last 8 weeks; null if slope <= 0 or < 3 points
```

Warm-up sets (`type === "warmup"`) are excluded from everything. Volume = sum(weight_kg * reps) using the raw combined weight (dumbbell volume counts both hands). Bodyweight sets add 0 volume.

## Cards

Each card: `LD.cards.<name> = { render(el, model, ctx) }`. `render` may be called repeatedly (live refresh); it must fully replace `el`'s content and be idempotent. No global listeners without removing them on re-render.

`ctx = { fmt, goals: { add(goal), update(id, patch), remove(id) }, stale: { storedAt: number|null, state: "snapshot"|"live"|"refreshing"|"offline", message?: string } }`

`ctx.fmt` (defined in main.js): `kg(n)` -> "82.5 kg", `perHand(n)` -> "40 kg/hand", `int(n)` -> "1,234", `date(d)` -> "Tue 1 Dec", `rel(d)` -> "3 days ago", `min(n)` -> "45 min".

Rules: all values from data are set with textContent or escaped (`LD.esc`). Card root is a `<section class="card" aria-labelledby>`; heading states the finding where possible. Phone-first (works at 360px), no sideways scroll. Use only tokens from `tokens.css`. Lime (`--lime`) only for PBs, goal progress, muscle emphasis.

## Data layer (`LD.data`)

```js
LD.data.start({ onWorkouts(workouts, templates, stale), onGoals(goals), onStatus(stale) })
LD.data.goals  // { add, update, remove } persisted to db per user
```
- Snapshot: db doc `snapshot/main` = `{ workouts: [...raw], templates: {...}, takenAt }` (seeded by Claude after publish; read rule owner only).
- Live: mcp server `"Hevy"`, tools `get_user_workouts` (`{page, pageSize: 10}`) and `search_hevy_exercises` (`{queries: [titles]}`) for template ids missing from the map.
- Per user: `data/users/<id>/state` = `{ goals: Goal[], seen: string[] }`.
- Page must render something useful with no db, no mcp, or both (designed empty state).
