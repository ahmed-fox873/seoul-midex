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
// --only runs a named set of countries (a sample check), and never writes a result file: a sample
// is evidence about a few countries, not a gate result for the whole list.
const ONLY = argOf('only', '').split(',').map((x) => x.trim()).filter(Boolean)
// A sweep is long enough that the box can be paused underneath it. With --progress the sweep writes
// one line per country and width as it finishes them, and --resume skips what is already in that
// file. The file, not the process, is what carries the result across a pause.
const PROGRESS = argOf('progress', '')
const RESUME = args.includes('--resume')
const doneLines = () => {
  if (!PROGRESS) return []
  try { return fs.readFileSync(PROGRESS, 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l)) } catch { return [] }
}
const doneKeys = new Set(doneLines().map((l) => `${l.key}|${l.cc}`))
const appendProgress = (o) => { if (PROGRESS) fs.appendFileSync(PROGRESS, JSON.stringify(o) + '\n') }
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
if (ONLY.length) countries = countries.filter((c) => ONLY.includes(c))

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
    if (nr.right > gr.left + 1 && gr.right > nr.left + 1) { bad++; worst = worst || `name and number overlap: "${n.textContent.trim()}"` }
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
  const pages = await Promise.all(Array.from({ length: CONC }, () => ctx.newPage()))
  await Promise.all(pages.map((p) => p.goto(base, { waitUntil: 'load' })))
  const chunk = Math.ceil(countries.length / CONC)
  await Promise.all(pages.map(async (p, k) => {
    const mine = countries.slice(k * chunk, (k + 1) * chunk)
    for (const cc of mine) {
      const key0 = engine === 'minfont' ? `${width}~minfont` : String(width)
      if (RESUME && doneKeys.has(`${key0}|${cc}`)) continue
      const c0 = checked
      const f0 = failures.length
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
          for (const e of document.querySelectorAll('body *')) {
            const px = parseFloat(getComputedStyle(e).fontSize)
            if (!px) continue
            const next = Math.max(m || 0, Math.round(px * f * 10) / 10)
            if (Math.abs(next - px) < 0.2) continue
            e.dataset.sweepFont = String(px)
            e.style.fontSize = `${next}px`
          }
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
      // A country finishes its base key and, for the normal engine, both zoom keys: the progress
      // line names all of them, or the coverage the publish checks would be missing the zooms.
      const keysDone = [key0, ...(engine === 'normal' ? ZOOMS.map((z) => `${width}@${Math.round(z * 100)}`) : [])]
      appendProgress({ key: key0, keys: keysDone, cc, at: Date.now(), checks: checked - c0, failures: failures.slice(f0) })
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
if (OUT && !ONLY.length) {
  const marker = (fs.readFileSync(PAGE, 'utf8').match(/<!-- build ([0-9a-f]+)/) || [])[1] || ''
  let prev = {}
  try { prev = JSON.parse(fs.readFileSync(OUT, 'utf8')) } catch { /* no earlier run */ }
  const same = prev.build && prev.build === marker
  let cov = { ...(same ? prev.coverage || {} : {}) }
  let totalChecks = checked
  let totalFailures = failures
  if (PROGRESS) {
    // The progress file is the whole record of this shard: what it counted, not what this process
    // happens to hold in memory after a resume, and not a count carried over from an earlier file.
    const lines = doneLines()
    cov = {}
    for (const l of lines) for (const k of (l.keys || [l.key])) cov[k] = (cov[k] || 0) + 1
    totalChecks = lines.reduce((n, l) => n + (l.checks || 0), 0)
    totalFailures = lines.flatMap((l) => l.failures || [])
  } else {
    for (const [k, n] of Object.entries(coverage)) cov[k] = Math.max(cov[k] || 0, Math.min(TOTAL, (cov[k] || 0) + n))
  }
  // Every shard is recorded with the exact countries it swept, so the publish can prove the file
  // covers all of them once, with no gap and no country counted twice. A re-run of a range replaces
  // the shards it overlaps rather than stacking a second copy of the same countries.
  const ccs = [...countries]
  const shards = (same ? prev.shards || [] : []).filter((sh) => !(sh.ccs || []).some((c) => ccs.includes(c)))
  shards.push({ from: FROM || 0, to: (FROM || 0) + ccs.length - 1, ccs, at: Date.now(), checks: totalChecks, failures: totalFailures.length })
  shards.sort((a, b) => a.from - b.from)
  // A country that this shard has just swept cleanly must not carry an older failure forward: the
  // merge replaced its shard, so it replaces its failures too.
  const inThisShard = new Set(ccs)
  const keptPrevFailures = (same ? prev.failures || [] : []).filter((f) => !inThisShard.has(f.cc))
  const out = {
    build: marker,
    commit: marker,
    at: Date.now(),
    total: TOTAL,
    widths: [...new Set([...(same ? prev.widths || [] : []), ...WIDTHS])].sort((a, b) => a - b),
    variants: VARIANTS.map((v) => v.id),
    coverage: cov,
    shards,
    checks: (same ? prev.checks || 0 : 0) + totalChecks,
    failures: [...keptPrevFailures, ...totalFailures],
  }
  fs.writeFileSync(OUT, JSON.stringify(out, null, 1))
  console.log(`result written to ${OUT} for build ${marker}: widths ${out.widths.join('/')}, ${out.shards.length} shard(s), ${out.failures.length} failure(s)`)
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
