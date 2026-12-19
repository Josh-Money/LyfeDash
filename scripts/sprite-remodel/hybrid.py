# Mix: new scrawny + toned, current buff, current swole body with the new poses, legend from that swole.
import json, re
from gen import Fig, path, disc, poly, mir, legend, G

new = json.load(open('new.json'))
cur = json.load(open('cur.json'))


def anc(s):  # current anchors are JS object text
    s = re.sub(r'(\w+):', r'"\1":', s)
    return json.loads(s)


def grid(rows):
    return [list(r) for r in rows]


def erase(g, pred):
    for y in range(G):
        for x in range(G):
            if pred(x, y):
                g[y][x] = '.'


def tidy(g):
    """Re-outline after erasing: drop orphan outline, close open edges."""
    solid = lambda x, y: 0 <= x < G and 0 <= y < G and g[y][x] not in '.o'
    N = ((1, 0), (-1, 0), (0, 1), (0, -1))
    for y in range(G):
        for x in range(G):
            if g[y][x] == 'o' and not any(solid(x + dx, y + dy) for dx, dy in N + ((1, 1), (-1, -1), (1, -1), (-1, 1))):
                g[y][x] = '.'
    for y in range(G):
        for x in range(G):
            if g[y][x] == '.' and any(solid(x + dx, y + dy) for dx, dy in N):
                g[y][x] = 'o'


def overlay(g, parts, behind=False, dark=False):
    """Render parts with the generator's shading, then stamp them in front of (or behind) the base."""
    f = Fig()
    for m, r in parts:
        f.add(m, z=1, sep=True)
    rows, top = f.build()
    for y in range(G):
        for x in range(G):
            c = rows[y][x]
            if c == '.':
                continue
            if behind and g[y][x] != '.':
                continue
            g[y][x] = {'4': '1', '1': '2', '2': '3'}.get(c, c) if dark else c


def out(g):
    return [''.join(r) for r in g]


def swole(t):
    g = grid(cur[t]['swole']['rows'])
    a = anc(cur[t]['swole']['anchors'])
    if t == 'chest':  # most-muscular crunch: fists meet low in front
        erase(g, lambda x, y: y >= 21 and (x <= 6 or x >= 25))
        tidy(g)
        overlay(g, [(mir(path([(3, 18), (2.6, 23), (6.5, 25.6)], 1.7)), 0), (mir(disc(8.6, 25.2, 2.0)), 0)], dark=True)
        a['handL'], a['handR'] = [8, 25], [23, 25]
    elif t == 'back':  # lat spread: elbows wide, fists on the waist
        erase(g, lambda x, y: 15 <= y <= 26 and (x <= 4 or x >= 27))
        tidy(g)
        overlay(g, [(mir(path([(3, 13.5), (1.8, 18), (8.5, 21.5)], 1.7)), 0), (mir(disc(8.6, 21.6, 1.9)), 0)])
        a['handL'], a['handR'] = [8, 21], [23, 21]
    elif t == 'shoulders':  # fists on hips, elbows out
        erase(g, lambda x, y: 17 <= y <= 26 and (x <= 7 or x >= 24))
        tidy(g)
        overlay(g, [(mir(path([(3.5, 16.5), (2, 20.5), (7.5, 23)], 1.7)), 0), (mir(disc(8.2, 23, 1.9)), 0)], dark=True)
        a['handL'], a['handR'] = [8, 23], [23, 23]
    elif t == 'legs':  # wider stance (thighs still touch), tiny arms flexing
        src = [r[:] for r in g]
        for y in range(14, G):  # widen each thigh by repeating its middle column; the seam stays put
            r = src[y]
            g[y] = r[1:9] + [r[8]] + r[9:23] + [r[23]] + r[23:31]
        erase(g, lambda x, y: 10 <= y <= 13 and (x <= 7 or x >= 24))
        tidy(g)
        overlay(g, [(mir(path([(8.5, 11.5), (5.2, 11.5), (4.6, 8)], 1.1)), 0), (mir(disc(6.4, 10.3, 1.5, 1.2)), 0), (mir(disc(4.6, 7.4, 1.4)), 0)])
        a['handL'], a['handR'] = [4, 7], [27, 7]
    elif t == 'core':  # hands behind the head, elbows up
        erase(g, lambda x, y: 9 <= y <= 25 and (x <= 7 or x >= 24))
        tidy(g)
        overlay(g, [(mir(path([(7.5, 11.5), (3.2, 8.5), (4.2, 4), (9.5, 4.5)], 2.0)), 0)], behind=True, dark=True)
        a['handL'], a['handR'] = [9, 3], [22, 3]
        a['top'] = 3
    # arms (double biceps) and legs (wide thighs) already have their pose
    return out(g), a


def regalia(t, rows):
    """Copy the big crown and the gold chain from the current legend onto the new swole."""
    old, sw = cur[t]['legend']['rows'], cur[t]['swole']['rows']
    btop = next(y for y in range(G) if sw[y][14:18].strip('.'))  # head's top outline in the swole art
    g = grid(rows)
    for y in range(G):
        for x in range(8, 24):
            c = old[y][x]
            if y <= btop and c in 'gGyp' + ('o' if y < btop else ''):
                g[y][x] = c  # crown and its outline
            elif y > btop + 6 and c in 'gGy' and g[y][x] not in '.':
                g[y][x] = c  # chain and medallion, only on the body
    return out(g)


final = {}
for t in new:
    final[t] = {
        'scrawny': new[t]['scrawny'],
        'toned': new[t]['toned'],
        'buff': {'rows': cur[t]['buff']['rows'], 'anchors': anc(cur[t]['buff']['anchors'])},
    }
    rows, a = swole(t)
    final[t]['swole'] = {'rows': rows, 'anchors': a}
    lr, la = legend(regalia(t, rows), a, crown_on=False)
    la['top'] = next(y for y in range(G) if lr[y][14:18].strip('.aA'))
    final[t]['legend'] = {'rows': lr, 'anchors': la}
json.dump(final, open('final.json', 'w'), indent=0)
print('ok')
