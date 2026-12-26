#!/usr/bin/env python3
"""Build one bundle per country: its provinces and its basins.

    python3 scripts/build-countries.py --out public/countries

Inputs (all free, all downloaded once):
  /tmp/ne/a0.geojson   Natural Earth 10m admin-0 countries (public domain), for the country list,
                       the Arabic names and the outlines.
  /tmp/ne/a1.geojson   Natural Earth 10m admin-1 provinces (public domain). Every province carries
                       name_ar, so a country page is Arabic-first like the rest of the site.
  /tmp/hyb/<set>6/     HydroBASINS v1.c level 6 shapefiles, one directory per continent set
                       (af ar as au eu gr na sa).

What it writes, and why in this shape:
  countries/index.json          every country with data: code, Arabic and English name, bbox, counts.
                                Fetched only when the visitor opens the country list, so a visitor
                                who stays on Egypt pays nothing for it.
  countries/<cc>/units.json     the provinces: name, label point, simplified outline.
  countries/<cc>/basins.json    the HydroBASINS level-6 polygons whose centre falls in the country.
                                Same schema as Egypt's basins-map.json, so one loader reads both.

Egypt is not rebuilt here. Its governorates come from OpenStreetMap relations with Egyptian names and
its basins from level 7 plus a Sinai delineation (see eg_govs.py, eg_basins.py); regenerating them from
coarser sources would be a regression. This script skips EG and says so.

Simplification: Douglas-Peucker, 0.008 deg for provinces and 0.01 deg for basins, coordinates rounded
to 3 decimals (about 110 m). Small enough to fetch on a phone, coarse enough that a country is not a
megabyte.
"""
import json, math, os, sys, glob

OUT = None
TOL_UNITS = 0.008
TOL_BASINS = 0.015
BASIN_CAP = 160 * 1024   # bytes per country; see cap_basins()
UNIT_CAP = 60 * 1024     # bytes per country's province layer; outlines coarsen until it fits
BASIN_DEC = 2            # basins are rounded to 0.01 deg (about 1.1 km): a country is not a megabyte
SKIP = {'EG'}          # rebuilt by its own pipeline; see the docstring
# The site shows Palestine and never the other name (his standing instruction, 20 Dec 2026). The
# country is therefore absent from the list, the index and every label this script writes.
NEVER = {'IL'}


def dp(pts, tol):
    if len(pts) < 3:
        return pts
    keep = [False] * len(pts)
    keep[0] = keep[-1] = True
    stack = [(0, len(pts) - 1)]
    while stack:
        a, b = stack.pop()
        if b <= a + 1:
            continue
        ax, ay = pts[a]
        bx, by = pts[b]
        dx, dy = bx - ax, by - ay
        norm = math.hypot(dx, dy) or 1e-12
        best, bi = -1, -1
        for i in range(a + 1, b):
            px, py = pts[i]
            d = abs(dy * (px - ax) - dx * (py - ay)) / norm
            if d > best:
                best, bi = d, i
        if best > tol and bi > 0:
            keep[bi] = True
            stack += [(a, bi), (bi, b)]
    return [p for p, k in zip(pts, keep) if k]


def rings_of(geom, tol, dec=3):
    """Every outer ring of a Polygon/MultiPolygon, simplified and rounded."""
    if not geom:
        return []
    t = geom['type']
    polys = [geom['coordinates']] if t == 'Polygon' else geom['coordinates'] if t == 'MultiPolygon' else []
    out = []
    for poly in polys:
        if not poly:
            continue
        ring = poly[0]                     # outer ring; holes are dropped (enclaves are rare)
        if len(ring) < 4:
            continue
        core = ring[:-1] if ring[0] == ring[-1] else ring
        s = dp([(p[0], p[1]) for p in core], tol)
        if len(s) < 3:
            continue
        s = s + [s[0]]
        out.append([[round(x, dec), round(y, dec)] for x, y in s])
    return out


def bbox_of(rings):
    xs = [p[0] for r in rings for p in r]
    ys = [p[1] for r in rings for p in r]
    if not xs:
        return None
    return [min(xs), min(ys), max(xs), max(ys)]


def inside(x, y, rings):
    """Ray casting over a list of outer rings."""
    hit = False
    for ring in rings:
        j = len(ring) - 1
        for i in range(len(ring)):
            xi, yi = ring[i][0], ring[i][1]
            xj, yj = ring[j][0], ring[j][1]
            if (yi > y) != (yj > y) and x < (xj - xi) * (y - yi) / (yj - yi) + xi:
                hit = not hit
            j = i
    return hit


def cap_basins(basins, cap):
    """Keep a country's basin layer under `cap` bytes, dropping the smallest basins first.

    A national-scale map cannot carry a megabyte of outlines for a visitor on half a kilobyte a
    second. Basins are already sorted by area, so the cut keeps the basins that carry the water and
    drops the fragments. The file records how many were dropped, so the page can say it.
    """
    if len(json.dumps(basins, ensure_ascii=False, separators=(',', ':')).encode()) <= cap:
        return basins, 0
    keep = []
    for b in basins:
        if len(json.dumps(keep + [b], ensure_ascii=False, separators=(',', ':')).encode()) > cap:
            break
        keep.append(b)
    return keep, len(basins) - len(keep)


def main():
    global OUT
    args = sys.argv[1:]
    OUT = args[args.index('--out') + 1] if '--out' in args else 'public/countries'
    os.makedirs(OUT, exist_ok=True)

    a0 = json.load(open('/tmp/ne/a0.geojson'))['features']
    a1 = json.load(open('/tmp/ne/a1.geojson'))['features']

    # --- countries: code, names, outline -------------------------------------------------------
    countries = {}
    for f in a0:
        p = f['properties']
        cc = (p.get('ISO_A2') or '').upper()
        if len(cc) != 2 or cc in ('-9',) or cc in SKIP or cc in NEVER:
            continue
        rings = rings_of(f['geometry'], 0.01)
        bb = bbox_of(rings)
        if not bb:
            continue
        countries[cc] = {
            'cc': cc,
            'ar': p.get('NAME_AR') or p.get('NAME') or cc,
            'en': p.get('NAME_EN') or p.get('NAME') or cc,
            'bbox': bb,
            'rings': rings,
            'units': [],
            'basins': [],
        }
    print(f'countries: {len(countries)}')

    # --- provinces -----------------------------------------------------------------------------
    # Natural Earth groups provinces by adm0_a3; ISO_A2 comes from the country record.
    by_a3 = {}
    for f in a0:
        p = f['properties']
        if p.get('ADM0_A3'):
            by_a3[p['ADM0_A3']] = (p.get('ISO_A2') or '').upper()

    for f in a1:
        p = f['properties']
        cc = by_a3.get(p.get('adm0_a3') or '')
        if not cc or cc not in countries:
            continue
        rings = rings_of(f['geometry'], TOL_UNITS)
        bb = bbox_of(rings)
        if not bb:
            continue
        countries[cc]['units'].append({
            'id': p.get('iso_3166_2') or p.get('adm1_code') or p.get('gn_id'),
            'ar': p.get('name_ar') or p.get('name_local') or p.get('name'),
            'en': p.get('name_en') or p.get('name'),
            # label point: the centre of the province's own box, which is inside it for all but the
            # most crescent-shaped provinces and needs no area arithmetic
            'lat': round((bb[1] + bb[3]) / 2, 3),
            'lon': round((bb[0] + bb[2]) / 2, 3),
            'rings': rings,
            '_geom': f['geometry'],
        })

    # --- basins --------------------------------------------------------------------------------
    # A basin belongs to the country its centre falls in. One basin can therefore appear in two
    # countries' bundles, which is right: each country's map shows the basins that feed it.
    sets = sorted(glob.glob('/tmp/hyb/*6/hybas_*_lev06_v1c.shp'))
    print(f'basin sets: {[s.split("/")[-2] for s in sets]}')
    import shapefile
    seen = 0
    for path in sets:
        sf = shapefile.Reader(path)
        fields = [x[0] for x in sf.fields[1:]]
        iA, iI = fields.index('SUB_AREA'), fields.index('HYBAS_ID')
        for sr in sf.iterShapeRecords():
            pts = sr.shape.points
            if not pts:
                continue
            cx = sum(p[0] for p in pts) / len(pts)
            cy = sum(p[1] for p in pts) / len(pts)
            owner = None
            for cc, c in countries.items():
                bb = c['bbox']
                if bb[0] - 0.2 <= cx <= bb[2] + 0.2 and bb[1] - 0.2 <= cy <= bb[3] + 0.2:
                    if inside(cx, cy, c['rings']):
                        owner = cc
                        break
            if not owner:
                continue
            parts = list(sr.shape.parts) + [len(pts)]
            rings = []
            for i in range(len(parts) - 1):
                r = pts[parts[i]:parts[i + 1]]
                if len(r) < 4:
                    continue
                core = r[:-1]
                s = dp(core, TOL_BASINS)
                if len(s) < 3:
                    continue
                s = s + [s[0]]
                rings.append([[round(x, BASIN_DEC), round(y, BASIN_DEC)] for x, y in s])
            if not rings:
                continue
            rec = sr.record
            countries[owner]['basins'].append({
                'id': int(rec[iI]),
                'area': round(float(rec[iA]), 1),
                'rings': rings,
            })
            seen += 1
    print(f'basins placed: {seen}')

    # --- write ---------------------------------------------------------------------------------
    index = []
    total_units = total_basins = 0
    for cc, c in sorted(countries.items()):
        if not c['units'] and not c['basins']:
            continue
        d = os.path.join(OUT, cc.lower())
        os.makedirs(d, exist_ok=True)
        units = sorted(c['units'], key=lambda u: (u['ar'] or ''))
        # A province layer that costs more than a minute of a slow connection is coarsened, not cut:
        # every province stays, its outline loses detail. Russia and Canada are the cases that need it.
        # The raw geometry is set aside first: measuring it would make every country look too heavy.
        geoms = [u.pop('_geom') for u in units]
        tol = TOL_UNITS
        while len(json.dumps(units, ensure_ascii=False, separators=(',', ':')).encode()) > UNIT_CAP and tol < 0.5:
            tol *= 2
            for u, g in zip(units, geoms):
                u['rings'] = rings_of(g, tol)
        basins, dropped = cap_basins(sorted(c['basins'], key=lambda b: -b['area']), BASIN_CAP)
        json.dump({'source': 'Natural Earth 10m admin-1 (public domain)',
                   'simplified': f'Douglas-Peucker {round(tol, 4)} deg',
                   'count': len(units), 'units': units},
                  open(os.path.join(d, 'units.json'), 'w'), ensure_ascii=False, separators=(',', ':'))
        json.dump({'source': 'HydroBASINS v1.c level 6',
                   'selection': 'basins whose centre falls inside the country outline',
                   'simplified': f'Douglas-Peucker {TOL_BASINS} deg',
                   'count': len(basins), 'dropped': dropped, 'basins': basins},
                  open(os.path.join(d, 'basins.json'), 'w'), ensure_ascii=False, separators=(',', ':'))
        index.append({'cc': cc.lower(), 'ar': c['ar'], 'en': c['en'],
                      'bbox': [round(v, 2) for v in c['bbox']],
                      'units': len(units), 'basins': len(basins), 'dropped': dropped})
        total_units += len(units)
        total_basins += len(basins)

    json.dump({'source': 'Natural Earth 10m admin-0/admin-1 (public domain) and HydroBASINS v1.c level 6',
               'count': len(index), 'countries': index},
              open(os.path.join(OUT, 'index.json'), 'w'), ensure_ascii=False, separators=(',', ':'))
    print(f'wrote {len(index)} countries, {total_units} provinces, {total_basins} basins')
    size = sum(os.path.getsize(os.path.join(r, f)) for r, _, fs in os.walk(OUT) for f in fs)
    print(f'total on disk: {size/1024/1024:.1f} MB, index {os.path.getsize(os.path.join(OUT, "index.json"))/1024:.1f} kB')


def egypt(out):
    """Egypt's bundle, from its own pipeline, in the same shape as every other country's.

    The governorates are OpenStreetMap admin_level 4 relations with Egyptian names (eg_govs.py), the
    basins are HydroBASINS level 7 plus a Sinai delineation (eg_basins.py). Rebuilding them from the
    coarser global sources would be a regression, so they are converted here instead: one schema for
    every country, and the default country's data is still the best data the site has.
    """
    os.makedirs(os.path.join(out, 'eg'), exist_ok=True)
    src = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
    govs = json.load(open(os.path.join(src, 'src/data/govs-eg.json')))
    pts = {p['id']: p for p in json.load(open(os.path.join(src, 'src/data/govs-points.json')))}
    units = []
    for g in govs['govs']:
        pt = pts.get(g['id'], {})
        units.append({'id': g['id'], 'ar': g['name_ar'], 'en': g['name_en'],
                      'lat': pt.get('lat'), 'lon': pt.get('lon'), 'rings': g['rings']})
    units.sort(key=lambda u: u['ar'] or '')
    json.dump({'source': govs['source'], 'simplified': govs['simplified'], 'count': len(units), 'units': units},
              open(os.path.join(out, 'eg', 'units.json'), 'w'), ensure_ascii=False, separators=(',', ':'))

    bm = json.load(open(os.path.join(src, 'src/data/basins-map.json')))
    basins = sorted(bm['basins'], key=lambda b: -b['area'])
    json.dump({'source': bm.get('source'), 'selection': bm.get('selection'),
               'simplified': 'as in src/data/basins-map.json', 'count': len(basins), 'dropped': 0,
               'basins': basins},
              open(os.path.join(out, 'eg', 'basins.json'), 'w'), ensure_ascii=False, separators=(',', ':'))

    bb = bbox_of([r for u in units for r in u['rings']])
    return {'cc': 'eg', 'ar': 'مصر', 'en': 'Egypt', 'bbox': [round(v, 2) for v in bb],
            'units': len(units), 'basins': len(basins), 'dropped': 0, 'default': True}


if __name__ == '__main__':
    if '--egypt' in sys.argv:
        out = sys.argv[sys.argv.index('--out') + 1] if '--out' in sys.argv else 'public/countries'
        eg = egypt(out)
        path = os.path.join(out, 'index.json')
        d = json.load(open(path))
        d['countries'] = [c for c in d['countries'] if c['cc'] != 'eg'] + [eg]
        d['countries'].sort(key=lambda c: c['cc'])
        d['count'] = len(d['countries'])
        json.dump(d, open(path, 'w'), ensure_ascii=False, separators=(',', ':'))
        print(f'egypt bundle: {eg["units"]} units, {eg["basins"]} basins, bbox {eg["bbox"]}')
        sys.exit(0)
    main()
