/** National rain field from the same forecast grid, one request.
 *  Cells are drawn only where the 24-hour total is at least 0.5 mm, so the map never paints
 *  a dry country as if it were raining; the count of sampled cells is shown beside the layer. */
export type Cell = { lat: number; lon: number; mm: number }

export const GRID = { lat0: 22, lat1: 31.7, lon0: 24.7, lon1: 36.9, n: 15 }

export async function fetchRainField(fetchImpl: typeof fetch = fetch): Promise<{ cells: Cell[]; sampled: number; readAt: string; horizon: 'next24' }> {
  const pts: [number, number][] = []
  for (let i = 0; i < GRID.n; i++)
    for (let j = 0; j < GRID.n; j++) {
      const lat = GRID.lat0 + ((i + 0.5) / GRID.n) * (GRID.lat1 - GRID.lat0)
      const lon = GRID.lon0 + ((j + 0.5) / GRID.n) * (GRID.lon1 - GRID.lon0)
      pts.push([+lat.toFixed(3), +lon.toFixed(3)])
    }
  const url =
    `https://api.open-meteo.com/v1/forecast?latitude=${pts.map((p) => p[0]).join(',')}` +
    `&longitude=${pts.map((p) => p[1]).join(',')}&hourly=precipitation&forecast_days=2&timezone=UTC`
  const r = await fetchImpl(url)
  if (!r.ok) throw new Error(`Open-Meteo HTTP ${r.status}`)
  const j = await r.json()
  const list = Array.isArray(j) ? j : [j]
  const times: string[] = list[0].hourly.time
  const now = Date.now()
  const start = times.findIndex((t) => new Date(t + 'Z').getTime() > now)
  const win = times.map((t, i) => i).slice(Math.max(0, start), Math.max(0, start) + 24)
  const cells: Cell[] = []
  list.forEach((o: any, i: number) => {
    const mm = win.reduce((s, k) => s + (o.hourly.precipitation[k] ?? 0), 0)
    if (mm >= 0.5) cells.push({ lat: pts[i][0], lon: pts[i][1], mm })
  })
  return { cells, sampled: pts.length, readAt: new Date().toISOString(), horizon: 'next24' }
}
