# Parametric generator for the Mite sprite remodel mockup.
# Builds each body from shapes, shades it, outlines it, and writes rows + anchors as JSON.
import json, math

G = 32
FORMS = ['scrawny', 'toned', 'buff', 'swole']


def disc(cx, cy, rx, ry=None):
    ry = ry or rx
    return {(x, y) for x in range(G) for y in range(G)
            if ((x + .5 - cx) / rx) ** 2 + ((y + .5 - cy) / ry) ** 2 <= 1}


def seg_d(px, py, a, b):
    ax, ay = a; bx, by = b
    dx, dy = bx - ax, by - ay
    L = dx * dx + dy * dy
    t = 0 if L == 0 else max(0, min(1, ((px - ax) * dx + (py - ay) * dy) / L))
    return math.hypot(px - ax - t * dx, py - ay - t * dy)


def capsule(a, b, r):
    return {(x, y) for x in range(G) for y in range(G) if seg_d(x + .5, y + .5, a, b) <= r}


def path(pts, r):
    s = set()
    for a, b in zip(pts, pts[1:]):
        s |= capsule(a, b, r)
    return s


def poly(pts):
    out = set()
    for x in range(G):
        for y in range(G):
            px, py = x + .5, y + .5
            inside = False
            j = len(pts) - 1
            for i in range(len(pts)):
                xi, yi = pts[i]; xj, yj = pts[j]
                if (yi > py) != (yj > py) and px < (xj - xi) * (py - yi) / (yj - yi) + xi:
                    inside = not inside
                j = i
            if inside:
                out.add((x, y))
    return out


def rect(x0, y0, x1, y1):
    return {(x, y) for x in range(x0, x1 + 1) for y in range(y0, y1 + 1)}


def mir(s):
    return s | {(31 - x, y) for x, y in s}


def mirp(p):
    return (32 - p[0], p[1])


class Fig:
    def __init__(self):
        self.parts = []  # (mask, z, sep, kind)
        self.marks = {}  # explicit chars drawn after shading

    def add(self, mask, z=0, sep=False, kind='body'):
        self.parts.append((set(mask), z, sep, kind))

    def mark(self, pts, ch):
        for p in pts:
            self.marks[p] = ch

    def build(self):
        top = {}
        for i, (m, z, sep, kind) in enumerate(self.parts):
            for p in m:
                if 0 <= p[0] < G and 0 <= p[1] < G and (p not in top or self.parts[top[p]][1] <= z):
                    top[p] = i
        grid = [['.'] * G for _ in range(G)]
        for (x, y), i in top.items():
            m, z, sep, kind = self.parts[i]
            inn = lambda q: top.get(q) == i
            if kind == 'shoe':
                ch = 'S' if not inn((x, y + 1)) else 's'
            else:
                below, right = inn((x, y + 1)), inn((x + 1, y))
                above, left = inn((x, y - 1)), inn((x - 1, y))
                if not below or not right:
                    ch = '3'
                elif not above or not left:
                    ch = '1'
                else:
                    ch = '2'
            # internal outline: a neighbour belongs to a separated part drawn in front
            for q in ((x + 1, y), (x - 1, y), (x, y + 1), (x, y - 1)):
                j = top.get(q)
                if j is not None and j != i and self.parts[j][1] > z and self.parts[j][2]:
                    ch = 'o'
            grid[y][x] = ch
        for (x, y), ch in self.marks.items():
            if (x, y) in top and grid[y][x] != 'o':
                grid[y][x] = ch
        # exterior outline
        for y in range(G):
            for x in range(G):
                if grid[y][x] == '.' and any((q in top) for q in ((x + 1, y), (x - 1, y), (x, y + 1), (x, y - 1))):
                    grid[y][x] = 'o'
        return [''.join(r) for r in grid], top


def legs(f, hip, lx, w, foot_y=27, knee=None):
    """Two legs from hip down to the shoes. lx = left leg's left x, w = width."""
    l = rect(lx, hip, lx + w - 1, foot_y - 1)
    if knee:
        ky, kw = knee
        l |= rect(lx - kw, ky, lx + w - 1 + kw, ky)
    f.add(mir(l), z=-1)
    sx = lx + w // 2 - 2
    shoe = rect(sx - 1 if w <= 2 else sx, foot_y, sx + 3, foot_y + 2)
    f.add(mir(shoe), z=5, kind='shoe')


def hang_arm(f, shoulder, hand, r, z=1, sep=True):
    a = capsule(shoulder, hand, r)
    f.add(mir(a), z=z, sep=sep)
    return hand


# ---------------- the six Mites ----------------

def chesty(k):
    f = Fig()
    r = [4.0, 4.8, 5.8, 7.0][k]
    off = [3.4, 4.2, 5.2, 6.8][k]
    cy = [14.5, 13.5, 12.5, 11.5][k]
    bot = [24, 23, 23, 24][k]
    heart = disc(16 - off, cy, r) | disc(16 + off, cy, r) | poly([(16 - off - r + .3, cy + .5), (16 + off + r - .3, cy + .5), (16, bot)])
    f.add(heart, z=2)
    # pec split
    f.mark([(15, y) for y in range(int(cy - r) + 1, int(cy - r) + 3)] + [(16, y) for y in range(int(cy - r) + 1, int(cy - r) + 3)], '3')
    if k == 0:  # ribs show through
        f.mark([(12, 20), (13, 20), (18, 20), (19, 20), (13, 22), (14, 22), (17, 22), (18, 22)], '3')
    if k >= 2:  # pec shine
        f.mark([(int(16 - off - r / 3), int(cy - r / 2)), (int(16 - off - r / 3) + 1, int(cy - r / 2))], '4')
        f.mark([(int(16 + off - r / 3), int(cy - r / 2)), (int(16 + off - r / 3) + 1, int(cy - r / 2))], '4')
    hip = bot - 1
    sh_x = 16 - off - r + 1.5
    if k == 0:
        hang_arm(f, (sh_x, cy + 1), (sh_x - 1.5, 22), .5, sep=False)
        hand = (int(sh_x - 2), 22)
    elif k == 1:
        hang_arm(f, (sh_x, cy + 1), (sh_x - 2.5, 22), 1.0)
        hand = (int(sh_x - 3), 22)
    elif k == 2:
        hang_arm(f, (sh_x, cy + 1), (sh_x - 4, 21), 1.5)
        hand = (int(sh_x - 5), 21)
        f.add(mir(disc(sh_x - 4, 22, 1.6)), z=1, sep=True)
    else:  # most-muscular crunch: fists meet low in front
        f.add(mir(path([(sh_x + 1, cy + 2), (sh_x - 1.5, 20), (12.5, 24)], 1.9)), z=3, sep=True)
        f.add(mir(disc(14.2, 24.2, 2.0)), z=4, sep=True)
        hand = (11, 24)
    lw = [2, 2, 3, 4][k]
    legs(f, hip, [13, 12, 11, 10][k], lw, knee=(24, 1) if k == 0 else None)
    rows, top = f.build()
    eyes = [[int(16 - off) - 1, int(cy) - 1], [int(16 + off) - 1, int(cy) - 1]]
    if k == 0:
        eyes = [[11, 13], [18, 13]]
    return rows, dict(cx=16, top=int(cy - r) + 1, eyes=eyes, mouth=[14, int(cy) + 3], neck=int(cy) + 6, bw=int(off + r) - 1,
                      hip=hip, handL=list(hand), handR=[31 - hand[0], hand[1]])


def wingman(k):
    f = Fig()
    top = [12, 11, 9, 8][k]
    hw = [5.5, 6.5, 8, 9][k]
    waist = [2.5, 3.5, 3.5, 3.5][k]
    hip = 22
    body = poly([(16 - hw, top), (16 + hw, top), (16 + waist, hip + 1), (16 - waist, hip + 1)])
    body |= disc(16, top + 2, hw, 2.5)
    f.add(body, z=2)
    # lat "wings" behind the body
    span = [1.5, 4, 7, 9.5][k]
    drop = [5, 6, 8, 10][k]
    L = []
    if k == 0:  # little droopy flaps
        L = poly([(16 - hw + 1, top + 2), (16 - hw - 1.8, top + 4), (16 - hw - 1.2, top + 6.5), (16 - hw + 1.5, top + 6)])
    else:
        pts = [(16 - hw + 1, top + 1), (16 - hw - span, top + 1 + span * .35), (16 - hw - span + 1, top + drop * .65)]
        # scalloped lower edge
        n = k + 1
        for i in range(n):
            t = (i + 1) / n
            pts.append((16 - hw - span + 1 + (span) * t, top + drop * (.65 + .35 * t) - (1 if i % 2 == 0 and k >= 2 else 0)))
        pts.append((16 - waist + .5, hip - 1))
        L = poly(pts)
    f.add(mir(L), z=1, sep=True)
    # arms
    ex = 16 - hw - span
    if k == 0:
        hang_arm(f, (16 - hw + .5, top + 3), (16 - hw - 1.5, 21), .5, z=3, sep=False)
        hand = (int(16 - hw - 2), 21)
    elif k == 1:
        hang_arm(f, (16 - hw - 1, top + 4), (16 - hw - 2.5, 21), 1.0, z=3)
        hand = (int(16 - hw - 3), 21)
    elif k == 2:
        hang_arm(f, (16 - hw - 1, top + 4), (ex + 1.5, 20), 1.4, z=3)
        f.add(mir(disc(ex + 1.5, 20.5, 1.7)), z=3, sep=True)
        hand = (int(ex + 1), 21)
    else:  # lat spread: fists on hips, elbows wide
        f.add(mir(path([(ex + 2.5, top + 3), (ex + 1, top + 7), (16 - waist - .5, hip - 1)], 1.6)), z=3, sep=True)
        hand = (int(16 - waist - 1), hip - 1)
    f.mark([(15, y) for y in range(top + 4, hip - 1, 1)] if k >= 1 else [], '3')
    legs(f, hip + 1, [13, 12, 12, 11][k], [2, 2, 3, 4][k], knee=(24, 1) if k == 0 else None)
    rows, _ = f.build()
    ey = top + 2
    return rows, dict(cx=16, top=top, eyes=[[11, ey], [18, ey]], mouth=[14, ey + 4], neck=ey + 7, bw=int(hw), hip=hip,
                      handL=list(hand), handR=[31 - hand[0], hand[1]])


def boulder(k):
    f = Fig()
    hw = [4.5, 5.5, 6.5, 7][k]
    btop = [13, 12, 11, 11][k]
    hip = 23
    body = disc(16, (btop + hip) / 2 + 1, hw, (hip - btop) / 2 + 1) | rect(int(16 - hw + 1), btop + 4, int(16 + hw - 2), hip)
    f.add(body, z=1)
    r = [2.4, 3.6, 4.8, 5.7][k]
    bx = [16 - hw - .6, 16 - hw - 1.6, 16 - hw - 2.6, 16 - hw - 2.8][k]
    by = [btop + 3.5, btop + 2.5, btop + 1.5, btop + .8][k]  # scrawny: balls sit low, sloped shoulders
    if k == 3:  # traps rise to a peak between the delts
        f.add(poly([(bx + 1, by - 1), (16, btop - 3.5), (32 - bx - 1, by - 1), (32 - bx - 1, by + 3), (bx + 1, by + 3)]), z=1)
    ball = disc(bx, by, r)
    f.add(mir(ball), z=3, sep=True)
    f.mark([(int(bx - r / 3), int(by - r / 2))] + [(31 - int(bx - r / 3) , int(by - r / 2))], '4')
    if k >= 2:
        f.mark([(int(bx - r / 3) + 1, int(by - r / 2)), (31 - int(bx - r / 3) - 1, int(by - r / 2))], '4')
    # arms hang from under the balls
    ax = bx - [0, .3, .5, 1][k]
    ar = [.5, 1.0, 1.4, 1.9][k]
    hand_y = [22, 23, 23, 23][k]
    hang_arm(f, (ax, by + r - .5), (ax - [0.5, .5, 1, 1][k], hand_y), ar, z=2, sep=k > 0)
    if k >= 2:
        f.add(mir(disc(ax - 1, hand_y + .5, ar + .4)), z=2, sep=True)
    hand = (int(ax - 1), hand_y)
    legs(f, hip + 1, [13, 12, 12, 11][k], [2, 2, 3, 4][k], knee=(25, 1) if k == 0 else None)
    rows, _ = f.build()
    ey = btop + 4 + (1 if k == 0 else 0)
    return rows, dict(cx=16, top=int(btop - (3 if k == 3 else 0)), eyes=[[11, ey], [18, ey]], mouth=[14, ey + 4], neck=min(ey + 7, hip), bw=int(hw),
                      hip=hip, handL=list(hand), handR=[31 - hand[0], hand[1]])


def guns(k):
    f = Fig()
    r = [4.6, 5.2, 5.8, 6.6][k]
    cy = [17, 17, 16.5, 16][k]
    f.add(disc(16, cy, r, r + .6), z=2)
    hip = int(cy + r)
    # flexing arms: shoulder -> elbow (out) -> fist (up)
    sx = 16 - r + 1
    ex = [8.5, 6.5, 4.5, 3.5][k]
    ey = [cy, cy - .5, cy - 1, cy - 1][k]
    fy = [12.5, 11, 8, 6][k]
    ar = [.5, .9, 1.4, 1.9][k]
    f.add(mir(path([(sx, cy - 1), (ex, ey), (ex, fy)], ar)), z=1, sep=True)
    bic = [1.2, 2.0, 3.0, 4.0][k]
    f.add(mir(disc(ex + bic * .6 + .3, ey - bic * .55, bic * .85, bic * .75)), z=3, sep=True)  # the peak
    fist = [1.1, 1.4, 2.0, 2.5][k]
    f.add(mir(disc(ex, fy, fist)), z=3, sep=True)
    if k >= 2:
        f.mark([(int(ex + bic * .5), int(ey - bic * 1.0)), (31 - int(ex + bic * .5), int(ey - bic * 1.0))], '4')
    if k == 3:  # vein
        f.mark([(int(ex) - 1, int(fy) + 4), (int(ex) - 1, int(fy) + 5), (int(ex), int(fy) + 6), (31 - int(ex) + 1, int(fy) + 4), (31 - int(ex) + 1, int(fy) + 5), (31 - int(ex), int(fy) + 6)], '1')
    hand = (int(ex), int(fy))
    legs(f, hip, [13, 13, 12, 12][k], [2, 2, 3, 3][k], knee=(24, 1) if k == 0 else None)
    rows, _ = f.build()
    eyy = int(cy) - 3
    return rows, dict(cx=16, top=int(cy - r - .6) + 1, eyes=[[11, eyy], [18, eyy]], mouth=[14, eyy + 4], neck=eyy + 7, bw=int(r), hip=hip,
                      handL=list(hand), handR=[31 - hand[0], hand[1]])


def quadzilla(k):
    f = Fig()
    tr = [5.0, 5.2, 5.4, 5.6][k]
    tcy = [13.5, 13, 12, 11][k]
    f.add(disc(16, tcy, tr + 1.6, tr), z=3)
    hip = int(tcy + tr) - 1
    if k == 0:  # chicken legs: long and thin, knobbly knees
        legL = rect(12, hip, 13, 26) | rect(11, 21, 14, 22)
        f.add(mir(legL), z=1, sep=True)
        f.add(mir(rect(10, 27, 13, 29)), z=5, kind='shoe')
    else:
        tw = [4.2, 5.6, 7.0][k - 1]
        tx = 16 - tw - [.3, .2, .6][k - 1]
        thigh = disc(tx, hip + 4.5, tw, [5.5, 6.0, 6.5][k - 1]) | rect(int(tx - 1), hip + 7, int(tx + 1), 26)
        thigh -= {(x, y) for (x, y) in thigh if x > 15}
        f.add(mir(thigh), z=2, sep=True)
        # teardrop quad line
        f.mark([(int(tx + tw * .45), y) for y in range(hip + 3, hip + 3 + k + 2)] + [(31 - int(tx + tw * .45), y) for y in range(hip + 3, hip + 3 + k + 2)], '3')
        f.mark([(int(tx - tw * .5), hip + 2), (31 - int(tx - tw * .5), hip + 2)], '4')
        sx = int(tx) - 2
        f.add(mir(rect(sx, 27, sx + 3 + (1 if k == 3 else 0), 29)), z=5, kind='shoe')
    # tiny arms
    hang_arm(f, (16 - tr - 1, tcy + 1), (16 - tr - 2.5, tcy + 4.5), .6, z=4, sep=False)
    hand = (int(16 - tr - 3), int(tcy + 4))
    rows, _ = f.build()
    ey = int(tcy) - 2
    return rows, dict(cx=16, top=int(tcy - tr) + 1, eyes=[[11, ey], [18, ey]], mouth=[14, ey + 4], neck=ey + 6, bw=int(tr), hip=hip,
                      handL=list(hand), handR=[31 - hand[0], hand[1]])


def abby(k):
    f = Fig()
    top = [11, 9, 7, 5][k]
    hw_t = [5, 6.5, 8.5, 10][k]
    hw_b = [5.5, 6, 7, 7][k]  # scrawny is soft and a bit bottom-heavy; swole tapers to a waist
    hip = 23
    body = poly([(16 - hw_t, top + 2), (16 - hw_t + 2, top), (16 + hw_t - 2, top), (16 + hw_t, top + 2), (16 + hw_b, hip - 1), (16 + hw_b - 1.5, hip + 1),
                 (16 - hw_b + 1.5, hip + 1), (16 - hw_b, hip - 1)])
    f.add(body, z=2)
    # abs: pairs of blocks, more rows each form
    rows_n = [1, 2, 3, 4][k]
    bw = [2, 3, 3, 3][k]
    y0 = hip - rows_n * 3 + 1
    for i in range(rows_n):
        y = y0 + i * 3
        for side in (-1, 1):
            x0 = 16 + (1 if side > 0 else -1 - bw)
            blk = [(x, yy) for x in range(x0, x0 + bw) for yy in (y, y + 1)]
            f.mark([p for p in blk if p[1] == y], '1')
            f.mark([p for p in blk if p[1] == y + 1], '2')
            f.mark([(x, y + 2) for x in range(x0, x0 + bw)], '3')
        f.mark([(15, y), (15, y + 1), (16, y), (16, y + 1)], '3')
    # arms
    sx = 16 - hw_t + 1
    if k == 0:
        hang_arm(f, (sx, top + 3), (sx - 1, 21), .5, z=3, sep=False); hand = (int(sx - 1.5), 21)
    elif k == 1:
        hang_arm(f, (sx, top + 3), (sx - 2, 21), 1.0, z=3); hand = (int(sx - 2.5), 21)
    elif k == 2:  # hands on hips
        f.add(mir(path([(sx + .5, top + 3), (sx - 3, top + 8), (16 - hw_b + .5, hip - 3)], 1.4)), z=3, sep=True); hand = (int(16 - hw_b), hip - 3)
    else:  # hands behind head, elbows up: the ab pose
        f.add(mir(path([(sx + 1, top + 3), (sx - 3.5, top + 1), (sx - 1.5, top - 3.5), (16 - 4, top - 2)], 1.6)), z=1, sep=True); hand = (12, top - 2)
    legs(f, hip + 1, [13, 12, 12, 11][k], [2, 2, 3, 4][k], knee=(25, 1) if k == 0 else None)
    rows, _ = f.build()
    ey = top + 2
    return rows, dict(cx=16, top=top, eyes=[[11, ey], [18, ey]], mouth=[14, ey + 4], neck=ey + 7, bw=int(hw_t), hip=hip,
                      handL=list(hand), handR=[31 - hand[0], hand[1]])


BUILDERS = dict(chest=chesty, back=wingman, shoulders=boulder, arms=guns, legs=quadzilla, core=abby)


def legend(rows, anc, crown_on=True):
    """Swole + lime aura ring + gold crown + belt, like the current legends."""
    grid = [list(r) for r in rows]
    body = {(x, y) for y in range(G) for x in range(G) if grid[y][x] != '.'}
    ring1 = {(x + dx, y + dy) for x, y in body for dx, dy in ((1, 0), (-1, 0), (0, 1), (0, -1))} - body
    ring2 = {(x + dx, y + dy) for x, y in ring1 for dx, dy in ((1, 0), (-1, 0), (0, 1), (0, -1))} - body - ring1
    for x, y in ring1:
        if 0 <= x < G and 0 <= y < G: grid[y][x] = 'a'
    for x, y in ring2:
        if 0 <= x < G and 0 <= y < G and (x + y) % 2 == 0: grid[y][x] = 'A'
    # crown above the top
    t = max(anc['top'] - 3, 0)
    crown = ['g.g.g', 'ggggg', 'GgyGg'] if crown_on else []
    for dy, line in enumerate(crown):
        for dx, ch in enumerate(line):
            if ch != '.': grid[t + dy - 1 if t >= 1 else t + dy][14 + dx] = ch
    a = dict(anc); a['glow'] = True; a['top'] = max(anc['top'] - 4, 0)
    a['sparkles'] = [[2, 2], [29, 1], [1, 13], [30, 11], [1, 24], [30, 26]]
    return [''.join(r) for r in grid], a


def main():
  out = {}
  for t, fn in BUILDERS.items():
      out[t] = {}
      for k, form in enumerate(FORMS):
          rows, anc = fn(k)
          out[t][form] = {'rows': rows, 'anchors': anc}
      rows, anc = legend(out[t]['swole']['rows'], out[t]['swole']['anchors'])
      out[t]['legend'] = {'rows': rows, 'anchors': anc}
  json.dump(out, open('new.json', 'w'), indent=0)
  print('ok')


if __name__ == "__main__":
    main()
