// Travel time per wadi: Kirpich time of concentration on measured geometry + DEM relief.
// L = longest flow path approximated by the farthest sampled vertex from the outlet;
// S = (zmax - zoutlet) / L. Kirpich: Tc[min] = 0.0195 * L[m]^0.77 * S^-0.385
import fs from 'node:fs'
const C = JSON.parse(fs.readFileSync('src/data/catchments.json', 'utf8')).towns
const R = 6371
const dist = (a, b) => {
  const dLat = (b[1] - a[1]) * Math.PI / 180, dLon = (b[0] - a[0]) * Math.PI / 180
  const la = (a[1] + b[1]) / 2 * Math.PI / 180
  return 2 * R * Math.asin(Math.sqrt(Math.sin(dLat / 2) ** 2 + Math.cos(la) * Math.cos(la) * Math.sin(dLon / 2) ** 2))
}
const out = []
let first = true
for (const [name, t] of Object.entries(C)) {
  if (!first) await new Promise((r) => setTimeout(r, 14000)); first = false
  if (!t.ring) { console.log('skip', name); continue }
  const ring = t.ring
  // Outlet = the ring vertex nearest the town, then corrected to the lowest sampled
  // vertex within 25 km of it: water leaves the basin at its low point, and the vertex
  // nearest the town can sit up in the mountains.
  let oi = 0, best = 1e9
  ring.forEach((p, i) => { const d = dist(p, [t.lon, t.lat]); if (d < best) { best = d; oi = i } })
  const outlet = ring[oi]
  // Open-Meteo elevation takes at most 100 points per request: stride the ring.
  const step = Math.ceil(ring.length / 95)
  const sub = ring.filter((_, i) => i % step === 0)
  if (!sub.includes(outlet)) sub.push(outlet)
  const lats = sub.map(p => p[1].toFixed(4)).join(','), lons = sub.map(p => p[0].toFixed(4)).join(',')
  const r = await fetch(`https://api.open-meteo.com/v1/elevation?latitude=${lats}&longitude=${lons}`)
  const e = await r.json()
  const z = e.elevation
  if (!z) { console.error(name, JSON.stringify(e).slice(0, 200)); continue }
  // Lowest point on the basin boundary = where water leaves it (the coast, for a coastal basin).
  let li = 0
  z.forEach((v, i) => { if (v < z[li]) li = i })
  const outletZ = z[li]
  const outletPt = sub[li]
  let kmax = 0
  sub.forEach((p) => { const d = dist(outletPt, p); if (d > kmax) kmax = d })
  const zmax = Math.max(...z)
  const L = kmax * 1000
  const S = Math.max((zmax - outletZ) / L, 1e-4)
  const Tc = 0.0195 * Math.pow(L, 0.77) * Math.pow(S, -0.385)
  out.push({ name, outlet: outletPt, L_km: +(kmax).toFixed(1), z_outlet: Math.round(outletZ), z_max: Math.round(zmax), S: +S.toFixed(4), tc_min: Math.round(Tc) })
}
fs.writeFileSync('src/data/travel.json', JSON.stringify(out, null, 2))
console.log(out.map(o => `${o.name}: L ${o.L_km} km, ${o.z_outlet}→${o.z_max} m, S ${o.S}, Tc ${o.tc_min} min (${(o.tc_min/60).toFixed(1)} h)`).join('\n'))
