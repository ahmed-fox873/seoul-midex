// Hindcast: replay the rainfall grid over each catchment for 25-29 Oct 2016 and report what
// the screening rule would have said 24 h before the peak. Grid = ERA5 via Open-Meteo archive.
import fs from 'node:fs'
const C = JSON.parse(fs.readFileSync('src/data/catchments.json', 'utf8')).towns
const PTS = 5
const step = (ring) => Math.max(1, Math.floor(ring.length / PTS))
const out = []
for (const [name, t] of Object.entries(C)) {
  const ring = t.ring
  const sub = ring.filter((_, i) => i % step(ring) === 0).slice(0, PTS)
  const lats = sub.map((p) => p[1].toFixed(3)).join(',')
  const lons = sub.map((p) => p[0].toFixed(3)).join(',')
  const url = `https://archive-api.open-meteo.com/v1/archive?latitude=${lats}&longitude=${lons}&start_date=2016-10-25&end_date=2016-10-29&hourly=precipitation&timezone=UTC`
  const r = await fetch(url)
  const j = await r.json()
  const locs = Array.isArray(j) ? j : [j]
  if (!locs[0]?.hourly) { console.error(name, JSON.stringify(j).slice(0, 160)); continue }
  const n = locs[0].hourly.time.length
  const mean = new Array(n).fill(0)
  for (const l of locs) l.hourly.precipitation.forEach((v, i) => { mean[i] += (v || 0) / locs.length })
  const roll = (arr, w) => arr.map((_, i) => arr.slice(Math.max(0, i - w + 1), i + 1).reduce((a, b) => a + b, 0))
  const r24 = roll(mean, 24)
  let pk = 0
  r24.forEach((v, i) => { if (v > r24[pk]) pk = i })
  const total = mean.reduce((a, b) => a + b, 0)
  out.push({
    name,
    peak_24h_mm: +r24[pk].toFixed(1),
    peak_end_utc: locs[0].hourly.time[pk],
    event_total_mm: +total.toFixed(1),
    lead_h: pk >= 24 ? 24 : pk,
  })
  await new Promise((r) => setTimeout(r, 1200))
}
fs.writeFileSync('src/data/hindcast.json', JSON.stringify(out, null, 2))
console.log(out.map((o) => `${o.name}: peak 24 h ${o.peak_24h_mm} mm ending ${o.peak_end_utc}Z, event total ${o.event_total_mm} mm`).join('\n'))
