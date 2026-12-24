import json, zipfile, math, os, re

Z = '/workspace/EG.zip'
places = []
with zipfile.ZipFile(Z) as z, z.open('EG.txt') as f:
    for line in f:
        p = line.decode('utf-8').rstrip('\n').split('\t')
        if len(p) < 19 or p[6] != 'P':
            continue
        alts = p[3].split(',')
        ar = next((a for a in alts if a and re.search(r'[\u0600-\u06FF]', a)), None)
        places.append({'n': p[1], 'a': ar or p[1], 'lat': float(p[4]), 'lon': float(p[5]),
                       'pop': int(p[14] or 0), 'code': p[7]})

def hav(a, b):
    R = 6371.0
    la1, lo1 = math.radians(a[0]), math.radians(a[1])
    la2, lo2 = math.radians(b[0]), math.radians(b[1])
    return 2 * R * math.asin(math.sqrt(math.sin((la2 - la1) / 2) ** 2 + math.cos(la1) * math.cos(la2) * math.sin((lo2 - lo1) / 2) ** 2))

def inside(ring, x, y):
    r = False; j = len(ring) - 1
    for i in range(len(ring)):
        xi, yi = ring[i]; xj, yj = ring[j]
        if (yi > y) != (yj > y) and x < (xj - xi) * (y - yi) / (yj - yi) + xi:
            r = not r
        j = i
    return r

# A basin is named after the settlement that best represents it, not simply the closest one:
# a 60-person hamlet next door is not a better label than the town 12 km up the wadi.
score = lambda d, pop: d - 7.0 * math.log10(1 + pop)

os.chdir('/workspace/seoul-src/source')
src = json.load(open('src/data/basins-eg.json'))
centres = {c['id']: c for c in json.load(open('src/data/basin-centres.json'))}

cand = []
for b in src['basins']:
    c = centres[b['id']]
    rings = b['rings']
    best = None
    for pl in places:
        if not any(inside(r, pl['lon'], pl['lat']) for r in rings):
            continue
        d = hav((c['lat'], c['lon']), (pl['lat'], pl['lon']))
        s = score(d, pl['pop'])
        if best is None or s < best[0]:
            best = (s, d, pl, 'inside')
    if best is None:
        for pl in places:
            d = hav((c['lat'], c['lon']), (pl['lat'], pl['lon']))
            if d > 35:
                continue
            s = score(d, pl['pop']) + 3.0   # a name from outside the basin has to be better to win
            if best is None or s < best[0]:
                best = (s, d, pl, 'near')
    if best:
        cand.append({'id': b['id'], 'area': b['area_km2'], 'name': best[2]['n'], 'ar': best[2]['a'],
                     'dist_km': round(best[1], 1), 'via': best[3], 'pop': best[2]['pop']})

# One name, one basin: where several basins picked the same settlement, the closest keeps it and
# the others go unnamed rather than repeating a label that belongs to one place.
by_name = {}
for c in sorted(cand, key=lambda x: x['dist_km']):
    by_name.setdefault(c['name'], []).append(c)
out = []
for name, group in by_name.items():
    keep = group[0]
    out.append({'id': keep['id'], 'name': keep['name'], 'ar': keep['ar'], 'dist_km': keep['dist_km'], 'via': keep['via']})
out.sort(key=lambda x: x['id'])
json.dump(out, open('src/data/basin-names.json', 'w'), ensure_ascii=False, separators=(',', ':'))
print('named', len(out), 'of', len(src['basins']), '| inside', sum(1 for x in out if x['via'] == 'inside'), '| size', os.path.getsize('src/data/basin-names.json'))
print(out[:6])
