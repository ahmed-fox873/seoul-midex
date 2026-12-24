import json, urllib.request, urllib.parse, datetime, sys
def get(u): return json.load(urllib.request.urlopen(urllib.request.Request(u, headers={'User-Agent':'midex/1.0'}), timeout=90))

EV=[('Ras Gharib',28.36,33.08,'2016-10-26','2016-10-28'),
    ('Alexandria',31.20,29.92,'2015-11-04','2015-11-05'),
    ('Aswan',24.09,32.90,'2021-11-12','2021-11-13'),
    ('Nuweiba',29.03,34.67,'2010-01-17','2010-01-18')]
out=[]
for name,lat,lon,e0,e1 in EV:
    url='https://archive-api.open-meteo.com/v1/archive?'+urllib.parse.urlencode({
        'latitude':f'{lat:.4f}','longitude':f'{lon:.4f}','start_date':'1984-01-01','end_date':'2026-12-22',
        'daily':'precipitation_sum','models':'era5','timezone':'UTC'})
    try: r=get(url)
    except Exception as e:
        print('fail',name,type(e).__name__,e,file=sys.stderr); continue
    d=r['daily']['time']; p=[x or 0.0 for x in r['daily']['precipitation_sum']]
    two=[p[i]+p[i+1] for i in range(len(p)-1)]
    # event value: the largest 2-day sum inside the event window (+-2 days either side)
    i0=d.index(e0); i1=d.index(e1)
    lo=max(0,i0-2); hi=min(len(two), i1+2)
    ev=max(two[lo:hi])
    ev_day=d[two.index(ev)] if ev in two else None
    s=sorted(two)
    below=sum(1 for x in s if x < ev)
    pct=100.0*below/len(s)
    p99=s[int(0.99*len(s))]
    p999=s[int(0.999*len(s))]
    top=max(s)
    print(f'{name:12s} event 2-day {ev:6.2f} mm  percentile {pct:6.2f}  p99 {p99:6.2f}  p99.9 {p999:6.2f}  record {top:6.2f}  n {len(s)}')
    out.append({'place':name,'event_2day_mm':round(ev,2),'percentile':round(pct,2),'p99_mm':round(p99,2),
                'p999_mm':round(p999,2),'record_2day_mm':round(top,2),'years':1984,'days':len(s)})
json.dump(out, open('/tmp/pt/pct.json','w'), ensure_ascii=False, indent=1)
