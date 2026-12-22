# LyfeDash: Hevy Labs Entry Spec

What the product does and why. The title is **Muscle Mites**; LyfeDash is the working name used in the code, repo and hosting. How the parts fit together is in `CONTRACT.md`, the first-run flow in `SIGNUP.md`, the look in `RESTYLE.md`.

## Pitch
A Hevy add-on that writes your next target into your Hevy routines. Hitting targets levels up six pixel creatures, the Mites.
- **Competition:** Hevy Labs, **Utility** category. Submissions close 2027-01-16.
- **Core:** the progressive-overload engine. The Mites are its scoreboard.
- **What's different:** apps that suggest your next set and apps that give XP per muscle already exist (NextSet, GymLevels). This entry is different because it works *inside Hevy*: it writes targets into the user's existing routines.

## Platform
- **Front end:** the static `dist/` from `npm run build`, hosted on Cloudflare Pages. Its origin is `LD_APP_ORIGIN`. Not a claude.ai artifact.
- **Back end:** Supabase.
  - **Edge functions:** OAuth code exchange and token refresh, the `workout.created` webhook, and routine writes.
  - **Postgres:** per-user tokens, XP, Gains, cosmetics and other Gainling state, rep-range confirmations, the change log for undo, and pending prompts.
- **Hevy OAuth app:**
  - **Scopes:** `read-workout`, `read-routine`, `modify-routine`, `read-exercise`.
  - **Before review:** it works for 10 accounts. It is submitted for review once the app is built.
  - **Open question for Hevy:** how long review takes, and whether judges count toward the 10 accounts.
- **OAuth details:**
  - The client secret stays server-side only.
  - Store `user_id` with the tokens. Access tokens last 1 hour. Refresh tokens are single-use: save the new one before using the new access token.
- **Webhook:**
  - Verify `Hevy-Signature` (HMAC-SHA256 of the raw body, keyed with the client secret).
  - Reply `200` within 5 s.
  - Deduplicate on `workoutId`, because Hevy retries.
- **Rate limits:**
  - 1,000 requests per 5 min per IP, shared by every user on our server.
  - `PUT /v1/routines/{routineId}`: 20 per 5 min per account.
  - Scheduled syncs run at a random minute, not on the hour.
- **Incremental sync:** use `GET /v1/workouts/events` after the first full fetch.
- **Demo mode** (`?demo`) runs on `dist/seed.json`, which is synthetic, so visitors can look around before connecting Hevy.

## Overload engine
- **Rule:** double progression within the exercise's rep range (stored in LyfeDash per routine, see "Rep-range setup").
  - All working sets reached `end` at the current weight → next target: add weight, reps at `start`.
  - Otherwise → next target: same weight, +1 rep on the lowest set.
  - A set done below the range builds up from what was done: up to 2 reps short, same weight and +1 rep; further short, a lighter weight where the bottom of the range is in reach (Epley estimate).
  - Each routine is planned from its own sessions, so the same lift on a heavy day and a volume day moves separately.
- **Working sets:** only `normal` and `failure` sets. `warmup` and `dropset` are ignored.
- **Weight jumps:**
  - Barbell: +2.5 kg.
  - Dumbbell: +1 kg per hand (Hevy stores the combined weight, so +2 kg in data).
  - Machine and cable: +2.5 kg.
  - Every exercise has an override.
- **Stall:** 3 sessions *on that exercise* with no added rep or weight. A stall triggers a prompt with three choices: deload (about 10%, pre-selected), hold, or change the rep range. Nothing is written until the user chooses.
- **Writes:**
  - After each workout (from the webhook), write the next targets into the routine. Opt-in per routine.
  - Re-read the routine immediately before every `PUT`, so edits made in Hevy are never overwritten. Notes, supersets and rest times must survive the round trip.
  - Every write is logged as a change ("Bench 80 → 82.5 kg, you hit 3×8") with an undo.
- **Workouts not done from a routine:** they earn XP but get no written targets.

### Compounds
A separate rule for squat, bench and deadlift (barbell exercises picked from the user's routines). Heavy sets don't suit "+1 rep" (110 × 3 → 110 × 4 is unsustainable), so the block works from an estimated one-rep max instead.
- **Training block:** 4 weeks. Weeks 1 to 3 are a top set of 5 @ 80%, 4 @ 85%, 3 @ 90%; week 4 is a deload. Each heavy day starts with a warm-up ramp (bar, ~40%, 60%, 75%, plus 85% before the triple). Back-off sets are short and climb with the wave: 3 × 5 @ 72%, 3 × 4 @ 76%, 2 × 3 @ 80%, deload 2 × 5 @ 60%. Weights round down to 2.5 kg. The block advances after each heavy-day session of the lift, not by the calendar.
- **Focus** (how much the block takes over the routine):
  - Very: the block's own sets on the heavy day (warm-up ramp, top set + 2–3 back-offs). If the lift is in another routine, that day becomes a light day the block also writes (3 × 5 @ 70–72%, 3 × 4 @ 75% in week 3).
  - Slightly: the block's scheme on the heavy day, keeping the routine's set count. Other days are left alone.
  - In line: the routine's sets stay as they are; the block only sets the heaviest set each week, and the other sets keep the normal rule.
- **Heavy day:** picked from the routine where the lift was heaviest in the last 4 weeks; the user can swap it.
- **Misses:** a first missed top set repeats the week. A second miss in the block re-estimates the max from the best set and starts a new block. A finished block adds a safe step to the max (bench +2.5 kg, squat and deadlift +5 kg).
- **Goal (optional weight, optional date):** tracked, never forced. The page shows blocks needed and whether the user is on track or behind. When a finished block reaches it, the lift is handed back to your own layout and Compounds turns off for it.
- **Turning it off:** the lift's old sets come back (weights scaled to the current max), and the normal rule resumes. The block's own writes have no Undo: turning it off is the way back.
- **Compound exercises skip the normal rule** in the routines the block writes. Other routines keep it.
- **Placement:** its own Compounds page in the side menu. The user sets it up only if they open it; it is not part of sign-up.

## Rep-range setup
- It happens during sign-up, after the user has met their Mites and set a weekly goal (`SIGNUP.md`).
- There is one card per routine. Every exercise's range is suggested as 8–12 (decided 2026-12-17). A single **"Looks right"** confirms the whole routine; tapping a row edits just that exercise.
  - Ranges are stored in LyfeDash, and Hevy gets fixed target reps. Hevy hides the reps when a set has a range, so the user would not see the target.
  - The first targets come from the user's last session, not the bottom of the range.
  - A routine that is skipped stays off.
- Exercises that already have a `rep_range` in Hevy are never asked about. A range the user later sets in the Hevy app wins over the stored one.
- **New exercise added to a routine:** on the next visit, a pop-up asks for only that exercise's range. It can be dismissed and reopened from the bell.
  - It is detected by comparing the routine with the last version LyfeDash saw.
  - Until it is answered, that exercise gets no target.

## The Mites
- **The six** are all owned from the start:

  | Mite | Muscle group |
  |---|---|
  | Chesty | Chest |
  | Wingman | Back |
  | Boulder | Shoulders |
  | Guns | Arms |
  | Quadzilla | Legs |
  | Abby | Abs |

- **Naming:** the UI says "Mites". The code and database say `gainling`. The UI never says "minion" or "Gainling".
- **Mapping Hevy muscle groups:**
  - Arms = biceps, triceps, forearms.
  - Back = lats, upper back, lower back, traps.
  - Legs = quads, hamstrings, glutes, calves, adductors, abductors.
  - Abs = abdominals.
  - Shoulders and chest map directly.
  - Neck and cardio earn nothing.
- **XP:**
  - A target hit (+1 rep or added weight compared with the last session on that exercise) earns 1.0 for the exercise's `primary_muscle_group` and 0.5 for each of its `secondary_muscle_groups`.
  - A new all-time PB gives a bonus to that exercise's group.
  - Hitting the weekly session goal gives a bonus to all six.
  - **XP is never lost** to deloads, stalls or missed weeks. Deleting a workout in Hevy takes back what it earned.
- **Everyone starts at level 1.** Only workouts from sign-up onwards earn XP; older ones are what new ones are compared against.
- **Mood:** **recovering** for 48 hours after its muscle was trained, **weak** after 7 days without training (the neglect signal, with a jokey line), otherwise ready.
- **Gains** are the currency, earned from workouts, PBs, goal weeks and milestones. They buy accessories and Mite backgrounds.
- **Weekly goal:** 2–7 sessions, Monday to Sunday.

## Pages
- **Home:** this week's session count, then one big door each to Squad, Lifts, Compounds and PBs.
- **Squad:** the six Mites with level and mood, the weekly goal, milestones, shop and wardrobe.
- **Lifts:** recent sessions, set by set, with next time's targets beside the newest one and an undo for each routine write. A button on each session opens its routine in Hevy.
- **Compounds:** the training blocks above.
- **PBs:** best lifts per Mite. The headline is the heaviest weight, or most reps for bodyweight moves; e1RM (Epley) and best-set volume are secondary. Warm-ups are excluded.
- **Settings:** sync, background, animation, routines and rep ranges, account.

Prompts (stall, new exercise, routine setup) pop up over Home and stay in the header bell. Off Home, the header shows a Home button whenever the sidebar is hidden. Dumbbell weights always show per hand (÷2).

## Submission (by 2027-01-16)
- Live link, public repo, three screenshots, and the intake form at developers.hevy.com/labs.
- One category: Utility. Staff favorite and Community choice need no separate entry.
