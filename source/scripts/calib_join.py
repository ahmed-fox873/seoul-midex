"""Join GHCN-Daily gauges with the ERA5 archive grid, and measure the under-read where it matters.

Fit on 1990-2014, test on 2015-2025 (held out). Report the bias on heavy gauge days (>=20 mm),
not on the mean over all days, which in Egypt is dominated by zeros.
"""
import gzip, json, os, subprocess, sys, urllib.request, statistics

STATIONS = [
    ('EG000062306', 31.3331, 27.2167, 'Marsa Matruh area'),
    ('EGM00062318', 31.1840, 29.9490, 'Alexandria'),
    ('EGM00062337', 31.0730, 33.8360, 'El Arish'),
    ('EGM00062305', 31.5670, 25.1330, 'Sallum'),
    ('EG000062463', 27.1500, 33.7167, 'Hurghada'),
    ('EGM00062387', 28.0830, 30.7330, 'Minya'),
]
FIT = (1990, 2014)
TEST = (2015, 2025)

def gauge(sid):
    path = f'/tmp/ghcn/{sid}.csv.gz'
    if not os.path.exists(path):
        subprocess.run(['curl', '-s', '-o', path,
                        f'https://www.ncei.noaa.gov/pub/data/ghcn/daily/by_station/{sid}.csv.gz'], check=True)
    out = {}
    with gzip.open(path, 'rt') as fh:
        for line in fh:
            p = line.strip().split(',')
            if len(p) < 4 or p[2] != 'PRCP':
                continue
            d = p[1]
            try:
                v = float(p[3]) / 10.0
            except ValueError:
                continue
            out[f'{d[:4]}-{d[4:6]}-{d[6:]}'] = v
    return out

def grid(lat, lon, y0, y1):
    url = (f'https://archive-api.open-meteo.com/v1/archive?latitude={lat}&longitude={lon}'
           f'&start_date={y0}-01-01&end_date={y1}-12-31&daily=precipitation_sum&timezone=UTC')
    with urllib.request.urlopen(url, timeout=120) as r:
        j = json.load(r)
    return dict(zip(j['daily']['time'], j['daily']['precipitation_sum']))

def stats(pairs):
    if not pairs:
        return None
    g = [p[0] for p in pairs]; m = [p[1] for p in pairs]
    n = len(pairs)
    mean_g = sum(g) / n; mean_m = sum(m) / n
    ratio = (sum(m) / sum(g)) if sum(g) > 0 else float('nan')
    heavy = [p for p in pairs if p[0] >= 20]
    hr = (sum(p[1] for p in heavy) / sum(p[0] for p in heavy)) if heavy and sum(p[0] for p in heavy) > 0 else float('nan')
    return {'n': n, 'gauge_mean': round(mean_g, 2), 'grid_mean': round(mean_m, 2),
            'ratio_all': round(ratio, 3), 'heavy_n': len(heavy), 'ratio_heavy': round(hr, 3)}

results = {}
for sid, lat, lon, name in STATIONS:
    g = gauge(sid)
    if not g:
        continue
    years = sorted({int(d[:4]) for d in g})
    y0, y1 = max(FIT[0], years[0]), min(TEST[1], years[-1])
    if y1 <= y0:
        continue
    m = grid(lat, lon, y0, y1)
    fit = [(g[d], m[d]) for d in g if d in m and FIT[0] <= int(d[:4]) <= FIT[1] and m[d] is not None]
    test = [(g[d], m[d]) for d in g if d in m and TEST[0] <= int(d[:4]) <= TEST[1] and m[d] is not None]
    results[name] = {'station': sid, 'fit': stats(fit), 'test': stats(test)}
    print(f'{name:18s} {sid} fit {results[name]["fit"]}')
    print(f'{"":18s} {"":11s} test {results[name]["test"]}')

json.dump(results, open('/tmp/calib.json', 'w'), indent=1)
print('\nwrote /tmp/calib.json')
