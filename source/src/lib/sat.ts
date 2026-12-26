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

/** Whether a country's box lies inside the EUMETSAT disk at all. A country that is only partly
 *  inside gets the layer: the map is drawn where the reader is looking, and the service simply has
 *  nothing over the part of it outside the disk. */
export function inEumetDisk(bbox: number[]) {
  const [w, s, e, n] = bbox
  return e > -77 && w < 77 && n > -77 && s < 77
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
