/** Where the satellite layers come from, in one place.

 *  Two services, neither needing an account:
 *   - NASA GIBS carries the IMERG observed rain estimate, about seven hours behind, for the whole
 *     world. It is the only observed rain layer that covers every country on the page.
 *   - EUMETSAT's public EUMETView GeoServer carries two layers inside its disk (77°W to 77°E): the
 *     Meteosat infrared cloud image, about half an hour behind, and H-SAF H60B, the observed rain
 *     rate, about three quarters of an hour behind.
 *
 *  This module exists because the map for a country needs exactly what the map for Egypt needs, and
 *  two copies of a tile template is how a layer ends up asking for a frame that does not exist. */

import { useEffect, useState } from 'react'

/** The satellite layer is served from GIBS at `default/`, which means "the newest frame that
 *  exists", not "now". On 23 Dec 2026 at 22:30 UTC the newest IMERG frame was 16:30 UTC — six
 *  hours old — so calling the layer "now" was a claim the layer cannot support. Leaflet draws it
 *  with <img>, whose response headers JS cannot read, so one small tile is fetched here for its
 *  `layer-time-actual` header and the legend prints that time and its age. */
export const FRAME_PROBE =
  'https://gibs.earthdata.nasa.gov/wmts/epsg3857/best/IMERG_Precipitation_Rate_30min/default/GoogleMapsCompatible_Level6/5/13/18.png'

/** One tile template per frame: GIBS takes the frame's own time in the path, so an animation is the
 *  same layer asked for at several moments instead of one. Measured 25 Dec 2026: a tile is
 *  1.3-3.6 kB, so a phone frame is about 20 kB and four frames about 80 kB. */
export const IMERG_TILES = (time: string) =>
  `https://gibs.earthdata.nasa.gov/wmts/epsg3857/best/IMERG_Precipitation_Rate_30min/default/${time}/GoogleMapsCompatible_Level6/{z}/{y}/{x}.png`

/** EUMETSAT's public WMS: no account, no key, CORS open, answers EPSG:3857 and 4326. */
export const EUMET_WMS = 'https://view.eumetsat.int/geoserver/wms'

/** The product's own box. Outside it the service holds nothing, and a request per tile for an empty
 *  image is a request the phone pays for. */
export const EUMET_BOX: [[number, number], [number, number]] = [[-77, -77], [77, 77]]

/** Whether EUMETSAT's disk covers most of a country.
 *
 *  The disk runs 77°W to 77°E. A country that merely touches it would get a layer that paints half its
 *  map and leaves the other half empty with nothing to say why, which is worse than no button at all.
 *  So the test is a fraction of the country's box, not any overlap: 60% or the layer is not offered.
 *  Brazil is the case that decided it — half covered, so no button. */
export function inEumetDisk(bbox: number[]) {
  const [w, s, e, n] = bbox
  const area = (e - w) * (n - s)
  if (!(area > 0)) return false
  const ow = Math.max(0, Math.min(e, 77) - Math.max(w, -77))
  const oh = Math.max(0, Math.min(n, 77) - Math.max(s, -77))
  return (ow * oh) / area >= 0.6
}

/** The newest IMERG frame GIBS actually holds, from one tile's `layer-time-actual` header. */
export function useSatelliteFrame() {
  const [at, setAt] = useState<string | null>(null)
  useEffect(() => {
    let alive = true
    fetch(FRAME_PROBE, { cache: 'no-store' })
      .then((r) => {
        const v = r.headers.get('layer-time-actual')
        if (alive && v && !Number.isNaN(Date.parse(v))) setAt(v)
      })
      .catch(() => { /* no header, no time: the legend falls back to "latest available" */ })
    return () => { alive = false }
  }, [])
  return at
}

/** The frames that actually exist, each one confirmed by fetching a real tile of it.
 *
 *  GIBS advertises a frame in `layer-time-actual` a little before every tile of it is published, and
 *  a tile that is not there yet answers 404. On 26 December 2026 that produced the worst possible
 *  page: the legend printed a frame time and its age, and the map drew nothing, because one frame of
 *  the four could not load and the loop waited for all four. So no frame is used until a tile of it
 *  has answered 200, and a frame that fails is left out rather than blocking the rest.
 *
 *  Cost: one small tile per candidate, about 1–2 kB each, at most six of them on a page load. */
export function useSatelliteFrames(count: number, stepMs: number) {
  const [frames, setFrames] = useState<string[]>([])
  const [state, setState] = useState<'loading' | 'ok' | 'none'>('loading')
  useEffect(() => {
    let alive = true
    const tile = (t: string) => IMERG_TILES(t).replace('{z}', '5').replace('{y}', '13').replace('{x}', '18')
    const iso = (ms: number) => new Date(ms).toISOString().replace(/\.000Z$/, 'Z')
    ;(async () => {
      let newest: number | null = null
      try {
        const r = await fetch(FRAME_PROBE, { cache: 'no-store' })
        const v = r.headers.get('layer-time-actual')
        if (v && !Number.isNaN(Date.parse(v))) newest = Date.parse(v)
      } catch { /* fall through to the candidate scan */ }
      if (newest === null) { if (alive) setState('none'); return }
      const confirmed: string[] = []
      // Walk back from the advertised newest, keeping only the frames whose tile really answers.
      for (let i = 0; i < count + 3 && confirmed.length < count; i++) {
        const t = iso(newest - i * stepMs)
        try {
          const r = await fetch(tile(t), { cache: 'force-cache' })
          if (r.ok) confirmed.push(t)
        } catch { /* a frame that cannot be confirmed is not advertised */ }
      }
      if (!alive) return
      setFrames(confirmed.reverse())
      setState(confirmed.length ? 'ok' : 'none')
    })()
    return () => { alive = false }
  }, [count, stepMs])
  return { frames, state }
}
