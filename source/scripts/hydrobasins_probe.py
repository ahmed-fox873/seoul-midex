"""Probe HydroBASINS for the catchments that end at a city.

Run: python3 scripts/hydrobasins_probe.py <hybas_af_levNN_v1c.shp>

Why it exists: a polygon that contains a city is not automatically the wadi that drains
into that city. This prints, for a list of towns, the containing sub-basin and its
attributes so the match can be judged rather than assumed.

Memory: iterate shapes, never list() them. Loading the level-10 Africa layer whole is
OOM-killed on a 2 GB box; streaming it takes about 2 seconds.
"""
import sys, shapefile

CITIES = {
    'Ras Gharib': (28.3597, 33.0787), 'Hurghada': (27.258, 33.812),
    'Quseir': (26.104, 34.281), 'Safaga': (26.749, 33.936),
    'Suez': (29.966, 32.549), 'Alexandria': (31.200, 29.918),
    'Marsa Matruh': (31.354, 27.237), 'Qena': (26.155, 32.716),
    'Aswan': (24.089, 32.899),
}

def inside(pt, pts):
    x, y = pt; c = False; n = len(pts)
    for i in range(n):
        x1, y1 = pts[i]; x2, y2 = pts[(i + 1) % n]
        if ((y1 > y) != (y2 > y)) and (x < (x2 - x1) * (y - y1) / (y2 - y1) + x1):
            c = not c
    return c

def main(path):
    sf = shapefile.Reader(path)
    f = [x[0] for x in sf.fields[1:]]; ix = {k: i for i, k in enumerate(f)}
    hits, n = {}, 0
    for i, sh in enumerate(sf.iterShapes()):
        n += 1
        x0, y0, x1, y1 = sh.bbox
        cand = [c for c, (la, lo) in CITIES.items()
                if c not in hits and x0 <= lo <= x1 and y0 <= la <= y1]
        if not cand:
            continue
        rec = None
        for c in cand:
            la, lo = CITIES[c]
            if inside((lo, la), sh.points):
                rec = rec or sf.record(i)
                hits[c] = tuple(rec[ix[k]] for k in
                                ('HYBAS_ID', 'SUB_AREA', 'UP_AREA', 'ORDER', 'COAST', 'ENDO'))
    print('polygons scanned:', n)
    print(f"{'city':13}{'id':>12}{'SUB_AREA':>10}{'UP_AREA':>12}{'ORDER':>7}{'COAST':>7}{'ENDO':>6}")
    for name in CITIES:
        h = hits.get(name)
        print(f"{name:13}" + (f"{h[0]:>12}{h[1]:10.1f}{h[2]:12.1f}{h[3]:7}{h[4]:7}{h[5]:6}" if h else "  none"))

if __name__ == '__main__':
    main(sys.argv[1])
