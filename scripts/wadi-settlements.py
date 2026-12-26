import json
from collections import defaultdict, Counter
import shapefile

pp = json.load(open('/tmp/egy_pp/populated_places.geojson'))['features']
sf = shapefile.Reader('/tmp/hyb/af7/hybas_af_lev07_v1c')
fields = [f[0] for f in sf.fields[1:]]
idx = {n: i for i, n in enumerate(fields)}
basins = {}
for sr in sf.iterShapeRecords():
    r = sr.record
    hid = int(r[idx['HYBAS_ID']])
    basins[hid] = {
        'id': hid,
        'next': int(r[idx['NEXT_DOWN']] or 0),
        'area': float(r[idx['SUB_AREA']] or 0),
        'up': float(r[idx['UP_AREA']] or 0),
        'order': int(r[idx['ORDER']] or 0),
        'bbox': tuple(sr.shape.bbox),
        'parts': list(sr.shape.parts) + [len(sr.shape.points)],
        'points': sr.shape.points,
    }
print('level-7 basins in the Africa set', len(basins))

def in_ring(x, y, pts, start, end):
    inside = False
    j = end - 1
    for i in range(start, end):
        xi, yi = pts[i]; xj, yj = pts[j]
        if (yi > y) != (yj > y) and x < (xj - xi) * (y - yi) / (yj - yi + 1e-18) + xi:
            inside = not inside
        j = i
    return inside

def basin_of(lon, lat):
    for b in basins.values():
        x0, y0, x1, y1 = b['bbox']
        if not (x0 <= lon <= x1 and y0 <= lat <= y1):
            continue
        pts = b['points']; parts = b['parts']; hit = False
        for k in range(len(parts) - 1):
            if in_ring(lon, lat, pts, parts[k], parts[k + 1]):
                hit = not hit
        if hit:
            return b
    return None

EG = (24.6, 21.9, 37.2, 31.9)
rows = []
for f in pp:
    c = f['geometry']['coordinates']
    while isinstance(c[0], (list, tuple)):
        c = c[0]
    lon, lat = c[0], c[1]
    if not (EG[0] <= lon <= EG[2] and EG[1] <= lat <= EG[3]):
        continue
    b = basin_of(lon, lat)
    if not b:
        continue
    p = f['properties']
    rows.append({'name': p.get('name') or '', 'kind': p.get('place') or '?', 'pop': p.get('population'),
                 'lon': lon, 'lat': lat, 'basin': b['id'], 'local': b['area'], 'up': b['up'], 'order': b['order']})
print('settlements placed in a level-7 basin', len(rows))

by_basin = Counter(r['basin'] for r in rows)
print('distinct basins holding settlements', len(by_basin))
ups = sorted({r['up'] for r in rows})
def q(v, p):
    return v[min(len(v) - 1, int(p * (len(v) - 1)))]
print('basin upstream area (km2) at settlements: max %.0f p99 %.0f p95 %.0f p90 %.0f p75 %.0f median %.0f' % (ups[-1], q(ups, .99), q(ups, .95), q(ups, .90), q(ups, .75), q(ups, .5)))
for lo, hi in ((0, 50), (50, 200), (200, 1000), (1000, 3000), (3000, 10000), (10000, 50000), (50000, 1e9)):
    n = sum(1 for r in rows if lo <= r['up'] < hi)
    print('  upstream %7d–%-9d km2 : %5d settlements' % (lo, hi, n))

# A wadi settlement: the catchment immediately above it is small and steep, not the Nile.
WADI = [r for r in rows if 50 <= r['up'] <= 3000 and r['kind'] in ('city', 'town', 'village', 'hamlet')]
print('wadi-scale settlements (50–3000 km2 upstream, city/town/village/hamlet):', len(WADI))
print('  of them cities', sum(1 for r in WADI if r['kind'] == 'city'), 'towns', sum(1 for r in WADI if r['kind'] == 'town'),
      'villages', sum(1 for r in WADI if r['kind'] == 'village'))
big = sorted(WADI, key=lambda r: -r['up'])[:20]
print('--- the 20 largest wadi catchments with a settlement')
for r in big:
    print('%8.0f km2  %-26s %-8s %.2f,%.2f' % (r['up'], r['name'][:26], r['kind'], r['lon'], r['lat']))
json.dump(rows, open('/tmp/wadi7.json', 'w'))
print('written /tmp/wadi7.json')
