"""Gauge record survey for a defensible rainfall calibration.

Question: is there a real record of gauge-versus-grid pairs for Egypt, or only the two points
we already have (Hurghada's 51 mm and Ras Gharib's flood)? This pulls every Egyptian station
that reports daily precipitation from NOAA GHCN-Daily and counts what a calibration could be
built on: gauge-days, rain days and heavy days per station.

Run: python3 scripts/calib_gauge.py  (writes /tmp/ghcn/*.csv.gz, prints a table)
"""
import gzip, os, subprocess, sys

INV = '/tmp/ghcnd-inventory.txt'
URL_INV = 'https://www.ncei.noaa.gov/pub/data/ghcn/daily/ghcnd-inventory.txt'

if not os.path.exists(INV):
    subprocess.run(['curl', '-s', '-o', INV, URL_INV], check=True)

stations = []
with open(INV) as fh:
    for line in fh:
        p = line.split()
        if len(p) >= 6 and p[0].startswith('EG') and p[3] == 'PRCP':
            stations.append((p[0], float(p[1]), float(p[2]), int(p[4]), int(p[5])))

os.makedirs('/tmp/ghcn', exist_ok=True)
print(f'{len(stations)} Egyptian stations report daily precipitation in GHCN-Daily')
tot = rain = heavy = 0
rows = []
for sid, lat, lon, y0, y1 in stations:
    path = f'/tmp/ghcn/{sid}.csv.gz'
    if not os.path.exists(path):
        subprocess.run(['curl', '-s', '-o', path,
                        f'https://www.ncei.noaa.gov/pub/data/ghcn/daily/by_station/{sid}.csv.gz'], check=True)
    n = r = h = 0
    try:
        with gzip.open(path, 'rt') as fh:
            for line in fh:
                p = line.strip().split(',')
                if len(p) < 4 or p[2] != 'PRCP':
                    continue
                n += 1
                try:
                    v = float(p[3]) / 10.0
                except ValueError:
                    continue
                if v >= 1.0: r += 1
                if v >= 20.0: h += 1
    except OSError as e:
        print(sid, 'unreadable', e)
        continue
    rows.append((sid, lat, lon, y0, y1, n, r, h))
    tot += n; rain += r; heavy += h

for sid, lat, lon, y0, y1, n, r, h in sorted(rows, key=lambda x: -x[6]):
    print(f'{sid} {lat:6.2f}N {lon:6.2f}E {y0}-{y1}: {n:6d} gauge-days, {r:5d} days >=1 mm, {h:4d} days >=20 mm')
print(f'TOTAL: {tot} gauge-days, {rain} rain days >=1 mm, {heavy} heavy days >=20 mm')
