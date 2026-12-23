import json, math, shapefile
egy = json.load(open('/tmp/egy.json'))[0]['geojson']
polys = [egy['coordinates'][0]] if egy['type'] == 'Polygon' else [p[0] for p in egy['coordinates']]
def inside(x, y, ring):
    r = False; j = len(ring) - 1
    for i in range(len(ring)):
        xi, yi = ring[i][0], ring[i][1]; xj, yj = ring[j][0], ring[j][1]
        if (yi > y) != (yj > y) and x < (xj - xi) * (y - yi) / (yj - yi) + xi: r = not r
        j = i
    return r
def dp(pts, tol):
    if len(pts) < 3: return pts
    keep = [False] * len(pts); keep[0] = keep[-1] = True; stack = [(0, len(pts) - 1)]
    while stack:
        a, b = stack.pop()
        if b <= a + 1: continue
        ax, ay = pts[a]; bx, by = pts[b]; dx, dy = bx - ax, by - ay
        norm = math.hypot(dx, dy) or 1e-12
        best = -1; bi = -1
        for i in range(a + 1, b):
            px, py = pts[i]
            d = abs(dy * (px - ax) - dx * (py - ay)) / norm
            if d > best: best = d; bi = i
        if best > tol and bi > 0:
            keep[bi] = True; stack.append((a, bi)); stack.append((bi, b))
    return [p for p, k in zip(pts, keep) if k]
sf = shapefile.Reader('/tmp/af7/hybas_af_lev07_v1c.shp')
f = [x[0] for x in sf.fields[1:]]
iA, iE, iI, iD, iO = f.index('SUB_AREA'), f.index('ENDO'), f.index('HYBAS_ID'), f.index('DIST_SINK'), f.index('ORDER')
TOL = 0.002
basins = []
verts = 0
for sr in sf.iterShapeRecords():
    pts = sr.shape.points
    if not pts: continue
    cx = sum(p[0] for p in pts) / len(pts); cy = sum(p[1] for p in pts) / len(pts)
    if not inside(cx, cy, polys[0]): continue
    parts = list(sr.shape.parts) + [len(pts)]
    rings = []
    for i in range(len(parts) - 1):
        r = pts[parts[i]:parts[i + 1]]
        if len(r) < 4: continue
        core = r[:-1]
        s = dp(core, TOL)
        if len(s) < 3: continue
        s = s + [s[0]]
        rings.append([[round(x, 3), round(y, 3)] for x, y in s])
        verts += len(s)
    if not rings: continue
    basins.append({
        'id': int(sr.record[iI]),
        'area_km2': round(sr.record[iA], 1),
        'endorheic': sr.record[iE] == 1,
        'order': sr.record[iO],
        'dist_sink_km': round(sr.record[iD], 1) if sr.record[iD] is not None else None,
        'rings': rings,
    })
basins.sort(key=lambda b: -b['area_km2'])
print(json.dumps({
    'source': 'HydroBASINS v1.c level 7 (Africa set), simplified Douglas-Peucker 0.002 deg',
    'retrieved': '2026-12-23',
    'selection': 'basins whose centroid falls inside Egypt (Nominatim boundary)',
    'count': len(basins), 'vertices': verts, 'basins': basins,
}, separators=(',', ':')))
