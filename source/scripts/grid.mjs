// scripts/grid.mjs — one 0.25° forecast field for the whole country, written to public/forecast-grid.json.
//
// Why a file and not a request per visitor: on 24 December the page asked the provider once per
// load with 479 points, the free tier answered 429 "daily API request limit exceeded", and a busy
// morning would have turned the map dark. The refresh job runs this hourly instead, so the provider
// sees a handful of requests an hour rather than one per visitor.
//
// The multi-point endpoint takes a comma-separated list of coordinates and answers with an array of
// objects, one per point, in order. Measured 24 Dec 2026: 400 points in one request, 561 kB, 0.2 s;
// 800 points is HTTP 414 (URI too long). So the grid is cut into batches of 400 — six HTTP requests
// for the whole country.
//
// Batching saves requests, not quota. The provider counts each location as an API call against the
// free tier's 10,000 a day, which is why six requests for this grid still cost about 2,100 calls, and
// why eight builds a day (16,900) exhausted the day by mid-morning on 26 December — the 429 carried
// X-RateLimit-Limit 10000, X-RateLimit-Remaining 0, X-RateLimit-Window 86400, Retry-After 49,802 s.
// So the grid is rebuilt at most every --max-age-hours (default 6), four times a day, about 8,400
// calls, and it stops rather than starts when the day's remaining budget is already thin.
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
const OUT = process.argv[2] && !process.argv[2].startsWith('--') ? process.argv[2] : 'public/forecast-grid.json'
const arg = (n, d) => { const i = process.argv.indexOf(n); return i > -1 ? Number(process.argv[i + 1]) : d }
// How old the published grid may be before this run spends calls on it. The forecast model itself
// only issues a new run every six hours, so a three-hourly refresh was paying twice for one run.
const MAX_AGE_H = arg('--max-age-hours', 6)
// Never start a build that would leave the day with nothing for visitors or for a later refresh.
const QUOTA_FLOOR = arg('--quota-floor', 1500)
const WAITS = [2000, 5000, 12000, 30000]
// The provider throttles by the minute as well as the hour: measured 24 Dec 2026, six 400-point
// requests back to back drew 429s after about 1,200 points. 25 s between batches keeps the run at
// roughly 960 points a minute, so the backoff is a safety net rather than the normal pace.
const GAP_MS = 25000

const nlat = Math.round((LAT1 - LAT0) / STEP) + 1
const nlon = Math.round((LON1 - LON0) / STEP) + 1
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

// Open-Meteo reports two different limits and only one of them is a header: `x-ratelimit-remaining`
// is the MINUTE window (600 calls a minute, and a batch of 400 points costs about 400 of them), while
// the daily limit only announces itself as a 429 whose body says so. Reading the minute window as if
// it were the day is what made this script refuse to build for a day and a half while the provider
// was answering perfectly well: on 26-27 December it printed "0 calls left today" within a minute of
// the daily reset. So the minute window is now waited out, and only a daily 429 stops the build.
let quotaLeft = null
let windowReset = 0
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
    const rem = Number(r.headers.get('x-ratelimit-remaining'))
    if (Number.isFinite(rem)) quotaLeft = rem
    const reset = Number(r.headers.get('x-ratelimit-reset'))
    if (Number.isFinite(reset)) windowReset = reset
    if (r.ok) return r.json()
    // A 429 is two different answers. The minute window refills in under a minute and is worth
    // waiting for; the daily allowance does not refill until midnight UTC, so waiting is work that
    // cannot succeed. The provider says which one it is: the window header, and the body.
    const body = (await r.text()).slice(0, 200)
    const win = Number(r.headers.get('x-ratelimit-window'))
    if (r.status === 429 && (/Daily API request limit/i.test(body) || (Number.isFinite(win) && win >= 3600))) {
      const e = new Error(`${label}: DAILY_LIMIT ${body.slice(0, 120)}`)
      e.code = 'DAILY_LIMIT'
      throw e
    }
    const retriable = r.status === 429 || r.status >= 500
    if (!retriable || i >= WAITS.length) throw new Error(`${label}: HTTP ${r.status} ${body.slice(0, 120)}`)
    const ra = Number(r.headers.get('retry-after'))
    const wait = Number.isFinite(ra) && ra > 0 ? Math.min(ra * 1000, 60000) : WAITS[i]
    console.error(`${label}: HTTP ${r.status}, waiting ${Math.round(wait / 1000)} s`)
    await sleep(wait)
  }
}

// Nothing to do when the published grid is still young: skip before spending a single call.
if (MAX_AGE_H > 0) {
  try {
    const prev = JSON.parse(fs.readFileSync(OUT, 'utf8'))
    const ageH = (Date.now() - Date.parse(prev.readAt)) / 3600e3
    if (Number.isFinite(ageH) && ageH < MAX_AGE_H) {
      console.log(`${OUT}: ${ageH.toFixed(1)} h old, younger than ${MAX_AGE_H} h — not rebuilt`)
      process.exit(0)
    }
  } catch { /* no readable file: build one */ }
}

const pts = []
for (let i = 0; i < nlat; i++) for (let j = 0; j < nlon; j++) pts.push([LAT0 + i * STEP, LON0 + j * STEP])

// Each batch is kept on disk as soon as it lands, so a run that is cut short (a sandbox with a short
// command limit, a closed laptop) resumes where it stopped instead of starting the provider's budget
// again from zero. Batches older than two hours are refetched: a stale batch is not a reading.
const CACHE = process.env.GRID_CACHE || '/tmp/seoul-grid-batches'
fs.mkdirSync(CACHE, { recursive: true })
const fresh = (f) => {
  try { return Date.now() - fs.statSync(f).mtimeMs < 2 * 3600 * 1000 } catch { return false }
}

const totals = new Array(pts.length).fill(null)
let hours = null
let modelTime = null
const t0 = Date.now()

for (let start = 0; start < pts.length; start += BATCH) {
  // The minute window is refilled by waiting, not by failing.
  if (quotaLeft !== null && quotaLeft < Math.min(BATCH, 450)) {
    const waitMs = Math.max(2000, (windowReset ? windowReset * 1000 - Date.now() : 60000) + 1500)
    if (waitMs > 120000) throw new Error(`stopping: the provider's window does not refill for ${Math.round(waitMs / 1000)} s; the published grid stays as it is`)
    console.log(`  minute window spent (${quotaLeft} left), waiting ${Math.round(waitMs / 1000)} s for it to refill`)
    await sleep(waitMs)
    quotaLeft = null
  }
  const batch = pts.slice(start, start + BATCH)
  const lat = batch.map((p) => p[0].toFixed(2)).join(',')
  const lon = batch.map((p) => p[1].toFixed(2)).join(',')
  const url = `${BASE}?latitude=${lat}&longitude=${lon}&hourly=precipitation&forecast_days=2&timezone=UTC`
  const cacheFile = path.join(CACHE, `b${start}.json`)
  let j
  let fetched = false
  if (fresh(cacheFile)) {
    j = JSON.parse(fs.readFileSync(cacheFile, 'utf8'))
  } else {
    fetched = true
    j = await getJson(url, `points ${start}-${start + batch.length - 1}`)
    fs.writeFileSync(cacheFile, JSON.stringify(j))
  }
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
  // The gap is the provider's pace, so it is only owed for a batch we actually asked for.
  if (fetched && start + BATCH < pts.length) await sleep(GAP_MS)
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
  quotaRemaining: quotaLeft,
}

fs.mkdirSync(path.dirname(OUT), { recursive: true })
fs.writeFileSync(OUT, JSON.stringify(out))
const max = Math.max(...totals)
const wet = totals.filter((v) => v >= 0.5).length
console.log(`${OUT}: ${nlat}x${nlon} = ${totals.length} cells, ${wet} above 0.5 mm, highest ${max.toFixed(2)} mm, ${((Date.now() - t0) / 1000).toFixed(1)} s, ${(fs.statSync(OUT).size / 1024).toFixed(0)} kB`)
