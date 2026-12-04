"""Build the LyfeDash exercise props procedurally and export them as one .glb.

Run headless (Blender 5.x):

    blender -b --factory-startup --python blender/build_props.py -- --out assets/props.glb
    blender -b --factory-startup --python blender/build_props.py -- --out assets/props.glb --preview scratch/props.png

Contract: CONTRACT.md -> "assets/props.glb (owner: blender)". Dimensions come from assets/stage.json
("props" block), so the poses and the props agree on seat heights, pulley heights and bar positions.

Geometry is authored directly in glTF / figure space (metres, Y up, the figure faces +Z, its left
is +X) and rotated into Blender axes (Z up) just before it becomes a mesh; the glTF exporter turns
it back. Every prop is one mesh object `p__<prop>` with its origin at (0, 0, 0):
  - fixed props: origin on the floor, facing +Z;
  - held props: origin at the grip centre, grip / bar axis along X.
"""

import argparse
import json
import math
import os
import sys

import bmesh
import bpy
from mathutils import Euler, Matrix, Vector

V = Vector
HERE = os.path.dirname(os.path.abspath(__file__))


def parse_args():
    argv = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []
    ap = argparse.ArgumentParser(prog="build_props.py")
    ap.add_argument("--out", default="assets/props.glb", help="output .glb path")
    ap.add_argument("--stage", default=os.path.join(HERE, "..", "assets", "stage.json"),
                    help="stage.json with the prop dimensions")
    ap.add_argument("--preview", default=None, help="optional PNG: every prop, spread out in a grid")
    return ap.parse_known_args(argv)[0]


# ---------------------------------------------------------------------------
# Geometry helpers (glTF space: Y up, front = +Z)
# ---------------------------------------------------------------------------


def rot(deg):
    """Rotation matrix from XYZ Euler degrees."""
    return Euler([math.radians(d) for d in deg], "XYZ").to_matrix()


def box(c, s, m=None):
    """Box points: centre c, size s, optional 3x3 rotation about the centre."""
    c = V(c)
    m = m or Matrix.Identity(3)
    return [c + m @ V((sx * s[0] / 2, sy * s[1] / 2, sz * s[2] / 2))
            for sx in (-1, 1) for sy in (-1, 1) for sz in (-1, 1)]


def pad(c, s, m=None, bev=0.022):
    """Upholstered pad: a box whose top edges are chamfered. Local +Y is the padded face."""
    c = V(c)
    m = m or Matrix.Identity(3)
    hx, hy, hz = s[0] / 2, s[1] / 2, s[2] / 2
    pts = []
    for sx in (-1, 1):
        for sz in (-1, 1):
            pts.append(V((sx * hx, -hy, sz * hz)))
            pts.append(V((sx * hx, hy - bev, sz * hz)))
            pts.append(V((sx * (hx - bev), hy, sz * (hz - bev))))
    return [c + m @ p for p in pts]


def cyl(p0, p1, r, n=6, phase=0.0):
    """Prism of n sides from p0 to p1. For an X-axis prism, angle 0 is +Z and 90 deg is -Y."""
    p0, p1 = V(p0), V(p1)
    a = (p1 - p0).normalized()
    ref = V((0, 1, 0)) if abs(a.y) < 0.9 else V((1, 0, 0))
    u = a.cross(ref).normalized()
    v = a.cross(u)
    pts = []
    for p in (p0, p1):
        for k in range(n):
            t = 2 * math.pi * (k + phase) / n
            pts.append(p + r * (math.cos(t) * u + math.sin(t) * v))
    return pts


def strut(p0, p1, w):
    """Square-section beam between two points."""
    return cyl(p0, p1, w / math.sqrt(2), n=4, phase=0.5)


def ball(c, r, sides=6, rings=2):
    c = V(c)
    pts = [c + V((0, r, 0)), c - V((0, r, 0))]
    for i in range(1, rings + 1):
        lat = math.pi * i / (rings + 1)
        for k in range(sides):
            lon = 2 * math.pi * (k + 0.5 * (i % 2)) / sides
            pts.append(c + r * V((math.sin(lat) * math.cos(lon), math.cos(lat), math.sin(lat) * math.sin(lon))))
    return pts


def hull_into(dst, points):
    """Convex hull of points, appended to the bmesh dst."""
    bm = bmesh.new()
    for p in points:
        bm.verts.new(p)
    bmesh.ops.convex_hull(bm, input=list(bm.verts), use_existing_faces=False)
    loose = [v for v in bm.verts if not v.link_faces]
    if loose:
        bmesh.ops.delete(bm, geom=loose, context="VERTS")
    bmesh.ops.remove_doubles(bm, verts=list(bm.verts), dist=1e-5)
    # merge coplanar triangles so flat faces stay one facet (and share vertices in the export)
    bmesh.ops.dissolve_limit(bm, angle_limit=math.radians(0.5), verts=list(bm.verts), edges=list(bm.edges))
    bmesh.ops.recalc_face_normals(bm, faces=list(bm.faces))
    vm = {}
    for v in bm.verts:
        vm[v] = dst.verts.new(v.co)
    for f in bm.faces:
        dst.faces.new([vm[v] for v in f.verts])
    bm.free()


def mirror_pts(points):
    return [V((-p.x, p.y, p.z)) for p in points]


# ---------------------------------------------------------------------------
# Props. Each builder returns a list of convex point sets (and optionally empties).
# ---------------------------------------------------------------------------


def both(parts):
    """Parts given for +X, plus their mirror on -X."""
    return parts + [mirror_pts(p) for p in parts]


def bench_flat(d):
    L, W, top = d["length"], d["width"], d["top"]
    parts = [pad((0, top - 0.05, 0), (W, 0.10, L)),
             box((0, top - 0.135, 0), (0.10, 0.07, L - 0.2))]
    for z in (-(L / 2 - 0.12), L / 2 - 0.12):
        parts.append(box((0, (top - 0.17 + 0.05) / 2, z), (0.07, top - 0.17 - 0.05, 0.07)))
        parts.append(box((0, 0.025, z), (W + 0.14, 0.05, 0.09)))
    return parts


def bench_incline(d):
    """Origin on the floor under the seat/back hinge. Seat runs 0..+0.40 in Z, back rises toward -Z."""
    top, ang = d["seatTop"], math.radians(d["backAngle"])
    W, back_len, th = 0.30, 0.95, 0.10
    hinge = V((0, top, -0.01))
    up = V((0, math.sin(ang), -math.cos(ang)))   # along the back pad, away from the seat
    nrm = V((0, math.cos(ang), math.sin(ang)))   # the back pad's padded face
    m = rot((d["backAngle"], 0, 0))
    parts = [pad((0, top - th / 2, 0.20), (W, th, 0.38)),
             pad(hinge + up * (back_len / 2) - nrm * (th / 2), (W, th, back_len), m)]
    z_back = (hinge + up * back_len).z
    parts.append(box((0, 0.065, (z_back + 0.38) / 2), (0.09, 0.05, 0.38 - z_back)))       # floor beam
    parts.append(box((0, (top - th + 0.09) / 2, 0.20), (0.07, top - th - 0.09, 0.07)))   # seat post
    p_top = hinge + up * 0.62 - nrm * th
    parts.append(strut((0, 0.08, z_back + 0.12), p_top, 0.06))                          # back strut
    for z in (0.38, z_back + 0.04):
        parts.append(box((0, 0.025, z), (W + 0.14, 0.05, 0.09)))
    return parts


def bench_seat(d):
    """Origin on the floor under the seat centre; upright back pad at -Z, sitter faces +Z."""
    top, ang = d["seatTop"], math.radians(d["backAngle"])
    W, depth, th = 0.34, 0.36, 0.10
    z_rear = -depth / 2 + 0.02
    base = V((0, top + 0.03, z_rear - 0.01))
    up = V((0, math.sin(ang), -math.cos(ang)))
    nrm = V((0, math.cos(ang), math.sin(ang)))
    m = rot((d["backAngle"], 0, 0))
    back_len = 0.62
    parts = [pad((0, top - th / 2, 0.02), (W, th, depth)),
             pad(base + up * (back_len / 2) - nrm * (th * 0.45), (W - 0.02, th * 0.9, back_len), m),
             box((0, (top - th + 0.05) / 2, 0.0), (0.08, top - th - 0.05, 0.08)),
             strut((0, top - th - 0.02, -0.03), base + up * 0.25 - nrm * (th * 0.9), 0.06),
             box((0, 0.025, 0.0), (W + 0.16, 0.05, 0.09)),
             box((0, 0.025, -0.02), (0.09, 0.05, depth + 0.20))]
    return parts


def bench_seat_low(d):
    """Origin on the floor at the middle of the bench's length; pad toward -Z, foot plate at +Z."""
    top, L = d["seatTop"], d["length"]
    th, W = 0.10, 0.30
    z0, z1 = -L / 2, 0.14
    parts = [pad((0, top - th / 2, (z0 + z1) / 2), (W, th, z1 - z0)),
             box((0, 0.08, 0), (0.12, 0.06, L - 0.04))]
    for z in (z0 + 0.10, z1 - 0.10):
        parts.append(box((0, (top - th + 0.11) / 2, z), (0.07, top - th - 0.11, 0.07)))
    for z in (z0 + 0.06, L / 2 - 0.10):
        parts.append(box((0, 0.025, z), (W + 0.12, 0.05, 0.09)))
    # foot plate, its top tipped 20 deg away from the sitter
    tilt = rot((20, 0, 0))
    bottom = V((0, 0.12, L / 2 - 0.15))
    plate_up = tilt @ V((0, 1, 0))
    parts.append(box(bottom + plate_up * 0.16, (0.40, 0.32, 0.035), tilt))
    parts.append(strut((0, 0.10, L / 2 - 0.20), bottom + plate_up * 0.12 + V((0, 0, 0.04)), 0.05))
    return parts


def cable_stack(d):
    """Origin on the floor at the footprint centre; pulley column on the +Z face."""
    H, W, D = d["height"], d["width"], d["depth"]
    # footprint is exactly W x D; only the pulley wheels stick out past z = +D/2
    parts = [box((0, 0.03, 0), (W, 0.06, D)),
             box((0, H - 0.03, -0.02), (W, 0.06, D - 0.04))]
    for x in (-(W / 2 - 0.03), W / 2 - 0.03):
        parts.append(box((x, H / 2, -0.04), (0.06, H - 0.06, 0.09)))
    # weight stack: 10 plates on two guide rods, with a top cap
    n, ph, gap = 10, 0.055, 0.009
    for i in range(n):
        parts.append(box((0, 0.06 + ph / 2 + i * (ph + gap), -0.05), (0.32, ph, 0.20)))
    stack_top = 0.06 + n * (ph + gap)
    parts.append(box((0, stack_top + 0.04, -0.05), (0.22, 0.07, 0.14)))
    for x in (-0.12, 0.12):
        parts.append(cyl((x, stack_top, -0.05), (x, H - 0.06, -0.05), 0.013, n=6))
    # pulley column, its front face on z = +D/2
    parts.append(box((0, H / 2, D / 2 - 0.035), (0.10, H - 0.10, 0.07)))
    empties = {}
    wheel_r, wheel_z = 0.05, D / 2 + 0.045
    for name, h in d["pulleys"].items():
        parts.append(box((0, h, D / 2 + 0.01), (0.12, 0.13, 0.05)))                      # bracket
        parts.append(cyl((-0.025, h, wheel_z), (0.025, h, wheel_z), wheel_r, n=8))         # wheel
        empties["x__" + name] = V((0, h, wheel_z + wheel_r))
    return parts, empties


def dip_bars(d):
    top, gap, L = d["barTop"], d["gap"], d["length"]
    r = 0.025
    x = gap / 2
    zp = L / 2 - 0.05
    parts = [cyl((x, top - r, -L / 2), (x, top - r, L / 2), r, n=8),
             box((x, 0.025, 0), (0.07, 0.05, L + 0.12))]
    for z in (-zp, zp):
        parts.append(box((x, (top - 2 * r) / 2, z), (0.055, top - 2 * r, 0.055)))
    parts = both(parts)
    for z in (-zp, zp):
        parts.append(box((0, 0.025, z), (gap + 0.07, 0.05, 0.06)))
    return parts


def pullup_bar(d):
    h, W = d["barHeight"], d["width"]
    x = W / 2
    parts = [cyl((-x - 0.06, h, 0), (x + 0.06, h, 0), 0.02, n=8)]
    side = [box((x, (h + 0.07) / 2, 0), (0.07, h + 0.07, 0.07)),
            box((x, 0.025, 0), (0.10, 0.05, 0.90)),
            strut((x, 0.05, -0.38), (x, 0.55, -0.03), 0.045),
            strut((x, 0.05, 0.38), (x, 0.55, 0.03), 0.045)]
    return parts + both(side)


def barbell(d):
    L = d["length"]
    end = L / 2
    parts = [cyl((-0.64, 0, 0), (0.64, 0, 0), 0.016, n=6)]
    side = [cyl((0.64, 0, 0), (end, 0, 0), 0.026, n=6),           # sleeve
            cyl((0.62, 0, 0), (0.66, 0, 0), 0.04, n=8),           # inner collar
            cyl((0.66, 0, 0), (0.715, 0, 0), 0.20, n=12),         # big plate
            cyl((0.715, 0, 0), (0.755, 0, 0), 0.155, n=10),       # small plate
            cyl((0.755, 0, 0), (0.78, 0, 0), 0.036, n=8)]         # clip
    return parts + both(side)


def dumbbell(d):
    end = d["length"] / 2
    parts = [cyl((-0.07, 0, 0), (0.07, 0, 0), 0.017, n=6)]
    side = [cyl((0.065, 0, 0), (0.08, 0, 0), 0.03, n=6),
            cyl((0.08, 0, 0), (end, 0, 0), 0.08, n=6)]          # hex head, flat side down
    return parts + both(side)


def handle(d):
    """Single D-handle: grip along X, its strap meeting at a ring toward +Z."""
    end = d["length"] / 2
    parts = [cyl((-end + 0.015, 0, 0), (end - 0.015, 0, 0), 0.019, n=6),
             strut((0, 0, 0.11), (0, 0, 0.14), 0.025)]
    side = [cyl((end - 0.015, 0, 0), (end, 0, 0), 0.028, n=6),
            strut((end - 0.008, 0, 0), (0.008, 0, 0.115), 0.016)]
    return parts + both(side)


def handle_v(d):
    """Close-grip V handle: short grip bar along X, V frame meeting toward +Z."""
    end = d["length"] / 2
    parts = [cyl((-end + 0.02, 0, 0), (end - 0.02, 0, 0), 0.019, n=6),
             cyl((0, 0, 0.15), (0, 0, 0.20), 0.022, n=6)]
    side = [cyl((end - 0.02, 0, 0), (end, 0, 0), 0.03, n=6),
            strut((end - 0.01, 0, 0), (0.01, 0, 0.16), 0.022)]
    return parts + both(side)


def bar_short(d):
    end = d["length"] / 2
    parts = [cyl((-end + 0.02, 0, 0), (end - 0.02, 0, 0), 0.016, n=6),
             cyl((0, 0, 0), (0, 0.07, 0), 0.022, n=6),           # swivel to the cable, up
             box((0, 0.085, 0), (0.016, 0.03, 0.04))]
    side = [cyl((end - 0.02, 0, 0), (end, 0, 0), 0.024, n=6)]
    return parts + both(side)


def bar_long(d):
    """Lat bar: straight middle, ends bent down; cable swivel up."""
    end = d["length"] / 2
    bend = end - 0.17
    parts = [cyl((-bend, 0, 0), (bend, 0, 0), 0.017, n=6),
             cyl((0, 0, 0), (0, 0.07, 0), 0.024, n=6),
             box((0, 0.088, 0), (0.016, 0.035, 0.045))]
    tip = V((end - 0.02, -0.07, 0))
    side = [cyl((bend - 0.005, 0.002, 0), tip, 0.017, n=6),
            cyl(tip - V((0.01, -0.004, 0)), V((end, -0.076, 0)), 0.024, n=6)]
    return parts + both(side)


def rope(d):
    """Tricep rope: two strands from a centre clamp, knobs at the ends."""
    end = d["length"] / 2
    knob = 0.032
    parts = [cyl((-0.04, 0, 0), (0.04, 0, 0), 0.028, n=8),
             strut((0, 0.02, 0), (0, 0.075, 0), 0.03)]
    side = [cyl((0.035, 0, 0), (end - knob * 1.5, 0, 0), 0.021, n=6),
            ball((end - knob, 0, 0), knob)]
    return parts + both(side)


BUILDERS = {
    "bench_flat": bench_flat, "bench_incline": bench_incline, "bench_seat": bench_seat,
    "bench_seat_low": bench_seat_low, "cable_stack": cable_stack, "dip_bars": dip_bars,
    "pullup_bar": pullup_bar, "barbell": barbell, "dumbbell": dumbbell, "handle": handle,
    "handle_v": handle_v, "bar_short": bar_short, "bar_long": bar_long, "rope": rope,
}

# glTF (x, y, z) -> Blender (x, -z, y): +90 deg about X
TO_BLENDER = Matrix.Rotation(math.radians(90), 4, "X")


def clear_scene():
    for ob in list(bpy.data.objects):
        bpy.data.objects.remove(ob, do_unlink=True)
    for coll in (bpy.data.meshes, bpy.data.materials, bpy.data.cameras, bpy.data.lights):
        for item in list(coll):
            coll.remove(item)


def make_material(name, rgb):
    mat = bpy.data.materials.new(name)
    mat.diffuse_color = (*rgb, 1.0)
    mat.use_nodes = True
    bsdf = mat.node_tree.nodes.get("Principled BSDF")
    if bsdf:
        bsdf.inputs["Base Color"].default_value = (*rgb, 1.0)
        bsdf.inputs["Roughness"].default_value = 0.75
    return mat


def build_props(stage, mat):
    """Returns ({prop: object}, [empties])."""
    objs, empties = {}, []
    coll = bpy.context.scene.collection
    for prop, dims in stage["props"].items():
        if prop not in BUILDERS:
            raise SystemExit(f"[props] stage.json lists '{prop}' but there is no builder for it")
        res = BUILDERS[prop](dims)
        parts, marks = res if isinstance(res, tuple) else (res, {})
        bm = bmesh.new()
        for pts in parts:
            hull_into(bm, pts)
        bmesh.ops.transform(bm, matrix=TO_BLENDER, verts=list(bm.verts))
        name = "p__" + prop
        me = bpy.data.meshes.new(name)
        bm.to_mesh(me)
        bm.free()
        for poly in me.polygons:
            poly.use_smooth = False
        me.materials.append(mat)
        ob = bpy.data.objects.new(name, me)
        coll.objects.link(ob)
        objs[prop] = ob
        for ename, pos in marks.items():
            em = bpy.data.objects.new(ename, None)
            em.empty_display_type = "PLAIN_AXES"
            em.empty_display_size = 0.05
            coll.objects.link(em)
            em.parent = ob
            em.location = TO_BLENDER @ pos
            empties.append(em)
    missing = set(BUILDERS) - set(objs)
    if missing:
        print(f"[props] warning: stage.json has no dimensions for {sorted(missing)}; not built")
    return objs, empties


# ---------------------------------------------------------------------------
# Preview
# ---------------------------------------------------------------------------

FIXED_ROWS = [["bench_flat", "bench_incline", "bench_seat", "bench_seat_low"],
              ["cable_stack", "dip_bars", "pullup_bar"]]
HELD = ["barbell", "bar_long", "bar_short", "rope", "handle_v", "handle", "dumbbell"]


def render_preview(path, objs):
    """Cycles CPU render, three tiles stacked: benches, frames, then the held props (scaled up 1-2.5x).

    Runs after export, so moving and scaling the props never reaches the .glb.
    """
    import numpy as np

    scene = bpy.context.scene
    scene.render.engine = "CYCLES"
    scene.cycles.device = "CPU"
    scene.cycles.samples = 12
    scene.cycles.use_denoising = False
    scene.cycles.max_bounces = 2
    if scene.world is None:
        scene.world = bpy.data.worlds.new("World")
    scene.world.use_nodes = True
    bg = scene.world.node_tree.nodes.get("Background")
    bg.inputs[0].default_value = (0.012, 0.013, 0.012, 1)
    bg.inputs[1].default_value = 1.0
    scene.render.film_transparent = False
    scene.render.resolution_x, scene.render.resolution_y = 1000, 560
    scene.render.resolution_percentage = 100
    scene.render.image_settings.file_format = "PNG"
    scene.view_settings.view_transform = "Standard"

    cam_data = bpy.data.cameras.new("preview_cam")
    cam_data.type = "ORTHO"
    cam = bpy.data.objects.new("preview_cam", cam_data)
    scene.collection.objects.link(cam)
    scene.camera = cam
    for name, energy, colour, deg in (("key", 3.2, (1, 0.97, 0.92), (-35, -30, 0)),
                                      ("fill", 0.8, (0.8, 0.85, 1), (-10, 40, 0)),
                                      ("rim", 4.0, (0.75, 1, 0.3), (200, 0, 0))):
        ld = bpy.data.lights.new(name, "SUN")
        ld.energy = energy
        ld.color = colour
        ld.angle = math.radians(2)
        lo = bpy.data.objects.new(name, ld)
        scene.collection.objects.link(lo)
        lo.parent = cam
        lo.rotation_euler = [math.radians(d) for d in deg]

    def aim(target, yaw, elev, scale):
        a, e = math.radians(yaw), math.radians(elev)
        t = V(target)
        cam.location = t + 12 * V((math.sin(a) * math.cos(e), -math.cos(a) * math.cos(e), math.sin(e)))
        cam.rotation_euler = (math.radians(90 - elev), 0, a)
        cam_data.ortho_scale = scale

    tiles_spec = []
    # Blender axes here: X right, -Y toward the camera (the props' front), Z up
    for row, spacing in ((FIXED_ROWS[0], 1.45), (FIXED_ROWS[1], 1.75)):
        place = {p: (V(((i - (len(row) - 1) / 2) * spacing, 0, 0)), 1.0) for i, p in enumerate(row)}
        width = spacing * len(row)
        big = row is FIXED_ROWS[1]
        tiles_spec.append((place, (0, 0, 1.2 if big else 0.45), 30, 18, width * (1.2 if big else 0.9)))
    held = {"barbell": (V((0, 0, 2.15)), 1.0), "bar_long": (V((0, 0, 1.65)), 1.5),
            "bar_short": (V((-0.75, 0, 1.1)), 2.0), "rope": (V((0.75, 0, 1.1)), 2.0),
            "handle_v": (V((-1.0, 0, 0.4)), 2.5), "handle": (V((0, 0, 0.4)), 2.5),
            "dumbbell": (V((1.0, 0, 0.4)), 2.5)}
    tiles_spec.append((held, (0, 0, 1.25), 20, 25, 4.4))

    tmp_dir = os.path.dirname(os.path.abspath(path))
    os.makedirs(tmp_dir, exist_ok=True)
    tiles = []
    for i, (place, target, yaw, elev, scale) in enumerate(tiles_spec):
        for p, ob in objs.items():
            ob.hide_render = p not in place
            if p in place:
                ob.location, s = place[p]
                ob.scale = (s, s, s)
        aim(target, yaw, elev, scale)
        tmp = os.path.join(tmp_dir, f"_props_tile_{i}.png")
        scene.render.filepath = tmp
        bpy.ops.render.render(write_still=True)
        img = bpy.data.images.load(tmp)
        px = np.empty(img.size[0] * img.size[1] * 4, dtype=np.float32)
        img.pixels.foreach_get(px)
        tiles.append(px.reshape(img.size[1], img.size[0], 4))
        bpy.data.images.remove(img)
        os.remove(tmp)
    grid = np.concatenate(tiles[::-1], axis=0)  # images are bottom-up: first tile on top
    h, w = grid.shape[:2]
    out = bpy.data.images.new("preview_grid", w, h, alpha=True)
    out.pixels.foreach_set(grid.ravel())
    out.filepath_raw = os.path.abspath(path)
    out.file_format = "PNG"
    out.save()
    print(f"[props] preview -> {path}")


def compact_glb(path, digits=6):
    """Shrink the glb without touching the geometry.

    - packs all accessors into three bufferViews (vertex attributes, indices, animation) instead of
      one per accessor;
    - drops optional min/max (kept where glTF requires them: POSITION and animation inputs);
    - shortens floats in node transforms and materials.
    """
    import json
    import struct

    with open(path, "rb") as f:
        data = f.read()
    magic, version, _ = struct.unpack_from("<III", data, 0)
    jlen, _ = struct.unpack_from("<II", data, 12)
    gltf = json.loads(data[20:20 + jlen])
    blen, _ = struct.unpack_from("<II", data, 20 + jlen)
    bin_in = data[28 + jlen:28 + jlen + blen]

    comp = {5120: 1, 5121: 1, 5122: 2, 5123: 2, 5125: 4, 5126: 4}
    ncomp = {"SCALAR": 1, "VEC2": 2, "VEC3": 3, "VEC4": 4, "MAT4": 16}
    acc, views = gltf["accessors"], gltf["bufferViews"]

    keep_minmax = set()
    group = {}
    for mesh in gltf["meshes"]:
        for prim in mesh["primitives"]:
            keep_minmax.add(prim["attributes"]["POSITION"])
            for a in prim["attributes"].values():
                group[a] = "vertex"
            if "indices" in prim:
                group[prim["indices"]] = "index"
    for anim in gltf.get("animations", []):
        for s in anim["samplers"]:
            keep_minmax.add(s["input"])
            group[s["input"]] = group[s["output"]] = "anim"
    vertex_ok = all(acc[i]["type"] == "VEC3" and acc[i]["componentType"] == 5126
                    for i, g in group.items() if g == "vertex")
    if not vertex_ok or any("byteStride" in v for v in views) or len(group) != len(acc):
        print("[props] compact_glb: unexpected layout, only shortening floats")
        group = None

    if group is not None:
        chunks = {"vertex": bytearray(), "index": bytearray(), "anim": bytearray()}
        for i, a in enumerate(acc):
            view = views[a["bufferView"]]
            start = view.get("byteOffset", 0) + a.get("byteOffset", 0)
            size = a["count"] * ncomp[a["type"]] * comp[a["componentType"]]
            buf = chunks[group[i]]
            buf.extend(b"\0" * ((4 - len(buf) % 4) % 4))
            a["byteOffset"] = len(buf)
            buf.extend(bin_in[start:start + size])
            a["bufferView"] = group[i]
            if i not in keep_minmax:
                a.pop("min", None)
                a.pop("max", None)
        new_views, binary, index_of = [], bytearray(), {}
        for name, target, stride in (("vertex", 34962, 12), ("index", 34963, None), ("anim", None, None)):
            buf = chunks[name]
            if not buf:
                continue
            binary.extend(b"\0" * ((4 - len(binary) % 4) % 4))
            v = {"buffer": 0, "byteOffset": len(binary), "byteLength": len(buf)}
            if stride:
                v["byteStride"] = stride
            if target:
                v["target"] = target
            index_of[name] = len(new_views)
            new_views.append(v)
            binary.extend(buf)
        for a in acc:
            a["bufferView"] = index_of[a["bufferView"]]
        gltf["bufferViews"] = new_views
        binary.extend(b"\0" * ((4 - len(binary) % 4) % 4))
        gltf["buffers"] = [{"byteLength": len(binary)}]
        bin_out = bytes(binary)
    else:
        bin_out = bin_in

    def rnd(x, key=None):
        if key in ("min", "max"):
            return x  # must match the float32 data exactly
        if isinstance(x, float):
            r = float(f"{x:.{digits}g}")
            return int(r) if r == int(r) and abs(r) < 1e9 else r
        if isinstance(x, list):
            return [rnd(i) for i in x]
        if isinstance(x, dict):
            return {k: rnd(v, k) for k, v in x.items()}
        return x

    js = json.dumps(rnd(gltf), separators=(",", ":")).encode("utf-8")
    js += b" " * ((4 - len(js) % 4) % 4)
    total = 12 + 8 + len(js) + 8 + len(bin_out)
    with open(path, "wb") as f:
        f.write(struct.pack("<III", magic, version, total))
        f.write(struct.pack("<II", len(js), 0x4E4F534A))
        f.write(js)
        f.write(struct.pack("<II", len(bin_out), 0x004E4942))
        f.write(bin_out)



# ---------------------------------------------------------------------------
# Main
# ---------------------------------------------------------------------------


def main():
    args = parse_args()
    with open(args.stage, encoding="utf-8") as f:
        stage = json.load(f)
    clear_scene()
    mat = make_material("prop", (0.55, 0.56, 0.58))
    objs, empties = build_props(stage, mat)

    tris = 0
    for prop, ob in objs.items():
        t = sum(len(p.vertices) - 2 for p in ob.data.polygons)
        tris += t
        print(f"[props]   p__{prop}: {t} triangles")
    print(f"[props] objects={len(objs)} empties={len(empties)} triangles={tris}")

    out = os.path.abspath(args.out)
    os.makedirs(os.path.dirname(out), exist_ok=True)
    bpy.ops.object.select_all(action="DESELECT")
    for ob in list(objs.values()) + empties:
        ob.select_set(True)
    bpy.ops.export_scene.gltf(
        filepath=out,
        export_format="GLB",
        use_selection=True,
        export_yup=True,
        export_apply=True,
        export_texcoords=False,
        export_normals=True,
        export_tangents=False,
        export_materials="EXPORT",
        export_vertex_color="NONE",
        export_cameras=False,
        export_lights=False,
        export_extras=False,
        export_skins=False,
        export_morph=False,
        export_animations=False,
    )
    compact_glb(out)
    print(f"[props] wrote {out} ({os.path.getsize(out)} bytes)")

    if args.preview:
        render_preview(args.preview, objs)


main()
