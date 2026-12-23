// Build-time snapshot: every reading the page shows, fetched once here instead of by every visitor.
// The page then carries the reading with the time it was taken, which is honest even when it is a
// few hours old, and a reader never sees an error where a number should be. Run before a build.
import fs from 'node:fs'

const readJSON = (p) => JSON.parse(fs.readFileSync(p, 'utf8'))
const catchments = readJSON('src/data/catchments.json')
const towns = Object.entries(catchments.towns)

// --- the same sampling rule the page uses: points inside the polygon, at least 30 of them
function inside(ring, x, y) {
  let r = false
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, yi] = ring[i], [xj, yj] = ring[j]
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) r = !r
  }
  return r
}
function samplePoints(ring, min = 30) {
  const xs = ring.map((p) => p[0]), ys = ring.map((p) => p[1])
  const [x0, x1, y0, y1] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)]
  for (let n = 7; n <= 40; n++) {
    const pts = []
    for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) {
      const x = x0 + ((i + 0.5) / n) * (x1 - x0)
      const y = y0 + ((j + 0.5) / n) * (y1 - y0)
      if (inside(ring, x, y)) pts.push([y, x])
    }
    if (pts.length >= min) return pts
  }
  return [[(y0 + y1) / 2, (x0 + x1) / 2]]
}

const flat = []
for (const [town, t] of towns) for (const [lat, lon] of samplePoints(t.ring)) flat.push({ town, lat, lon })
const lat = flat.map((p) => p.lat.toFixed(4)).join(',')
const lon = flat.map((p) => p.lon.toFixed(4)).join(',')
const url = `https://api.open-meteo.com/v1/forecast?latitude=${lat}&longitude=${lon}` +
  `&hourly=precipitation&past_days=1&forecast_days=2&timezone=UTC`
const r = await fetch(url)
if (!r.ok) { console.error('HTTP', r.status, (await r.text()).slice(0, 120)); process.exit(1) }
const j = await r.json()
const list = Array.isArray(j) ? j : [j]
const times = list[0].hourly.time
const nowIdx = times.findIndex((t) => new Date(t + 'Z').getTime() > Date.now())
const win = (arr, from, len) => arr.slice(Math.max(0, from), Math.max(0, from) + len).reduce((s, v) => s + (v ?? 0), 0)

const acc = new Map()
list.forEach((o, i) => {
  const t = flat[i].town
  const arr = o.hourly.precipitation
  const past = win(arr, nowIdx - 24, 24)
  const next = win(arr, nowIdx, 24)
  const a = acc.get(t) ?? { town: t, pastSum: 0, nextSum: 0, max: 0, points: 0 }
  a.pastSum += past; a.nextSum += next; a.max = Math.max(a.max, next); a.points += 1
  acc.set(t, a)
})
const series = [...acc.values()].map((a) => ({
  town: a.town,
  past: +(a.pastSum / a.points).toFixed(2),
  next: +(a.nextSum / a.points).toFixed(2),
  max: +a.max.toFixed(2),
  points: a.points,
}))

// --- rain along the Ras Gharib line
const A = { lat: 28.3597, lon: 33.0787 }, B = { lat: 28.05, lon: 32.55 }
const N = 16, R = 6371
const lats = [], lons = [], km = [0]
for (let i = 0; i < N; i++) {
  const t = i / (N - 1)
  lats.push(+(A.lat + (B.lat - A.lat) * t).toFixed(4))
  lons.push(+(A.lon + (B.lon - A.lon) * t).toFixed(4))
}
for (let i = 1; i < N; i++) {
  const dLat = (lats[i] - lats[i - 1]) * Math.PI / 180, dLon = (lons[i] - lons[i - 1]) * Math.PI / 180
  const aa = Math.sin(dLat / 2) ** 2 + Math.cos(lats[i - 1] * Math.PI / 180) * Math.cos(lats[i] * Math.PI / 180) * Math.sin(dLon / 2) ** 2
  km.push(+(km[i - 1] + 2 * R * Math.asin(Math.sqrt(aa))).toFixed(2))
}
const rurl = `https://api.open-meteo.com/v1/forecast?latitude=${lats.join(',')}&longitude=${lons.join(',')}` +
  `&hourly=precipitation&past_days=1&forecast_days=2&timezone=UTC`
const rr = await fetch(rurl)
if (!rr.ok) { console.error('rainline HTTP', rr.status); process.exit(1) }
const rj = await rr.json()
const rl = Array.isArray(rj) ? rj : [rj]
const rtimes = rl[0].hourly.time
const rIdx = rtimes.findIndex((t) => new Date(t + 'Z').getTime() > Date.now())
const rainline = {
  from: A, to: B,
  points: rl.map((o, i) => ({
    km: km[i],
    past: +win(o.hourly.precipitation, rIdx - 24, 24).toFixed(2),
    next: +win(o.hourly.precipitation, rIdx, 24).toFixed(2),
  })),
}

// --- the reading card at Ras Gharib
const curl = 'https://api.open-meteo.com/v1/forecast?latitude=28.3597&longitude=33.0787' +
  '&current=temperature_2m,relative_humidity_2m,wind_speed_10m,precipitation'
const cr = await fetch(curl)
let reading = null
if (cr.ok) {
  const cj = await cr.json()
  const c = cj.current ?? {}
  reading = {
    temp: c.temperature_2m ?? null,
    hum: c.relative_humidity_2m ?? null,
    wind: c.wind_speed_10m ?? null,
    precip: c.precipitation ?? null,
  }
} else console.error('reading HTTP', cr.status)

const out = {
  readAt: new Date().toISOString(),
  window: { pastFrom: times[Math.max(0, nowIdx - 24)], pastTo: times[nowIdx - 1], nextFrom: times[nowIdx], nextTo: times[nowIdx + 23] },
  source: 'Open-Meteo forecast API (ICON/GFS best-match), hourly precipitation, UTC',
  series, rainline, reading,
  sampledPoints: flat.length,
}
fs.writeFileSync('src/data/snapshot.json', JSON.stringify(out, null, 2))
console.log('snapshot written:', series.map((s) => `${s.town} past ${s.past} next ${s.next}`).join(' | '), '| points', flat.length, '| reading', reading && reading.temp)
