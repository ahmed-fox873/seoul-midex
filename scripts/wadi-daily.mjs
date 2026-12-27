// scripts/wadi-daily.mjs — the number a wadi warning is issued on: the basin-mean, not a point.
//
// The grid comparison (GRID-COMPARISON.md) settled this: a basin that straddles a 0.25° cell boundary
// can read wet at its centre and dry on average, and a fifth of the basins are smaller than a cell.
// So the warning number is the mean of every grid cell whose centre falls inside the basin polygon,
// with the maximum cell beside it, and the centre sample kept only as a reference.
//
// The polygons live here, at build time, and only the resulting numbers reach the page: 60 places,
// one small file, no geometry shipped.
//
//   node scripts/wadi-daily.mjs [--out public/wadi-daily.json] [--threshold 2]

import fs from 'node:fs'
import path from 'node:path'

const arg = (n, d) => {
  const i = process.argv.indexOf(n)
  return i > -1 ? process.argv[i + 1] : d
}
const ROOT = process.env.REPO_ROOT || process.cwd()
// refresh.mjs calls its steps with a positional output path, so accept both forms.
const positional = process.argv[2] && !process.argv[2].startsWith('--') ? process.argv[2] : null
const OUT = arg('--out', positional || 'public/wadi-daily.json')
const THRESHOLD = Number(arg('--threshold', '2'))

const read = (p) => JSON.parse(fs.readFileSync(path.join(ROOT, p), 'utf8'))
const watch = read('public/wadi-watch.json')
const grid = read('public/forecast-grid.json')
const ids = read('src/data/basins-eg-ids.json').basins
const ringsById = new Map()
const rings = read('public/basins-eg.json').basins
ids.forEach((b, i) => ringsById.set(b.id, rings[i] || []))

const g = grid.grid
const V = []
for (let i = 0; i < g.nlat; i++) V.push(grid.totals.slice(i * g.nlon, (i + 1) * g.nlon))

const inside = (x, y, ring) => {
  let r = false
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, yi] = ring[i]
    const [xj, yj] = ring[j]
    if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi + 1e-18) + xi) r = !r
  }
  return r
}
const inBasin = (lon, lat, rings) => rings.some((ring) => ring.length > 2 && inside(lon, lat, ring))

const bilinear = (lat, lon) => {
  const fi = (lat - g.lat0) / g.step
  const fj = (lon - g.lon0) / g.step
  const i = Math.max(0, Math.min(g.nlat - 2, Math.floor(fi)))
  const j = Math.max(0, Math.min(g.nlon - 2, Math.floor(fj)))
  const ti = fi - i
  const tj = fj - j
  const vals = [V[i][j], V[i][j + 1], V[i + 1][j], V[i + 1][j + 1]].filter((v) => v !== null && v !== undefined)
  if (!vals.length) return null
  if (vals.length < 4) return vals.reduce((a, b) => a + b, 0) / vals.length
  return V[i][j] * (1 - ti) * (1 - tj) + V[i][j + 1] * (1 - ti) * tj + V[i + 1][j] * ti * (1 - tj) + V[i + 1][j + 1] * ti * tj
}

const cache = new Map()
const basinStats = (bid) => {
  if (cache.has(bid)) return cache.get(bid)
  const rs = ringsById.get(bid) || []
  const pts = rs.flat()
  if (!pts.length) { cache.set(bid, null); return null }
  const xs = pts.map((p) => p[0]); const ys = pts.map((p) => p[1])
  const [x0, x1, y0, y1] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)]
  const vals = []
  for (let i = 0; i < g.nlat; i++) {
    const lat = g.lat0 + i * g.step
    if (lat < y0 || lat > y1) continue
    for (let j = 0; j < g.nlon; j++) {
      const lon = g.lon0 + j * g.step
      if (lon < x0 || lon > x1) continue
      if (V[i][j] === null || V[i][j] === undefined) continue
      if (inBasin(lon, lat, rs)) vals.push(V[i][j])
    }
  }
  const out = vals.length
    ? { cells: vals.length, mean: vals.reduce((a, b) => a + b, 0) / vals.length, max: Math.max(...vals) }
    : { cells: 0, mean: null, max: null }
  cache.set(bid, out)
  return out
}

const places = watch.watched.map((w) => {
  const st = basinStats(w.basin)
  const centre = bilinear(w.lat, w.lon)
  const mean = st && st.mean !== null ? Math.round(st.mean * 100) / 100 : null
  // The warning statistic is the wettest cell inside the basin, not the basin mean. The mean flattened
  // the forecast far harder than it flattened the observed rain (p99 0.32 of the archive against the
  // wettest cell's 0.46), so at 2 mm it was nearly silent: 14% caught and 33% false where the wettest
  // cell caught 41% with 8% false. Water concentrates where the rain falls and runs, and a catchment
  // average is the wrong quantity for that hazard. The mean stays in the file for reference only.
  const value = st && st.max !== null ? Math.round(st.max * 100) / 100 : null
  return {
    name_ar: w.name_ar, name: w.name, kind: w.kind, lat: w.lat, lon: w.lon, basin: w.basin, up: w.up,
    cells: st ? st.cells : 0,
    value, statistic: 'maxCell',
    mean, max: value,
    centre: centre === null ? null : Math.round(centre * 100) / 100,
    warned: value !== null && value >= THRESHOLD,
    warnable: value !== null,
  }
})

const out = {
  source: 'Open-Meteo 0.25° grid, the wettest cell whose centre falls inside the basin polygon',
  statistic: 'maxCell',
  modelTime: grid.modelTime,
  readAt: grid.readAt,
  thresholdMm: THRESHOLD,
  computedAt: new Date().toISOString(),
  count: places.length,
  warnable: places.filter((p) => p.warnable).length,
  warned: places.filter((p) => p.warned).length,
  places,
}
// A watched place without an Arabic name is not a place the page can print. The render filter used
// to hide those rows, which hid the defect instead of fixing it: the file itself must not ship one.
const unnamed = places.filter((p) => !String(p.name_ar || '').trim())
if (unnamed.length) {
  console.error(`${OUT}: ${unnamed.length} watched place(s) have no Arabic name; nothing written`)
  for (const p of unnamed.slice(0, 8)) console.error(`  ${p.kind} at ${p.lat},${p.lon} — name «${p.name}»`)
  process.exit(1)
}
fs.writeFileSync(OUT, JSON.stringify(out, null, 1))
console.log(`${OUT}: ${out.count} places, ${out.warnable} with a basin-mean, ${out.warned} above ${THRESHOLD} mm · model ${grid.modelTime}`)
const top = places.filter((p) => p.mean !== null).sort((a, b) => b.mean - a.mean).slice(0, 6)
for (const p of top) console.log(`  ${(p.name_ar || p.name).slice(0, 24).padEnd(24)} mean ${String(p.mean).padStart(5)} · max ${String(p.max).padStart(5)} · centre ${String(p.centre).padStart(5)} · cells ${p.cells}`)
