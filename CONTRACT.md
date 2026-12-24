# LyfeDash contract

How the parts fit together today: rules, shapes and seams that are not obvious from one file. `SPEC.md` says what the product does, `SIGNUP.md` covers the first-run flow and `RESTYLE.md` the look. When this file and the code disagree, the code and its tests are right: fix this file in the same change.

**(Claude decision)** marks a rule the user has not confirmed. It is in force, but easy to change if they ask.

## Repo layout

```
src/
  App.tsx                 pages, pop-up order, theme, nav
  cards/*.tsx             one component per card or page; its pure helpers sit beside it in *.logic.ts (tests import those)
  components/             header, side nav, settings, onboarding, backgrounds; components/ui/ holds adapted 21st.dev pieces
  gainlings/              sprites.ts (pixel data and drawing), Gainling.tsx, rules.ts (display helpers only)
  lib/                    data.ts (API client, demo), model.ts (workouts -> Model), types.ts (State), useLyfe.ts, route.ts
supabase/
  config.toml             every function has verify_jwt = false (we use our own sessions)
  migrations/             the schema; add a new file, never edit one that has been pushed
  functions/
    _shared/engine/*.mjs  pure rules: common, overload, ranges, routine, compounds, xp
    _shared/*.ts          hevy (client), store, sync, pipeline, routine_write, range_plan, compounds_write, session, forget
    oauth/ webhook/ api/ sync/   the four edge functions
scripts/                  seed.mjs (demo State), check-*.mjs, deploy-*.mjs, sprite-remodel/ (sprite generator)
test/                     *.test.mjs (Node), browser/ (Playwright), fixtures/ (hand-made, never real user data)
data/, scratch/           git-ignored; data/ holds real Hevy data: never commit it or embed it in the page
```

**Engine module format:** each `.mjs` file is plain ES modules with no dependencies. It may import only other files in `_shared/engine/`, through relative `./x.mjs` paths. Node tests, the seed script and the Deno functions all import the same file, so there is no copy and no build step. The engine never touches the network, the clock or randomness: `now` is always passed in. The browser does not load the engine; the few rules it needs are mirrored in `src/gainlings/rules.ts`, and tests check that the two agree.

**Local back end:** `npx supabase start` (needs Docker), then `npx supabase functions serve --env-file <file>`. On Windows the CLI needs `supabase/.temp/start-secrets/supabase_edge_runtime_LyfeDash/env/` to exist first. Build the page against it with `LD_API_BASE=http://127.0.0.1:54321/functions/v1` and `LD_APP_ORIGIN=http://localhost:5100`.

## Hevy API facts

From `https://developers.hevy.com/openapi.json`, `/authentication` and `/rate-limits`, read on 2026-12-15, plus what live runs showed.

- **Base:** `https://api.hevyapp.com`, header `Authorization: Bearer <access_token>`.
- **Paging:** `page` starts at 1. Responses carry `page_count`. `pageSize` max is 10 for workouts, workouts/events and routines, and 100 for exercise_templates.
- **Set `type`:** `warmup | normal | failure | dropset`.
- **Template:** `{ id, title, type, primary_muscle_group, secondary_muscle_groups[], equipment, is_custom }`.
  - `type`: `weight_reps | reps_only | bodyweight_reps | bodyweight_assisted_reps | duration | weight_duration | distance_duration | short_distance_weight`.
  - `equipment`: `none | barbell | dumbbell | kettlebell | machine | plate | resistance_band | suspension | other`. Cables come under `machine`.
  - Muscle groups: `abdominals shoulders biceps triceps forearms quadriceps hamstrings calves glutes abductors adductors lats upper_back traps lower_back chest cardio neck full_body other`.
- **Routine GET:** `{ id, title, folder_id, updated_at, created_at, exercises: [{ index, title, rest_seconds, notes, pinned_notes: [{id, content, created_at}], exercise_template_id, superset_id, sets: [{ index, type, weight_kg, reps, rep_range: {start, end} | null, distance_meters, duration_seconds, custom_metric }] }] }`.
  - **`rep_range` is per set, not per exercise.**
  - Pinned note ids change on every routine update.
- **Routine PUT body:** `{ routine: { title, folder_id, notes, exercises: [{ exercise_template_id, superset_id, rest_seconds, pinned_notes: [{content}], notes, sets: [{ type, weight_kg, reps, distance_meters, duration_seconds, custom_metric, rep_range }] }] } }`.
  - It is a full replace of the exercise list.
  - `rep_range: null` is rejected with 400 "Expected object, received null" (found live 2026-12-17). A set with no range leaves the key out.
  - `pinned_notes` replaces all notes, and `[]` deletes them. `notes` is ignored when `pinned_notes` is sent.
  - The body has no `index`, `title` (of an exercise) or `id`.
  - **Unverified:** GET has no routine-level `notes`, but PUT accepts it. Whether leaving it out wipes routine notes is not known.
  - **Links** (not documented by Hevy): `https://hevy.com/routine/<routine id>` opens the routine in the phone app (user checked, 2026-12-22). Hevy's website looks that path up by a short id the API does not return, so on a computer use `https://hevy.com/edit-routine/<routine id>` (signed in).
  - Single routines can come wrapped as `{ routine: R }` or `{ routine: [R] }`; `unwrap` in `routine_write.ts` accepts every form.
- **Workout:** `{ id, title, routine_id | null, description, start_time, end_time, updated_at, created_at, exercises: [{ index, title, notes, exercise_template_id, superset_id, sets: [{ index, type, weight_kg, reps, distance_meters, duration_seconds, rpe, custom_metric }] }] }`.
- **Events:** `GET /v1/workouts/events?since=<ISO>&page&pageSize`. Returns `{ page, page_count, events: [{type:'updated', workout} | {type:'deleted', id, deleted_at}] }`.
- **OAuth:**
  - Authorize at `https://hevy.com/oauth/authorize?client_id&redirect_uri&state`. A declined consent comes back as `error=access_denied`.
  - The code is single use and expires after 10 min.
  - Token endpoint: `POST https://hevy.com/api/token`, form-encoded.
    - Code exchange: `grant_type=authorization_code&code&client_id&client_secret`.
    - Refresh: `grant_type=refresh_token&refresh_token&client_id&client_secret`.
  - The exchange returns `{access_token, token_type, expires_in: 3600, refresh_token, user_id, username, profile_pic}`. A refresh returns no `user_id`, `username` or `profile_pic`.
  - Refresh tokens are single use: save the new one before using the new access token, and never refresh the same token from two places at once.
- **Webhook:**
  - Hevy POSTs `{type:'workout.created', workoutId, userId}` with header `Hevy-Signature: sha256=<hex HMAC-SHA256(raw body, client secret)>`.
  - Hevy wants a `200` within 5 s. Anything else, **including other 2xx**, is retried after 1, 5 and 15 min.
  - **If the last retry fails, Hevy removes our webhook URL.**
  - Redirects are not followed.
- **Rate limits:**
  - These are fixed windows that start with the first request.
  - All requests: 1,000 per 5 min per IP, shared by all our users.
  - `PUT /v1/routines/{id}`: 20 per 5 min per account, shared with the user's other apps.
  - A 429 has an empty body and no Retry-After header.
- **Scopes:** `read-workout read-routine modify-routine read-exercise`. Open question for the user: add `read-profile` (`GET /v1/user/info` → `weight_unit: kg|lbs`) so lbs users see lbs.

## Shared definitions (`common.mjs`)

- `WORKING_TYPES = ['normal', 'failure']`.
- `workingSets(sets)`: sets whose type is in `WORKING_TYPES` and whose `reps > 0`, in order.
- `isDumbbell(template)`: `equipment === 'dumbbell'`, or `/\(Dumbbell\)/` in the title.
- `isAssisted(template)`: `type === 'bodyweight_assisted_reps'`. Lower weight is better.
- `isWeighted(template)`: `type` is `weight_reps` or `bodyweight_assisted_reps`.
- `isRepsOnly(template)`: `type` is `reps_only` or `bodyweight_reps`. `isSupported` = weighted or reps-only. Every other type is **unsupported**: no targets, no XP.
- `top(sets, template)`: the best working weight. That is the max `weight_kg` (null counts as 0), or the min for assisted. `repsAtTop`: the sum of reps over working sets at that weight (±0.01).
- `progressed(prev, cur, template)` is the **"target hit"**. It is true when:
  - (weighted) `top` is better by > 0.01, or `top` is equal and `repsAtTop(cur) > repsAtTop(prev)`; or
  - (reps-only) the total working reps grew.
  - It is false when either session has no working sets, or the template is unsupported. Engine stalls and XP both use this single definition.
- A session that adds weight counts as progress even with fewer reps. So the rep drop right after a weight jump never counts toward a stall. This is how the spec's "no added rep or weight" stall rule is read.
- `sessionsFor(workouts, templateId)`: one entry per workout containing the template, newest first by `start_time`. Each entry is `{ workoutId, start, routineId, sets }`. If the exercise appears twice in one workout, its sets are joined in order.
- `GROUP_OF` maps a Hevy muscle to a Gainling id:
  - chest → `chest`.
  - lats, upper_back, lower_back, traps → `back`.
  - shoulders → `shoulders`.
  - biceps, triceps, forearms → `arms`.
  - quadriceps, hamstrings, glutes, calves, adductors, abductors → `legs`.
  - abdominals → `core`.
  - neck, cardio, full_body, other → none.
- `round2(n)` = round to 0.01 kg.
- `fmtKg(n)`: a number with no trailing `.0`, for example `82.5` and `80`.

## Overload engine (`overload.mjs`)

```js
export const JUMP_KG = { barbell: 2.5, dumbbell: 2, machine: 2.5, plate: 2.5, kettlebell: 4 } // combined kg; others 0. kettlebell (Claude decision)
export function jumpFor(template, override)   // override: { jump_kg } | null -> combined kg. Assisted: -abs(jump), default -2.5 (Claude decision). 0 = no weight progression
export function stallCount(sessions, template, sinceISO) // consecutive non-progressed sessions counted from newest, only sessions with start > sinceISO (null = no cutoff); each needs a predecessor to compare
export function planExercise({ routineExercise, exerciseIndex, template, sessions, override, stallResetAt, workoutId, seenBefore, openPrompt }) -> Plan
export function deloadSets(routineExercise, template, override, performedSets) -> Target[] | null // performedSets supply a weight the routine set lacks
export function planRoutine({ routine, workout, workouts, templates, exerciseSettings, openPromptTemplateIds }) -> RoutinePlan // uses only workouts with start_time <= workout.start_time
export function setupTargets({ routineExercise, exerciseIndex, template, sessions, override }) -> Target[] // starting targets, see "Rep ranges"
export function setupPlan({ routine, workouts, templates, exerciseSettings, templateIds? }) -> [{ exerciseIndex, templateId, targets, stall: { count, deload, workoutId } | null }]
```

```js
Target = { setIndex /* routine set index */, weight_kg /* combined kg or null */, reps }
Plan = { exerciseIndex, templateId,
  status: 'add_weight' | 'progress' | 'at_top' | 'stall' | 'skip',
  reason?: 'not_in_workout' | 'no_range' | 'mixed_ranges' | 'unsupported_type' | 'no_weight' | 'duplicate' | 'open_prompt',
  targets: Target[],         // empty unless add_weight | progress
  summary: string | null,    // change-log text, see below; null unless add_weight | progress
  stall?: { count, deload: Target[] | null } }  // deload null when jump is 0
RoutinePlan = { routineId, workoutId, plans: Plan[] }   // one Plan per routine exercise, in routine order
```

The pipeline does not use these rules for an exercise that an enabled Compounds block writes in that routine (see "Compounds").

**Rules, in order, for each routine exercise `E` (by index):**
1. The same `exercise_template_id` already appeared earlier in the routine → `skip/duplicate`.
2. The template is unsupported → `skip/unsupported_type`.
3. The template is not in this `workout` → `skip/not_in_workout`. Only exercises done today get new targets.
4. The template has an unresolved prompt (`openPromptTemplateIds`) → `skip/open_prompt`.
5. Range: take `E`'s working-type sets (from routine sets, by `type` only, since routine reps may be null). If none has a `rep_range` with both `start` and `end`, give `skip/no_range`. If some lack a full range or their ranges differ, give `skip/mixed_ranges`. `needsRange` is true for both cases, so the user always gets a setup or new-exercise prompt for them. Otherwise `[start, end]` is the range.
6. Stall: `stallCount(sessions, template, stallResetAt) >= 3` → `stall`, no targets, with `deload` from `deloadSets`.
7. Take `P` = the working sets of the newest session (`planRoutine` and `setupPlan` read only workouts whose `routine_id` is the routine's id, plus the workout being planned: the same lift in two routines progresses on its own), and `R` = the routine working-type sets. Match them by position; a missing `P[i]` counts as reps 0.
   - Each set has its own base weight: `base[i] = R[i].weight_kg ?? P[i].weight_kg`. Every later rule works per set.
   - Weighted, with any base null → `skip/no_weight`.
8. **All at the top:** for every `i`, `P[i].reps >= end`. For weighted templates, `P[i].weight_kg` must also be at least `base[i]` (at most, for assisted), within ±0.01. Reps-only templates skip the weight check.
   - `jump != 0` → `add_weight`: target `i` is `round2(base[i] + jump)`, reps `start`.
   - `jump == 0` → `at_top`: no targets. The UI suggests adding load or raising the range.
9. **Otherwise** → `progress`.
   - Weights stay at base. The reps for each set are `clamp(P[i].reps, start, end)`.
   - **A set done below the range** (`P[i]` present, `P[i].reps < start`) builds up from what was done, not from `start`:
     - Up to `BELOW_CLOSE` (2) reps short: weight `base[i]`, reps `P[i].reps + 1`.
     - Further short (weighted, not assisted, `jump != 0`): weight `dropFor(P[i].weight_kg, P[i].reps, start, |jump|)`, reps `start`. `dropFor` takes the Epley one-rep max `w × (1 + reps/30)`, the weight that predicts `start` reps from it, rounded down to a multiple of `|jump|`; if no lighter step above 0 fits, the set keeps `P[i].reps + 1` at `base[i]`. The summary adds `, set N <before> → <after> <unit>` per set that drops.
     - When any set is below the range, that is the progression: no other set gets a rep.
   - Otherwise the set with the lowest raw (unclamped) `P[i].reps` (the first on a tie) gets `clamp(P[i].reps + 1, start, end)`.

**`deloadSets`:**
- Weight `i` is `base[i] × 0.9`, rounded down to a multiple of `|jump|`. For assisted, it is `base × 1.1` rounded up.
- Reps are `start`.
- Returns `null` when the jump is 0.

**Summaries:** weights go through `fmtKg`. Dumbbells show per hand: combined ÷ 2, with the `kg/hand` unit.
- add_weight: `Bench Press (Barbell) 80 → 82.5 kg, you hit 3×8`. The weights are top before → top after; `3` is the number of working sets and `8` is `end`.
- progress: `Bench Press (Barbell) 80 kg: 8, 7, 7 → 8, 8, 7 reps`. The left side is the routine's current reps (`?` for null), the right side the targets. Bodyweight: `Pull Up: 8, 8, 8 → 10, 10, 10 reps`.
- `deloadSummary(...)` (exported; used when the user picks deload): `Squat (Barbell) deload 100 → 90 kg, reps back to 3`.
- `rangeSummary(...)` (exported): `Iso-Lateral Row (Machine) 10–14, targets 13, 12, 12`, plus ` @ 60 kg` when the weight changes.
- undo (built by the API): `Undid: <original summary>`.
- undo of a deleted workout: `Undid (workout deleted): <original summary>`.

## Rep ranges (`ranges.mjs`, `range_plan.ts`)

**Ranges live in LyfeDash; Hevy gets fixed reps.** With a `rep_range` on a set, the Hevy app shows the range and hides `reps`, so targets would be invisible. Routine writes never touch logged workouts (there is no `modify-workout` scope).

```js
export const DEFAULT_RANGE = { start: 8, end: 12 }
export function needsRange(routineExercise, template) // supported template AND (some working-type set lacks a full rep_range, OR they differ)
export function inferRange(templateId, workouts)      // always 8–12, basis 'default' (user decision, 2026-12-17)
export function setupCard(routine, workouts, templates) // { routineId, title, rows: [{ exerciseIndex, templateId, title, start, end, basis }] } rows only for needsRange
export function newExercises(routine, seenTemplateIds, templates) // templateIds now in routine, not in seen, and needsRange
export function rangesInHevy(routine)                 // { [templateId]: {start, end} } where every working set carries one identical full range
export function withRanges(routine, stored)           // deep copy with { ...stored, ...rangesInHevy } laid over the working sets
```

- Ranges are stored per exercise in `routines.ranges`, `{ [exercise_template_id]: {start, end} }`. An exercise that appears twice in one routine shares one range; setup rejects two different ones with `400 conflicting_ranges`.
- Every normal-rule write sets fixed `reps` (and `weight_kg` where the plan changes it) and clears `rep_range` on the sets it changes. Other sets are left exactly as they are.
- **Hevy wins:** a full range found on a routine read from Hevy was put there by the user, because our own writes clear it. It replaces the stored one. The user's choice in LyfeDash wins over both at the moment they save it.
- The engine reads ranges from the overlaid copy (`withRanges`). Changes are always built against the raw Hevy GET, so `before`, conflict checks and undo match what is really in Hevy.
- `State.routines[].data` is the overlaid routine.

**Starting targets** (setup, a new-exercise range, a stall "change range", a range edited in Settings or in Hevy) come from the user's last session, not the bottom of the range:
- The engine plans from the newest session of that routine as if it had just ended, using the weights lifted in it. `progress` or `add_weight` gives its targets.
- Any other result with history (stall, at the top with no jump, no weight): last session's reps clamped into the range, routine weight unchanged.
- No history: `reps = start`, weight unchanged. Unsupported types get no targets.
- A stalled exercise still gets those held targets, and its stall card opens at once. Answering a stall with a new range does not open another.
- When the routine is already on, only exercises whose range changed are re-planned, so a save leaves the others' targets alone.

## Routine round trip (`routine.mjs`)

```js
export function toPutBody(routineGet)        // exact PUT shape; see mapping
export function changesFromPlan(routineGet, plan)   // Change[] for add_weight/progress targets, only where a value differs
export function changesFromTargets(routineGet, exerciseIndex, templateId, targets) // Change[]; after.rep_range is always null
export function changesFromSets(routineGet, exerciseIndex, templateId, working, warmups?) // [] or one SetsChange; used by Compounds
export function applyChanges(routineGet, changes, mode /* 'forward' | 'undo' */) -> { body, applied: Change[], conflicts: Change[] }
```

```js
Change = { exerciseIndex, templateId, setIndex,
  before: { weight_kg, reps, rep_range }, after: { weight_kg, reps, rep_range } }  // full triple each side; rep_range {start,end} | null
SetsChange = { kind: 'sets', exerciseIndex, templateId,
  before: [{ type, weight_kg, reps, rep_range }], after: [...] }  // the exercise's whole set list; may change the number of sets
```
A `Change` has no `kind`; a `SetsChange` has `kind: 'sets'`. Both go in the same `diff` array.

**Mapping (`toPutBody`):**
- **Routine:** copy `title` and `folder_id`. Copy `notes` only if the GET object has the key (see "Hevy API facts").
- **Exercise:** copy `exercise_template_id`, `superset_id` and `rest_seconds`.
  - If `pinned_notes` is a **non-empty** array, send `pinned_notes: [{content}]` and leave out `notes`.
  - Else, if `notes` is a non-empty string, send `notes` and leave out `pinned_notes`. An empty `pinned_notes: []` is never sent next to a non-empty `notes`, because Hevy would read it as "delete all notes".
  - Else, send neither.
- **Set:** copy `type`, `weight_kg`, `reps`, `distance_meters`, `duration_seconds` and `custom_metric`; missing keys become `null`. `rep_range` is copied when set and left out otherwise, because Hevy rejects `null`.
- Drop every `index`, `id`, `title` (exercise), `created_at` and `updated_at`.
- Exercise and set order is kept. `toPutBody(get)` changes nothing else.

**`applyChanges`:** work on a fresh GET.
- A change applies only when the exercise at `exerciseIndex` still has `templateId`, the set at `setIndex` exists, and its current triple equals `before` (forward) or `after` (undo). Weights compare within ±0.01. Ranges compare by `start` and `end`.
- Anything else is a **conflict**: it is skipped and reported, never forced. This is how edits made in Hevy survive.
- The undo of a change set is the same Changes applied in `undo` mode.
- A `SetsChange` applies only when the exercise's current set list (type, weight, reps, rep_range, compared the same way) equals `before` (forward) or `after` (undo). It then replaces the whole set list, so the number of sets can change. Any other state is a conflict.

**`changesFromSets(routineGet, exerciseIndex, templateId, working, warmups?)`:**
- `working` is the new list of working sets, `[{ weight_kg, reps, rep_range? }]`, of any length. Each becomes type `normal`.
- Non-working sets (warm-ups, drop sets) are kept where they were: those before the first working set stay before it, the rest stay after. When `warmups` is given, it replaces the ones before the first working set.
- It returns `[]` when the exercise is missing, the template does not match, or the list is already equal. Otherwise it returns one `SetsChange`.

## Compounds (`compounds.mjs`, `compounds_write.ts`)

Training blocks for squat, bench and deadlift. The block owns the lift's sets in Hevy and replaces the normal overload rule for it. All numbers are kg. The engine is pure (`now` is passed in).

```js
export const LIFTS = ['squat', 'bench', 'deadlift']
export const STEP_KG = { bench: 2.5, squat: 5, deadlift: 5 }   // added to the max after each finished block
export const ROUND_KG = 2.5                                    // every written weight is rounded down to this, minimum 2.5
export const BARBELL = { bench: 'Bench Press (Barbell)', squat: 'Squat (Barbell)', deadlift: 'Deadlift (Barbell)' }
export const WAVE = [{ reps: 5, pct: 0.8 }, { reps: 4, pct: 0.85 }, { reps: 3, pct: 0.9 }, { reps: 5, pct: 0.7 }] // weeks 1-4
export const BACK, LIGHT               // back-off and light-day sets per week, see weekSets
export const BAR_KG = 20
export function liftOf(template)        // the lift whose BARBELL title equals template.title, else null
export function e1rm(weight, reps)      // Epley: reps 1 -> weight; else round2(weight * (1 + reps/30))
export function roundDown(kg)           // down to a multiple of ROUND_KG
export function startMax(workouts, templateId, routineId, now) // best e1rm or null
export function pickHeavy(workouts, templateId, now)           // routine id or null
export function weekSets({ focus, week, max, day, routineWorking }) // [{ weight_kg, reps } | null]
export function warmupSets({ lift, week, max, day })          // [{ weight_kg, reps }]
export function afterSession(block, performedWorking, day)     // { block, outcome }
export function projection({ max, goalKg, goalDate, lift, now })
export function handBack(layout, max, maxAtSave)               // [{ weight_kg, reps }]
```

**Block** (one per user and lift): `{ lift, templateId, focus: 'very' | 'slightly' | 'inline', heavyRoutineId, max, maxStart, week: 1..4, misses: 0 | 1, goalKg, goalDate, layout, enabled }`.
- `max` is the estimated one-rep max the week is built from. `maxStart` is its value at the start of the block.
- `layout` is `{ max, routines: { [routineId]: [{ weight_kg, reps }] }, maxes: { [routineId]: number }, warmups: { [routineId]: [{ weight_kg, reps }] } }`: the lift's working sets in each routine the block writes, saved before the block first wrote there. `maxes` holds the block's max when each routine was saved (a routine added later, e.g. a light day after a focus change, has its own); hand-back scales from it, falling back to `max` for older rows.

**Set-up values:**
- A lift is a barbell exercise picked from the user's routines. One exercise per lift. `compoundCandidates` offers the barbell templates whose title contains the lift name; the exact `BARBELL` title is `prefill`.
- `startMax`: the best `e1rm` over working sets with weight > 0 and 1 to 10 reps, in workouts of the last 6 weeks of the heavy routine (`routine_id` equal), or of any routine when the routine is null. `null` when there are none.
- `pickHeavy`: over the last 4 weeks, only workouts with a `routine_id`. The routine whose session had the heaviest working set wins; on a tie, the newer session. `null` when there are none.

**`weekSets`** (a `day` of `'heavy'` or `'light'`; `deload` = week 4; `top` = `WAVE[week-1]` at `max × pct`, every weight through `roundDown`):
- `back` (`BACK`): weeks 1–4 are 5 reps at 72%, 4 at 76%, 3 at 80%, 5 at 60%; `very` does 3, 3, 2, 2 of them.
- **Light day** (`LIGHT`, any focus, only written for `very`): 3 × 5 at 70%, 3 × 5 at 72%, 3 × 4 at 75%; deload 2 × 5 at 60%.
- **Heavy day, `very`:** `top`, then the week's `back` sets. Week 4 `top` is 5 reps at 70%.
- **Warm-ups** (`warmupSets`, `very` / `slightly` heavy days and light days): the empty bar × 8 (not for deadlift), then 40% × 5, 60% × 3, 75% × 2, 85% × 1 of max, keeping only steps at least 5 points under the day's first working set and above the step before. They replace the routine's warm-ups before the first working set; the user's own warm-ups are saved in `layout.warmups` and come back on hand-back.
- Why: 1 top set + 2–3 back-offs is the tested template, strength gains flatten fast with more sets, and every studied protocol ramps over several warm-up sets (see `reports/Compound lift set structure.md`).
- **Heavy day, `slightly`:** `top`, then `back` for the rest, keeping the routine's working-set count (at least 1 set in all).
- **Heavy day, `inline`:** one entry per routine working set, `null` except the heaviest set (the first on a tie; the last set when no set has a weight), which gets `top`. A `null` set is left as it is in Hevy.

**`afterSession(block, performedWorking, day)`:** a light day changes nothing (`outcome: 'none'`). On a heavy day, the target is `roundDown(max × pct)` for the week's `WAVE` entry. It is hit when any performed working set has weight at least the target (±0.01) and reps at least the target reps. Week 4 always counts as hit. Outcomes:
- `advance`: hit in weeks 1-3. `week + 1`.
- `new_block`: hit in week 4. `max = maxStart + STEP_KG[lift]`, `maxStart = max`, week 1, misses 0.
- `repeat`: first miss in the block (`misses` 0). `misses = 1`, same week.
- `reset`: second miss. `max` = the lower of the current `max` and the best `e1rm` over the performed sets with weight > 0 (or `roundDown(max × 0.9)` if there are none); `maxStart = max`, week 1, misses 0.
- `misses` is cleared only by `new_block` and `reset`; an `advance` after a miss keeps it.

**`projection`:** with no `goalKg`, everything is `null` and `reached` is `false`. Otherwise `reached = max >= goalKg`; `blocksNeeded = ceil((goalKg - max) / STEP_KG[lift])` (0 when reached); `weeksNeeded = blocksNeeded × 4`; `weeksLeft` = whole weeks from `now` to `goalDate` (null without a date); `onTrack = weeksNeeded <= weeksLeft` (null without a date). The goal never changes the block: it is only tracked.

**`handBack(layout, max, maxAtSave)`:** each saved set keeps its reps; its weight becomes `roundDown(weight × max / maxAtSave)` (a null weight stays null).

**Which routines the block writes** (`writtenIn`): the heavy routine, plus, for `very`, every other routine that has the exercise (the light days). For `slightly` and `inline`, other routines keep the normal rule.

**Writes** (`compoundGroup`, `writeWeek`; all through the routine writer):
- One group per routine, kind `compound`, summary `<title> block wk <week>[ light day]: 1×4 @ 102.5 + 3×4 @ 90 kg`. Equal neighbours are merged; `null` sets are left out.
- `inline` uses `changesFromTargets` on the working sets whose entry is not `null`. Every other focus uses `changesFromSets`. So `very` and `slightly` change the number of working sets and write the warm-up ramp; `inline` leaves warm-ups alone.
- No group (so no change row) when the routine already matches or the exercise is not in it.

**Pipeline** (see `processWorkout`, step 3 onward): the exercise of an enabled block is taken out of the normal overload rule (no targets, no stall prompt) in the routines the block writes, except `inline`: there the normal plan still runs and only its changes to the set(s) the block writes (the top set) are dropped; both go in the same routine write. In other routines, the normal rule still applies.
- Under the routine claim, for each block that writes this routine and has the exercise in this workout (working sets, `workingOf`): skip it if a newer session of this routine already did the exercise.
- **Heavy routine:** skip it if `last_heavy_start` is set and this workout's `start_time <= last_heavy_start`, so a workout synced twice moves the block once. Otherwise run `afterSession(block, performed, 'heavy')`, write the new week into this routine, and queue the block for saving with `last_heavy_start = workout.start_time`.
- **Other routines** (`very`): the session changes nothing in the block. The routine is written with the block's current week as a light day.
- After the routine write succeeds, the new `max`, `max_start_kg`, `week`, `misses` and `last_heavy_start` are saved. Then, for `very`, every other routine with the exercise is written as a light day (`writeWeek`, kind `compound`).
- Light-day writes that hit `Busy` or `RateLimited` are skipped (a warning in the log), not queued. A queued retry would run the heavy session again and advance the block twice. The next heavy session rewrites them.
- A `RateLimited` or `Busy` on the heavy write itself queues the `pending_writes` row as usual. The block is saved only after the write.

**Routes** (session required; bodies are JSON):
- `PUT /api/compounds/:lift` `{ templateId, focus, heavyRoutineId?, goalKg?, goalDate? }` sets the block up or changes it. `heavyRoutineId` defaults to the current one, else `pickHeavy`, else the first routine with the exercise. `goalKg` is a number above 0 or null; `goalDate` is `YYYY-MM-DD` after now, or null.
  - First set-up: `startMax` becomes `max` and `maxStart`, week 1, misses 0. The layout is saved from the stored routines before any write.
  - A change of focus or heavy routine rewrites the current week in every routine it writes, with day `heavy` for the heavy routine and `light` for the others. A routine the block no longer writes is handed back first, and removed from the layout. A goal-only change writes nothing to Hevy.
  - Errors: `400 bad_lift`, `bad_focus`, `bad_goal`, `bad_date`, `bad_template` (no stored routine has the exercise, or it is not a barbell exercise with the lift's name in its title), `routine_off` (the heavy routine is switched off in LyfeDash), `bad_heavy` (not a routine with the exercise), `no_history` (no start max); `409 turn_off_first` (the lift is on with another exercise); `503 busy` / `503 rate_limited` as for any routine write.
- `DELETE /api/compounds/:lift` hands the lift back: for each routine in the saved layout, `handBack` at the current `max` over the max that routine was saved at, written as `compound` changes. Then `enabled = false`. The row stays, so a new set-up starts a fresh block. `404 not_found` when the lift is not on.
- `compound` changes cannot be undone or redone (`400 not_undoable`; the UI shows no Undo on them): the block moves on its own schedule, and undoing its sets would leave the block's week and max out of step. Turn the lift off instead.
- Reaching the goal: after each heavy session, if `goalKg` is set and `max >= goalKg`, the pipeline hands every saved routine back (as on DELETE) and sets `enabled = false` only when all succeeded. A Busy / rate-limited hand-back leaves the block on, so the next heavy session retries.
- A PUT always re-runs the week writes for the routines the block writes (no-ops send no PUT to Hevy), and hands back any routine in `layout.routines` the block no longer writes, removing it from the layout only after success. So a retried PUT finishes a write that failed.

## Database (`supabase/migrations/`)

RLS is **on** for every table, with **no policies**: only the service role (inside edge functions) reads or writes. The browser never talks to Postgres.

```sql
users            (hevy_user_id text pk, username text, profile_pic text, created_at timestamptz default now(),
                  first_sync_at timestamptz, last_sync_at timestamptz, sync_started_at timestamptz, events_since timestamptz,
                  tz text not null default 'UTC',
                  xp_since timestamptz not null default now(),   -- only workouts at or after it earn XP, Gains and milestones (SIGNUP.md)
                  onboarding_step text not null default 'grow' check (onboarding_step in ('grow','goal','routines')),
                  onboarded_at timestamptz,                      -- null = the sign-up flow is not finished
                  sync_done int, sync_total int,                 -- first-sync progress; both null outside a first sync
                  goal_history jsonb not null default '[]',      -- [{ goal, fromWeek }], 2–7, a change applies from next Monday
                  cosmetics jsonb not null default '{"owned":[],"equipped":{}}') -- equipped: { [gainlingId]: { [slot]: accessoryId } }
tokens           (hevy_user_id text pk references users on delete cascade, access_token text, access_expires_at timestamptz,
                  refresh_token text, refreshing_until timestamptz, updated_at timestamptz)
sessions         (token_hash text pk, hevy_user_id text references users on delete cascade, created_at, last_seen_at, expires_at)
oauth_states     (state text pk, created_at timestamptz default now())           -- deleted on use; ignored after 10 min
workouts         (hevy_user_id, id text, routine_id text, start_time timestamptz, updated_at timestamptz, data jsonb, pk (hevy_user_id, id))
templates        (hevy_user_id, id text, data jsonb, pk (hevy_user_id, id))      -- only templates the user's workouts/routines reference
routines         (hevy_user_id, id text, data jsonb, updated_at timestamptz, enabled boolean default false,
                  ranges jsonb not null default '{}',            -- { [templateId]: {start, end} }, see "Rep ranges"
                  seen_template_ids text[] default '{}', writing_until timestamptz, pk (hevy_user_id, id))
exercise_settings(hevy_user_id, template_id text, jump_kg numeric, stall_reset_at timestamptz, pk (hevy_user_id, template_id))
changes          (id uuid pk default gen_random_uuid(), hevy_user_id, routine_id text, workout_id text,
                  kind text check (kind in ('target','deload','hold','range','undo','compound')), summary text, diff jsonb /* (Change | SetsChange)[] */,
                  conflicts jsonb default '[]', created_at timestamptz default now(), undone_at timestamptz, undo_of uuid)
prompts          (id uuid pk default gen_random_uuid(), hevy_user_id, kind text check (kind in ('stall','new_exercise','range_setup')),
                  routine_id text, template_id text, workout_id text /* stall: the session behind it */, payload jsonb, created_at timestamptz default now(), resolved_at timestamptz, resolution jsonb)
                  -- unique (hevy_user_id, kind, routine_id, coalesce(template_id,'')) where resolved_at is null
webhook_events   (workout_id text pk, hevy_user_id text, received_at timestamptz default now(), processed_at timestamptz, error text,
                  attempts int not null default 0, claimed_until timestamptz)
pending_writes   (id uuid pk default gen_random_uuid(), hevy_user_id, routine_id text, workout_id text, attempts int default 0, next_try_at timestamptz)
                  -- a retry re-runs pipeline.processWorkout(uid, workout_id); it re-plans on a fresh read
xp_events        (hevy_user_id, key text, kind text check (kind in ('hit','pb','goal','milestone','first','workout','welcome')), gainling_id text,
                  xp numeric not null default 0, gains int not null default 0, at timestamptz, workout_id text,
                  created_at timestamptz default now(), pk (hevy_user_id, key))   -- never updated; deleted only when a workout is deleted (see "Deleted workouts")
rate_windows     (key text pk, window_start timestamptz, count int)
compounds        (hevy_user_id, lift text check (lift in ('squat','bench','deadlift')), template_id text, focus text check (focus in ('very','slightly','inline')),
                  heavy_routine_id text, max_kg numeric, max_start_kg numeric, week int default 1 check (1..4), misses int default 0 check (0..1),
                  goal_kg numeric, goal_date date, layout jsonb default '{}', enabled boolean default true,
                  last_heavy_start timestamptz,   -- start of the newest heavy session counted: a workout synced twice moves the block once
                  started_at, updated_at, pk (hevy_user_id, lift))   -- migration 20261220000000_compounds.sql; RLS on, cascades from users
```
All `hevy_user_id` columns reference `users on delete cascade`.

**RPCs** (security definer, callable by service role only):
- `take_rate(key text, max int, window_s int) returns boolean` increments the count atomically in a fixed window that starts at the first request.
  - Keys: `ip` (max **900** per 300 s, which leaves headroom under 1,000) and `put:<hevy_user_id>` (max **18** per 300 s, headroom under Hevy's 20 because other apps share it). **(Claude decision: both headroom numbers)**
- `claim_refresh(uid text, lease_s int) returns boolean` sets `refreshing_until = now() + lease` only if it is null or in the past.
- `claim_routine(uid text, routine_id text, lease_s int) returns boolean` does the same with `routines.writing_until`. `release_routine(uid, routine_id)` clears it.
- `forget_user(p_uid text) returns void` runs in one transaction: deletes the `users` row (cascading) plus the user's `rate_windows` keys `put:<uid>` and `sync:<uid>`.

**Routine writes are serialized.** Every routine write (pipeline, setup, prompt choice, undo) runs the same steps: claim the routine with `claim_routine(..., 30)`, GET, build changes, `applyChanges`, PUT, insert `changes` (one row per group that applied, or a `hold`), then release (also on error). If the claim is refused, the writer retries every 1 s for up to 5 s. After that, the pipeline queues a `pending_writes` row, and an `api` route returns `503 {error:'busy'}` for the UI to retry. Two writers can never build full-replace bodies from the same read.

## Edge functions

**Sessions:**
- The token is 32 random bytes, base64url. Only `sha256` hex is stored.
- It is sent as header `X-LD-Session`.
- It expires 60 days after the last use (sliding).
- Every `api` route needs a valid session; without one it returns `401 {error:'signed_out'}`.

**CORS:** allow origin `LD_APP_ORIGIN` (env) and headers `content-type, x-ld-session`.

**Env:** `HEVY_CLIENT_ID`, `HEVY_CLIENT_SECRET`, `HEVY_REDIRECT_URI`, `LD_APP_ORIGIN`, `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`. Never log tokens, codes or the secret.

**`hevy.ts`** (`hevy(uid).get(path, query)`, `.put(path, body)`):
- Before every call it takes `take_rate('ip')`; before a routine PUT it also takes `put:<uid>`. If either is refused, it throws `RateLimited`.
- If the access token expires within 60 s, it refreshes first. The refresh:
  1. Runs `claim_refresh`. If another refresh holds the claim, it waits up to 3 s and re-reads the row.
  2. Posts the refresh.
  3. **Saves the new refresh + access token, then** uses them.
- A 401 triggers one refresh and one retry.
- A 429 throws `RateLimited`.
- A refresh rejected with 400/401 **and body `error: "invalid_grant"`** deletes all the user's data (the `users` row, which cascades, plus their `rate_windows` keys; shared as `_shared/forget.ts` `forgetUser`) and throws `Reauth`. Callers treat `Reauth` as "user gone": cron skips the user, the webhook returns 200 and records nothing. Any other 400/401 (e.g. `invalid_client` from a wrong secret) is a plain error and erases nothing.
- Every Hevy GET has a 20 s timeout. Routine PUTs have none: a PUT that timed out after Hevy applied it would leave no `changes` row.

**`oauth`:**
- `GET /oauth/start` stores a random `state`, also sets it in an `HttpOnly` cookie, and returns a 302 to the authorize URL.
- `GET /oauth/callback`:
  1. Check `state` (it must exist, be under 10 min old, and is deleted on use), and that the cookie matches it, so a callback link sent to someone else cannot sign them in.
  2. Exchange the code.
  3. Upsert `users` (`username`, `profile_pic`, `sync_started_at = now()` so the app sees `running` at once) and `tokens`, and create a session. The upsert never names `xp_since`, `onboarding_step` or `onboarded_at`, so a reconnect keeps them; a deleted account that reconnects gets fresh defaults.
  4. Start the first sync with `EdgeRuntime.waitUntil`.
  5. Return a 302 to `LD_APP_ORIGIN/#s=<session token>`. The token goes in the fragment, so it never reaches server logs.
- On `error=access_denied` or a bad state, it returns a 302 to `LD_APP_ORIGIN/#auth_error=<code>`.

**`webhook`:**
1. Read the raw body and verify the signature in constant time. A bad signature gets `401`.
2. Parse the body. Ignore any `type` other than `workout.created`, and any unknown `userId`, with a `200`.
3. Run `insert into webhook_events ... on conflict do nothing`. If the row already existed and has `processed_at`, return `200` and stop. If it exists but is unprocessed, go on to step 4 only if `claimed_until` is null or past (a retry from Hevy reclaims failed work). Otherwise return `200` and stop.
4. Set `claimed_until = now()+2 min` and `attempts = attempts+1`. Return `200` at once. Then run `pipeline.processWorkout(uid, workoutId)` inside `EdgeRuntime.waitUntil`. On success set `processed_at`. On failure set `error` and clear `claimed_until`.
- Never return non-200 after a valid signature, or Hevy will drop the URL. Catch every error.

**`pipeline.processWorkout(uid, workoutId)`:**
1. Fetch the workout and upsert it into `workouts`. Fetch any missing templates. Insert `eventsFor({ workouts: all stored, workoutIds: [workoutId], ... })` into `xp_events`. This runs before the routine check, so ad-hoc workouts earn XP too.
2. If `routine_id` is null, or the routine is not `enabled`, stop.
   - If the routine is not in `routines` at all (created in Hevy after the last sync), GET it, save it off, open its `range_setup` card and stop (same as on first connect).
3. Claim the routine (see "Routine writes are serialized"), then **re-read it** (GET) and save it to `routines`. Merge its ranges ("Hevy wins") and plan on the overlaid copy.
   - Still under the claim, drop from the plan every exercise done in a stored workout of the same routine that started later than this one: that session already set its targets (a queued retry, a late webhook or a back-dated log must not write older targets over them). Exercises the newer session skipped still move on from this one. XP from step 1 stands.
4. Run `planRoutine`. Compounds first: exercises of enabled blocks are planned by the block, not by the plan (see "Compounds"). For every other exercise with a `stall` plan, open a `stall` prompt with `payload = { count, deload, range:{start, end}, title }`.
5. Build changes for each `add_weight`/`progress` plan of the other exercises, plus the block's group for each compound exercise, then `applyChanges(forward)` on the fresh GET.
6. If any change applied, PUT, and insert one `changes` row per exercise with kind `target` (or `compound` for a block), its summary, `diff` and `conflicts`. Then save the advanced blocks and write the light days (see "Compounds").
- On `RateLimited` or `Busy`, insert into `pending_writes` with `next_try_at = now()+5 min`. The sync retries it.

**`sync` (cron):**
- It runs every 3 hours **(Claude decision)**, at a minute picked at random (1–59) when the cron job is created, never on the hour. Users go least recently started first (`sync_started_at` ascending, nulls first; a failed sync clears it). No new user, events page, pending write or webhook event is started once 100 s have passed (edge functions stop at 150 s): a sync cut that way throws `Deadline`, keeps `sync_started_at` and `events_since`, and goes to the back of the next run. For each user it does an incremental sync, then retries due `pending_writes`, then re-runs `processWorkout` for every `webhook_events` row with `processed_at` null, `attempts < 5` and `claimed_until` null or past (claiming it the same way). A transient failure is retried, never skipped for good.
- Every sync sets `sync_started_at` when it starts and `last_sync_at` when it ends.
- **Full sync** (first connect): every page of `/v1/workouts`, every page of `/v1/routines`, then the templates referenced.
  - Up to 3 missing templates are fetched by id; more than that pages the list, then fetches any leftover (custom ones) by id.
  - First it calls `GET /v1/workouts/count` (`{ workout_count }`) and writes `sync_total` (left null if the call fails) and `sync_done = 0`. It writes `sync_done` after each workout page. Both columns are cleared when the sync finishes or fails.
  - Then it inserts `eventsFor` over all workouts (no `workoutIds` limit, `xpSince = users.xp_since`) into `xp_events`. Workouts before `xp_since` earn nothing, so a new user starts at level 1; the XP history is not replayed.
  - Then it sets `events_since` to the newest workout `updated_at`.
- **Incremental sync:** `/v1/workouts/events?since=events_since` pages; then `/v1/routines` (to spot new exercises and Hevy-side edits). For `updated` events it upserts the workout and inserts `eventsFor` limited to those ids. A workout with a `routine_id` that was not stored yet means its webhook never came: before the upsert it gets a `webhook_events` row (`on conflict do nothing`), which the cron's webhook retry then processes. For `deleted` events it deletes the workout row and any unprocessed `webhook_events` row for it (see "Deleted workouts").
- Every sync, for each enabled routine, runs `newExercises` against `seen_template_ids`. It opens a `new_exercise` prompt for each new template, with payload `{ suggestion: inferRange(...), title }`. It sets `seen_template_ids` to the routine's current list. A range changed in the Hevy app re-plans only those exercises; a busy or rate-limited write is skipped and the next sync retries it.
- After the first full sync, it opens one `range_setup` prompt for **every** routine, with payload = `setupCard(...)` (its `rows` may be empty), and sets `seen_template_ids`. All routines start off.
- Once `first_sync_at` is set, a routine listed by `/v1/routines` that is not yet in `routines` gets the same `range_setup` card, saved off, with `seen_template_ids` set. A routine already known (e.g. via the webhook) opens none.

**`api` routes** (function `api`; JSON in and out):
| Route | Does |
|---|---|
| `GET /api/state` | `State` (below) |
| `POST /api/routines/:id/setup` `{ enabled: bool, ranges?: { [exerciseIndex]: {start, end} } }` | When `enabled`, re-reads the routine and stores the confirmed ranges and writes starting targets (kind `range`) in one PUT; see "Rep ranges". Sets `enabled` and resolves the `range_setup` prompt. `enabled:false` turns the routine off and resolves the prompt; targets already written stay, with their undo |
| `POST /api/prompts/:id` `{ choice: 'deload' \| 'hold' \| 'range', range? }` | **stall:** deload writes the deload targets (kind `deload`); hold writes nothing (kind `hold`, `diff []`); range stores the new range and writes starting targets (kind `range`). Every choice sets `exercise_settings.stall_reset_at = now()`. **new_exercise:** `range` only. Resolves the prompt |
| `PUT /api/compounds/:lift` `{ templateId, focus, heavyRoutineId?, goalKg?, goalDate? }`, `DELETE /api/compounds/:lift` | Set up, change or hand back a Compounds block; rules and errors in "Compounds" |
| `POST /api/changes/:id/redo` | Re-applies an undone change as a new, undoable row; the original keeps `undone_at`. `409` if it was not undone or nothing could apply |
| `POST /api/changes/:id/undo` | `400 not_undoable` for kinds `undo` and `compound` and for an empty `diff`. Re-reads, `applyChanges(undo)`, PUTs, inserts kind `undo` with `undo_of`, and sets `undone_at`. Returns `409 {conflicts}` if nothing could apply |
| `POST /api/exercises/:templateId` `{ jump_kg: number \| null }` | Per-exercise jump override (combined kg) |
| `PUT /api/goal` `{ goal, immediate? }` | Goal 2–7. Upserts `{ goal, fromWeek: next Monday }` into `goal_history` (same `fromWeek` replaces). With `immediate: true`, `fromWeek` is the current Monday; this is allowed only while `onboarded_at` is null, else `400 not_onboarding` |
| `POST /api/onboarding` `{ step: 'grow' \| 'goal' \| 'routines' }` or `{ done: true }` | `step` sets `onboarding_step` either way while the flow is open (Back on steps 2 and 3); once `onboarded_at` is set it changes nothing; any other value is `400 bad_step`. `done` sets `onboarded_at = now()` if it is null. Answers with the State |
| `POST /api/shop/buy` `{ id }` | `409` if it is already owned or `balance < price`. Otherwise it adds the id to `cosmetics.owned` and answers with the State built once with it. Buy and equip write with compare-and-set on the `cosmetics` read, retrying up to 3 times, then `503 busy` |
| `POST /api/shop/equip` `{ gainlingId, slot, id \| null }` | `id` must be owned (or free) and fit `slot`, which may be `bg`. `null` unequips |
| `PUT /api/profile` `{ tz }` | Sets `users.tz`; must be a zone `Intl` accepts |
| `POST /api/sync` | Incremental sync now. At most once per 60 s per user; otherwise `429 too_soon` |
| `POST /api/logout` | Deletes the session |
| `DELETE /api/account` | Erases all the user's data (`users` row, cascading, plus their `rate_windows` keys). `200 { ok: true, hevyDisconnect: 'Disconnect Muscle Mites in Hevy: Profile settings > Apps and AI plugins' }`; Hevy has no revoke endpoint. The session dies with the data, so later calls get `401` |

The routine setup card offers "Looks right", which sends `enabled: true` with the shown ranges. Tapping a row edits just that exercise's range before confirming. It also offers "Not now", which sends `enabled: false`. With no rows, the card reads "Ranges already set" and has one "Turn on" button.

Every write answers with the new `State`. Errors are `{ error }`: `503 busy` (routine claimed), `503 rate_limited` (Hevy's limits), `401 signed_out`, `500 server`.

**Deleted workouts.** Hevy sends no webhook for deletes; they arrive as `deleted` events in `incrementalSync`. For the deleted ids, right after their `workouts` rows go:
1. **Routine writes:** each `changes` row of that workout with `undone_at` null and a non-empty `diff` is undone, newest first, through `undoChange`. If nothing could be applied (edited in Hevy since), the change is left as it is.
2. **Cards:** its open prompts are resolved with `{ dismissed: 'workout deleted' }`.
3. **XP:** its `xp_events` rows are deleted. A `first` bonus moves to the next qualifying workout.
4. **Rewards:** `goal` and `milestone` rows the remaining workouts no longer earn are deleted. If the Gains balance is then negative, bought items are taken back, newest first, until it is not.
- A `RateLimited` or `Busy` throws before `events_since` moves, so the next sync retries. Every step is idempotent.

```js
State = {
  user: { id, username, profile_pic, tz },
  sync: { firstSyncAt, lastSyncAt, running: bool,     // running = sync_started_at > last_sync_at (or last_sync_at null) and under 10 min old
          progress: { done, total: number | null } | null },   // non-null only while a first sync runs (running and firstSyncAt null)
  onboarding: { done: bool /* onboarded_at != null */, step: 'grow' | 'goal' | 'routines',
                suggestedGoal: number },      // average sessions a week over the last 8 full weeks, rounded, clamped 2-7; 3 with no workouts
  gainlings,                                  // summarize(...) output, see Gainlings
  xpEvents: [/* { key, kind, gainlingId, xp, gains, at, workoutId }, oldest first */],
  workouts: [/* raw Hevy Workout */],         // all, newest first
  templates: { [id]: /* raw Hevy ExerciseTemplate */ },
  routines: [{ id, title, enabled, data /* Routine GET with ranges laid over */, lastPerformed: ISO | null }],
  exerciseSettings: { [templateId]: { jump_kg, stall_reset_at } },
  changes: [/* last 30 changes rows, newest first */],
  prompts: [/* open prompts, oldest first */],
  compounds: [{ lift, templateId, title, focus, heavyRoutineId,
                lightRoutineIds: [],                 // other routines the block writes; non-empty only for focus very
                week, max, goalKg, goalDate,
                projection: { reached, blocksNeeded, weeksNeeded, weeksLeft, onTrack },   // see "Compounds"
                thisWeek: { heavy: [{ weight_kg, reps } | null], warmup: [...] | null, light: [...] | null } }],  // enabled blocks only; light null without lightRoutineIds; null = set left as it is
  compoundCandidates: { squat: [], bench: [], deadlift: [] }   // each: { templateId, title, routineIds, prefill: bool, suggestedHeavyRoutineId }, only barbell templates in at least one routine
}
```

## Front end

React, TypeScript and Tailwind, built by Vite. One static page with hash routes; no router library.

**Pages** (`route.ts`, `App.tsx`): `#/` Home, `#/lifts`, `#/squad/<gainlingId>`, `#/pbs`, `#/compounds`, `#/settings`, `#/privacy`, `#/preview` (temporary sign-up preview). Any other hash is Home. Home is a set of doors to the other pages; the side nav is docked from 1100 px.

**Demo mode** runs when the API base is empty or the URL has `?demo`: the page reads `seed.json`, which `scripts/seed.mjs` builds from synthetic workouts with the real engine. Every write rejects with "Demo: connect Hevy to use this". `LD_API_BASE` sets the API base at build time; `window.__LD_API_BASE__` overrides it for the smoke test.

**`lib/data.ts`:**
- `start({ onState, onStatus, ... })` boots it; browser APIs can be injected for tests. Status is `signed_out | loading | syncing | live | demo | offline`.
- Every action resolves to the new State or rejects with `{ status, error, message, conflicts? }`, where `message` is ready to show.
- `#s=<token>` moves to `localStorage` `ld.session` and is removed from the URL. `#auth_error=<code>` becomes a signed-out message. A `401` anywhere clears the session.
- Polling: every 3 s while `firstSyncAt` is null (up to 2 min, then `offline` with a retry message), every 5 s while `sync.running`, and once when the tab becomes visible if the last fetch is over 60 s old.
- `onState` fires only when the State changed. If the browser's zone differs from `State.user.tz`, `start` sends it once.

**`ctx`** (`cards/ctx.ts`) is what every card gets: `{ state, model, act }`. `act(promise)` resolves `{ ok: true, state }` or `{ ok: false, error }`. A failure flashes in the header for 6 s unless the card passes `{ quiet: true }` and shows it itself.

**Pop-up order:** newly logged workouts (`Logged`), then goal and evolution pop-ups (`Celebrate`), then open prompts on Home (`PromptStack`). The header bell reopens prompts anywhere. Only prompts show in the demo. The guided first-run flow takes over the screen until `onboarding.done`.

**Prompts:** a stall offers deload, hold and change range, with **deload pre-selected**. When `payload.deload` is null (a zero weight jump), deload is not offered and hold is pre-selected. Nothing is sent until the user confirms.

**Next routine** (`nextRoutine`): the **enabled** routine performed least recently among those performed in the last 28 days. If none qualifies, the enabled routine updated most recently. **(Claude decision)**

**Kept on the device** (`localStorage`): `ld.session`, `ld.theme`, `ld.bg`, `ld.pbPicks`, `ld.nav.collapsed`, `ld.gainlingMotion`, and what has been seen (`ld.seenWorkout`, `ld.seenGoal`, `ld.seenMites`, `ld.prompts.*`).

**Layout:** phone-first from 360 px with no sideways scroll. Every animation respects `prefers-reduced-motion`. Weights show per hand for dumbbells.

### Model (`lib/model.ts`, `build(workouts, templates, { now })`)

- `workouts` are raw Hevy workouts (see "Hevy API facts"). `templates` is `{ [id]: { title, primary, secondary, equipment, type } }`, mapped from raw templates by `data.ts`.
- Workouts arrive unordered and may contain duplicates (same id; keep the newest `updated_at`). All dates are in the viewer's local time zone. Weeks start on Monday.
- Warm-up sets are excluded from everything. Volume = sum(weight_kg × reps), using the raw combined weight (dumbbell volume counts both hands). Bodyweight sets add 0 volume.
- Dumbbell exercises store the COMBINED weight of both dumbbells. Display weights are per hand. `isDumbbell` follows the engine's rule: the template's equipment, or "(Dumbbell)" in its title.

```js
Model = {
  now: Date,
  workouts: Workout[],            // deduped, newest first
  exercises: ExerciseStat[]       // one per exercise_template_id with >=1 working set; sorted by last performed desc
}

Workout = { id, title, start: Date, end: Date, minutes, volume, sets /* working */, exercises: [{ templateId, title, sets: Set[], pb: bool }] }
// pb: true if this session set a new headline PB for that exercise (beat every earlier session)

ExerciseStat = {
  templateId, title, perHand: bool,           // perHand = dumbbell, all display weights already /2
  kind: "weight" | "bodyweight",              // bodyweight = no set ever had weight_kg > 0
  group, primary,                             // muscle group and raw primary muscle, or null
  best: { value, unit: "kg" | "reps", date },  // headline: heaviest (per hand if dumbbell) or most reps
  e1rm: { value, date } | null,               // Epley w*(1+r/30), r<=12 only, per hand if dumbbell; null for bodyweight
  bestSetVolume: { value, weight, reps, date } | null, // per hand if dumbbell
  series: [{ date, value }],                  // per-session top value (same unit as best), oldest first, for sparkline
  lastDate, sessions                          // count of sessions containing it
}
Set = { weight /* display, per hand if dumbbell, or null */, reps, type }
```

**PBs page** (`pbs.logic.ts`): one tab per Gainling, up to 4 lifts each: the user's picks (`ld.pbPicks`), else the 4 most recent. `best` is the headline; e1RM and best-set volume are secondary.

## Gainlings (`xp.mjs`; display in `src/gainlings/`)

XP, Gains and cosmetics are **stored in Postgres**. The server calculates them and the browser only displays them.

The UI calls the creatures **Mites**; code and database keep `gainling`. The UI never says "minion" or "Gainling".

| id | name | group label |
|---|---|---|
| chest | Chesty | Chest |
| back | Wingman | Back |
| shoulders | Boulder | Shoulders |
| arms | Guns | Arms |
| legs | Quadzilla | Legs |
| core | Abby | Abs |

**`xp.mjs` exports** (pure, like the rest of the engine):
```js
export const GAINLINGS   // [{ id, name, label }] in the order above
export const CATALOG     // [{ id, slot, price }]; sprites.ts keeps the same ids and prices (a parity test checks)
export const BACKGROUNDS // same shape, slot 'bg', one per Gainling; 'gym' is free and owned by everyone
export const MILESTONES  // [{ id, name, kind: streak | sessions | volume, at, reward }]
export function weekKey(iso, tz)            // 'YYYY-MM-DD' of that week's Monday in IANA zone tz (Intl), weeks Mon–Sun
export function goalFor(goalHistory, week)  // goal in force for that week; default 3, clamped to 2–7
export function eventsFor({ workouts, templates, goalHistory, tz, workoutIds, xpSince }) -> XpEvent[]   // xpSince: ISO or null = no cutoff
export function summarize({ events, workouts, templates, goalHistory, cosmetics, tz, now, xpSince }) -> Gainlings
```

```js
XpEvent = { key, kind: 'hit' | 'pb' | 'goal' | 'milestone' | 'first' | 'workout' | 'welcome', gainlingId /* or null for Gains-only rows */, xp, gains, at /* ISO */, workoutId /* or null */ }
```

**`eventsFor`** returns every event that the given workouts earn. The caller inserts them with `on conflict (hevy_user_id, key) do nothing`, so running it again never counts twice.
- **Which workouts:** `workoutIds` limits hit, PB, first and workout events to those workouts. Goal and milestone events are always checked.
- **Comparisons:** hits and PBs compare only against the passed-in workouts that started earlier, including ones before `xpSince`.
- **`xpSince`:** only workouts with `start_time >= xpSince` earn events. Hits, PBs, goal weeks, streaks and session and volume milestones count only those workouts.

| kind | key | gainlingId | xp | gains |
|---|---|---|---|---|
| hit | `hit:<workoutId>:<templateId>:<gainlingId>` | primary's Gainling, and each other Gainling reached by secondaries | 1.0 primary / 0.5 secondary | 0 |
| pb | `pb:<workoutId>:<templateId>` | primary's Gainling | 2.0 **(Claude decision)** | 10 |
| goal | `goal:<week>:<gainlingId>`, one per Gainling | each of the six | 3.0 **(Claude decision)** | 0 |
| goal | `goal:<week>` | null | 0 | 15 |
| milestone | `ms:<milestoneId>` | null | 0 | milestone reward |
| first | `first:<gainlingId>` | that Gainling | 3 | 0 |
| workout | `workout:<workoutId>` | null | 0 | 5 |
| welcome | `welcome`, once, dated `xpSince` | null | 0 | 100 |

The rules behind each event:
- **Hit:** `progressed(prevSession, thisSession)` is true for that exercise. A Gainling is credited once per exercise.
  - A secondary that maps to the primary's own Gainling adds nothing.
  - Routine and ad-hoc workouts count alike.
- **PB:** the exercise beats every earlier session's best: `top` for weighted, or max reps in one working set for reps-only. An exercise's first-ever session never counts as a PB.
- **Goal week:** a week's session count reaches that week's goal (`goalFor`). The event's `at` is the start of the session that reached it.
- **First:** each Gainling gets one, on the earliest workout at or after `xpSince` with any supported exercise that reaches it (primary or secondary). It needs no hit, so a first workout levels it to 2. With a `workoutIds` limit it is emitted only if that workout is in the limit. A first-ever session still earns no hit or PB.
- **Milestones:** thresholds and rewards are in `MILESTONES`. Streak milestones use the streak defined below.
- **XP is never lost** to rest, stalls or missed weeks, and editing a workout in Hevy changes no rows. Only deleting the workout takes back what it earned ("Deleted workouts"). A goal change applies from next Monday, so it never rewrites past weeks.

**`summarize` → `Gainlings`** (sent in `State.gainlings`):
```js
{ gainlings: [{ id, name, label, xp, level, form /* scrawny|toned|buff|swole */, stripes, legend: bool, mood: 'tired' | 'ok' | 'weak', lastTrainedAt, bg,
                xpForLevel, xpForNext /* null at max */, setsThisWeek, setsLastWeek, topLifts: [{ templateId, title, best }] /* max 3 */,
                equipped: { [slot]: accessoryId } }],
  goal /* this week */, nextGoal /* from next Monday, if changed */, streak, sessionsThisWeek, volumeThisWeek,
  gains: { balance, earned, spent }, owned, milestones /* { id, name, kind, at, reward, progress, earned } */ }
```
- `xp` is the sum of the Gainling's event rows. `earned` is the sum of all `gains`. `spent` is the sum of the `CATALOG` and `BACKGROUNDS` prices of `owned`. `balance` = `earned − spent`.
- **Levels:** reaching level `L` needs `3·(L−1)²` XP in total. L1 = 0, L2 = 3, L4 = 27, L7 = 108, L10 = 243 and the max L12 = 363.
  - **Forms:** L1-3 scrawny, L4-5 toned, L6-8 buff, L9-12 swole (from 0, 27, 75, 192 XP).
  - **Stripes:** the levels gained since the form began (scrawny 0-2, toned 0-1, buff 0-2, swole 0-3); 0 for a legend.
  - `summarize` takes `xpSince` so goal weeks, streak, `sessionsThisWeek` and milestone progress count only earning workouts. Sets, mood and top lifts use all workouts.
  - `legend: true` once XP ≥ 432 (the would-be L13). A legend has its own sprite form, and its XP keeps counting. **(Claude decision)**
- **Mood**, from the last working set that touched the Gainling as primary or secondary (timed sets count): `tired` under 48 h ago (shown as Recovering), `ok` under 7 days, else `weak` (neglected, or never trained).
- **Streak:** consecutive goal weeks ending with last week, plus the current week if it is already hit.
- **Sets:** `setsThisWeek` and `setsLastWeek` count working sets: 1.0 for the primary's Gainling and 0.5 for secondaries, with the same once-per-exercise rule as hits.

**Events list:** `State.xpEvents` holds every event row, oldest first, as `{ key, kind, gainlingId, xp, gains, at, workoutId }`. Everyone starts at level 1 (SIGNUP.md).

**Time zone:** week math runs on the server, so the server needs the user's zone. The browser sends its IANA zone (`Intl.DateTimeFormat().resolvedOptions().timeZone`) to `PUT /api/profile` whenever it differs from `State.user.tz`. The default is `UTC`.

## Fixtures (`test/fixtures/hevy/`)

The fixtures are `templates.json` (array), `routines.json` (array of Routine GET) and `workouts.json` (array of Workout). They are hand-made, with fake ids. Expected engine results, run with no exercise settings and no open prompts:

| After workout | Routine exercise | Expected Plan |
|---|---|---|
| `w-push-2` | Bench (index 0; sets 1–3 are 80 kg, range 6–8; set 0 is a warm-up) | `progress`, targets 80 kg × 8, 8, 8. The routine already says 8, 8, 8, so `changesFromPlan` → `[]` |
| `w-push-3` | Bench | `add_weight`, 82.5 kg × 6 on set indexes 1, 2, 3; warm-up set 0 untouched. Summary `Bench Press (Barbell) 80 → 82.5 kg, you hit 3×8` |
| `w-push-3` | Incline DB (index 1, no rep_range) | `skip/no_range`. `setupCard` row 8–12, `basis:'default'` |
| `w-push-3` | Assisted Dip (index 2, 20 kg assist, range 8–12) | `add_weight`, 17.5 kg × 8 |
| `w-push-3` | Plank (index 3) | `skip/unsupported_type` |
| `w-legs-4` | Squat (index 0, 100 kg, range 3–5) | `stall`, count 3, deload 90 kg × 3 |
| `w-legs-4` | Curl DB (index 1, 24 kg combined, range 10–12) | `add_weight`, 26 kg × 10. Summary `Bicep Curl (Dumbbell) 12 → 13 kg/hand, you hit 3×12` |
| `w-legs-4` | Pull Up (index 2, bodyweight, range 6–10) | `progress`, targets 10, 10, 10. Summary `Pull Up: 8, 8, 8 → 10, 10, 10 reps` |
| `w-legs-4` | Lateral Raise (index 3, new to the routine, no range) | `skip/not_in_workout` (rule 3 runs before the range check). `newExercises(legs, seenWithoutIt)` → `[its id]`. `inferRange` → 8–12 `basis:'default'` |
| `w-adhoc-1` | (no routine) | No plan. For XP, bench 82.5 kg beats 80 kg, so it counts as a hit and also a PB |

Expected XP events (`eventsFor` over all fixture workouts, `tz` `UTC`, empty `goalHistory` so the goal is 3):

| Workout | Events |
|---|---|
| `w-push-1`, `w-legs-1` | No hit or PB (first sessions) |
| `w-push-2` | Bench hit (reps at top 23 > 22): chest 1.0, arms 0.5, shoulders 0.5. Incline hit (30 > 29): chest 1.0, shoulders 0.5, arms 0.5. Dip hit (25 > 24): arms 1.0, chest 0.5, shoulders 0.5. Plank nothing. No PB |
| `w-push-2` | Week `2026-11-30` reaches 3 sessions here (w-push-1, w-legs-2, w-push-2): `goal:2026-11-30:<id>` 3.0 for all six, plus `goal:2026-11-30` 15 Gains |
| `w-legs-2` | Curl hit (31 > 30): arms 1.0 (forearms map to arms, so they add nothing). Pull Up hit (25 > 24): back 1.0, arms 0.5. `pb:w-legs-2:T-PULLUP` (max reps 9 > 8): back 2.0, 10 Gains. Squat nothing (13 < 14) |
| `w-legs-3` | Curl hit (34 > 31): arms 1.0. Pull Up hit (28 > 25): back 1.0, arms 0.5. `pb:w-legs-3:T-PULLUP` (10 > 9): back 2.0, 10 Gains. Squat nothing (13 = 13) |
| `w-push-3` | Bench hit (24 > 23 at 80 kg): chest 1.0, arms 0.5, shoulders 0.5. Incline hit (31 > 30): chest 1.0, shoulders 0.5, arms 0.5. Dip hit (36 > 25): arms 1.0, chest 0.5, shoulders 0.5. No PB |
| `w-legs-4` | Curl hit (36 > 34): arms 1.0. Pull Up hit (29 > 28): back 1.0, arms 0.5. No PB (10 = 10). Squat nothing (12 < 13) |
| `w-adhoc-1` | Bench hit: chest 1.0, arms 0.5, shoulders 0.5. `pb:w-adhoc-1:T-BENCH`: chest 2.0, 10 Gains. Week `2026-12-07` reaches 3 here: goal events as above |
| (all) | No milestone is reached (8 sessions). Every workout also earns `workout:<id>` 5 Gains, each Gainling one `first`, and `welcome` 100 Gains when `xpSince` is set. With those, these rows are the complete list of events |

## Hosting

| Thing | Value |
|---|---|
| Supabase project | `lyfedash`, ref `djteoxyhhtuxckrzdryh`, eu-west-2, free plan |
| `LD_API_BASE` | `https://djteoxyhhtuxckrzdryh.supabase.co/functions/v1` |
| Cloudflare Pages project | `lyfedash`; `LD_APP_ORIGIN` is `https://lyfedash.pages.dev` |

`DEPLOY.md` is the runbook, with the OAuth and webhook addresses, secrets, cron setup and live checklist. `npm run deploy:backend` pushes migrations and all four functions; `npm run deploy:web` builds, checks and publishes `dist/`. Both change the live app. Secrets are set by the user: never commit, print or pass one on a command line.
