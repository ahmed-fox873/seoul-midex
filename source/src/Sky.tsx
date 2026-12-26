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

const lerp = (a: number, b: number, t: number) => a + (b - a) * t
const clamp01 = (v: number) => Math.max(0, Math.min(1, v))

/** Sunrise and sunset for one place and one day, computed here rather than fetched.
 *
 *  NOAA's approximation: the solar declination and the hour angle, good to about a minute at these
 *  latitudes. It exists so the very first frame can be the right sky. The page used to paint a
 *  neutral night and then turn it into a sun when the reading arrived — a moon at ten in the morning
 *  for as long as the network took, which reads as a page that does not know what time it is. */
function solar(lat: number, lon: number, when: number): { rise: number | null; set: number | null } {
  const rad = Math.PI / 180
  const d = new Date(when)
  const y = d.getUTCFullYear()
  const dayMs = Date.UTC(y, d.getUTCMonth(), d.getUTCDate())
  const doy = Math.floor((dayMs - Date.UTC(y, 0, 0)) / 86400000)
  const g = (2 * Math.PI / 365) * (doy - 1)
  const decl = 0.006918 - 0.399912 * Math.cos(g) + 0.070257 * Math.sin(g)
    - 0.006758 * Math.cos(2 * g) + 0.000907 * Math.sin(2 * g)
    - 0.002697 * Math.cos(3 * g) + 0.00148 * Math.sin(3 * g)
  const eqTime = 229.18 * (0.000075 + 0.001868 * Math.cos(g) - 0.032077 * Math.sin(g)
    - 0.014615 * Math.cos(2 * g) - 0.040849 * Math.sin(2 * g))
  const cosHa = Math.cos(90.833 * rad) / (Math.cos(lat * rad) * Math.cos(decl)) - Math.tan(lat * rad) * Math.tan(decl)
  // A polar day or polar night has no rise and no set at all.
  if (cosHa < -1) return { rise: dayMs, set: dayMs + 86400000 }
  if (cosHa > 1) return { rise: null, set: null }
  const ha = Math.acos(cosHa) / rad
  return {
    rise: dayMs + (720 - 4 * (lon + ha) - eqTime) * 60000,
    set: dayMs + (720 - 4 * (lon - ha) - eqTime) * 60000,
  }
}

/** The sky the clock and the coordinates already know, before anything is fetched. Cloud, wind and
 *  temperature are the neutral values; day or night, and where the sun sits, are facts. */
function localSky(p: { lat: number; lon: number }, now: number): SkyState {
  const { rise, set } = solar(p.lat, p.lon, now)
  const isDay = rise !== null && set !== null && now >= rise && now <= set
  return {
    cloud: 45, precip: 0, isDay, temp: 20, wind: 10, dir: 270,
    rise: rise === null ? null : new Date(rise).toISOString(),
    set: set === null ? null : new Date(set).toISOString(),
  }
}

/** The open band the sun's arc lives in, in viewport pixels.
 *
 *  The sun used to be placed as a fraction of the viewport, so on a tall screen it slid down behind
 *  the section heading and on a short one it sat on the hero title. The band is measured instead: the
 *  space the page keeps between the hero and the section under it, or, on a page with no hero, the
 *  strip below the header. Both the sun and the moon use it, so the night sky lands where the day
 *  sky does. */
function arcBand(): { top: number; h: number } {
  const hero = document.querySelector('.hero') as HTMLElement | null
  const head = document.querySelector('.masthead') as HTMLElement | null
  const next = document.querySelector('.mon-head') as HTMLElement | null
  const vh = window.innerHeight || 800
  if (hero) {
    const top = hero.getBoundingClientRect().bottom
    const bottom = next ? next.getBoundingClientRect().top : top + 140
    return { top: Math.max(0, top - 8), h: Math.max(96, Math.min(220, bottom - top)) }
  }
  // A country page has no hero: the sky above its title is the strip between the header rule and
  // the title itself, which the stylesheet keeps open for exactly this. Fall back to a share of the
  // viewport only when that strip is not on screen yet.
  const top = (head ? head.getBoundingClientRect().bottom : 0) + 6
  const bottom = next ? next.getBoundingClientRect().top : top + vh * 0.2
  return { top, h: Math.max(96, Math.min(200, bottom - top)) }
}

/** Where the sun or the moon is on its arc, as fractions of the sky layer. */
function arc(now: number, rise: number, set: number): { x: number; y: number } {
  const t = clamp01((now - rise) / Math.max(1, set - rise))
  return { x: 8 + 84 * t, y: 64 - 50 * Math.sin(Math.PI * t) }
}

/** A repaint at the moment the sun goes down or comes up.
 *
 *  Without it the handover would wait for the next reading, up to fifteen minutes after the event it
 *  is meant to show. The timer is armed for the next boundary and re-armed by every paint, so the
 *  scene crosses over at the minute the place actually crosses it. */
let armTimer: ReturnType<typeof setTimeout> | null = null
function armHandover(rise: number | null, set: number | null, now: number) {
  if (armTimer) clearTimeout(armTimer)
  armTimer = null
  if (typeof window === 'undefined') return
  // The same times the paint used, not the reading's: a stale reading would arm the timer for the
  // wrong minute, which is exactly how the first version of this failed its own test.
  const edges = [rise, set].filter((t): t is number => typeof t === 'number' && t > now)
  if (!edges.length) return
  const next = Math.min(...edges)
  armTimer = setTimeout(() => paint(last ?? localSky(SKY_POINT, Date.now()), Date.now()), Math.min(next - now + 400, 2 ** 31 - 1))
}

function paint(s: SkyState, now: number) {
  // One frame with no transition, used only when the place changes under the reader's feet.
  if (SNAP) {
    SNAP = false
    document.documentElement.dataset.skysnap = '1'
    requestAnimationFrame(() => { delete document.documentElement.dataset.skysnap })
  }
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

  // Both bodies are always placed, even the one that is not showing: the hidden one waits just below
  // the band, so a sunrise or a sunset that happens while the reader is on the page is a real
  // handover — the sun goes down past the edge while the moon comes up the other side — instead of
  // one circle fading out in place and another appearing. Nothing moves on first paint, because the
  // bodies mount at their own values.
  // Sunrise and sunset are computed for this place and this day at every paint, not taken from the
  // reading: a reading published yesterday carries yesterday's sun times, and using them made the
  // page cross over minutes early or late. The reading's own times are the fallback only when the
  // arithmetic has no answer (a polar day or night).
  const here = solar(SKY_POINT.lat, SKY_POINT.lon, now)
  const rise = here.rise ?? (s.rise ? Date.parse(s.rise) : null)
  const set = here.set ?? (s.set ? Date.parse(s.set) : null)
  const band = arcBand()
  const parked = Math.round(band.top + band.h * 1.08)
  let sunOp = 0
  let moonOp = 0
  let sunY = parked
  let moonY = parked
  let sunX = '50%'
  let moonX = '50%'
  const place = (p: { x: number; y: number }) => ({
    x: `${p.x}%`,
    y: Math.round(band.top + band.h * (0.52 - 0.34 * Math.sin((Math.PI * (64 - p.y)) / 50))),
  })
  if (rise !== null && set !== null) {
    if (now >= rise && now <= set) {
      const at = place(arc(now, rise, set))
      sunX = at.x; sunY = at.y
      // low sun is warm, high sun is white; cloud takes it away gradually
      const p = arc(now, rise, set)
      const height = clamp01((64 - p.y) / 50)
      sunOp = (1 - cloud * 0.92) * (0.55 + 0.45 * height)
      root.setProperty('--sky-sun-hue', `${lerp(26, 46, height)}`)
      root.setProperty('--sky-sun-light', `${lerp(62, 92, height)}%`)
    } else {
      const nightStart = now > set ? set : set - 86400000
      const nextRise = now > set ? rise + 86400000 : rise
      const at = place(arc(now, nightStart, nextRise))
      moonX = at.x; moonY = at.y
      moonOp = (1 - cloud * 0.9) * 0.9
    }
  } else if (day) {
    sunY = Math.round(band.top + band.h * 0.18)
    sunOp = 1 - cloud * 0.9
  } else {
    moonY = Math.round(band.top + band.h * 0.18)
    moonOp = 1 - cloud * 0.9
  }
  root.setProperty('--sky-sun-x', sunX)
  root.setProperty('--sky-sun-y', `${sunY}px`)
  root.setProperty('--sky-moon-x', moonX)
  root.setProperty('--sky-moon-y', `${moonY}px`)
  armHandover(rise, set, now)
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

/** The place the page's sky belongs to. Egypt by default; a country view moves it there, so a page
 *  about Argentina is lit by Argentina's clock. */
let SKY_POINT = { lat: 30.0444, lon: 31.2357 }

/** Move the sky to another place, and repaint at once: the sun over Buenos Aires is not the sun over
 *  Cairo, and a page that keeps the old one until the next reading is the same fault again. */
let SNAP = false

/** A change of place is not a handover: the sky jumps to the new country rather than sliding. */
export function setSkyPoint(lat: number, lon: number) {
  SKY_POINT = { lat, lon }
  SNAP = true
  paint(last ?? localSky(SKY_POINT, Date.now()), Date.now())
}

/** The first frame, before any request: the clock and the coordinates, nothing guessed. */
if (typeof document !== 'undefined') {
  paint(localSky(SKY_POINT, Date.now()), Date.now())
  document.documentElement.dataset.sky = 'local'
}

export function applySky(s: SkyState) {
  last = s
  paint(s, Date.now())
  // A marker the page can be checked against: "live" means the scene was painted from a real
  // reading, "default" means the provider has not answered yet and the neutral sky is showing.
  document.documentElement.dataset.sky = 'live'
}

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
    const tick = () => paint(last ?? localSky(SKY_POINT, Date.now()), Date.now())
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
