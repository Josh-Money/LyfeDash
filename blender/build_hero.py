"""Build the LyfeDash hero figure procedurally and export it as a .glb.

Run headless (Blender 5.x):

    blender -b --factory-startup --python blender/build_hero.py -- --out assets/hero.glb
    blender -b --factory-startup --python blender/build_hero.py -- --out assets/hero.glb --preview scratch/hero.png

The figure is a faceless, faceted low-poly muscular mannequin built from convex hulls and lofts.
Naming, rig and animation follow the "Phase 2 - hero figure (3D) contract" in CONTRACT.md; the exercise
actions and grip empties follow "Phase 3" there and pose against the props placed by assets/stage.json.

    ... -- --out scratch/tmp.glb --preview-action Press_Flat          (or Name,Name or all)

Blender axes while building: Z up, the figure faces -Y, the character's left is +X.
The glTF exporter (Y-up) turns that into Y up, facing +Z.
"""

import argparse
import math
import os
import sys

import bmesh
import bpy
from mathutils import Euler, Matrix, Quaternion, Vector

# ---------------------------------------------------------------------------
# Arguments
# ---------------------------------------------------------------------------


def parse_args():
    argv = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []
    ap = argparse.ArgumentParser(prog="build_hero.py")
    ap.add_argument("--out", default="assets/hero.glb", help="output .glb path")
    ap.add_argument("--preview", default=None, help="optional PNG: front, 3/4 and back views")
    ap.add_argument("--preview-zoom", type=float, default=1.0, help="zoom factor for the preview")
    ap.add_argument("--preview-z", type=float, default=0.93, help="preview camera height (m)")
    ap.add_argument("--preview-action", default=None,
                    help="render t=0 | t=1 of an exercise action (Name, Name,Name or all) with its props")
    ap.add_argument("--preview-dir", default="scratch", help="folder for --preview-action images")
    return ap.parse_known_args(argv)[0]


# ---------------------------------------------------------------------------
# Geometry helpers
# ---------------------------------------------------------------------------

V = Vector
FRONT = V((0.0, -1.0, 0.0))


def rot(deg):
    """Rotation matrix from XYZ Euler degrees."""
    return Euler([math.radians(d) for d in deg], "XYZ").to_matrix()


def ell_pts(center, radii, deg=(0, 0, 0), sides=8, rings=4, clips=(), deform=None, phase=0.5):
    """Points of a lat-long ellipsoid (poles on local Z), optionally deformed and clipped.

    clips: (point, normal) planes; points on the +normal side are pushed back onto the plane.
    deform: f(Vector unit-sphere point) -> Vector, applied before scaling.
    """
    c = V(center)
    m = rot(deg)
    pts = []
    unit = [V((0, 0, 1)), V((0, 0, -1))]
    for i in range(1, rings + 1):
        lat = math.pi * i / (rings + 1)
        for k in range(sides):
            lon = 2 * math.pi * (k + phase * (i % 2)) / sides
            unit.append(V((math.sin(lat) * math.cos(lon), math.sin(lat) * math.sin(lon), math.cos(lat))))
    for u in unit:
        if deform:
            u = deform(u)
        p = c + m @ V((u.x * radii[0], u.y * radii[1], u.z * radii[2]))
        for (pp, nn) in clips:
            pp, nn = V(pp), V(nn).normalized()
            d = (p - pp).dot(nn)
            if d > 0:
                p = p - nn * d
        pts.append(p)
    return pts


def hull(points):
    bm = bmesh.new()
    for p in points:
        bm.verts.new(p)
    bm.verts.ensure_lookup_table()
    bmesh.ops.convex_hull(bm, input=list(bm.verts), use_existing_faces=False)
    loose = [v for v in bm.verts if not v.link_faces]
    if loose:
        bmesh.ops.delete(bm, geom=loose, context="VERTS")
    bmesh.ops.remove_doubles(bm, verts=list(bm.verts), dist=1e-5)
    bmesh.ops.recalc_face_normals(bm, faces=list(bm.faces))
    return bm


def blob(center, radii, deg=(0, 0, 0), sides=8, rings=4, clips=(), deform=None):
    return hull(ell_pts(center, radii, deg, sides, rings, clips, deform))


def loft(rings, sides=8, cap0=0.0, cap1=0.0, ref=FRONT, phase=0.5):
    """Tube through ring centres. rings: [(center, rx, ry)] where rx is lateral, ry front/back.

    cap0/cap1: 0 for a flat cap, >0 for a pointed cap that extends that far past the end ring.
    """
    cs = [V(r[0]) for r in rings]
    n = len(cs)
    bm = bmesh.new()
    loops = []
    for i, (c, rx, ry) in enumerate(zip(cs, [r[1] for r in rings], [r[2] for r in rings])):
        t = (cs[min(i + 1, n - 1)] - cs[max(i - 1, 0)]).normalized()
        r = V(ref)
        if abs(r.dot(t)) > 0.95:
            r = V((0, 0, 1))
        u = (r - r.dot(t) * t).normalized()  # front / back
        v = t.cross(u).normalized()  # lateral
        ring = []
        for k in range(sides):
            a = 2 * math.pi * (k + phase) / sides
            ring.append(bm.verts.new(c + v * (rx * math.cos(a)) + u * (ry * math.sin(a))))
        loops.append((ring, t))
    for i in range(n - 1):
        a, b = loops[i][0], loops[i + 1][0]
        for k in range(sides):
            bm.faces.new((a[k], a[(k + 1) % sides], b[(k + 1) % sides], b[k]))
    for idx, ext, sgn in ((0, cap0, -1), (n - 1, cap1, 1)):
        ring, t = loops[idx]
        if ext > 0:
            tip = bm.verts.new(cs[idx] + t * (ext * sgn))
            for k in range(sides):
                bm.faces.new((ring[k], ring[(k + 1) % sides], tip))
        else:
            bm.faces.new(ring)
    bmesh.ops.recalc_face_normals(bm, faces=list(bm.faces))
    return bm


class Surf:
    """A loft surface that muscles are laid onto.

    rings: [(center, rx, ry)]. Angles (degrees) go round the axis: for the torso (axis up) 0 = the
    figure's left (+X), 90 = front, 180 = right, 270/-90 = back. For limbs (axis down, left side)
    0 = medial, 90 = front, 180 = lateral, 270 = back. t runs 0..1 along the rings.
    """

    def __init__(self, rings, ref=FRONT):
        self.rings = [(V(c), rx, ry) for c, rx, ry in rings]
        cs = [r[0] for r in self.rings]
        n = len(cs)
        self.frames = []
        for i, c in enumerate(cs):
            t = (cs[min(i + 1, n - 1)] - cs[max(i - 1, 0)]).normalized()
            r = V(ref)
            if abs(r.dot(t)) > 0.95:
                r = V((0, 0, 1))
            u = (r - r.dot(t) * t).normalized()
            self.frames.append((u, t.cross(u).normalized()))
        d = [0.0]
        for a, b in zip(cs, cs[1:]):
            d.append(d[-1] + (b - a).length)
        self.ts = [x / d[-1] for x in d]

    def tz(self, z):
        zs = [r[0].z for r in self.rings]
        for i in range(len(zs) - 1):
            lo, hi = sorted((zs[i], zs[i + 1]))
            if lo <= z <= hi:
                f = (z - zs[i]) / (zs[i + 1] - zs[i])
                return self.ts[i] + f * (self.ts[i + 1] - self.ts[i])
        return 0.0 if abs(z - zs[0]) < abs(z - zs[-1]) else 1.0

    def at(self, t, ang, off=0.0):
        t = min(max(t, 0.0), 1.0)
        i = 0
        while i < len(self.ts) - 2 and t > self.ts[i + 1]:
            i += 1
        f = (t - self.ts[i]) / (self.ts[i + 1] - self.ts[i])
        (c0, rx0, ry0), (c1, rx1, ry1) = self.rings[i], self.rings[i + 1]
        (u0, v0), (u1, v1) = self.frames[i], self.frames[i + 1]
        c = c0.lerp(c1, f)
        rx, ry = rx0 + (rx1 - rx0) * f, ry0 + (ry1 - ry0) * f
        u, v = u0.lerp(u1, f).normalized(), v0.lerp(v1, f).normalized()
        a = math.radians(ang)
        p = c + v * (rx * math.cos(a)) + u * (ry * math.sin(a))
        nrm = (v * (math.cos(a) / rx) + u * (math.sin(a) / ry)).normalized()
        return p + nrm * off

    def mesh(self, sides=8, cap0=0.0, cap1=0.0):
        return loft([(c, rx, ry) for c, rx, ry in self.rings], sides=sides, cap0=cap0, cap1=cap1)


def dome(h, e=0.004, peak=0.5, pu=0.6, pv=0.7):
    """Thickness profile: e at the outline, rising to e + h; peak = where along v it is thickest."""
    k = math.log(0.5) / math.log(min(max(peak, 0.05), 0.95))

    def f(u, v):
        return e + h * (math.sin(math.pi * u) ** pu) * (math.sin(math.pi * (v ** k)) ** pv)
    return f


def patch(surf, uv, thick, rows=3, cols=4, under=0.012):
    """A muscle plate lying on surf: convex hull of an offset grid plus a few points sunk below it.

    uv(u, v) -> (t, ang) maps the unit square onto the surface (u across, v along).
    thick(u, v) -> how far the plate stands proud of the surface.
    """
    pts = []
    for i in range(rows):
        v = i / (rows - 1)
        for j in range(cols):
            u = j / (cols - 1)
            t, a = uv(u, v)
            pts.append(surf.at(t, a, thick(u, v)))
    for u, v in ((0, 0), (1, 0), (0, 1), (1, 1), (0.5, 0.5)):
        t, a = uv(u, v)
        pts.append(surf.at(t, a, -under))
    return hull(pts)


def band(surf, z0, z1, a0, a1, by_z=True):
    """uv mapping for a band between heights (or t values) whose angle range can taper.

    a0, a1: (angle at v=0, angle at v=1) for the u=0 and u=1 edges.
    """
    def uv(u, v):
        z = z0 + (z1 - z0) * v
        t = surf.tz(z) if by_z else z
        lo = a0[0] + (a0[1] - a0[0]) * v
        hi = a1[0] + (a1[1] - a1[0]) * v
        return t, lo + (hi - lo) * u
    return uv


def xform(bm, mat):
    bmesh.ops.transform(bm, matrix=mat, verts=list(bm.verts))
    return bm


def mirror_x(bm):
    out = bm.copy()
    for v in out.verts:
        v.co.x = -v.co.x
    bmesh.ops.reverse_faces(out, faces=list(out.faces))
    bmesh.ops.recalc_face_normals(out, faces=list(out.faces))
    return out


def pivot(center, m3):
    c = V(center)
    return Matrix.Translation(c) @ m3.to_4x4() @ Matrix.Translation(-c)


def boxy(p=0.75):
    """Deform for ell_pts: pushes a sphere toward a rounded box (chunkier facets)."""
    def f(u):
        return V([math.copysign(abs(x) ** p, x) for x in u])
    return f


# ---------------------------------------------------------------------------
# Figure definition
# ---------------------------------------------------------------------------

PARTS = []  # (name, bmesh, bone, material)
BILATERAL_BONES = {"shoulder", "upper_arm", "forearm", "hand", "thigh", "shin", "foot"}


def add(name, bm, bone, mat):
    PARTS.append((name, bm, bone, mat))


def add_pair(region_or_part, idx, bm_left, bone_base, mat):
    """Add a left piece (+X) and its mirror (-X). idx is '' or '2', '3'..."""
    prefix = "m" if mat == "muscle" else "b"
    bl = bone_base + ".L" if bone_base in BILATERAL_BONES else bone_base
    br = bone_base + ".R" if bone_base in BILATERAL_BONES else bone_base
    add(f"{prefix}__{region_or_part}__L{idx}", bm_left, bl, mat)
    add(f"{prefix}__{region_or_part}__R{idx}", mirror_x(bm_left), br, mat)


# Landmarks (left side, metres). Arms are modelled hanging straight down, then posed.
S = V((0.186, 0.0, 1.430))  # shoulder joint
E = V((0.186, 0.0, 1.110))  # elbow
W = V((0.186, 0.0, 0.858))  # wrist
HT = V((0.186, 0.0, 0.680))  # hand tip
ABDUCT = -19.0  # degrees about Y; negative swings the left arm out to +X
ELBOW_BEND = -14.0  # degrees about X; negative swings the forearm forward (-Y)
GRIP_OFS = V((-0.028, 0.0, -0.075))  # centre of the closed fist, from the wrist (straight-down arm)

HIP = V((0.088, 0.0, 0.900))
KNEE = V((0.106, -0.010, 0.500))
ANKLE = V((0.116, 0.022, 0.085))


def leg_axis(z):
    if z >= KNEE.z:
        return HIP.lerp(KNEE, (HIP.z - z) / (HIP.z - KNEE.z))
    return KNEE.lerp(ANKLE, (KNEE.z - z) / (KNEE.z - ANKLE.z))


def LA(z, dx=0.0, dy=0.0):
    a = leg_axis(z)
    return V((a.x + dx, a.y + dy, z))


# torso rings bottom -> top: (z, rx, ry, y-centre)
TORSO = [(0.815, 0.070, 0.062, 0.004), (0.870, 0.132, 0.092, 0.010), (0.940, 0.136, 0.096, 0.012),
         (1.020, 0.118, 0.090, 0.010), (1.100, 0.110, 0.087, 0.008), (1.180, 0.128, 0.097, 0.006),
         (1.250, 0.146, 0.106, 0.004), (1.330, 0.162, 0.112, 0.000), (1.415, 0.166, 0.106, 0.002),
         (1.475, 0.140, 0.086, 0.012), (1.525, 0.072, 0.058, 0.016)]


def torso_rings(lo, hi):
    return [((0, yc, z), rx, ry) for z, rx, ry, yc in TORSO[lo:hi]]


def build_axial():
    T = Surf(torso_rings(0, len(TORSO)))

    # head: faceless, narrow jaw, fuller skull
    def head_deform(u):
        u = u.copy()
        if u.z < 0:
            u.x *= 1.0 + 0.26 * u.z
            if u.y < 0:
                u.y *= 1.0 + 0.15 * u.z
        if u.y > 0:
            u.y *= 1.06
        return u

    add("b__head__C", blob((0, 0.010, 1.692), (0.071, 0.092, 0.109), sides=9, rings=6,
                          deform=head_deform), "head", "skin")

    # neck (muscle region): thick column
    add("m__neck__C", loft([((0, 0.014, 1.480), 0.072, 0.064), ((0, 0.012, 1.550), 0.060, 0.057),
                            ((0, 0.018, 1.615), 0.052, 0.052)], sides=8), "neck", "muscle")

    # torso filler, split over the three spine bones
    add("b__ribcage__C", Surf(torso_rings(5, 11)).mesh(sides=10), "chest", "skin")
    add("b__abdomen__C", Surf(torso_rings(3, 6)).mesh(sides=10), "spine", "skin")
    add("b__pelvis__C", Surf(torso_rings(0, 4)).mesh(sides=10), "hips", "skin")

    # chest: pec slabs. u: sternum -> armpit, v: bottom -> clavicle. Lower edge rises to the armpit,
    # thick shelf along the bottom edge.
    def pec_uv(u, v):
        zb = 1.292 + 0.050 * u ** 1.4
        zt = 1.456 - 0.030 * u
        ang = 87.0 + (lambda o: (o - 87.0))(30.0 - 24.0 * v) * u
        return T.tz(zb + (zt - zb) * v), ang

    def pec_thick(u, v):
        return 0.004 + 0.032 * (math.sin(math.pi * (0.12 + 0.76 * u)) ** 0.6) * ((1 - v) ** 0.45) * (0.4 + 0.6 * math.sin(math.pi * (0.25 + 0.75 * v)))

    add_pair("chest", "", patch(T, pec_uv, pec_thick, rows=4, cols=4), "chest", "muscle")

    # abs: 3 rows x 2 blocks + lower V block, all centre pieces
    n = 0
    for z0, z1 in ((1.214, 1.268), (1.147, 1.202), (1.080, 1.136)):
        for a0, a1 in ((65.0, 87.5), (92.5, 115.0)):
            n += 1
            add("m__abdominals__C" + ("" if n == 1 else str(n)),
                patch(T, band(T, z0, z1, (a0, a0), (a1, a1)), dome(0.004, e=0.010, pu=0.3, pv=0.3), rows=3, cols=3),
                "chest" if z0 > 1.2 else "spine", "muscle")
    add("m__abdominals__C7", patch(T, band(T, 0.975, 1.070, (83.0, 71.0), (97.0, 109.0)),
                                   dome(0.004, e=0.009, pu=0.3, pv=0.3), rows=3, cols=3), "spine", "muscle")
    # obliques (abdominals, sides)
    add_pair("abdominals", "", patch(T, band(T, 1.010, 1.215, (30.0, 10.0), (54.0, 60.0)),
                                     dome(0.012, peak=0.4), rows=3, cols=3), "spine", "muscle")

    # lats: from the waist near the spine, flaring up and out under the armpit (V-taper)
    def lat_uv(u, v):
        z = 1.050 + 0.330 * v
        lo = -86.0 + 50.0 * v
        hi = -48.0 + 66.0 * v
        return T.tz(z + 0.02 * u * v), lo + (hi - lo) * u

    def lat_thick(u, v):
        return 0.004 + 0.040 * (u ** 0.9) * (math.sin(math.pi * (0.1 + 0.9 * v)) ** 0.5) * (0.35 + 0.65 * v)

    add_pair("lats", "", patch(T, lat_uv, lat_thick, rows=4, cols=4), "chest", "muscle")

    # upper back: infraspinatus / teres over the shoulder blade
    add_pair("upper_back", "", patch(T, band(T, 1.255, 1.425, (-62.0, -58.0), (-26.0, -14.0)),
                                     dome(0.020, peak=0.55), rows=3, cols=4), "chest", "muscle")
    # traps: upper slope (neck -> acromion) as a wedge, mid/lower diamond on the back
    trap_pts = [V(p) for p in (
        (0.028, 0.012, 1.612), (0.030, 0.058, 1.590), (0.090, 0.035, 1.566), (0.088, 0.072, 1.528),
        (0.168, 0.012, 1.478), (0.160, 0.052, 1.468), (0.040, -0.022, 1.528), (0.105, -0.036, 1.478),
        (0.028, 0.096, 1.460), (0.120, 0.086, 1.440), (0.168, 0.034, 1.440), (0.030, 0.040, 1.500))]
    add_pair("traps", "", hull(trap_pts), "chest", "muscle")
    add_pair("traps", "2", patch(T, band(T, 1.140, 1.470, (-90.0, -90.0), (-85.0, -50.0)),
                                 dome(0.012, peak=0.65, pu=0.5), rows=4, cols=3), "chest", "muscle")

    # lower back: erector columns either side of the spine
    add_pair("lower_back", "", patch(T, band(T, 0.975, 1.185, (-87.0, -88.0), (-62.0, -70.0)),
                                     dome(0.018, peak=0.45), rows=3, cols=3), "spine", "muscle")
    # abductors (glute medius / TFL) on the side of the hip
    add_pair("abductors", "", patch(T, band(T, 0.880, 1.000, (-28.0, -22.0), (32.0, 22.0)),
                                    dome(0.016, peak=0.4), rows=3, cols=4), "hips", "muscle")
    # glutes: chunky rounded blocks
    glute = blob((0.074, 0.060, 0.884), (0.090, 0.060, 0.100), deg=(0, -4, 0), sides=8, rings=4,
                 clips=[((0, 0.030, 0), (0, -1, 0)), ((0.003, 0, 0), (-1, 0, 0))], deform=boxy(0.55))
    add_pair("glutes", "", glute, "hips", "muscle")


def build_arm():
    """Left arm in straight-down space, then posed into the rest A-pose."""
    up, fore = [], []  # (kind, name, idx, bm)

    A = Surf([(S + V((0, 0, 0.070)), 0.030, 0.030), (S + V((0, 0, 0.020)), 0.064, 0.064),
              (S + V((0, 0, -0.110)), 0.060, 0.058), (E + V((0, 0, 0.020)), 0.045, 0.044)])
    up.append(("b", "upper_arm", "", A.mesh(sides=8, cap0=0.012)))

    def zt(z):
        return A.tz(z)

    # delts: three heads capping the shoulder, converging on the insertion (lateral, ~S-0.16)
    for reg, (top0, top1), (bot0, bot1) in (("front_delts", (40.0, 124.0), (150.0, 174.0)),
                                            ("side_delts", (124.0, 236.0), (172.0, 190.0)),
                                            ("rear_delts", (236.0, 318.0), (188.0, 212.0))):
        def uv(u, v, top0=top0, top1=top1, bot0=bot0, bot1=bot1):
            lo = top0 + (bot0 - top0) * v
            hi = top1 + (bot1 - top1) * v
            return zt(S.z + 0.058 - 0.215 * v), lo + (hi - lo) * u
        up.append(("m", reg, "", patch(A, uv, dome(0.028, e=0.005, peak=0.35, pu=0.5), rows=4, cols=4)))

    # biceps (peaked), triceps (long + lateral heads)
    up.append(("m", "biceps", "", patch(A, band(A, S.z - 0.075, E.z + 0.020, (60.0, 66.0), (124.0, 116.0)),
                                        dome(0.030, peak=0.55, pu=0.55), rows=4, cols=4)))
    up.append(("m", "triceps", "", patch(A, band(A, S.z - 0.050, E.z + 0.055, (262.0, 270.0), (338.0, 315.0)),
                                         dome(0.022, peak=0.35), rows=4, cols=3)))
    up.append(("m", "triceps", "2", patch(A, band(A, S.z - 0.045, S.z - 0.215, (196.0, 214.0), (262.0, 258.0)),
                                          dome(0.024, peak=0.4), rows=3, cols=3)))

    # forearm: the whole forearm is the region, plus a brachioradialis / extensor bulge
    F = Surf([(E + V((0, 0.004, 0.025)), 0.045, 0.043), (E + V((0.002, -0.006, -0.060)), 0.054, 0.047),
              (E + V((0.001, -0.002, -0.160)), 0.038, 0.032), (W + V((0, 0, 0.004)), 0.028, 0.022)])
    fore.append(("m", "forearms", "", F.mesh(sides=8)))
    fore.append(("m", "forearms", "2", patch(F, band(F, E.z + 0.030, E.z - 0.150, (118.0, 140.0), (205.0, 190.0)),
                                             dome(0.016, peak=0.3), rows=3, cols=3)))
    fore.append(("m", "forearms", "3", patch(F, band(F, E.z + 0.010, E.z - 0.170, (8.0, 30.0), (92.0, 88.0)),
                                             dome(0.013, peak=0.3), rows=3, cols=3)))

    # hand: a closed fist (palm faces the thigh) wrapped round a bar that runs front-back through
    # GRIP_OFS; thumb side forward (-Y), the thumb wraps over the curled fingers.
    hand = hull([W + V(p) for p in (
        (0.020, -0.032, 0.006), (0.020, 0.032, 0.006), (-0.016, -0.030, 0.006), (-0.016, 0.030, 0.006),
        (0.024, -0.046, -0.040), (0.024, 0.044, -0.040), (-0.030, -0.046, -0.038), (-0.030, 0.044, -0.038),
        (0.020, -0.046, -0.098), (0.020, 0.040, -0.096), (-0.052, -0.044, -0.092), (-0.050, 0.040, -0.090),
        (0.006, -0.040, -0.122), (0.006, 0.034, -0.118), (-0.040, -0.040, -0.120), (-0.038, 0.034, -0.116),
        (-0.058, -0.040, -0.062), (-0.056, 0.038, -0.062),
        (-0.046, -0.060, -0.062), (-0.032, -0.060, -0.030), (-0.052, -0.052, -0.082))])

    m_up = pivot(S, rot((0, ABDUCT, 0)))
    m_fore = m_up @ pivot(E, rot((ELBOW_BEND, 0, 0)))
    for kind, reg, idx, bm in up:
        add_pair(reg, idx, xform(bm, m_up), "upper_arm", "muscle" if kind == "m" else "skin")
    for kind, reg, idx, bm in fore:
        add_pair(reg, idx, xform(bm, m_fore), "forearm", "muscle" if kind == "m" else "skin")
    add_pair("hand", "", xform(hand, m_fore), "hand", "skin")
    r = m_fore.to_3x3()
    return {"S": m_up @ S, "E": m_up @ E, "W": m_fore @ W, "HT": m_fore @ HT,
            "G": m_fore @ (W + GRIP_OFS), "Gx": (r @ V((0, -1, 0))).normalized()}


def build_leg():
    Th = Surf([(LA(0.935), 0.078, 0.080), (LA(0.800), 0.080, 0.080), (LA(0.660), 0.066, 0.066),
               (LA(0.530), 0.050, 0.050), (LA(0.480), 0.046, 0.046)])
    add_pair("thigh", "", Th.mesh(sides=8), "thigh", "skin")
    # quadriceps: vastus lateralis (outer sweep), rectus femoris, vastus medialis (teardrop)
    add_pair("quadriceps", "", patch(Th, band(Th, 0.850, 0.555, (122.0, 120.0), (206.0, 172.0)),
                                     dome(0.028, peak=0.55, pu=0.55), rows=4, cols=4), "thigh", "muscle")
    add_pair("quadriceps", "2", patch(Th, band(Th, 0.885, 0.585, (80.0, 92.0), (124.0, 118.0)),
                                      dome(0.020, peak=0.45), rows=4, cols=3), "thigh", "muscle")
    add_pair("quadriceps", "3", patch(Th, band(Th, 0.690, 0.525, (52.0, 18.0), (84.0, 92.0)),
                                      dome(0.026, peak=0.7), rows=3, cols=3), "thigh", "muscle")
    # adductors: inner thigh, wide at the groin
    add_pair("adductors", "", patch(Th, band(Th, 0.885, 0.640, (-38.0, -4.0), (46.0, 18.0)),
                                    dome(0.014, peak=0.35), rows=3, cols=4), "thigh", "muscle")
    # hamstrings: biceps femoris (outer) + semis (inner)
    add_pair("hamstrings", "", patch(Th, band(Th, 0.830, 0.560, (204.0, 212.0), (264.0, 262.0)),
                                     dome(0.020, peak=0.45), rows=4, cols=3), "thigh", "muscle")
    add_pair("hamstrings", "2", patch(Th, band(Th, 0.830, 0.560, (268.0, 270.0), (334.0, 318.0)),
                                      dome(0.020, peak=0.45), rows=4, cols=3), "thigh", "muscle")

    Sh = Surf([(LA(0.525), 0.050, 0.052), (LA(0.400), 0.050, 0.048), (LA(0.240), 0.033, 0.033),
               (LA(0.100), 0.028, 0.030), (LA(0.060), 0.030, 0.034)])
    add_pair("shin", "", Sh.mesh(sides=8), "shin", "skin")
    add_pair("knee", "", blob(LA(0.505, 0.0, -0.040), (0.032, 0.020, 0.038), sides=6, rings=3), "shin", "skin")
    # calves: medial and lateral gastrocnemius heads (diamond calf, visible from the front)
    add_pair("calves", "", patch(Sh, band(Sh, 0.490, 0.285, (262.0, 270.0), (375.0, 340.0)),
                                 dome(0.036, peak=0.4), rows=4, cols=4), "shin", "muscle")
    add_pair("calves", "2", patch(Sh, band(Sh, 0.490, 0.330, (196.0, 214.0), (264.0, 262.0)),
                                  dome(0.027, peak=0.35), rows=3, cols=3), "shin", "muscle")
    # foot: faceted wedge, heel behind the ankle, toes forward (-Y)
    ax = ANKLE.x
    fp = []
    for (y, hw, top) in ((0.068, 0.030, 0.058), (0.030, 0.036, 0.085), (-0.060, 0.044, 0.060),
                         (-0.150, 0.042, 0.032), (-0.185, 0.032, 0.018)):
        for sx in (-1, 1):
            dx = 0.008 if y < -0.1 else 0.0
            fp.append(V((ax + sx * hw + dx, y, 0.0)))
            fp.append(V((ax + sx * hw * 0.8 + dx, y, top)))
    add_pair("foot", "", hull(fp), "foot", "skin")


# ---------------------------------------------------------------------------
# Scene assembly
# ---------------------------------------------------------------------------


def clear_scene():
    for ob in list(bpy.data.objects):
        bpy.data.objects.remove(ob, do_unlink=True)
    for coll in (bpy.data.meshes, bpy.data.materials, bpy.data.armatures, bpy.data.actions,
                 bpy.data.cameras, bpy.data.lights):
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


BONES = [
    # name, head, tail, parent
    ("hips", (0, 0.004, 0.930), (0, 0.004, 1.070), None),
    ("spine", (0, 0.004, 1.070), (0, 0.004, 1.230), "hips"),
    ("chest", (0, 0.004, 1.230), (0, 0.010, 1.490), "spine"),
    ("neck", (0, 0.010, 1.490), (0, 0.012, 1.600), "chest"),
    ("head", (0, 0.012, 1.600), (0, 0.012, 1.800), "neck"),
]


def build_rig(arm_pts):
    data = bpy.data.armatures.new("rig")
    rig = bpy.data.objects.new("rig", data)
    bpy.context.scene.collection.objects.link(rig)
    bpy.context.view_layer.objects.active = rig
    rig.select_set(True)
    bpy.ops.object.mode_set(mode="EDIT")
    eb = data.edit_bones

    def bone(name, head, tail, parent):
        b = eb.new(name)
        b.head, b.tail = V(head), V(tail)
        b.roll = 0.0
        b.use_connect = False
        if parent:
            b.parent = eb[parent]
        return b

    for name, h, t, p in BONES:
        bone(name, h, t, p)
    for side, sx in (("L", 1), ("R", -1)):
        def mx(v):
            return V((v.x * sx, v.y, v.z))
        bone(f"shoulder.{side}", mx(V((0.030, 0.010, 1.475))), mx(arm_pts["S"]), "chest")
        bone(f"upper_arm.{side}", mx(arm_pts["S"]), mx(arm_pts["E"]), f"shoulder.{side}")
        bone(f"forearm.{side}", mx(arm_pts["E"]), mx(arm_pts["W"]), f"upper_arm.{side}")
        bone(f"hand.{side}", mx(arm_pts["W"]), mx(arm_pts["HT"]), f"forearm.{side}")
        bone(f"thigh.{side}", mx(HIP), mx(KNEE), "hips")
        bone(f"shin.{side}", mx(KNEE), mx(ANKLE), f"thigh.{side}")
        bone(f"foot.{side}", mx(ANKLE), mx(V((ANKLE.x + 0.006, -0.150, 0.020))), f"shin.{side}")
    bpy.ops.object.mode_set(mode="OBJECT")
    return rig


def create_objects(rig, mats):
    objs = []
    for name, bm, bone, mat in PARTS:
        bmesh.ops.triangulate(bm, faces=list(bm.faces), quad_method="BEAUTY", ngon_method="BEAUTY")
        me = bpy.data.meshes.new(name)
        bm.to_mesh(me)
        bm.free()
        for poly in me.polygons:
            poly.use_smooth = False
        me.materials.append(mats[mat])
        ob = bpy.data.objects.new(name, me)
        bpy.context.scene.collection.objects.link(ob)
        ob.parent = rig
        ob.parent_type = "BONE"
        ob.parent_bone = bone
        objs.append(ob)
    bpy.context.view_layer.update()
    for ob in objs:
        # vertices were authored in world space: keep them there, the object transform absorbs the
        # bone offset. (Baking that offset into the vertices exports wrongly for tilted bones.)
        ob.matrix_world = Matrix.Identity(4)
    bpy.context.view_layer.update()
    return objs


# ---------------------------------------------------------------------------
# Idle animation
# ---------------------------------------------------------------------------

FPS = 24
LOOP = 6 * FPS  # 144 frames -> frame 1 .. 145, first == last


def build_idle(rig):
    scene = bpy.context.scene
    scene.render.fps = FPS
    scene.frame_start, scene.frame_end = 1, 1 + LOOP
    rig.animation_data_create()
    action = bpy.data.actions.new("Idle")
    rig.animation_data.action = action
    pbs = rig.pose.bones
    for pb in pbs:
        pb.rotation_mode = "QUATERNION"

    def to_local(pb, world_q):
        r = pb.bone.matrix_local.to_quaternion()
        return r.inverted() @ world_q @ r

    def loc_local(pb, world_v):
        return pb.bone.matrix_local.to_3x3().inverted() @ world_v

    def e(x=0.0, y=0.0, z=0.0):
        return Euler((math.radians(x), math.radians(y), math.radians(z)), "XYZ").to_quaternion()

    thigh_len = (HIP - KNEE).length + (KNEE - ANKLE).length
    step = 6
    for f in range(1, LOOP + 2, step):
        t = 2 * math.pi * (f - 1) / LOOP
        breath = 0.5 - 0.5 * math.cos(2 * t)  # two breaths per loop, 0..1
        w = math.sin(t)  # weight shift, one cycle per loop
        sway = math.sin(t + 0.6)

        hip_roll = 1.4 * w
        hip_dx = 0.010 * w
        keys = {
            "hips": (e(y=hip_roll), V((hip_dx, 0, 0))),
            "spine": (e(x=-0.6 * breath, y=-0.9 * w), None),
            "chest": (e(x=-1.2 * breath, y=-0.6 * w), V((0, 0, 0.004 * breath))),
            "neck": (e(x=0.8 * breath, y=0.3 * w), None),
            "head": (e(x=0.6 * breath, y=0.4 * w, z=1.2 * math.sin(t + 1.2)), None),
        }
        foot_fix = math.degrees(hip_dx / thigh_len)
        for side, sx in (("L", 1), ("R", -1)):
            keys[f"thigh.{side}"] = (e(y=-hip_roll + foot_fix), None)
            keys[f"shin.{side}"] = (Quaternion(), None)
            keys[f"shoulder.{side}"] = (e(y=-sx * 0.8 * breath), None)
            keys[f"upper_arm.{side}"] = (e(x=1.6 * sway * sx, y=-sx * 1.2 * breath), None)
            keys[f"forearm.{side}"] = (e(x=-1.4 * math.sin(t + 1.1) * sx), None)
            keys[f"hand.{side}"] = (e(x=-1.0 * math.sin(t + 1.6) * sx), None)
        for name, (q, loc) in keys.items():
            pb = pbs[name]
            pb.rotation_quaternion = to_local(pb, q)
            pb.keyframe_insert("rotation_quaternion", frame=f, group=name)
            if loc is not None:
                pb.location = loc_local(pb, loc)
                pb.keyframe_insert("location", frame=f, group=name)
    # reset to rest so the exported node TRS is the rest pose
    for pb in pbs:
        pb.rotation_quaternion = Quaternion()
        pb.location = V()
    scene.frame_set(1)
    return action


# ---------------------------------------------------------------------------
# Grip empties
# ---------------------------------------------------------------------------


def add_grips(rig, arm_pts):
    """x__grip__L/R on hand.L/R: centre of the closed fist, local +X out of the thumb side."""
    out = {}
    for side, sx in (("L", 1), ("R", -1)):
        g = V((arm_pts["G"].x * sx, arm_pts["G"].y, arm_pts["G"].z))
        x = V((arm_pts["Gx"].x * sx, arm_pts["Gx"].y, arm_pts["Gx"].z)).normalized()
        w = V((arm_pts["W"].x * sx, arm_pts["W"].y, arm_pts["W"].z))
        y = (w - g)
        y = (y - y.dot(x) * x).normalized()  # +Y back toward the wrist
        z = x.cross(y)
        e = bpy.data.objects.new(f"x__grip__{side}", None)
        e.empty_display_type = "ARROWS"
        e.empty_display_size = 0.06
        bpy.context.scene.collection.objects.link(e)
        e.parent = rig
        e.parent_type = "BONE"
        e.parent_bone = f"hand.{side}"
        bpy.context.view_layer.update()
        m = Matrix((x, y, z)).transposed().to_4x4()
        m.translation = g
        e.matrix_world = m
        out[side] = e
    bpy.context.view_layer.update()
    return out


# ---------------------------------------------------------------------------
# Stage: prop placements from assets/stage.json (glTF figure space -> Blender build space)
# ---------------------------------------------------------------------------


def script_dir():
    try:
        return os.path.dirname(os.path.abspath(__file__))
    except NameError:
        return os.path.join(os.getcwd(), "blender")


def load_stage():
    import json
    with open(os.path.join(script_dir(), "..", "assets", "stage.json"), encoding="utf-8") as f:
        return json.load(f)


STAGE = load_stage()
PD = STAGE["props"]


def G(x, y, z):
    """glTF figure space (Y up, faces +Z, left +X) -> Blender build space (Z up, faces -Y)."""
    return V((x, -z, y))


def place(pattern, prop, sign=None):
    """(at, yaw) of a fixed prop of the pattern's default list; sign picks the stack by at[0]."""
    for p in STAGE["patterns"][pattern]["fixed"]:
        if p["prop"] == prop and (sign is None or p["at"][0] * sign > 0):
            return G(*p["at"]), p["yaw"]
    raise KeyError(f"{pattern}: no {prop}")


def prop_pt(at, yaw, local_gltf):
    """A point given in the prop's own glTF space, placed at (at, yaw)."""
    return at + Matrix.Rotation(math.radians(yaw), 3, "Z") @ G(*local_gltf)


def pulley(pattern, name, sign=None):
    at, yaw = place(pattern, "cable_stack", sign)
    return prop_pt(at, yaw, (0, PD["cable_stack"]["pulleys"][name], 0.295))


DIP_R = 0.025  # dip bar radius (props.glb)
PULL_R = 0.02  # pull-up bar radius


# ---------------------------------------------------------------------------
# Pose solver: world-space targets -> per-bone rotations
# ---------------------------------------------------------------------------
#
# A pose is written in Blender build space for the LEFT side; the right side is mirrored.
#   hips: (location of the hips bone head, XYZ Euler degrees)   (+X = bend forward)
#   spine/chest/neck/head/shoulder: Euler degrees relative to the parent bone (world axes at rest)
#   arm: {grip, g, pole[, flex]} or {dir, reach, g, pole}: IK so the grip empty lands on `grip`
#        with its +X along `g` (orthogonalised against the forearm; wrist straight + flex about g)
#   leg: {ankle, pole, foot (world Euler)} or {fk: (thigh, shin, foot) local Eulers}
#   support: [{bones, plane: (point, normal), box, move}] -> shift the hips until the lowest posed
#            vertex of those bones (inside box) touches the plane
#   anchor: [(bone, rest point, world target)] -> shift the hips so that point lands on target

AXIAL = ["hips", "spine", "chest", "neck", "head"]
SIDE_BONES = ["shoulder", "upper_arm", "forearm", "hand", "thigh", "shin", "foot"]
ALL_BONES = AXIAL + [f"{b}.{s}" for s in ("L", "R") for b in SIDE_BONES]


def eul(d, sx=1):
    d = d or (0, 0, 0)
    return Euler((math.radians(d[0]), math.radians(d[1]) * sx, math.radians(d[2]) * sx), "XYZ").to_matrix()


def frame(x, y):
    x = x.normalized()
    y = (y - y.dot(x) * x).normalized()
    return Matrix((x, y, x.cross(y))).transposed()


def perp(v, axis):
    return v - v.dot(axis) * axis


def mir(v, sx):
    return None if v is None else V((v[0] * sx, v[1], v[2]))


def two_bone(root, target, l1, l2, pole):
    d = target - root
    dist = max(d.length, 1e-6)
    dn = d / dist
    dc = min(max(dist, abs(l1 - l2) + 1e-4), l1 + l2 - 1e-5)
    a = (l1 * l1 - l2 * l2 + dc * dc) / (2 * dc)
    h = math.sqrt(max(l1 * l1 - a * a, 0.0))
    p = perp(V(pole), dn)
    if p.length < 1e-6:
        p = perp(V((0, 0, 1)), dn)
    p.normalize()
    return root + dn * a + p * h, root + dn * dc


class Skel:
    def __init__(self, rig, grips):
        self.head0, self.R0, self.parent, self.tail0 = {}, {}, {}, {}
        for b in rig.data.bones:
            self.head0[b.name] = b.head_local.copy()
            self.tail0[b.name] = b.tail_local.copy()
            self.R0[b.name] = b.matrix_local.to_3x3().normalized()
            self.parent[b.name] = b.parent.name if b.parent else None
        self.grip0 = {s: grips[s].matrix_world.translation.copy() for s in "LR"}
        self.gx0 = {s: grips[s].matrix_world.to_3x3().col[0].normalized() for s in "LR"}

    def lim(self, up, lo, end):
        """Rest data of a two-bone limb."""
        s0, e0, w0 = self.head0[up], self.head0[lo], self.head0[end]
        a0 = (e0 - s0).normalized()
        b0 = (w0 - e0).normalized()
        return s0, e0, w0, a0, perp(b0, a0).normalized(), b0, (e0 - s0).length, (w0 - e0).length

    def child_head(self, D, H, b):
        p = self.parent[b]
        return H[p] + D[p] @ (self.head0[b] - self.head0[p])

    def solve(self, P):
        D, H = {}, {}
        loc, hrot = P["hips"]
        D["hips"], H["hips"] = eul(hrot), V(loc)
        for b in AXIAL[1:]:
            D[b] = D[self.parent[b]] @ eul(P.get(b))
            H[b] = self.child_head(D, H, b)
        info = {}
        for s, sx in (("L", 1), ("R", -1)):
            sh = f"shoulder.{s}"
            D[sh] = D["chest"] @ eul(P.get("shoulder"), sx)
            H[sh] = self.child_head(D, H, sh)
            info[s] = self.solve_arm(P["arm"], s, sx, D, H)
            self.solve_leg(P.get("leg", STAND), s, sx, D, H)
        return D, H, info

    def solve_arm(self, A, s, sx, D, H):
        ua, fa, hd = f"upper_arm.{s}", f"forearm.{s}", f"hand.{s}"
        s0, e0, w0, a0, f0, b0, l1, l2 = self.lim(ua, fa, hd)
        H[ua] = S1 = self.child_head(D, H, ua)
        g0, h0 = self.gx0[s], (self.tail0[hd] - w0).normalized()
        off0 = self.grip0[s] - w0
        if "dir" in A:
            grip = S1 + mir(A["dir"], sx).normalized() * A["reach"] * (l1 + l2 + off0.length)
        else:
            grip = mir(A["grip"], sx)
        gu, pole = mir(A["g"], sx).normalized(), mir(A["pole"], sx)
        b = (grip - S1).normalized()
        for _ in range(40):
            g = perp(gu, b).normalized()
            h = Matrix.Rotation(math.radians(A.get("flex", 0.0)) * 1, 3, g) @ b
            Dh = frame(g, h) @ frame(g0, h0).transposed()
            wt = grip - Dh @ off0
            el, wr = two_bone(S1, wt, l1, l2, pole)
            nb = (wr - el).normalized()
            if (nb - b).length < 1e-7:
                break
            b = nb
        a = (el - S1).normalized()
        Du = frame(a, perp(-V(pole), a)) @ frame(a0, f0).transposed()
        Df = (Du @ b0).rotation_difference(b).to_matrix() @ Du
        q = (Df.transposed() @ Dh).to_quaternion()
        tw = 2 * math.atan2(V(q[1:]).dot(b0), q[0])
        tw = (tw + math.pi) % (2 * math.pi) - math.pi
        Df = Df @ Matrix.Rotation(tw, 3, b0)
        D[ua], D[fa], D[hd] = Du, Df, Dh
        H[fa], H[hd] = el, wr
        return {"grip": grip, "reached": wr + Dh @ off0, "S": S1}

    def solve_leg(self, Lg, s, sx, D, H):
        th, sh, ft = f"thigh.{s}", f"shin.{s}", f"foot.{s}"
        H[th] = hip = self.child_head(D, H, th)
        if "fk" in Lg:
            t, k, f = Lg["fk"]
            D[th] = D["hips"] @ eul(t, sx)
            D[sh] = D[th] @ eul(k, sx)
            D[ft] = D[sh] @ eul(f, sx)
            H[sh] = self.child_head(D, H, sh)
            H[ft] = self.child_head(D, H, ft)
            return
        s0, k0, a0p, a0, f0, b0, l1, l2 = self.lim(th, sh, ft)
        pole = mir(Lg["pole"], sx)
        kn, an = two_bone(hip, mir(Lg["ankle"], sx), l1, l2, pole)
        a = (kn - hip).normalized()
        D[th] = frame(a, perp(-V(pole), a)) @ frame(a0, f0).transposed()
        D[sh] = (D[th] @ b0).rotation_difference((an - kn).normalized()).to_matrix() @ D[th]
        D[ft] = eul(Lg.get("foot"), sx)
        H[sh], H[ft] = kn, an

    def basis(self, D, H):
        out = {}
        for b in ALL_BONES:
            R0 = self.R0[b]
            p = self.parent[b]
            Dp = D[p] if p else Matrix.Identity(3)
            q = (R0.transposed() @ Dp.transposed() @ D[b] @ R0).to_quaternion()
            loc = R0.transposed() @ (H[b] - self.head0[b]) if p is None else None
            out[b] = (q, loc)
        return out


# standing legs: feet planted where they are at rest
STAND = {"ankle": ANKLE.copy(), "pole": (0, -1, 0.05), "foot": (0, 0, 0)}


class Verts:
    """Rest vertices per bone, to pose them with the solver's (D, H) without Blender."""

    def __init__(self, objs):
        import numpy as np
        self.np = np
        by = {}
        for ob in objs:
            co = np.array([v.co[:] for v in ob.data.vertices], dtype=np.float64)
            by.setdefault(ob.parent_bone, []).append((ob.name, co))
        self.by = by

    def posed(self, D, H, skel, bones=None, prefix=None):
        np = self.np
        out = []
        for b, items in self.by.items():
            if bones is not None and b not in bones:
                continue
            m = np.array(D[b])
            for name, co in items:
                if prefix and not name.startswith(prefix):
                    continue
                out.append((co - np.array(skel.head0[b])) @ m.T + np.array(H[b]))
        return np.concatenate(out) if out else np.zeros((0, 3))


def posed_point(D, H, skel, bone, p):
    return H[bone] + D[bone] @ (V(p) - skel.head0[bone])


def solve_pose(skel, verts, P):
    """Solve P, shifting the hips for its support planes and anchors."""
    np = verts.np
    loc = V(P["hips"][0])
    for _ in range(20):
        Q = dict(P)
        Q["hips"] = (loc, P["hips"][1])
        D, H, info = skel.solve(Q)
        shift = V()
        for a in P.get("anchor", ()):
            d = V(a[2]) - posed_point(D, H, skel, a[0], a[1])
            mask = a[3] if len(a) > 3 else (1, 1, 1)
            shift += V((d.x * mask[0], d.y * mask[1], d.z * mask[2]))
        # supports: solve the hips shift for all planes at once (least squares over move directions)
        rows, rhs, moves = [], [], []
        for sp in P.get("support", ()):
            pts = verts.posed(D, H, skel, bones=sp["bones"])
            if "box" in sp:
                (x0, x1), (y0, y1) = sp["box"]
                m = (pts[:, 0] >= x0) & (pts[:, 0] <= x1) & (pts[:, 1] >= y0) & (pts[:, 1] <= y1)
                pts = pts[m]
            p0, n = V(sp["plane"][0]), V(sp["plane"][1]).normalized()
            rows.append(n)
            rhs.append(-float(((pts - np.array(p0)) @ np.array(n)).min()))
            moves.append(V(sp.get("move", n)).normalized())
        if rows:
            M = np.array([[r.dot(mv) for mv in moves] for r in rows])
            alpha = np.linalg.lstsq(M, np.array(rhs), rcond=None)[0]
            for al, mv in zip(alpha, moves):
                shift += mv * float(al) * 0.8
        loc = loc + shift
        if shift.length < 1e-5:
            break
    return D, H, info, loc


# ---------------------------------------------------------------------------
# Exercise poses (Blender build space, left side). t0 = contracted, t1 = stretched.
# ---------------------------------------------------------------------------

AXIAL_BONES = ["hips", "spine", "chest", "neck", "head"]
SEAT_BONES = ["hips"]  # glutes
LEFT = (1, 0, 0)
X_IN = (-1, 0, 0)    # thumbs pointing in: overhand on a bar along X
X_OUT = (1, 0, 0)    # thumbs pointing out: underhand on a bar along X
FWD = (0, -1, 0)


def poses():
    P = {}

    # --- Press_Flat: lying on bench_flat (pad y -0.6..0.6, head end +Y, top 0.45)
    at, _ = place("Press_Flat", "bench_flat")
    top = PD["bench_flat"]["top"]
    sup = [{"bones": AXIAL_BONES, "plane": (at + V((0, 0, top)), (0, 0, 1)),
            "box": ((-0.15, 0.15), (at.y - 0.6, at.y + 0.6))}]
    legs = {"ankle": at + V((0.30, -0.68, 0.085)), "pole": (0.4, -0.4, 1), "foot": (0, 0, 15)}
    base = {"hips": (at + V((0, -0.22, 0.57)), (-90, 0, 0)), "leg": legs, "support": sup, "neck": (-6, 0, 0)}
    P["Press_Flat"] = (
        dict(base, arm={"grip": at + V((0.40, 0.20, 1.12)), "g": X_IN, "pole": (1, -0.2, -0.6)}),
        dict(base, arm={"grip": at + V((0.40, 0.17, 0.745)), "g": X_IN, "pole": (1, -0.3, -0.5)}),
    )

    # --- Press_Incline: bench_incline (hinge at origin, seat toward -Y, back rises toward +Y at 30 deg)
    at, _ = place("Press_Incline", "bench_incline")
    st = PD["bench_incline"]["seatTop"]
    ang = math.radians(PD["bench_incline"]["backAngle"])
    hinge = at + V((0, 0, st))
    sup = [{"bones": ["spine", "chest", "neck", "head"], "plane": (hinge, (0, -math.sin(ang), math.cos(ang))),
            "box": ((-0.15, 0.15), (at.y + 0.02, at.y + 1.0))},
           {"bones": SEAT_BONES, "plane": (hinge, (0, 0, 1)), "box": ((-0.2, 0.2), (at.y - 0.40, at.y)),
            "move": (0, 0, 1)}]
    legs = {"ankle": at + V((0.24, -0.46, 0.085)), "pole": (0.3, -1, 0.6), "foot": (0, 0, 12)}
    base = {"hips": (at + V((0, 0.02, 0.60)), (-60, 0, 0)), "leg": legs, "support": sup, "neck": (8, 0, 0)}
    P["Press_Incline"] = (
        dict(base, arm={"grip": at + V((0.40, 0.40, 1.44)), "g": X_IN, "pole": (1, -0.3, -0.6)}),
        dict(base, arm={"grip": at + V((0.40, 0.34, 1.00)), "g": X_IN, "pole": (1, -0.3, -0.6)}),
    )

    # --- Press_Overhead: seated on bench_seat (top 0.48, back pad behind at +Y)
    at, _ = place("Press_Overhead", "bench_seat")
    st = PD["bench_seat"]["seatTop"]
    sup = [{"bones": SEAT_BONES, "plane": (at + V((0, 0, st)), (0, 0, 1)), "box": ((-0.25, 0.25), (at.y - 0.19, at.y + 0.19))}]
    legs = {"ankle": at + V((0.22, -0.46, 0.085)), "pole": (0.3, -1, 0.3), "foot": (0, 0, 12)}
    base = {"hips": (at + V((0, 0.07, 0.64)), (-4, 0, 0)), "leg": legs, "support": sup}
    P["Press_Overhead"] = (
        dict(base, arm={"grip": at + V((0.25, 0.04, 1.73)), "g": X_IN, "pole": (1, 0.3, -0.2)},
             shoulder=(0, -6, 0)),
        dict(base, arm={"grip": at + V((0.31, -0.06, 1.25)), "g": X_IN, "pole": (1, 0.2, -0.5)}),
    )

    # --- Fly: standing between two stacks, high pulleys
    base = {"hips": ((0, 0.04, 0.925), (10, 0, 0)), "spine": (2, 0, 0)}
    P["Fly"] = (
        dict(base, arm={"grip": (0.07, -0.42, 1.10), "g": (0, -0.3, 1), "pole": (0.5, 0.6, 0.6)}),
        dict(base, arm={"grip": (0.62, -0.04, 1.48), "g": (0, -0.2, 1), "pole": (0, 1, 0.6)}),
    )

    # --- Reverse_Fly: arms out wide (t0) / hands together in front (t1), mid pulleys in front-side
    base = {"hips": ((0, 0.02, 0.925), (4, 0, 0))}
    P["Reverse_Fly"] = (
        dict(base, arm={"grip": (0.66, -0.16, 1.38), "g": FWD, "pole": (0, 0.6, 1)}),
        dict(base, arm={"grip": (0.08, -0.60, 1.35), "g": (-0.3, 0, 1), "pole": (0.6, 0, 1)}),
    )

    # --- Pushdown: facing the stack, elbows pinned at the sides
    base = {"hips": ((0, 0.05, 0.915), (12, 0, 0))}
    P["Pushdown"] = (
        dict(base, arm={"grip": (0.10, -0.20, 0.82), "g": X_IN, "pole": (0.3, 1, 0)}),
        dict(base, arm={"grip": (0.11, -0.31, 1.24), "g": X_IN, "pole": (0.3, 1, -0.2)}),
    )

    # --- Extension_Overhead: facing away from the stack, leaning forward, rope from the low pulley
    fw = V((0, -0.15, 0))  # stand a step in front of the stack so the rope clears the back
    base = {"hips": (V((0, 0.08, 0.905)) + fw, (25, 0, 0)), "neck": (-10, 0, 0),
            "leg": dict(STAND, ankle=ANKLE + fw)}
    P["Extension_Overhead"] = (
        dict(base, arm={"dir": (-0.15, -0.55, 0.82), "reach": 0.95, "g": (0, 0.3, 1), "pole": (0.2, -0.7, 0.7)},
             shoulder=(0, -8, 0)),
        dict(base, arm={"grip": V((0.10, 0.0, 1.47)) + fw, "g": (0, 0.5, 1), "pole": (0.2, -0.8, 0.6)},
             shoulder=(0, -8, 0)),
    )

    # --- Lateral_Raise
    base = {"hips": ((0, 0.004, 0.93), (0, 0, 0))}
    P["Lateral_Raise"] = (
        dict(base, arm={"dir": (1, -0.12, -0.04), "reach": 0.95, "g": FWD, "pole": (0, 0.5, 1)}),
        dict(base, arm={"dir": (0.28, -0.12, -1), "reach": 0.95, "g": FWD, "pole": (0.4, 1, 0)}),
    )

    # --- Dip: hands fixed on the bars, body moves
    at, _ = place("Dip", "dip_bars")
    grip = at + V((PD["dip_bars"]["gap"] / 2, 0, PD["dip_bars"]["barTop"] - DIP_R))
    arm = {"grip": grip, "g": FWD, "pole": (0.3, 1, 0)}
    leg = {"fk": ((-25, 0, 0), (85, 0, 0), (25, 0, 0))}
    P["Dip"] = (
        {"hips": (at + V((0, 0.03, 1.33)), (8, 0, 0)), "arm": arm, "leg": leg},
        {"hips": (at + V((0, 0.165, 1.02)), (25, 0, 0)), "arm": arm, "leg": leg, "neck": (-10, 0, 0)},
    )

    # --- Row: seated on bench_seat_low, feet on the plate, handle_v from the low pulley
    at, _ = place("Row", "bench_seat_low")
    st = PD["bench_seat_low"]["seatTop"]
    sup = [{"bones": SEAT_BONES, "plane": (at + V((0, 0, st)), (0, 0, 1)), "box": ((-0.2, 0.2), (at.y - 0.14, at.y + 0.5))}]
    legs = {"ankle": at + V((0.12, -0.34, 0.27)), "pole": (0.2, -0.3, 1), "foot": (-62, 0, 0)}
    hy = 0.36
    base = {"leg": legs, "support": sup}
    P["Row"] = (
        dict(base, hips=(at + V((0, hy, 0.47)), (-6, 0, 0)),
             arm={"grip": at + V((0.05, hy - 0.18, 0.68)), "g": (0, 0, 1), "pole": (0.3, 1, 0)}),
        dict(base, hips=(at + V((0, hy, 0.47)), (22, 0, 0)), neck=(-12, 0, 0),
             arm={"grip": at + V((0.05, -0.44, 0.75)), "g": (0, 0, 1), "pole": (0.5, 0.3, 1)}),
    )

    # --- Pulldown: seated on bench_seat facing the stack, bar_long from the high pulley
    at, _ = place("Pulldown", "bench_seat")
    st = PD["bench_seat"]["seatTop"]
    sup = [{"bones": SEAT_BONES, "plane": (at + V((0, 0, st)), (0, 0, 1)), "box": ((-0.25, 0.25), (at.y - 0.19, at.y + 0.19))}]
    legs = {"ankle": at + V((0.22, -0.44, 0.085)), "pole": (0.3, -1, 0.3), "foot": (0, 0, 12)}
    P["Pulldown"] = (
        {"hips": (at + V((0, 0.03, 0.64)), (-14, 0, 0)), "leg": legs, "support": sup, "neck": (8, 0, 0),
         "arm": {"grip": at + V((0.42, -0.07, 1.14)), "g": X_IN, "pole": (1, 0.4, -0.6)}},
        {"hips": (at + V((0, 0.03, 0.64)), (-6, 0, 0)), "leg": legs, "support": sup, "shoulder": (0, -10, 0),
         "arm": {"grip": at + V((0.42, -0.02, 1.71)), "g": X_IN, "pole": (1, 0.3, -0.3)}},
    )

    # --- Pull_Up: hands fixed on the bar, body moves
    at, _ = place("Pull_Up", "pullup_bar")
    grip = at + V((0.40, 0, PD["pullup_bar"]["barHeight"]))
    leg = {"fk": ((-12, 0, 0), (40, 0, 0), (25, 0, 0))}
    P["Pull_Up"] = (
        {"hips": (at + V((0, 0.13, 1.76)), (-8, 0, 0)), "neck": (-8, 0, 0), "leg": leg,
         "arm": {"grip": grip, "g": X_IN, "pole": (1, 0.3, -0.5)}},
        {"hips": (at + V((0, 0.05, 1.24)), (0, 0, 0)), "leg": leg, "shoulder": (0, -10, 0),
         "arm": {"grip": grip, "g": X_IN, "pole": (1, 0.3, -0.2)}},
    )

    # --- Straight_Arm_Pulldown: hinged, arms straight
    bk = V((0, 0.16, 0))  # a step back from the stack so the bar clears it at the top
    base = {"hips": (V((0, 0.10, 0.885)) + bk, (30, 0, 0)), "neck": (-15, 0, 0),
            "leg": dict(STAND, ankle=ANKLE + bk)}
    P["Straight_Arm_Pulldown"] = (
        dict(base, arm={"dir": (-0.06, -0.12, -1), "reach": 0.96, "g": X_IN, "pole": (0.3, 1, 0.2)}),
        dict(base, arm={"dir": (-0.06, -0.85, 0.3), "reach": 0.96, "g": X_IN, "pole": (0.3, 0.2, 1)}),
    )

    # --- Curl: elbows at the sides, underhand
    base = {"hips": ((0, 0.004, 0.93), (0, 0, 0))}
    P["Curl"] = (
        dict(base, hips=((0, 0.01, 0.93), (-3, 0, 0)),
             arm={"grip": (0.20, -0.26, 1.30), "g": X_OUT, "pole": (0.1, 1, 0)}),
        dict(base, arm={"dir": (0.03, -0.22, -1), "reach": 0.96, "g": X_OUT, "pole": (0.2, 1, 0)}),
    )

    # --- Shrug: arms hang, shoulders up (t0) / down (t1)
    base = {"hips": ((0, 0.004, 0.93), (0, 0, 0))}
    arm = {"dir": (0.04, -0.2, -1), "reach": 0.97, "g": (-0.5, -1, 0), "pole": (0.3, 1, 0)}
    P["Shrug"] = (
        dict(base, arm=arm, shoulder=(0, -20, 0)),
        dict(base, arm=arm, shoulder=(0, 5, 0)),
    )

    # --- Push_Up: knuckle push-up, hands and toes fixed on the floor
    toe = V((0.118, -0.170, 0.0))  # rest point under the ball of the left foot
    leg = {"fk": ((0, 0, 0), (0, 0, 0), (20, 0, 0))}
    grip = V((0.23, -0.49, 0.061))
    arm = {"grip": grip, "g": FWD, "pole": (0.6, 1, 0.3)}
    anchor = [("foot.L", toe, V((0.118, 0.90, 0.0)), (0, 1, 0))]
    sup = [{"bones": ["foot.L", "foot.R"], "plane": ((0, 0, 0), (0, 0, 1))}]
    P["Push_Up"] = (
        {"hips": ((0, 0, 0.47), (69, 0, 0)), "leg": leg, "arm": arm, "anchor": anchor, "support": sup,
         "neck": (-10, 0, 0)},
        {"hips": ((0, 0, 0.3), (86, 0, 0)), "leg": leg, "arm": arm, "anchor": anchor, "support": sup,
         "neck": (-15, 0, 0)},
    )
    return P


EXERCISES = ["Press_Flat", "Press_Incline", "Press_Overhead", "Fly", "Reverse_Fly", "Pushdown",
             "Extension_Overhead", "Lateral_Raise", "Dip", "Row", "Pulldown", "Pull_Up",
             "Straight_Arm_Pulldown", "Curl", "Shrug", "Push_Up"]

# contact checks reported after solving: (kind, ...)
CONTACTS = {
    "Dip": [("bar", "L"), ("bar", "R")],
    "Pull_Up": [("bar", "L"), ("bar", "R")],
    "Push_Up": [("floor", "hand"), ("floor", "foot")],
}


def build_exercises(rig, skel, verts):
    scene = bpy.context.scene
    bpy.context.preferences.edit.keyframe_new_interpolation_type = "LINEAR"
    pbs = rig.pose.bones
    actions, report = {}, {}
    P = poses()
    np = verts.np
    for name in EXERCISES:
        k0, k1 = P[name]
        action = bpy.data.actions.new(name)
        action.use_fake_user = True
        rig.animation_data.action = action
        keys, lines = [], []
        for ki, spec in enumerate((k0, k1)):
            D, H, info, loc = solve_pose(skel, verts, spec)
            keys.append(skel.basis(D, H))
            # report: IK misses, floor, supports
            miss = max((info[s]["grip"] - info[s]["reached"]).length for s in "LR")
            body = verts.posed(D, H, skel)
            feet = verts.posed(D, H, skel, bones=["foot.L", "foot.R"])
            hands = verts.posed(D, H, skel, bones=["hand.L", "hand.R"])
            ln = (f"t{ki}: ik_miss={miss*100:.1f}cm body_minz={body[:,2].min():.3f} feet_minz={feet[:,2].min():.3f} "
                  f"hands_minz={hands[:,2].min():.3f} gripL={tuple(round(c, 3) for c in info['L']['reached'])} "
                  f"S={tuple(round(c, 3) for c in info['L']['S'])} hips={tuple(round(c, 3) for c in loc)}")
            for sp in spec.get("support", ()):
                pts = verts.posed(D, H, skel, bones=sp["bones"])
                if "box" in sp:
                    (x0, x1), (y0, y1) = sp["box"]
                    m = (pts[:, 0] >= x0) & (pts[:, 0] <= x1) & (pts[:, 1] >= y0) & (pts[:, 1] <= y1)
                    pts = pts[m]
                n = V(sp["plane"][1]).normalized()
                d = float(((pts - np.array(V(sp["plane"][0]))) @ np.array(n)).min())
                ln += f" support_gap={d*100:.1f}cm"
            for c in CONTACTS.get(name, ()):
                if c[0] == "bar":
                    g = info[c[1]]["reached"]
                    if name == "Dip":
                        ax = V((math.copysign(PD["dip_bars"]["gap"] / 2, g.x), 0, PD["dip_bars"]["barTop"] - DIP_R))
                        d = math.hypot(g.x - ax.x, g.z - ax.z)
                    else:
                        d = math.hypot(g.y, g.z - PD["pullup_bar"]["barHeight"])
                    ln += f" bar{c[1]}={d*100:.1f}cm"
            lines.append(ln)
        # keys: t=0, 1, 2 s -> frames 1, 25, 49; t2 is a copy of t0
        prev = {}
        for f, kb in ((1, keys[0]), (1 + FPS, keys[1]), (1 + 2 * FPS, keys[0])):
            for b in ALL_BONES:
                q, loc = kb[b]
                q = q.copy()
                if b in prev and prev[b].dot(q) < 0:
                    q.negate()
                prev[b] = q
                pb = pbs[b]
                pb.rotation_quaternion = q
                pb.keyframe_insert("rotation_quaternion", frame=f, group=b)
                if loc is not None:
                    pb.location = loc
                    pb.keyframe_insert("location", frame=f, group=b)
        actions[name] = action
        report[name] = lines
        print(f"[hero] {name}\n    " + "\n    ".join(lines))
    for pb in pbs:
        pb.rotation_quaternion = Quaternion()
        pb.location = V()
    return actions, report


# ---------------------------------------------------------------------------
# Preview
# ---------------------------------------------------------------------------


def render_preview(path, objs, zoom=1.0, cam_z=0.93):
    """Cycles CPU render (works headless, unlike the GPU engines): front, 3/4 and back.

    Top row: the real materials. Bottom row: one random colour per object, to check the pieces.
    Runs after export, so the throwaway lights, camera and colours never reach the .glb.
    """
    import random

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
    scene.render.resolution_x, scene.render.resolution_y = 400, 620
    scene.render.resolution_percentage = 100
    scene.render.image_settings.file_format = "PNG"
    scene.view_settings.view_transform = "Standard"

    cam_data = bpy.data.cameras.new("preview_cam")
    cam_data.type = "ORTHO"
    cam_data.ortho_scale = 1.95 / zoom
    cam = bpy.data.objects.new("preview_cam", cam_data)
    scene.collection.objects.link(cam)
    scene.camera = cam
    # lights ride with the camera so every view is lit the same way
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

    rng = random.Random(7)
    tmp_dir = os.path.dirname(os.path.abspath(path))
    os.makedirs(tmp_dir, exist_ok=True)
    tiles = []
    for mode in ("material", "random"):
        if mode == "random":
            for ob in objs:
                m = bpy.data.materials.new("prev_" + ob.name)
                m.use_nodes = True
                col = (rng.random(), rng.random(), rng.random(), 1)
                m.node_tree.nodes["Principled BSDF"].inputs["Base Color"].default_value = col
                ob.data.materials[0] = m
        row = []
        for yaw in (0.0, 35.0, 180.0):
            a = math.radians(yaw)
            cam.location = (6 * math.sin(a), -6 * math.cos(a), cam_z)
            cam.rotation_euler = (math.radians(90), 0, a)
            tmp = os.path.join(tmp_dir, f"_tile_{mode}_{int(yaw)}.png")
            scene.render.filepath = tmp
            bpy.ops.render.render(write_still=True)
            img = bpy.data.images.load(tmp)
            px = np.empty(img.size[0] * img.size[1] * 4, dtype=np.float32)
            img.pixels.foreach_get(px)
            row.append(px.reshape(img.size[1], img.size[0], 4))
            bpy.data.images.remove(img)
            os.remove(tmp)
        tiles.append(np.concatenate(row, axis=1))
    grid = np.concatenate(tiles[::-1], axis=0)  # images are bottom-up: material row on top
    h, w = grid.shape[:2]
    out = bpy.data.images.new("preview_grid", w, h, alpha=True)
    out.pixels.foreach_set(grid.ravel())
    out.filepath_raw = os.path.abspath(path)
    out.file_format = "PNG"
    out.save()
    print(f"[hero] preview -> {path}")


def compact_glb(path, digits=6, exercises=()):
    """Shrink the glb without touching the geometry or the Idle animation data.

    - exercise actions: keeps exactly the keys at t = 0, 1, 2 s (the exporter samples every other
      frame), rotation channels for every bone plus the hips translation, all sharing one input
      accessor; the exporter's constant translation/scale channels are dropped;
    - packs all accessors into three bufferViews (vertex attributes, indices, animation) instead of
      one per accessor;
    - drops optional min/max (kept where glTF requires them: POSITION and animation inputs) and the
      default sampler interpolation ("LINEAR");
    - shortens floats in node transforms and materials.
    """
    import json
    import struct

    import numpy as np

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
    if any("byteStride" in v for v in views):
        raise RuntimeError("compact_glb: unexpected interleaved layout")

    blobs = []
    for a in acc:
        view = views[a["bufferView"]]
        start = view.get("byteOffset", 0) + a.get("byteOffset", 0)
        blobs.append(bin_in[start:start + a["count"] * ncomp[a["type"]] * comp[a["componentType"]]])

    # --- exercise actions: three keys, rotation (+ hips translation) only
    nodes = gltf["nodes"]
    shared_in = None
    for anim in gltf.get("animations", []):
        if anim["name"] not in exercises:
            continue
        if shared_in is None:
            acc.append({"componentType": 5126, "count": 3, "type": "SCALAR", "min": [0.0], "max": [2.0]})
            blobs.append(np.array([0, 1, 2], dtype="<f4").tobytes())
            shared_in = len(acc) - 1
        chans, samps = [], []
        for ch in anim["channels"]:
            tgt = ch["target"]
            if not (tgt["path"] == "rotation" or (tgt["path"] == "translation" and nodes[tgt["node"]]["name"] == "hips")):
                continue
            s = anim["samplers"][ch["sampler"]]
            interp = s.get("interpolation", "LINEAR")
            if interp not in ("LINEAR", "STEP"):
                raise RuntimeError(f"{anim['name']}: {interp} sampler")
            t = np.frombuffer(blobs[s["input"]], dtype="<f4").astype(np.float64)
            t = t - t[0]
            n = ncomp[acc[s["output"]]["type"]]
            o = np.frombuffer(blobs[s["output"]], dtype="<f4").reshape(len(t), n).astype(np.float64)
            if interp == "STEP":  # the exporter writes constant channels as STEP
                vals = np.stack([o[max(0, int(np.searchsorted(t, x + 1e-6)) - 1)] for x in (0.0, 1.0, 2.0)])
            else:
                vals = np.stack([np.array([np.interp(x, t, o[:, c]) for c in range(n)]) for x in (0.0, 1.0, 2.0)])
            if n == 4:
                vals /= np.linalg.norm(vals, axis=1, keepdims=True)
                for k in (1, 2):
                    if vals[k] @ vals[k - 1] < 0:
                        vals[k] = -vals[k]
            acc.append({"componentType": 5126, "count": 3, "type": acc[s["output"]]["type"]})
            blobs.append(vals.astype("<f4").tobytes())
            samps.append({"input": shared_in, "output": len(acc) - 1})
            chans.append({"sampler": len(samps) - 1, "target": tgt})
        anim["channels"], anim["samplers"] = chans, samps
        rot = {nodes[c["target"]["node"]]["name"] for c in chans if c["target"]["path"] == "rotation"}
        if len(rot) != 19 or len(chans) != 20:
            raise RuntimeError(f"{anim['name']}: {len(rot)} rotation channels, {len(chans)} channels")

    # --- other actions (Idle): drop channels that only repeat the node's rest value
    rest = {"translation": [0, 0, 0], "rotation": [0, 0, 0, 1], "scale": [1, 1, 1]}
    for anim in gltf.get("animations", []):
        if anim["name"] in exercises:
            continue
        keep = []
        for ch in anim["channels"]:
            s = anim["samplers"][ch["sampler"]]
            tgt = ch["target"]
            n = ncomp[acc[s["output"]]["type"]]
            o = np.frombuffer(blobs[s["output"]], dtype="<f4").reshape(-1, n)
            r = np.array(nodes[tgt["node"]].get(tgt["path"], rest[tgt["path"]]))
            if tgt["path"] == "rotation":
                const = np.all(np.minimum(np.abs(o - r).max(1), np.abs(o + r).max(1)) < 1e-6)
            else:
                const = np.all(np.abs(o - r).max(1) < 1e-6)
            # keep every rotation (and the hips) so switching actions never inherits a stale pose;
            # drop only constant scale and constant translation of the other bones
            name = nodes[tgt["node"]].get("name")
            if not const or tgt["path"] == "rotation" or name == "hips":
                keep.append(ch)
        used_s = sorted({c["sampler"] for c in keep})
        sm = {old: i for i, old in enumerate(used_s)}
        anim["samplers"] = [anim["samplers"][i] for i in used_s]
        for c in keep:
            c["sampler"] = sm[c["sampler"]]
        anim["channels"] = keep
    for mesh in gltf["meshes"]:
        mesh.pop("name", None)  # nodes carry the names the page uses

    # --- exercise outputs: share accessors whose data is identical
    seen = {}
    for anim in gltf.get("animations", []):
        for s in anim["samplers"]:
            key = (acc[s["output"]]["type"], blobs[s["output"]])
            s["output"] = seen.setdefault(key, s["output"])

    # --- node transforms: exporter noise (1e-8 rotations) -> exact rest values
    for nd in nodes:
        for k in ("translation", "rotation"):
            if k in nd:
                nd[k] = [0 if abs(x) < 1e-6 else x for x in nd[k]]
        if nd.get("rotation") == [0, 0, 0, 1]:
            del nd["rotation"]
        if nd.get("translation") == [0, 0, 0]:
            del nd["translation"]

    # --- drop unreferenced accessors and reindex
    used = []
    for mesh in gltf["meshes"]:
        for prim in mesh["primitives"]:
            used += list(prim["attributes"].values()) + ([prim["indices"]] if "indices" in prim else [])
    for anim in gltf.get("animations", []):
        for s in anim["samplers"]:
            used += [s["input"], s["output"]]
            if s.get("interpolation") == "LINEAR":
                del s["interpolation"]
    order = sorted(set(used))
    remap = {old: i for i, old in enumerate(order)}
    for mesh in gltf["meshes"]:
        for prim in mesh["primitives"]:
            prim["attributes"] = {k: remap[v] for k, v in prim["attributes"].items()}
            if "indices" in prim:
                prim["indices"] = remap[prim["indices"]]
    for anim in gltf.get("animations", []):
        for s in anim["samplers"]:
            s["input"], s["output"] = remap[s["input"]], remap[s["output"]]
    acc = [acc[i] for i in order]
    blobs = [blobs[i] for i in order]
    gltf["accessors"] = acc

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
    if not all(acc[i]["type"] == "VEC3" and acc[i]["componentType"] == 5126
               for i, g in group.items() if g == "vertex") or len(group) != len(acc):
        raise RuntimeError("compact_glb: unexpected accessor layout")

    chunks = {"vertex": bytearray(), "index": bytearray(), "anim": bytearray()}
    for i, a in enumerate(acc):
        buf = chunks[group[i]]
        buf.extend(b"\0" * ((4 - len(buf) % 4) % 4))
        a["byteOffset"] = len(buf)
        buf.extend(blobs[i])
        a["bufferView"] = group[i]
        if a["byteOffset"] == 0:
            del a["byteOffset"]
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
    return gltf, len(js), len(bin_out)


# ---------------------------------------------------------------------------
# Action preview: t=0 | t=1 from the pattern's camera, with its default-variant props
# ---------------------------------------------------------------------------

CAMERA_YAW = {"front": 0.0, "side": 90.0, "three_quarter": 35.0, "back": 180.0}
TWO_HAND = {"barbell", "bar_short", "bar_long", "rope", "handle_v"}


def _mat(name, rgb):
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    m.node_tree.nodes["Principled BSDF"].inputs["Base Color"].default_value = (*rgb, 1)
    m.node_tree.nodes["Principled BSDF"].inputs["Roughness"].default_value = 0.7
    return m


def _box_obj(name, centre, size, mat, rot_x=0.0):
    bm = bmesh.new()
    bmesh.ops.create_cube(bm, size=1.0)
    bmesh.ops.scale(bm, vec=V(size), verts=list(bm.verts))
    me = bpy.data.meshes.new(name)
    bm.to_mesh(me)
    bm.free()
    me.materials.append(mat)
    ob = bpy.data.objects.new(name, me)
    bpy.context.scene.collection.objects.link(ob)
    ob.location = centre
    ob.rotation_euler = (math.radians(rot_x), 0, 0)
    return ob


def _rod(name, p0, p1, r, mat):
    d = V(p1) - V(p0)
    bm = bmesh.new()
    bmesh.ops.create_cone(bm, cap_ends=True, segments=8, radius1=r, radius2=r, depth=max(d.length, 1e-4))
    me = bpy.data.meshes.new(name)
    bm.to_mesh(me)
    bm.free()
    me.materials.append(mat)
    ob = bpy.data.objects.new(name, me)
    bpy.context.scene.collection.objects.link(ob)
    ob.matrix_world = Matrix.Translation((V(p0) + V(p1)) / 2) @ V((0, 0, 1)).rotation_difference(d.normalized()).to_matrix().to_4x4()
    return ob


def _import_prop(props_path, prop, mat):
    """Import props.glb and keep only p__<prop> (with its children). Returns the root object."""
    before = set(bpy.data.objects)
    bpy.ops.import_scene.gltf(filepath=props_path)
    new = [o for o in bpy.data.objects if o not in before]
    root = None
    for o in new:
        if o.name.split(".")[0] == f"p__{prop}":
            root = o
    keep = {root} | set(root.children_recursive) if root else set()
    for o in new:
        if o not in keep:
            bpy.data.objects.remove(o, do_unlink=True)
    for o in keep:
        if o.type == "MESH":
            o.data.materials.clear()
            o.data.materials.append(mat)
    return root


def render_action_preview(names, out_dir, rig, objs, grips, actions):
    import numpy as np

    scene = bpy.context.scene
    scene.render.engine = "CYCLES"
    scene.cycles.device = "CPU"
    scene.cycles.samples = 10
    scene.cycles.use_denoising = False
    scene.cycles.max_bounces = 2
    if scene.world is None:
        scene.world = bpy.data.worlds.new("World")
    scene.world.use_nodes = True
    bg = scene.world.node_tree.nodes.get("Background")
    bg.inputs[0].default_value = (0.03, 0.03, 0.035, 1)
    scene.render.resolution_x, scene.render.resolution_y = 460, 460
    scene.render.resolution_percentage = 100
    scene.render.image_settings.file_format = "PNG"
    scene.view_settings.view_transform = "Standard"

    m_prop = _mat("prev_prop", (0.25, 0.45, 0.8))
    m_hold = _mat("prev_hold", (0.9, 0.35, 0.2))
    m_cable = _mat("prev_cable", (0.9, 0.9, 0.2))
    m_floor = _mat("prev_floor", (0.12, 0.12, 0.13))
    _box_obj("prev_floor", (0, 0, -0.005), (6, 6, 0.01), m_floor)

    cam_data = bpy.data.cameras.new("prev_cam")
    cam_data.type = "ORTHO"
    cam = bpy.data.objects.new("prev_cam", cam_data)
    scene.collection.objects.link(cam)
    scene.camera = cam
    for nm, energy, deg in (("key", 3.0, (-35, -30, 0)), ("fill", 1.0, (-10, 40, 0))):
        ld = bpy.data.lights.new(nm, "SUN")
        ld.energy = energy
        lo = bpy.data.objects.new(nm, ld)
        scene.collection.objects.link(lo)
        lo.parent = cam
        lo.rotation_euler = [math.radians(d) for d in deg]

    props_path = os.path.join(script_dir(), "..", "assets", "props.glb")
    use_glb = os.path.exists(props_path)
    names = EXERCISES if names == ["all"] else names
    for name in names:
        pat = STAGE["patterns"][name]
        var_name, var = next(iter(pat["variants"].items()))
        fixed = var.get("fixed", pat["fixed"])
        temp = []
        pulleys = []
        for p in fixed:
            at, yaw = G(*p["at"]), p["yaw"]
            if use_glb:
                root = _import_prop(props_path, p["prop"], m_prop)
                root.matrix_world = Matrix.Translation(at) @ Matrix.Rotation(math.radians(yaw), 4, "Z") @ root.matrix_world
                temp += [root] + list(root.children_recursive)
            else:
                temp.append(_box_obj("prev_" + p["prop"], at + V((0, 0, 0.2)), (0.3, 0.3, 0.4), m_prop))
            if p["prop"] == "cable_stack" and var.get("cable"):
                pulleys.append((p["at"][0], prop_pt(at, yaw, (0, PD["cable_stack"]["pulleys"][var["cable"]], 0.295))))
        rig.animation_data.action = actions[name]
        tiles, pts_all, per_key = [], [], []
        for f in (1, 1 + FPS):
            scene.frame_set(f)
            bpy.context.view_layer.update()
            gm = {s: grips[s].matrix_world.copy() for s in "LR"}
            extra = []
            hold = var.get("hold")
            if hold:
                if hold in TWO_HAND:
                    mid = (gm["L"].translation + gm["R"].translation) / 2
                    xa = (gm["R"].translation - gm["L"].translation).normalized()
                    za = V((0, 0, 1)) if abs(xa.z) < 0.9 else V((0, 1, 0))
                    placements = [Matrix.Translation(mid) @ frame(xa, za.cross(xa)).to_4x4()]
                else:
                    placements = [gm["L"], gm["R"]]
                for m in placements:
                    if use_glb:
                        root = _import_prop(props_path, hold, m_hold)
                        root.matrix_world = m @ root.matrix_world
                        extra += [root] + list(root.children_recursive)
                    else:
                        L = PD[hold]["length"]
                        extra.append(_rod("prev_hold", m @ V((-L / 2, 0, 0)), m @ V((L / 2, 0, 0)), 0.02, m_hold))
                ends = ([(gm["L"].translation + gm["R"].translation) / 2] if hold in TWO_HAND
                        else [gm["L"].translation, gm["R"].translation])
                for side_i, e in enumerate(ends):
                    cand = pulleys
                    if len(pulleys) > 1:  # left hand -> stack with at[0] > 0
                        cand = [p for p in pulleys if (p[0] > 0) == (side_i == 0)]
                    for _, pp in cand[:1] if len(ends) > 1 else cand:
                        extra.append(_rod("prev_cable", pp, e, 0.006, m_cable))
            pts = [ob.matrix_world @ v.co for ob in objs for v in ob.data.vertices]
            pts += [ob.matrix_world @ v.co for ob in temp + extra if ob.type == "MESH" for v in ob.data.vertices]
            pts_all += pts
            per_key.append(extra)
        # frame both keys
        a = math.radians(CAMERA_YAW[pat["camera"]])
        fwd = V((-math.sin(a), math.cos(a), 0))
        right = V((math.cos(a), math.sin(a), 0))
        P = np.array([p[:] for p in pts_all])
        P = P[P[:, 2] > -0.01]
        rr, uu = P @ np.array(right), P[:, 2]
        cx, cz = (rr.min() + rr.max()) / 2, (uu.min() + uu.max()) / 2
        cam_data.ortho_scale = max(rr.max() - rr.min(), uu.max() - uu.min()) * 1.1
        cam.location = right * cx + V((0, 0, cz)) - fwd * 8
        cam.rotation_euler = (math.radians(90), 0, a)
        for ki, f in enumerate((1, 1 + FPS)):
            for k2, ex in enumerate(per_key):
                for ob in ex:
                    ob.hide_render = k2 != ki
            scene.frame_set(f)
            tmp = os.path.join(out_dir, f"_tile_{name}_{ki}.png")
            scene.render.filepath = tmp
            bpy.ops.render.render(write_still=True)
            img = bpy.data.images.load(tmp)
            px = np.empty(img.size[0] * img.size[1] * 4, dtype=np.float32)
            img.pixels.foreach_get(px)
            tiles.append(px.reshape(img.size[1], img.size[0], 4))
            bpy.data.images.remove(img)
            os.remove(tmp)
        grid = np.concatenate(tiles, axis=1)
        h, w = grid.shape[:2]
        out = bpy.data.images.new("prev_" + name, w, h, alpha=True)
        out.pixels.foreach_set(grid.ravel())
        path = os.path.join(out_dir, f"action_{name}.png")
        out.filepath_raw = os.path.abspath(path)
        out.file_format = "PNG"
        out.save()
        bpy.data.images.remove(out)
        for ob in temp + [o for ex in per_key for o in ex]:
            bpy.data.objects.remove(ob, do_unlink=True)
        print(f"[hero] preview {name} ({var_name}) -> {path}")


# ---------------------------------------------------------------------------
# Main
# ---------------------------------------------------------------------------


def main():
    args = parse_args()
    clear_scene()
    mats = {"skin": make_material("skin", (0.86, 0.82, 0.74)),
            "muscle": make_material("muscle", (0.86, 0.82, 0.74))}

    build_axial()
    arm_pts = build_arm()
    build_leg()
    rig = build_rig(arm_pts)
    objs = create_objects(rig, mats)
    grips = add_grips(rig, arm_pts)
    skel = Skel(rig, grips)  # rest data, read before any action is assigned
    idle = build_idle(rig)
    actions, _ = build_exercises(rig, skel, Verts(objs))
    rig.animation_data.action = idle
    bpy.context.scene.frame_set(1)

    tris = sum(len(o.data.polygons) for o in objs)
    print(f"[hero] objects={len(objs)} triangles={tris}")

    out = os.path.abspath(args.out)
    os.makedirs(os.path.dirname(out), exist_ok=True)
    bpy.ops.object.select_all(action="DESELECT")
    rig.select_set(True)
    for o in objs + list(grips.values()):
        o.select_set(True)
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
        export_animations=True,
        export_animation_mode="ACTIONS",
        export_frame_range=False,
        export_force_sampling=True,
        export_frame_step=2,
        export_optimize_animation_size=True,
        export_anim_slide_to_zero=True,
        export_reset_pose_bones=True,
        export_def_bones=False,
        export_leaf_bone=False,
    )
    gltf, jlen, blen = compact_glb(out, exercises=EXERCISES)
    print(f"[hero] wrote {out} ({os.path.getsize(out)} bytes, json {jlen}, bin {blen})")
    names = [a["name"] for a in gltf.get("animations", [])]
    missing = [n for n in ["Idle"] + EXERCISES if n not in names]
    if missing:
        raise RuntimeError(f"actions missing from the export: {missing}")

    if args.preview_action:  # before --preview, which recolours the figure
        os.makedirs(args.preview_dir, exist_ok=True)
        render_action_preview(args.preview_action.split(","), os.path.abspath(args.preview_dir), rig, objs, grips, actions)
        rig.animation_data.action = idle
        bpy.context.scene.frame_set(1)
    if args.preview:
        render_preview(args.preview, objs, args.preview_zoom, args.preview_z)


main()
