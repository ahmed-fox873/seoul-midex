#!/usr/bin/env python3
"""Render the generalised basin test as one row per basin with a documented flood.

Input:  src/data/flood-records.json   (one record per basin, with its source and the archive total)
Output: an HTML fragment styled for the site, 344 px first, no sideways scroll.

The point of the table is that a basin which does not match its record is shown as not matching.
Nothing here decides the verdict; the verdict is the comparison of the record with the level the
page would have shown on that day.
"""
import json, html, os, sys

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(HERE)
rows = json.load(open(os.path.join(ROOT, 'src/data/flood-records.json')))
LV = {'quiet': ('هادئ', '#63B3D0'), 'low': ('منخفض', '#7ED07E'), 'moderate': ('متوسط', '#E8D45A'),
      'high': ('مرتفع', '#E8913B'), 'severe': ('شديد', '#D2503C')}

def row(r):
    lv, lvcol = LV[r['level']]
    ok = r['verdict'] == 'match'
    vtxt, vcol = ('يطابق', '#7ED07E') if ok else ('لا يطابق', '#D2503C')
    cov = f'<p class="cov">{html.escape(r["coverage"])}</p>' if r.get('coverage') else ''
    basin = ('حوض ' + str(r['basin'])) if r['basin'] else 'بلا حوض'
    pcs = f'{r["percentile"]:.2f}' if r['percentile'] >= 99.9 else f'{r["percentile"]:.1f}'
    pc = (f'<p class="pc">المئين {pcs} من سجل الحوض منذ 1984 · نحو 1 في '
          f'{r["return_years"]:g} سنة · أعلى قراءة في السجل {r["record_max_mm"]:g} مم</p>') if r.get('percentile') else ''
    return (f'<div class="row"><p class="h"><b>{html.escape(r["place"])}</b> '
            f'<span class="v" style="color:{vcol}">{vtxt}</span></p>'
            f'<p class="ev">{html.escape(r["record"])}</p>'
            f'<p class="meta">{html.escape(r["source"])} · {r["date_from"]}</p>{cov}'
            f'<p class="n"><span dir="ltr">{r["model_48h_mm"]:.1f} mm</span> · '
            f'<span style="color:{lvcol}">{lv}</span> · {basin}</p>{pc}</div>')

CSS = open(os.path.join(HERE, 'validation-table.css')).read() if os.path.exists(os.path.join(HERE, 'validation-table.css')) else ''
out = ('<!doctype html><html lang="ar" dir="rtl"><head><meta charset="utf-8">'
       '<meta name="viewport" content="width=device-width,initial-scale=1"><style>' + CSS + '</style></head>'
       '<body><div class="wrap"><h1>الاختبار المعمّم · حوض لكل صف</h1>'
       '<p class="sub">كل حوض له سيل موثق في مصر، مقابل ما كان الموقع سيعرضه في ذلك اليوم. '
       'الفشل يبقى ظاهرًا.</p>' + ''.join(row(r) for r in rows) +
       '<p class="note">السجل إعادة تحليل ERA5 عند نقطة الحوض (شبكة 0.25°)، لا قياس محطة.</p>'
       '</div></body></html>')
sys.stdout.write(out)
