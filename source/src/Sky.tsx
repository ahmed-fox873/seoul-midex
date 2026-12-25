import { useEffect, useState } from 'react'
import { provider } from './lib/weather'
import { retryFetch } from './lib/places'

/** The page's own sky, driven by one real reading.
 *
 *  Everything here comes from the same Open-Meteo response the governorate block already fetches:
 *  cloud cover, whether it is day, the precipitation now, temperature, wind speed and direction, and
 *  the day's sunrise and sunset. Nothing is guessed except where the sun sits between those two
 *  times, which is arithmetic. When the provider does not answer, the sky falls back to the neutral
 *  night palette rather than pretending to know the weather. */
export type SkyState = {
  cloud: number | null
  precip: number
  isDay: boolean | null
  temp: number
  wind: number
  dir: number | null
  rise: string | null
  set: string | null
}

let last: SkyState | null = null

/** A neutral sky, painted before any reading arrives, so the layer is never half-drawn: no sun, no
 *  moon, a calm night field. A reading replaces it within seconds; if the provider never answers the
 *  page still looks finished rather than broken. */
const NEUTRAL: SkyState = { cloud: 45, precip: 0, isDay: false, temp: 20, wind: 10, dir: 270, rise: null, set: null }

const lerp = (a: number, b: number, t: number) => a + (b - a) * t
const clamp01 = (v: number) => Math.max(0, Math.min(1, v))

/** Where the sun or the moon is on its arc, as fractions of the sky layer. */
function arc(now: number, rise: number, set: number): { x: number; y: number } {
  const t = clamp01((now - rise) / Math.max(1, set - rise))
  return { x: 8 + 84 * t, y: 64 - 50 * Math.sin(Math.PI * t) }
}

function paint(s: SkyState, now: number) {
  const root = document.documentElement.style
  const cloud = s.cloud === null ? 0.5 : clamp01(s.cloud / 100)
  const rain = clamp01(s.precip / 2)
  const day = s.isDay === null ? true : s.isDay

  // Dark, tinted skies: the page keeps its own palette and changes temperature with the weather
  // rather than turning white on a sunny day.
  const dayTop = lerp(16, 22, cloud) // grey -> a little lighter under cloud
  const warm = clamp01((s.temp - 12) / 28)
  root.setProperty('--sky-a', day ? `hsl(${lerp(206, 210, cloud)} ${lerp(24, 10, cloud)}% ${lerp(9, 12, cloud) + warm * 3}%)` : 'hsl(220 26% 6%)')
  root.setProperty('--sky-b', day
    ? `hsl(${lerp(38, 205, cloud)} ${lerp(38, 12, cloud)}% ${lerp(13, 16, cloud)}%)`
    : `hsl(${lerp(224, 210, cloud)} ${lerp(24, 12, cloud)}% ${lerp(9, 11, cloud)}%)`)
  root.setProperty('--sky-warm', String(warm))
  root.setProperty('--sky-cloud', String(lerp(0.06, 0.5, cloud)))
  root.setProperty('--sky-rain', String(rain * 0.55))
  root.setProperty('--sky-stars', String(day ? 0 : (1 - cloud) * 0.8))

  // The sun is up only between its own sunrise and sunset, and it fades as cloud covers it.
  const rise = s.rise ? Date.parse(s.rise) : null
  const set = s.set ? Date.parse(s.set) : null
  let sunOp = 0
  let moonOp = 0
  if (rise !== null && set !== null) {
    if (now >= rise && now <= set) {
      const p = arc(now, rise, set)
      root.setProperty('--sky-sun-x', `${p.x}%`)
      root.setProperty('--sky-sun-y', `${p.y}%`)
      // low sun is warm, high sun is white; cloud takes it away gradually
      const height = clamp01((64 - p.y) / 50)
      sunOp = (1 - cloud * 0.92) * (0.55 + 0.45 * height)
      root.setProperty('--sky-sun-hue', `${lerp(28, 48, height)}`)
      root.setProperty('--sky-sun-light', `${lerp(58, 88, height)}%`)
    } else {
      const nightStart = now > set ? set : set - 86400000
      const nextRise = now > set ? rise + 86400000 : rise
      const p = arc(now, nightStart, nextRise)
      root.setProperty('--sky-moon-x', `${p.x}%`)
      root.setProperty('--sky-moon-y', `${p.y}%`)
      moonOp = (1 - cloud * 0.9) * 0.9
    }
  } else if (day) {
    root.setProperty('--sky-sun-x', '50%')
    root.setProperty('--sky-sun-y', '26%')
    sunOp = 1 - cloud * 0.9
  } else {
    root.setProperty('--sky-moon-x', '50%')
    root.setProperty('--sky-moon-y', '26%')
    moonOp = 1 - cloud * 0.9
  }
  root.setProperty('--sky-sun-op', String(clamp01(sunOp)))
  root.setProperty('--sky-moon-op', String(clamp01(moonOp)))

  // Wind: the clouds cross the sky at a speed and in a direction that come from the reading.
  const speed = Math.max(6, 70 - Math.min(60, s.wind) * 1.1) // seconds to cross
  root.setProperty('--sky-cloud-speed', `${speed.toFixed(0)}s`)
  const from = s.dir === null ? 270 : s.dir
  // Wind FROM the west (270) blows the clouds east, i.e. left to right in a left-to-right layout.
  root.setProperty('--sky-cloud-anim', from >= 180 && from < 360 ? 'normal' : 'reverse')
  void dayTop
}

/** Apply a reading to the page. Safe to call on every refresh. */
if (typeof document !== 'undefined') {
  paint(NEUTRAL, Date.now())
  document.documentElement.dataset.sky = 'default'
}

export function applySky(s: SkyState) {
  last = s
  paint(s, Date.now())
  // A marker the page can be checked against: "live" means the scene was painted from a real
  // reading, "default" means the provider has not answered yet and the neutral sky is showing.
  document.documentElement.dataset.sky = 'live'
}

/** The place the page's sky belongs to. Today that is Cairo, the country this page is about; when the
 *  site opens on another country this becomes that country's own place. */
const SKY_POINT = { lat: 30.0444, lon: 31.2357 }

/** Read the sky's own numbers: one small request for one point, current conditions plus the next two
 *  hours and the day's sunrise and sunset. Re-read every fifteen minutes, so the scene keeps up with
 *  the weather and with the hour instead of freezing at whatever it was when the page opened. */
const SKY_KEY = 'seoul.sky.v1'
const SKY_FRESH_MS = 10 * 60 * 1000

export function useSky() {
  const [err, setErr] = useState(false)
  useEffect(() => {
    let alive = true
    // A reading kept from the last visit is still a real reading. It is reused for ten minutes, which
    // is also what keeps a reader who reloads a few times from spending the provider's minute budget
    // and getting a refusal that leaves the page with a neutral sky.
    try {
      const raw = localStorage.getItem(SKY_KEY)
      if (raw) {
        const c = JSON.parse(raw) as { at: number; state: SkyState }
        if (Date.now() - c.at < SKY_FRESH_MS && c.state) {
          last = c.state
          paint(c.state, Date.now())
          document.documentElement.dataset.sky = 'cached'
        }
      }
    } catch { /* a corrupt entry is not a reading */ }
    // The published reading first: it is a real reading with a time on it, so the scene is painted
    // immediately and never sits on a placeholder while a live call is in flight or being refused.
    const published = () => fetch('sky.json', { cache: 'no-cache' })
      .then((r) => (r.ok ? r.json() : null))
      .then((j) => {
        if (!alive || !j?.sky) return false
        last = {
          cloud: j.sky.cloud ?? null,
          precip: j.sky.precip ?? 0,
          isDay: j.sky.isDay ?? null,
          temp: j.sky.temp ?? 20,
          wind: j.sky.wind ?? 10,
          dir: j.sky.dir ?? null,
          rise: j.sun?.rise ?? null,
          set: j.sun?.set ?? null,
        }
        if (document.documentElement.dataset.sky !== 'cached' && document.documentElement.dataset.sky !== 'live') {
          paint(last, Date.now())
          document.documentElement.dataset.sky = 'published'
        }
        return true
      })
      .catch(() => false)

    const read = () => {
      published().then((ok) => {
        if (!ok) return
      })
      provider
        .snapshot([SKY_POINT], retryFetch())
        .then((r) => {
          if (!alive) return
          const row = r.rows[0]
          if (!row) return
          setErr(false)
          applySky({
            cloud: row.soon ? Math.max(row.now.cloud ?? 0, row.soon.cloud) : row.now.cloud,
            precip: Math.max(row.now.precip ?? 0, (row.soon?.precip ?? 0) * 0.6),
            isDay: row.now.isDay ?? row.soon?.isDay ?? null,
            temp: row.now.temp,
            wind: row.now.wind,
            dir: row.now.dir,
            rise: r.sun?.rise ?? null,
            set: r.sun?.set ?? null,
          })
          try {
            localStorage.setItem(SKY_KEY, JSON.stringify({
              at: Date.now(),
              state: {
                cloud: row.soon ? Math.max(row.now.cloud ?? 0, row.soon.cloud) : row.now.cloud,
                precip: Math.max(row.now.precip ?? 0, (row.soon?.precip ?? 0) * 0.6),
                isDay: row.now.isDay ?? row.soon?.isDay ?? null,
                temp: row.now.temp, wind: row.now.wind, dir: row.now.dir,
                rise: r.sun?.rise ?? null, set: r.sun?.set ?? null,
              },
            }))
          } catch { /* private mode: the scene still paints, it just is not remembered */ }
        })
        .catch(() => { if (alive) setErr(true) })
    }
    read()
    const id = window.setInterval(read, 15 * 60 * 1000)
    return () => { alive = false; window.clearInterval(id) }
  }, [])
  return err
}

export function Sky() {
  useEffect(() => {
    const tick = () => { if (last) paint(last, Date.now()) }
    tick()
    const id = window.setInterval(tick, 30000)
    return () => window.clearInterval(id)
  }, [])
  return (
    <div className="sky" aria-hidden="true">
      <div className="sky-stars" />
      <div className="sky-sun" />
      <div className="sky-moon" />
      <div className="sky-clouds">
        <i /><i /><i />
      </div>
      <div className="sky-rain" />
    </div>
  )
}
