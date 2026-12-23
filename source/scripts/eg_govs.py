import json, math
d = json.load(open('/tmp/govgeo.json'))
def key(p): return (round(p[0], 6), round(p[1], 6))
def stitch(segs):
    segs = [s[:] for s in segs if len(s) >= 2]
    rings = []
    while segs:
        cur = segs.pop(0)
        closed = key(cur[0]) == key(cur[-1])
        while not closed:
            for i, s in enumerate(segs):
                if key(s[0]) == key(cur[-1]): cur += s[1:]; segs.pop(i); break
                if key(s[-1]) == key(cur[-1]): cur += list(reversed(s))[1:]; segs.pop(i); break
            else:
                break
            closed = key(cur[0]) == key(cur[-1])
        if len(cur) >= 4:
            rings.append(cur)
    return rings
def dp(pts, tol):
    if len(pts) < 3: return pts
    keep = [False]*len(pts); keep[0] = keep[-1] = True; stack = [(0, len(pts)-1)]
    while stack:
        a, b = stack.pop()
        if b <= a+1: continue
        ax, ay = pts[a]; bx, by = pts[b]; dx, dy = bx-ax, by-ay
        norm = math.hypot(dx, dy) or 1e-12
        best, bi = -1, -1
        for i in range(a+1, b):
            px, py = pts[i]
            dd = abs(dy*(px-ax) - dx*(py-ay))/norm
            if dd > best: best, bi = dd, i
        if best > tol and bi > 0:
            keep[bi] = True; stack += [(a, bi), (bi, b)]
    return [p for p, k in zip(pts, keep) if k]
out = []
verts = 0
for el in d['elements']:
    t = el.get('tags', {})
    segs = [[(p['lon'], p['lat']) for p in m['geometry']] for m in el.get('members', []) if m['type'] == 'way' and m.get('role') != 'inner' and m.get('geometry')]
    rings = []
    for r in stitch(segs):
        core = r[:-1]
        s = dp(core, 0.002)
        if len(s) < 3: continue
        s = s + [s[0]]
        rings.append([[round(x, 3), round(y, 3)] for x, y in s])
        verts += len(s)
    if not rings: continue
    out.append({
        'id': el['id'],
        'name_ar': t.get('name:ar') or t.get('name'),
        'name_en': t.get('name:en') or t.get('name'),
        'rings': rings,
    })
out.sort(key=lambda g: g['name_en'] or '')
print(json.dumps({'source': 'OpenStreetMap administrative relations, admin_level 4 (Egypt), retrieved 2026-12-23, ODbL',
                  'simplified': 'Douglas-Peucker 0.002 deg', 'count': len(out), 'vertices': verts, 'govs': out}, ensure_ascii=False, separators=(',', ':')))
