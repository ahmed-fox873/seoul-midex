// Real transect: from the Red Sea coast at Ras Gharib inland into the wadi catchment.
// Elevation from Open-Meteo's elevation API (Copernicus DEM GLO-90).
const A = { lat: 28.3597, lon: 33.0787 }   // coast at Ras Gharib
const B = { lat: 28.0500, lon: 32.5500 }   // inland, head of the catchment
const N = 64
const lat = [], lon = []
for (let i = 0; i < N; i++) {
  const t = i / (N - 1)
  lat.push(+(A.lat + (B.lat - A.lat) * t).toFixed(5))
  lon.push(+(A.lon + (B.lon - A.lon) * t).toFixed(5))
}
const url = `https://api.open-meteo.com/v1/elevation?latitude=${lat.join(',')}&longitude=${lon.join(',')}`
const r = await fetch(url)
if (!r.ok) { console.error('HTTP', r.status); process.exit(1) }
const j = await r.json()
const el = j.elevation
// distance in km along the line (haversine)
const R = 6371
const km = [0]
for (let i = 1; i < N; i++) {
  const dLat = (lat[i] - lat[i-1]) * Math.PI/180, dLon = (lon[i] - lon[i-1]) * Math.PI/180
  const a = Math.sin(dLat/2)**2 + Math.cos(lat[i-1]*Math.PI/180)*Math.cos(lat[i]*Math.PI/180)*Math.sin(dLon/2)**2
  km.push(+(km[i-1] + 2*R*Math.asin(Math.sqrt(a))).toFixed(2))
}
const out = {
  source: 'Open-Meteo Elevation API',
  dataset: 'Copernicus DEM GLO-90',
  retrieved: new Date().toISOString(),
  from: A, to: B,
  points: km.map((k, i) => ({ km: k, m: el[i] })),
}
await (await import('node:fs/promises')).mkdir('src/data', { recursive: true })
await (await import('node:fs/promises')).writeFile('src/data/transect.json', JSON.stringify(out))
console.log('points', out.points.length, 'max m', Math.max(...el), 'length km', km[km.length-1])
