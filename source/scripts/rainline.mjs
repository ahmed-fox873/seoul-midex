// Rain along the same Ras Gharib transect: the past 24 hours against the next 24, point by point,
// from the same model grid the table uses. This is the "what it was and what it became" series.
import fs from 'node:fs'
const A = { lat: 28.3597, lon: 33.0787 }
const B = { lat: 28.05, lon: 32.55 }
const N = 16
const lat = [], lon = []
for (let i = 0; i < N; i++) {
  const t = i / (N - 1)
  lat.push(+(A.lat + (B.lat - A.lat) * t).toFixed(4))
  lon.push(+(A.lon + (B.lon - A.lon) * t).toFixed(4))
}
const R = 6371, km = [0]
for (let i = 1; i < N; i++) {
  const dLat = (lat[i] - lat[i-1]) * Math.PI/180, dLon = (lon[i] - lon[i-1]) * Math.PI/180
  const a = Math.sin(dLat/2)**2 + Math.cos(lat[i-1]*Math.PI/180)*Math.cos(lat[i]*Math.PI/180)*Math.sin(dLon/2)**2
  km.push(+(km[i-1] + 2*R*Math.asin(Math.sqrt(a))).toFixed(2))
}
const url = `https://api.open-meteo.com/v1/forecast?latitude=${lat.join(',')}&longitude=${lon.join(',')}` +
  `&hourly=precipitation&past_days=1&forecast_days=2&timezone=UTC`
// The box that builds this may be out of the API's daily quota while a browser is not, and a
// browser fetch is a different address. RAINLINE_RAW names a saved response body, so the same
// derivation runs on bytes fetched elsewhere and nothing here is retyped by hand.
const raw = process.env.RAINLINE_RAW
const r = raw ? null : await fetch(url)
if (r && !r.ok) { console.error('HTTP', r.status); process.exit(1) }
const j = raw ? JSON.parse(fs.readFileSync(raw, 'utf8')) : await r.json()
const list = Array.isArray(j) ? j : [j]
const times = list[0].hourly.time
const nowIdx = times.findIndex((t) => new Date(t + 'Z').getTime() > Date.now())
const past = [], next = []
list.forEach((o, i) => {
  const arr = o.hourly.precipitation
  const p = arr.slice(Math.max(0, nowIdx - 24), nowIdx).reduce((s, v) => s + (v ?? 0), 0)
  const n = arr.slice(nowIdx, nowIdx + 24).reduce((s, v) => s + (v ?? 0), 0)
  past.push(+p.toFixed(2)); next.push(+n.toFixed(2))
})
const out = {
  source: 'Open-Meteo forecast API',
  dataset: 'ICON/GFS best-match grid, hourly precipitation',
  retrieved: new Date().toISOString(),
  window: { pastFrom: times[Math.max(0, nowIdx - 24)], pastTo: times[nowIdx - 1], nextFrom: times[nowIdx], nextTo: times[nowIdx + 23] },
  from: A, to: B,
  points: km.map((k, i) => ({ km: k, past: past[i], next: next[i] })),
}
fs.writeFileSync('src/data/rainline.json', JSON.stringify(out, null, 2))
const sum = (a) => +a.reduce((s, v) => s + v, 0).toFixed(2)
console.log('past24 total', sum(past), 'next24 total', sum(next), 'max past', Math.max(...past), 'max next', Math.max(...next))
