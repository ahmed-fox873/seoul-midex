/** The page refreshes its own numbers.
 *
 *  The three readings the page shows used to arrive only as files committed by a scheduled job:
 *  `weather.json` (the governorate reading), `wadis.json` (the five detailed basins) and
 *  `rainline.json` (the rain along the Ras Gharib line). When the job is late the files age, and a
 *  flood screen showing yesterday's rain is the one place a day matters. So after the first paint
 *  the page now asks the provider itself for a reading of exactly the same shape, and uses it when
 *  it is newer than the file.
 *
 *  The rules this file exists to keep:
 *   1. Nothing here runs before the first paint, and nothing the map needs waits on it: the map is
 *      drawn from the files, and a live reading replaces a number when it arrives.
 *   2. A provider is not asked more than once per TTL, however many times the page reloads: the
 *      last live reading is kept in localStorage with the moment it was taken.
 *   3. A provider that refuses (429 is the normal answer when its allowance runs out) is not asked
 *      again for ten minutes, and the page keeps the file with its own time on it. A refusal never
 *      empties a block and never turns into a claim of freshness.
 *   4. Weight: only what is stale is fetched. A reading under an hour old costs nothing, the
 *      governorate refresh is one request, and the two series are fetched only after six hours. */

import catchments from '../data/catchments.json'
import transect from '../data/transect.json'
import govsData from '../data/govs-points.json'
import { provider, type Pt } from './weather'
import { fetchCatchmentRain, type Ring, type TownSeries } from './catchment'
import { retryFetch } from './places'
import type { Snapshot, WadiSeries } from './places'

export type RainPoint = { km: number; past: number; next: number }
export type WadiLive = { series: WadiSeries[]; readAt: string; modelTime?: string }
export type RainlineLive = { points: RainPoint[]; retrieved: string }

type Kind = 'snapshot' | 'wadi' | 'rainline'

export type LiveState = {
  snapshot: Snapshot | null
  wadi: WadiLive | null
  rainline: RainlineLive | null
}

/** A reading is fetched only when the file it replaces is older than this. */
const STALE_MS: Record<Kind, number> = {
  snapshot: 1 * 3600e3,
  wadi: 6 * 3600e3,
  rainline: 6 * 3600e3,
}
/** How long a live reading is trusted before the provider is asked again. */
const TTL_MS = 15 * 60e3
/** How long a refusal is respected. */
const BACKOFF_MS = 10 * 60e3
const KEY = 'seoul.live.v1'

const state: LiveState = { snapshot: null, wadi: null, rainline: null }
const subs = new Set<() => void>()
const notify = () => subs.forEach((f) => f())

type Stored = Partial<Record<Kind, { v: unknown; at: number }>>
let stored: Stored = {}
try {
  const raw = localStorage.getItem(KEY)
  if (raw) stored = JSON.parse(raw) as Stored
} catch {
  /* a browser with storage switched off keeps the page, not the cache */
}
const keep = () => {
  try {
    localStorage.setItem(KEY, JSON.stringify(stored))
  } catch {
    /* nothing to do: the reading still shows, it just will not survive a reload */
  }
}
if (stored.snapshot?.v) state.snapshot = stored.snapshot.v as Snapshot
if (stored.wadi?.v) state.wadi = stored.wadi.v as WadiLive
if (stored.rainline?.v) state.rainline = stored.rainline.v as RainlineLive

export const live = () => state

export function subscribeLive(cb: () => void) {
  subs.add(cb)
  return () => {
    subs.delete(cb)
  }
}

/** Anything that has to happen off the critical path happens here. */
function afterPaint(fn: () => void) {
  const w = window as unknown as { requestIdleCallback?: (f: () => void, o?: { timeout: number }) => void }
  if (typeof w.requestIdleCallback === 'function') w.requestIdleCallback(fn, { timeout: 4000 })
  else window.setTimeout(fn, 1500)
}

const queued = new Set<Kind>()
const inFlight = new Set<Kind>()
const failedAt: Partial<Record<Kind, number>> = {}

/** Ask for a live reading of `kind` when the file the page is showing is older than `ageMs`. */
export function requestLive(kind: Kind, ageMs: number) {
  if (ageMs < STALE_MS[kind]) return
  if (queued.has(kind) || inFlight.has(kind)) return
  const c = stored[kind]
  if (c && Date.now() - c.at < TTL_MS) return
  if (failedAt[kind] && Date.now() - failedAt[kind]! < BACKOFF_MS) return
  queued.add(kind)
  afterPaint(() => {
    queued.delete(kind)
    void run(kind)
  })
}

async function run(kind: Kind) {
  inFlight.add(kind)
  try {
    if (kind === 'snapshot') {
      const pts = GOVERNORATES.map((g) => ({ lat: g.lat, lon: g.lon }))
      const r = await provider.snapshot(pts, retryFetch())
      const snapshot: Snapshot = {
        source: provider.id,
        licence: 'CC BY 4.0',
        readAt: r.readAt,
        modelTime: r.modelTime,
        points: GOVERNORATES.map((g, i) => ({ id: g.id, now: r.rows[i].now, rain: r.rows[i].rain })),
      }
      state.snapshot = snapshot
      stored.snapshot = { v: snapshot, at: Date.now() }
    } else if (kind === 'wadi') {
      const towns = Object.entries(TOWNS).map(([town, t]) => ({ town, ring: t.ring }))
      const r = await fetchCatchmentRain(towns, retryFetch())
      const w: WadiLive = { series: r.series, readAt: r.readAt, modelTime: r.modelTime }
      state.wadi = w
      stored.wadi = { v: w, at: Date.now() }
    } else {
      const r = await provider.hourlyPrecip(LINE.map((p) => ({ lat: p.lat, lon: p.lon })), retryFetch())
      const points: RainPoint[] = LINE.map((p, i) => ({ km: p.km, past: r.rows[i].past, next: r.rows[i].next }))
      const rl: RainlineLive = { points, retrieved: r.readAt }
      state.rainline = rl
      stored.rainline = { v: rl, at: Date.now() }
    }
    keep()
    notify()
  } catch {
    // The file stays on the page with its own time, which is the honest answer. Ask again later.
    failedAt[kind] = Date.now()
  } finally {
    inFlight.delete(kind)
  }
}

type Town = { hybas_id: number; area_km2: number; ring: Ring }
const TOWNS = catchments.towns as unknown as Record<string, Town>

type Gov = { id: number; lat: number; lon: number }
const GOVERNORATES = govsData as unknown as Gov[]

/** The Ras Gharib line, 16 points from the coast to the catchment head: the same line the chart
 *  draws, rebuilt here so the series and the profile can never describe different places. */
const N = 16
const LINE: { km: number; lat: number; lon: number }[] = (() => {
  const A = (transect as { from: { lat: number; lon: number } }).from
  const B = (transect as { to: { lat: number; lon: number } }).to
  const lat: number[] = []
  const lon: number[] = []
  for (let i = 0; i < N; i++) {
    const t = i / (N - 1)
    lat.push(+(A.lat + (B.lat - A.lat) * t).toFixed(4))
    lon.push(+(A.lon + (B.lon - A.lon) * t).toFixed(4))
  }
  const R = 6371
  const km = [0]
  for (let i = 1; i < N; i++) {
    const dLat = ((lat[i] - lat[i - 1]) * Math.PI) / 180
    const dLon = ((lon[i] - lon[i - 1]) * Math.PI) / 180
    const a =
      Math.sin(dLat / 2) ** 2 +
      Math.cos((lat[i - 1] * Math.PI) / 180) * Math.cos((lat[i] * Math.PI) / 180) * Math.sin(dLon / 2) ** 2
    km.push(+(km[i - 1] + 2 * R * Math.asin(Math.sqrt(a))).toFixed(2))
  }
  return km.map((k, i) => ({ km: k, lat: lat[i], lon: lon[i] }))
})()

export type { Pt }
