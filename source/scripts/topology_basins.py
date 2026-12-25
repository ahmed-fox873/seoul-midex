# Rebuild the drawn basin geometry so that neighbouring basins share their boundary exactly.
#
# The first version simplified every ring on its own (Douglas-Peucker per polygon). Two neighbours
# simplified apart keep different vertices along the edge they share, so the edge they used to share
# separates by up to twice the tolerance: that is the "gap between two basins" seen at zoom 8.
#
# This snaps every vertex to a 0.0005 deg grid (~55 m), builds the boundary as a graph, splits it
# into chains between junctions (points where more than two edges meet), simplifies each chain ONCE
# and gives the identical simplified chain back to every basin that uses it. Two neighbours therefore
# carry byte-identical coordinates along their shared edge, at every zoom.
import json, collections, os

G = 0.0005
TOL = float(os.environ.get('TOL', '0.02'))
SRC = 'src/data/basins-eg.json'
OUT = 'src/data/basins-map.json'

def snap(x):
    return round(x / G)

src = json.load(open(SRC))['basins']
ringseqs = []
for b in src:
    rs = []
    for ring in b['rings']:
        seq = []
        for x, y in ring:
            n = (snap(x), snap(y))
            if not seq or seq[-1] != n:
                seq.append(n)
        if len(seq) > 1 and seq[0] == seq[-1]:
            seq.pop()
        if len(seq) >= 3:
            rs.append(seq)
    ringseqs.append(rs)

# Degree counts DISTINCT neighbours, not ring membership: a node in the middle of a boundary that two
# basins share has the same two neighbours in both rings, so it is still an ordinary point on a chain.
nbr = collections.defaultdict(set)
for rs in ringseqs:
    for seq in rs:
        n = len(seq)
        for i in range(n):
            a, b = seq[i], seq[(i + 1) % n]
            nbr[a].add(b); nbr[b].add(a)
deg = {k: len(v) for k, v in nbr.items()}

def dp(pts, tol):
    if len(pts) < 3:
        return list(pts)
    keep = [False] * len(pts)
    keep[0] = keep[-1] = True
    stack = [(0, len(pts) - 1)]
    while stack:
        a, b = stack.pop()
        if b <= a + 1:
            continue
        ax, ay = pts[a]; bx, by = pts[b]
        dx, dy = bx - ax, by - ay
        norm = (dx * dx + dy * dy) ** 0.5
        if norm == 0:
            continue
        best, idx = -1, -1
        for i in range(a + 1, b):
            px, py = pts[i]
            d = abs(dy * (px - ax) - dx * (py - ay)) / norm
            if d > best:
                best, idx = d, i
        if best > tol:
            keep[idx] = True
            stack.append((a, idx)); stack.append((idx, b))
    return [p for p, k in zip(pts, keep) if k]

cache = {}
def simplify(chain):
    """chain: node list with both ends fixed. Same chain from either direction -> same result."""
    rev = list(reversed(chain))
    flip = tuple(rev) < tuple(chain)
    key = tuple(rev) if flip else tuple(chain)
    got = cache.get(key)
    if got is None:
        pts = [(x * G, y * G) for x, y in key]
        got = dp(pts, TOL)
        cache[key] = got
    return list(reversed(got)) if flip else got

out = []
tot_in = tot_out = 0
for b, rs in zip(src, ringseqs):
    rings = []
    for seq in rs:
        n = len(seq)
        js = [i for i in range(n) if deg.get(seq[i], 0) != 2]
        chains = []
        if not js:
            chains.append(seq + [seq[0]])
        else:
            for k in range(len(js)):
                i = js[k]; j = js[(k + 1) % len(js)]
                ch = [seq[i]]
                idx = (i + 1) % n
                while True:
                    ch.append(seq[idx])
                    if idx == j:
                        break
                    idx = (idx + 1) % n
                chains.append(ch)
        pts = []
        for ch in chains:
            simp = simplify(ch)
            for p in (simp if not pts else simp[1:]):
                pts.append(p)
        if len(pts) > 1 and pts[0] == pts[-1]:
            pts.pop()
        tot_in += sum(len(x) for x in rs)
        tot_out += len(pts)
        if len(pts) >= 3:
            rings.append([[round(x, 5), round(y, 5)] for x, y in pts])
    out.append({'id': b['id'], 'area': b['area_km2'], 'rings': rings})

json.dump({'basins': out}, open(OUT, 'w'), separators=(',', ':'))
print('points', tot_in, '->', tot_out, '| chains', len(cache), '| size', os.path.getsize(OUT), 'bytes')
