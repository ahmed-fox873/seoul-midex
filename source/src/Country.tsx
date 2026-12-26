/** One country, loaded on its own.

 *  Egypt has the whole page: wadis, travel times, the hindcast, the basin pages. Every other country
 *  gets this: its own provinces with the provider's reading for each one, its own basins drawn under
 *  them, and the same two satellite layers the Egyptian map has where the satellite actually covers
 *  the country. Nothing here is loaded until a country is chosen, and nothing for another country is
 *  loaded at all — that is the point of the country list.

 *  The rules it keeps, which are the page's rules:
 *   1. Every number carries the time it was read and its age. A province row with no reading prints
 *      a dash, never a zero.
 *   2. A layer that is not built for a country says so in one line. No placeholder, no guessed grid.
 *   3. The map draws only what this country's bundle contains. Provinces come from Natural Earth
 *      admin-1, basins from HydroBASINS level 6, and the file each one came from is named in the
 *      bundle itself.
 *   4. Weight is spent in order of what a reader needs: provinces first (small), their reading
 *      second (one batched request), the basins last (the largest file), so a slow connection sees
 *      the country before it sees the drainage. */

import { useEffect, useMemo, useRef, useState } from 'react'
import L from 'leaflet'
import 'leaflet/dist/leaflet.css'
import { provider, type PointNow, type PointRain } from './lib/weather'
import { metNoSnapshot } from './lib/fallback'
import { agoWords, stamp } from './lib/time'
import { EUMET_BOX, EUMET_WMS, IMERG_TILES, inEumetDisk, useSatelliteFrame } from './lib/sat'

type Lang = 'ar' | 'en'

export type CountryRec = {
  cc: string
  ar: string
  en: string
  bbox: number[]
  units: number
  basins: number
  dropped?: number
  grid?: boolean
  default?: boolean
}

type Unit = { id: string | number; ar: string; en: string; lat: number | null; lon: number | null; rings: number[][][] }
type Basin = { id: number; area: number; rings: number[][][] }

const T = {
  ar: {
    title: 'مطر · {c}',
    sub: 'أمطار مرصودة بالأقمار، وقراءة لكل منطقة، والأحواض التي تصبّ فيها.',
    unitsH: 'المناطق · {n}',
    unitsSub: 'مطر الساعة القادمة ومجموع ٢٤ ساعة، من قراءة واحدة عند مركز كل منطقة.',
    loading: 'جارٍ قراءة المطر…',
    err: 'تعذّرت القراءة الآن، ولا تُعرض أرقام قديمة مكانها.',
    fallback: 'المزوّد الأول رفض الآن، والقراءة تُجلب من ميت نرويج…',
    read: 'قُرئ {t}، {ago}',
    fromMet: '{n} من ميت نرويج',
    noRead: '{n} بلا قراءة',
    none: 'لا قراءة لهذه المنطقة',
    layerObs: 'مطر مرصود',
    layerRate: 'مطر الآن',
    layerCloud: 'سحب الآن',
    obsLine: 'مطر مرصود · إطار {t}، {ago}',
    obsLatest: 'مطر مرصود · آخر إطار متاح',
    rateLine: 'مطر الآن · إطار {t}، {ago}',
    cloudLine: 'سحب · إطار {t}، {ago}',
    credit: 'EUMETSAT / H-SAF',
    basinsLine: 'الأحواض · {n} حوضًا، تصبّ في هذا البلد أو تعبره',
    basinsNone: 'لا أحواض وادٍ لهذا البلد في هذه البيانات · المناطق وقراءتها والأمطار المرصودة على الخريطة تبقى كما هي.',
    basinsDropped: 'أُسقط {n} من أصغرها ليبقى حجم الخريطة محتملًا',
    basinsLoading: 'جارٍ رسم الأحواض…',
    gridNone: 'نموذج هذا البلد لم يُبنَ بعد، فالأرقام هنا قراءة المزوّد لا توقّع النموذج.',
    gridLine: 'النموذج · {t}، {ago}',
    units: 'منطقة',
    scale: 'مم في ٢٤ ساعة',
    expand: 'تكبير', shrink: 'تصغير',
    none2: '—',
  },
  en: {
    title: 'Rain · {c}',
    sub: 'Rain observed by satellite, a reading for every region, and the basins they drain into.',
    unitsH: 'Regions · {n}',
    unitsSub: 'The next hour and the 24-hour total, from one reading at each region centre.',
    loading: 'Reading rainfall…',
    err: 'This reading is unavailable, and nothing stale is shown in its place.',
    fallback: 'The first provider refused; reading from MET Norway…',
    read: 'read {t}, {ago}',
    fromMet: '{n} from MET Norway',
    noRead: '{n} with no reading',
    none: 'no reading for this region',
    layerObs: 'rain observed',
    layerRate: 'rain now',
    layerCloud: 'cloud now',
    obsLine: 'rain observed · frame {t}, {ago}',
    obsLatest: 'rain observed · latest available frame',
    rateLine: 'rain now · frame {t}, {ago}',
    cloudLine: 'cloud · frame {t}, {ago}',
    credit: 'EUMETSAT / H-SAF',
    basinsLine: 'Basins · {n}, draining into or through this country',
    basinsNone: 'No wadi basins for this country in this data · the regions, their readings and the observed rain on the map stay as they are.',
    basinsDropped: '{n} of the smallest left out to keep the map light',
    basinsLoading: 'Drawing the basins…',
    gridNone: 'The model is not built for this country yet, so these are the provider readings, not the model forecast.',
    gridLine: 'model · {t}, {ago}',
    units: 'regions',
    scale: 'mm in 24 h',
    expand: 'expand', shrink: 'shrink',
    none2: '—',
  },
}

/** The same five steps the Egyptian map uses, so a colour means the same thing on both pages. */
const STEPS = [
  { at: 0.5, color: '#63B3D0' },
  { at: 2, color: '#7ED07E' },
  { at: 5, color: '#E8D45A' },
  { at: 10, color: '#E8913B' },
  { at: 20, color: '#D2503C' },
]
const colorFor = (mm: number) => {
  let c = ''
  for (const s of STEPS) if (mm >= s.at) c = s.color
  return c
}

const CACHE_KEY = 'seoul.country.v1'
const TTL_MS = 15 * 60e3
// The source travels with the cached rows: a reading kept from the second provider must not come
// back out of the cache looking like the first provider's.
type Cached = { at: number; rows: ({ now: PointNow; rain: PointRain } | null)[]; src?: 'open-meteo' | 'met-no'; met?: number; none?: number }
const readCache = (cc: string): Cached | null => {
  try {
    const all = JSON.parse(localStorage.getItem(CACHE_KEY) || '{}')
    const v = all[cc]
    return v && Date.now() - v.at < TTL_MS ? v : null
  } catch { return null }
}
const writeCache = (cc: string, v: Cached) => {
  try {
    const all = JSON.parse(localStorage.getItem(CACHE_KEY) || '{}')
    all[cc] = v
    localStorage.setItem(CACHE_KEY, JSON.stringify(all))
  } catch { /* a browser with storage off still shows the reading */ }
}

export function Country({ rec, lang }: { rec: CountryRec; lang: Lang }) {
  const t = T[lang]
  const cc = rec.cc
  const name = lang === 'ar' ? rec.ar : rec.en
  const frame = useSatelliteFrame()

  const [units, setUnits] = useState<{ count: number; units: Unit[] } | null>(null)
  const [basins, setBasins] = useState<{ count: number; dropped?: number; basins: Basin[] } | null>(null)
  const [basinsErr, setBasinsErr] = useState(false)
  const [reading, setReading] = useState<{ rows: ({ now: PointNow; rain: PointRain } | null)[]; at: string } | null>(null)
  const [rState, setRState] = useState<'idle' | 'loading' | 'fallback' | 'ok' | 'err'>('idle')
  const [rSource, setRSource] = useState<'open-meteo' | 'met-no' | null>(null)
  // How much of this page's reading is not from the first provider: filled from the second, and
  // still missing. Both are stated once on the reading line rather than as a column of dashes.
  const [fill, setFill] = useState<{ met: number; none: number }>({ met: 0, none: 0 })
  const [layer, setLayer] = useState<'obs' | 'rate' | 'cloud'>('obs')
  // The map has a bounded height on a phone so the title and the layer bar are on screen with it;
  // this is the reader asking for more, and nothing else changes when they do.
  const [big, setBig] = useState(false)
  const [rainNow, setRainNow] = useState<{ layer: string; style?: string; time: string } | null>(null)
  const [cloud, setCloud] = useState<{ layer: string; time: string } | null>(null)

  const inDisk = inEumetDisk(rec.bbox)

  // 1. the provinces: the smallest file, and the thing the reader came for
  useEffect(() => {
    let alive = true
    setUnits(null); setBasins(null); setBasinsErr(false)
    fetch(`countries/${cc}/units.json`, { cache: 'no-cache' })
      .then((r) => (r.ok ? r.json() : null))
      .then((j) => { if (alive && j?.units) setUnits(j) })
      .catch(() => { /* the state line says the country could not be read */ })
    return () => { alive = false }
  }, [cc])

  // 2. one batched request for every province centre, cached per country for a quarter of an hour
  useEffect(() => {
    if (!units) return
    const asked = units.units.map((u, i) => ({ u, i })).filter(({ u }) => u.lat !== null && u.lon !== null)
    const pts = asked.map(({ u }) => ({ lat: u.lat as number, lon: u.lon as number }))
    if (!pts.length) return
    const cached = readCache(cc)
    if (cached) {
      setReading({ rows: cached.rows, at: new Date(cached.at).toISOString() })
      setRSource(cached.src ?? null)
      setFill({ met: cached.met ?? 0, none: cached.none ?? 0 })
      setRState('ok')
      return
    }
    let alive = true
    setRState('loading')
    const put = (rows: ({ now: PointNow; rain: PointRain } | null)[], at: string, source: 'open-meteo' | 'met-no', met = 0, none = 0) => {
      setReading({ rows, at })
      setRSource(source)
      setFill({ met, none })
      setRState('ok')
      writeCache(cc, { at: Date.now(), rows, src: source, met, none })
    }
    provider.snapshot(pts)
      .then((r) => {
        if (!alive) return
        // The provider answers one object per point, in the order asked; the answer is put back on
        // the unit it belongs to rather than on the row it happens to land in.
        const rows: ({ now: PointNow; rain: PointRain } | null)[] = units.units.map(() => null)
        asked.forEach(({ i }, k) => { if (r.rows[k]) rows[i] = { now: r.rows[k].now, rain: r.rows[k].rain } })
        const miss = asked.filter(({ i }) => !rows[i])
        if (!miss.length) { put(rows, r.readAt, 'open-meteo'); return }
        // Part of the country came back and part did not, so the gaps are asked of the second
        // provider by name and the line says how many of the rows are its readings.
        setRState('fallback')
        metNoSnapshot(miss.map(({ u }) => ({ lat: u.lat as number, lon: u.lon as number })))
          .then((f) => {
            if (!alive) return
            let met = 0
            miss.forEach(({ i }, k) => { if (f.rows[k]) { rows[i] = f.rows[k]; met++ } })
            put(rows, r.readAt, met ? 'met-no' : 'open-meteo', met, rows.filter((x) => !x).length)
          })
          .catch(() => {
            if (!alive) return
            put(rows, r.readAt, 'open-meteo', 0, rows.filter((x) => !x).length)
          })
      })
      // One provider having a bad day is not the country having no weather. MET Norway answers for
      // the same points, one request each, and the reading says which of the two it came from.
      .catch(() => {
        if (!alive) return
        setRState('fallback')
        metNoSnapshot(pts)
          .then((f) => {
            if (!alive) return
            const rows: ({ now: PointNow; rain: PointRain } | null)[] = units.units.map(() => null)
            asked.forEach(({ i }, k) => { if (f.rows[k]) rows[i] = f.rows[k] })
            if (rows.some((x) => x)) put(rows, f.at, 'met-no', rows.filter((x) => x).length, rows.filter((x) => !x).length)
            else setRState('err')
          })
          .catch(() => { if (alive) setRState('err') })
      })
    return () => { alive = false }
  }, [units, cc])

  // 3. the basins, the largest file, fetched only once the provinces are on screen
  useEffect(() => {
    if (!units) return
    let alive = true
    fetch(`countries/${cc}/basins.json`, { cache: 'no-cache' })
      .then((r) => (r.ok ? r.json() : null))
      .then((j) => { if (alive) { if (j?.basins) setBasins(j); else setBasinsErr(true) } })
      .catch(() => { if (alive) setBasinsErr(true) })
    return () => { alive = false }
  }, [units, cc])

  // 4. the two EUMETSAT frame files, only for a country the service covers
  useEffect(() => {
    if (!inDisk) return
    let alive = true
    fetch('rain-now.json', { cache: 'no-cache' }).then((r) => (r.ok ? r.json() : null))
      .then((j) => { if (alive && j?.time) setRainNow(j) }).catch(() => {})
    fetch('cloud.json', { cache: 'no-cache' }).then((r) => (r.ok ? r.json() : null))
      .then((j) => { if (alive && j?.time) setCloud(j) }).catch(() => {})
    return () => { alive = false }
  }, [inDisk])

  const byIndex = useMemo(() => reading?.rows ?? [], [reading])

  const el = useRef<HTMLDivElement | null>(null)
  const map = useRef<L.Map | null>(null)
  const unitLayers = useRef<L.LayerGroup | null>(null)
  const labelLayer = useRef<L.LayerGroup | null>(null)
  const basinLayers = useRef<L.LayerGroup | null>(null)
  const obsLayer = useRef<L.TileLayer | null>(null)
  const rateLayer = useRef<L.TileLayer.WMS | null>(null)
  const cloudLayer = useRef<L.TileLayer.WMS | null>(null)

  // The map, once per country: a new country is a new view, not a layer toggled on the old one.
  useEffect(() => {
    if (!el.current || !rec.bbox) return
    const [w, s, e, n] = rec.bbox
    const m = L.map(el.current, { zoomControl: false, attributionControl: true, scrollWheelZoom: false, preferCanvas: true })
    m.attributionControl?.setPrefix(false)
    L.control.zoom({ position: 'topright' }).addTo(m)
    m.fitBounds([[s, w], [n, e]], { padding: [8, 8] })
    L.tileLayer('https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}', {
      maxZoom: 8, attribution: '© Esri, Maxar, Earthstar Geographics', className: 'base',
    }).addTo(m)
    basinLayers.current = L.layerGroup().addTo(m)
    unitLayers.current = L.layerGroup().addTo(m)
    labelLayer.current = L.layerGroup().addTo(m)
    map.current = m
    return () => { m.remove(); map.current = null }
  }, [cc, rec.bbox])

  // Basins: outlines only. They are the structure the rain runs down, not a second reading.
  useEffect(() => {
    const g = basinLayers.current
    if (!g || !basins) return
    g.clearLayers()
    for (const b of basins.basins) {
      L.polygon(b.rings.map((r) => r.map(([x, y]) => [y, x] as [number, number])), {
        color: '#7E9BA8', weight: 0.6, opacity: 0.38, dashArray: '2 3', fill: false, interactive: false,
      }).addTo(g)
    }
  }, [basins])

  // Provinces: a polygon filled by its own reading, and its name on the polygon.
  useEffect(() => {
    const g = unitLayers.current
    const m = map.current
    if (!g || !m || !units) return
    g.clearLayers()
    units.units.forEach((u, i) => {
      const r = byIndex[i]
      const mm = r?.rain?.next ?? null
      const fill = mm !== null ? colorFor(mm) : ''
      const rings = u.rings.map((ring) => ring.map(([x, y]) => [y, x] as [number, number]))
      L.polygon(rings, {
        color: '#A8C0C8', weight: 0.9, opacity: 0.85,
        fillColor: fill || '#0E1210', fillOpacity: fill ? 0.32 : 0,
      }).addTo(g)
    })
  }, [units, byIndex])

  // A name on every province, unless it would sit on one already placed. Sudan's Darfur states are
  // wide and their centres are close together, so labelling all of them printed five names on top of
  // each other. Largest first, then anything that fits: the names a reader loses are the small ones.
  useEffect(() => {
    const m = map.current
    const g = labelLayer.current
    if (!m || !g || !units) return
    const box = (u: Unit) => {
      const xs = u.rings.flat().map((p) => p[0])
      const ys = u.rings.flat().map((p) => p[1])
      return xs.length ? (Math.max(...xs) - Math.min(...xs)) * (Math.max(...ys) - Math.min(...ys)) : 0
    }
    const ordered = [...units.units].sort((a, b) => box(b) - box(a))
    const place = () => {
      g.clearLayers()
      const taken: { x1: number; y1: number; x2: number; y2: number }[] = []
      for (const u of ordered) {
        if (u.lat === null || u.lon === null) continue
        const txt = lang === 'ar' ? u.ar : u.en
        if (!txt) continue
        const p = m.latLngToContainerPoint([u.lat, u.lon])
        const w = Math.min(110, 10 + txt.length * 5.4)
        const b = { x1: p.x - w / 2, y1: p.y - 18, x2: p.x + w / 2, y2: p.y + 1 }
        if (taken.some((t) => !(b.x2 < t.x1 || b.x1 > t.x2 || b.y2 < t.y1 || b.y1 > t.y2))) continue
        taken.push(b)
        L.marker([u.lat, u.lon], {
          icon: L.divIcon({ className: 'maplabel', html: `<span>${txt}</span>`, iconSize: [0, 0] }),
          interactive: false, keyboard: false,
        }).addTo(g)
      }
    }
    place()
    m.on('zoomend moveend', place)
    return () => { m.off('zoomend moveend', place) }
  }, [units, lang])

  // The satellite layers, one at a time, each only while it is chosen. The layer is rebuilt when the
  // frame time arrives rather than kept from the first render: an IMERG layer created before the
  // probe answered asks GIBS for an empty frame, and the tiles that come back are 404s.
  useEffect(() => {
    const m = map.current
    if (!m) return
    if (obsLayer.current) { m.removeLayer(obsLayer.current); obsLayer.current = null }
    if (rateLayer.current) { m.removeLayer(rateLayer.current); rateLayer.current = null }
    if (cloudLayer.current) { m.removeLayer(cloudLayer.current); cloudLayer.current = null }
    if (layer === 'obs') {
      if (!frame) return
      obsLayer.current = L.tileLayer(IMERG_TILES(frame), {
        maxZoom: 6, opacity: 0.85, attribution: 'NASA GIBS / GPM IMERG', className: 'imerg', keepBuffer: 1,
      }).addTo(m)
      return
    }
    if (layer === 'rate' && rainNow) {
      const opts = {
        layers: rainNow.layer,
        ...(rainNow.style ? { styles: rainNow.style } : {}),
        format: 'image/png', transparent: true, version: '1.3.0', time: rainNow.time,
        opacity: 1, maxZoom: 8, bounds: EUMET_BOX,
        attribution: 'EUMETSAT / H-SAF', className: 'rate-tiles',
      } as unknown as L.WMSOptions
      rateLayer.current = L.tileLayer.wms(EUMET_WMS, opts).addTo(m)
      return
    }
    if (layer === 'cloud' && cloud) {
      const opts = {
        layers: cloud.layer, format: 'image/png', transparent: true, version: '1.3.0', time: cloud.time,
        opacity: 0.9, maxZoom: 8, attribution: 'EUMETSAT', className: 'cloud-tiles',
      } as unknown as L.WMSOptions
      cloudLayer.current = L.tileLayer.wms(EUMET_WMS, opts).addTo(m)
    }
  }, [layer, frame, rainNow, cloud])

  const sorted = useMemo(() => {
    if (!units) return []
    const all = units.units.map((u, i) => ({ u, r: byIndex[i] }))
    // A row with nothing to say is not drawn: the reading line already says how many are missing,
    // and a list of names with an empty number beside each reads as a broken page.
    const shown = rState === 'err' ? all : all.filter(({ r }) => r)
    return shown.sort((a, b) => ((b.r?.rain?.next ?? -1) - (a.r?.rain?.next ?? -1))
      || (lang === 'ar' ? a.u.ar.localeCompare(b.u.ar, 'ar') : (a.u.en || '').localeCompare(b.u.en || '')))
  }, [units, byIndex, lang, rState])

  const line = layer === 'rate' && rainNow
    ? t.rateLine.replace('{t}', stamp(rainNow.time, lang)).replace('{ago}', agoWords(Date.now() - Date.parse(rainNow.time), lang))
    : layer === 'cloud' && cloud
      ? t.cloudLine.replace('{t}', stamp(cloud.time, lang)).replace('{ago}', agoWords(Date.now() - Date.parse(cloud.time), lang))
      : frame
        ? t.obsLine.replace('{t}', stamp(frame, lang)).replace('{ago}', agoWords(Date.now() - Date.parse(frame), lang))
        : t.obsLatest

  return (
    <section className="monitor abroad">
      <div className="mon-head">
        <h2>{t.title.replace('{c}', name)}</h2>
        <p className="mon-sub">{t.sub}</p>
      </div>
      <div className="mon-grid">
        <div className="mapwrap">
          <div ref={el} className={`map${big ? ' expanded' : ''}`} />
        </div>
        <div className="maplegend">
          <div className="mkswitch" role="group">
            <button className={layer === 'obs' ? 'on' : ''} onClick={() => setLayer('obs')}>{t.layerObs}</button>
            {inDisk && rainNow && <button className={layer === 'rate' ? 'on' : ''} onClick={() => setLayer('rate')}>{t.layerRate}</button>}
            {inDisk && cloud && <button className={layer === 'cloud' ? 'on' : ''} onClick={() => setLayer('cloud')}>{t.layerCloud}</button>}
            <button className={big ? 'on' : ''} onClick={() => setBig((v) => !v)} aria-pressed={big} aria-label={t.expand}>{big ? t.shrink : t.expand}</button>
          </div>
          <p className="mk-obs">{line}</p>
          {reading && <p className="mk-cover">{t.read.replace('{t}', stamp(reading.at, lang)).replace('{ago}', agoWords(Date.now() - Date.parse(reading.at), lang))}{rSource === 'met-no' && !fill.met ? ' · MET Norway' : ''}{fill.met ? ` · ${t.fromMet.replace('{n}', String(fill.met))}` : ''}{fill.none ? ` · ${t.noRead.replace('{n}', String(fill.none))}` : ''}</p>}
          <div className="mk-ramp" aria-hidden="true"><i /><i /><i /><i /><i /></div>
          <p className="mk-cover">{t.scale}</p>
          {layer !== 'obs' && <p className="mk-credit" dir="ltr">{t.credit}</p>}
          {basins && basins.count > 0 && <p className="map-cap">{t.basinsLine.replace('{n}', String(basins.count))}{basins.dropped ? ` · ${t.basinsDropped.replace('{n}', String(basins.dropped))}` : ''}</p>}
          {/* A country with no basins is a real case (islands, city states): a heading over an empty
              list looks broken, so it says what it has not got and what still works on the page. */}
          {basins && basins.count === 0 && <p className="map-cap">{t.basinsNone}</p>}
          {!basins && !basinsErr && <p className="map-cap">{t.basinsLoading}</p>}
          {!rec.grid && <p className="map-cap stale">{t.gridNone}</p>}
        </div>
        <div className="rank">
          <h3 className="rank-h">{t.unitsH.replace('{n}', String(units?.count ?? rec.units))}</h3>
          <p className="rank-sub">{t.unitsSub}</p>
          {rState === 'loading' && <p className="state">{t.loading}</p>}
          {rState === 'fallback' && <p className="state">{t.fallback}</p>}
          {rState === 'err' && <p className="state">{t.err}</p>}
          {units && (
            <ul className={`govlist${rState === 'err' ? ' names-only' : ''}`}>
              {sorted.map(({ u, r }) => (
                <li key={u.id} className={r?.rain && r.rain.next > 0 ? 'wet' : ''}>
                  <span className="gname">{lang === 'ar' ? u.ar : u.en}</span>
                  {/* A row with no reading prints its name and nothing else: a column of dashes under
                      a message that already says the reading failed is noise, not information. */}
                  {rState !== 'err' && r && (
                    <>
                      <span className="grain" dir="ltr">
                        {r.rain.next.toFixed(1)}<small> mm{r.rain.prob !== null && r.rain.prob > 0 ? ` · ${Math.round(r.rain.prob)}${lang === 'ar' ? '٪' : '%'}` : ''} · {lang === 'ar' ? '٢٤ ساعة' : '24 h'}</small>
                      </span>
                      <span className="grest" dir="ltr">
                        {Math.round(r.now.temp)}° · {Math.round(r.now.hum)}%
                      </span>
                    </>
                  )}
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>
    </section>
  )
}
