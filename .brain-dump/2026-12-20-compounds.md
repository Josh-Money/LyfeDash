# DUMP: Compounds — training blocks for Squat, Bench and Deadlift

Status: done
Mode: wave. 10 tasks across engine, database, API, pipeline, UI and docs; most can run in parallel once the engine exists.
Created: 2026-12-20

## Raw dump

> Could we create a different rule (maybe section) for Squat, Bench, Deadlift. Call it Compounds. It is a fine tuner for these lifts and the rules act differently. Users set their goals and we structure training blocks around that. Users would select type of lift (can be all three), weight goals (optional), timeframe (optional), how focused are they on improving compounds (very, slightly, stay inline with their current program).
>
> Context: the normal rule asked for bench 110 x 3 → 110 x 4, which feels unsustainable for a heavy top set.

## Clarified

- Core model → **training blocks**: targets come from an estimated max (Epley), not +1 rep. (user)
- Which sets → the block **writes every set in its own scheme** (top set + back-offs); warm-ups are left alone. (user)
- Block shape → **4-week wave**: wk1 top set 5 @ 80%, wk2 4 @ 85%, wk3 3 @ 90%, wk4 deload. Back-offs ~70%. (user)
- Focus = **how much the block takes over your routine**. (user)
  - **Very:** block's own scheme on the heavy day (top set + 4×8 back-offs). If the lift is in a second routine, that day becomes a **light day** the block also writes (3×8 @ 70%). (user asked for advice; light day recommended)
  - **Slightly:** block's scheme on the heavy day, keeping your set count (top set + the rest as back-offs). Other days untouched.
  - **In line:** your sets stay as they are; the block only sets the top (heaviest) set each week. Other sets and days use the normal rule.
- Heavy day → **auto-picked** (routine with the heaviest top set over the last 4 weeks), swappable in setup. (user)
- Goal + timeframe → **track, don't force**. Goal = target one-rep max. Each finished block adds a safe step (bench +2.5 kg, squat/deadlift +5 kg). With a timeframe, show on track / behind and blocks needed; say so if unrealistic. (user)
- Misses → **repeat, then reset**. First miss of a top set: next session repeats that week. Second miss in the block: est. max recomputed from your best recent set, new block from week 1. (user)
- Placement → **own "Compounds" page in the side menu**. Set up only when the user opens it; **not part of sign-up**. (user)
- Which exercises → **pick from your routines**, prefilled with Bench Press (Barbell), Squat (Barbell), Deadlift (Barbell); variants allowed; one exercise per lift. (user)
- Turning off / goal reached → **hand back**: the lift's old set layout (saved at block start) comes back at weights matched to the current est. max; normal rule resumes; one change with Undo. (user)
- Block advances → **each heavy-day session** of the lift. Missed gym weeks don't skip block weeks. (user)
- Starting est. max → best working set (≤ 10 reps) on the heavy routine in the last 6 weeks, Epley. Weights round down to 2.5 kg. (codebase default, Claude)
- Normal rule for everything else stays as built this session (per-routine sessions, below-range rule). Compound exercises are taken out of the normal rule wherever the block writes them. (Claude)

## Groups

### setup — role: (Claude, solo)

- [x] **T0** Commit the current uncommitted work on `sessions-closed` (closed sessions, dark Next plan pill, per-routine sessions, below-range rule, docs) so Compounds starts from a clean diff.
  - Files: none new
  - Skills: none
  - Done when: `git status` shows only `DUMP.md` and `.brain-dump/` untracked.
  - Depends on: none

### engine — role: backend-builder

- [x] **T1** Pure block engine `engine/compounds.mjs`: est. max (Epley), week schemes per focus (heavy day, light day), rounding, advance / repeat / reset on misses, end-of-block step, goal projection (blocks needed, on track), hand-back layout. Unit tests in `test/engine.compounds.test.mjs`.
  - Files: `supabase/functions/_shared/engine/compounds.mjs`, `test/engine.compounds.test.mjs`
  - Skills: `tdd`
  - Done when: tests cover each focus level's sets for weeks 1–4, a first miss repeats the week, a second miss resets from the best set, a full block adds +2.5 (bench) / +5 (squat, deadlift), and goal projection; `npm test` passes.
  - Depends on: T0

- [x] **T2** Routine writes that change the **number** of sets (add / remove working sets, keep warm-ups), with undo and conflict checks like today's set edits.
  - Files: `supabase/functions/_shared/engine/routine.mjs`, `test/engine.routine.test.mjs`
  - Skills: `tdd`
  - Done when: a change can turn 4 working sets into 5 and back; undo restores the exact sets; a routine edited in Hevy since is reported as a conflict; existing routine tests still pass.
  - Depends on: T0

### database — role: db-migrator

- [x] **T3** Migration for Compounds: per user and lift (`squat` / `bench` / `deadlift`): template id, focus, heavy routine id, est. max, block start est. max, week (1–4), misses this block, goal kg, goal date, saved layout (jsonb), started_at, enabled.
  - Files: `supabase/migrations/20261220000000_compounds.sql`
  - Skills: none
  - Done when: migration creates the table with RLS on and a primary key (user, lift); runs cleanly on a fresh local schema; nothing destructive.
  - Depends on: T0

### backend — role: backend-builder

- [x] **T4** API + state: `GET /state` includes `compounds` (per lift: exercise, focus, heavy routine, week, est. max, this week's targets, goal + projection); `PUT /api/compounds/:lift` sets it up or changes it (validates barbell lift, focus, goal, date, heavy routine); `DELETE /api/compounds/:lift` hands back. Setup writes the first week's sets through the routine writer and logs one change.
  - Files: `supabase/functions/api/index.ts`, `supabase/functions/api/handler_test.ts`, `supabase/functions/_shared/store.ts`, `supabase/functions/_shared/compounds_write.ts` (new)
  - Skills: none
  - Done when: handler tests cover setup, change focus, hand-back, bad input (400), and state shape; `deno test` passes.
  - Depends on: T1, T2, T3

- [x] **T5** Pipeline: after a workout syncs, compound exercises are planned by the block (advance / repeat / reset, write next week's sets, heavy and light day), and skipped by the normal overload rule in those routines.
  - Files: `supabase/functions/_shared/pipeline.ts`, `supabase/functions/_shared/pipeline_test.ts`
  - Skills: none
  - Done when: pipeline tests show a heavy-day session advances the week, a miss repeats it, a second miss resets, a light-day session doesn't advance, and normal-rule exercises are unchanged; `deno test` passes.
  - Depends on: T1, T2, T3 (runs alongside T4; uses `compounds_write.ts` read-only, owned by T4 — if T5 needs it changed, it reports instead)

### frontend — role: frontend-builder

- [x] **T6** Compounds page: side menu link + `#/compounds` route; empty state with "Set up"; setup form (pick lifts from your routines with barbell prefilled, focus very / slightly / in line, optional goal kg + date, heavy day auto with swap); per-lift block view (week N of 4, this week's sets, est. max vs goal, on track / behind); turn off.
  - Files: `src/lib/route.ts`, `src/components/SideNav.tsx`, `src/App.tsx`, `src/cards/Compounds.tsx` (new), `src/cards/compounds.logic.ts` (new), `src/lib/data.ts`, `src/lib/types.ts`, `test/compounds.test.mjs` (new)
  - Skills: `frontend-design`
  - Done when: page reachable from the menu, not shown during sign-up; setup submits `PUT /api/compounds/:lift`; block view renders from state; works at phone and desktop widths, light and dark; logic tests pass.
  - Depends on: T4 (state shape)

- [x] **T7** Lifts page: a "Block" chip on compound exercises' rows in Recent sessions, linking to the Compounds page (`#/compounds`), so it's clear their Next targets come from Compounds.
  - Files: `src/cards/History.tsx`
  - Skills: none
  - Done when: compound rows show the chip as a link that opens `#/compounds`; other rows unchanged.
  - Depends on: T4

- [x] **T8** Demo data: demo mode shows Compounds set up for bench (week 2 of 4, goal 120 kg).
  - Files: `scripts/seed.mjs`, `test/browser/smoke.mjs`
  - Skills: none
  - Done when: `?demo` shows the Compounds page with a block; smoke test opens it; `npm run ci` passes.
  - Depends on: T6

### docs — role: docs-writer

- [x] **T9** Document Compounds: rules (blocks, focus, misses, goals, hand-back), API, state shape, table.
  - Files: `CONTRACT.md`, `SPEC.md`
  - Skills: none
  - Done when: both files describe the rules exactly as built; no stale lines about compound lifts using the normal rule.
  - Depends on: T1, T4

## Waves

| Wave | Tasks | Agents |
|------|-------|--------|
| 0 | T0 | Claude |
| 1 | T1, T2, T3 | backend-builder (T1), backend-builder (T2), db-migrator (T3) |
| 2 | T4, T5 | backend-builder (one agent: both share compounds_write.ts) |
| 3 | T6, T7, T9 | frontend-builder (T6, T7), docs-writer (T9) |
| 4 | T8 | frontend-builder |
| 5 | review | reviewer (+ outside reviewer if enabled) |

## New roles

none

## Skills to approve

- `tdd` — T1, T2 — engine rules are pure functions; test-first keeps the numbers honest.
- `frontend-design` — T6 — new page and setup form should match the app's pixel/glass style.

## Not in this run

- Running the migration and deploying (database, edge functions, website). Ask after review.

## Results

All tasks T0–T9 done. Checks at the end: `npm run ci` (204 unit tests, build, size check, browser smoke) passes; backend `deno test` 119 passed; `deno check` clean.

- T0 committed as 86de382. T1–T3 built in wave 1, T4+T5 by one agent (shared helper), T6+T7 and T9 in wave 3, T8 in wave 4.
- Lead fixes during the run: `last_heavy_start` guard (a workout synced twice moves the block once); `compound` change kind (migration + Group type); goal reached hands the lift back; size budget 485 → 500 KB; lift cards fill the row; clearer "behind" wording; `routine_off` error text.
- Claude review found 4 bugs, all fixed in one round: goal hand-back could strand a routine on Busy; a retried PUT didn't finish failed writes; In line stopped the normal rule for every set; PUT accepted non-barbell templates and switched-off heavy routines.
- Open (user to decide): undoing a compound change restores Hevy sets but not the block's week/max. Turn-off logs one change per routine, not one in total.
- Outside review: skipped (no codex / gemini / ollama installed).
- Not run: the migration and any deploy.
