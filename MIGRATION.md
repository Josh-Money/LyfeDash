# Front-end migration: React + TypeScript + Tailwind (Vite)

Branch `react-migration`. The backend (`supabase/`) does not change. Goal: same features and same API calls as today,
rebuilt in React + TS, styled in the new pixel design (mockup: https://claude.ai/artifact/DsGHjVrXxboLR4TvU2P3j1).
New features (onboarding flow, weight-jump defaults per equipment, level-0 reset) are NOT part of this; leave room for them.

## Stack
- Vite 6+, React 19, TypeScript (strict), Tailwind v4 (`@tailwindcss/vite`, CSS-first `@theme`), shadcn-style layout:
  components in `src/components/ui/`, alias `@/` -> `src/`.
- Tests stay on `node:test`, run through `tsx`: `node --import tsx --test test/*.test.mjs` (Node 22.15 here).
- No other UI libraries unless needed. No router: one page, settings is a dialog/sheet.

## Layout (replaces the old src/*.js, src/*.css, src/shell.html, build.mjs)
```
index.html                 Vite entry: <meta charset="utf-8"> first, viewport, Google Fonts (Pixelify Sans 500/700, Inter 400/600/700)
vite.config.ts             react + tailwind plugins, alias @, define __API_BASE__ from process.env.LD_API_BASE ('' = demo)
tsconfig.json              strict, bundler resolution, paths @/*
src/main.tsx, src/App.tsx
src/index.css              @import "tailwindcss"; @theme tokens; light + dark (class "dark" on <html>); pixel cursor
src/lib/types.ts           State and friends, typed from CONTRACT.md ("Front end", "Wave 4 seams") + seed.json
src/lib/config.ts          export const API_BASE = __API_BASE__
src/lib/data.ts            port of data.js: start(opts) with the same injectable opts (fetch, storage, location, history, now, setTimeout, document) and the same actions (setupRoutine, answerPrompt, undo, setJump, setGoal, buy, equip, setTz, syncNow, logout, deleteAccount), demo mode via seed.json, same error messages
src/lib/useLyfe.ts         React hook wrapping data.start(): { state, status, demo, act(promise) } + flash message (6 s), replay phase
src/lib/model.ts           port of model.js (pure)
src/lib/fmt.ts             the fmt helpers from main.js
src/gainlings/sprites.ts   port of minion/sprites.js: same data, same API (render, renderGym, renderIcon, meta, types, forms, accessories, hasForm)
src/gainlings/rules.ts     port of minion/rules.js
src/gainlings/Gainling.tsx <Gainling type form mood equipped scale frame/> drawing to a <canvas> via sprites.render, image-rendering: pixelated
src/cards/*.tsx            Six (Gainlings + detail/shop/replay from minion.js), Next, Changes, Pbs, History. Keep each card's pure helpers exported from a .ts file next to it (tests use them)
src/components/            Header (logo, status, Daylight Dial, settings button), Welcome (signed-out connect screen, per mockup), Settings (port of settings.js), BottomNav
src/components/ui/daylight-dial.tsx   the 21st.dev Daylight Dial (already in place; do not edit it), used small with scene={false} as the theme switch
```
Delete `spot.js/spot.css` (glow spotlight) and `intro.js/intro.css` (old scroll intro) — the pixel design drops them. Remove `src/config.js` from .gitignore.

## Design tokens (from the mockup)
Light: bg #fbfaf6, card #ffffff, ink #14102b, muted #5b5770, line #14102b, shadow 4px 4px 0 #14102b, dash #dcd9e6, track #f1eff7.
Dark: bg #100e1c, card #1b1830, ink #f4f2ff, muted #b4b0cc, line #4a4470, shadow #000, dash #2e2a48.
Accent: lime #c9f364 (wins, active nav, primary button shadow), Gainling colours from sprites META.
Shape: square corners, 2px borders, hard offset shadow, no blur/glass. Type: Pixelify Sans for headings, numbers, buttons; Inter for body.
Cursor: pixel arrow (`public/cursor.svg`, 22x34, hotspot 1 1). Theme: follows prefers-color-scheme, overridable, saved in localStorage `ld.theme`.
Reduced motion: no hops/animations.

## Behaviour to keep (see main.js, CONTRACT.md)
- Demo mode (`?demo` or empty API base), signed-out connect screen with "Connect Hevy" link to `${API_BASE}/oauth/start`, session token from `#s=`.
- First-connect replay: Gainlings level up on screen first; setup prompts in Next wait until it ends (localStorage `ld.replayed.<demo|userId>`, `?replay` forces it). Reduced motion: no replay wait.
- Act errors flash in the header for 6 s; demo writes show "Demo: connect Hevy to use this".
- The word "minion" never shows in the UI.
- Remove the "X sessions in the last 4 weeks" card/line if it exists (agreed cut).

## Build, checks, deploy
- `npm run build` = `vite build && node scripts/seed.mjs` (seed writes dist/seed.json after Vite empties dist).
- `check:syntax` -> `tsc --noEmit` + `node --check` on remaining .mjs (scripts, test, supabase engine).
- `check:dist`: multi-file now. Keep: charset in first 1024 bytes of index.html, seed.json keys, no raw Hevy data, host allowlist across all dist text files, size budget (total JS+CSS < 350 KB raw). Drop: module-name markers, single-file and one-h1 checks (move h1 check to smoke).
- Smoke (`test/browser/smoke.mjs`): serve every dist file (not just index.html); signed-out case sets the API base another way (e.g. `window.__LD_API_BASE__` override read by config.ts, injected with addInitScript). Keep the same scenarios; update selectors to stable `data-testid`s: `card-six`, `six-tile`, `card-next`, `card-changes`, `card-pbs`, `card-history`, `connect`, `connect-link`, `home`. Keep the exactly-one-h1 check here.
- `deploy:web`: `vite build` output in dist/ to Cloudflare Pages, unchanged otherwise. `.claude/launch.json`: add a `dev` config running `npx vite --port 5173`.
- Parity test in tests: sprites accessories ids/prices == xp.mjs (exists, keep passing).
