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

## What it makes

- A faceless, flat-shaded, low-poly muscular mannequin, 1.80 m tall, in a relaxed A-pose.
- The body is made of filler lofts: torso, limbs, head, hands and feet.
- Each muscle is a separate closed plate that sits slightly proud of the filler. A plate is the
  convex hull of a grid laid on a loft surface (`Surf` + `patch`), so its outline is easy to see
  and easy to tap. A few pieces are hulls or ellipsoids instead (glutes, trap slope, head, hands, feet).
- The left side is modelled and the right side is mirrored from it. The arms are modelled hanging
  straight, then posed (19° out from the body, 14° bend at the elbow).
- An armature named `rig`. Every mesh is rigidly parented to one bone; there are no skin weights.
- One action, `Idle`: a 6 s seamless loop with breathing, a small weight shift (the thighs
  counter-rotate so the feet stay planted) and a gentle arm sway.
- The export is glb, Y-up, facing +Z, with flat normals and no UVs or textures. The script then
  shrinks the JSON chunk (`compact_glb`): it packs the accessors into three bufferViews, drops
  optional min/max values and shortens floats. The vertex data isn't changed.
- Budget: about 2.8k triangles and about 270 KB. The contract limits are 6k triangles and 300 KB.
  The faceted normals cost about 70 bytes per triangle, so file size runs out before triangles do.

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
