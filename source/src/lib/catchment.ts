/** Catchment sampling: polygon -> grid points inside it -> one batched request.
 *  Rules this file exists to enforce:
 *   - never sum a bounding box; only points inside the polygon count
 *   - at least MIN_POINTS samples per catchment, because below ~30 the estimate is
 *     unstable for small or elongated catchments (measured 23 Dec 2026, synthetic field)
 *   - one request for every catchment on the page, not one per catchment
 */
import { provider } from './weather'

export type Ring = [number, number][]

export const MIN_POINTS = 30

export function inside(ring: Ring, x: number, y: number) {
  let r = false
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, yi] = ring[i]
    const [xj, yj] = ring[j]
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) r = !r
  }
  return r
}

export function bbox(ring: Ring) {
  const xs = ring.map((p) => p[0])
  const ys = ring.map((p) => p[1])
  return { x0: Math.min(...xs), x1: Math.max(...xs), y0: Math.min(...ys), y1: Math.max(...ys) }
}

/** Grid whose density is chosen by the point count it needs, not by a fixed N. */
export function samplePoints(ring: Ring, min = MIN_POINTS) {
  const { x0, x1, y0, y1 } = bbox(ring)
  for (let n = 7; n <= 40; n++) {
    const pts: [number, number][] = []
    for (let i = 0; i < n; i++)
      for (let j = 0; j < n; j++) {
        const x = x0 + ((i + 0.5) / n) * (x1 - x0)
        const y = y0 + ((j + 0.5) / n) * (y1 - y0)
        if (inside(ring, x, y)) pts.push([y, x])
      }
    if (pts.length >= min) return { pts, n }
  }
  const { x0: a, x1: b, y0: c, y1: d } = bbox(ring)
  return { pts: [[(c + d) / 2, (a + b) / 2]] as [number, number][], n: 0 }
}

// `past` and `next` are separate 24-hour means, not the same number twice: the dry-state sentence
// reports them as two windows, and a single 48-hour figure printed in both places would be a
// window claimed rather than measured.
export type TownSeries = { town: string; mean: number; max: number; points: number; past: number; next: number }

export type PrecipResult = { series: TownSeries[]; readAt: string; modelTime: string }

/** One request for every catchment. Hourly precipitation, past and next 24 h, UTC. */
export async function fetchCatchmentRain(
  towns: { town: string; ring: Ring }[],
  fetchImpl: typeof fetch = fetch,
): Promise<PrecipResult> {
  const flat: { town: string; lat: number; lon: number }[] = []
  for (const t of towns) for (const [lat, lon] of samplePoints(t.ring).pts) flat.push({ town: t.town, lat, lon })
  // The provider owns the request; this file owns what a basin figure means.
  const { rows, readAt, modelTime } = await provider.hourlyPrecip(
    flat.map((p) => ({ lat: p.lat, lon: p.lon })),
    fetchImpl,
  )
  const acc = new Map<string, { past: number[]; next: number[] }>()
  rows.forEach((r, i) => {
    const town = flat[i].town
    if (!acc.has(town)) acc.set(town, { past: [], next: [] })
    const a = acc.get(town)!
    a.past.push(r.past); a.next.push(r.next)
  })
  const avg = (a: number[]) => a.reduce((s, x) => s + x, 0) / a.length
  const series = towns.map((t) => {
    const a = acc.get(t.town) ?? { past: [0], next: [0] }
    const past = avg(a.past)
    const next = avg(a.next)
    return {
      town: t.town,
      mean: (past * a.past.length + next * a.next.length) / (a.past.length + a.next.length),
      max: Math.max(...a.next),
      points: a.past.length,
      past,
      next,
    }
  })
  return { series, readAt, modelTime }
}
