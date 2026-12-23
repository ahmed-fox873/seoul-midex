// Sum gridded precipitation over a catchment polygon, from Open-Meteo.
// The grid is sampled inside the polygon (not its bounding box), so the number is
// an average over the catchment's own area times its area, not over a rectangle.
import fs from 'node:fs'

const data = JSON.parse(fs.readFileSync('src/data/catchments.json', 'utf8'))
const town = process.argv[2] || 'Ras Gharib'
const c = data.towns[town]
if (!c) { console.error('no such town'); process.exit(1) }

const ring = c.ring
const lons = ring.map((p) => p[0]); const lats = ring.map((p) => p[1])
const [x0, x1, y0, y1] = [Math.min(...lons), Math.max(...lons), Math.min(...lats), Math.max(...lats)]

function inside(x, y) {
  let r = false
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, yi] = ring[i], [xj, yj] = ring[j]
    if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) r = !r
  }
  return r
}

const N = 7
const pts = []
for (let i = 0; i < N; i++) for (let j = 0; j < N; j++) {
  const x = x0 + ((i + 0.5) / N) * (x1 - x0)
  const y = y0 + ((j + 0.5) / N) * (y1 - y0)
  if (inside(x, y)) pts.push([y, x])
}
console.log(`${town}: bbox ${(x1 - x0).toFixed(2)}x${(y1 - y0).toFixed(2)} deg, ${pts.length} sample points inside the polygon, area ${c.area_km2} km2`)

const lat = pts.map((p) => p[0].toFixed(4)).join(',')
const lon = pts.map((p) => p[1].toFixed(4)).join(',')
const url = `https://api.open-meteo.com/v1/forecast?latitude=${lat}&longitude=${lon}` +
  `&hourly=precipitation&past_days=1&forecast_days=2&timezone=UTC`
const r = await fetch(url)
if (!r.ok) { console.error('HTTP', r.status, await r.text()); process.exit(1) }
const j = await r.json()
const list = Array.isArray(j) ? j : [j]
const times = list[0].hourly.time
const now = new Date()
const idxNow = times.findIndex((t) => new Date(t + 'Z') > now)
const past = times.slice(Math.max(0, idxNow - 24), idxNow)
const next = times.slice(idxNow, idxNow + 24)
const sum = (arr, ii) => arr.reduce((s, t) => s + (list[ii].hourly.precipitation[times.indexOf(t)] ?? 0), 0)
const mean = (arr, ii) => sum(arr, ii) / arr.length
let pastMean = 0, nextMean = 0
for (let i = 0; i < list.length; i++) { pastMean += mean(past, i); nextMean += mean(next, i) }
pastMean /= list.length; nextMean /= list.length
console.log(`  past 24 h: mean ${pastMean.toFixed(2)} mm over ${pts.length} points`)
console.log(`  next 24 h: mean ${nextMean.toFixed(2)} mm over ${pts.length} points`)
console.log(`  catchment volume past 24 h: ${(pastMean / 1000 * c.area_km2 * 1e6 / 1e6).toFixed(2)} million m3 (mean depth x area)`)
