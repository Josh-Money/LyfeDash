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
  subtle arm sway. Exercise actions are added in Phase 3 (below) on the same rig.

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

---

# Phase 3 — new-workout overlay + exercise animations contract

Read `SPEC.md` → "New-workout overlay" and "Exercise animations" first. Phase 3 reuses the Phase 2 figure,
rig and renderer: the overlay asks the hero to **perform**. It never builds a second three.js scene.

## Files added or changed

```
assets/stage.json        patterns, variants, prop placement, cameras: the single source both Blender
                         and the page read (owner: anim)
blender/build_hero.py    + exercise actions and grip empties in assets/hero.glb (owner: blender)
blender/build_props.py   new: builds assets/props.glb (owner: blender)
assets/props.glb         equipment props; build wraps it as base64 in dist/props.json
src/anim.js              LD.anim: exercise -> pattern/variant matching, rep timing (owner: anim)
src/glow.js              + LD.glow.regionsFor (owner: glow)
src/hero/hero.js         + stage mode, perform(), props loading (owner: hero)
src/overlay/overlay.js   LD.overlay: the full-screen replay (owner: overlay)
src/overlay/overlay.css
src/data.js              + seen and overrides callbacks, overrides persistence (owner: data)
src/cards/history.js     + Replay button per recent session (owner: cards)
src/main.js, build.mjs, scripts/check-dist.mjs   wiring, props.json, stage inline (owner: shell)
test/anim.test.mjs       matching table below + timing curves
```

Build order: `stage.json` first (it is the seam). Then blender, anim, glow, data in parallel. Then hero and
overlay. Then shell wiring and the browser smoke test.

## Patterns (`assets/stage.json`)

Each pattern is one Blender action of the same name. **Variants only change props, never the body**;
an exercise that needs a different body position falls back to the closest pattern (accepted limitation).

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
- Placements are authored together with the poses: Blender reads `stage.json` to put the props in its
  scene, so hands meet bars and the body meets benches. Change a placement → re-pose and rebuild.

## Actions in `assets/hero.glb` (owner: blender)

- One action per pattern, named exactly as the table. `Idle` is unchanged.
- **2.0 s, three keys, LINEAR interpolation**: `t=0` = *contracted* pose (end of the lift, where the
  lowering starts: lockout for presses, curled for curls, chin over bar for pull-ups, hands together for
  flys); `t=1` = *stretched* pose (other end of the range); `t=2` = copy of `t=0`.
  So `0→1` is always the eccentric and `1→2` the concentric. The page does the easing (below); do not
  bake extra keys.
- **Every bone is keyed in every key** (rotation), so switching actions never inherits a stale pose.
  `hips` may also key location (and rotation) to lie down, sit, hang or plank; other bones rotation only.
  Feet/seat/hands must meet the props at both keys within ~1 cm.
- Grip empties: `x__grip__L` and `x__grip__R`, parented to `hand.L/R`, at the centre of the closed palm,
  local +X along the grip axis (pointing out of the thumb side). Hands are modelled closed enough to hold a bar.
- Budget: hero.glb **≤ 330 KB** (raised from 300 KB for the actions) and still ≤ 6k triangles. Each action
  costs ~3.7 KB, mostly the JSON for its 20 channels (19 bone rotations + hips translation); the file is
  near the limit, so new actions need space found elsewhere first. Samplers omit `interpolation`
  (LINEAR is the glTF default).
- Preview: `--preview-action <Name>` renders the `t=0` and `t=1` poses from the pattern's camera with its
  default-variant props loaded from `assets/props.glb`, so contact can be checked by eye.

## `assets/props.glb` (owner: blender) — `blender/build_props.py`

- Same rules as the figure: glTF binary, Y-up, metres, flat-shaded faceted low-poly, no textures,
  **≤ 3k triangles, ≤ 120 KB**. Material `prop` (the page recolours it).
- One root object per prop, named `p__<prop>`: `bench_flat, bench_incline, bench_seat, bench_seat_low,
  cable_stack, dip_bars, pullup_bar, barbell, dumbbell, handle, handle_v, bar_short, bar_long, rope`.
- Fixed props: origin on the floor at the point `stage.json`'s `at` refers to, facing +Z like the figure.
  `cable_stack` has child empties `x__pulley_high`, `x__pulley_mid`, `x__pulley_low` at the pulley exits.
- Held props: origin at the grip centre, grip axis along local X. Two-hand props: origin at the bar's
  centre, bar along X (the page places it at the midpoint of the two grip empties, X along L→R).
  The other two axes: one-hand props take the grip empty's full orientation; two-hand props keep local +Y
  as close as possible to the forearms' average "up" (the hand bones' +Y) after aligning X. Cable clips on
  held props point local +Y (bars, rope) or +Z (handle, handle_v); they are decoration, the cable line is
  drawn to the prop origin.
- Fixed-prop origins (where `at` points) are recorded in each prop's `axis` note in `stage.json`.
- `node build.mjs` writes `dist/props.json` = `{ "format": "glb-base64", "glb": "<base64>" }`, exactly like
  `hero.json`; `check-dist` checks it byte for byte. The page fetches it lazily the first time the stage opens.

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

## Glow addition (owner: glow)

`LD.glow.regionsFor(template /* or null */, title) -> { region: weight }`: primary 1.0, each secondary 0.5,
shoulders split by `deltSplit(title)`, clamped to 1, same mapping as `compute`. `compute` uses it internally
so the two never drift. No template → `{}`.

## Hero additions (owner: hero)

```js
LD.hero.stage(on: boolean) -> Promise<boolean>
  // true: figure "steps forward": blur and fade go away, backdrop dims to near-black, figure moves
  //   toward the camera over 600 ms, idle turn stops, rest glow hidden, region tap disabled.
  // false: reverse over 600 ms, back to the scroll-driven hero state, Idle + turn resume.
  // Resolves false (and does nothing) when there is no figure: the overlay then runs text-only.
LD.hero.perform(spec | null) -> Promise<void>
  // spec = { pattern, variant, regions: { region: weight } }. null = stand in Idle on the stage, no props.
  // Swap: figure + props fade out 200 ms, swap action/props/camera, fade in 300 ms. No pose blending.
```

- Props load on the first `stage(true)` (fetch `props.json`, decode, `GLTFLoader.parseAsync`); while they
  load, or if they fail, `perform` plays the action without props.
- Camera presets frame the union of the figure's bounds at both keys plus the props, with 10% margin.
  front = figure yaw 0, side = 90° (viewer sees the figure's left), three_quarter = 35°, back = 180°.
- During a rep: drive the action with `mixer.setTime(LD.anim.rep(clock).actionTime)` (no `update`).
  Each region in `regions` glows at `weight × (0.35 + 0.65 × pulse)`; other regions 0.
- Reduced motion: `stage(on)` is instant both ways (no move toward the camera, no fade or blur transition;
  backdrop dims at once); no rep loop; hold the `t=0` pose; glow steady at `0.8 × weight`; swaps are instant.
- Same pause rules as Phase 2 (off-screen, `document.hidden`).

## Overlay (owner: overlay) — `src/overlay/overlay.js` + `overlay.css`, `LD.overlay`

```js
LD.overlay.mount(el)
LD.overlay.update(model, { seen: string[] | null, overrides, templates }, ctx)   // every data change, idempotent
  // templates: the same map LD.data hands to onWorkouts ({ [templateId]: { title, primary, secondary, equipment } });
  // the overlay looks up templates[exercise.templateId] for LD.anim.match and LD.glow.regionsFor (missing -> null)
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
   `ctx.fmt`, bodyweight shows reps only), lime **PB** badge if `exercise.pb`. Calls `LD.hero.perform` with
   `LD.anim.match(...)` and `LD.glow.regionsFor(...)`; `pattern: null` → `perform(null)`.
3. Summary: total volume (`ctx.fmt.kg(workout.volume)`), new PBs (exercises with `pb`, headline value from
   `model.exercises`), pinned goals with progress bars (`model.goals.pinned`), and `+N more sessions since you
   last checked` when `N > 0` (not on replay). Closes itself after 6 s or on tap; the dashboard fades back in.

**Controls.** Auto-advance every 4 s. Tap or swipe left = next, swipe right = previous. Skip closes from
any screen (and marks seen). Pause/play button (auto-advance must be pausable: WCAG 2.2.2). Opening the
override picker pauses too. Keyboard: → / Space next, ← previous, Esc = Skip.

**Override picker.** Small text button "Wrong move?" on exercise screens opens a list of
`LD.anim.patterns()` labels plus "Automatic". Choosing one calls `LD.data.overrides.set(templateId,
pattern | null)` and re-performs immediately. Keyed by `templateId`, so it applies to every session.

**Rules.** Full-screen `<dialog>` (`showModal`, focus starts on Skip, focus returns to the opener on close),
exercise changes announced with `aria-live="polite"`. Overlay panels sit over the stage on dark translucent
panels; the figure stays visible above them in the upper part of the screen. Lime only for the PB badge,
goal progress and muscle glow. All data via `textContent`. Works at 360 px wide. Works with no figure
(text-only screens, same timing).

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
