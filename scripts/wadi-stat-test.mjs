// scripts/wadi-stat-test.mjs — which statistic describes a catchment honestly.
//
// The basin mean flattened the forecast far more than the observed rain (p99 1.19 mm against 4.48 mm),
// so at 2 mm the warning was nearly silent. A mean is not the only way to describe a catchment: a wadi
// floods where the rain falls and runs, so a high percentile of the cells, or the wettest cell, may
// keep the forecast's rain where the mean destroys it.
//
// This tests the candidates on the same basins and the same days, and reports, for each one, the
// forecast's and the archive's own distributions. The statistic whose two distributions stay
// comparable is the one whose forecast still contains the rain; the ratio of the two p99s is the
// number that says which one flattens.
//
//   node scripts/wadi-stat-test.mjs [--days 92] [--out wadi-stat-test.json]
//
// Two windows are scored from one fetch: the most recent 30 days, and the 30 days that ended 60 days
// ago. A statistic that only works in one window is not a finding.

import fs from 'node:fs'
import path from 'node:path'

const arg = (n, d) => {
  const i = process.argv.indexOf(n)
  return i > -1 ? process.argv[i + 1] : d
}
const ROOT = process.env.REPO_ROOT || process.cwd()
const DAYS = Number(arg('--days', '92'))
const OUT = arg('--out', 'wadi-stat-test.json')
const STEP = Number(arg('--step', '0.04'))
const MAX_POINTS = Number(arg('--points', '36'))
const read = (p) => JSON.parse(fs.readFileSync(path.join(ROOT, p), 'utf8'))

const watch = read('public/wadi-watch.json')
const rings = read('public/basins-eg.json').basins
const ids = read('src/data/basins-eg-ids.json').basins
const ringById = new Map()
ids.forEach((b, i) => ringById.set(b.id, rings[i] || []))

const inside = (x, y, ring) => {
  let r = false
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, yi] = ring[i]
    const [xj, yj] = ring[j]
    if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi + 1e-18) + xi) r = !r
  }
  return r
}
const inBasin = (lon, lat, rs) => rs.some((ring) => ring.length > 2 && inside(lon, lat, ring))

const basins = [...new Set(watch.watched.map((w) => w.basin))]
const points = []
for (const bid of basins) {
  const raw = ringById.get(bid)
  const list = Array.isArray(raw) && Array.isArray(raw[0]) && Array.isArray(raw[0][0]) ? raw : [raw]
  const rs = list.filter((r) => Array.isArray(r) && r.length > 2)
  if (!rs.length) continue
  const ring = rs[0]
  const lats = ring.map((p) => p[1])
  const lons = ring.map((p) => p[0])
  const chosen = []
  for (let la = Math.min(...lats); la <= Math.max(...lats) && chosen.length < MAX_POINTS; la += STEP) {
    for (let lo = Math.min(...lons); lo <= Math.max(...lons) && chosen.length < MAX_POINTS; lo += STEP) {
      if (inBasin(lo, la, rs)) chosen.push({ lat: Math.round(la * 1e4) / 1e4, lon: Math.round(lo * 1e4) / 1e4 })
    }
  }
  if (!chosen.length) {
    chosen.push({
      lat: Math.round((lats.reduce((a, b) => a + b, 0) / lats.length) * 1e4) / 1e4,
      lon: Math.round((lons.reduce((a, b) => a + b, 0) / lons.length) * 1e4) / 1e4,
    })
  }
  for (const p of chosen) points.push({ basin: bid, ...p })
}
console.log(`${basins.length} basins · ${points.length} cells`)

const get = async (url, attempt = 1) => {
  const r = await fetch(url)
  if (r.status === 429 && attempt <= 5) {
    // The provider's pace, not a fault: wait for the minute window and ask again.
    const wait = 20000 * attempt
    console.error(`  429 · waiting ${Math.round(wait / 1000)} s (attempt ${attempt})`)
    await new Promise((res) => setTimeout(res, wait))
    return get(url, attempt + 1)
  }
  if (!r.ok) throw new Error(`HTTP ${r.status} from ${url.slice(0, 60)}…: ${(await r.text()).slice(0, 140)}`)
  const j = await r.json()
  return Array.isArray(j) ? j : [j]
}

const CHUNK = 100
const series = new Array(points.length)
for (let start = 0; start < points.length; start += CHUNK) {
  const part = points.slice(start, start + CHUNK)
  const lat = part.map((p) => p.lat).join(',')
  const lon = part.map((p) => p.lon).join(',')
  const [fc, ob] = await Promise.all([
    get('https://previous-runs-api.open-meteo.com/v1/forecast'
      + `?latitude=${lat}&longitude=${lon}&hourly=precipitation_previous_day1&past_days=${DAYS}&forecast_days=0&timezone=UTC`),
    get('https://archive-api.open-meteo.com/v1/archive'
      + `?latitude=${lat}&longitude=${lon}&hourly=precipitation&past_days=${DAYS}&timezone=UTC`),
  ])
  if (fc.length !== part.length || ob.length !== part.length) throw new Error('location count mismatch')
  part.forEach((p, k) => {
    const per = new Map()
    const t = fc[k].hourly.time ?? []
    const f = fc[k].hourly.precipitation_previous_day1 ?? []
    const o = ob[k].hourly.precipitation ?? []
    for (let i = 0; i < Math.min(f.length, o.length); i++) {
      const d = t[i].slice(0, 10)
      const cur = per.get(d) ?? { f: 0, o: 0 }
      cur.f += Number(f[i]) || 0
      cur.o += Number(o[i]) || 0
      per.set(d, cur)
    }
    series[start + k] = per
  })
  if (start + CHUNK < points.length) await new Promise((r) => setTimeout(r, 18000))
}

// Cells per basin per day, then the three statistics.
const cells = new Map() // basin -> Map(day -> {f: [], o: []})
points.forEach((p, i) => {
  const per = series[i]
  if (!per) return
  if (!cells.has(p.basin)) cells.set(p.basin, new Map())
  const acc = cells.get(p.basin)
  for (const [d, v] of per) {
    const cur = acc.get(d) ?? { f: [], o: [] }
    cur.f.push(v.f)
    cur.o.push(v.o)
    acc.set(d, cur)
  }
})

const pct = (arr, p) => {
  if (!arr.length) return null
  const s = [...arr].sort((a, b) => a - b)
  return s[Math.min(s.length - 1, Math.max(0, Math.round(p * (s.length - 1))))]
}
const stat = (arr, kind) => {
  if (!arr.length) return null
  if (kind === 'mean') return arr.reduce((a, b) => a + b, 0) / arr.length
  if (kind === 'p95') return pct(arr, 0.95)
  if (kind === 'max') return Math.max(...arr)
  return null
}

const allDays = [...new Set([...cells.values()].flatMap((m) => [...m.keys()]))].sort()
const dayIndex = new Map(allDays.map((d, i) => [d, i]))
const last = allDays.length - 1
const windows = {
  'recent 30 days': allDays.filter((d) => dayIndex.get(d) > last - 30),
  'the 30 days ending 60 days ago': allDays.filter((d) => dayIndex.get(d) > last - 90 && dayIndex.get(d) <= last - 60),
}

const KINDS = ['mean', 'p95', 'max']
const report = {}
for (const [wname, days] of Object.entries(windows)) {
  if (days.length < 20) { console.log(`${wname}: not enough days (${days.length})`); continue }
  const rows = []
  for (const [bid, byDay] of cells) {
    for (const d of days) {
      const c = byDay.get(d)
      if (!c) continue
      const row = { basin: bid, day: d }
      for (const k of KINDS) {
        row[`f_${k}`] = stat(c.f, k)
        row[`o_${k}`] = stat(c.o, k)
      }
      rows.push(row)
    }
  }
  console.log(`\n== ${wname}: ${days[0]} … ${days[days.length - 1]} · ${rows.length} basin-days · ${cells.size} basins`)
  const summary = {}
  for (const k of KINDS) {
    const f = rows.map((r) => r[`f_${k}`]).filter((v) => v !== null)
    const o = rows.map((r) => r[`o_${k}`]).filter((v) => v !== null)
    const fp95 = pct(f, 0.95), fp99 = pct(f, 0.99), op95 = pct(o, 0.95), op99 = pct(o, 0.99)
    const ratio = op99 ? fp99 / op99 : null
    const wet = o.filter((v) => v >= 2).length
    summary[k] = { fP95: fp95, fP99: fp99, oP95: op95, oP99: op99, ratioP99: ratio, eventsAt2mm: wet, max: Math.max(...f, ...o) }
    console.log(`  ${k.padEnd(4)} · forecast p95 ${fp95?.toFixed(2)} p99 ${fp99?.toFixed(2)} · archive p95 ${op95?.toFixed(2)} p99 ${op99?.toFixed(2)} · ratio f99/o99 ${ratio?.toFixed(2)} · observed days ≥2 mm ${wet}`)
  }
  // Threshold sweep per statistic, so the distribution comparison is tied to what a warning would do.
  const sweeps = {}
  for (const k of KINDS) {
    sweeps[k] = []
    for (const th of [0.1, 0.5, 1, 2, 3, 5]) {
      let H = 0, M = 0, F = 0, C = 0
      for (const r of rows) {
        const fv = r[`f_${k}`], ov = r[`o_${k}`]
        if (fv === null || ov === null) continue
        const hit = fv >= th, ev = ov >= th
        if (hit && ev) H++
        else if (hit && !ev) F++
        else if (!hit && ev) M++
        else C++
      }
      const n = H + M + F + C
      sweeps[k].push({
        thresholdMm: th, hits: H, misses: M, falseAlarms: F, correctNegatives: C,
        pod: H + M ? H / (H + M) : null, far: H + F ? F / (H + F) : null, csi: H + M + F ? H / (H + M + F) : null,
      })
    }
    const at2 = sweeps[k].find((s) => s.thresholdMm === 2)
    const p = (v) => (v === null ? ' – ' : (100 * v).toFixed(0) + '%')
    console.log(`    sweep ${k}: at 2 mm POD ${p(at2.pod)} FAR ${p(at2.far)} · at 0.1 mm POD ${p(sweeps[k][0].pod)} FAR ${p(sweeps[k][0].far)}`)
  }
  report[wname] = { days: [days[0], days[days.length - 1]], basinDays: rows.length, summary, sweeps }
}

fs.writeFileSync(path.join(ROOT, OUT), JSON.stringify({ computedAt: new Date().toISOString(), days: DAYS, step: STEP, pointsPerBasin: MAX_POINTS, windows: report }, null, 1))

/** The published skill figure. The site's headline is the statistic that won this test — the wettest
 *  cell inside the basin — at the threshold the warning uses, with the window printed beside it and
 *  the older, drier window kept next to it rather than dropped. */
const TH = 2
const pickWin = (name, key) => {
  const w = report[name]
  if (!w) return null
  const row = w.sweeps[key].find((x) => x.thresholdMm === TH)
  return {
    days: w.days,
    basinDays: w.basinDays,
    events: row.hits + row.misses,
    warned: row.hits + row.falseAlarms,
    pod: row.pod,
    far: row.far,
    csi: row.csi,
  }
}
const recentName = Object.keys(report).find((k) => k.startsWith('recent'))
const olderName = Object.keys(report).find((k) => k.startsWith('the 30 days'))
const skill = {
  computedAt: new Date().toISOString(),
  statistic: 'maxCell',
  statisticNote: 'the wettest 0.25° cell whose centre falls inside the watched basin',
  thresholdMm: TH,
  basins: cells.size,
  cellsPerBasin: MAX_POINTS,
  ratioP99: report[recentName]?.summary.max.ratioP99 ?? null,
  windows: {
    recent: pickWin(recentName, 'max'),
    older: pickWin(olderName, 'max'),
  },
}
fs.writeFileSync(path.join(ROOT, 'public/wadi-skill.json'), JSON.stringify(skill, null, 1))
console.log(`\nwritten public/wadi-skill.json · ${TH} mm · recent POD ${(100 * skill.windows.recent.pod).toFixed(0)}% FAR ${(100 * skill.windows.recent.far).toFixed(0)}% · older POD ${(100 * skill.windows.older.pod).toFixed(0)}% FAR ${(100 * skill.windows.older.far).toFixed(0)}%`)
console.log(`\nwritten ${OUT}`)
