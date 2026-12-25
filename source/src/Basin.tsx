import { useEffect, useState } from 'react'
import { fetchCatchmentRain, samplePoints, type TownSeries } from './lib/catchment'
import { stamp } from './lib/time'
import catchments from './data/catchments.json'
import travel from './data/travel.json'

type Lang = 'ar' | 'en'
type Town = { hybas_id: number; area_km2: number; ring: [number, number][]; order?: number; coast?: number }
const TOWNS = catchments.towns as unknown as Record<string, Town>
const TRAVEL = new Map((travel as unknown as { name: string; L_km: number; z_outlet: number; z_max: number; tc_min: number; outlet: [number, number] }[]).map((t) => [t.name, t]))
const AR_NAME: Record<string, string> = {
  'Ras Gharib': 'رأس غارب', Hurghada: 'الغردقة', Safaga: 'سفاجة', Quseir: 'القصير', 'Marsa Matruh': 'مرسى مطروح',
}
const nm = (n: string, lang: Lang) => (lang === 'ar' ? AR_NAME[n] ?? n : n)

/** The one published basin figure we have, kept beside ours rather than replacing it. */
const PUBLISHED: Record<string, { area: number; note: { ar: string; en: string }; cite: string }> = {
  'Ras Gharib': {
    area: 1222.61,
    note: {
      ar: 'مساحة الحوض الأول كما حسبها عز وزملاؤه 2019 (1222.61 كم²، والثلاثة أحواض 1751.32 كم²)',
      en: 'Basin 1 area as computed by Ezz et al. 2019 (1,222.61 km2; all three basins 1,751.32 km2)',
    },
    cite: 'doi:10.4236/gep.2019.74013',
  },
}

const C = {
  ar: {
    back: 'رجوع إلى اللوحة', title: 'حوض', area: 'المساحة', outlet: 'المخرج', city: 'المدينة',
    relief: 'المدى الارتفاعي', path: 'أطول مسار للجريان', travel: 'زمن وصول الماء لو أمطرت', pm: '±40٪', rain48: 'متوسط 24+24 ساعة',
    points: 'نقاط القياس', read: 'وقت القراءة', source: 'المصدر', bounds: 'حدود الحوض',
    method: 'HydroBASINS v1.c · HydroSHEDS · CC BY 4.0',
    noData: 'تعذّرت قراءة الشبكة الآن، ولا نعرض رقمًا قديمًا مكانها.',
    published: 'الرقم المنشور',
    ours: 'رقمنا',
  },
  en: {
    back: 'Back to the screen', title: 'Basin', area: 'Area', outlet: 'Outlet', city: 'City',
    relief: 'Elevation range', path: 'Longest flow path', travel: 'Water arrives if it rains', pm: '±40%', rain48: 'mean of 24 + 24 h',
    points: 'Sample points', read: 'Reading time', source: 'Source', bounds: 'Basin outline',
    method: 'HydroBASINS v1.c · HydroSHEDS · CC BY 4.0',
    noData: 'The grid could not be read just now, and no old number is shown in its place.',
    published: 'Published figure',
    ours: 'Our figure',
  },
}

export default function Basin({ name, lang }: { name: string; lang: Lang }) {
  const t = C[lang]
  const town = TOWNS[name]
  // The hash is user-controlled: an unknown basin name used to throw inside the effect and leave
  // a blank page. It now says so and offers the way back.
  if (!town) {
    return (
      <section className="basin">
        <a className="back" href="#">{t.back}</a>
        <p className="meth-p">{lang === 'ar'
          ? 'لا يوجد حوض بهذا الاسم على هذه الصفحة. الأحواض المعروضة خمسة ساحلية.'
          : 'No basin by that name on this page. The basins shown are five coastal ones.'}</p>
      </section>
    )
  }
  const [row, setRow] = useState<TownSeries | null>(null)
  const [state, setState] = useState<'loading' | 'ok' | 'err'>('loading')
  const [readAt, setReadAt] = useState<string | null>(null)

  useEffect(() => {
    let alive = true
    setState('loading')
    fetchCatchmentRain([{ town: name, ring: town.ring }])
      .then((r) => {
        if (!alive) return
        setRow(r.series[0] ?? null)
        setReadAt(r.readAt)
        setState('ok')
      })
      .catch(() => alive && setState('err'))
    return () => { alive = false }
  }, [name])

  const tr = TRAVEL.get(name)
  // Light inline outline: the boundary we already hold, normalised into a 100x100 box.
  const xs = town.ring.map((p) => p[0]), ys = town.ring.map((p) => p[1])
  const x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys)
  const k = Math.max(x1 - x0, y1 - y0)
  const ox = (x1 - x0) < k ? (k - (x1 - x0)) / 2 : 0, oy = (y1 - y0) < k ? (k - (y1 - y0)) / 2 : 0
  const d = town.ring
    .map((p, i) => `${i ? 'L' : 'M'}${(((p[0] - x0 + ox) / k) * 100).toFixed(2)} ${(100 - ((p[1] - y0 + oy) / k) * 100).toFixed(2)}`)
    .join(' ') + ' Z'
  const pub = PUBLISHED[name]
  const pts = samplePoints(town.ring).pts.length

  return (
    <section className="basin">
      <a className="back" href="#">{t.back}</a>
      <p className="eyebrow">{t.title} · HydroBASINS {town.hybas_id}</p>
      <h1>{nm(name, lang)}</h1>

      <svg className="outline" viewBox="0 0 100 100" role="img" aria-label={name}>
        <path d={d} fill="rgba(99,179,208,.10)" stroke="#8FD3EA" strokeWidth="0.7" vectorEffect="non-scaling-stroke" />
      </svg>

      <dl className="facts">
        <div><dt>{t.area}</dt><dd>{town.area_km2.toLocaleString('en-US')} <small>km²</small></dd></div>
        {pub && (
          <div><dt>{t.published}</dt><dd>{pub.area.toLocaleString('en-US')} <small>km²</small>
            <span className="cite">{pub.cite}</span></dd></div>
        )}
        <div><dt>{t.relief}</dt><dd>{tr ? <span dir="ltr">{tr.z_outlet}–{tr.z_max} <small>m</small></span> : '—'}</dd></div>
        <div><dt>{t.path}</dt><dd>{tr ? <span dir="ltr">{tr.L_km} <small>km</small></span> : '—'}</dd></div>
        <div><dt>{t.travel}</dt><dd>{tr ? <><span dir="ltr">{(tr.tc_min * 0.6 / 60).toFixed(1)}–{(tr.tc_min * 1.4 / 60).toFixed(1)} <small>h</small></span><small className="pm">{t.pm}</small></> : '—'}</dd></div>
        <div><dt>{t.rain48}</dt><dd>
          {state === 'loading' && '…'}
          {state === 'err' && <span className="dim">{t.noData}</span>}
          {state === 'ok' && row && <span dir="ltr">{row.mean.toFixed(1)} <small>mm</small></span>}
        </dd></div>
        <div><dt>{t.points}</dt><dd><span dir="ltr">{pts}</span></dd></div>
        <div><dt>{t.read}</dt><dd>{readAt ? stamp(readAt, lang) : '—'}</dd></div>
        <div><dt>{t.outlet}</dt><dd>{tr?.outlet ? <span dir="ltr">{tr.outlet[1].toFixed(3)}°N · {tr.outlet[0].toFixed(3)}°E</span> : '—'}</dd></div>
      </dl>

      {pub && <p className="basin-note">{pub.note[lang]}</p>}
      <p className="mon-note">{t.method}</p>
    </section>
  )
}
