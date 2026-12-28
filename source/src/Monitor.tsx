import { useEffect, useMemo, useRef, useState } from 'react'
import L from 'leaflet'
import 'leaflet/dist/leaflet.css'
import catchments from './data/catchments.json'
import travel from './data/travel.json'
import basinsData from './data/basins-eg-ids.json'
import centres from './data/basin-centres.json'
import basinNames from './data/basin-names.json'
import GOVS from './data/govs-points.json'
// The map's copy of the governorate outlines: the same shapes simplified to 0.01 deg, which is the
// precision a phone screen can show at the zooms this map allows. src/data/govs-eg.json keeps the
// full-precision rings; nothing else uses this file.
import GOV_GEOM from './data/govs-eg-map.json'
import { Sky, useSky } from './Sky'
import { WadiWatch } from './WadiWatch'
import GPM_PALETTE from './data/gpm-palette.json'
import { fetchCatchmentRain, type Ring, type TownSeries } from './lib/catchment'
import { fetchForecastGrid, fetchWadiSeries, gridValueAt, fetchPointNow, fetchPointRain, fetchSnapshot, retryFetch, type ForecastGrid, type PointNow, type PointRain, type Reading } from './lib/places'
import { provider } from './lib/weather'
import { agoWords, stamp } from './lib/time'
import { live, requestLive, subscribeLive, type LiveState } from './lib/live'
import { IMERG_TILES, useSatelliteFrames } from './lib/sat'
import { skillCaveat, skillLine, useSkill } from './lib/skill'

type Lang = 'ar' | 'en'
type Town = { hybas_id: number; area_km2: number; ring: Ring }
type Basin = { id: number; area: number }
type Centre = { id: number; lat: number; lon: number; a: number }
type Gov = { id: number; ar: string; en: string; lat: number; lon: number }

const TOWNS = catchments.towns as unknown as Record<string, Town>
/** The national layer is 479 basins: 414 HydroBASINS level-7 and 65 delineated for Sinai, simplified
 *  to 0.008° for the map so the page does not carry the full survey geometry on a phone. */
const BASINS = (basinsData as unknown as { basins: Basin[] }).basins
const CENTRES = centres as unknown as Centre[]
const GOVERNORATES = GOVS as unknown as Gov[]

/** The rain frames are NASA GIBS IMERG images, and NASA publishes the exact colour scale they are
 *  painted with: 110 steps from 0.1 mm/h upward. That turns a pixel into a rate, so the figure in the
 *  dot's panel comes from the same pixel the picture is drawn from and cannot disagree with it.
 *  Nearest colour is resolved once into a 32x32x32 cube so a phone can do it per pixel; a colour that
 *  is not close to any step (an antialiased edge, the basemap bleeding through) is not rain. */
const RATE_LUT = (() => {
  const lut = new Int16Array(32 * 32 * 32) // tenths of a mm per hour, 0 = below the first step
  const steps = (GPM_PALETTE as unknown as { colors: [string, number, number | null][] }).colors.map(([hex, lo, hi]) => ({
    r: parseInt(hex.slice(0, 2), 16),
    g: parseInt(hex.slice(2, 4), 16),
    b: parseInt(hex.slice(4, 6), 16),
    rate: hi ?? lo * 1.2,
  }))
  for (let r = 0; r < 32; r++) {
    for (let g = 0; g < 32; g++) {
      for (let b = 0; b < 32; b++) {
        const R = r * 8 + 4, G = g * 8 + 4, B = b * 8 + 4
        let best = Infinity
        let rate = 0
        for (const st of steps) {
          const d = (st.r - R) ** 2 + (st.g - G) ** 2 + (st.b - B) ** 2
          if (d < best) { best = d; rate = st.rate }
        }
        lut[(r << 10) | (g << 5) | b] = best <= 3600 ? Math.round(rate * 10) : 0
      }
    }
  }
  return lut
})()
/** Basin names from the GeoNames Egypt dump: the nearest populated place inside the basin, or the
 *  nearest one within 35 km of its centre. 152 of 479 carry a name; the rest sit in desert with no
 *  settlement in or near them, and an unnamed basin is honest where an invented label is not.
 *  The label shows the name only: the distance from that settlement to the outlet belongs on the
 *  basin page, so a name never implies water arrives at the town that gave the basin its name. */
type BasinName = { id: number; name: string; ar: string; ar_t?: string; dist_km: number; via: string }
const NAMES = new Map((basinNames as unknown as BasinName[]).map((n) => [n.id, n]))

/** A point that is actually inside a ring, for a name that has to sit on its basin.
 *  The label used to sit at the nearest village, and for 12 of the 189 that village lies outside the
 *  basin it names — a name printed on a neighbour. This returns the village point when it is inside,
 *  and otherwise the nearest point of a grid inside the polygon to it. */
function interiorPoint(rings: [number, number][][], lon: number, lat: number): [number, number] {
  const inside = (x: number, y: number) => {
    let r = false
    for (const ring of rings) {
      for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
        const [xi, yi] = ring[i]
        const [xj, yj] = ring[j]
        if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) r = !r
      }
    }
    return r
  }
  if (inside(lon, lat)) return [lon, lat]
  let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity
  for (const ring of rings) for (const [x, y] of ring) {
    if (x < x0) x0 = x
    if (x > x1) x1 = x
    if (y < y0) y0 = y
    if (y > y1) y1 = y
  }
  let best: [number, number] | null = null
  let bestD = Infinity
  const N = 24
  for (let i = 0; i <= N; i++) {
    for (let j = 0; j <= N; j++) {
      const x = x0 + ((i + 0.5) / N) * (x1 - x0)
      const y = y0 + ((j + 0.5) / N) * (y1 - y0)
      if (!inside(x, y)) continue
      const d = (x - lon) ** 2 + (y - lat) ** 2
      if (d < bestD) { bestD = d; best = [x, y] }
    }
  }
  return best ?? [lon, lat]
}

/** One name per shape. Eight names belong to several basins (بئر العبد to six of them, رأس غارب and
 *  العريش and الطور to three): the nearest settlement is the same for neighbours, and six identical
 *  labels on six basins read as a bug. The largest basin of each name carries it on the map; the
 *  others keep their name on their own page. */
const BASIN_LABEL_TEXTS = (() => {
  const t = new Set<string>()
  for (const n of NAMES.values()) {
    t.add(n.ar || n.name)
    t.add(n.name)
  }
  return t
})()

const LABEL_NAME = (() => {
  const byName = new Map<string, { id: number; area: number }>()
  for (const c of centres as unknown as { id: number; a: number }[]) {
    const n = NAMES.get(c.id)
    if (!n) continue
    const key = n.ar || n.name
    const cur = byName.get(key)
    if (!cur || c.a > cur.area) byName.set(key, { id: c.id, area: c.a })
  }
  const keep = new Set([...byName.values()].map((v) => v.id))
  return (id: number) => keep.has(id)
})()
/** Names that sit on a drawn basin. The five detailed wadis are separate markers, not basin names;
 *  counting them made the caption read 194 while the names file held 189. */
const BASIN_IDS = new Set(BASINS.map((b) => b.id))
const NAMED_DRAWN = [...NAMES.keys()].filter((id) => BASIN_IDS.has(id)).length

/** The map's own place names, drawn by us.
 *
 *  The basemap carries no text at all (see the tile layer below), so these are the only country
 *  and sea labels a reader sees, and every one of them is a name the site stands behind. Palestine
 *  is here because the owner's rule is that it shows as Palestine, and a provider's tile cannot be
 *  trusted to print that: Esri's canvas bases print ISRAEL over this exact view, baked into the
 *  pixels, with nothing to override. */
const GEO_LABELS: { ar: string; en: string; lat: number; lon: number; sea?: boolean }[] = [
  { ar: 'البحر المتوسط', en: 'Mediterranean', lat: 32.05, lon: 29.0, sea: true },
  { ar: 'سيناء', en: 'Sinai', lat: 29.6, lon: 33.9 },
  { ar: 'البحر الأحمر', en: 'Red Sea', lat: 24.4, lon: 35.75, sea: true },
]

const AR_NAME: Record<string, string> = {
  'Ras Gharib': 'رأس غارب', Hurghada: 'الغردقة', Safaga: 'سفاجة',
  Quseir: 'القصير', 'Marsa Matruh': 'مرسى مطروح',
}
const nameOf = (n: string, lang: Lang) => (lang === 'ar' ? AR_NAME[n] ?? n : n)

/** Screening thresholds are our own choice, not a published standard, and the method page says so.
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
    title: 'المطر، آخر رصد',
    sub: 'أمطار مرصودة بالأقمار، وقراءة من شبكة النموذج لكل محافظة، وتوقّع 24 ساعة قادمة لكل حوض.',
    govTitle: 'المحافظات · {n}',
    govSub: 'الحرارة والرطوبة والرياح والمطر من القراءة نفسها، عند عاصمة كل محافظة.',
    humWord: 'رطوبة',
    probWord: 'احتمال مطر',
    govPoint: 'قراءة نقطة عند عاصمة كل محافظة على شبكة 0.25 درجة، للـ24 ساعة القادمة، وليست توقّعًا لنطاق.',
    govLoading: 'جارٍ قراءة المحافظات…',
    govErr: 'تعذّرت قراءة المحافظات الآن، ولا تُعرض أرقام قديمة مكانها.',
    fcUnavailable: 'تعذّرت قراءة التوقّع الآن، ولا تُعرض أرقام مكانه.',
    readingLine: 'قراءة النموذج · {t} · {d}',
    cachedMark: 'قراءة قديمة',
    fcTitle: 'التوقّع · 24 ساعة قادمة',
    fcDry: 'لا حوض فوق 0.5 مم من {n} حوضًا · أعلى تراكم {p} مم',
    fcWet: '{k} حوضًا فوق 0.5 مم من {n} · أعلى تراكم {p} مم',
    wadiTitle: 'الأحواض المفصّلة · خمس مدن ساحلية',
    wadiSub: 'تراكم 48 ساعة من 30 نقطة على الأقل داخل كل حوض، وزمن وصول الماء من شكل الحوض.',
    colTown: 'المدينة', colRain: 'متوسط 24+24 ساعة', colLevel: 'المستوى', colTravel: 'وصول الماء', travelPm: 'لو أمطرت · ±40٪',
    quiet: 'هادئ', low: 'منخفض', moderate: 'متوسط', high: 'مرتفع', severe: 'شديد',
    points: 'نقطة', ptsShort: 'نقطة',
    loading: 'جارٍ قراءة المطر…', err: 'تعذّرت القراءة الآن، ولا تُعرض أرقام قديمة مكانها.', retry: 'إعادة المحاولة',
    age: 'قُرئ', ago: 'منذ', min: 'دقيقة',
    keyObs: 'مطر مرصود، لا توقّع · مم/ساعة · خفيف ← غزير · {frame}',
    frameAt: 'إطار {t}، {ago}', frameLatest: 'آخر إطار متاح',
    keyBasin: 'حوض: 24 ساعة قادمة · ○ مدينة',
    play: 'حرّك المطر', pause: 'أوقف', framesLoading: 'تحميل صور المطر · {k} من {n}',
    noFrames: 'لا صورة مطر متاحة الآن · لا نعرض صورة فارغة باسم إطار',
    keyDots: 'النقطة البيضاء: مطر في هذا الإطار · المسها لترى ما يسقط عندها',
    dotScale: 'مقياس الإطار',
    nowcastLabel: 'الساعتان القادمتان · نموذج',
    layerRain: 'مطر مرصود',
    layerRate: 'مطر الآن',
    rateLine: 'مطر الآن · إطار {t}، {ago}',
    layerCloud: 'سحب الآن',
    basinsToggle: 'أحواض',
    govKey: 'محافظة: ٢٤ ساعة قادمة · المسها لترى محطتها',
    cloudLine: 'سحب · إطار {t}، {ago}',
    dotBelow: 'أقل من 0.1',
    mapNote: 'الخريطة: أمطار مرصودة من الأقمار، وأحواض ملوّنة بتوقّع النموذج. لا تُقارن الأرقام رقمًا برقم، ولا يعني بقعة مطر على الصورة أن الرقم بجانبها خطأ: الصورة قمر يرصد سحابة على نحو عشرة كيلومترات في نصف ساعة، والرقم تقدير نموذج لحوض كامل في ساعة؛ أداة مختلفة، وقد يختلفان ولا يكون أيّهما معطوبًا.',
    basinsAll: '{k} منها لها اسم على الخريطة',
    pastWin: '٢٤ ساعة ماضية', nextWin: '٢٤ ساعة قادمة',
    win24: '٢٤ ساعة قادمة', winNow: 'الآن', modelAt: 'تحديث النموذج',
    method: 'الطريقة والحدود',
  },
  en: {
    title: 'Rain · latest observation',
    sub: 'Rain observed by satellite, a model reading for every governorate, and a 24-hour forecast for every basin.',
    govTitle: 'Governorates · {n}',
    govSub: 'Temperature, humidity, wind and rain from the same reading, at each governorate capital.',
    humWord: 'humidity',
    probWord: 'rain chance',
    govPoint: 'A point reading at each governorate capital on a 0.25 degree grid, for the next 24 hours, not a forecast for an area.',
    govLoading: 'Reading the governorates…',
    govErr: 'The governorate reading is unavailable, and nothing stale is shown in its place.',
    fcUnavailable: 'The forecast reading is unavailable, and no figure is shown in its place.',
    readingLine: 'Model reading · {t} · {d}',
    cachedMark: 'older reading',
    fcTitle: 'Forecast · next 24 hours',
    fcDry: 'No basin above 0.5 mm of {n} · highest {p} mm',
    fcWet: '{k} basins above half a millimetre of {n} · highest {p} mm',
    wadiTitle: 'Detailed basins · five coastal towns',
    wadiSub: '48-hour total from at least 30 points inside each basin, and travel time from the basin shape.',
    colTown: 'Town', colRain: 'mean of 24 + 24 h', colLevel: 'Level', colTravel: 'Water arrives', travelPm: 'if it rains · ±40%',
    quiet: 'Quiet', low: 'Low', moderate: 'Moderate', high: 'High', severe: 'Severe',
    points: 'points', ptsShort: 'pts',
    loading: 'Reading rainfall…', err: 'This reading is unavailable, and nothing stale is shown in its place.', retry: 'Try again',
    age: 'read', ago: 'ago', min: 'min',
    keyObs: 'Measured rain, not forecast · mm/h · light ← heavy · {frame}',
    frameAt: 'frame {t}, {ago}', frameLatest: 'latest available frame',
    keyBasin: 'Basin: next 24 h · ○ town',
    play: 'Play the rain', pause: 'Pause', framesLoading: 'Loading the rain frames · {k} of {n}',
    noFrames: 'No rain frame is available now · an empty picture is not shown as a frame',
    keyDots: 'White dot: rain in this frame · tap it to see what is falling there',
    dotScale: 'frame scale',
    nowcastLabel: 'Next two hours · model',
    layerRain: 'rain observed',
    layerRate: 'rain now',
    rateLine: 'rain now · frame {t}, {ago}',
    layerCloud: 'cloud now',
    basinsToggle: 'basins',
    govKey: 'Governorate: next 24 h · tap for its station',
    cloudLine: 'cloud · frame {t}, {ago}',
    dotBelow: 'below 0.1',
    mapNote: 'Map: rain observed by satellite, and basins coloured by the model forecast. They are not compared number for number, and a rain blob on the picture does not mean the figure beside it is wrong: the picture is a satellite seeing cloud about ten kilometres across, every half hour, and the figure is a model estimate for a whole basin over an hour. Different instruments, and they can differ without either being broken.',
    basinsAll: '{k} of them named on the map',
    pastWin: 'past 24 h', nextWin: 'next 24 h',
    win24: 'next 24 h', winNow: 'now', modelAt: 'model update',
    method: 'Method and limits',
  },
}

const CACHE_MS = 30 * 60 * 1000
const CACHE_KEY = 'seoul.precip.v2'

const FRAME_STEP_MS = 30 * 60e3
const FRAME_COUNT = 4
/** Four frames at the data's own half-hour step: two hours of movement, and every frame is loaded
 *  before the loop starts so a frame can never arrive late and blink. Measured 25 Dec 2026 on the
 *  live page: about 30 kB of tiles per frame at a phone viewport and 64 kB at a desktop, so a full
 *  loop is roughly 120 kB on a phone. A GIBS WMS GetMap of the same frame is 3-5 kB, which is why it
 *  was tried first, but its zero-rain area comes back as a faint blue wash rather than transparency
 *  and it painted the whole map blue; the tiles carry real transparency, so the tiles are what the
 *  map draws. */

/** The live readings the page fetches for itself after the first paint (lib/live.ts). A hook, so a
 *  reading that lands while the page is open replaces the file's numbers without a reload. */
function useLive(): LiveState {
  const [s, set] = useState<LiveState>(live())
  useEffect(() => {
    set(live())
    return subscribeLive(() => set({ ...live() }))
  }, [])
  return s
}

/** Every basin's rain, one point per basin at its centre, in one request. 479 points is one call:
 *  measured at 762 kB and 0.26 s on 23 Dec 2026. The five detailed wadis keep their 30-point
 *  sampling below, and the page says which figure is which rather than mixing them silently. */
function useBasinRain(enabled: boolean) {
  const [state, setState] = useState<{ s: 'idle' | 'loading' | 'ok' | 'err'; rows?: PointRain[]; readAt?: string }>({ s: 'idle' })
  useEffect(() => {
    // Only when there is no field to colour from. This one request carries 479 points and about
    // 400 kB, and it used to run on every load beside a grid file that already answered the same
    // question in 5 kB. A phone on a slow connection pays for that twice.
    if (!enabled) return
    let alive = true
    setState({ s: 'loading' })
    fetchPointRain(CENTRES.map((c) => ({ lat: c.lat, lon: c.lon })))
      .then((r) => { if (alive) setState({ s: 'ok', rows: r.rows, readAt: r.readAt }) })
      .catch(() => { if (alive) setState({ s: 'err' }) })
    return () => { alive = false }
  }, [enabled])
  return state
}

function useForecastGrid() {
  const [s, set] = useState<{ g: Reading<ForecastGrid> | null; done: boolean }>({ g: null, done: false })
  useEffect(() => {
    let alive = true
    fetchForecastGrid().then((x) => { if (alive) set({ g: x, done: true }) }).catch(() => { if (alive) set({ g: null, done: true }) })
    return () => { alive = false }
  }, [])
  return s
}

export type GovRow = PointNow & { rain: PointRain | null }

/** One field, one window. The number printed on a governorate row and the colour of the basins over
 *  that governorate are both the 24-hour total from the same grid: the row used to print a
 *  15-minute "now" reading while the map was coloured by the next 24 hours, so a dry row could sit
 *  under a coloured basin and look like a contradiction. */
/** The next two hours at fifteen-minute steps, from the model, not from a satellite. It is the only
 *  thing on the page that is genuinely current for Egypt, and it is labelled as a forecast so it is
 *  never mistaken for the observed frame beside it. */
function useNowcast() {
  const [rows, setRows] = useState<{ t: string; mm: number }[] | null>(null)
  useEffect(() => {
    let alive = true
    const read = () => {
      fetch('https://api.open-meteo.com/v1/forecast?latitude=30.0444&longitude=31.2357&minutely_15=precipitation&forecast_minutely_15=8&timezone=UTC')
        .then((r) => (r.ok ? r.json() : null))
        .then((j) => {
          if (!alive || !j?.minutely_15) return
          const time: string[] = j.minutely_15.time
          const mm: (number | null)[] = j.minutely_15.precipitation
          setRows(time.map((t, i) => ({ t, mm: mm[i] ?? 0 })))
        })
        .catch(() => { /* no strip is better than an invented one */ })
    }
    read()
    const id = window.setInterval(read, 15 * 60 * 1000)
    return () => { alive = false; window.clearInterval(id) }
  }, [])
  return rows
}

function useGovReadings() {
  const [state, setState] = useState<{ s: 'loading' | 'ok' | 'err'; rows?: (GovRow | null)[]; readAt?: string; intervalS?: number; modelTime?: string; source?: string; stale?: boolean; live?: boolean }>({ s: 'loading' })
  const snap = useLive().snapshot
  useEffect(() => {
    let alive = true
    const pts = GOVERNORATES.map((g) => ({ lat: g.lat, lon: g.lon }))
    // The published reading first; a live pair of calls only when the file is missing or stale.
    fetchSnapshot()
      .then((reading) => {
        if (reading) {
          const byId = new Map(reading.v.points.map((p) => [p.id, p]))
          const rows = GOVERNORATES.map((g) => {
            const p = byId.get(g.id)
            return p ? { ...p.now, rain: p.rain } : null
          })
          // A published reading covers the country or it does not. One governorate short is a gap
          // to print as a dash; half of them missing means the file is not the reading it claims
          // to be, and the live call is the better answer.
          if (rows.filter(Boolean).length >= GOVERNORATES.length - 2) {
            if (alive) setState({ s: 'ok', rows, readAt: reading.v.readAt, intervalS: 3600, modelTime: reading.v.modelTime, source: reading.v.source, stale: reading.stale })
            // Older than its window: ask the provider for this same reading, after the paint.
            requestLive('snapshot', reading.ageMs)
            return
          }
        }
        return Promise.all([fetchPointNow(pts), fetchPointRain(pts)])
          .then(([nowRes, rainRes]) => {
            if (!alive) return
            const rows = nowRes.rows.map((n, i) => ({ ...n, rain: rainRes.rows[i] ?? null }))
            setState({ s: 'ok', rows, readAt: nowRes.readAt, intervalS: nowRes.intervalS, modelTime: rainRes.modelTime, source: 'open-meteo', stale: false })
          })
      })
      .catch(() => { if (alive) setState({ s: 'err' }) })
    return () => { alive = false }
  }, [])
  // A reading taken after the file was written wins, and the footer says which one is shown.
  if (snap && (!state.readAt || Date.parse(snap.readAt) > Date.parse(state.readAt))) {
    const byId = new Map(snap.points.map((p) => [p.id, p]))
    const rows = GOVERNORATES.map((g) => {
      const p = byId.get(g.id)
      return p ? { ...p.now, rain: p.rain } : null
    })
    if (rows.filter(Boolean).length >= GOVERNORATES.length - 2) {
      return { s: 'ok' as const, rows, readAt: snap.readAt, intervalS: 3600, modelTime: snap.modelTime, source: snap.source, stale: false, live: true }
    }
  }
  return state
}

function useRain(towns: string[]) {
  const [state, setState] = useState<{ s: 'loading' | 'ok' | 'err'; series?: TownSeries[]; readAt?: string; cached?: boolean; live?: boolean }>({ s: 'loading' })
  const [n, setN] = useState(0)
  const liveWadi = useLive().wadi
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
    // The published file first: the refresh job samples these five basins with the same sampler and
    // writes the series, so a reader is not charged a 150-point live call. The live call is what a
    // build with no file falls back to, and the local cache is what a failed call falls back to.
    fetchWadiSeries()
      .then((w) => {
        if (!alive) return
        if (w) {
          setState({ s: 'ok', series: w.v.series, readAt: w.v.readAt, cached: w.stale })
          try { localStorage.setItem(CACHE_KEY, JSON.stringify({ readAt: w.v.readAt, series: w.v.series, towns })) } catch {}
          requestLive('wadi', w.ageMs)
          return
        }
        return fetchCatchmentRain(towns.map((t) => ({ town: t, ring: TOWNS[t].ring })))
          .then((r) => {
            if (!alive) return
            setState({ s: 'ok', series: r.series, readAt: r.readAt })
            try { localStorage.setItem(CACHE_KEY, JSON.stringify({ readAt: r.readAt, series: r.series, towns })) } catch {}
          })
      })
      .catch(() => {
        if (!alive) return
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
  if (liveWadi && state.s === 'ok' && (!state.readAt || Date.parse(liveWadi.readAt) > Date.parse(state.readAt))) {
    return { ...state, series: liveWadi.series, readAt: liveWadi.readAt, cached: false, live: true, retry: () => setN((x) => x + 1) }
  }
  return { ...state, retry: () => setN((x) => x + 1) }
}

/** Amounts already asked for, by cell. One batched request per new cell, never per dot per frame. */

const fillFor = (mm: number) =>
  mm >= 30 ? '#D2503C' : mm >= 15 ? '#E8913B' : mm >= 5 ? '#E8D45A' : mm >= 0.5 ? '#7ED07E' : '#63B3D0'

export function Monitor({ lang }: { lang: Lang }) {
  const t = COPY[lang]
  const names = Object.keys(TOWNS)
  const rain = useRain(names)
  const gridState = useForecastGrid()
  const grid = gridState.g
  // The per-basin batch is the fallback for a build with no field, not a second opinion on every load.
  const basins = useBasinRain(gridState.done && !grid)
  const govs = useGovReadings()
  useSky()
  const nowcast = useNowcast()
  const skill = useSkill()
  // The animation: the newest frames GIBS really holds, each one confirmed by a tile of its own. The
  // hook walks back from the advertised newest time and keeps only the frames that answer, so the
  // page can never print a frame time over an empty map — which is what it did on 26 December, when
  // one frame of four had not been published yet and the loop waited for all four.
  const { frames: satFrames, state: framesState } = useSatelliteFrames(FRAME_COUNT, FRAME_STEP_MS)
  // A frame whose tiles answer 404 after the probe is dropped here rather than holding the loop.
  const [dropped, setDropped] = useState<string[]>([])
  const frames = useMemo(() => satFrames.filter((t) => !dropped.includes(t)), [satFrames, dropped])
  const frame = frames.length ? frames[frames.length - 1] : null
  const [idx, setIdx] = useState(0)
  // The frame list can shrink under the index: the probe advertises a frame whose tiles are not all
  // published yet, and the confirmation step drops it. An index past the end used to fall back to the
  // probe's own clock, so the legend printed a frame the tiles had never asked for.
  const fi = frames.length ? Math.min(Math.max(idx, 0), frames.length - 1) : -1
  const shownFrame = fi >= 0 ? frames[fi] : null
  const frameLabel = shownFrame
    ? t.frameAt.replace('{t}', stamp(shownFrame, lang)).replace('{ago}', agoWords(Date.now() - Date.parse(shownFrame), lang))
    : t.frameLatest
  const [playing, setPlaying] = useState(false)
  const [ready, setReady] = useState(false)
  const [loadedCount, setLoadedCount] = useState(0)
  const autoStarted = useRef(false)
  // Where it is raining in the frame on screen, and how much. Positions come from the frame's own
  // pixels, which are already on the page: nothing is fetched to place a dot.
  const [dots, setDots] = useState<{ lat: number; lon: number; rate: number }[]>([])
  // A dot is a control, not a label: tapping one opens its reading and it stays open until it is
  // closed, whatever the frame does. Labels that appeared and vanished on their own were the thing
  // he asked to remove.
  // Two observed layers, never mixed: the satellite rain estimate, which runs hours behind, and
  // Meteosat cloud, which is half an hour behind but is cloud and says so. Cloud is opt-in, because
  // its tiles cost about 15 kB each on a connection where that matters.
  const [layer, setLayer] = useState<'rain' | 'cloud' | 'rate'>('rain')
  // The basins are a layer now, not the frame: he asked for Egypt to be drawn by governorate like
  // every other country, and the 479 basins stay one tap away rather than gone.
  const [basinsOn, setBasinsOn] = useState(false)
  const [big, setBig] = useState(false)
  const [cloud, setCloud] = useState<{ layer: string; time: string; ageMinutes: number } | null>(null)
  // A third frame file: the observed rain rate (H-SAF H60B, 15-minute steps, about three quarters of
  // an hour behind), from the same public service. It is a picture with an age, never a reading: that
  // service's legend carries no numbers, so no millimetre figure is taken from it.
  const [rate, setRate] = useState<{ layer: string; style?: string; time: string; ageMinutes: number } | null>(null)
  useEffect(() => {
    let alive = true
    fetch('cloud.json', { cache: 'no-cache' })
      .then((r) => (r.ok ? r.json() : null))
      .then((j) => { if (alive && j?.time) setCloud(j) })
      .catch(() => { /* no cloud layer rather than a guessed frame */ })
    fetch('rain-now.json', { cache: 'no-cache' })
      .then((r) => (r.ok ? r.json() : null))
      .then((j) => { if (alive && j?.time) setRate(j) })
      .catch(() => { /* no rain-rate layer rather than a guessed frame */ })
    return () => { alive = false }
  }, [])

  const [tap, setTap] = useState<{ lat: number; lon: number; rate: number; frame: string | null; near: string | null } | null>(null)
  const dotLayer = useRef<L.LayerGroup | null>(null)
  useEffect(() => {
    setIdx(frames.length ? frames.length - 1 : 0)
    setReady(false)
    setLoadedCount(0)
    setPlaying(false)
  }, [frames])

  // Every frame's tiles are requested up front, at zero opacity, and the loop is not allowed to
  // start until each layer reports its tiles in. Playing while frames were still arriving is exactly
  // what he saw: a frame, a gap, another frame. The layers stay on the map and only their opacity
  // changes, so after the first load a frame can never blink.
  useEffect(() => {
    const m = map.current
    if (!m || !frames.length) return
    let alive = true
    setReady(false)
    setLoadedCount(0)
    for (const t of frames) {
      let layer = rainLayers.current.get(t)
      if (!layer) {
        layer = L.tileLayer(IMERG_TILES(t), {
          maxZoom: 6, opacity: 0, attribution: 'NASA GIBS / GPM IMERG', className: 'imerg', keepBuffer: 1,
          crossOrigin: 'anonymous',
        })
        rainLayers.current.set(t, layer)
        // A frame whose tiles answer 404 is not a frame: drop it and keep the rest.
        layer.on('tileerror', () => {
          if (!alive) return
          rainLayers.current.delete(t)
          const mm = map.current
          if (mm && mm.hasLayer(layer as L.Layer)) mm.removeLayer(layer as L.Layer)
          setDropped((d) => (d.includes(t) ? d : [...d, t]))
        })
      }
      if (!m.hasLayer(layer)) layer.addTo(m)
    }
    // Readiness is read from the tiles themselves. Leaflet's 'load' fires once per layer, so a layer
    // that was already built when this effect ran again never reported, and the counter sat at zero
    // while the tiles were on the map: «0 من 3» beside a picture that had loaded.
    const settled = (l: L.TileLayer) => {
      const c = l.getContainer?.()
      if (!c) return false
      const imgs = Array.from(c.querySelectorAll('img.leaflet-tile')) as HTMLImageElement[]
      if (!imgs.length) return false
      return imgs.every((i) => !i.classList.contains('leaflet-tile-loading'))
    }
    const check = () => {
      if (!alive) return
      let n = 0
      for (const t of frames) {
        const l = rainLayers.current.get(t)
        if (l && settled(l)) n++
      }
      setLoadedCount(n)
      if (n >= frames.length) {
        setReady(true)
        window.clearInterval(tick)
      }
    }
    const tick = window.setInterval(check, 250)
    check()
    // A layer whose tiles never settle must not hold the animation hostage for ever.
    const bail = window.setTimeout(() => { if (alive) setReady(true) }, 15000)
    return () => { alive = false; window.clearInterval(tick); window.clearTimeout(bail) }
  }, [frames])

  // Only the frame on screen is visible.
  useEffect(() => {
    if (!ready) return
    const cur = frames[fi]
    rainLayers.current.forEach((l, k) => l.setOpacity(layer === 'rain' && k === cur ? 0.85 : 0))
  }, [ready, frames, fi, layer])

  // Dots: read the tiles of the frame on screen, keep the cells that carry rain, and ask the provider
  // once for the current amount at those cells (one batched request, cached for the session; no
  // request per point, and none at all when the frame is dry).
  useEffect(() => {
    if (!ready) return
    // A dot is a reading taken from one frame of the observed estimate. Printed over another
    // instrument's picture it is one layer's numbers on another layer's image, which is exactly the
    // disagreement between figure and picture he calls out.
    if (layer !== 'rain') { setDots([]); return }
    const cur = frames[fi]
    if (!cur) return
    const tiles = rainLayers.current.get(cur)
    if (!tiles) return
    const found = new Map<string, { lat: number; lon: number; score: number; best: number; rate: number }>()
    const container = tiles.getContainer()
    for (const img of Array.from(container?.querySelectorAll('img.leaflet-tile') ?? [])) {
      const m = /\/(\d+)\/(\d+)\/(\d+)\.png/.exec(img.getAttribute('src') || '')
      if (!m) continue
      const z = Number(m[1]), ty = Number(m[2]), tx = Number(m[3])
      try {
        const c = document.createElement('canvas')
        c.width = 48
        c.height = 48
        const ctx = c.getContext('2d')
        if (!ctx) continue
        ctx.drawImage(img as HTMLImageElement, 0, 0, 48, 48)
        const d = ctx.getImageData(0, 0, 48, 48).data
        for (let y = 0; y < 48; y++) {
          for (let x = 0; x < 48; x++) {
            const i = (y * 48 + x) * 4
            if (d[i + 3] < 60) continue
            const rate = RATE_LUT[((d[i] >> 3) << 10) | ((d[i + 1] >> 3) << 5) | (d[i + 2] >> 3)]
            // pixel centre -> world -> degrees, one half-degree cell per dot
            const n = Math.pow(2, z)
            const wx = (tx + (x + 0.5) / 48) / n
            const wy = (ty + (y + 0.5) / 48) / n
            const lon = wx * 360 - 180
            const lat = (Math.atan(Math.sinh(Math.PI * (1 - 2 * wy))) * 180) / Math.PI
            const clat = Math.round(lat * 2) / 2
            const clon = Math.round(lon * 2) / 2
            const key = `${clat},${clon}`
            // The dot is drawn at the cell centre, so it carries the reading of the pixel nearest that
            // centre: the number then matches what the picture shows where the dot sits.
            const away = (lat - clat) ** 2 + (lon - clon) ** 2
            const cell = found.get(key)
            if (!cell) found.set(key, { lat: clat, lon: clon, score: 1, best: away, rate })
            else {
              cell.score++
              if (away < cell.best) { cell.best = away; cell.rate = rate }
            }
          }
        }
      } catch {
        /* a tile we cannot read is a tile we do not place a dot from */
      }
    }
    const z = map.current?.getZoom() ?? 5
    const cap = z <= 4 ? 6 : z === 5 ? 9 : z === 6 ? 14 : 20
    const cells = [...found.values()].sort((a, b) => b.score - a.score).slice(0, cap)
    setDots(cells.map((c) => ({ lat: c.lat, lon: c.lon, rate: c.rate })))
  }, [ready, frames, fi, layer])

  // The cloud layer, only while it is the one chosen. EUMETSAT's public WMS answers in EPSG:3857,
  // so it drops into the map like any other tile layer, and it sends CORS headers.
  useEffect(() => {
    const m = map.current
    if (!m || !cloud) return
    if (layer !== 'cloud') {
      if (cloudLayer.current) { m.removeLayer(cloudLayer.current); cloudLayer.current = null }
      return
    }
    if (cloudLayer.current) return
    // `time` is a WMS request parameter, not a Leaflet option, so it goes through the options object
    // untyped: Leaflet appends every option it does not know to the request.
    const opts = {
      layers: cloud.layer,
      format: 'image/png',
      transparent: true,
      version: '1.3.0',
      time: cloud.time,
      opacity: 0.9,
      maxZoom: 8,
      attribution: 'EUMETSAT',
      // Infrared is brightness temperature: cold cloud tops are white, clear ground is near black.
      // Screened over the dark basemap the clear sky disappears and only the cloud shows, so the
      // coast and the borders stay readable underneath it.
      className: 'cloud-tiles',
    } as unknown as L.WMSOptions
    cloudLayer.current = L.tileLayer.wms('https://view.eumetsat.int/geoserver/wms', opts).addTo(m)
  }, [layer, cloud])

  // The observed rain rate, only while it is the one chosen. Same service, same EPSG:3857 answer, and
  // the time comes from the capability document for the same reason the cloud's does: a time the
  // service does not hold comes back as an empty image, not as the nearest frame.
  useEffect(() => {
    const m = map.current
    if (!m || !rate) return
    if (layer !== 'rate') {
      if (rateLayer.current) { m.removeLayer(rateLayer.current); rateLayer.current = null }
      return
    }
    if (rateLayer.current) return
    const opts = {
      layers: rate.layer,
      ...(rate.style ? { styles: rate.style } : {}),
      format: 'image/png',
      transparent: true,
      version: '1.3.0',
      time: rate.time,
      opacity: 1,
      maxZoom: 8,
      // The product's own box. Outside it the service holds nothing, and a request per tile for an
      // empty image is a request the phone pays for.
      bounds: [[-77, -77], [77, 77]],
      // Attribution is a condition of the licence, not decoration.
      attribution: 'EUMETSAT / H-SAF',
      className: 'rate-tiles',
    } as unknown as L.WMSOptions
    rateLayer.current = L.tileLayer.wms('https://view.eumetsat.int/geoserver/wms', opts).addTo(m)
  }, [layer, rate])

  // The dot markers, rebuilt from that state: gone the moment a frame has no rain.
  useEffect(() => {
    const m = map.current
    if (!m) return
    if (!dotLayer.current) {
      dotLayer.current = L.layerGroup().addTo(m)
    }
    const g = dotLayer.current
    g.clearLayers()
    for (const d of dots) {
      const mk = L.marker([d.lat, d.lon], {
        icon: L.divIcon({ className: 'raindot hit', html: '<span></span>', iconSize: [0, 0] }),
        interactive: true,
        keyboard: false,
      })
      mk.on('click', () => {
        let near: string | null = null
        let best = Infinity
        for (const gv of GOVERNORATES) {
          const dx = (gv.lon - d.lon) * 0.87
          const dy = gv.lat - d.lat
          const km = Math.sqrt(dx * dx + dy * dy) * 111
          if (km < best) { best = km; near = lang === 'ar' ? gv.ar : gv.en }
        }
        const exact = frameRateAt(d.lat, d.lon)
        setTap({ lat: d.lat, lon: d.lon, rate: exact ?? d.rate, frame: frames[fi] ?? null, near: best <= 250 ? near : null })
      })
      mk.addTo(g)
    }
  }, [dots])

  // The loop itself: only ever started once every frame is in.
  useEffect(() => {
    if (!playing || frames.length < 2) return
    const id = window.setInterval(() => setIdx((i) => (i + 1) % frames.length), 950)
    return () => window.clearInterval(id)
  }, [playing, frames])

  // Play by itself only where the connection can carry it. On a metered or slow phone the control is
  // there and does nothing until it is pressed.
  useEffect(() => {
    if (autoStarted.current || !ready || frames.length < 2) return
    autoStarted.current = true
    const c = (navigator as unknown as { connection?: { saveData?: boolean; effectiveType?: string } }).connection
    if (!c || (!c.saveData && /4g|3g/.test(c.effectiveType || '4g'))) setPlaying(true)
  }, [ready, frames])

  /** The frame's own rate at one point, read from the tile at its full resolution.
   *  The dot scan reads tiles downsampled to 48x48, which averages a block of about five by five
   *  pixels and softens the colour — that is why a tapped dot could print a smaller number than the
   *  picture shows at that spot. At tap time the tile is already loaded, so one pixel is read
   *  exactly: same pixel, same number. */
  const frameRateAt = (lat: number, lon: number): number | null => {
    const cur = frames[fi]
    const layer = cur ? rainLayers.current.get(cur) : null
    const imgs = Array.from(layer?.getContainer()?.querySelectorAll('img.leaflet-tile') ?? []) as HTMLImageElement[]
    let z: number | null = null
    for (const img of imgs) {
      const m = /\/(\d+)\/(\d+)\/(\d+)\.png/.exec(img.getAttribute('src') || '')
      if (m) { z = Number(m[1]); break }
    }
    if (z === null) return null
    const n = Math.pow(2, z)
    const x = ((lon + 180) / 360) * n
    const y = ((1 - Math.log(Math.tan((lat * Math.PI) / 180) + 1 / Math.cos((lat * Math.PI) / 180)) / Math.PI) / 2) * n
    const tx = Math.floor(x)
    const ty = Math.floor(y)
    const img = imgs.find((i) => (i.getAttribute('src') || '').endsWith(`/${z}/${ty}/${tx}.png`))
    if (!img) return null
    try {
      const c = document.createElement('canvas')
      c.width = 256
      c.height = 256
      const ctx = c.getContext('2d')
      if (!ctx) return null
      ctx.drawImage(img, 0, 0, 256, 256)
      const px = Math.min(255, Math.floor((x - tx) * 256))
      const py = Math.min(255, Math.floor((y - ty) * 256))
      const d = ctx.getImageData(px, py, 1, 1).data
      if (d[3] < 60) return 0
      return RATE_LUT[((d[0] >> 3) << 10) | ((d[1] >> 3) << 5) | (d[2] >> 3)]
    } catch {
      return null
    }
  }


  const el = useRef<HTMLDivElement | null>(null)
  const map = useRef<L.Map | null>(null)
  const basinLayers = useRef<L.Polygon[]>([])
  const settleRef = useRef<(() => void) | null>(null)
  const basinGroup = useRef<L.LayerGroup | null>(null)
  const basinLabelGroup = useRef<L.LayerGroup | null>(null)
  const govGroup = useRef<L.LayerGroup | null>(null)
  const townLayers = useRef<L.Polygon[]>([])
  const labels = useRef<{ marker: L.Marker; area: number; at: L.LatLng }[]>([])
  const geoLabels = useRef<{ marker: L.Marker; at: L.LatLng }[]>([])
  const rainLayers = useRef<Map<string, L.TileLayer>>(new Map())
  const cloudLayer = useRef<L.TileLayer.WMS | null>(null)
  const rateLayer = useRef<L.TileLayer.WMS | null>(null)

  // Basins: every one drawn. Colour arrives later, from the forecast.
  useEffect(() => {
    if (!el.current || map.current) return
    const m = L.map(el.current, { zoomControl: false, attributionControl: true, scrollWheelZoom: false, preferCanvas: true })
    // Leaflet 1.9.4 prefixes the attribution line with its own inline SVG flag and the word "Leaflet".
    // On this page that lands between two real credits as a small blue-and-yellow glyph nobody can read
    // and nothing explains. The prefix goes; every credit that stays is one a data licence requires.
    m.attributionControl?.setPrefix(false)
    L.control.zoom({ position: 'topright' }).addTo(m)
    // Pane order is the reading order: the basins first, the governorates over them, so the drawn
    // unit of the page is never hidden under the layer behind it.
    basinGroup.current = L.layerGroup().addTo(m)
    basinLabelGroup.current = L.layerGroup().addTo(m)
    govGroup.current = L.layerGroup().addTo(m)
    m.fitBounds([[21.9, 24.6], [32.4, 36.4]])
    // A pane of its own, under the basins: the rain is a backdrop, and a backdrop that paints over
    // the basin outlines and their names is not a backdrop.

    // A base with no text on it. Every country name a reader sees is one we drew ourselves, so the
    // map cannot print a name the site does not stand behind. Esri's canvas bases bake their labels
    // into the tiles - World_Dark_Gray_Base prints ISRAEL over this exact view - and a tile is
    // pixels, not a layer, so there is nothing to override. World_Imagery carries no place names at
    // all; the CSS darkens it so it sits under the overlays instead of competing with them.
    L.tileLayer('https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}', {
      maxZoom: 8, attribution: '© Esri, Maxar, Earthstar Geographics', className: 'base',
    }).addTo(m)
    // The rain layer is added by the frame effects below, one frame at a time.


    // Egypt's governorates carry their names the way every other country's provinces do: on the
    // polygon, in Arabic, largest first, dropped when they would land on a name already placed. The
    // names go into the same declutter list as the basin names, so switching the basins on cannot
    // print two names in one place.
    for (const g of GOV_GEOM.govs as { id: number; name_ar: string; name_en: string; rings: number[][][] }[]) {
      const pt = (GOVS as { id: number; ar: string; en: string; lat: number; lon: number }[]).find((x) => x.id === g.id)
      if (!pt) continue
      const xs = g.rings.flat().map((q) => q[0])
      const ys = g.rings.flat().map((q) => q[1])
      const area = (Math.max(...xs) - Math.min(...xs)) * (Math.max(...ys) - Math.min(...ys)) * 12300
      const marker = L.marker([pt.lat, pt.lon], {
        icon: L.divIcon({ className: 'govlabel', html: `<span>${lang === 'ar' ? g.name_ar : g.name_en}</span>`, iconSize: [0, 0] }),
        interactive: false,
      }).addTo(m)
      labels.current.push({ marker, area, at: L.latLng(pt.lat, pt.lon) })
    }

    // The five detailed wadis are level-8 basins, drawn from their own boundary on top of the
    // level-7 national layer: a name has to sit on the shape it names, not on a coarser polygon
    // that happens to contain it.
    const townPolys: L.Polygon[] = []
    for (const [name, town] of Object.entries(TOWNS)) {
      const ring = town.ring.map(([x, y]) => [y, x]) as [number, number][]
      // The five detailed wadis are not drawn as a second layer any more. Their level-8 rings sit on
      // top of the level-7 basins that contain them, so every one of the five was drawn twice — which
      // is the double coverage he could see. The town keeps its name and its page; the map draws one
      // set of basins, once.
      const c = ring.reduce((a, p) => [a[0] + p[0] / ring.length, a[1] + p[1] / ring.length], [0, 0]) as [number, number]
      // A town whose name is also a basin name would print that name twice on the same map — three of
      // the five did (رأس غارب, الغردقة, القصير), which is the repetition he saw. The basin already
      // carries the name, so the town does not repeat it.
      if (BASIN_LABEL_TEXTS.has(nameOf(name, lang))) continue
      const marker = L.marker(c, {
        icon: L.divIcon({ className: 'basinlabel', html: `<span>${nameOf(name, lang)}</span>`, iconSize: [0, 0] }),
        interactive: false,
      }).addTo(m)
      labels.current.push({ marker, area: town.area_km2, at: L.latLng(c) })
    }
    townLayers.current = townPolys

    // The map's own names last, so they paint above the basin labels: the basemap carries no text,
    // and a country name that a basin label can cover is a name the reader may not see.
    for (const g of GEO_LABELS) {
      const marker = L.marker([g.lat, g.lon], {
        icon: L.divIcon({ className: `geolabel${g.sea ? ' sea' : ''}`, html: `<span>${lang === 'ar' ? g.ar : g.en}</span>`, iconSize: [0, 0] }),
        interactive: false, keyboard: false,
      }).addTo(m)
      geoLabels.current.push({ marker, at: L.latLng(g.lat, g.lon) })
    }

    const declutter = () => {
      const size = m.getSize()
      if (!size.x) return
      const boxes: { l: number; t: number; r: number; b: number }[] = []
      // Country and sea names are placed first and never nudged: they are few, they are the frame a
      // reader needs to know where they are looking, and they used to be exempt from the declutter
      // entirely, which is why مصر and سيناء and البحر الأحمر piled on top of each other when he
      // zoomed out.
      const boxOf = (node: HTMLElement | null, w: number, cx: number, cy: number) => ({
        l: cx - w / 2 - 2,
        r: cx + w / 2 + 2,
        t: cy - 8,
        b: cy + 8,
      })
      for (const g of geoLabels.current) {
        const node = g.marker.getElement() as HTMLElement | null
        const inner = node?.firstElementChild as HTMLElement | null
        const w = inner?.getBoundingClientRect().width || 0
        const p = m.latLngToContainerPoint(g.at)
        if (!w || p.x - w / 2 < 2 || p.x + w / 2 > size.x - 2 || p.y - 8 < 2 || p.y + 8 > size.y - 2) { g.marker.setOpacity(0); continue }
        const box = boxOf(inner, w, p.x, p.y)
        if (boxes.some((b) => !(box.b <= b.t || b.b <= box.t || box.r <= b.l || box.l >= b.r))) { g.marker.setOpacity(0); continue }
        boxes.push(box)
        g.marker.setOpacity(1)
      }
      // A name belongs on its shape, so a nudge is capped at ~25 px: enough to clear a neighbour
      // along that coast at the default zoom, never enough to land on a different basin.
      const cap = m.getZoom() <= 5 ? 8 : m.getZoom() === 6 ? 14 : 40
      let placedCount = 0
      for (const l of [...labels.current].sort((a, b) => b.area - a.area)) {
        const node = l.marker.getElement() as HTMLElement | null
        const inner = node?.firstElementChild as HTMLElement | null
        const w = inner?.getBoundingClientRect().width || inner?.scrollWidth || 0
        // A name only goes on a shape big enough to carry it: at the national view that is the
        // large basins, and the small ones earn their label as the reader zooms in.
        const mpp = (156543.03392 * Math.cos((l.at.lat * Math.PI) / 180)) / Math.pow(2, m.getZoom())
        const across = Math.sqrt(l.area * 1e6) / mpp
        if (across < 10) { l.marker.setOpacity(0); continue }
        const base = m.latLngToContainerPoint(l.at)
        // A name half off the edge is a name he cannot read and cannot move: hide it instead of
        // printing a clipped fragment against the frame.
        if (!w || base.x - w / 2 < 2 || base.x + w / 2 > size.x - 2 || base.y - 8 < 2 || base.y + 8 > size.y - 2) {
          l.marker.setOpacity(0)
          continue
        }
        // A name belongs on its own basin, so it is never moved: moving it with setLatLng pinned the
        // offset in geography rather than in pixels, and the same 8 px nudge at zoom 5 became a
        // quarter of a degree at zoom 4 — which is what he saw as names drifting onto other basins
        // when he zoomed out. The label either fits where its basin is or it waits for a closer zoom.
        if (placedCount >= cap) { l.marker.setOpacity(0); continue }
        const box = boxOf(inner, w, base.x, base.y)
        if (boxes.some((b) => !(box.b <= b.t || b.b <= box.t || box.r <= b.l || box.l >= b.r))) {
          l.marker.setOpacity(0)
          continue
        }
        boxes.push(box)
        l.marker.setOpacity(1)
        placedCount++
      }

      // The placement above decides where a name would like to go; this decides what a reader
      // actually sees. It reads the boxes the browser has really laid out, in one coordinate space,
      // and drops any name that would touch one already accepted — so no pair of names can overlap
      // on screen whatever the placement pass concluded.
      const origin = m.getContainer().getBoundingClientRect()
      const seen: { l: number; t: number; r: number; b: number }[] = []
      const keep = (marker: L.Marker, node: HTMLElement | null) => {
        if (!node) return false
        const r = node.getBoundingClientRect()
        const box = { l: r.left - origin.left, t: r.top - origin.top, r: r.right - origin.left, b: r.bottom - origin.top }
        if (box.r - box.l < 2 || box.b - box.t < 2) return false
        if (seen.some((b) => !(box.b <= b.t || b.b <= box.t || box.r <= b.l || box.l >= b.r))) return false
        seen.push(box)
        return true
      }
      for (const g of geoLabels.current) {
        const node = g.marker.getElement() as HTMLElement | null
        const inner = node?.firstElementChild as HTMLElement | null
        if (Number(node?.style.opacity ?? 1) === 0) continue
        if (!keep(g.marker, inner)) g.marker.setOpacity(0)
      }
      for (const l of [...labels.current].sort((a, b) => b.area - a.area)) {
        const node = l.marker.getElement() as HTMLElement | null
        const inner = node?.firstElementChild as HTMLElement | null
        if (Number(node?.style.opacity ?? 1) === 0) continue
        if (!keep(l.marker, inner)) l.marker.setOpacity(0)
      }
    }
    // One pass is not enough. Leaflet finishes moving markers after `zoomend`, and a label's own
    // width is only final once the webfont is in: a single pass measured with the fallback font
    // leaves neighbours overlapping by a few pixels (measured on the live page: two pairs at zoom 6,
    // three at zoom 7). So the declutter re-runs across the settle, and the last pass is the one
    // that decides what a reader sees.
    const settleTimers: number[] = []
    const settle = () => {
      declutter()
      settleTimers.forEach((x) => window.clearTimeout(x))
      settleTimers.length = 0
      for (let i = 1; i <= 8; i++) settleTimers.push(window.setTimeout(declutter, i * 220))
    }
    // The basin outlines arrive after this effect has run, so their names need the same pass.
    settleRef.current = settle
    // Neighbours now share their boundary coordinates exactly, so no seam has to be covered by a
    // stroke. The line only thickens a little at close zoom, where a hairline outline disappears
    // under a phone's pixel grid, and the fill firms up so a basin reads as an area and not an
    // outline.
    const restyle = () => {
      const z = m.getZoom()
      const close = z >= 7
      for (const p of basinLayers.current) {
        p.setStyle({
          weight: close ? 1.2 : 0.75,
          opacity: close ? 0.7 : 0.62,
          fillOpacity: close ? 0.14 : 0.1,
        })
      }
    }
    m.on('zoomend', restyle)
    restyle()
    m.on('zoomend resize moveend', settle)
    const timers = [window.setTimeout(settle, 80), window.setTimeout(settle, 700)]
    map.current = m
    return () => {
      timers.forEach((x) => window.clearTimeout(x))
      settleTimers.forEach((x) => window.clearTimeout(x))
      labels.current = []
      geoLabels.current = []
      basinLayers.current = []
      rainLayers.current.clear()
      m.remove()
      map.current = null
    }
  }, [])

  // The basin outlines are 245 kB of geometry that most visits never look at: the layer is off by
  // default, so the file is asked for the first time the reader switches «أحواض» on, and never
  // before. The page keeps the ids and the areas, which the numbers need; the shapes wait.
  const [rings, setRings] = useState<[number, number][][][] | null>(null)
  const [ringsErr, setRingsErr] = useState(false)
  useEffect(() => {
    if (!basinsOn || rings || ringsErr) return
    let alive = true
    fetch('basins-eg.json', { cache: 'force-cache' })
      .then((r) => (r.ok ? r.json() : null))
      .then((j) => { if (alive) { if (j?.basins) setRings(j.basins); else setRingsErr(true) } })
      .catch(() => { if (alive) setRingsErr(true) })
    return () => { alive = false }
  }, [basinsOn, rings, ringsErr])

  // The shapes are drawn once they arrive, in the same order as BASINS, so the colour pass below
  // finds each polygon at its basin's index. The names go on with them, because a name is placed
  // inside its own basin and that needs the shape.
  useEffect(() => {
    const m = map.current
    if (!m || !rings || basinLayers.current.length) return
    const close = m.getZoom() >= 7
    const polys: L.Polygon[] = rings.map((rs, i) => {
      const ringsXY = rs.map((r) => r.map(([x, y]) => [y, x] as [number, number]))
      const p = L.polygon(ringsXY, {
        color: '#7E9BA8',
        weight: close ? 1.2 : 0.75,
        opacity: close ? 0.7 : 0.62,
        fillColor: '#63B3D0',
        fillOpacity: close ? 0.14 : 0.1,
        interactive: true,
      }).addTo(basinGroup.current as L.LayerGroup)
      p.on('click', () => { location.hash = `b=${BASINS[i].id}` })
      return p
    })
    basinLayers.current = polys
    for (const c of CENTRES) {
      const n = NAMES.get(c.id)
      if (!n) continue
      if (!LABEL_NAME(c.id)) continue
      const label = lang === 'ar' ? n.ar || n.name : n.name
      const idx = BASINS.findIndex((b) => b.id === c.id)
      const shape = idx >= 0 ? rings[idx] : null
      const [lon, lat] = shape ? interiorPoint(shape, c.lon, c.lat) : [c.lon, c.lat]
      const marker = L.marker([lat, lon], {
        icon: L.divIcon({ className: 'basinlabel', html: `<span>${label}</span>`, iconSize: [0, 0] }),
        interactive: false,
      }).addTo(basinLabelGroup.current as L.LayerGroup)
      labels.current.push({ marker, area: c.a, at: L.latLng(lat, lon) })
    }
    settleRef.current?.()
  }, [rings, lang])

  // Colour every basin by its own next-24-hour total. The grid is the first source, because it is
  // one field for the whole country and it is a file the refresh job writes; the live per-basin
  // batch is the fallback for a build with no grid file. Either source colours the whole map, so a
  // provider that is refusing live calls does not blank a map whose field is sitting on disk.
  useEffect(() => {
    const polys = basinLayers.current
    if (!polys.length || (basins.s !== 'ok' && !grid)) return
    BASINS.forEach((b, i) => {
      const gv = grid ? gridValueAt(grid.v, CENTRES[i].lat, CENTRES[i].lon) : null
      const mm = gv ?? basins.rows?.[i]?.next ?? null
      if (mm === null) return
      polys[i].setStyle({
        fillColor: fillFor(mm),
        fillOpacity: mm >= 0.5 ? 0.55 : 0.06,
        color: '#5E7A85',
      })
    })
  }, [basins.s, grid, rings])

  // The five detailed basins take their colour from their own 30-point series, the same number
  // their row in the table shows.
  useEffect(() => {
    if (rain.s !== 'ok' || !rain.series) return
    const names = Object.keys(TOWNS)
    townLayers.current.forEach((p, i) => {
      const row = rain.series!.find((r) => r.town === names[i])
      if (!row) return
      p.setStyle({ fillColor: fillFor(row.mean), fillOpacity: row.mean >= 0.5 ? 0.6 : 0.12 })
    })
  }, [rain.s])

  const rows = (rain.series ?? []).slice().sort((a, b) => b.mean - a.mean)
  const worst = rows.length ? rows[0].mean : 0
  const pastMax = rows.length ? Math.max(...rows.map((r) => r.past)) : 0
  const nextMax = rows.length ? Math.max(...rows.map((r) => r.next)) : 0
  const basinPast = pastMax.toFixed(2)
  const basinNext = nextMax.toFixed(2)

  // The national line: how many basins are above half a millimetre, and the highest. It reads the
  // same field the map colours by, and says so plainly when neither the grid nor the live batch
  // answered - a failed read is not a dry country.
  const basinMm = BASINS.map((b, i) => {
    const gv = grid ? gridValueAt(grid.v, CENTRES[i].lat, CENTRES[i].lon) : null
    return gv ?? basins.rows?.[i]?.next ?? null
  })
  const haveBasin = basinMm.filter((v): v is number => v !== null)
  const basinMax = haveBasin.length ? Math.max(...haveBasin) : 0
  const basinWet = haveBasin.filter((v) => v >= 0.5).length
  const fcLine = !haveBasin.length
    ? t.fcUnavailable
    : (basinWet ? t.fcWet : t.fcDry).replace('{k}', String(basinWet)).replace('{n}', String(CENTRES.length)).replace('{p}', basinMax.toFixed(1))

  // One row per governorate, in the order the file lists them. A governorate the reading does not
  // cover keeps its row and prints a dash: a name missing from a list of 27 looks like a mistake.
  type GovLine = { g: Gov; mm: number | null; win: 'next' | 'now' | null; temp?: number; hum?: number; wind?: number; prob?: number | null }
  const govLines: GovLine[] = GOVERNORATES.map((g, i) => {
    const r = govs.rows?.[i]
    if (!r) return { g, mm: null, win: null }
    const gv = grid ? gridValueAt(grid.v, g.lat, g.lon) : null
    const mm = gv ?? (r.rain ? r.rain.next : r.precip)
    return { g, mm, win: r.rain ? 'next' : 'now', temp: r.temp, hum: r.hum, wind: r.wind, prob: r.rain?.prob ?? null }
  })
  const govSorted = govLines.slice().sort((a, b) => ((b.mm ?? -1) - (a.mm ?? -1))
    || (lang === 'ar' ? a.g.ar.localeCompare(b.g.ar, 'ar') : a.g.en.localeCompare(b.g.en)))

  // The governorates, drawn: each one filled by its own next-24-hour total, the same number its row
  // prints, so the picture and the list cannot disagree. The basins keep their own numbers under it.
  useEffect(() => {
    const g = govGroup.current
    const m = map.current
    if (!g || !m) return
    g.clearLayers()
    for (const line of govLines) {
      const geom = (GOV_GEOM.govs as { id: number; rings: number[][][] }[]).find((x) => x.id === line.g.id)
      if (!geom) continue
      const rings = geom.rings.map((r) => r.map(([x, y]) => [y, x] as [number, number]))
      const mm = line.mm
      L.polygon(rings, {
        color: '#A8C0C8',
        weight: 0.9,
        opacity: 0.85,
        fillColor: mm === null ? '#0E1210' : fillFor(mm),
        fillOpacity: mm === null ? 0 : mm >= 0.5 ? 0.32 : 0.05,
      }).addTo(g)
    }
  }, [grid, govs])

  // The basin layer, on and off. Off is the default: the page's drawn unit is the governorate.
  useEffect(() => {
    const m = map.current
    if (!m) return
    for (const g of [basinGroup.current, basinLabelGroup.current]) {
      if (!g) continue
      if (basinsOn && !m.hasLayer(g)) g.addTo(m)
      if (!basinsOn && m.hasLayer(g)) m.removeLayer(g)
    }
  }, [basinsOn])

  const tt = new Map((travel as { name: string; tc_min: number }[]).map((x) => [x.name, x.tc_min]))
  const hrs = (m: number) => (m / 60).toFixed(1)

  return (
    <section className="monitor">
      <div className="mon-head">
        <h2>{t.title}</h2>
      </div>

      {/* The national line comes before anything else on the page: where it is raining, and how
          much, is the question this site exists to answer. */}

      <div className="mon-grid">
        <div className="mapwrap">
          <div ref={el} className={`map${big ? ' expanded' : ''}`} />
          {tap && (
            <div className="tapbox" role="dialog" aria-live="polite">
              <span className="tv" dir="ltr">{tap.rate === 0
                ? t.dotBelow
                : <>{((tap.rate / 10) / 2).toFixed(1)}<small> mm</small></>}</span>
              <span className="ts">
                <span dir={lang === 'ar' ? 'rtl' : 'ltr'}>{tap.frame ? stamp(tap.frame, lang) : ''}</span>
                <br />
                <span dir="ltr">{tap.near ?? `${tap.lat.toFixed(2)}, ${tap.lon.toFixed(2)}`}</span>
                {' · '}
                <span dir="rtl">{t.dotScale}</span>
              </span>
              <button className="tx" onClick={() => setTap(null)} aria-label={lang === 'ar' ? 'إغلاق' : 'close'}>×</button>
            </div>
          )}
        </div>
        <div className="maplegend">
          <div className="mkswitch" role="group">
            <button className={layer === 'rain' ? 'on' : ''} onClick={() => setLayer('rain')}>{t.layerRain}</button>
            {rate && <button className={layer === 'rate' ? 'on' : ''} onClick={() => setLayer('rate')}>{t.layerRate}</button>}
            {cloud && <button className={layer === 'cloud' ? 'on' : ''} onClick={() => setLayer('cloud')}>{t.layerCloud}</button>}
          </div>
          <p className="mk-obs">{layer === 'rain'
            ? (fi >= 0 ? t.keyObs.replace('{frame}', frameLabel) : '')
            : layer === 'rate'
              ? rate ? t.rateLine.replace('{t}', stamp(rate.time, lang)).replace('{ago}', agoWords(Date.now() - Date.parse(rate.time), lang)) : ''
              : cloud ? t.cloudLine.replace('{t}', stamp(cloud.time, lang)).replace('{ago}', agoWords(Date.now() - Date.parse(cloud.time), lang)) : ''}</p>
          {layer === 'rain' && <p className="mk-cover">{t.keyDots}</p>}
          {layer === 'rain' && frames.length > 1 && !ready && <p className="mk-cover">{t.framesLoading.replace('{k}', String(loadedCount)).replace('{n}', String(frames.length))}</p>}
          {layer === 'rain' && framesState === 'none' && <p className="mk-cover stale">{t.noFrames}</p>}
          {layer === 'rain' && frames.length > 1 && ready && (
            <button className="mk-play" onClick={() => setPlaying((p) => !p)} aria-pressed={playing}>
              <span aria-hidden="true">{playing ? '❙❙' : '▶'}</span> {playing ? t.pause : t.play}
            </button>
          )}
          <div className="mkswitch mt" role="group">
            <button className={basinsOn ? 'on' : ''} onClick={() => setBasinsOn((v) => !v)} aria-pressed={basinsOn}>{t.basinsToggle}</button>
            <button className={big ? 'on' : ''} onClick={() => setBig((v) => !v)} aria-pressed={big} aria-label={lang === 'ar' ? 'تكبير الخريطة' : 'expand the map'}>{big ? (lang === 'ar' ? 'تصغير' : 'shrink') : (lang === 'ar' ? 'تكبير' : 'expand')}</button>
          </div>
          <div className={`mk-ramp${layer === 'rate' ? ' rate' : ''}`} aria-hidden="true"><i /><i /><i /><i /><i /></div>
          {layer === 'rate' && <p className="mk-credit" dir="ltr">EUMETSAT / H-SAF</p>}
          {nowcast && nowcast.length > 0 && (
            <div className="nowcast">
              <span className="nc-k">{t.nowcastLabel}</span>
              <span className="nc-bars" aria-hidden="true">
                {nowcast.map((r) => (
                  <i key={r.t} style={{ height: `${Math.max(2, Math.min(18, r.mm * 14))}px` }} title={`${r.t}Z · ${r.mm} mm`} />
                ))}
              </span>
              <span className="nc-v" dir="ltr">{nowcast.reduce((a, r) => a + r.mm, 0).toFixed(1)} mm</span>
            </div>
          )}
          {basinsOn && <p className="mk-cover">{t.keyBasin}</p>}
          {basinsOn && <p className="map-cap">{fcLine}{' '}<span dir="ltr">·</span> {t.basinsAll.replace('{n}', String(BASINS.length)).replace('{k}', String(NAMED_DRAWN))}</p>}
          {grid && (
            <p className={`map-cap reading${grid.stale ? ' stale' : ''}`}>
              {t.readingLine.replace('{t}', stamp(grid.v.readAt, lang)).replace('{d}', agoWords(grid.ageMs, lang))}
              {grid.stale ? ` · ${t.cachedMark}` : ''}
            </p>
          )}
          {skill.recent && skill.at && skill.file && (
            <>
              <p className={`map-cap acc${skill.stale ? ' stale' : ''}`}>
                {skillLine(lang, skill.recent, skill.file.thresholdMm, skill.at.toISOString().slice(0, 10))}
              </p>
              <p className="map-cap acc-caveat">{skillCaveat(lang, skill.file.ratioP99)}</p>
            </>
          )}
        </div>
        <div className="rank">
          <h3 className="rank-h">{t.govTitle.replace('{n}', String(GOVERNORATES.length))}</h3>
          <p className="rank-sub">{t.govSub}</p>
          {govs.s === 'ok' && govs.modelTime && (
            <p className="map-cap reading">
              {t.readingLine.replace('{t}', stamp(govs.modelTime, lang)).replace('{d}', agoWords(Date.now() - Date.parse(govs.modelTime), lang))}
              {govs.stale ? ` · ${t.cachedMark}` : ''}
            </p>
          )}
          {govs.s === 'loading' && <p className="state">{t.govLoading}</p>}
          {govs.s === 'err' && <p className="state">{t.govErr}</p>}
          {govs.s === 'ok' && (
            <ul className="govlist">
              {govSorted.map((r) => (
                <li key={r.g.id} className={r.mm !== null && r.mm > 0 ? 'wet' : ''}>
                  <span className="gname">{lang === 'ar' ? r.g.ar : r.g.en}</span>
                  {/* One value per item, each carrying its own name, so a row that cannot hold them
                      all beside the region name puts them on the next line instead of pushing the
                      page sideways. At 320 px with the browser at 130% text that is what happens;
                      at 412 px at normal size they stay on one line beside the name. */}
                  <span className="grain" dir="ltr">{r.mm === null || r.win === null
                    ? '—'
                    : <>{r.mm.toFixed(1)}<small> mm · {r.win === 'next' ? t.win24 : t.winNow}</small></>}</span>
                  <span className="grest" dir="ltr">{r.temp === undefined || r.hum === undefined || r.wind === undefined
                    ? '—'
                    : `${r.temp.toFixed(1)}° · ${t.humWord} ${Math.round(r.hum)}${lang === 'ar' ? '٪' : '%'}${r.prob !== null && r.prob !== undefined ? ` · ${t.probWord} ${Math.round(r.prob)}${lang === 'ar' ? '٪' : '%'}` : ''} · ${Math.round(r.wind)} km/h`}</span>
                </li>
              ))}
            </ul>
          )}
          <p className="mon-src">{t.age}: {govs.readAt ? stamp(govs.readAt, lang) : '—'}{govs.modelTime ? ` · ${t.modelAt}: ${stamp(govs.modelTime, lang)}` : ''}{govs.stale ? ` · ${t.cachedMark}` : ''} · {GOVERNORATES.length} {lang === 'ar' ? 'محافظة' : 'governorates'}</p>
          <p className="map-cap gov-point">{t.govPoint}</p>
        </div>
      </div>

      {/* The wadi warning speaks only about places the data supports: a settlement in a small, steep
          catchment. It is not the Delta and it is not Cairo, and its heading says what it covers. */}
      <WadiWatch lang={lang} />

      <p className="mon-more"><a href="#page=method">{t.method}</a></p>
    </section>
  )
}
