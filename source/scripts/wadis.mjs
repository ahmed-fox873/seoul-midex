// scripts/wadis.mjs — the five detailed coastal basins, sampled the same way the page samples them,
// written to public/wadis.json so the page does not have to ask the provider once per visitor.
//
// The sampling is a port of source/src/lib/catchment.ts, deliberately identical: a square grid over
// the basin's bounding box, cells whose centre falls inside the polygon, refined until at least 30
// points survive. If the two ever drift apart, the file and the live path would print different
// numbers for the same basin under the same weather, which is exactly the kind of quiet
// contradiction this site is built not to have. Keep them in step.
//
//   node scripts/wadis.mjs [out.json]

import fs from 'node:fs'
import path from 'node:path'

const OUT = process.argv[2] || 'public/wadis.json'
const CATCHMENTS = 'src/data/catchments.json'
const BASE = 'https://api.open-meteo.com/v1/forecast'
const MIN_POINTS = 30
const WAITS = [3000, 8000, 15000]

const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

function inside(ring, x, y) {
  let r = false
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, yi] = ring[i]
    const [xj, yj] = ring[j]
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) r = !r
  }
  return r
}

function bbox(ring) {
  const xs = ring.map((p) => p[0])
  const ys = ring.map((p) => p[1])
  return { x0: Math.min(...xs), x1: Math.max(...xs), y0: Math.min(...ys), y1: Math.max(...ys) }
}

function samplePoints(ring, min = MIN_POINTS) {
  const { x0, x1, y0, y1 } = bbox(ring)
  for (let n = 7; n <= 40; n++) {
    const pts = []
    for (let i = 0; i < n; i++)
      for (let j = 0; j < n; j++) {
        const x = x0 + ((i + 0.5) / n) * (x1 - x0)
        const y = y0 + ((j + 0.5) / n) * (y1 - y0)
        if (inside(ring, x, y)) pts.push([y, x])
      }
    if (pts.length >= min) return { pts, n }
  }
  return { pts: [[(bbox(ring).y0 + bbox(ring).y1) / 2, (bbox(ring).x0 + bbox(ring).x1) / 2]], n: 0 }
}

async function getJson(url, label) {
  for (let i = 0; ; i++) {
    let r
    try {
      r = await fetch(url, { headers: { 'User-Agent': 'seoul-midex-wadis/1.0 (github.com/ahmed-fox873/seoul-midex)' } })
    } catch (e) {
      if (i >= WAITS.length) throw new Error(`${label}: ${e.message}`)
      await sleep(WAITS[i])
      continue
    }
    if (r.ok) return r.json()
    const retriable = r.status === 429 || r.status >= 500
    if (!retriable || i >= WAITS.length) throw new Error(`${label}: HTTP ${r.status} ${(await r.text()).slice(0, 120)}`)
    const ra = Number(r.headers.get('retry-after'))
    const wait = Number.isFinite(ra) && ra > 0 ? Math.min(ra * 1000, 20000) : WAITS[i]
    console.error(`${label}: HTTP ${r.status}, waiting ${Math.round(wait / 1000)} s`)
    await sleep(wait)
  }
}

const towns = JSON.parse(fs.readFileSync(CATCHMENTS, 'utf8')).towns
const flat = []
for (const [town, t] of Object.entries(towns)) for (const [lat, lon] of samplePoints(t.ring).pts) flat.push({ town, lat, lon })

const url = `${BASE}?latitude=${flat.map((p) => p.lat.toFixed(4)).join(',')}&longitude=${flat.map((p) => p.lon.toFixed(4)).join(',')}&hourly=precipitation&past_days=1&forecast_days=2&timezone=UTC`
const j = await getJson(url, 'wadis')
const list = Array.isArray(j) ? j : [j]
const times = list[0].hourly.time
const now = Date.now()
let idx = times.findIndex((t) => Date.parse(t + 'Z') > now)
if (idx < 0) idx = 0
const pastIdx = times.map((_, i) => i).slice(Math.max(0, idx - 24), idx)
const nextIdx = times.map((_, i) => i).slice(idx, idx + 24)

const acc = new Map()
list.forEach((o, i) => {
  const town = flat[i].town
  if (!acc.has(town)) acc.set(town, { past: [], next: [] })
  const a = o.hourly.precipitation
  const past = pastIdx.reduce((s, k) => s + (a[k] ?? 0), 0)
  const next = nextIdx.reduce((s, k) => s + (a[k] ?? 0), 0)
  acc.get(town).past.push(past)
  acc.get(town).next.push(next)
})
const avg = (a) => a.reduce((s, x) => s + x, 0) / a.length
const series = Object.keys(towns).map((town) => {
  const a = acc.get(town) || { past: [0], next: [0] }
  const past = avg(a.past)
  const next = avg(a.next)
  return {
    town,
    mean: (past * a.past.length + next * a.next.length) / (a.past.length + a.next.length),
    max: Math.max(...a.next),
    points: a.past.length,
    past,
    next,
  }
})

const out = {
  source: 'open-meteo',
  basis: 'Open-Meteo multi-point, 30+ points inside each basin (same sampler as lib/catchment.ts)',
  readAt: new Date().toISOString(),
  modelTime: times[Math.max(0, idx - 1)],
  series,
}
fs.mkdirSync(path.dirname(OUT), { recursive: true })
fs.writeFileSync(OUT, JSON.stringify(out))
console.log(`${OUT}: ${series.length} basins, ${flat.length} points, readAt ${out.readAt}`)
for (const s of series) console.log(`  ${s.town.padEnd(14)} ${s.points} pts · past ${s.past.toFixed(2)} · next ${s.next.toFixed(2)} · mean ${s.mean.toFixed(2)}`)
