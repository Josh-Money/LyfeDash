# Design trials

Reference material from the December 2026 design trial. Nothing here is built into the app (`node build.mjs` reads only `src/`).

- `hybrid.html`: the approved glass + colour hybrid prototype. The app's restyle, logo intro, KPI tiles and minion tile were ported from it. Its `#minion` page is the prototype minion page.
- `hybrid-demo.html`: the A / B / A+B comparison page used to pick the direction.
- `minion-sprites.js`, `minion.js`, `minion.css`, `sprite-preview.html`: the original muscle-minion prototype. The app versions are in `src/minion/`; there, progress comes from real workouts instead of demo buttons.
- `*-desktop.png`, `*-phone.png`: screenshots of the three first trials (liquid glass, colourful, editorial). Those branches were deleted after the hybrid was merged.

To view: `python -m http.server 5104 --directory design-trials`, then open http://localhost:5104/hybrid.html.
