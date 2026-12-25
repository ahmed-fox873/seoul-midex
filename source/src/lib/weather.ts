/** One module owns the weather provider.
 *
 *  Why it exists: Open-Meteo's hosted free API is non-commercial — its terms exclude commercial
 *  products and promotional activity, and the free tier carries a 10,000 calls/day ceiling with no
 *  uptime guarantee (https://open-meteo.com/en/terms, /pricing), even though the underlying data
 *  is CC BY 4.0. The site is free to users but is meant to be worth selling, so the provider has
 *  to be replaceable without touching a component. Everything that knows a provider's URL, its
 *  parameter names or its response shape lives here; `places.ts` and the components above it talk
 *  to the `WeatherProvider` interface only.
 *
 *  To move provider: write another object with the same two methods and point `provider` at it.
 *  Nothing else in the app names Open-Meteo. */

export type Pt = { lat: number; lon: number }
export type PointRain = {
  past: number
  next: number
  mean: number
  /** Highest chance of rain anywhere in the next 24 hours, in percent. A chance is not an amount: a
   *  20% chance and no measurable total are both true at once, and a meteorological service prints
   *  the chance rather than letting the total imply there is nothing coming. */
  prob: number | null
}
export type PointNow = {
  temp: number
  hum: number
  wind: number
  precip: number
  at: string
  /** Sky fields, used by the page's own weather scene. Null when the provider did not answer. */
  cloud: number | null
  isDay: boolean | null
  dir: number | null
  code: number | null
}

/** What the next couple of hours are forecast to bring, so the page can read rainy before it rains. */
export type Soon = { cloud: number; precip: number; isDay: boolean }

export type WeatherProvider = {
  /** Provider id, shown nowhere but useful in a report or a log. */
  id: string
  /** Past-24 h and next-24 h precipitation totals for each point, from one request. */
  hourlyPrecip(pts: Pt[], fetchImpl?: typeof fetch): Promise<{ rows: PointRain[]; readAt: string; modelTime: string }>
  /** The four numbers of the front card for each point, from one request. */
  current(pts: Pt[], fetchImpl?: typeof fetch): Promise<{ rows: PointNow[]; readAt: string; intervalS: number }>
  /** The four numbers of the front card AND the next-24-hour total for each point, from one
   *  request. This is the shape the governorate block shows, so a refresh costs one call, not two. */
  snapshot(
    pts: Pt[],
    fetchImpl?: typeof fetch,
  ): Promise<{ rows: { now: PointNow; rain: PointRain; soon?: Soon }[]; readAt: string; modelTime: string; sun: { rise: string; set: string } | null }>
}

const coords = (pts: Pt[]) => ({
  lat: pts.map((p) => p.lat.toFixed(4)).join(','),
  lon: pts.map((p) => p.lon.toFixed(4)).join(','),
})

const asUtc = (s: string) => (/[zZ]$|[+-]\d{2}:?\d{2}$/.test(s) ? s : s + 'Z')

const BASE = 'https://api.open-meteo.com/v1/forecast'

export const openMeteo: WeatherProvider = {
  id: 'open-meteo',

  async hourlyPrecip(pts, fetchImpl = fetch) {
    const { lat, lon } = coords(pts)
    const url = `${BASE}?latitude=${lat}&longitude=${lon}&hourly=precipitation,precipitation_probability&past_days=1&forecast_days=2&timezone=UTC`
    const r = await fetchImpl(url)
    if (!r.ok) throw new Error(`weather provider HTTP ${r.status}`)
    const j = await r.json()
    const list = Array.isArray(j) ? j : [j]
    const times: string[] = list[0].hourly.time
    const now = Date.now()
    const idx = Math.max(0, times.findIndex((t) => new Date(t + 'Z').getTime() > now))
    const pastIdx = times.map((_, i) => i).slice(Math.max(0, idx - 24), idx)
    const nextIdx = times.map((_, i) => i).slice(idx, idx + 24)
    const rows: PointRain[] = list.map((o: any) => {
      const a: number[] = o.hourly.precipitation
      const past = pastIdx.reduce((s, k) => s + (a[k] ?? 0), 0)
      const next = nextIdx.reduce((s, k) => s + (a[k] ?? 0), 0)
      const pr = Array.isArray(o.hourly.precipitation_probability) ? o.hourly.precipitation_probability : []
      const prob = pr.length ? Math.max(...nextIdx.map((k) => pr[k] ?? 0)) : null
      return { past, next, mean: (past + next) / 2, prob }
    })
    return { rows, readAt: new Date().toISOString(), modelTime: asUtc(times[Math.max(0, idx - 1)]) }
  },

  async snapshot(pts, fetchImpl = fetch) {
    const { lat, lon } = coords(pts)
    const url = `${BASE}?latitude=${lat}&longitude=${lon}&current=temperature_2m,relative_humidity_2m,wind_speed_10m,precipitation,cloud_cover,is_day,wind_direction_10m,weather_code&hourly=precipitation,precipitation_probability,cloud_cover,is_day&forecast_hours=24&daily=sunrise,sunset&forecast_days=1&timezone=UTC`
    const r = await fetchImpl(url)
    if (!r.ok) throw new Error(`weather provider HTTP ${r.status}`)
    const j = await r.json()
    const list = Array.isArray(j) ? j : [j]
    const readAt = new Date().toISOString()
    const rows = list.map((o: any) => {
      const a: number[] = o.hourly.precipitation
      const next = a.reduce((s: number, v: number | null) => s + (v ?? 0), 0)
      return {
        now: {
          temp: o.current.temperature_2m,
          hum: o.current.relative_humidity_2m,
          wind: o.current.wind_speed_10m,
          precip: o.current.precipitation,
          at: asUtc(o.current.time),
          cloud: o.current.cloud_cover ?? null,
          isDay: o.current.is_day === undefined || o.current.is_day === null ? null : o.current.is_day === 1,
          dir: o.current.wind_direction_10m ?? null,
          code: o.current.weather_code ?? null,
        },
        rain: {
          past: 0,
          next,
          mean: next / 2,
          prob: Array.isArray(o.hourly.precipitation_probability) && o.hourly.precipitation_probability.length
            ? Math.max(...o.hourly.precipitation_probability.slice(0, 24).map((v: number | null) => v ?? 0))
            : null,
        },
        // The next two hours, from the same response: a scene that only reacts once the rain has
        // started is late by the time a reader looks at it.
        soon: {
          cloud: Math.max(0, ...(o.hourly.cloud_cover ?? []).slice(0, 3).map((v: number | null) => v ?? 0)),
          precip: Math.max(0, ...(o.hourly.precipitation ?? []).slice(0, 3).map((v: number | null) => v ?? 0)),
          isDay: ((o.hourly.is_day ?? [1])[0] ?? 1) === 1,
        },
      }
    })
    const modelTime = asUtc(list[0].hourly.time[0])
    // Sunrise and sunset for the first point, from the same response: the page's sky puts the sun
    // where the sun actually is, not on an assumed twelve-hour day.
    const d0 = list[0]?.daily
    const sun = d0?.sunrise?.[0] && d0?.sunset?.[0]
      ? { rise: asUtc(d0.sunrise[0]), set: asUtc(d0.sunset[0]) }
      : null
    return { rows, readAt, modelTime, sun }
  },

  async current(pts, fetchImpl = fetch) {
    const { lat, lon } = coords(pts)
    const url = `${BASE}?latitude=${lat}&longitude=${lon}&current=temperature_2m,relative_humidity_2m,wind_speed_10m,precipitation,cloud_cover,is_day,wind_direction_10m,weather_code&timezone=UTC`
    const r = await fetchImpl(url)
    if (!r.ok) throw new Error(`weather provider HTTP ${r.status}`)
    const j = await r.json()
    const list = Array.isArray(j) ? j : [j]
    const rows: PointNow[] = list.map((o: any) => ({
      temp: o.current.temperature_2m,
      hum: o.current.relative_humidity_2m,
      wind: o.current.wind_speed_10m,
      precip: o.current.precipitation,
      at: asUtc(o.current.time),
      cloud: o.current.cloud_cover ?? null,
      isDay: o.current.is_day === undefined || o.current.is_day === null ? null : o.current.is_day === 1,
      dir: o.current.wind_direction_10m ?? null,
      code: o.current.weather_code ?? null,
    }))
    return { rows, readAt: new Date().toISOString(), intervalS: list[0]?.current?.interval ?? 900 }
  },
}

/** The one place a provider is chosen. */
export const provider: WeatherProvider = openMeteo
