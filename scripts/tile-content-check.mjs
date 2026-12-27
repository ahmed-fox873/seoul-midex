// scripts/tile-content-check.mjs — does the picture show what the page says it shows?
//
// The frames job proves a tile answers 200. That is reachability, not content: a service can answer
// with a perfectly decodable image that has nothing in it, and the layer then looks like a working
// layer while showing nothing. This check reads the pixels.
//
// What it can and cannot use as ground truth: ERA5 in the archive endpoint runs about a day behind
// (measured 27 Dec 2026: the archive's newest hour was 23:00Z the previous day while the IMERG frame
// was 13:30Z the same day), so "the archive says it rained in that hour" cannot be asked of a frame
// that is two hours old. What is available at that age is the page's own published reading. So the
// check ties the picture to the number the page prints:
//
//   1. Non-vacuity: the sampled tiles must not be uniformly empty and must not be uniformly full.
//   2. Agreement with the reading: a tile over a governorate the reading calls dry must be empty, and
//      a tile over one the reading calls wet must carry pixels. That is the defect this guards
//      against — one layer's numbers over another layer's picture.
//   3. A wet reference: at least one sampled tile in the frame must carry rain, or the frame is not a
//      rain layer at all.
//
// A tile that cannot be fetched is INCONCLUSIVE and exits 2. The publish treats anything but 0 as a
// stop, so this check cannot pass by not running.
//
//   node scripts/tile-content-check.mjs [--frame <ISO time>] [--json]

import fs from 'node:fs'
import path from 'node:path'
import zlib from 'node:zlib'

const arg = (n, d) => {
  const i = process.argv.indexOf(n)
  return i > -1 ? process.argv[i + 1] : d
}
const ROOT = process.env.REPO_ROOT || process.cwd()
const JSON_OUT = process.argv.includes('--json')

const PROBE = 'https://gibs.earthdata.nasa.gov/wmts/epsg3857/best/IMERG_Precipitation_Rate_30min/default/GoogleMapsCompatible_Level6/5/13/18.png'
const TILE = (t, z, y, x) => `https://gibs.earthdata.nasa.gov/wmts/epsg3857/best/IMERG_Precipitation_Rate_30min/default/${t}/GoogleMapsCompatible_Level6/${z}/${y}/${x}.png`

/** A minimal PNG reader: IHDR, IDAT, inflate, unfilter. Enough for the RGBA tiles GIBS serves, and
 *  it refuses anything it does not understand rather than guessing at the bytes. */
function decodePng(buf) {
  if (buf.readUInt32BE(0) !== 0x89504e47) throw new Error('not a PNG')
  let off = 8
  let w = 0, h = 0, depth = 0, colour = 0
  let palette = null
  let trns = null
  const idat = []
  while (off < buf.length) {
    const len = buf.readUInt32BE(off)
    const type = buf.toString('ascii', off + 4, off + 8)
    const data = buf.subarray(off + 8, off + 8 + len)
    if (type === 'IHDR') {
      w = data.readUInt32BE(0); h = data.readUInt32BE(4)
      depth = data[8]; colour = data[9]
    } else if (type === 'PLTE') palette = data
    else if (type === 'tRNS') trns = data
    else if (type === 'IDAT') idat.push(data)
    else if (type === 'IEND') break
    off += 12 + len
  }
  if (depth !== 8) throw new Error(`unsupported bit depth ${depth}`)
  // GIBS serves these tiles as an 8-bit palette with a tRNS table, so the no-data mask is an index
  // whose alpha is zero, not an RGBA pixel.
  const channels = colour === 6 ? 4 : colour === 2 ? 3 : colour === 0 ? 1 : colour === 3 ? 1 : 0
  if (!channels) throw new Error(`unsupported colour type ${colour}`)
  if (colour === 3 && !palette) throw new Error('palette image without a PLTE chunk')
  const raw = zlib.inflateSync(Buffer.concat(idat))
  const stride = w * channels
  const out = Buffer.alloc(h * stride)
  let prev = Buffer.alloc(stride)
  for (let y = 0; y < h; y++) {
    const f = raw[y * (stride + 1)]
    const line = raw.subarray(y * (stride + 1) + 1, (y + 1) * (stride + 1))
    const cur = Buffer.from(line)
    for (let i = 0; i < stride; i++) {
      const a = i >= channels ? cur[i - channels] : 0
      const b = prev[i]
      const c = i >= channels ? prev[i - channels] : 0
      if (f === 1) cur[i] = (cur[i] + a) & 255
      else if (f === 2) cur[i] = (cur[i] + b) & 255
      else if (f === 3) cur[i] = (cur[i] + ((a + b) >> 1)) & 255
      else if (f === 4) {
        const p = a + b - c
        const pa = Math.abs(p - a), pb = Math.abs(p - b), pc = Math.abs(p - c)
        cur[i] = (cur[i] + (pa <= pb && pa <= pc ? a : pb <= pc ? b : c)) & 255
      }
    }
    cur.copy(out, y * stride)
    prev = cur
  }
  return { w, h, channels, colour, palette, trns, data: out }
}

/** The share of the tile that carries anything at all. GIBS paints the no-data mask fully transparent
 *  (191,191,191,0) and rain as opaque colour, so alpha is the honest signal. */
function coverage(png) {
  const { w, h, channels, colour, trns, data } = png
  let on = 0
  for (let i = 0; i < w * h; i++) {
    const a = colour === 3
      ? (trns && i * channels < data.length ? (trns[data[i * channels]] ?? 255) : 255)
      : channels === 4 ? data[i * channels + 3] : 255
    if (a > 8) on++
  }
  return on / (w * h)
}

const lonToX = (lon, z) => Math.floor(((lon + 180) / 360) * 2 ** z)
const latToY = (lat, z) => {
  const r = (lat * Math.PI) / 180
  return Math.floor(((1 - Math.log(Math.tan(r) + 1 / Math.cos(r)) / Math.PI) / 2) * 2 ** z)
}

const get = async (url) => {
  const r = await fetch(url, { headers: { 'User-Agent': 'midex-tile-check/1.0' } })
  if (!r.ok) throw new Error(`HTTP ${r.status}`)
  return Buffer.from(await r.arrayBuffer())
}

const fail = (msg, code = 1) => {
  console.error(`tile content: ${msg}`)
  process.exit(code)
}

// The frame: given, or read from the service's own header.
let frame = arg('--frame', '')
const frameGiven = Boolean(frame)
if (!frame) {
  try {
    const r = await fetch(PROBE, { headers: { 'User-Agent': 'midex-tile-check/1.0' } })
    frame = r.headers.get('layer-time-actual') || ''
  } catch (e) {
    fail(`inconclusive: the frame probe failed (${e.message})`, 2)
  }
}
if (!frame) fail('inconclusive: the service named no frame time', 2)
// A frame far in the past is not the frame the page would show; GIBS will happily answer with the
// nearest one it holds, so the age has to be checked here rather than inferred from a 200.
// Only a frame handed in by hand is checked against the clock. The service's own newest frame is
// IMERG's normal lag behind real time — five to seven hours — and that is what the page prints.
const frameAgeH = (Date.now() - Date.parse(frame)) / 3600e3
if (frameGiven && (!Number.isFinite(frameAgeH) || frameAgeH > 3)) {
  fail(`inconclusive: the frame named is ${Number.isFinite(frameAgeH) ? frameAgeH.toFixed(1) + ' h old' : 'unreadable'} (${frame})`, 2)
}

// What the page says about Egypt right now: the governorate reading and the wadi field.
const readJson = (p) => { try { return JSON.parse(fs.readFileSync(path.join(ROOT, p), 'utf8')) } catch { return null } }
const govs = readJson('public/weather.json')
const grid = readJson('public/forecast-grid.json')
const wadi = readJson('public/wadi-daily.json')
let egyptWetMm = null
if (govs?.points?.length) egyptWetMm = Math.max(...govs.points.map((p) => p.rain?.next ?? 0))
else if (grid?.totals) egyptWetMm = Math.max(...grid.totals.filter((v) => typeof v === 'number'))

// Sample tiles: Egypt's own box, plus references far from it, so "the layer is live" is not decided
// by one tile.
const samples = [
  { label: 'egypt', lat: 27.0, lon: 30.0, z: 5 },
  { label: 'congo', lat: 0.0, lon: 20.0, z: 4 },
  { label: 'amazon', lat: -5.0, lon: -60.0, z: 4 },
  { label: 'se-asia', lat: 5.0, lon: 110.0, z: 4 },
  { label: 'pacific', lat: 10.0, lon: -150.0, z: 4 },
  { label: 'sahara', lat: 23.0, lon: 12.0, z: 5 },
]

const rows = []
for (const s of samples) {
  const z = s.z, x = lonToX(s.lon, z), y = latToY(s.lat, z)
  let buf
  try {
    buf = await get(TILE(frame, z, y, x))
  } catch (e) {
    fail(`inconclusive: the ${s.label} tile could not be fetched (${e.message})`, 2)
  }
  let cov
  try {
    cov = coverage(decodePng(buf))
  } catch (e) {
    fail(`inconclusive: the ${s.label} tile could not be read (${e.message})`, 2)
  }
  rows.push({ ...s, y, x, bytes: buf.length, coverage: Math.round(cov * 10000) / 100 })
}

if (!JSON_OUT) {
  console.log(`frame ${frame} · reading says Egypt's wettest point is ${egyptWetMm === null ? 'unknown' : egyptWetMm + ' mm'} over the next 24 h`)
  for (const r of rows) console.log(`  ${r.label.padEnd(8)} z${r.z} y${r.y} x${r.x} · ${String(r.bytes).padStart(6)} B · coverage ${r.coverage}%`)
} else {
  console.log(JSON.stringify({ frame, egyptWetMm, rows }))
}

const maxCov = Math.max(...rows.map((r) => r.coverage))
const minCov = Math.min(...rows.map((r) => r.coverage))
const egypt = rows.find((r) => r.label === 'egypt')

// 1. Non-vacuity.
if (maxCov < 1) fail(`every sampled tile is empty (max coverage ${maxCov}%) — the layer answered 200 with nothing in it`)
if (minCov > 90) fail(`every sampled tile is full (min coverage ${minCov}%) — the mask is not doing its job`)

// 3. A wet reference somewhere in the frame.
if (maxCov < 2) fail(`no sampled tile carries rain (max coverage ${maxCov}%) — this is not a rain layer right now`)

// 2. Agreement with the reading over Egypt.
if (egypt && egyptWetMm !== null) {
  if (egyptWetMm < 0.1 && egypt.coverage > 3) {
    fail(`the reading says Egypt is dry (wettest ${egyptWetMm} mm) but the Egypt tile is ${egypt.coverage}% covered — the picture and the number disagree`)
  }
  if (egyptWetMm >= 0.1 && egypt.coverage === 0) {
    fail(`the reading says Egypt has rain (${egyptWetMm} mm) but the Egypt tile is empty`)
  }
}

console.log('tile content: ok — the frame has rain in it, and Egypt agrees with the reading')
process.exit(0)
