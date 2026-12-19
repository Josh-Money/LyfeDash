import json, sys
from PIL import Image, ImageDraw
d = json.load(open(sys.argv[1])); out = sys.argv[2]; mood = sys.argv[3] if len(sys.argv) > 3 else 'happy'
S = 5; types = ['chest', 'back', 'shoulders', 'arms', 'legs', 'core']; forms = ['scrawny', 'toned', 'buff', 'swole', 'legend']
cell = 32 * S + 8
im = Image.new('RGB', (cell * 5 + 70, cell * 6 + 16), '#2a2740'); dr = ImageDraw.Draw(im)
for j, f in enumerate(forms): dr.text((70 + j * cell + 4, 2), f, fill='white')
for i, t in enumerate(types):
    dr.text((2, 16 + i * cell + 80), t, fill='white')
    for j, f in enumerate(forms):
        g = d[t][f][mood]; ox, oy = 70 + j * cell, 16 + i * cell
        dr.rectangle([ox, oy, ox + 32 * S - 1, oy + 32 * S - 1], fill='#3b3858')
        for y, r in enumerate(g):
            for x, c in enumerate(r):
                if not c: continue
                if c.startswith('rgba'):
                    p = [float(v) for v in c[5:-1].split(',')]; a = p[3]
                    c = tuple(int(p[k] * a + (59, 56, 88)[k] * (1 - a)) for k in range(3))
                dr.rectangle([ox + x * S, oy + y * S, ox + x * S + S - 1, oy + y * S + S - 1], fill=c)
im.save(out); print(out)
