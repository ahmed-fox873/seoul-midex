import json, os
os.chdir('/workspace/seoul-src/source')
src = json.load(open('src/data/basins-eg.json'))

def dp(points, tol):
    if len(points) < 3:
        return points
    keep = [False] * len(points)
    keep[0] = keep[-1] = True
    stack = [(0, len(points) - 1)]
    while stack:
        a, b = stack.pop()
        if b <= a + 1:
            continue
        ax, ay = points[a]; bx, by = points[b]
        dx, dy = bx - ax, by - ay
        norm = (dx * dx + dy * dy) ** 0.5
        if norm == 0:
            continue
        best, idx = -1, -1
        for i in range(a + 1, b):
            px, py = points[i]
            d = abs(dy * (px - ax) - dx * (py - ay)) / norm
            if d > best:
                best, idx = d, i
        if best > tol:
            keep[idx] = True
            stack.append((a, idx)); stack.append((idx, b))
    return [p for p, k in zip(points, keep) if k]

TOL = 0.008
out = []
before = after = 0
for b in src['basins']:
    rings = []
    for r in b['rings']:
        before += len(r)
        closed = len(r) > 1 and r[0] == r[-1]
        body = r[:-1] if closed else r
        # rotate so the split point is a real corner, not the duplicate endpoint
        s = dp(body, TOL)
        if closed:
            s = s + [s[0]]
        if len(s) < 4:
            s = r
        after += len(s)
        rings.append([[round(x, 3), round(y, 3)] for x, y in s])
    out.append({'id': b['id'], 'area': round(b['area_km2'], 1), 'rings': rings})
json.dump({'tol': TOL, 'count': len(out), 'basins': out}, open('src/data/basins-map.json', 'w'), separators=(',', ':'))
print('tol', TOL, 'vertices', before, '->', after, 'size', os.path.getsize('src/data/basins-map.json'))
