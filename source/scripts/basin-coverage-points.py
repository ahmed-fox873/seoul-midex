import json, shapefile
egy=json.load(open('/tmp/pt/countries.geojson'))
feat=[f for f in egy['features'] if f['properties'].get('name')=='Egypt'][0]
g=feat['geometry']
polys=[p[0] for p in g['coordinates']] if g['type']=='MultiPolygon' else [g['coordinates'][0]]
def inside(x,y,ring):
    r=False; j=len(ring)-1
    for i in range(len(ring)):
        xi,yi=ring[i][0],ring[i][1]; xj,yj=ring[j][0],ring[j][1]
        if (yi>y)!=(yj>y) and x < (xj-xi)*(y-yi)/(yj-yi)+xi: r=not r
        j=i
    return r
def inany(x,y): return any(inside(x,y,p) for p in polys)
PTS=[('El Arish',31.13,33.80),('Nuweiba',29.03,34.67),('St Katherine',28.51,33.95),('central Sinai',29.90,33.60),
     ('Ismailia',30.60,32.27),('Port Said',31.26,32.30),('Ras Gharib',28.36,33.08),('Aswan',24.09,32.90),
     ('Cairo',30.04,31.24),('Alexandria',31.20,29.92),('Sallum',31.55,25.16),('Hurghada',27.25,33.81)]
sf=shapefile.Reader('/tmp/pt/hybas7/hybas_af_lev07_v1c.shp')
f=[x[0] for x in sf.fields[1:]]; iI=f.index('HYBAS_ID'); iA=f.index('SUB_AREA')
hits={p[0]:[] for p in PTS}
n=0
for sr in sf.iterShapeRecords():
    pts=sr.shape.points
    if not pts: continue
    cx=sum(p[0] for p in pts)/len(pts); cy=sum(p[1] for p in pts)/len(pts)
    if not inany(cx,cy): continue
    n+=1
    parts=list(sr.shape.parts)+[len(pts)]
    rings=[pts[parts[i]:parts[i+1]] for i in range(len(parts)-1)]
    for nm,lat,lon in PTS:
        if any(inside(lon,lat,r) for r in rings if len(r)>2):
            hits[nm].append((sr.record[iI], round(sr.record[iA],1)))
print('basins kept', n)
for k,v in hits.items(): print(f'{k:15s} -> {v}')
