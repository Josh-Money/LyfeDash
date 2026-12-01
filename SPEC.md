# LyfeDash — Workout Dashboard Spec

Agreed 2026-12-01 (grilling session).

## Delivery
- **Form:** private claude.ai Artifact; source files kept in `LyfeDash/`.
- **Data:** snapshot baked in at publish (instant first paint) **+ live refresh** via the Hevy connector (`mcp` capability, server `"Hevy"`, tool `get_user_workouts`) on open and every few minutes while open.
  - Cache full history; on load fetch only the newest page(s).
  - Must degrade gracefully if the connector is denied/slow — snapshot still renders.
- **Persistence:** artifact `db`, per-user (`data/users/<id>/...`) — pinned goals, seen-workout ids, exercise→animation overrides.
- **Hevy Pro:** user is *not* Pro, so the official REST API/webhooks are out; the connector route doesn't need it.

## PBs (per exercise)
- **Headline:** heaviest weight.
- **Bodyweight moves** (Pull Up, Push Up, etc.): most reps.
- **Secondary:** estimated 1RM (Epley) and best set volume (weight × reps).
- **Not tracked:** rep PBs at a given weight.
- Warm-up sets excluded from PBs.
- **Dumbbell exercises** (`(Dumbbell)` in title): Hevy data is the combined weight → display **per dumbbell** (÷2), e.g. "40 kg/hand".

## Goals
- **Pinned goals** set and edited by the user on the page (e.g. "Bench 120 kg", "15 pull-ups", "4 sessions/week"), with progress bars.
- **Auto-suggested next target** for every other exercise (next sensible increment / round number), with projected date at current pace.

## Layout (phone-first, scales to 2–3 cols on desktop)
1. New-workout overlay (see below)
2. Headline numbers (2×2): sessions this week/month, weekly streak, weekly volume vs last week, avg session length
3. PB board: card per exercise — heaviest weight headline, e1RM + best set volume, date, sparkline; swipeable on phone
4. Goals: pinned, then suggested
5. Weekly sets per muscle group (chest, back, shoulders, biceps, triceps, legs)
6. History: calendar heatmap + expandable recent sessions (with Replay)
- Out of scope for now: RPE trends, bodyweight, cardio.

## New-workout overlay
- Full-screen; header "PULL A · Tue 1 Dec · 45 min".
- One exercise at a time: looping figure, name, sets, PB badge if any.
- Auto-advance ~4 s; tap/swipe to advance; Skip closes.
- Ends on summary card: total volume, new PBs, goal progress → fades into dashboard.
- Multiple unseen workouts: play **only the latest**; summary notes "+N more sessions since you last checked".
- Marked seen on finish or skip. Replay available from history.

## Figures
- Own-drawn **solid side-view silhouette** + outlined equipment (bench, barbell, dumbbells, cable stack, pull-up bar, dip bars, pec deck).
- Working muscles glow in accent during the rep; ~2 s rep cycle, eased (slow eccentric, faster concentric).
- ~10 base movement patterns with equipment variants: flat/incline press, overhead press, fly, pushdown/extension, lateral raise, dip, row, pulldown/pull-up, curl, shrug (+ reverse fly, push-up).
- Unmatched exercises fall back to closest pattern; user can override mapping on the page.

## Visual style
- Dark, high-contrast; near-black background.
- Single accent: **electric lime** — reserved for PBs, muscle glow, goal progress.
- Condensed athletic display face for big numbers; neutral readable sans for body.
- Build with the impeccable / ui-ux-pro-max design skills.

## Observed data notes
- Split: Push A/B, Pull A/B; ~40 workouts total (4 pages × 10); no recent leg work.
- Units: kg, km.
