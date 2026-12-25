import { useEffect, useState } from 'react'
import data from './data/transect.json'
import baked from './data/rainline.json'
import { live, requestLive, subscribeLive, type RainPoint } from './lib/live'

type P = { km: number; m: number }
type Series = { points: RainPoint[]; retrieved: string }

/** A real cross-section: coast at Ras Gharib to the head of its catchment.
 *  Elevation from Open-Meteo's elevation API over Copernicus DEM GLO-90. */
/** The rain series is the only part of this figure that can age: the ground does not move, the
 *  rain does. It is fetched from the site's own `rainline.json` after the first paint and replaced
 *  again by a live reading when the file is more than six hours old, so the chart stops being a
 *  photograph of one afternoon two days ago. Until something newer answers, the baked series is
 *  what the chart shows, with the moment it was computed printed under it. */
function useRainSeries(): Series {
  const [s, setS] = useState<Series>({ points: (baked as unknown as Series).points, retrieved: (baked as unknown as Series).retrieved })
  const [liveS, setLive] = useState<RainPoint[] | null>(null)
  const [liveAt, setLiveAt] = useState<string | null>(null)
  const [asked, setAsked] = useState(false)
  useEffect(() => {
    let alive = true
    const w = window as unknown as { requestIdleCallback?: (f: () => void, o?: { timeout: number }) => void }
    const go = () => {
      fetch('rainline.json', { cache: 'no-store' })
        .then((r) => (r.ok ? r.json() : null))
        .then((j: Series | null) => {
          if (!alive || !j?.points?.length || !j.retrieved) return
          setS((cur) => (Date.parse(j.retrieved) > Date.parse(cur.retrieved) ? { points: j.points, retrieved: j.retrieved } : cur))
        })
        .catch(() => { /* the baked series stays, with its own date under it */ })
        .finally(() => { if (alive) setAsked(true) })
    }
    if (typeof w.requestIdleCallback === 'function') w.requestIdleCallback(go, { timeout: 4000 })
    else window.setTimeout(go, 1200)
    const un = subscribeLive(() => {
      const l = live().rainline
      if (l) { setLive(l.points); setLiveAt(l.retrieved) }
    })
    const l = live().rainline
    if (l) { setLive(l.points); setLiveAt(l.retrieved) }
    return () => { alive = false; un() }
  }, [])
  // Only after the site's own file has been read: asking the provider on every load because the
  // bundle carries a two-day-old series would be a request per visitor for nothing.
  useEffect(() => { if (asked) requestLive('rainline', Date.now() - Date.parse(s.retrieved)) }, [asked, s.retrieved])
  if (liveS && liveAt && Date.parse(liveAt) > Date.parse(s.retrieved)) return { points: liveS, retrieved: liveAt }
  return s
}

export function Transect({ lang }: { lang: 'ar' | 'en' }) {
  const ar = lang === 'ar'
  const series = useRainSeries()
  const pts: P[] = data.points
  const W = 1200, H = 190, pad = { t: 16, b: 26, l: 34, r: 34 }
  const maxKm = pts[pts.length - 1].km
  const maxM = Math.ceil(Math.max(...pts.map((p) => p.m)) / 100) * 100
  // RTL reading order: the coast sits on the right for Arabic, on the left for English.
  const x = (k: number) => ar ? W - ((k / maxKm) * (W - pad.l - pad.r)) : pad.l + (k / maxKm) * (W - pad.l - pad.r)
  const y = (m: number) => pad.t + (1 - m / maxM) * (H - pad.t - pad.b)
  const line = pts.map((p, i) => `${i ? 'L' : 'M'}${x(p.km).toFixed(1)},${y(p.m).toFixed(1)}`).join(' ')
  const area = `${line} L${x(maxKm).toFixed(1)},${y(0)} L0,${y(0)} Z`
  const ticks = [0, Math.round(maxKm / 2), Math.round(maxKm)]
  // Same rule as the rest of the interface: no ISO string reaches a reader.
  const M = ar
    ? ['يناير','فبراير','مارس','أبريل','مايو','يونيو','يوليو','أغسطس','سبتمبر','أكتوبر','نوفمبر','ديسمبر']
    : ['January','February','March','April','May','June','July','August','September','October','November','December']
  const rd = new Date(data.retrieved)
  const date = `${String(rd.getUTCDate()).padStart(2, '0')} ${M[rd.getUTCMonth()]} ${rd.getUTCFullYear()}`
  return (
    <figure className="transect">
      <figcaption>
        <span className="cap-k">{ar ? 'مقطع في وادي رأس غارب' : 'Cross-section, Wadi Ras Gharib'}</span>
        <span className="cap-v" style={{ flexDirection: ar ? 'row-reverse' : 'row' }}>
          <span>{ar ? 'من البحر إلى رأس الحوض' : 'sea to catchment head'}</span>
          <span>{ar ? 'ارتفاع الأرض، لا مطر' : 'ground elevation, not rain'}</span>
          <span>{ar ? 'الطول ' : 'length '}{maxKm.toFixed(0)}{ar ? ' كم' : ' km'}</span>
          <span>{ar ? 'أعلى نقطة ' : 'highest '}{maxM}{ar ? ' م' : ' m'}</span>
        </span>
      </figcaption>
      <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label={ar ? 'مقطع ارتفاعي من ساحل رأس غارب إلى رأس الحوض' : 'Elevation profile from the Ras Gharib coast to the catchment head'}>
        <defs>
          <linearGradient id="g" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="#63B3D0" stopOpacity="0.22" />
            <stop offset="100%" stopColor="#63B3D0" stopOpacity="0.02" />
          </linearGradient>
        </defs>
        <path d={area} fill="url(#g)" />
        <path d={line} fill="none" stroke="#63B3D0" strokeWidth="1.25" vectorEffect="non-scaling-stroke" />
        <line x1="0" y1={y(0)} x2={W} y2={y(0)} stroke="rgba(237,230,216,.18)" strokeWidth="1" vectorEffect="non-scaling-stroke" />
        {[400, maxM].map((lvl) => (
          <g key={lvl}>
            <line x1={pad.l} y1={y(lvl)} x2={W - pad.r} y2={y(lvl)} stroke="rgba(237,230,216,.10)" strokeWidth="1" strokeDasharray="3 5" vectorEffect="non-scaling-stroke" />
            <text
              x={ar ? pad.l + 4 : W - pad.r - 4}
              y={y(lvl) - 5}
              textAnchor={ar ? 'start' : 'end'}
              className="tick"
            >{lvl} {ar ? 'م' : 'm'}</text>
          </g>
        ))}
        <circle cx={x(0)} cy={y(pts[0].m)} r="3" fill="#EDE6D8" />
        <text x={ar ? W - pad.r : pad.l} y={pad.t - 4} textAnchor={ar ? 'end' : 'start'} className="tick axis-k">{ar ? 'الارتفاع (م)' : 'elevation (m)'}</text>
        <text x={W / 2} y={H - 8} textAnchor="middle" className="tick axis-k" style={{ display: 'none' }}>km</text>
        {ticks.map((t) => (
          <text key={t} x={x(t)} y={H - 8} textAnchor={t === 0 ? (ar ? 'end' : 'start') : t === maxKm ? (ar ? 'start' : 'end') : 'middle'} className="tick">{ar ? `${t} كم` : `${t} km`}</text>
        ))}
        <text x={x(0) + (ar ? -10 : 10)} y={y(pts[0].m) - 12} textAnchor={ar ? 'end' : 'start'} className="tick">{ar ? 'رأس غارب' : 'Ras Gharib'}</text>
      </svg>
      <p className="cap-src">{ar
        ? 'المحور الأفقي: المسافة من الساحل بالكيلومتر. المحور الرأسي: ارتفاع الأرض بالمتر. لا مطر على هذا المقطع: المطر يُقرأ من الجدول فوقه.'
        : 'Horizontal axis: distance from the coast in kilometres. Vertical axis: ground elevation in metres. No rain is plotted here; the rain is in the table above.'}</p>
      <ChangeLine ar={ar} series={series} />
      <p className="cap-src">{ar ? 'الارتفاع قُرئ' : 'elevation read'} {date}</p>
    </figure>
  )
}

/** The day the series was computed, on the panel and not only in the data: a reader should never
 *  have to guess whether a change series is current. No stamp, no chart: ChangeLine needs points. */
function SeriesStamp({ ar, retrieved }: { ar: boolean; retrieved?: string }) {
  const raw = retrieved
  if (!raw) return null
  const d = new Date(raw)
  const M = ar
    ? ['يناير','فبراير','مارس','أبريل','مايو','يونيو','يوليو','أغسطس','سبتمبر','أكتوبر','نوفمبر','ديسمبر']
    : ['January','February','March','April','May','June','July','August','September','October','November','December']
  const day = `${String(d.getUTCDate()).padStart(2, '0')} ${M[d.getUTCMonth()]} ${d.getUTCFullYear()}`
  const hh = String(d.getUTCHours()).padStart(2, '0')
  const mm = String(d.getUTCMinutes()).padStart(2, '0')
  return (
    <p className="cap-src">
      {ar ? 'السلسلة محسوبة على قراءة ' : 'series computed from the reading of '}
      {day} · {hh}:{mm} UTC
      {ar ? ' — نافذتان على الساعات نفسها التي يجمعها الجدول أعلاه.' : ' — two windows on the same hours the table above sums.'}
    </p>
  )
}

/** What it was and what it became: rain along the same line, past 24 hours against the next 24.
 *  Both series come from the same hourly grid the ranked table sums, so the two agree by construction
 *  and neither is a forecast dressed as a measurement. When both are zero the chart says so in words
 *  rather than showing an empty box that could be read as missing data. */
function ChangeLine({ ar, series }: { ar: boolean; series: Series }) {
  const pts = series.points
  if (!pts || pts.length < 2) return null
  const W = 1200, H = 150, pad = { t: 14, b: 30, l: 34, r: 34 }
  const maxKm = pts[pts.length - 1].km
  const peak = Math.max(...pts.map((p) => Math.max(p.past, p.next)))
  const maxY = peak > 0 ? Math.max(1, Math.ceil(peak)) : 1
  const x = (k: number) => ar ? W - ((k / maxKm) * (W - pad.l - pad.r)) : pad.l + (k / maxKm) * (W - pad.l - pad.r)
  const y = (mm: number) => pad.t + (1 - mm / maxY) * (H - pad.t - pad.b)
  const path = (key: 'past' | 'next') => pts.map((p, i) => `${i ? 'L' : 'M'}${x(p.km).toFixed(1)},${y(p[key]).toFixed(1)}`).join(' ')
  const area = (key: 'past' | 'next') => `${path(key)} L${x(maxKm).toFixed(1)},${y(0)} L${x(0)},${y(0)} Z`
  const head = pts[pts.length - 1]
  const allZero = peak === 0
  const ticks = [0, Math.round(maxKm / 2), Math.round(maxKm)]
  return (
    <figure className="chg">
      <figcaption>
        <span className="cap-k">{ar ? 'المطر على الخط نفسه: ما كان وما صار' : 'Rain along the same line: what it was, what it became'}</span>
        <span className="cap-v">
          <span className="k-past">{ar ? 'آخر 24 ساعة' : 'past 24 hours'}</span>
          <span className="k-next">{ar ? 'القادمة 24 ساعة' : 'next 24 hours'}</span>
        </span>
      </figcaption>
      <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label={ar ? 'مطر على خط رأس غارب: آخر 24 ساعة مقابل القادمة' : 'Rain along the Ras Gharib line, past 24 hours against next'}>
        <path d={area('past')} fill="rgba(143,211,234,.14)" />
        <path d={path('past')} fill="none" stroke="#8FD3EA" strokeWidth="1.25" strokeDasharray="5 4" vectorEffect="non-scaling-stroke" />
        <path d={area('next')} fill="rgba(226,114,91,.16)" />
        <path d={path('next')} fill="none" stroke="#E2725B" strokeWidth="1.5" vectorEffect="non-scaling-stroke" />
        <line x1={pad.l} y1={y(0)} x2={W - pad.r} y2={y(0)} stroke="rgba(237,230,216,.18)" strokeWidth="1" vectorEffect="non-scaling-stroke" />
        <text x={ar ? W - pad.r : pad.l} y={pad.t - 3} textAnchor={ar ? 'end' : 'start'} className="tick">{ar ? `المطر (مم) · أعلى قيمة ${maxY}` : `rain (mm) · scale to ${maxY}`}</text>
        {ticks.map((t) => (
          <text key={t} x={x(t)} y={H - 8} textAnchor={t === 0 ? (ar ? 'end' : 'start') : t === maxKm ? (ar ? 'start' : 'end') : 'middle'} className="tick">{ar ? `${t} كم` : `${t} km`}</text>
        ))}
      </svg>
      <SeriesStamp ar={ar} retrieved={series.retrieved} />
      <p className="cap-src">{allZero
        ? (ar ? 'تقدير النموذج صفر على كل نقطة من هذا الخط، في الـ24 ساعة الماضية وفي الـ24 القادمة: الخطّان منطبقان على الصفر.' : 'The model estimate is zero at every point on this line, over the past 24 hours and over the next 24: both lines sit on zero.')
        : (ar ? `عند رأس الحوض: ${head.past.toFixed(1)} مم في الـ24 الماضية، و${head.next.toFixed(1)} مم في القادمة.` : `At the catchment head: ${head.past.toFixed(1)} mm in the past 24 hours, ${head.next.toFixed(1)} mm in the next.`)}</p>
    </figure>
  )
}
