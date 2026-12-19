# DUMP: celebration pop-ups, delete revert, Mite status polish

Status: done
Mode: wave — 3 independent builders with no shared files, then one review pass
Created: 2026-12-19

## Raw dump

> When the user hits their session goal, the next time they log on a pop up appeared with a confetti animation congratualting them.
>
> Special pop up when a users muscle mite evolves. Take inspiration from Pokemon evolution animations.
>
> Is the XP based on each exercise or the workout as a whole?
>
> If i logged a workout on Hevy by accident and then deleted it, can this also be updated this app e.g. revert the XP, gains and update the database.
>
> Weekly session goal should reset on mondays.
>
> How long does a mite stay recovering and is there an label for when they are recovered?
>
> On squad page, quadzilla's main card is bigger and abby's is smaller. Make them all the same size as chesty, make sure the dress up button is in the same place.

## Clarified

- XP per exercise or workout? → **Per exercise** (codebase, `engine/xp.mjs`). Each exercise beaten vs last session: +1 XP main-muscle Mite, +0.5 secondary. PB +2 XP (+10 Gains). First session per Mite +3 XP. Goal week +3 XP to all six (+15 Gains). +5 Gains per workout.
- Deleted workout revert? → Partly exists (codebase, `sync.ts` `undoDeleted`): next sync (cron every 3h) drops the workout, undoes routine changes, removes its hit/PB/first XP and +5 Gains. Missing: goal-week and milestone rewards. **User**: also undo those; Gains never below 0; if spent Gains weren't really earned, remove bought items (newest first) until balance ≥ 0.
- Monday reset? → Already resets Mon 00:00 in user's timezone, tested (`test/engine.xp.test.mjs:79`). **User**: add a "Resets Monday" hint.
- How long recovering / recovered label? → 48h after last working set on that muscle (codebase); weak at 7 days; nothing shown between. **User**: add green "Ready" chip between; Recovering unchanged.
- Goal pop-up placement → **User**: separate dialog, after the "logged" pop-up, once per goal week.
- Evolution pop-up → **User**: flash-morph evolution per Mite on form change (and Legend), plus level-up pop-ups. Decided: non-evolution level-ups batch into one small pop-up.
- Squad card size → codebase: chip row wraps and Recovering/Weak lines add rows by mood, so height and Dress up shift.

## Groups

### backend — role: backend-builder

- [x] **T1** Deleted workout also reverts goal weeks + milestones, clamps Gains, removes unearned items
  - Files: `supabase/functions/_shared/sync.ts`, `supabase/functions/_shared/store.ts`, `supabase/functions/_shared/sync_test.ts`
  - Skills: `tdd`
  - Done when: after a delete, `goal:*` / `ms:*` xp_events whose keys `eventsFor` no longer emits are deleted; if `earned − spent < 0`, newest-bought priced items are removed from `cosmetics.owned` (and unequipped) until balance ≥ 0; deno tests cover goal-week revert, milestone revert, item removal, and no-op when nothing changes; existing tests pass.
  - Depends on: none

### celebrations — role: frontend-builder

- [x] **T2** Celebration queue + goal-hit confetti pop-up
  - Files: `src/cards/Celebrate.tsx` (new), `src/cards/celebrate.logic.ts` (new), `src/App.tsx`, `src/index.css`, `test/celebrate.test.mjs` (new)
  - Skills: `frontend-design`
  - Done when: on open, after the Logged pop-up closes, a confetti dialog shows "Weekly goal hit" (sessions/goal, streak, +15 Gains, +3 XP each Mite) once per week the goal was hit and not yet seen (`localStorage` key, first load only records); respects `prefers-reduced-motion`; logic unit-tested.
  - Depends on: none
- [x] **T3** Evolution pop-up (Pokémon-style flash morph) + batched level-up pop-up
  - Files: same as T2 (same agent)
  - Skills: `frontend-design`
  - Done when: per Mite whose form (or Legend) changed since last seen: dark dialog "What? <name> is evolving!", sprite flashes white alternating old/new form faster, light burst, reveal "<name> evolved into <Form>!"; tap skips to reveal; one per Mite in queue after goal pop-up. Level-ups without a form change show one small pop-up listing each Mite's new level/stripe. Seen state in `localStorage`; first load only records; reduced-motion skips animation; logic unit-tested.
  - Depends on: none (runs with T2)

### squad — role: frontend-builder

- [x] **T4** Squad main card same size for every Mite; Dress up fixed
  - Files: `src/cards/Squad.tsx`
  - Skills: none
  - Done when: in the browser at 375px and desktop, picking each of the six Mites (any mood) gives the same main card height and the Dress up button the same x/y.
  - Depends on: none
- [x] **T5** Green "Ready" chip (48h–7d) on Squad and Home; "Resets Monday" hint
  - Files: `src/cards/Squad.tsx`, `src/cards/Six.tsx`
  - Skills: none
  - Done when: a Mite with mood `ok` shows a green "Ready" chip (Tailwind classes, no `index.css` edit); "This week" card on Squad shows "Resets Monday"; tests + smoke pass.
  - Depends on: none (same agent as T4)

## Waves

| Wave | Tasks | Agents |
|------|-------|--------|
| 1 | T1 / T2+T3 / T4+T5 | backend-builder, frontend-builder (celebrations), frontend-builder (squad) |
| 2 | review | reviewer (scout) + browser check by me |

## New roles

none

## Skills to approve

- `tdd` — T1 — revert logic is easy to get subtly wrong; test first
- `frontend-design` — T2, T3 — confetti and evolution animation need real design care

## Results

- T1 done: revertRewards in sync.ts; 5 new deno tests pass. deno suite 65/66 — `fullSync: only workouts after xp_since earn XP` fails before and after this change (extra `welcome`/`workout:b` keys), not touched.
- T2, T3 done: Celebrate.tsx + celebrate.logic.ts, 4 unit tests. Lead fix after build: seen keys saved only when the queue is cleared (refresh mid-queue no longer drops pop-ups).
- T4 done: browser, 375px — all six Mites card 439px, Dress up at same x/y.
- T5 done: Ready chip on Home + Squad (browser checked); hint reworded to "Count resets every Monday. Goal changes apply from Monday too."
- Checks: check:syntax OK, tsc OK, npm test 162/162.
- Review notes: cosmetics CAS uses the same pattern as the live shop endpoint (ok). Dialog unmount double-close is harmless (next() is idempotent). Goal pop-up shows goal/goal if the week already rolled over (cosmetic).
- Outside review: none available.

### Follow-up (same day, user feedback)

- Level-up pop-up removed: plain level-ups already show in the Logged pop-up ("Level up! LV a → b"); evolutions keep their own pop-up.
- Goal pop-up shows that goal week's real session count (sessionsIn, user tz) instead of the current week's.
- Stale deno test fixed: `fullSync: only workouts after xp_since earn XP` now expects `welcome` and `workout:b` (sign-up +100 and per-workout +5 Gains, added after the test was written). deno 66/66, npm test 163/163.
- Edge case confirmed: Gains balance is earned − spent, recomputed after every delete, so buying a 60 item with exactly 60 then losing rewards goes negative and triggers the item removal.
