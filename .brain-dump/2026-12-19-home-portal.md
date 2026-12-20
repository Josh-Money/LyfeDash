# DUMP: Home becomes a portal; undo moves onto Lifts

Status: done
Mode: wave — 3 independent pieces (backend redo, Home portal, Lifts) with no shared files
Created: 2026-12-19

## Raw dump

> Home section doesnt provide any unqiue value that doenst already have its own section. Lets make the home section more of a portal to the other sections rather than being littered with information.
>
> Make the undo button on lifts section next to exercise name and rep range, remove off home screen.

## Clarified

- What's on Home now → Six (Mites grid, weekly count, weak nag), Next session (+ stall / new-exercise / range-setup prompts), Recent changes (undo). Lifts already shows next plan per exercise. (codebase)
- Portal tiles → weekly hero ("3 of 4 sessions" + bar) on top, then a tile per section (Lifts, Squad, PBs, Settings), each with one live teaser line. (user)
- Prompts → move to top of Lifts; Home's Lifts tile shows an "N need you" badge. (user)
- "All changes" log dialog → dropped. (user)
- Undo scope → every session's exercises, while undoable. If undone by accident, a Redo button reverts the undo. (user)
- Can undo be reverted today? → No: backend refuses to undo an undo. Needs a new redo endpoint. Changes carry `templateId` per diff entry, so mapping a change to an exercise works. (codebase)

## Groups

### backend — role: backend-builder

- [x] **T1** Add `POST /api/changes/:id/redo`
  - Files: `supabase/functions/api/index.ts`, `supabase/functions/_shared/routine_write.ts`, new test in `test/` (e.g. `test/redo.test.mjs`)
  - Skills: none
  - Done when: redo on a change with `undone_at` set re-applies its diff in forward mode via `writeRoutine` and inserts a new `changes` row (same kind, summary, workout_id as the original) so it is undoable again; redo on a not-undone change → 409 `not_undone`; on an undo-kind row → 400 `not_undoable`; conflict (routine edited in Hevy) → 409 `conflict`. `npm test` passes.
  - Depends on: none

### home — role: frontend-builder

- [x] **T2** Replace Home cards with a portal
  - Files: `src/App.tsx`, new `src/cards/Home.tsx`, new `src/cards/home.logic.ts`, `src/cards/Changes.tsx` (drop the `Changes` card, keep `Summary` for Logged), new `test/home.test.mjs`
  - Skills: `frontend-design`
  - Done when: Home shows only the weekly hero + 4 tiles linking to `#/lifts`, `#/squad`, `#/pbs`, `#/settings`; teasers come from state (Lifts: next routine + "N need you" badge when prompts are open; Squad: weak/recovering count or "All ready"; PBs: latest PB; Settings: none or units); no Mites grid, no Next session, no Recent changes on Home. Lifts page in App renders `<Prompts>` (from T3) above `<History>`. Teaser logic unit-tested.
  - Depends on: T3's `Prompts` export (agree name now: `export function Prompts({ ctx })` in `src/cards/Prompts.tsx`)

### lifts — role: frontend-builder

- [x] **T3** Move prompts to Lifts
  - Files: new `src/cards/Prompts.tsx`, `src/cards/Next.tsx` (export `Stall`, `NewExercise`; remove the `Next` card; keep `Setup`, `RangeInputs`)
  - Skills: none
  - Done when: `Prompts` renders open stall / new_exercise / range_setup prompts (same UI as today) in a card, and renders nothing when there are none. Onboarding and Settings imports still work.
  - Depends on: none
- [x] **T4** Per-exercise Undo / Redo on Lifts
  - Files: `src/cards/History.tsx`, `src/cards/history.logic.ts`, `src/lib/data.ts` (add `redo`), `test/history.test.mjs`
  - Skills: none
  - Done when: in each session, next to exercise name + rep range, a small Undo button shows when the newest non-undo change for (that workout, that templateId) is undoable; after undo it becomes Redo (calls `/redo`); hidden for holds / no change. Lookup logic unit-tested. Undo error text still shows.
  - Depends on: T1 (endpoint), but buildable in parallel against the agreed route

## Waves

| Wave | Tasks | Agents |
|------|-------|--------|
| 1 | T1 · T2 · T3+T4 | backend-builder, frontend-builder (home), frontend-builder (lifts) |
| 2 | review | scout: `npm run ci` + browser check of Home and Lifts |

## New roles

none

## Skills to approve

- `frontend-design` — T2 — portal tile layout and hero in the app's existing glass + pixel look

## Results

- T1 done: `POST /api/changes/:id/redo` + `redoChange`; Deno handler test (29 pass).
- T2 done: Home = weekly hero + 4 teaser tiles; Changes card removed (Summary kept). Badge wrap on phone fixed in review.
- T3 done: `Prompts` card ("Needs you") on top of Lifts; Next card removed.
- T4 done: per-exercise Undo/Redo on the title row of every session; `changeFor`/`actionFor` tested.
- Review: `npm run ci` green (173 tests, build, smoke 8/8). Smoke updated for the new Home (4 tiles) and Undo on Lifts. Browser-checked desktop + phone in demo.
- Not checked: redo against live Hevy (demo blocks writes).
