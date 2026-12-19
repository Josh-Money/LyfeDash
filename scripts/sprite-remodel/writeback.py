# Writes final.json (from hybrid.py) into the SPRITES table of src/gainlings/sprites.ts.
# The current scrawny art is kept as an extra 'preload' form, used only by the boot screen.
# usage: python writeback.py <final.json> <sprites.ts>
import json, re, sys

final = json.load(open(sys.argv[1]))
src_path = sys.argv[2]
src = open(src_path, encoding='utf8').read()
a, b = src.index('const SPRITES'), src.index('const ICONS')
old = src[a:b]

# the current scrawny rows and anchors, straight from the file, for the preloader
cur = {}
for t, body in re.findall(r"^    (\w+): \{\n(.*?)^    \},?\n", old, re.M | re.S):
    m = re.search(r"^      scrawny: \{\n(.*?)^      \},?\n", body, re.M | re.S)
    cur[t] = m.group(1)


def js(v):
    if isinstance(v, bool):
        return 'true' if v else 'false'
    if isinstance(v, (int, float)):
        assert float(v).is_integer(), v
        return str(int(v))
    if isinstance(v, list):
        return '[' + ', '.join(js(x) for x in v) + ']'
    raise TypeError(v)


def sprite(name, s):
    a = ', '.join(f'{k}: {js(v)}' for k, v in s['anchors'].items())
    rows = ',\n'.join(f"'{r}'" for r in s['rows'])
    assert len(s['rows']) == 32 and all(len(r) == 32 for r in s['rows'])
    return f"      {name}: {{\n        anchors: {{{a}}},\n        rows: [\n{rows}\n        ]\n      }},\n"


out = ['const SPRITES: Record<string, Record<string, Sprite>> = {\n']
for t in ['arms', 'chest', 'back', 'shoulders', 'legs', 'core']:
    out.append(f'    {t}: {{\n')
    for f in ['scrawny', 'toned', 'buff', 'swole', 'legend']:
        out.append(sprite(f, final[t][f]))
    out.append('      // the original scrawny art, kept for the boot screen only (not a growth form)\n')
    out.append('      preload: {\n' + cur[t] + '      },\n')
    out.append('    },\n')
out.append('  };\n\n')
open(src_path, 'w', encoding='utf8').write(src[:a] + ''.join(out) + src[b:])
print('wrote', src_path)
