// The 1000-run check, as a harness that can be re-run after every change.
//
//   node scripts/verify1000.mjs --url https://ahmed-fox873.github.io/seoul-midex/ --runs 1000
//
// What it proves, exactly: on the served URL, in a fresh browser context each time, the page returns
// 200, carries the build marker we expect, paints the sky layer from a reading, draws the map with
// tiles and basin labels, renders the governorate rows with parseable numbers, throws no console or
// page error, and does not overflow the viewport.
//
// What it does NOT prove: that the weather is correct. A page can pass all of this while its reading
// is wrong, because the check compares the page against itself, not against the sky. The hindcast
// script and the news check are what test the data.
//
// Any single failure resets the streak to zero and is recorded, then the run continues: the number
// reported is the longest unbroken streak, never a total of passes.
import { chromium } from 'playwright-core'
import fs from 'node:fs'

const arg = (name, fallback) => {
  const i = process.argv.indexOf(name)
  return i > -1 ? process.argv[i + 1] : fallback
}
const URL_ = arg('--url', 'https://ahmed-fox873.github.io/seoul-midex/')
const RUNS = Number(arg('--runs', '1000'))
const WORKERS = Number(arg('--workers', '3'))
const OUT = arg('--out', '/workspace/pw/verify1000.json')
const WIDTHS = [360, 1366]
const state = fs.existsSync(OUT)
  ? JSON.parse(fs.readFileSync(OUT, 'utf8'))
  : { url: URL_, runs: 0, streak: 0, best: 0, failures: [], startedAt: new Date().toISOString() }

const save = () => fs.writeFileSync(OUT, JSON.stringify(state, null, 1))

const browser = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox'] })

async function once(width) {
  const ctx = await browser.newContext({
    viewport: { width, height: 780 },
    isMobile: width < 500,
    hasTouch: width < 500,
  })
  const page = await ctx.newPage()
  const errors = []
  page.on('pageerror', (e) => errors.push('pageerror: ' + e.message))
  page.on('console', (m) => {
    if (m.type() !== 'error') return
    const text = m.text().slice(0, 200)
    // A third party failing to serve a tile or a font is recorded separately: it is not this page
    // failing, and treating it as one would make the streak a measure of NASA's uptime.
    // A third party refusing a pixel read (GIBS occasionally serves a tile without its CORS header)
    // is recorded, not counted against the page: the page already drops that tile and keeps the dots
    // it can read from the others.
    if (/Failed to load resource/i.test(text) || /Access to image at .*gibs\.earthdata\.nasa\.gov/i.test(text)) missing.push(text)
    else errors.push('console: ' + text)
  })
  let docStatus = 0
  const missing = []
  page.on('response', (r) => {
    if (r.url().startsWith(URL_.split('?')[0])) docStatus = r.status()
    if (r.status() >= 400) missing.push(`${r.status()} ${r.url().slice(0, 160)}`)
  })

  const t0 = Date.now()
  await page.goto(URL_, { waitUntil: 'domcontentloaded' })
  // Wait for the page to have actually painted what the checks look at, rather than a fixed sleep.
  await page.waitForSelector('.govlist li', { timeout: 20000 }).catch(() => {})
  await page.waitForSelector('img.leaflet-tile-loaded', { timeout: 20000 }).catch(() => {})
  // The sky paints itself from its own request; wait for a reading to land rather than for a fixed
  // delay, and let a slow provider take up to fifteen seconds before it counts as a failure.
  await page.waitForFunction(() => getComputedStyle(document.documentElement).getPropertyValue('--sky-a').trim() !== '', null, { timeout: 15000 }).catch(() => {})
  await page.waitForTimeout(600)
  const r = await page.evaluate(() => {
    const cs = getComputedStyle(document.documentElement)
    const map = document.querySelector('.leaflet-container')
    const tiles = document.querySelectorAll('img.leaflet-tile-loaded').length
    const rows = [...document.querySelectorAll('.govlist li')].map((li) => li.textContent || '')
    const labels = document.querySelectorAll('.basinlabel').length
    const skyVars = ['--sky-a', '--sky-b', '--sky-cloud', '--sky-sun-op', '--sky-moon-op'].map((n) => cs.getPropertyValue(n).trim())
    return {
      marker: (document.documentElement.innerHTML.match(/build ([0-9a-f]{7})/) || [])[1] || null,
      sky: !!document.querySelector('.sky'),
      skyVars,
      skySource: document.documentElement.dataset.sky || 'none',
      mapCanvas: !!document.querySelector('.leaflet-container canvas'),
      tiles,
      labels,
      rows: rows.length,
      rowsNumeric: rows.filter((t) => /\d/.test(t)).length,
      overflow: document.documentElement.scrollWidth - window.innerWidth,
      width: window.innerWidth,
    }
  })
  await ctx.close()

  const fails = []
  const notes = []
  if (docStatus !== 200) fails.push(`document status ${docStatus}`)
  if (!r.marker) fails.push('no build marker')
  if (!r.sky) fails.push('no sky layer')
  // Any of these is a real reading: fetched now, kept from a recent visit, or the published one.
  // Only the neutral placeholder fails, because that means the scene is not showing weather at all.
  if (!['live', 'cached', 'published'].includes(r.skySource)) fails.push('sky not painted from a reading (' + r.skySource + ')')
  if (r.skyVars.some((v) => !v)) fails.push('sky vars unset: ' + r.skyVars.join('|'))
  if (!r.mapCanvas) fails.push('no map canvas')
  if (r.tiles < 1) fails.push('no basemap tiles loaded')
  if (r.labels < 1) fails.push('no basin labels')
  if (r.rows < 20) fails.push(`governorate rows ${r.rows}`)
  if (r.rowsNumeric < r.rows) fails.push(`governorate rows without a number ${r.rows - r.rowsNumeric}`)
  if (r.overflow > 1) fails.push(`overflow ${r.overflow}px at ${r.width}`)
  if (missing.length) notes.push('resource: ' + missing.slice(0, 3).join(' , '))
  if (errors.length) fails.push(errors[0])
  return { ok: fails.length === 0, fails, notes, ms: Date.now() - t0, marker: r.marker }
}

let i = 0
const queue = Array.from({ length: RUNS }, (_, k) => k)
const worker = async () => {
  for (;;) {
    const k = queue.shift()
    if (k === undefined) return
    const width = WIDTHS[k % WIDTHS.length]
    const res = await once(width)
  state.runs++
  if (res.notes.length) state.notes = [...(state.notes || []).slice(-50), ...res.notes.map((n) => ({ at: new Date().toISOString(), n }))]
  if (res.ok) {
    state.streak++
    if (state.streak > state.best) state.best = state.streak
  } else {
    state.streak = 0
    state.failures.push({ at: new Date().toISOString(), width, fails: res.fails })
    console.log(`FAIL at run ${state.runs} (${width}px): ${res.fails.join('; ')} — streak reset to 0`)
  }
    if (state.runs % 10 === 0) {
      console.log(`${state.runs} runs · current streak ${state.streak} · best ${state.best} · last ${res.ms} ms`)
      save()
    }
  }
}
await Promise.all(Array.from({ length: WORKERS }, () => worker()))
save()
console.log(`done: ${state.runs} runs, best unbroken streak ${state.best}, failures ${state.failures.length}`)
await browser.close()
