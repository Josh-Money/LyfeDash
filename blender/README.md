# blender/

`build_hero.py` builds the dashboard's hero figure from primitives and exports `assets/hero.glb`.
It downloads nothing. The `.glb` is committed, so CI and the page build don't need Blender.

## Rebuild

```sh
"C:\Program Files\Blender Foundation\Blender 5.3\blender.exe" -b --factory-startup ^
  --python blender/build_hero.py -- --out assets/hero.glb
```

Optional preview (Cycles on the CPU, because the GPU engines render blank when Blender runs headless).
Keep previews in `scratch/`, which git ignores:

```sh
... --python blender/build_hero.py -- --out assets/hero.glb --preview scratch/hero.png
# zoom in on the torso:
... -- --out scratch/tmp.glb --preview scratch/torso.png --preview-zoom 2.2 --preview-z 1.3
```

The preview is a 3×2 grid. Columns are front, 3/4 and back views. The top row uses the real
material. The bottom row gives every object a random colour, so you can check how the regions split.

Exercise actions have their own preview: `t=0 | t=1` side by side, from the pattern's camera
(`stage.json` → `camera`), with the default variant's fixed props, held prop and cable lines. Props come
from `assets/props.glb` (stand-in boxes if it is missing):

```sh
... -- --out scratch/tmp.glb --preview-action Press_Flat        # -> scratch/action_Press_Flat.png
... -- --out scratch/tmp.glb --preview-action Dip,Pull_Up --preview-dir scratch/poses
... -- --out scratch/tmp.glb --preview-action all
```

Every build also prints a contact report per action and key: IK miss (grip not reached), lowest
body/feet/hand vertex, gap to each bench support plane and, for dip and pull-up, grip-to-bar distance.

## What it makes

- A faceless, flat-shaded, low-poly muscular mannequin, 1.80 m tall, in a relaxed A-pose.
- The body is made of filler lofts: torso, limbs, head, hands and feet.
- Each muscle is a separate closed plate that sits slightly proud of the filler. A plate is the
  convex hull of a grid laid on a loft surface (`Surf` + `patch`), so its outline is easy to see
  and easy to tap. A few pieces are hulls or ellipsoids instead (glutes, trap slope, head, hands, feet).
- The left side is modelled and the right side is mirrored from it. The arms are modelled hanging
  straight, then posed (19° out from the body, 14° bend at the elbow).
- An armature named `rig`. Every mesh is rigidly parented to one bone; there are no skin weights.
- `Idle`: a 6 s seamless loop with breathing, a small weight shift (the thighs
  counter-rotate so the feet stay planted) and a gentle arm sway.
- 16 exercise actions, one per pattern in `assets/stage.json` (Press_Flat … Push_Up). Each is 2.0 s with
  exactly three LINEAR keys: t=0 contracted, t=1 stretched, t=2 = t=0. Every bone has a rotation key
  in every key; `hips` also keys its location.
- Hands are closed fists. Grip empties `x__grip__L` / `x__grip__R` sit on `hand.L/R` at the centre of
  the fist; local +X runs along the grip axis out of the thumb side.
- The export is glb, Y-up, facing +Z, with flat normals and no UVs or textures. The script then
  shrinks the JSON chunk (`compact_glb`): it packs the accessors into three bufferViews, drops
  optional min/max values, the default `"interpolation":"LINEAR"` and mesh names, and shortens floats.
  The vertex data isn't changed.
- `compact_glb` also trims the animations. The exporter samples every other frame and writes
  translation/rotation/scale for every bone. For the exercise actions it keeps only the values at
  t = 0, 1, 2 s, every bone's rotation and the hips translation, all on one shared `[0,1,2]` input;
  identical outputs share an accessor. For `Idle` it drops only scale and non-hips translation channels
  that repeat the rest value (the motion is unchanged). The build fails if an action is missing or an
  exercise action doesn't have its 20 channels.
- Budget: about 2.8k triangles and about 327 KB. The contract limits are 6k triangles and 330 KB.
  The faceted normals cost about 70 bytes per triangle, so file size runs out before triangles do.
  Each exercise action costs about 3.7 KB, mostly glTF JSON (20 channels × channel + sampler + accessor).

## Naming

Object names, regions, sides, bone names, materials and the animation are all fixed by
**CONTRACT.md → "Phase 2 — hero figure (3D) contract"**. Follow that section; it isn't repeated here.
In short: muscles are `m__<region>__<side>[n]` and everything else is `b__<part>__<side>[n]`.
Bilateral pieces are built once for `L` and mirrored to `R`.

## Editing tips

- Building happens in Blender axes: Z is up, the figure faces -Y and its left is +X. The exporter
  converts to glTF axes.
- Angles on a `Surf` go round its axis. On the torso: 0 = left side, 90 = front, -90 = back.
  On a left limb: 0 = medial, 90 = front, 180 = lateral, 270 = back.
- After any change, rebuild with `--preview` and look at both rows before committing the `.glb`.

## Exercise poses

- Poses live in `poses()` and are written in Blender axes for the **left** side; the right side is
  mirrored. Prop positions come from `stage.json` (`G()` converts glTF figure space, `place()` /
  `pulley()` look up placements). If a placement in `stage.json` changes, re-check that pose.
- A pose gives the hips (location + rotation), small spine/neck/shoulder bends, and per limb an IK
  target: `arm = {grip, g, pole}` puts the grip empty on `grip` with its +X along `g` (the wrist stays
  straight and the forearm twists to match), or `{dir, reach}` aims the arm from the shoulder. Legs use
  `{ankle, pole, foot}` IK (feet planted by default) or `{fk: (thigh, shin, foot)}`.
- `support` planes shift the hips until the body rests on a bench or seat (glutes on seats, back on
  benches, feet on the floor for push-ups); `anchor` pins a point (push-up toes). Hands on fixed bars
  (dip, pull-up, push-up floor) use the same grip at both keys, and the body moves.
- Two-hand holds are symmetric, so both grips are level and the bar sits at their midpoint.

## Props

`build_props.py` builds the exercise equipment from `assets/stage.json` ("props" block) and exports
`assets/props.glb`. Like the hero, it downloads nothing and the `.glb` is committed.

```sh
"C:\Program Files\Blender Foundation\Blender 5.3\blender.exe" -b --factory-startup ^
  --python blender/build_props.py -- --out assets/props.glb --preview scratch/props.png
```

The preview stacks three tiles: the benches, the frames (cable stack, dip bars, pull-up bar) and
the held props (scaled up 1–2.5× so the small ones are visible). The `.glb` itself has every prop at 0,0,0.

What it makes (rules in **CONTRACT.md → "`assets/props.glb`"**):

- 14 mesh objects `p__<prop>`, one mesh each, all sharing the material `prop`. Flat-shaded boxes,
  prisms and hulls; about 2k triangles and 110 KB (limits 3k and 120 KB).
- Geometry is authored in glTF/figure space (Y up, front = +Z, the figure's left = +X) and rotated
  into Blender axes just before it becomes a mesh, so the numbers in the script read like stage.json.
- Fixed props have their origin on the floor and use stage.json's dimensions exactly:
  - `bench_flat`: origin under the pad's centre; pad 1.2 m along Z, top 0.45.
  - `bench_incline`: origin under the seat/back hinge; seat runs z 0 → +0.40, back pad 0.95 m long rises toward -Z at 30°.
  - `bench_seat`: origin under the seat centre (seat z -0.16 → +0.20, top 0.48); back pad at -Z, 85°.
  - `bench_seat_low`: origin at the middle of its 1.0 m length; pad z -0.5 → +0.14 (top 0.32), foot plate at z ≈ +0.35…+0.48.
  - `cable_stack`: origin at the centre of its 0.5 × 0.4 footprint; pulley column on the +Z face.
    Child empties `x__pulley_high/mid/low` sit at the front of each pulley wheel (z = 0.295) at the stage.json heights.
  - `dip_bars`: bar centres at x = ±gap/2, bar tops at 1.25. `pullup_bar`: bar centre at y 2.35, z 0.
- Held props have their origin at the grip centre with the bar along X. Cable attachments point
  +Y on `bar_short`, `bar_long` and `rope`, and +Z on `handle` and `handle_v`.
