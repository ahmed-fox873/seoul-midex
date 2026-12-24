import json, urllib.request

def q(lat, lon, extra=''):
    url = f'https://flood-api.open-meteo.com/v1/flood?latitude={lat}&longitude={lon}&daily=river_discharge{extra}'
    try:
        r = json.load(urllib.request.urlopen(urllib.request.Request(url, headers={'User-Agent': 'midex-seoul/1.0'}), timeout=45))
    except Exception as e:
        return f'ERR {e}'
    d = r.get('daily', {})
    v = d.get('river_discharge') or []
    last = v[-1] if v else None
    return f'lat={r.get("latitude")} lon={r.get("longitude")} n={len(v)} last={last} max={max([x for x in v if x is not None], default=None)}'

print('Minya   ', q(28.09, 30.75, '&past_days=30'))
print('Cairo   ', q(30.05, 31.23, '&past_days=30'))
print('Aswan   ', q(24.09, 32.90, '&past_days=30'))
print('RasGharb', q(28.35, 33.08, '&past_days=30'))

# grid around Cairo: does any cell carry a real channel?
found = []
for i in range(-2, 3):
    for j in range(-2, 3):
        lat = 30.05 + i * 0.05
        lon = 31.23 + j * 0.05
        url = f'https://flood-api.open-meteo.com/v1/flood?latitude={lat}&longitude={lon}&daily=river_discharge&past_days=7'
        try:
            r = json.load(urllib.request.urlopen(urllib.request.Request(url, headers={'User-Agent': 'midex-seoul/1.0'}), timeout=45))
            v = [x for x in (r.get('daily', {}).get('river_discharge') or []) if x]
            if v:
                found.append((round(lat, 3), round(lon, 3), round(max(v), 1)))
        except Exception as e:
            pass
print('cairo grid cells with discharge:', found[:8], 'of 25')
