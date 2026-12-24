// scripts/met.mjs — the 27 governorate capitals from MET Norway, written to public/weather.json.
//
// This is the fetcher the workflow used to carry inline as a heredoc. It lives here so the refresh
// script and the workflow can call the same code instead of two copies drifting apart; the workflow
// still has its inline copy until its file can be updated, and both must agree on the shape:
//   { source, licence, readAt, modelTime, points: [{ id, now: PointNow, rain: { past, next, mean }, hist }] }
//
// MET asks for a contactable User-Agent and answers 403 without one, and it rate-limits: a 429 or a
// 5xx is retried with backoff, honouring Retry-After.
//
//   node scripts/met.mjs [out.json]

import fs from 'node:fs'
import path from 'node:path'

const UA = 'seoul-midex/1.0 (github.com/ahmed-fox873/seoul-midex; contact: ahmed-fox873@users.noreply.github.com)'
const ROOT = process.env.REPO_ROOT || process.cwd()
const GOVS = path.join(ROOT, 'src/data/govs-points.json')
const OUT = process.argv[2] || 'public/weather.json'
const GAP_MS = 250
const HISTORY_H = 24
const WAITS = [2000, 5000, 12000]
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

async function metPoint(lat, lon) {
  const url = `https://api.met.no/weatherapi/locationforecast/2.0/compact?lat=${lat.toFixed(4)}&lon=${lon.toFixed(4)}`
  for (let i = 0; ; i++) {
    const r = await fetch(url, { headers: { 'User-Agent': UA, Accept: 'application/json' } })
    if (r.ok) return r.json()
    const retriable = r.status === 429 || r.status >= 500
    if (!retriable || i >= WAITS.length) throw new Error(`MET HTTP ${r.status} for ${lat},${lon}`)
    const ra = Number(r.headers.get('retry-after'))
    await sleep(Number.isFinite(ra) && ra > 0 ? Math.min(ra * 1000, 60000) : WAITS[i])
  }
}

function readSeries(j) {
  const ts = j.properties.timeseries
  const now = Date.now()
  let iNow = 0
  for (let i = 0; i < ts.length; i++) if (new Date(ts[i].time).getTime() <= now) iNow = i
  const d = ts[iNow].data
  const nowRow = {
    temp: d.instant.details.air_temperature ?? null,
    hum: d.instant.details.relative_humidity ?? null,
    wind: d.instant.details.wind_speed ?? null,
    precip: d.next_1_hours?.details?.precipitation_amount ?? null,
    at: ts[iNow].time,
  }
  const future = ts.slice(iNow + 1, iNow + 25)
  const next = future.reduce((s, x) => s + (x.data.next_1_hours?.details?.precipitation_amount ?? 0), 0)
  return { nowRow, next, modelTime: j.properties.meta?.updated_at ?? ts[iNow].time }
}

const govs = JSON.parse(fs.readFileSync(GOVS, 'utf8'))
const prev = fs.existsSync(OUT) ? JSON.parse(fs.readFileSync(OUT, 'utf8')) : null
const hist = new Map()
for (const p of prev?.points ?? []) if (Array.isArray(p.hist)) hist.set(p.id, p.hist)

const points = []
let modelTime = null
for (const g of govs) {
  const j = await metPoint(g.lat, g.lon)
  const { nowRow, next, modelTime: mt } = readSeries(j)
  modelTime = mt
  const h = (hist.get(g.id) ?? []).filter((s) => Date.now() - new Date(s.t).getTime() < HISTORY_H * 3600e3)
  if (nowRow.precip != null && !h.some((s) => s.t === nowRow.at)) h.push({ t: nowRow.at, p: nowRow.precip })
  const past = h.length >= 6 ? h.reduce((s, x) => s + x.p, 0) : null
  points.push({ id: g.id, now: nowRow, rain: { past, next, mean: past == null ? null : (past + next) / 2 }, hist: h })
  await sleep(GAP_MS)
}

const out = { source: 'met-no', licence: 'CC BY 4.0, MET Norway', readAt: new Date().toISOString(), modelTime, points }
fs.mkdirSync(path.dirname(OUT), { recursive: true })
fs.writeFileSync(OUT, JSON.stringify(out))
console.log(`${OUT}: ${points.length} points, model time ${modelTime}, ${fs.statSync(OUT).size} bytes`)
