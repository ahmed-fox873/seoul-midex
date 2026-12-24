/** Batched point readings, one request per layer, through the provider module.
 *
 *  Three layers, three requests, never one per place:
 *   - every basin on the national map, one point at the basin centre
 *   - every governorate, the four numbers the front card used to show for Cairo alone
 *   - the five detailed coastal wadis keep their own 30-point sampling (lib/catchment.ts)
 *
 *  A request carries the whole list of coordinates, so the page cannot show two places read at
 *  two different moments: `readAt` is when this batch was taken and every row carries it.
 *
 *  The provider itself lives in lib/weather.ts. This file must not name one.
 *
 *  Two rules this file exists to keep (24 Dec 2026, after the provider answered 429 under load):
 *   1. A limit is not a failure to give up on. A 429 or a 5xx is retried with backoff, honouring
 *      Retry-After; a request that still fails is a failed request, not a dark page.
 *   2. A number is never shown as if it were fresh when it is not. The last good reading is kept
 *      and served, but it comes back marked stale with its age, and the page prints that. A
 *      stale-but-labelled reading is honest; a silent one is the thing to avoid. */

import { provider, type PointNow, type PointRain, type Pt } from './weather'

export type { PointNow, PointRain, Pt }

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))

/** One request, retried on the answers that are worth asking again: 429 (the provider's limit) and
 *  5xx. Backoff is 0.4 s, 1.2 s, 3 s with jitter, and Retry-After wins when the server sends it. A
 *  4xx that is not 429 will not improve by asking again, so it comes straight back. */
export function retryFetch(fetchImpl: typeof fetch = fetch, attempts = 3): typeof fetch {
  const wrapped = async (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
    for (let i = 0; i < attempts; i++) {
      try {
        const r = await fetchImpl(input, init)
        const retriable = r.status === 429 || r.status >= 500
        if (!retriable || i === attempts - 1) return r
        const ra = Number(r.headers?.get?.('retry-after'))
        const wait = Number.isFinite(ra) && ra > 0 ? Math.min(ra * 1000, 8000) : 400 * 3 ** i + Math.random() * 200
        await sleep(wait)
      } catch (e) {
        if (i === attempts - 1) throw e
        await sleep(400 * 3 ** i + Math.random() * 200)
      }
    }
    throw new Error('unreachable')
  }
  return wrapped as typeof fetch
}

export async function fetchPointRain(pts: Pt[], fetchImpl: typeof fetch = retryFetch()) {
  return provider.hourlyPrecip(pts, fetchImpl)
}

export async function fetchPointNow(pts: Pt[], fetchImpl: typeof fetch = retryFetch()) {
  return provider.current(pts, fetchImpl)
}

/** A small localStorage store, so the last good reading survives a reload and a provider that is
 *  answering 429. It never throws: a browser with storage switched off loses the cache, not the page. */
function readStore<T>(key: string): { v: T; at: number } | null {
  try {
    const raw = localStorage.getItem(key)
    if (!raw) return null
    const c = JSON.parse(raw)
    return c && c.v ? (c as { v: T; at: number }) : null
  } catch {
    return null
  }
}

function writeStore<T>(key: string, v: T) {
  try {
    localStorage.setItem(key, JSON.stringify({ v, at: Date.now() }))
  } catch {
    /* a cache that cannot be written is not an error */
  }
}

/** The hourly reading published by the refresh job (.github/workflows/weather.yml).
 *
 *  The page reads this file first and calls the provider live only when it is missing or older than
 *  three hours. That is what stops the site spending the provider's daily quota once per visitor,
 *  and what keeps a busy morning from turning the numbers dark. The file's shape is the provider's
 *  shape - `now` is a PointNow, `rain` is a PointRain - so nothing above this module has to know
 *  which source answered. */
export type Snapshot = {
  source: string
  licence?: string
  readAt: string
  modelTime?: string
  points: { id: number; now: PointNow; rain: PointRain }[]
}

const SNAPSHOT_URL = 'weather.json'
const SNAPSHOT_MAX_AGE_MS = 3 * 3600e3
const SNAPSHOT_KEY = 'seoul.snapshot.v1'

/** A reading, and whether it is the current one. `stale` is true when the file is older than the
 *  freshness window or when the network did not answer and the last good copy was served instead. */
export type Reading<T> = { v: T; stale: boolean; fromCache: boolean; ageMs: number }

const ageOf = (iso?: string) => {
  const t = iso ? Date.parse(iso) : NaN
  return Number.isFinite(t) ? Date.now() - t : Infinity
}

export async function fetchSnapshot(fetchImpl: typeof fetch = fetch): Promise<Reading<Snapshot> | null> {
  let got: Snapshot | null = null
  try {
    const r = await retryFetch(fetchImpl)(SNAPSHOT_URL, { cache: 'no-store' })
    if (r.ok) {
      const j = (await r.json()) as Snapshot
      if (j?.points?.length && j.readAt) got = j
    }
  } catch {
    /* the cache below is the answer when the file cannot be read */
  }
  if (got) {
    writeStore(SNAPSHOT_KEY, got)
    const ageMs = ageOf(got.readAt)
    return { v: got, stale: !(ageMs <= SNAPSHOT_MAX_AGE_MS), fromCache: false, ageMs }
  }
  const c = readStore<Snapshot>(SNAPSHOT_KEY)
  if (c?.v?.points?.length && c.v.readAt) {
    return { v: c.v, stale: true, fromCache: true, ageMs: ageOf(c.v.readAt) }
  }
  return null
}

/** One gridded forecast field for the whole country (0.25 degrees), written by the refresh job.
 *
 *  Map colours and forecast numbers both read this one field, so a coloured basin and the figure
 *  beside it cannot come from different sources: they are the same cell or an interpolation of it. */
export type ForecastGrid = {
  source: string
  basis?: string
  readAt: string
  modelTime: string
  window: string
  grid: { lat0: number; lon0: number; step: number; nlat: number; nlon: number }
  hours: string[]
  totals: number[]
}

const GRID_URL = 'forecast-grid.json'
// The refresh job rebuilds the field every six hours, which is how often the models behind it run,
// so a field younger than that is current. Anything older is served but printed with its age.
const GRID_MAX_AGE_MS = 7 * 3600e3
const GRID_KEY = 'seoul.grid.v1'

export async function fetchForecastGrid(fetchImpl: typeof fetch = fetch): Promise<Reading<ForecastGrid> | null> {
  let got: ForecastGrid | null = null
  try {
    const r = await retryFetch(fetchImpl)(GRID_URL, { cache: 'no-store' })
    if (r.ok) {
      const g = (await r.json()) as ForecastGrid
      if (g?.totals?.length && g.grid) got = g
    }
  } catch {
    /* the cache below is the answer when the file cannot be read */
  }
  if (got) {
    writeStore(GRID_KEY, got)
    const ageMs = ageOf(got.readAt)
    return { v: got, stale: !(ageMs <= GRID_MAX_AGE_MS), fromCache: false, ageMs }
  }
  const c = readStore<ForecastGrid>(GRID_KEY)
  if (c?.v?.totals?.length && c.v.grid) {
    return { v: c.v, stale: true, fromCache: true, ageMs: ageOf(c.v.readAt) }
  }
  return null
}

/** Nearest cell of the grid, or null when the point is outside it. */
export function gridValueAt(g: ForecastGrid, lat: number, lon: number): number | null {
  const { lat0, lon0, step, nlat, nlon } = g.grid
  const i = Math.round((lat - lat0) / step)
  const j = Math.round((lon - lon0) / step)
  if (i < 0 || j < 0 || i >= nlat || j >= nlon) return null
  const v = g.totals[i * nlon + j]
  return typeof v === 'number' ? v : null
}

/** The five detailed coastal basins, sampled by the refresh job with the same sampler the page uses
 *  (scripts/wadis.mjs is a port of lib/catchment.ts). Same shape as `TownSeries`, so the table and
 *  the dry-state line cannot tell which answered.
 *
 *  This exists because the headline table used to need a live call of 150 points from every
 *  visitor, and on 24 December the provider answered 429 and left the table empty. A file cannot be
 *  rate-limited. */
export type WadiSeries = { town: string; mean: number; max: number; points: number; past: number; next: number }

const WADI_URL = 'wadis.json'
const WADI_MAX_AGE_MS = 7 * 3600e3
const WADI_KEY = 'seoul.wadis.v1'

export async function fetchWadiSeries(fetchImpl: typeof fetch = fetch): Promise<Reading<{ series: WadiSeries[]; readAt: string; modelTime?: string }> | null> {
  let got: { series: WadiSeries[]; readAt: string; modelTime?: string } | null = null
  try {
    const r = await retryFetch(fetchImpl)(WADI_URL, { cache: 'no-store' })
    if (r.ok) {
      const j = (await r.json()) as { series?: WadiSeries[]; readAt?: string; modelTime?: string }
      if (j?.series?.length && j.readAt) got = { series: j.series, readAt: j.readAt, modelTime: j.modelTime }
    }
  } catch {
    /* the cache below is the answer when the file cannot be read */
  }
  if (got) {
    writeStore(WADI_KEY, got)
    const ageMs = ageOf(got.readAt)
    return { v: got, stale: !(ageMs <= WADI_MAX_AGE_MS), fromCache: false, ageMs }
  }
  const c = readStore<{ series: WadiSeries[]; readAt: string; modelTime?: string }>(WADI_KEY)
  if (c?.v?.series?.length && c.v.readAt) {
    return { v: c.v, stale: true, fromCache: true, ageMs: ageOf(c.v.readAt) }
  }
  return null
}
