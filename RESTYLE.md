# Glass + pixel restyle

Agreed with the user on 2026-12-17. The mockup canvas is at https://claude.ai/artifact/Ne6UoxQK7orZVfb42TCKgR. Local copies of its boards are in `scratch/mockup/` (git-ignored): `Main` (Home light), `HomeDark`, `Squad`, `Logged` (workout pop-up) and `HomeBgs` (backgrounds). They are canvas files: read their inline styles and `renderVals()` for exact values. Don't copy the canvas markup format.

## Look

- **Glass panels instead of ink boxes.** Cards, nav, pills and dialogs become frosted glass:
  - light: `rgba(255,255,255,.52)`, `backdrop-filter: blur(18px) saturate(1.7)`, a 1px `rgba(255,255,255,.8)` border, a soft shadow `0 12px 32px rgba(20,16,43,.14)` and a top highlight `inset 0 1px 0 rgba(255,255,255,.95)`.
  - dark: `rgba(36,28,80,.55)` with the border at `rgba(255,255,255,.16)`.
  - The 2px ink borders and hard 4px pixel shadows go.
- **Concentric corners.** Outer radius = inner radius + padding, always. The mockup uses cards at 30 with 12 padding and tiles at 18; the stage at 32 with 8 padding and the scene at 24.
- **Pills.** Buttons, chips and the Gains count are pills (`999px`).
  - Primary button: lime `#b8f06a` with `inset 0 -3px 0 #7fc42e`.
  - Secondary button: glass.
- **What stays pixel:**
  - Gainling sprites, the pixel icons, pixel progress bars and shop scenes.
  - Pixelify Sans for words and headings, regular weight only, never bold.
- **Numbers use Silkscreen** (Google Font, regular weight), set about 0.8–0.85× the size Pixelify would be. Add a `font-num` utility and use it for every number: levels, XP, Gains, kg, sets and counts. Mixed text such as "2 of 4 sessions" wraps only the digits.
- **Body text** stays Inter.

## Backgrounds (app-wide)

The background sits fixed behind every page (Home, Squad, Lifts, PBs, Settings). It is one choice for the whole app. It is not the per-Gainling shop scenes.

| id | Light | Dark |
|---|---|---|
| `hills` (default) | Sky and hills: sky `#8fd8ff`, hills `#7fdc5a` / `#66cf4c`, ground `#b8f06a`, sun `#ffd23f`, pixel clouds | Night: sky `#1b1446`, hills `#2e7a40` / `#276b38`, ground `#245e33`, cream moon, pixel stars, faint clouds |
| `city` | Sunset bands and a skyline with lit windows. The moon/sun sits low, behind the skyline, away from the text | Night bands, near-black buildings, yellow windows, stars |
| `mountains` | Snowy peaks over a meadow | Moonlit blue snow, navy sky, stars |
| `underwater` | Bubbles, seaweed, sand | Deep blue sea, cyan plankton |
| `desert` | Sun, dunes, cacti | Purple dusk, violet dunes, moon, stars |
| `offwhite` / `lilac` / `mint` / `sky` | Flat `#f6f4fb` / `#e7e1ff` / `#d9f6e6` / `#d6ecff` | All show Ink `#1b1730` |

- Draw the worlds as crisp pixel art with `shape-rendering: crispEdges` on one SVG (or a canvas), anchored to the bottom of the viewport. Take the geometry and colours from `scratch/mockup/HomeBgs.dc.html`.
- The background must not scroll with content: use `position: fixed`.
- Light or dark follows the theme (the Daylight Dial).
- **Where the user chooses:**
  - **Settings:** an "App background" section with a thumbnail per option. The current choice is marked.
  - **Sign-up:** a picker screen in the guided flow. It is client-only, like the overload explainer, because the server's step list is fixed.
- **Storage:** `localStorage` key `ld.bg`. Default `hills`.

## Components

- **Header:** Wingman logo, "LyfeDash", the Daylight Dial (unchanged) and a glass Gains pill.
- **Bottom nav:** a floating glass pill, icons only.
  - The active icon is bigger, sitting on a lime circle.
  - Icon outlines stay black in dark mode.
- **Home:**
  - The squad grid sits in one glass card. It has no "Your squad" heading and no muscle labels.
  - Each tile shows the sprite, the name, then "LV n" with the mood chip below the level: "Weak" coral `#ff9b9b`, "Recovering" blue `#9fdcff`.
  - A weak nag strip sits under the grid.
  - Next card: overload changes show as lime Silkscreen chips with ▲.
- **Squad:** a glass stage holds the scene, background picker and milestones (Gains coin icon), as in the Squad board.
- **Workout logged pop-up:** a glass dialog, as in the Logged board.
  - XP bars fill old → new in a stagger.
  - "+X XP" pops in as its bar starts, and the note pops after the fill.
  - The bar flashes when it lands.
  - The button says "Done".
  - All motion is off under reduced motion.
- **Dialogs, Settings, Lifts, PBs, onboarding, Welcome, Preloader:** the same glass language.
