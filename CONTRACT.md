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
assets/stage.json     exercise patterns for the replay's move label; build inlines it as LD.stage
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

---

# Phase 3 — new-workout overlay contract

Read `SPEC.md` → "New-workout overlay" first. The 3D figure was removed: the replay is text-only.

## Files added or changed

```
assets/stage.json        patterns and variants (owner: anim)
src/anim.js              LD.anim: exercise -> pattern/variant matching, rep timing (owner: anim)
src/overlay/overlay.js   LD.overlay: the full-screen replay (owner: overlay)
src/overlay/overlay.css
src/data.js              + seen and overrides callbacks, overrides persistence (owner: data)
src/cards/history.js     + Replay button per recent session (owner: cards)
src/main.js, build.mjs, scripts/check-dist.mjs   wiring, stage inline (owner: shell)
test/anim.test.mjs       matching table below + timing curves
```

## Patterns (`assets/stage.json`)

Each pattern names a move shown in the replay and the override picker. The props and cameras below are
leftovers from the removed figure; only `label` and variant keys are read now.

| Pattern (action) | Body | Fixed props | Variants (`hold` / cable) — **default first** | Camera |
|---|---|---|---|---|
| `Press_Flat` | lying on bench | `bench_flat` | **barbell**, dumbbell, smith (barbell), machine (none) | three_quarter |
| `Press_Incline` | lying on 30° bench | `bench_incline` | **barbell**, dumbbell, smith (barbell), machine (none) | three_quarter |
| `Press_Overhead` | seated upright | `bench_seat` | **dumbbell**, barbell, machine (none) | three_quarter |
| `Fly` | standing between two stacks | `cable_stack` ×2 (L, R) | **cable** (handle ×2, `pulley_high`), cable_low (handle ×2, `pulley_low`) | front |
| `Reverse_Fly` | standing between two stacks | `cable_stack` ×2 | **cable** (handle ×2, `pulley_mid`), dumbbell (no stacks) | back |
| `Pushdown` | standing facing stack | `cable_stack` | **cable** (`bar_short`, `pulley_high`), rope (`rope`) | side |
| `Extension_Overhead` | standing facing away from stack | `cable_stack` | **cable** (`rope`, `pulley_low`), dumbbell (dumbbell in both hands, no stack) | side |
| `Lateral_Raise` | standing | — | **dumbbell**, cable (handle, stack at side, `pulley_low`) | front |
| `Dip` | supported on bars | `dip_bars` | **bodyweight** | side |
| `Row` | seated facing stack | `bench_seat_low`, `cable_stack` | **cable** (`handle_v`, `pulley_low`), machine (no stack, none), dumbbell (dumbbell, no stack) | side |
| `Pulldown` | seated under stack | `bench_seat`, `cable_stack` | **cable** (`bar_long`, `pulley_high`) | three_quarter |
| `Pull_Up` | hanging | `pullup_bar` | **bodyweight** | three_quarter |
| `Straight_Arm_Pulldown` | standing, slight hinge, facing stack | `cable_stack` | **cable** (`bar_short`, `pulley_high`), rope | side |
| `Curl` | standing | — | **barbell**, dumbbell, cable (`bar_short`, stack in front, `pulley_low`) | three_quarter |
| `Shrug` | standing | — | **dumbbell**, barbell | front |
| `Push_Up` | plank on floor | — | **bodyweight** | side |

Leg exercises have no pattern this phase (see "Matching").

Schema:

```js
{ "version": 1,
  "patterns": {
    "Press_Flat": {
      "label": "Flat press",                       // shown in the override picker
      "camera": "side",                            // front | side | three_quarter | back
      "fixed": [{ "prop": "bench_flat", "at": [0, 0, 0], "yaw": 0 }],   // figure space: metres, degrees
      "variants": {                                // first key = default
        "barbell":  { "hold": "barbell" },
        "dumbbell": { "hold": "dumbbell" },
        "smith":    { "hold": "barbell" },
        "machine":  { "hold": null }
      }
    },
    "Fly": { ..., "variants": { "cable": { "hold": "handle", "cable": "pulley_high" }, ... } }
  } }
```

- A variant may also set `"fixed"`, which replaces the pattern's list (e.g. `Lateral_Raise.cable` adds a
  stack at the side; `Row.machine` drops the stack).
- `hold`: `barbell | dumbbell | handle | handle_v | bar_short | bar_long | rope | null`.
  Two-hand holds: `barbell, bar_short, bar_long, rope, handle_v`. One-per-hand: `dumbbell, handle`.
- `cable`: name of a pulley empty on `cable_stack` (`pulley_high | pulley_mid | pulley_low`). The page
  draws one thin line per hand (one line from the hold's centre for two-hand holds) from each stack's
  pulley to the hand. With two stacks, the left hand goes to the stack with `at[0] > 0`.

## `LD.anim` (owner: anim) — `src/anim.js`

Pure, no DOM, node-testable. Reads patterns from `LD.stage` (build inlines `assets/stage.json` as
`LD.stage`; tests `require` the JSON).

```js
LD.anim.match(title, template /* or null */, overrides /* {templateId: pattern} */, templateId)
  -> { pattern: string | null, variant: string | null, source: "override" | "rule" | "muscle" | "none" }
LD.anim.patterns()            -> [{ id, label }]     // for the override picker, table order
LD.anim.rep(tSeconds)         -> { actionTime /* 0..2 */, pulse /* 0..1 */ }
```

**Pattern** — first hit wins: override (if it names a known pattern) → title rules (lower-cased, in this
order) → primary muscle → none.

1. `straight arm` → Straight_Arm_Pulldown
2. `reverse fly|rear delt|face pull` → Reverse_Fly
3. `fly|crossover|pec deck|butterfly` → Fly
4. `lateral raise|upright row` → Lateral_Raise
5. `shrug` → Shrug
6. `\bdip` → Dip
7. `push ?up` → Push_Up
8. `pull ?up|chin ?up` → Pull_Up
9. `pulldown|pull down` → Pulldown
10. `\brow\b` → Row
11. `overhead press|shoulder press|military|arnold` → Press_Overhead
12. `incline.*(press|bench)` → Press_Incline
13. `bench press|chest press|floor press` → Press_Flat
14. `katana|extension|skull ?crusher|french press` → Extension_Overhead
15. `pushdown|pressdown` → Pushdown
16. `curl|\b21s\b` → Curl

Primary-muscle fallback: chest → Press_Flat, shoulders → Press_Overhead, triceps → Pushdown, biceps/forearms
→ Curl, upper_back/lats → Row, traps → Shrug. Anything else (legs, core, cardio) → `pattern: null`.

**Variant** — first hit wins, then kept only if the pattern defines it, else the pattern's default:
`rope` → rope; `low cable|low-to-high|low to high` → cable_low; `\(barbell\)` → barbell; `\(dumbbell\)` →
dumbbell; `smith` → smith; `\(cable\)|cable` → cable; `machine|pec deck` → machine; then Hevy
`template.equipment` (`barbell, dumbbell, cable, machine`; `none` → bodyweight); then default.
Note: Hevy labels most cable and dip exercises `machine`, so a pattern without a `machine` variant falls
back to its default (e.g. Triceps Pushdown → cable, Triceps Dip → bodyweight). Tests use the real templates.

Required by `test/anim.test.mjs` (the user's exercises):

| Title | Pattern / variant |
|---|---|
| Seated Cable Row - V Grip (Cable) · Seated Cable Row - Bar Wide Grip | Row / cable |
| Iso-Lateral Row (Machine) | Row / machine |
| Chest Supported Incline Row (Dumbbell) | Row / dumbbell |
| Behind the Back Curl (Cable) · Bicep Curl (Cable) · Hammer Curl (Cable) | Curl / cable |
| 21s Bicep Curl · Preacher Curl (Barbell) | Curl / barbell |
| Seated Incline Curl (Dumbbell) · Hammer Preacher Curl (template equipment: dumbbell) | Curl / dumbbell |
| Straight Arm Lat Pulldown (Cable) | Straight_Arm_Pulldown / cable |
| Lat Pulldown (Cable) | Pulldown / cable |
| Pull Up · Pull Up (Assisted) | Pull_Up / bodyweight |
| Single Arm Triceps Pushdown (Cable) · Triceps Pushdown | Pushdown / cable |
| Triceps Rope Pushdown | Pushdown / rope |
| Triceps Extension (Cable) · Single Arm Tricep Extension (Cable) · Katana Tricep Pushdowns | Extension_Overhead / cable |
| Triceps Dip · Triceps Dip (Weighted) · Triceps Dip (Assisted) | Dip / bodyweight |
| Bench Press (Barbell) | Press_Flat / barbell |
| Incline Bench Press (Dumbbell) | Press_Incline / dumbbell |
| Incline Bench Press (Barbell) | Press_Incline / barbell |
| Incline Bench Press (Smith Machine) | Press_Incline / smith |
| Seated Overhead Press (Dumbbell) | Press_Overhead / dumbbell |
| Shoulder Press (Machine Plates) · Seated Shoulder Press (Machine) | Press_Overhead / machine |
| Cable Fly Crossovers | Fly / cable |
| Low Cable Fly Crossovers | Fly / cable_low |
| Butterfly (Pec Deck) | Fly / cable (no machine variant: falls to default) |
| Reverse Fly Single Arm (Cable) | Reverse_Fly / cable |
| Lateral Raise (Cable) | Lateral_Raise / cable |
| Lateral Raise (Dumbbell) | Lateral_Raise / dumbbell |
| Shrug (Dumbbell) | Shrug / dumbbell |
| Push Up | Push_Up / bodyweight |

**Rep timing** (`rep(t)`, cycle 2.0 s): eccentric 1.2 s, concentric 0.8 s, each eased with
ease-in-out cubic. `t mod 2.0 < 1.2` → `actionTime = ease(u/1.2)`; else `actionTime = 1 + ease((u-1.2)/0.8)`.
`pulse` = 0 at the stretched pose rising to 1 at the end of the concentric:
`pulse = u < 1.2 ? 1 - ease(u/1.2) : ease((u-1.2)/0.8)`.

## Overlay (owner: overlay) — `src/overlay/overlay.js` + `overlay.css`, `LD.overlay`

```js
LD.overlay.mount(el)
LD.overlay.update(model, { seen: string[] | null, overrides, templates }, ctx)   // every data change, idempotent
  // templates: the same map LD.data hands to onWorkouts ({ [templateId]: { title, primary, secondary, equipment } });
  // the overlay looks up templates[exercise.templateId] for LD.anim.match (missing -> null)
LD.overlay.play(workoutId, { replay: boolean })                     // replay: from History, ignores seen
```

**When it auto-plays.** Only after `seen` has loaded at least once (`seen !== null`): if seen never loads
(no db), nothing auto-plays. Unseen = workouts in `model.workouts` whose id is not in `seen` and that
started within the last **14 days** (older unseen ones are ignored, not marked). If any: play the newest;
`N` = the other unseen ones. Never auto-plays twice for the same workout in one page load, and never
interrupts an overlay that is already open. On finish or Skip: `LD.data.markSeen(all unseen ids)`.
Replay never calls `markSeen`.

**Screens.**
1. Header (all screens): `TITLE · Tue 1 Dec · 45 min` (`title` upper-cased, `ctx.fmt.date`, `ctx.fmt.min`).
2. One screen per exercise in workout order: name, working sets as `12 × 40 kg/hand` (per-hand via
   `ctx.fmt`, bodyweight shows reps only), lime **PB** badge if `exercise.pb`, and the move label from `LD.anim.match(...)`.
3. Summary: total volume (`ctx.fmt.kg(workout.volume)`), new PBs (exercises with `pb`, headline value from
   `model.exercises`), pinned goals with progress bars (`model.goals.pinned`), and `+N more sessions since you
   last checked` when `N > 0` (not on replay). Closes itself after 6 s or on tap; the dashboard fades back in.

**Controls.** Auto-advance every 4 s. Tap or swipe left = next, swipe right = previous. Skip closes from
any screen (and marks seen). Pause/play button (auto-advance must be pausable: WCAG 2.2.2). Opening the
override picker pauses too. Keyboard: → / Space next, ← previous, Esc = Skip.

**Override picker.** Small text button "Wrong move?" on exercise screens opens a list of
`LD.anim.patterns()` labels plus "Automatic". Choosing one calls `LD.data.overrides.set(templateId,
pattern | null)` and updates the move label immediately. Keyed by `templateId`, so it applies to every session.

**Rules.** Full-screen `<dialog>` (`showModal`, focus starts on Skip, focus returns to the opener on close),
exercise changes announced with `aria-live="polite"`. Text on a dark glass panel over a near-black screen. Lime only
for the PB badge and goal progress. All data via `textContent`. Works at 360 px wide.

## Data additions (owner: data)

- `data/users/<id>/state` becomes `{ goals, seen, overrides: { [templateId]: pattern } }`; a missing
  `overrides` reads as `{}`.
- `LD.data.start` gains callbacks `onSeen(ids)` and `onOverrides(map)`, both fired once state has loaded
  and after every change.
- `LD.data.overrides = { set(templateId, pattern | null) }` (`null` removes). Same write path and
  conflict handling as goals.

## History addition (owner: cards)

Each expanded recent session gets a **Replay** button calling `ctx.replay(workoutId)`; main wires
`ctx.replay = (id) => LD.overlay.play(id, { replay: true })`. Hidden if `ctx.replay` is missing.

## Out of scope this phase

Leg, core and cardio animations; single-arm variants (both arms always move); machine-specific props
(machines show the seat and nothing in the hands); different body positions per variant (e.g. a
chest-supported row lying face down); sound.
