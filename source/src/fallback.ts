/** A second provider, used only when the first refuses.
 *
 *  MET Norway's locationforecast 2.0: global, no key, CC BY 4.0. Their terms allow a low-volume site
 *  to call it directly from the browser, because the browser's own Origin header is the
 *  identification they ask for; they require coordinates truncated to four decimals, at most 20
 *  requests a second, and caching. All three are kept here: one request per point, six in flight at a
 *  time, results cached by the caller.
 *
 *  It exists because a country page whose province reading comes from one provider is a blank column
 *  on the day that provider runs out, which is what every country except Egypt looked like on
 *  26 December. The fallback is labelled as its own source and never blended with the first. */

import type { PointNow, PointRain, Pt } from './weather'

const BASE = 'https://api.met.no/weatherapi/locationforecast/2.0/compact'

type Row = { now: PointNow; rain: PointRain }

async function one(p: Pt, fetchImpl: typeof fetch): Promise<Row | null> {
  const lat = p.lat.toFixed(4)
  const lon = p.lon.toFixed(4)
  try {
    const r = await fetchImpl(`${BASE}?lat=${lat}&lon=${lon}`)
    if (!r.ok) return null
    const j = await r.json()
    const series: { time: string; data: { instant: { details: Record<string, number> }; next_1_hours?: { details?: { precipitation_amount?: number } }; next_6_hours?: { details?: { precipitation_amount?: number } } } }[] =
      j?.properties?.timeseries ?? []
    if (!series.length) return null
    const head = series[0]
    const d = head.data.instant.details
    const now: PointNow = {
      temp: d.air_temperature ?? 0,
      hum: d.relative_humidity ?? 0,
      wind: (d.wind_speed ?? 0) * 3.6, // MET Norway gives m/s; the page shows km/h
      precip: head.data.next_1_hours?.details?.precipitation_amount ?? 0,
      at: head.time,
      cloud: d.cloud_area_fraction ?? null,
      isDay: null,
      dir: d.wind_from_direction ?? null,
      code: null,
    }
    // The next 24 hours, from the same series: hourly for the first day, six-hourly beyond it.
    const t0 = Date.parse(head.time)
    let next = 0
    let prob: number | null = null
    for (const s of series) {
      const dt = Date.parse(s.time) - t0
      if (dt < 0) continue
      if (dt > 24 * 3600e3) break
      const h1 = s.data.next_1_hours?.details?.precipitation_amount
      const h6 = s.data.next_6_hours?.details?.precipitation_amount
      next += h1 ?? (h6 ?? 0) / 6
      const p6 = (s.data.next_6_hours as { details?: { probability_of_precipitation?: number } } | undefined)?.details?.probability_of_precipitation
      if (typeof p6 === 'number') prob = Math.max(prob ?? 0, p6)
    }
    const rain: PointRain = { past: 0, next: Math.round(next * 10) / 10, mean: Math.round((next / 24) * 10) / 10, prob }
    return { now, rain }
  } catch {
    return null
  }
}

/** Every point's reading from MET Norway, six at a time. Nulls where a point failed. */
export async function metNoSnapshot(pts: Pt[], fetchImpl: typeof fetch = fetch): Promise<{ rows: (Row | null)[]; at: string }> {
  const rows: (Row | null)[] = new Array(pts.length).fill(null)
  const at = new Date().toISOString()
  let i = 0
  const worker = async () => {
    while (i < pts.length) {
      const k = i++
      rows[k] = await one(pts[k], fetchImpl)
    }
  }
  await Promise.all(Array.from({ length: Math.min(6, pts.length) }, worker))
  return { rows, at }
}
