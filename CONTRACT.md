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
  glow.js             muscle recency glow: workouts -> per-region level + detail (owner: glow, Phase 2)
  hero/hero.js        3D figure behind the first screen, three.js via import map (owner: hero, Phase 2)
  hero/hero.css       hero stage, region list and panel styles (owner: hero, Phase 2)
build.mjs             concatenates src into dist/index.html (single file; no external scripts besides CDN)
assets/hero.glb       figure built by blender/build_hero.py; build wraps it as base64 in dist/hero.json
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

# Phase 2 — hero figure (3D) contract

Pipeline: **Blender authors, three.js renders.** `blender/build_hero.py` is run headless
(`blender -b --factory-startup --python blender/build_hero.py -- --out assets/hero.glb`) and builds the
figure procedurally (no downloaded meshes), then exports `assets/hero.glb`. The `.glb` is committed so CI
does not need Blender. The artifact host does not serve `.glb`, so `node build.mjs` writes it as
`dist/hero.json` = `{ "format": "glb-base64", "glb": "<base64>" }`; the artifact is published from files
(`dist/index.html` + `dist/hero.json`) and the page fetches `hero.json` by relative path, decodes it and
hands the bytes to `GLTFLoader.parseAsync`.

## The .glb (owner: blender)

- glTF 2.0 binary, Y-up, metres, figure ~1.80 m tall, feet on y=0, centred on x=z=0, **facing +Z**.
- Style: faceted low-poly muscular mannequin, faceless. Flat-shaded (export split normals per face so it
  stays faceted). Target ≤ 6k triangles total, file ≤ 300 KB, no textures.
- **Every muscle region is its own mesh object** named `m__<region>__<side>` where side is `L`, `R` or `C`
  (centre). A region may have several pieces: `m__abdominals__C`, `m__abdominals__C2`… (anything after the
  second `__` is free). Regions (exact spelling):
  `chest, front_delts, side_delts, rear_delts, biceps, triceps, forearms, traps, upper_back, lats,
   lower_back, abdominals, glutes, quadriceps, hamstrings, adductors, abductors, calves, neck`
- Everything else (head, hands, feet, pelvis, joints, torso filler) is named `b__<part>__<side>`.
- Materials: one `skin` material shared by `b__` meshes; muscle meshes use material `muscle` (same base
  colour). The page replaces materials at runtime, so colours in the file only matter for previews.
- Armature `rig` with bones: `hips, spine, chest, neck, head, shoulder.L/R, upper_arm.L/R, forearm.L/R,
  hand.L/R, thigh.L/R, shin.L/R, foot.L/R` (three.js strips the `.`, so names arrive as `shoulderL` etc.).
  Meshes are **rigidly bone-parented** (no skin weights) so the export stays simple and posable.
- Animations (glTF actions): `Idle` — 6 s seamless loop: breathing (chest/spine), small weight shift,
  subtle arm sway. Exercise actions come in a later phase and use the same rig.

## Glow (owner: glow) — `src/glow.js`, `LD.glow`

`LD.glow.compute(rawWorkouts, templates, now) -> { level: {region: 0..1}, detail: {region: Detail} }`
- Per working set: primary muscle credit 1.0, each secondary 0.5, times recency `max(0, 1 - ageHours/72)`.
- Hevy muscle -> regions: `shoulders` split by `deltSplit(title)` (front/side/rear weights summing to 1,
  regex on exercise title: overhead/shoulder press/front raise -> front; lateral raise/upright row -> side;
  reverse fly/face pull/rear delt -> rear; press/fly/dip/push-up -> front; row/pulldown/pull-up -> rear;
  otherwise front .4 side .4 rear .2). `upper_back -> upper_back`, `lats -> lats`, `traps -> traps`,
  `lower_back -> lower_back`, `full_body` -> nothing, `cardio/other` -> nothing; the rest 1:1.
- `level = min(1, credit / 6)` (6 fresh sets = full glow).
- `Detail = { setsWeek /* this Mon-start week, credit-weighted, 1 dp */, lastTrained: Date|null,
  top: [{ title, best /* display string */ }] /* up to 3 exercises hitting it, most recent first */ }`.
- Pure, no DOM; node-testable like model.js.

## Hero (owner: hero) — `src/hero/hero.js` + `src/hero/hero.css`, `LD.hero`

- `LD.hero.mount(el)` once; `LD.hero.update(glow, model, ctx)` on every data change (idempotent).
- Loads three **0.187.0** from `https://cdn.jsdelivr.net/npm/three@0.187.0/` via an inline import map
  (`three`, `three/addons/`), with dynamic `import()` so a failed load never breaks the cards.
- Renders into a fixed full-viewport layer behind the page (`#hero-stage`). First screen = figure,
  headline 2×2 over its lower edge. On scroll: figure stays fixed, fades to ~30% opacity and blurs.
- Look: near-black ground, pale bone figure, flat shading, lime rim light; muscles glow lime by
  `glow.level` (emissive intensity), smooth 400 ms transitions.
- Idle: plays `Idle`, slow turn between front and back (yaw oscillates ±180° over ~24 s with eased holds).
- Tap/click a muscle (only while the hero is in its first-screen state) -> panel with region name,
  sets this week, last trained, top lifts. Keyboard: a visually hidden list of region buttons does the same.
- Pause rendering when off-screen or `document.hidden`; under `prefers-reduced-motion` render one static
  front pose (no idle, no turn), glow still applies.
- Must render nothing broken with no WebGL, no network, or no .glb: the page simply has no figure.
