// scripts/grid.mjs — one 0.25° forecast field for the whole country, written to public/forecast-grid.json.
//
// Why a file and not a request per visitor: on 24 December the page asked the provider once per
// load with 479 points, the free tier answered 429 "daily API request limit exceeded", and a busy
// morning would have turned the map dark. The refresh job runs this hourly instead, so the provider
// sees a handful of requests an hour rather than one per visitor.
//
// The multi-point endpoint takes a comma-separated list of coordinates and answers with an array of
// objects, one per point, in order. Measured 24 Dec 2026: 400 points in one request, 561 kB, 0.2 s;
// 800 points is HTTP 414 (URI too long). So the grid is cut into batches of 400.
//
// A batch that still fails after its retries stops the run without writing. The previous file stays
// where it is, ages, and the page prints how old it is. A half-filled grid would colour half the
// country and leave the rest blank with nothing on the page to say why.
//
//   node scripts/grid.mjs [out.json]

import fs from 'node:fs'
import path from 'node:path'

const STEP = 0.25
const LAT0 = 21.75
const LAT1 = 32.25
const LON0 = 24.5
const LON1 = 36.5
const BATCH = 400
const BASE = 'https://api.open-meteo.com/v1/forecast'
const OUT = process.argv[2] || 'public/forecast-grid.json'
const WAITS = [2000, 5000, 12000, 30000]
// The provider throttles by the minute as well as the hour: measured 24 Dec 2026, six 400-point
// requests back to back drew 429s after about 1,200 points. 25 s between batches keeps the run at
// roughly 960 points a minute, so the backoff is a safety net rather than the normal pace.
const GAP_MS = 25000

const nlat = Math.round((LAT1 - LAT0) / STEP) + 1
const nlon = Math.round((LON1 - LON0) / STEP) + 1
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

async function getJson(url, label) {
  for (let i = 0; ; i++) {
    let r
    try {
      r = await fetch(url, { headers: { 'User-Agent': 'seoul-midex-grid/1.0 (github.com/ahmed-fox873/seoul-midex)' } })
    } catch (e) {
      if (i >= WAITS.length) throw new Error(`${label}: ${e.message}`)
      await sleep(WAITS[i])
      continue
    }
    if (r.ok) return r.json()
    const retriable = r.status === 429 || r.status >= 500
    if (!retriable || i >= WAITS.length) throw new Error(`${label}: HTTP ${r.status} ${(await r.text()).slice(0, 120)}`)
    const ra = Number(r.headers.get('retry-after'))
    const wait = Number.isFinite(ra) && ra > 0 ? Math.min(ra * 1000, 60000) : WAITS[i]
    console.error(`${label}: HTTP ${r.status}, waiting ${Math.round(wait / 1000)} s`)
    await sleep(wait)
  }
}

const pts = []
for (let i = 0; i < nlat; i++) for (let j = 0; j < nlon; j++) pts.push([LAT0 + i * STEP, LON0 + j * STEP])

const totals = new Array(pts.length).fill(null)
let hours = null
let modelTime = null
const t0 = Date.now()

for (let start = 0; start < pts.length; start += BATCH) {
  const batch = pts.slice(start, start + BATCH)
  const lat = batch.map((p) => p[0].toFixed(2)).join(',')
  const lon = batch.map((p) => p[1].toFixed(2)).join(',')
  const url = `${BASE}?latitude=${lat}&longitude=${lon}&hourly=precipitation&forecast_days=2&timezone=UTC`
  const j = await getJson(url, `points ${start}-${start + batch.length - 1}`)
  const list = Array.isArray(j) ? j : [j]
  const times = list[0].hourly.time
  if (!hours) {
    const now = Date.now()
    let idx = times.findIndex((t) => Date.parse(t + 'Z') > now)
    if (idx < 0) idx = 0
    hours = times.slice(idx, idx + 24)
    modelTime = new Date(Math.floor(now / 3600e3) * 3600e3).toISOString()
  }
  const idx = times.findIndex((t) => t === hours[0])
  list.forEach((o, k) => {
    const a = o.hourly.precipitation
    let s = 0
    for (let h = idx; h < idx + 24; h++) s += a[h] ?? 0
    totals[start + k] = Math.round(s * 100) / 100
  })
  console.error(`batch ${start / BATCH + 1}/${Math.ceil(pts.length / BATCH)}: ${batch.length} points`)
  if (start + BATCH < pts.length) await sleep(GAP_MS)
}

const out = {
  source: 'open-meteo',
  basis: 'Open-Meteo multi-point forecast, 0.25° grid, one request per 400 points',
  readAt: new Date().toISOString(),
  modelTime,
  window: 'next 24 h',
  grid: { lat0: LAT0, lon0: LON0, step: STEP, nlat, nlon },
  hours,
  totals,
}

fs.mkdirSync(path.dirname(OUT), { recursive: true })
fs.writeFileSync(OUT, JSON.stringify(out))
const max = Math.max(...totals)
const wet = totals.filter((v) => v >= 0.5).length
console.log(`${OUT}: ${nlat}x${nlon} = ${totals.length} cells, ${wet} above 0.5 mm, highest ${max.toFixed(2)} mm, ${((Date.now() - t0) / 1000).toFixed(1)} s, ${(fs.statSync(OUT).size / 1024).toFixed(0)} kB`)
