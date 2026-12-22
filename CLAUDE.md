# LyfeDash (Muscle Mites)

A Hevy add-on: it writes the user's next target into their Hevy routines, and six pixel creatures level up when targets are hit. Live at https://lyfedash.pages.dev, entered in Hevy Labs (submissions close 2027-01-16).

React 19, TypeScript and Tailwind v4 on Vite; Supabase edge functions (Deno) and Postgres; Cloudflare Pages.

## Where things are

| Path | What |
|---|---|
| `src/cards/` | one component per card or page, with its pure helpers in `*.logic.ts` beside it |
| `src/lib/` | API client and demo mode (`data.ts`), State types (`types.ts`), workout model (`model.ts`) |
| `src/gainlings/` | sprites and display helpers |
| `supabase/functions/_shared/engine/*.mjs` | the rules: overload, rep ranges, Compounds, XP. Pure and dependency-free |
| `supabase/functions/` | the `api`, `oauth`, `webhook` and `sync` functions, their shared code and their `*.test.ts` |
| `dev/` | the sign-up workbench, a local-only page |
| `test/` | Node tests, browser tests, made-up Hevy fixtures |

## Docs

- `CONTRACT.md`: engine rules, routine writes, database, API and State shapes, Hevy API facts. Long: read the section you need.
- `SPEC.md`: what the product does and why. `SIGNUP.md`: the first-run flow. `RESTYLE.md`: the look. `DEPLOY.md`: the deploy runbook.

If a doc and the code disagree, trust the code and its tests, and fix the doc in the same change.

## Commands

| Command | Checks |
|---|---|
| `npm run check:syntax` | types, and that every script parses |
| `npm test` | engine, model, data layer, card helpers |
| `npm run test:backend` | edge functions (needs Deno 2) |
| `npm run build`, then `npm run check:dist` | the built page: seed, hosts, size budget |
| `npm run smoke` | the built page in a browser. Without Playwright's Chromium, set `LD_BROWSER_CHANNEL=msedge` |
| `npm run ci` | all of the above |

`npm run dev:signup` opens every sign-up screen at http://localhost:5174 on made-up data.

`npm run deploy:backend` and `npm run deploy:web` change the live app, so run them only when the user asks.

## Rules that are easy to miss

- **Names:** the UI says "Mites". Code and database say `gainling`. The UI never says "minion" or "Gainling".
- **Weights:** Hevy stores a dumbbell pair's combined weight. The data keeps that; the UI shows it per hand.
- **Hevy writes** change the user's real routines. They go through `writeRoutine`, which claims the routine, re-reads it, checks for conflicts and logs an undo.
- **Engine files** take `now` as an argument and use no clock, network or randomness, because Node tests, the seed script and Deno all import them.
- **Mirrored rules:** `src/gainlings/` repeats some ids, prices and level rules from `xp.mjs`. Change both; tests compare them.
- **Migrations** that have been pushed are never edited. Add a new one.
- **Private data:** `data/` and `.env*` are git-ignored and hold real workouts and secrets. Fixtures and the demo seed stay synthetic.
