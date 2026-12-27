// scripts/snapshot-govs.mjs — the published governorate reading, and the sky's own reading, from one
// request per group instead of one per point.
//
// Why this exists beside met.mjs: MET Norway's compact forecast carries no chance of rain, and a
// meteorological service prints the chance. Open-Meteo returns, for all 27 capitals in a single
// request, the current conditions, the next 24 hours of precipitation and its probability, the cloud
// cover, whether it is day, the wind bearing, and the day's sunrise and sunset. That is everything the
// governorate block and the page's sky need, from the same provider the page already falls back to
// live, so the file and a live reading can never disagree about which provider they are.
//
//   node scripts/snapshot-govs.mjs            # writes public/weather.json and public/sky.json
//   node scripts/snapshot-govs.mjs --dry-run
import fs from 'node:fs'
import path from 'node:path'

const ROOT = process.env.REPO_ROOT || process.cwd()
const GOVS = JSON.parse(fs.readFileSync(path.join(ROOT, 'src/data/govs-points.json'), 'utf8'))
const OUT_WEATHER = process.argv.includes('--out') ? process.argv[process.argv.indexOf('--out') + 1] : 'public/weather.json'
const OUT_SKY = 'public/sky.json'
const DRY = process.argv.includes('--dry-run')
// --sky-only asks for Cairo alone and writes only sky.json. The refresh job runs it so the sky's own
// reading cannot drift from the rest: sky.json sat at 25 December for two days because nothing in the
// loop rebuilt it, and the published fallback painted a night sky at noon from it.
const SKY_ONLY = process.argv.includes('--sky-only')

const CAIRO = (() => { const i = GOVS.findIndex((g) => /القاهرة|Cairo/.test(`${g.ar} ${g.en}`)); return i >= 0 ? i : 0 })()
const SEL = SKY_ONLY ? [CAIRO] : GOVS.map((_, i) => i)
const lat = SEL.map((i) => GOVS[i].lat.toFixed(4)).join(',')
const lon = SEL.map((i) => GOVS[i].lon.toFixed(4)).join(',')
const url = `https://api.open-meteo.com/v1/forecast?latitude=${lat}&longitude=${lon}`
  + '&current=temperature_2m,relative_humidity_2m,wind_speed_10m,precipitation,cloud_cover,is_day,wind_direction_10m,weather_code'
  + '&hourly=precipitation,precipitation_probability'
  + '&past_days=1&forecast_days=2&daily=sunrise,sunset&timezone=UTC'

const r = await fetch(url)
if (!r.ok) {
  console.error(`open-meteo HTTP ${r.status}: ${(await r.text()).slice(0, 160)}`)
  process.exit(1)
}
const list = await r.json()
const rows = Array.isArray(list) ? list : [list]
if (rows.length !== SEL.length) {
  console.error(`expected ${SEL.length} locations, got ${rows.length}`)
  process.exit(1)
}

const asUtc = (s) => (/[zZ]$|[+-]\d{2}:?\d{2}$/.test(s) ? s : s + 'Z')
const readAt = new Date().toISOString()
const times = rows[0].hourly.time.map(asUtc)
const nowIdx = Math.max(0, times.findIndex((t) => Date.parse(t) > Date.now()))

const points = rows.map((o, i) => {
  const g = GOVS[SEL[i]]
  const precip = o.hourly.precipitation ?? []
  const prob = o.hourly.precipitation_probability ?? []
  const pastIdx = precip.map((_, k) => k).slice(Math.max(0, nowIdx - 24), nowIdx)
  const nextIdx = precip.map((_, k) => k).slice(nowIdx, nowIdx + 24)
  const past = pastIdx.reduce((s, k) => s + (precip[k] ?? 0), 0)
  const next = nextIdx.reduce((s, k) => s + (precip[k] ?? 0), 0)
  const c = o.current ?? {}
  return {
    id: g.id,
    now: {
      temp: c.temperature_2m ?? null,
      hum: c.relative_humidity_2m ?? null,
      wind: c.wind_speed_10m ?? null,
      precip: c.precipitation ?? null,
      at: asUtc(c.time),
      cloud: c.cloud_cover ?? null,
      isDay: c.is_day === 1,
      dir: c.wind_direction_10m ?? null,
      code: c.weather_code ?? null,
    },
    rain: {
      past: +past.toFixed(2),
      next: +next.toFixed(2),
      mean: +((past + next) / 2).toFixed(2),
      // The highest chance anywhere in the next 24 hours. A 20% chance and a 0.0 mm total are both
      // true, and the total alone reads as nothing coming.
      prob: prob.length ? Math.max(...nextIdx.map((k) => prob[k] ?? 0)) : null,
    },
    hist: nextIdx.slice(0, 24).map((k) => ({ t: times[k], p: +(precip[k] ?? 0).toFixed(2) })),
  }
})

const out = {
  source: 'Open-Meteo forecast API (best match), current conditions and hourly precipitation with its probability, UTC',
  licence: 'CC BY 4.0',
  readAt,
  modelTime: times[nowIdx] ?? times[0],
  points,
}

// The sky's reading: Cairo's own numbers plus the day's sunrise and sunset, so the scene can be
// painted from a published file when the provider refuses a visitor.
const ci = SKY_ONLY ? 0 : SEL.indexOf(CAIRO) >= 0 ? SEL.indexOf(CAIRO) : 0
const d0 = rows[ci].daily ?? {}
const soonIdx = [nowIdx, nowIdx + 1, nowIdx + 2].filter((k) => k < times.length)
const soon = {
  cloud: Math.max(0, ...soonIdx.map((k) => (rows[ci].hourly.cloud_cover ?? [])[k] ?? 0)),
  precip: Math.max(0, ...soonIdx.map((k) => (rows[ci].hourly.precipitation ?? [])[k] ?? 0)),
}
const sky = {
  source: 'Open-Meteo current conditions for Cairo; sunrise and sunset for the same point',
  readAt,
  point: { name: 'Cairo', lat: GOVS[ci].lat, lon: GOVS[ci].lon },
  sky: {
    temp: points[ci].now.temp,
    cloud: points[ci].now.cloud,
    isDay: points[ci].now.isDay,
    precip: Math.max(points[ci].now.precip ?? 0, soon.precip * 0.6),
    wind: points[ci].now.wind,
    dir: points[ci].now.dir,
  },
  // The day that contains now, not the first day of the window: with past_days=1 the first entry is
  // yesterday, and a sun that rose yesterday puts the scene an hour out.
  sun: (() => {
    const days = (d0.time ?? []).map(asUtc)
    const k = Math.max(0, days.findIndex((t) => Date.now() < Date.parse(t) + 86400000))
    return { rise: d0.sunrise?.[k] ? asUtc(d0.sunrise[k]) : null, set: d0.sunset?.[k] ? asUtc(d0.sunset[k]) : null }
  })(),
}

if (DRY) {
  console.log(JSON.stringify({ points: points.length, modelTime: out.modelTime, cairo: points[ci], sky }, null, 1).slice(0, 1200))
} else {
  if (!SKY_ONLY) {
    fs.writeFileSync(path.join(ROOT, OUT_WEATHER), JSON.stringify(out, null, 0))
    console.log(`weather.json: ${points.length} points, model ${out.modelTime}, wettest ${points.slice().sort((a, b) => b.rain.next - a.rain.next)[0].rain.next} mm`)
  }
  fs.writeFileSync(path.join(ROOT, OUT_SKY), JSON.stringify(sky, null, 0))
  console.log(`sky.json: cloud ${sky.sky.cloud}% isDay ${sky.sky.isDay} rise ${sky.sun.rise} set ${sky.sun.set}`)
}
