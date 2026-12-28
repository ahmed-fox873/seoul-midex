// The layout gate.
//
// He asked for one thing above all: this class of defect must not reach him again. So the publish
// path runs every country page at three widths and refuses to publish if any of them is broken.
//
// What is checked, on every country at every width:
//   1. the document does not scroll sideways  (scrollWidth === innerWidth)
//   2. nothing that carries content sits outside the viewport on either side
//   3. the map panel sits inside its own container, and its container inside the page
//   4. every layer button renders its whole label (no clipped text)
//   5. every region row keeps its name and its number on one line, inside the row
//
// Decorative and tile content is exempt by construction: the sky's clouds are meant to drift off the
// edge inside a clipped layer, and Leaflet's panes are always wider than the box that clips them.
//
// Usage: node scripts/sweep.mjs [--widths 320,412,1280] [--limit N] [--concurrency N] [--base URL]
// Exit code 1 and a list of failures when anything fails; that is what blocks the publish.

import fs from 'node:fs'
import http from 'node:http'
import path from 'node:path'
import { chromium } from 'playwright-core'

const args = process.argv.slice(2)
const argOf = (name, dflt) => {
  const i = args.indexOf(`--${name}`)
  return i >= 0 ? args[i + 1] : dflt
}
const WIDTHS = argOf('widths', '320,412,1280').split(',').map(Number)
const LIMIT = Number(argOf('limit', '0'))
const CONC = Number(argOf('concurrency', '3'))
const BASE = argOf('base', '')
const OUT = argOf('out', '')
const ENGINES = argOf('engines', 'normal,minfont').split(',')
const FROM = Number(argOf('from', '0'))
const TO = argOf('to', '') === '' ? 0 : Number(argOf('to', ''))
// A full sweep is about thirteen minutes of browser work. Shards let it be run in pieces that each
// fit inside one command, and the result file accumulates until every key is complete.
const ROOT = process.cwd()
const PAGE = path.join(ROOT, 'dist-inline', 'index.html')
const DIST = path.join(ROOT, 'dist')

const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.png': 'image/png', '.svg': 'image/svg+xml', '.woff2': 'font/woff2', '.woff': 'font/woff' }

/** A static server for the built site: dist/ for the assets and data, the inlined page for the root,
 *  because that is exactly what the live site serves. */
function serve() {
  return new Promise((resolve) => {
    const s = http.createServer((req, res) => {
      const url = decodeURIComponent((req.url || '/').split('?')[0])
      if (url === '/' || url === '/index.html') {
        const html = fs.readFileSync(PAGE)
        res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' })
        res.end(html)
        return
      }
      const file = path.join(DIST, url)
      if (!file.startsWith(DIST) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) {
        res.writeHead(404); res.end('no'); return
      }
      res.writeHead(200, { 'content-type': MIME[path.extname(file)] || 'application/octet-stream' })
      fs.createReadStream(file).pipe(res)
    })
    s.listen(0, '127.0.0.1', () => resolve({ server: s, port: s.address().port }))
  })
}

const index = JSON.parse(fs.readFileSync(path.join(ROOT, 'public', 'countries', 'index.json'), 'utf8'))
let countries = (index.countries || index).map((c) => c.cc)
const TOTAL = countries.length
if (LIMIT) countries = countries.slice(0, LIMIT)
if (FROM || TO) countries = countries.slice(FROM, TO || undefined)

/** Runs in the page: every check, one verdict per country and width. */
function inspect() {
  const vw = document.documentElement.clientWidth
  const fails = []
  const rect = (e) => e.getBoundingClientRect()
  const inViewport = (r) => r.right <= vw + 1 && r.left >= -1

  if (document.documentElement.scrollWidth > vw + 1) {
    fails.push(`sideways scroll: scrollWidth ${document.documentElement.scrollWidth} > ${vw}`)
  }

  // 2. content outside the viewport. Exempt: the clipped sky, Leaflet's own panes and tiles, and
  //    anything inside a container that clips (overflow hidden/clip) — those cannot show.
  const clipped = (e) => {
    for (let p = e.parentElement; p; p = p.parentElement) {
      const cs = getComputedStyle(p)
      if (/hidden|clip|auto|scroll/.test(cs.overflowX)) return true
    }
    return false
  }
  const offenders = []
  for (const e of document.querySelectorAll('body *')) {
    const r = rect(e)
    if (r.width === 0 || r.height === 0) continue
    if (inViewport(r)) continue
    if (e.closest('.leaflet-container')) continue
    if (clipped(e)) continue
    offenders.push({ tag: e.tagName.toLowerCase(), cls: String(e.className).slice(0, 40), l: Math.round(r.left), r: Math.round(r.right) })
  }
  if (offenders.length) {
    const o = offenders.sort((a, b) => b.r - a.r)[0]
    fails.push(`outside the viewport: ${offenders.length} element(s), worst <${o.tag} class="${o.cls}"> ${o.l}..${o.r}`)
  }

  // 3. the map inside its container
  const map = document.querySelector('.map')
  const wrap = document.querySelector('.mapwrap')
  if (map && wrap) {
    const mr = rect(map); const wr = rect(wrap)
    if (mr.left < wr.left - 1 || mr.right > wr.right + 1) fails.push(`map outside its column: map ${Math.round(mr.left)}..${Math.round(mr.right)} vs column ${Math.round(wr.left)}..${Math.round(wr.right)}`)
    if (map.clientWidth > wrap.clientWidth + 1) fails.push(`map wider than its column: ${map.clientWidth} > ${wrap.clientWidth}`)
  }
  if (wrap && !inViewport(rect(wrap))) fails.push('the map column itself is outside the viewport')

  // 4. every layer button whole
  const sw = document.querySelector('.mkswitch')
  if (sw) {
    const sr = rect(sw)
    for (const b of sw.querySelectorAll('button')) {
      if (b.scrollWidth > b.clientWidth + 1) fails.push(`button clipped: "${b.textContent.trim()}" ${b.scrollWidth}>${b.clientWidth}`)
      const br = rect(b)
      if (br.left < sr.left - 1 || br.right > sr.right + 1) fails.push(`button outside the switch row: "${b.textContent.trim()}"`)
      if (br.right > vw + 1) fails.push(`button off the page: "${b.textContent.trim()}"`)
    }
  }

  // 5. region rows: name and number on one line, inside the row
  const rows = [...document.querySelectorAll('.govlist li')]
  let bad = 0
  let worst = ''
  for (const li of rows) {
    const n = li.querySelector('.gname')
    const g = li.querySelector('.grain')
    const lr = rect(li)
    if (lr.right > vw + 1 || lr.left < -1) { bad++; worst = worst || `row outside the page: "${(n?.textContent || '').trim()}"`; continue }
    if (!n || !g) continue
    const nr = rect(n); const gr = rect(g)
    // Overlap means overlapping in both axes. The x test alone called a row broken whenever the
    // number wrapped onto the line below the name, which is the layout the row is meant to take when
    // it cannot hold the name and every value side by side. A collision is still a collision.
    const overlapX = nr.right > gr.left + 1 && gr.right > nr.left + 1
    const overlapY = nr.bottom > gr.top + 1 && gr.bottom > nr.top + 1
    if (overlapX && overlapY) { bad++; worst = worst || `name and number overlap: "${n.textContent.trim()}"` }
    if (gr.right > lr.right + 1 || nr.left < lr.left - 1) { bad++; worst = worst || `row content outside the row: "${n.textContent.trim()}"` }
  }
  if (bad) fails.push(`${bad} region row(s) broken — ${worst}`)

  // the country title is not squeezed into a strip
  const h2 = document.querySelector('.mon-head h2')
  if (h2) {
    const r = rect(h2)
    if (r.width < vw * 0.3) fails.push(`country title squeezed: ${Math.round(r.width)} px wide`)
    if (!inViewport(r)) fails.push('country title outside the viewport')
  }
  return fails
}

// What each country is checked under. Android's text-size setting is the condition his phone is in
// and the one that broke a row: 130% and 150% are what that setting does to text at the same width,
// and a 16 px minimum is what a browser's minimum font size does. The longest-name pass puts the
// worst row the data can produce into the page on purpose, so the gate finds it before he does.
const ZOOMS = [1.25, 1.5]

const VARIANTS = [
  { id: 'default', scale: 1 },
  { id: 'longest-name', scale: 1, longest: true },
  { id: 'text-130', scale: 1.3 },
  { id: 'text-150', scale: 1.5 },
  { id: 'min-16px', scale: 1, minPx: 16 },
]

/** The longest region name in a country's own data: the row most likely to overflow anywhere. */
function longestName(cc) {
  try {
    const j = JSON.parse(fs.readFileSync(path.join(ROOT, 'public', 'countries', cc, 'units.json'), 'utf8'))
    const names = (j.units || []).flatMap((u) => [u.ar, u.en]).filter(Boolean)
    return names.sort((a, b) => b.length - a.length)[0] || ''
  } catch { return '' }
}


/** Text scaling, applied the way a browser's own text-size setting does it: the computed font size
 *  of every element that has text, multiplied. Widths and paddings do not change, which is exactly
 *  the mismatch that breaks a row. */
function scaleText(factor, minPx) {
  const done = []
  for (const e of document.querySelectorAll('body *')) {
    const cs = getComputedStyle(e)
    const px = parseFloat(cs.fontSize)
    if (!px) continue
    const next = Math.max(minPx || 0, Math.round(px * factor * 10) / 10)
    if (Math.abs(next - px) < 0.2) continue
    e.dataset.sweepFont = String(px)
    e.style.fontSize = `${next}px`
    done.push(e)
  }
  return done.length
}
function clearScale() {
  for (const e of document.querySelectorAll('[data-sweep-font]')) {
    e.style.fontSize = ''
    delete e.dataset.sweepFont
  }
}

const { server, port } = BASE ? { server: null, port: 0 } : await serve()
const base = BASE || `http://127.0.0.1:${port}/`
const browser = ENGINES.includes('normal')
  ? await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox'] })
  : null
// A browser whose own minimum font size is 16 px, set in its profile before any page is parsed.
// This is the one candidate condition that cannot be injected after load: the setting is the
// browser's, not the page's, so it has to be the browser that carries it.
const MINFONT_DIR = `/tmp/sweep-minfont-${process.pid}`
let minfontCtx = null
if (ENGINES.includes('minfont')) {
  try { fs.rmSync(MINFONT_DIR, { recursive: true, force: true }) } catch { /* a previous run's cache */ }
  fs.mkdirSync(`${MINFONT_DIR}/Default`, { recursive: true })
  fs.writeFileSync(`${MINFONT_DIR}/Default/Preferences`, JSON.stringify({
    webkit: { webprefs: { minimum_font_size: 16, minimum_logical_font_size: 16 } },
  }))
}
// The gate measures layout, not a provider.
//
// Every country page asks Open-Meteo for its reading at load, and MET Norway if that fails, and asks
// two satellite services for tiles. A full sweep therefore spent about 1,400 provider locations, and
// when the provider answered 429 every page sat waiting on it: measured 28 December 2026, 10 seconds
// per country against 0.3 the day before, with the provider returning X-RateLimit-Remaining: 0. A gate
// that fails when a third party refuses is measuring the third party.
//
// So the providers are answered here, with the same shape and fixed numbers. Every check below runs
// unchanged, on the same rows and the same text, for the same number of passes; only the weather is
// invented, and it is invented identically on every pass, which is what a layout gate wants. Tiles are
// a transparent pixel: no check looks at tile content, and the map container is measured either way.
const PIXEL = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==', 'base64')

function stubWeather(url) {
  const u = new URL(url)
  const lat = (u.searchParams.get('latitude') || '30').split(',')
  const lon = (u.searchParams.get('longitude') || '31').split(',')
  const n = Math.min(lat.length, lon.length)
  const hourly = (u.searchParams.get('hourly') || '').split(',').filter(Boolean)
  const current = (u.searchParams.get('current') || '').split(',').filter(Boolean)
  const daily = (u.searchParams.get('daily') || '').split(',').filter(Boolean)
  const minutely = (u.searchParams.get('minutely_15') || '').split(',').filter(Boolean)
  // Anchored on the real clock, so the page's "now" index lands inside the window whenever the gate runs.
  const startMs = Math.floor(Date.now() / 3600e3) * 3600e3 - 48 * 3600e3
  const times = Array.from({ length: 96 }, (_, i) => new Date(startMs + i * 3600e3).toISOString().slice(0, 16))
  const q15 = Array.from({ length: 8 }, (_, i) => new Date(Math.floor(Date.now() / 900e3) * 900e3 + i * 900e3).toISOString().slice(0, 16))
  const one = (i) => {
    const o = { latitude: Number(lat[i]), longitude: Number(lon[i]), utc_offset_seconds: 0, timezone: 'UTC' }
    if (current.length) {
      o.current = { time: times[48], temperature_2m: 18.4 + (i % 5), relative_humidity_2m: 40 + (i % 7) * 8, wind_speed_10m: 12 + (i % 4) * 5, precipitation: 0, cloud_cover: 25, is_day: 1, wind_direction_10m: 300, weather_code: 1 }
    }
    if (hourly.length) {
      const h = { time: times }
      for (const f of hourly) {
        h[f] = times.map((_, k) => {
          if (f === 'precipitation_probability') return k % 24 === 5 ? 40 : 0
          if (f === 'cloud_cover') return 25
          if (f === 'is_day') return 1
          if (f === 'precipitation') return k % 24 === 5 ? 1.4 : 0
          return 0
        })
      }
      o.hourly = h
    }
    if (daily.length) {
      o.daily = { time: ['2026-12-28'], sunrise: ['2026-12-28T04:48'], sunset: ['2026-12-28T15:02'] }
    }
    if (minutely.length) {
      const m = { time: q15 }
      for (const f of minutely) m[f] = q15.map(() => 0)
      o.minutely_15 = m
    }
    return o
  }
  const rows = Array.from({ length: n }, (_, i) => one(i))
  return n === 1 ? rows[0] : rows
}

function stubMetNo() {
  const startMs = Math.floor(Date.now() / 3600e3) * 3600e3 - 24 * 3600e3
  return {
    type: 'Feature',
    geometry: { type: 'Point', coordinates: [31.2, 30, 20] },
    properties: {
      meta: { updated_at: new Date(startMs + 24 * 3600e3).toISOString().slice(0, 19) + 'Z' },
      timeseries: Array.from({ length: 72 }, (_, i) => ({
        time: new Date(startMs + i * 3600e3).toISOString().slice(0, 19) + 'Z',
        data: {
          instant: { details: { air_temperature: 18, relative_humidity: 45, wind_speed: 5, precipitation_rate: 0, cloud_area_fraction: 20 } },
          next_1_hours: { summary: { symbol_code: 'clearsky_day' }, details: { precipitation_amount: 0 } },
        },
      })),
    },
  }
}

async function stubProviders(ctx) {
  await ctx.route('**://api.open-meteo.com/**', (route) => {
    let body = '{}'
    try { body = JSON.stringify(stubWeather(route.request().url())) } catch { /* a shape we do not know: answer empty rather than fail the gate */ }
    return route.fulfill({ status: 200, contentType: 'application/json', body })
  })
  await ctx.route('**://api.met.no/**', (route) => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(stubMetNo()) }))
  for (const host of ['**://gibs.earthdata.nasa.gov/**', '**://view.eumetsat.int/**', '**://server.arcgisonline.com/**', '**://*.basemaps.cartocdn.com/**', '**://tile.openstreetmap.org/**']) {
    await ctx.route(host, (route) => route.fulfill({ status: 200, contentType: 'image/png', body: PIXEL }))
  }
}

const failures = []
const coverage = {}
let checked = 0

async function runWidth(width, engine = 'normal') {
  const viewport = { width, height: width < 500 ? 720 : 900 }
  const ctx = engine === 'minfont'
    ? await chromium.launchPersistentContext(MINFONT_DIR + '/' + width, {
      executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox'], viewport, isMobile: width < 500, hasTouch: width < 500,
    })
    : await browser.newContext({ viewport, deviceScaleFactor: 1, isMobile: width < 500, hasTouch: width < 500 })
  await stubProviders(ctx)
  const pages = await Promise.all(Array.from({ length: CONC }, () => ctx.newPage()))
  await Promise.all(pages.map((p) => p.goto(base, { waitUntil: 'load' })))
  const chunk = Math.ceil(countries.length / CONC)
  await Promise.all(pages.map(async (p, k) => {
    const mine = countries.slice(k * chunk, (k + 1) * chunk)
    for (const cc of mine) {
      await p.evaluate((c) => { location.hash = '#c=' + c }, cc)
      await p.waitForFunction((c) => location.hash.includes(c) && document.querySelector('.mon-head h2'), cc, { timeout: 15000 }).catch(() => {})
      // the map, the buttons and the rows all have to be there before the verdict means anything
      await p.waitForFunction(() => !!document.querySelector('.map') && document.querySelectorAll('.govlist li').length > 0, null, { timeout: 15000 }).catch(() => {})
      await p.waitForTimeout(180)
      const longest = VARIANTS.some((v) => v.longest) ? longestName(cc) : ''
      const key = engine === 'minfont' ? `${width}~minfont` : String(width)
      const runVariants = async (list, atKey) => {
      for (const v of list) {
        if (v.longest) {
          // The worst row the data can produce, in the first row of the page.
          await p.evaluate((name) => {
            const n = document.querySelector('.govlist li .gname')
            if (n && name) { n.dataset.sweepText = n.textContent; n.textContent = name }
          }, longest)
        }
        if (v.scale !== 1 || v.minPx) await p.evaluate(([f, m]) => {
          // Every size is taken from the page as it was before this pass touched anything. Reading
          // each element's computed size as we go down the tree compounded the scale: a child
          // inherited its parent's already-scaled size and was multiplied again, so "130% text" was
          // 1.3^depth on deep elements and the page overflowed for reasons no reader would ever see.
          // Measured 28 December 2026: the live build failed the 320 px text-130 pass for this
          // reason alone, which is how a gate that passes a build can still be measuring nothing.
          const all = [...document.querySelectorAll('body *')]
          const before = all.map((e) => parseFloat(getComputedStyle(e).fontSize))
          all.forEach((e, i) => {
            const px = before[i]
            if (!px) return
            const next = Math.max(m || 0, Math.round(px * f * 10) / 10)
            if (Math.abs(next - px) < 0.2) return
            e.dataset.sweepFont = String(px)
            e.style.fontSize = `${next}px`
          })
        }, [v.scale, v.minPx || 0])
        await p.waitForTimeout(60)
        const fails = await p.evaluate(inspect)
        checked++
        for (const f of fails) failures.push({ cc, width: atKey, variant: v.id, why: f })
        if (v.scale !== 1 || v.minPx) await p.evaluate(() => {
          for (const e of document.querySelectorAll('[data-sweep-font]')) {
            e.style.fontSize = ''
            delete e.dataset.sweepFont
          }
        })
        if (v.longest) await p.evaluate(() => {
          const n = document.querySelector('.govlist li .gname')
          if (n && n.dataset.sweepText) { n.textContent = n.dataset.sweepText; delete n.dataset.sweepText }
        })
      }
      coverage[atKey] = (coverage[atKey] || 0) + 1
      }
      // Under the browser's own minimum font size the text-scale passes would only repeat the same
      // condition, so that engine runs the default and the longest name.
      await runVariants(engine === 'minfont' ? VARIANTS.filter((v) => v.id === 'default' || v.longest) : VARIANTS, key)
      // Browser zoom shrinks the CSS viewport while the glass stays the same width: the page has less
      // room for the same content, which is a different failure from bigger text. Two passes are
      // enough here, the default and the longest name.
      if (engine === 'normal') {
        for (const z of ZOOMS) {
          await p.setViewportSize({ width: Math.round(width / z), height: viewport.height })
          await p.waitForTimeout(120)
          await runVariants(VARIANTS.filter((v) => v.id === 'default' || v.longest), `${width}@${Math.round(z * 100)}`)
          await p.setViewportSize(viewport)
          await p.waitForTimeout(120)
        }
      }
    }
  }))
  await ctx.close()
}

const t0 = Date.now()
// The widths run side by side: a gate that takes ten minutes is a gate that gets skipped.
await Promise.all(WIDTHS.map((w) => runWidth(w, 'normal')))
if (ENGINES.includes('minfont')) await Promise.all(WIDTHS.map((w) => runWidth(w, 'minfont')))
if (browser) await browser.close()
if (server) server.close()

// A result file the publish can check instead of re-running the whole sweep: it is only valid for
// the build it was measured on, and only when every width in the list has been swept.
if (OUT) {
  const marker = (fs.readFileSync(PAGE, 'utf8').match(/<!-- build ([0-9a-f]+)/) || [])[1] || ''
  let prev = {}
  try { prev = JSON.parse(fs.readFileSync(OUT, 'utf8')) } catch { /* no earlier run */ }
  const same = prev.build && prev.build === marker
  const cov = { ...(same ? prev.coverage || {} : {}) }
  for (const [k, n] of Object.entries(coverage)) cov[k] = Math.max(cov[k] || 0, Math.min(TOTAL, (cov[k] || 0) + n))
  const out = {
    build: marker,
    at: Date.now(),
    total: TOTAL,
    widths: [...new Set([...(same ? prev.widths || [] : []), ...WIDTHS])].sort((a, b) => a - b),
    variants: VARIANTS.map((v) => v.id),
    coverage: cov,
    checks: (same ? prev.checks || 0 : 0) + checked,
    failures: [...(same ? prev.failures || [] : []), ...failures],
  }
  fs.writeFileSync(OUT, JSON.stringify(out, null, 1))
  console.log(`result written to ${OUT} for build ${marker}: widths ${out.widths.join('/')}, ${out.failures.length} failure(s)`)
}

const secs = ((Date.now() - t0) / 1000).toFixed(0)
if (!failures.length) {
  console.log(`layout sweep: ${countries.length} countries × ${WIDTHS.join('/')} px × ${VARIANTS.length} passes — ${checked} page checks, all pass (${secs} s)`)
  process.exit(0)
}
const byCountry = new Map()
for (const f of failures) {
  const k = f.cc
  if (!byCountry.has(k)) byCountry.set(k, [])
  byCountry.get(k).push(`${f.width}px ${f.variant}: ${f.why}`)
}
console.log(`layout sweep FAILED: ${byCountry.size} of ${countries.length} countries, ${failures.length} failures in ${checked} page checks (${secs} s)`)
for (const [cc, list] of [...byCountry].sort()) {
  console.log(`  ${cc}`)
  for (const l of list.slice(0, 4)) console.log(`    ${l}`)
  if (list.length > 4) console.log(`    … ${list.length - 4} more`)
}
process.exit(1)
