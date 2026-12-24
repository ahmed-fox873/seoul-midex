import json, math, urllib.request, urllib.parse, datetime, sys

def get(u):
    return json.load(urllib.request.urlopen(urllib.request.Request(u, headers={'User-Agent':'midex/1.0'}), timeout=45))

be=json.load(open('/workspace/seoul-src/source/src/data/basins-eg.json'))
bs=be['basins'] if isinstance(be,dict) and 'basins' in be else ([v for v in be.values() if isinstance(v,dict)] if isinstance(be,dict) else be)
facts={f['id']:f for f in json.load(open('/workspace/seoul-src/source/src/data/basin-facts.json'))}
cent={}
try:
    c=json.load(open('/workspace/seoul-src/source/src/data/basin-centres.json'))
    cent={int(k):v for k,v in (c.items() if isinstance(c,dict) else [(x['id'],x) for x in c])}
except Exception as e: pass

def inside(rings, x, y):
    c=False
    for ring in rings:
        n=len(ring)
        for i in range(n):
            x1,y1=ring[i]; x2,y2=ring[(i+1)%n]
            if ((y1>y)!=(y2>y)) and (x < (x2-x1)*(y-y1)/(y2-y1+1e-15)+x1): c=not c
    return c

def basin_at(lat, lon):
    for b in bs:
        if inside(b['rings'], lon, lat): return b['id']
    return None

EVENTS=[
 ('Ras Gharib', 28.3600, 33.0800, '2016-10-26', '2016-10-30', 1070000340),
 ('Alexandria', 31.2000, 29.9200, '2015-11-02', '2015-11-07', 1070034200),
 ('Aswan', 24.0900, 32.9000, '2021-11-11', '2021-11-16', None),
 ('Nuweiba (Wadi Watir)', 29.0300, 34.6700, '2010-01-16', '2010-01-20', None),
]
LEVELS=[(0.5,'quiet'),(5,'low'),(15,'moderate'),(30,'high'),(float('inf'),'severe')]
lvl=lambda mm: next(k for m,k in LEVELS if mm<m)

out=[]
for name, lat, lon, d0, d1, bid in EVENTS:
    bid = bid or basin_at(lat, lon)
    f=facts.get(bid,{})
    pts=[(lat,lon)]
    if f.get('outlet'): pts.append(tuple(f['outlet']))
    c=cent.get(bid)
    if c: pts.append((c['lat'],c['lon']) if isinstance(c,dict) and 'lat' in c else tuple(c))
    latq=','.join(f'{p[0]:.4f}' for p in pts); lonq=','.join(f'{p[1]:.4f}' for p in pts)
    url='https://archive-api.open-meteo.com/v1/archive?'+urllib.parse.urlencode({
        'latitude':latq,'longitude':lonq,'start_date':d0,'end_date':d1,'hourly':'precipitation','models':'era5','timezone':'UTC'})
    try:
        r=get(url)
    except Exception as e:
        print('archive fail', name, type(e).__name__, e, file=sys.stderr); continue
    locs = r if isinstance(r,list) else [r]
    best=(0,None,None)
    for li,loc in enumerate(locs):
        h=loc['hourly']; t=h['time']; p=h['precipitation']
        for i in range(len(p)):
            s=0
            for j in range(i, min(i+48,len(p))):
                s += p[j] or 0
            if s>best[0]: best=(s, t[i], t[min(i+47,len(p)-1)])
    tot_max=best[0]
    out.append({'event':name,'basin':bid,'lat':lat,'lon':lon,'window_from':d0,'window_to':d1,
                'max48_era5_mm':round(tot_max,2),'window_start':best[1],'window_end':best[2],
                'level':lvl(tot_max),'points':len(locs),
                'basin_area_km2':f.get('area'),'path_km':f.get('path_km'),'zmax':f.get('zmax'),'zmin':f.get('zmin')})
    print(f'{name:22s} basin {bid}  ERA5 max 48h {tot_max:7.2f} mm  window {best[1]} -> {best[2]}  level {lvl(tot_max)}')
json.dump(out, open('/tmp/pt/floodtest.json','w'), ensure_ascii=False, indent=1)
