# Sign-up and first-run flow

Agreed 2026-12-17 (grilling session). Builds on the Hevy Labs decisions; replaces the inline first-run on Home and the full XP history replay.

## Identity

- Hevy OAuth is the only way to have an account. No email, password, Apple or Google sign-in.
- The account is `users.hevy_user_id`, as today.

## The flow

A guided flow takes over the screen until it is done. Steps, in order:

1. **Connect** — the welcome screen.
2. **Growth** — one Mite evolves while the first sync runs.
3. **Goal** — how many sessions a week.
4. **Overload** — how the next target gets into Hevy. Client-only: it opens the server's `routines` step.
5. **Routines** — switch routines on, one at a time.

Then Home.

**Look (2026-12-22):** full screen on plain off-white in light colours, whatever background and theme the app is set to (`SignupBackdrop`). The app's own choice comes back afterwards. Connect has the Daylight Dial: it opens light, and turning the dial darkens that screen and saves the app's theme; the later screens stay off-white. A four-part stepper runs across the top. A lime bar at the bottom holds Back and the way on, and is the floor the Mites stand on. No pills. There is no background picker here; it is in Settings. `npm run dev:signup` opens every screen on made-up data.

### 1. Connect

- "Lift heavier. Raise a squad." with the Hevy badge as the connect button and "Look around first" (the demo) beside it.
- All six Mites stand on the lime bar and grow from scrawny to swole one by one. On phones they are one row wider than the screen that walks past; a tap stops it.
- In the lime bar: "By connecting you agree to our Privacy policy." The link goes to `/privacy`. No checkbox.
- Add a short plain-English `/privacy` page covering:
  - what is stored: workouts, routines, tokens;
  - why it is stored;
  - that nothing is sold or shared;
  - how to delete it: Settings, then Delete account.
- No terms page for now.

### 2. Growth

No XP replay: everyone starts at level 1 (see Progression). History is still read for PBs, starting targets and rep ranges.

- **While the first sync runs:** a live counter in the bottom bar: "Reading your history… 240 of 812 workouts".
  - The total comes from Hevy's workout count.
  - The sync writes `done`/`total` progress into the `sync` state as it pages.
- **The scene:** one Mite stands centred between the text and the bottom bar and evolves scrawny, toned, buff, swole, then Legend as a silhouette in gold rays.
  - Each form shows one line and its level, not when it arrives (Layer 1 below has the timing).
  - It ends with all six at level 1 dropping in: "Your turn".
  - Tapping the scene moves it on. "Skip" is there from the first second.
  - Reduced motion shows the ending at once, with the lines as a list.
- **After 90 s still syncing:** show "This is taking a while. Keep going and we'll finish in the background." The button jumps ahead. Later steps do not need the history.
- **Sync failed:** show "Couldn't read your Hevy history" with **Try again**. After two failures, also show "Continue anyway". The cron sync retries later.

### 3. Goal

- Prompt: "How many sessions a week?" with large −/+ buttons (2–7) and a week of seven blocks that fill to match.
- Pre-fill: the average sessions per week over the last 8 weeks, rounded and clamped to 2–7. With no history, pre-fill 3.
- The goal set here applies at once, not from next Monday. Later changes on the Squad page keep the Monday rule.

### 4. Overload

- "Never guess your next weight." Three bench sessions play out: the sets lifted, then the next targets with a one-line reason, while a Mite climbs a step for each. The last step is the weight going up.
- The numbers are what the engine really writes; `test/onboarding.test.mjs` runs it on them.
- It plays once, then offers "Play again". **Choose routines** goes on at any time. Back goes to the goal.

### 5. Routines

- **Which routines:** only routines done in the last 60 days, newest first. The rest sit behind "Show N older routines".
- **No history:** show all routines, with every range at 8–12.
- **No routines:** skip this step. Home shows "Make a routine in Hevy to get targets."
- **Layout:** one routine per screen, with "2 of 4" progress.
  - Each screen lists the exercises with suggested ranges. Each range is a bar with a handle at each end, from 1 to 20 reps (1 to 50 when the suggestion is already above 20).
  - Two buttons: **Turn on** and **Not this one**.
- **Skip the rest:** always visible. It ends the flow.
- Routines that were not answered stay as `range_setup` prompts and show on Home in the Next card, as today.

### Home

- An account with no workouts gets a "See it with sample data" link, which goes to `?demo`.

## Finished flag

- Add a server-side `users.onboarded_at` column.
  - Null: every sign-in, on any device, reopens the flow at the first step not done. For example, after the parade was watched, the flow opens on the goal step.
  - It is set when the user leaves the last step: Done, Skip the rest, or the end of the goal step when there are no routines.
- The migration backfills `onboarded_at = now()` for existing users.
- Delete account removes the user row, so a returning user goes through the flow again.

## Progression

### Reset

- Everyone starts at level 1 with 0 XP and no cosmetics. They start with 100 Gains (a one-off `welcome` event dated at sign-up).
- Only workouts after sign-up earn XP, Gains and milestones. Older workouts are still used to compare against: hits, PBs, stalls and starting targets.
- Existing users are reset too.

### First session bonus (recommended, not yet confirmed)

- The first workout after sign-up that trains a Gainling's muscle (primary or secondary) gives that Gainling +3 XP, which is level 2.
- Hits are not needed. A judge sees a level-up after one workout.

### XP curve and pace

- XP rules are unchanged: hit 1.0 / 0.5, PB +2 XP and +10 Gains, weekly goal +3 XP to all six and +15 Gains. Every workout after sign-up earns +5 Gains (`workout:<id>` event).
- The curve is unchanged: level L needs `3 × (L−1)²` XP. Legend needs 432.
- Pace: 4 sessions a week with each muscle twice is about 8 XP a week per Gainling, so Legend comes in about 52 weeks.

### Layer 1: forms, timed by weeks

| Form | Levels | XP from | About week |
|---|---|---|---|
| Scrawny | 1–3 | 0 | start |
| Toned | 4–5 | 27 | 3 |
| Buff | 6–8 | 75 | 9 |
| Swole | 9–12 | 192 | 24 |
| Legend | after 12 | 432 | 52 |

- This replaces "a new form every 3 levels". There are no new sprites. Only the form thresholds change, in `formForLevel` on the server (`xp.mjs`) and in the client (`rules.ts`).

### Layer 2: rank stripes, every level

- Each Gainling wears a wristband. It gains a stripe for each level within its current form, and the count resets at each new form, like belt stripes.
  - Scrawny: 0–2 stripes. Toned: 0–1. Buff: 0–2. Swole: 0–3.
  - Legend: a gold band with no stripes.
- One overlay set, shared by all six Gainlings and drawn over any outfit.
- The level-up screen shows the new stripe. A form change gets the big animation.

## Build contract (server ↔ client)

Both halves build against this. Server owns `supabase/**`, `test/engine.xp.test.mjs` and `CONTRACT.md`. Client owns `src/**`, `scripts/seed.mjs`, `test/browser/**` and the other `test/*.test.mjs`.

### Migration (new file in `supabase/migrations/`)

- `users.xp_since timestamptz not null default now()`. Only workouts with `start_time >= xp_since` earn XP, Gains or milestones.
- `users.onboarding_step text not null default 'grow'`, with a check that it is one of `grow`, `goal`, `routines`.
- `users.onboarded_at timestamptz` (null = flow not finished).
- `users.sync_done int`, `users.sync_total int` (first-sync progress; both null outside a first sync).
- Allow `'first'` in the `xp_events.kind` check.
- Reset every existing user: `xp_since = now()`, `onboarded_at = now()`, `cosmetics = '{"owned":[],"equipped":{}}'`, `goal_history = '[]'`, and delete all `xp_events`.

The OAuth upsert must not name `xp_since`, `onboarding_step` or `onboarded_at`, so a reconnect never resets them. A user who deletes the account and reconnects gets fresh defaults.

### XP engine (`xp.mjs`)

- `eventsFor` takes `xpSince` (ISO or null = no cutoff).
  - Hits and PBs are emitted only for workouts with `start_time >= xpSince`. Older workouts are still used as the sessions they are compared against.
  - Goal weeks and streaks count only sessions with `start_time >= xpSince`.
  - Session and volume milestones count only those sessions too.
- New event `kind: 'first'`, key `first:<gainlingId>`, `xp: 3`, `gains: 0`, `workoutId` set.
  - For each Gainling, it goes on the earliest workout at or after `xpSince` that has any exercise whose template maps to that Gainling (primary or secondary, same map as hits).
  - With a `workoutIds` limit, it is emitted only when that earliest workout is in the limit.
- Forms: levels 1–3 scrawny, 4–5 toned, 6–8 buff, 9–12 swole. The XP curve and `LEGEND_XP` are unchanged.
- Each Gainling in `summarize` gains `stripes`: the levels gained since the start of its current form (scrawny 0–2, toned 0–1, buff 0–2, swole 0–3; 0 for a legend).

### State additions (`GET /api/state` and every write response)

```ts
sync: { firstSyncAt, lastSyncAt, running,
        progress: { done: number; total: number | null } | null }   // non-null only while a first sync runs
onboarding: { done: boolean;                       // onboarded_at != null
              step: 'grow' | 'goal' | 'routines';
              suggestedGoal: number }              // avg sessions/week over the last 8 full weeks, rounded, clamped 2–7; 3 with no workouts
gainlings.gainlings[i].stripes: number
xpEvents[i].kind may be 'first'
```

### Endpoints

- `POST /api/onboarding` with body `{ step: 'grow' | 'goal' | 'routines' }` sets `onboarding_step`, either way (Back on steps 2 and 3), while the flow is open. Once it is done it changes nothing. Answers with State.
- `POST /api/onboarding` with body `{ done: true }` sets `onboarded_at = now()` if null. Answers with State.
- `PUT /api/goal` with body `{ goal, immediate: true }` is allowed only while `onboarded_at` is null. It writes the goal from the current week instead of next week. Otherwise it answers 400 `not_onboarding`.

### Sync

- The OAuth callback sets `sync_started_at = now()` before it redirects, so the app sees `running` at once.
- `fullSyncRun` calls Hevy `GET /v1/workouts/count` (`{ workout_count }`) first. On failure `sync_total` stays null.
  - It writes `sync_done` after each workout page.
  - It clears both columns when it finishes or fails.
- Failure, as the client sees it: `firstSyncAt == null && !running`. **Try again** calls `POST /api/sync`. That endpoint is rate-limited to 1 a minute, so a 429 shows "Wait a minute and try again."
