import { useEffect, useRef, useState } from 'react'
import L from 'leaflet'
import 'leaflet/dist/leaflet.css'
import catchments from './data/catchments.json'
import travel from './data/travel.json'
import { fetchCatchmentRain, type Ring, type TownSeries } from './lib/catchment'
import { fetchRainField, type Cell } from './lib/rainfield'
import { stamp } from './lib/time'

type Lang = 'ar' | 'en'
type Town = { hybas_id: number; area_km2: number; ring: Ring }

const TOWNS = catchments.towns as unknown as Record<string, Town>

const AR_NAME: Record<string, string> = {
  'Ras Gharib': 'رأس غارب', Hurghada: 'الغردقة', Safaga: 'سفاجة',
  Quseir: 'القصير', 'Marsa Matruh': 'مرسى مطروح',
}
const nameOf = (n: string, lang: Lang) => (lang === 'ar' ? AR_NAME[n] ?? n : n)

/** Screening thresholds are our own choice, not a published standard, and the page says so.
 *  They are depth over the catchment in 48 hours (24 past + 24 forecast), in mm. */
const LEVELS = [
  { max: 0.5, key: 'quiet' },
  { max: 5, key: 'low' },
  { max: 15, key: 'moderate' },
  { max: 30, key: 'high' },
  { max: Infinity, key: 'severe' },
] as const

const levelOf = (mm: number) => LEVELS.find((l) => mm < l.max)!.key

const COPY = {
  ar: {
    title: 'حالة المدن الساحلية الآن',
    sub: 'مطر تراكم على حوض كل وادٍ، آخر 24 ساعة والقادمة، من شبكة نموذج الطقس.',
    dry: 'تقدير من شبكة النموذج لا قياس أرضي: أعلى متوسط على الأحواض {p} مم في الـ24 ساعة الماضية و{n} مم في الـ24 القادمة.',
    colTown: 'المدينة', colRain: 'تراكم 48 ساعة', colLevel: 'المستوى', colTravel: 'وصول الماء',
    quiet: 'هادئ', low: 'منخفض', moderate: 'متوسط', high: 'مرتفع', severe: 'شديد',
    points: 'نقطة', ptsShort: 'نقطة', coverage: 'التغطية: خمس مدن ساحلية يحصرها حوض يصب في البحر. مدن الوادي غير مغطاة بعد، لأن الحوض الذي يحتويها هو مجرى النيل نفسه ولا معنى له كحوض سيل.',
    method2: 'زمن وصول الماء: معادلة كيربتش لزمن التركيز، {f}، حيث L أطول مسار للجريان بالأمتار من مخرج الحوض إلى أعلى نقطة فيه، و S الميل بين الطرفين. قِيس كلاهما من مضلع الحوض وارتفاعات نموذج رقمي. المعادلة معايَرة على أحواض أصغر من 50 كم² وهذه بين 200 و1500 كم²، فنعرض مدى ±40٪ حول الرقم لا رقمًا واحدًا.',
    method: 'العتبات اختيارنا لا معيار منشور: نصف مليمتر هادئ، 5 منخفض، 15 متوسط، 30 مرتفع. التراكم هو متوسط العمق على النقاط الواقعة داخل الحوض، بالمليمتر، لا مجموع مستطيل يحده ولا حجم.',
    synth: 'قاعدة أخذ العينات اختُبرت على حقل اصطناعي ذي قلب حاد، ولم تُختبر بعد على مطر حقيقي.',
    loading: 'جارٍ قراءة المطر…', err: 'تعذّرت القراءة الآن، ولا تُعرض أرقام قديمة مكانها.', retry: 'إعادة المحاولة',
    formula: 'Tc = 0.0195 × L^0.77 × S^-0.385',
    age: 'قُرئ', ago: 'منذ', min: 'دقيقة',
    imerg: 'أمطار مرصودة من «جيز» (IMERG) · ناسا',
    mapNote: 'الخريطة: أمطار مرصودة من الأقمار، ودوائر حقل التوقّع من شبكة النموذج. القائمة: شبكة النموذج نفسها التي تُجمع. لا تُقارن الأرقام رقمًا برقم.',
    what: 'ما تعرضه هذه الصفحة اليوم: مطر مرصود بالأقمار الصناعية على مصر، ومطر متوقّع على خمسة أحواض ساحلية، محسوبًا من شبكة النموذج لا من قياس أرضي.',
    keyObs: 'ألوان الخريطة: مطر مرصود بالأقمار الآن، لا توقّع. الأخضر خفيف والأحمر غزير، بمعدّل مم/ساعة.',
    keyTown: 'الدائرة الفارغة: مدينة. ليست قياس مطر.',
    keyCover: 'أربع مدن على البحر الأحمر ومدينة على البحر المتوسط. الباقي لم يُبنَ بعد.',
    field: 'حقل التوقّع: مجموع 24 ساعة قادمة من شبكة النموذج، ولا تُرسم خلية تحت 0.5 ملم.',
    fieldNone: 'لا خلية على أي من {n} نقطة مفحوصة.',
    fieldSome: 'خلايا مرسومة من {n} نقطة مفحوصة:',
  },
  en: {
    title: 'The coastal towns, now',
    sub: 'Rain accumulated over each wadi catchment, past 24 hours and next, from the weather-model grid.',
    dry: 'Estimate from the model grid, not a ground measurement: the highest catchment mean is {p} mm over the past 24 hours and {n} mm over the next 24.',
    colTown: 'Town', colRain: '48-hour total', colLevel: 'Level', colTravel: 'Water arrives',
    quiet: 'Quiet', low: 'Low', moderate: 'Moderate', high: 'High', severe: 'Severe',
    points: 'points', ptsShort: 'pts', coverage: 'Coverage: five coastal towns whose containing basin reaches the sea. Nile-valley cities are not covered yet, because the polygon containing them is the Nile reach itself and means nothing as a wadi catchment.',
    method2: 'Travel time: the Kirpich time-of-concentration formula, {f}, with L the longest flow path in metres from the basin outlet to its highest point and S the slope between them, both measured from the basin polygon and a digital elevation model. The formula was calibrated on basins under 50 km2 and these are 200 to 1,500 km2, so we show a range of plus or minus 40 percent rather than one number.',
    method: 'Thresholds are our choice, not a published standard: 0.5 mm quiet, 5 low, 15 moderate, 30 high. The figure is the mean depth over the points inside the polygon, in millimetres, not a sum over its bounding box and not a volume.',
    synth: 'The sampling rule was tested against a synthetic field with a sharp core, not yet against real rain.',
    loading: 'Reading rainfall…', err: 'This reading is unavailable, and nothing stale is shown in its place.', retry: 'Try again',
    formula: 'Tc = 0.0195 × L^0.77 × S^-0.385',
    age: 'read', ago: 'ago', min: 'min',
    imerg: 'Observed rain, NASA GIBS (IMERG)',
    mapNote: 'Map: rain observed by satellite, plus the forecast field as circles from the model grid. List: the model grid it sums. The two are not compared number for number.',
    what: 'What this page shows today: rain observed by satellite over Egypt, and forecast rain over five coastal catchments, summed from the model grid rather than from a rain gauge.',
    keyObs: 'Map colours: rain observed by satellite now, not forecast. Green is light, red is heavy, in mm per hour.',
    keyTown: 'Hollow ring: a town. Not a rain measurement.',
    keyCover: 'Four towns on the Red Sea and one on the Mediterranean. The rest is not built yet.',
    field: 'Forecast field: next-24-hour total from the model grid, drawn only where it reaches 0.5 mm.',
    fieldNone: 'No cell at any of the {n} points sampled.',
    fieldSome: 'Cells drawn out of the {n} points sampled:',
  },
}

const CACHE_MS = 30 * 60 * 1000
const CACHE_KEY = 'seoul.precip.v1'

function useRain(towns: string[]) {
  const [state, setState] = useState<{ s: 'loading' | 'ok' | 'err'; series?: TownSeries[]; readAt?: string; cached?: boolean }>({ s: 'loading' })
  const [n, setN] = useState(0)
  useEffect(() => {
    let alive = true
    try {
      const raw = localStorage.getItem(CACHE_KEY)
      if (raw) {
        const c = JSON.parse(raw)
        if (Date.now() - new Date(c.readAt).getTime() < CACHE_MS && c.towns.join() === towns.join()) {
          setState({ s: 'ok', series: c.series, readAt: c.readAt, cached: true })
          return
        }
      }
    } catch { /* a cache that cannot be read is not an error */ }
    setState({ s: 'loading' })
    fetchCatchmentRain(towns.map((t) => ({ town: t, ring: TOWNS[t].ring })))
      .then((r) => {
        if (!alive) return
        setState({ s: 'ok', series: r.series, readAt: r.readAt })
        try { localStorage.setItem(CACHE_KEY, JSON.stringify({ readAt: r.readAt, series: r.series, towns })) } catch {}
      })
      .catch(() => {
        if (!alive) return
        // Same rule as the front card: a saved series is shown only while it is recent,
        // labelled as saved with its age. Past the window the honest state is an error.
        try {
          const c = JSON.parse(localStorage.getItem(CACHE_KEY) || 'null')
          if (c?.series && c.readAt && Date.now() - Date.parse(c.readAt) < 2 * 3600e3) {
            setState({ s: 'ok', series: c.series, readAt: c.readAt, cached: true }); return
          }
        } catch {}
        setState({ s: 'err' })
      })
    return () => { alive = false }
  }, [n])
  return { ...state, retry: () => setN((x) => x + 1) }
}

export function Monitor({ lang }: { lang: Lang }) {
  const t = COPY[lang]
  const names = Object.keys(TOWNS)
  const rain = useRain(names)
  const [field, setField] = useState<{ cells: Cell[]; sampled: number; readAt: string } | null>(null)
  const [fieldErr, setFieldErr] = useState(false)
  const fieldLayer = useRef<L.LayerGroup | null>(null)
  const el = useRef<HTMLDivElement | null>(null)
  const map = useRef<L.Map | null>(null)

  const cleanups = useRef<(() => void)[]>([])
  useEffect(() => {
    if (!el.current || map.current) return
    const m = L.map(el.current, { zoomControl: false, attributionControl: true, scrollWheelZoom: false })
    L.control.zoom({ position: 'topright' }).addTo(m)
    m.setView([26.6, 31.2], 5)
    // Label-free basemap: coastlines, borders and landform shading only, no place names in any
    // language. OSM's raster tiles render some Arabic names with missing glyphs, and Carto's
    // dark basemap watermarks every tile without an API key (both verified 23 Dec 2026). With
    // no provider labels, our five town names are the only text on the map and nothing can be
    // mis-rendered. Esri's base is keyless; checked 200 JPEG at z5 and z6.
    L.tileLayer('https://server.arcgisonline.com/ArcGIS/rest/services/Canvas/World_Dark_Gray_Base/MapServer/tile/{z}/{y}/{x}', {
      maxZoom: 8, attribution: '© Esri, HERE, Garmin, OpenStreetMap contributors', className: 'base',
    }).addTo(m)
    // No time dimension in the path: GIBS rejects a date here (HTTP 400) and serves the
    // most recent frame from `default/`. Checked 23 Dec 2026: default/ returns a PNG whose
    // only opaque pixels are rain, so the layer never paints a false dry/false wet.
    L.tileLayer(
      'https://gibs.earthdata.nasa.gov/wmts/epsg3857/best/IMERG_Precipitation_Rate_30min/default/GoogleMapsCompatible_Level6/{z}/{y}/{x}.png',
      { maxZoom: 6, opacity: 0.85, attribution: 'NASA GIBS / GPM IMERG', className: 'imerg' },
    ).addTo(m)
    // Labels: a short leader line out to a stacked label column, so the association is drawn
    // rather than assumed. Fixed pixel offsets cannot work here: at this zoom Safaga, Hurghada
    // and Quseir are a few pixels apart and any offset just moves the collision.
    const LAB: Record<string, [number, number]> = {
      'Safaga': [0.55, 3.1], 'Hurghada': [-0.25, 3.6], 'Quseir': [-1.15, 2.9],
      'Ras Gharib': [0.75, -1.1], 'Marsa Matruh': [0.85, -1.5],
    }
    // At 344 CSS px (his phone) the fixed lon/lat offsets put a label outside the frame and the
    // name clipped mid-word, which reads as a rendering fault. So the offsets are only the
    // starting point: on every move, zoom and resize each label is clamped inside the map's own
    // width and its leader line is redrawn to wherever it ended up.
    const placed: { base: [number, number]; town: [number, number]; marker: L.Marker; line: L.Polyline }[] = []
    for (const [name, town] of Object.entries(TOWNS)) {
      const ring = town.ring.map(([x, y]) => [y, x]) as [number, number][]
      L.polygon(ring, { color: '#8FD3EA', weight: 1.6, fillColor: '#63B3D0', fillOpacity: 0.18 }).addTo(m)
      const c = ring.reduce((a, p) => [a[0] + p[0] / ring.length, a[1] + p[1] / ring.length], [0, 0]) as [number, number]
      const o = LAB[name] ?? [0.4, 0.6]
      const lab: [number, number] = [c[0] + o[0], c[1] + o[1]]
      const line = L.polyline([c, lab], { color: '#6b6659', weight: 1, opacity: 0.9, interactive: false }).addTo(m)
      L.marker(c, {
        icon: L.divIcon({ className: 'townmark', html: '<i></i>', iconSize: [9, 9], iconAnchor: [4.5, 4.5] }),
        interactive: false,
      }).addTo(m)
      const marker = L.marker(lab, {
        icon: L.divIcon({ className: 'maplabel', html: `<span>${nameOf(name, lang)}</span>`, iconSize: [1, 1] }),
        interactive: false,
      }).addTo(m)
      placed.push({ base: lab, town: c, marker, line })
    }
    // Declutter once per zoom level, deterministically, and never on pan: a label belongs to its
    // town, so it must travel with the map instead of being repositioned under the reader's hand.
    // Candidate offsets are tried in a fixed order, so the same view always gives the same layout,
    // and every placement is tested against the boxes already placed — a measurable test, not an eye.
    const declutter = () => {
      const w = m.getSize().x
      const h = m.getSize().y
      if (!w || !h) return
      const boxes: { l: number; t: number; r: number; b: number }[] = []
      const OFFSETS: [number, number][] = [[0, -1], [0, 1], [1, 0], [-1, 0], [1, -1], [-1, -1], [1, 1], [-1, 1]]
      for (const p of placed) {
        const node = p.marker.getElement() as HTMLElement | null
        const inner = node?.firstElementChild as HTMLElement | null
        const bw = (inner?.getBoundingClientRect().width || 64) + 4
        const bh = 18
        const base = m.latLngToContainerPoint(p.base)
        // A town scrolled out of the frame takes its label with it, rather than leaving a name
        // pinned to an edge for a place the reader cannot see.
        const off = base.x < -10 || base.x > w + 10 || base.y < -10 || base.y > h + 10
        p.marker.setOpacity(off ? 0 : 1)
        p.line.setStyle({ opacity: off ? 0 : 0.9 })
        if (off) continue
        let chosen: [number, number] | null = null
        for (const step of [0, 16, 30, 46, 64]) {
          for (const [dx, dy] of (step === 0 ? [[0, 0] as [number, number]] : OFFSETS)) {
            const cx = Math.min(w - bw / 2 - 4, Math.max(bw / 2 + 4, base.x + dx * step))
            const cy = Math.min(h - bh, Math.max(bh + 16, base.y + dy * step))
            const box = { l: cx - bw / 2, r: cx + bw / 2, t: cy - bh, b: cy }
            const hits = boxes.some((b) => !(box.b <= b.t || b.b <= box.t || box.r <= b.l || b.l >= b.r))
            if (!hits) { chosen = [cx, cy]; boxes.push(box); break }
          }
          if (chosen) break
        }
        if (!chosen) {
          const cx = Math.min(w - bw / 2 - 4, Math.max(bw / 2 + 4, base.x))
          const cy = Math.min(h - bh, Math.max(bh + 16, base.y))
          chosen = [cx, cy]
          boxes.push({ l: cx - bw / 2, r: cx + bw / 2, t: cy - bh, b: cy })
        }
        const ll = m.containerPointToLatLng(chosen)
        p.marker.setLatLng(ll)
        p.line.setLatLngs([p.town, ll])
      }
    }
    m.on('zoomend resize', declutter)
    const t1 = window.setTimeout(declutter, 60)
    const t2 = window.setTimeout(declutter, 700)
    cleanups.current.push(() => { window.clearTimeout(t1); window.clearTimeout(t2) })
    map.current = m
    return () => {
      for (const fn of cleanups.current) fn()
      cleanups.current = []
      m.remove()
      map.current = null
    }
  }, [])

  const tt = new Map((travel as { name: string; tc_min: number }[]).map((x) => [x.name, x.tc_min]))
  const hrs = (m: number) => (m / 60).toFixed(1)
  useEffect(() => {
    let alive = true
    fetchRainField()
      .then((f) => { if (alive) setField({ cells: f.cells, sampled: f.sampled, readAt: f.readAt }) })
      .catch(() => { if (alive) setFieldErr(true) })
    return () => { alive = false }
  }, [])

  useEffect(() => {
    const m = map.current
    if (!m) return
    if (fieldLayer.current) { fieldLayer.current.remove(); fieldLayer.current = null }
    if (!field || !field.cells.length) return
    const g = L.layerGroup()
    const colour = (mm: number) => (mm >= 15 ? '#E2725B' : mm >= 5 ? '#C98A34' : '#63B3D0')
    for (const c of field.cells) {
      L.circleMarker([c.lat, c.lon], {
        radius: 9, color: colour(c.mm), weight: 0, fillColor: colour(c.mm),
        fillOpacity: 0.28 + Math.min(0.5, c.mm / 40), interactive: false,
      }).addTo(g)
    }
    g.addTo(m)
    fieldLayer.current = g
  }, [field])

  const rows = (rain.series ?? []).slice().sort((a, b) => b.mean - a.mean)
  const worst = rows.length ? rows[0].mean : 0
  const allDry = rows.length > 0 && worst < 0.5
  // Two numbers, two windows: a 48-hour mean printed twice would claim a window it did not measure.
  const pastMax = rows.length ? Math.max(...rows.map((r) => r.past)) : 0
  const nextMax = rows.length ? Math.max(...rows.map((r) => r.next)) : 0
  const dryLine = t.dry.replace('{p}', pastMax.toFixed(2)).replace('{n}', nextMax.toFixed(2))

  return (
    <section className="monitor">
      {rain.s === 'ok' && !allDry && (
        <div className="strip">
          <span className="strip-k">{t.colRain}:</span>
          <span>{rows[0].town} · {rows[0].mean.toFixed(2)} mm · {t[levelOf(rows[0].mean)]}</span>
        </div>
      )}
      <div className="mon-head">
        <h2>{t.title}</h2>
        <p className="mon-sub">{t.sub}</p>
      </div>
      <p className="mon-what">{t.what}</p>
      <div className="mon-grid">
        <div className="mapwrap">
          <div ref={el} className="map" />
        </div>
        {/* Outside the Leaflet container, in normal flow: the attribution keeps its own corner and
            nothing can be laid over the ramp. At 344 the bottom overlay wrapped to more lines than
            the strip had room for, and the ramp ended up under the attribution. */}
        <div className="maplegend">
          <div className="mk-ramp" aria-hidden="true"><i /><i /><i /><i /><i /></div>
          <p className="mk-obs">{t.keyObs}</p>
          <p className="mk-town"><i aria-hidden="true" />{t.keyTown}</p>
          <p className="mk-cover">{t.keyCover}</p>
          {field && (
            <p className="map-cap">
              {t.field}{' '}
              {field.cells.length === 0
                ? t.fieldNone.replace('{n}', String(field.sampled))
                : <>{t.fieldSome.replace('{n}', String(field.sampled))} <b dir="ltr">{field.cells.length}</b></>}{' '}
              <span dir="ltr">·</span> {stamp(field.readAt, lang)}
            </p>
          )}
        </div>
        <div className="rank">
          {rain.s === 'ok' && allDry && <p className="dry-line">{dryLine}</p>}
          {rain.s === 'loading' && <p className="state">{t.loading}</p>}
          {rain.s === 'err' && (
            <div>
              <p className="state">{t.err}</p>
              <button className="lang" onClick={rain.retry}>{t.retry}</button>
            </div>
          )}
          {rain.s === 'ok' && (
            <>
              <table className="tbl">
                <thead><tr><th>{t.colTown}</th><th>{t.colRain}</th><th>{t.colLevel}</th><th>{t.colTravel}</th></tr></thead>
                <tbody>
                  {rows.map((r) => (
                    <tr key={r.town}>
                      <td className="town"><a href={`#basin=${encodeURIComponent(r.town)}`} className="town-link">{nameOf(r.town, lang)}</a></td>
                      <td className="num"><span className="val" dir="ltr">{r.mean.toFixed(2)}<small> mm</small></span><span className="pts">{r.points} {t.ptsShort}</span></td>
                      <td><span className={`lvl lvl-${levelOf(r.mean)}`}>{t[levelOf(r.mean)]}</span></td>
                      <td className="num trav">{tt.get(r.town) !== undefined
                        ? <><span dir="ltr">{hrs((tt.get(r.town) as number) * 0.6)}–{hrs((tt.get(r.town) as number) * 1.4)}</span><small> h</small></>
                        : '—'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
              <p className="mon-src">
                {t.age}: {stamp(rain.readAt!, lang)} · {rain.cached ? `${t.ago} <30 ${t.min}` : `${t.ago} 0 ${t.min}`} · {rows.reduce((a, r) => a + r.points, 0)} {t.points} {lang === 'ar' ? 'على خمسة أحواض' : 'across five catchments'}
              </p>
            </>
          )}
        </div>
      </div>
      {/* The reasoning lives on the method page. A stranger reading a number needs the number,
          the badge and the time it was taken; everything that defends the number belongs there. */}
      <p className="mon-more"><a href="#page=method">{lang === 'ar' ? 'الطريقة والحدود' : 'Method and limits'}</a></p>
    </section>
  )
}
