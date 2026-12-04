"""Build the LyfeDash hero figure procedurally and export it as a .glb.

Run headless (Blender 5.x):

    blender -b --factory-startup --python blender/build_hero.py -- --out assets/hero.glb
    blender -b --factory-startup --python blender/build_hero.py -- --out assets/hero.glb --preview scratch/hero.png

The figure is a faceless, faceted low-poly muscular mannequin built from convex hulls and lofts.
Naming, rig and animation follow the "Phase 2 - hero figure (3D) contract" in CONTRACT.md.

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

    # hand: blade-like mitten (palm faces the thigh), thumb nub forward
    hp = []
    for (z, wy, tx, dy) in ((W.z + 0.006, 0.032, 0.021, 0.0), (W.z - 0.090, 0.050, 0.021, -0.004),
                            (HT.z + 0.012, 0.040, 0.014, -0.012)):
        for sy in (-1, 1):
            for sx in (-1, 1):
                hp.append(V((W.x + sx * tx - (0.006 if z < W.z - 0.1 else 0), dy + sy * wy, z)))
    hp += [V((W.x - 0.004, -0.062, W.z - 0.050)), V((W.x - 0.012, -0.060, W.z - 0.085))]
    hand = hull(hp)

    m_up = pivot(S, rot((0, ABDUCT, 0)))
    m_fore = m_up @ pivot(E, rot((ELBOW_BEND, 0, 0)))
    for kind, reg, idx, bm in up:
        add_pair(reg, idx, xform(bm, m_up), "upper_arm", "muscle" if kind == "m" else "skin")
    for kind, reg, idx, bm in fore:
        add_pair(reg, idx, xform(bm, m_fore), "forearm", "muscle" if kind == "m" else "skin")
    add_pair("hand", "", xform(hand, m_fore), "hand", "skin")
    return {"S": m_up @ S, "E": m_up @ E, "W": m_fore @ W, "HT": m_fore @ HT}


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


def compact_glb(path, digits=6):
    """Shrink the glb without touching the geometry or animation data.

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
        print("[hero] compact_glb: unexpected layout, only shortening floats")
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
    clear_scene()
    mats = {"skin": make_material("skin", (0.86, 0.82, 0.74)),
            "muscle": make_material("muscle", (0.86, 0.82, 0.74))}

    build_axial()
    arm_pts = build_arm()
    build_leg()
    rig = build_rig(arm_pts)
    objs = create_objects(rig, mats)
    build_idle(rig)

    tris = sum(len(o.data.polygons) for o in objs)
    print(f"[hero] objects={len(objs)} triangles={tris}")

    out =os.path.abspath(args.out)
    os.makedirs(os.path.dirname(out), exist_ok=True)
    bpy.ops.object.select_all(action="DESELECT")
    rig.select_set(True)
    for o in objs:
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
    compact_glb(out)
    print(f"[hero] wrote {out} ({os.path.getsize(out)} bytes)")

    if args.preview:
        render_preview(args.preview, objs, args.preview_zoom, args.preview_z)


main()
