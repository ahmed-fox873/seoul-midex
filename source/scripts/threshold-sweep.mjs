// scripts/threshold-sweep.mjs — where a rain warning threshold can honestly sit.
//
// The site already scores its forecast at one threshold (0.1 mm) and reports POD 26%, false alarm
// 53%. That is not a threshold anyone can hang a warning on, and the fix is not to argue about it:
// it is to score the same forecast at every threshold that could be used and look at the numbers.
//
// This fetches the same two series hindcast-scores.mjs uses — the forecast issued 24 h earlier
// (previous-runs, precipitation_previous_day1) and the archive (ERA5 hourly precipitation) — rolls
// them into daily totals per location, and sweeps thresholds from 0.1 mm to 20 mm. For each one it
// prints the contingency table, POD, FAR, CSI, HSS, and how many warnings a dry fortnight would
// produce. It also prints the observed daily-total distribution, which is what the threshold has to
// be chosen from in the first place.
//
//   node scripts/threshold-sweep.mjs [--days 30] [--out threshold-sweep.json]

import fs from 'node:fs'
import path from 'node:path'

const arg = (n, d) => {
  const i = process.argv.indexOf(n)
  return i > -1 ? process.argv[i + 1] : d
}
const ROOT = process.env.REPO_ROOT || process.cwd()
const DAYS = Number(arg('--days', '30'))
const OUT = arg('--out', '')
const GOVS = JSON.parse(fs.readFileSync(path.join(ROOT, 'src/data/govs-points.json'), 'utf8'))
const lat = GOVS.map((g) => g.lat.toFixed(4)).join(',')
const lon = GOVS.map((g) => g.lon.toFixed(4)).join(',')

const urls = [
  'https://previous-runs-api.open-meteo.com/v1/forecast'
    + `?latitude=${lat}&longitude=${lon}&hourly=precipitation_previous_day1&past_days=${DAYS}&forecast_days=0&timezone=UTC`,
  'https://archive-api.open-meteo.com/v1/archive'
    + `?latitude=${lat}&longitude=${lon}&hourly=precipitation&past_days=${DAYS}&timezone=UTC`,
]
const get = async (url) => {
  const r = await fetch(url)
  if (!r.ok) throw new Error(`HTTP ${r.status} from ${url.slice(0, 50)}…: ${(await r.text()).slice(0, 140)}`)
  const j = await r.json()
  return Array.isArray(j) ? j : [j]
}
const [fc, ob] = await Promise.all(urls.map(get))
if (fc.length !== GOVS.length || ob.length !== GOVS.length) throw new Error('location count mismatch')

/** Daily totals per location: the unit a wadi warning is issued in. */
const days = new Map() // 'YYYY-MM-DD' -> true
const rows = []
for (let i = 0; i < GOVS.length; i++) {
  const f = fc[i].hourly.precipitation_previous_day1 ?? []
  const o = ob[i].hourly.precipitation ?? []
  const t = fc[i].hourly.time ?? []
  const per = new Map()
  for (let k = 0; k < Math.min(f.length, o.length); k++) {
    const d = t[k].slice(0, 10)
    days.set(d, true)
    const cur = per.get(d) ?? { f: 0, o: 0 }
    cur.f += Number(f[k]) || 0
    cur.o += Number(o[k]) || 0
    per.set(d, cur)
  }
  for (const [d, v] of per) rows.push({ id: GOVS[i].id, ar: GOVS[i].ar, day: d, f: v.f, o: v.o })
}
const n = rows.length
const obs = rows.map((r) => r.o).sort((a, b) => a - b)
const fcs = rows.map((r) => r.f).sort((a, b) => a - b)
const q = (arr, p) => arr[Math.min(arr.length - 1, Math.floor(p * (arr.length - 1)))]
const dayKeys = [...days.keys()].sort()
console.log(`period ${dayKeys[0]} … ${dayKeys[dayKeys.length - 1]} · ${GOVS.length} locations · ${n} location-days`)
console.log(`observed daily totals (mm): max ${obs[n - 1].toFixed(1)} · p99 ${q(obs, 0.99).toFixed(2)} · p95 ${q(obs, 0.95).toFixed(2)} · p90 ${q(obs, 0.9).toFixed(2)} · median ${q(obs, 0.5).toFixed(2)}`)
console.log(`forecast daily totals (mm): max ${fcs[n - 1].toFixed(1)} · p99 ${q(fcs, 0.99).toFixed(2)} · p95 ${q(fcs, 0.95).toFixed(2)} · median ${q(fcs, 0.5).toFixed(2)}`)
const wetDays = obs.filter((v) => v >= 0.1).length
console.log(`days with any observed rain (>= 0.1 mm): ${wetDays} of ${n} (${(100 * wetDays / n).toFixed(1)}%)`)

const sweep = []
for (const th of [0.1, 0.5, 1, 2, 3, 5, 10, 20]) {
  let H = 0, M = 0, F = 0, C = 0
  for (const r of rows) {
    const hit = r.f >= th
    const ev = r.o >= th
    if (hit && ev) H++
    else if (hit && !ev) F++
    else if (!hit && ev) M++
    else C++
  }
  const pod = H + M ? H / (H + M) : null
  const far = H + F ? F / (H + F) : null
  const csi = H + M + F ? H / (H + M + F) : null
  const exp = ((H + F) * (H + M) + (C + F) * (C + M)) / n
  const hss = exp < n ? (H + C - exp) / (n - exp) : null
  const warned = H + F
  sweep.push({ thresholdMm: th, hits: H, misses: M, falseAlarms: F, correctNegatives: C, pod, far, csi, hss, warned, events: H + M })
  const pct = (v) => (v === null ? '  –  ' : (100 * v).toFixed(0).padStart(3) + '%')
  console.log(`${String(th).padStart(5)} mm · events ${String(H + M).padStart(3)} · warnings ${String(warned).padStart(3)} · POD ${pct(pod)} · FAR ${pct(far)} · CSI ${pct(csi)} · HSS ${hss === null ? ' – ' : hss.toFixed(2)}`)
}
if (OUT) {
  fs.writeFileSync(OUT, JSON.stringify({ computedAt: new Date().toISOString(), days: DAYS, locationDays: n, observed: { p99: q(obs, 0.99), p95: q(obs, 0.95), max: obs[n - 1] }, sweep }, null, 1))
  console.log(`written ${OUT}`)
}
