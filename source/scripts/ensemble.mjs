// Ensemble spread: how much the members disagree about the next 24 hours, per catchment.
// Members come from the Open-Meteo ensemble API (GFS 0.25, 31 members), one request per basin.
import fs from 'node:fs'
const C = JSON.parse(fs.readFileSync('src/data/catchments.json', 'utf8')).towns
const N = 3
const out = []
for (const [name, t] of Object.entries(C)) {
  const ring = t.ring
  const step = Math.max(1, Math.floor(ring.length / N))
  const sub = ring.filter((_, i) => i % step === 0).slice(0, N)
  const lat = sub.map((p) => p[1].toFixed(3)).join(',')
  const lon = sub.map((p) => p[0].toFixed(3)).join(',')
  const url = `https://ensemble-api.open-meteo.com/v1/ensemble?latitude=${lat}&longitude=${lon}` +
    `&hourly=precipitation&forecast_days=2&models=gfs025&timezone=UTC`
  const r = await fetch(url)
  const j = await r.json()
  const list = Array.isArray(j) ? j : [j]
  const first = list[0]
  if (!first?.hourly) { console.error(name, JSON.stringify(j).slice(0, 160)); continue }
  const times = first.hourly.time
  const now = Date.now()
  const start = times.findIndex((x) => new Date(x + 'Z').getTime() > now)
  const win = times.map((_, i) => i).slice(Math.max(0, start), Math.max(0, start) + 24)
  const members = Object.keys(first.hourly).filter((k) => k.startsWith('precipitation'))
  // per member: mean over the basin points, summed over the next 24 hours
  const totals = members.map((m) => {
    let acc = 0
    for (let p = 0; p < list.length; p++) {
      const arr = list[p].hourly[m] ?? []
      acc += win.reduce((s, i) => s + (arr[i] ?? 0), 0) / list.length
    }
    return acc
  }).sort((a, b) => a - b)
  const q = (p) => totals[Math.min(totals.length - 1, Math.floor(p * totals.length))]
  out.push({
    name,
    members: members.length,
    p10: +q(0.1).toFixed(1),
    median: +q(0.5).toFixed(1),
    p90: +q(0.9).toFixed(1),
    max: +totals[totals.length - 1].toFixed(1),
    wet_share: +(totals.filter((v) => v >= 5).length / totals.length).toFixed(2),
    read_at: new Date().toISOString(),
  })
  await new Promise((r) => setTimeout(r, 1200))
}
fs.writeFileSync('src/data/ensemble.json', JSON.stringify(out, null, 2))
console.log(out.map((o) => `${o.name}: median ${o.median} mm, p10-p90 ${o.p10}-${o.p90}, max ${o.max}, wet ${Math.round(o.wet_share * 100)}% of ${o.members}`).join('\n'))
