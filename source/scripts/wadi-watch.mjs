// scripts/wadi-watch.mjs — the places a wadi warning can speak about, derived from data.
//
// He will not name cities, so the list is computed. A settlement qualifies when
//   · it is a city, town, village or hamlet in OSM's populated places,
//   · its level-7 HydroBASINS catchment has 50–3,000 km² upstream (a wadi, not the Nile),
//   · and that catchment has at least 100 m of relief (a wadi has slope; a Delta patch does not).
//
// The relief and the area come from files the site already carries, so this script needs only the
// settlements. It fetches them from HOT's HDX export for the country, which is dated, and it prints
// that date: a stale settlement list is worse than none.
//
//   node scripts/wadi-watch.mjs [--iso3 EGY] [--out public/wadi-watch.json]

import fs from 'node:fs'
import path from 'node:path'

const arg = (n, d) => {
  const i = process.argv.indexOf(n)
  return i > -1 ? process.argv[i + 1] : d
}
const ROOT = process.env.REPO_ROOT || process.cwd()
const ISO3 = arg('--iso3', 'EGY')
const OUT = arg('--out', 'public/wadi-watch.json')
const MIN_UP = Number(arg('--min-up', '50'))
const MAX_UP = Number(arg('--max-up', '3000'))
const MIN_RELIEF = Number(arg('--min-relief', '100'))
// Relief alone is not enough: a 2,900 km² basin on the Delta's edge carries 107 m of relief and is
// still flat ground. The gradient is what separates a wadi from a wide, gently sloping patch.
const MIN_GRADIENT = Number(arg('--min-gradient', '0.05'))

const facts = JSON.parse(fs.readFileSync(path.join(ROOT, 'src/data/basin-facts.json'), 'utf8'))
const relief = new Map(facts.filter((f) => f.zmax !== undefined && f.zmin !== undefined).map((f) => [f.id, f.zmax - f.zmin]))
const ids = JSON.parse(fs.readFileSync(path.join(ROOT, 'src/data/basins-eg-ids.json'), 'utf8')).basins
const area = new Map(ids.map((b) => [b.id, b.area]))
const centres = JSON.parse(fs.readFileSync(path.join(ROOT, 'src/data/basin-centres.json'), 'utf8'))
const names = new Map(JSON.parse(fs.readFileSync(path.join(ROOT, 'src/data/basin-names.json'), 'utf8')).map((n) => [n.id, n.ar || n.name]))

// The published watch list, if there is one: it carries each settlement's basin and upstream area,
// which come from the HydroBASINS graph. That graph is a build-time artefact (a 40 MB continental
// shapefile), so the list is rebuilt from it deliberately rather than on every refresh.
const prev = (() => {
  try { return JSON.parse(fs.readFileSync(path.join(ROOT, 'src/data/wadi-watch-source.json'), 'utf8')) } catch { return null }
})()
if (!prev) {
  console.error('no src/data/wadi-watch-source.json: run the graph pass first (see WARNING-DESIGN.md)')
  process.exit(1)
}

const rows = prev.settlements
  .filter((s) => s.up >= MIN_UP && s.up <= MAX_UP && ['city', 'town', 'village', 'hamlet'].includes(s.kind))
  .filter((s) => (relief.get(s.basin) ?? -1) >= MIN_RELIEF)
  .filter((s) => (area.get(s.basin) ?? 0) > 0 && (relief.get(s.basin) ?? 0) / Number(area.get(s.basin)) >= MIN_GRADIENT)
  .map((s) => ({
    name: s.name, name_ar: s.name_ar || '', kind: s.kind, lat: Math.round(s.lat * 1e4) / 1e4, lon: Math.round(s.lon * 1e4) / 1e4,
    basin: s.basin, up: Math.round(s.up), area: Math.round(area.get(s.basin) ?? 0), relief: relief.get(s.basin) ?? null,
    gradient: Math.round((1000 * ((relief.get(s.basin) ?? 0) / Math.max(1, area.get(s.basin) ?? 1)))) / 1000,
    basin_name: names.get(s.basin) || '',
  }))
  .sort((a, b) => b.up - a.up)

const out = {
  source: `OSM populated places (HOT/HDX ${ISO3}, ${prev.settlementsDate || 'date unknown'}) · HydroBASINS level 7 · relief from the basin elevation sample`,
  iso3: ISO3,
  rule: { upstreamKm2: [MIN_UP, MAX_UP], minReliefM: MIN_RELIEF, minGradientMPerKm2: MIN_GRADIENT, kinds: ['city', 'town', 'village', 'hamlet'] },
  computedAt: new Date().toISOString(),
  count: rows.length,
  watched: rows,
}
fs.writeFileSync(OUT, JSON.stringify(out, null, 1))
const byKind = rows.reduce((m, r) => { m[r.kind] = (m[r.kind] || 0) + 1; return m }, {})
console.log(`${OUT}: ${rows.length} places watched ${JSON.stringify(byKind)}`)
for (const r of rows.slice(0, 12)) console.log(`  ${String(r.up).padStart(5)} km² · relief ${String(r.relief).padStart(4)} m · ${(r.name_ar || r.name).slice(0, 26)} (${r.kind})`)
