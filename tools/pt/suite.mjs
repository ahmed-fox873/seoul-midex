import puppeteer from 'puppeteer-core'
import fs from 'node:fs'

const BASE = 'http://127.0.0.1:8791/'
const SHOTS = '/tmp/shots'
const SERVE = '/tmp/serve'
fs.mkdirSync(SHOTS, { recursive: true })

const sleep = (ms) => new Promise(r => setTimeout(r, ms))
const rm = (p) => { try { fs.unlinkSync(p) } catch {} }

function omBody(u) {
  const p = new URL(u).searchParams
  const n = (p.get('latitude') || '0').split(',').length
  const now = Math.floor(Date.now() / 3600e3) * 3600e3
  const times = Array.from({ length: 72 }, (_, i) => new Date(now - 24 * 3600e3 + i * 3600e3).toISOString().slice(0, 19))
  if ((p.get('hourly') || '').includes('precipitation')) {
    const one = { hourly: { time: times, precipitation: times.map(() => 0) } }
    return n > 1 ? Array.from({ length: n }, () => one) : one
  }
  const one = { current: { temperature_2m: 19.5, relative_humidity_2m: 55, wind_speed_10m: 11, precipitation: 0, time: times[24], interval: 900 } }
  return n > 1 ? Array.from({ length: n }, () => one) : one
}

const browser = await puppeteer.launch({ executablePath: '/usr/bin/google-chrome', headless: 'new', args: ['--no-sandbox', '--disable-dev-shm-usage'] })

const MEASURE = () => {
  const txt = (s) => [...document.querySelectorAll(s)].map(e => e.textContent.replace(/\s+/g, ' ').trim())
  const r = document.querySelector('.map')?.getBoundingClientRect()
  const rows = [...document.querySelectorAll('.govlist li')].map(li => li.textContent.replace(/\s+/g, ' ').trim())
  return {
    map: r ? { w: Math.round(r.width), h: Math.round(r.height) } : null,
    geo: txt('.geolabel span'),
    caps: txt('.map-cap'),
    stale: txt('.map-cap.stale'),
    legendH: Math.round(document.querySelector('.maplegend')?.getBoundingClientRect().height || 0),
    govCount: rows.length, govFirst: rows[0], govLast: rows[rows.length - 1],
    govDash: rows.filter(x => x.includes('—')).length,
    states: txt('.state'),
    dry: txt('.dry-line'),
    monSrc: txt('.mon-src'),
    docW: document.documentElement.scrollWidth, winW: innerWidth,
    tiles: document.querySelectorAll('img.leaflet-tile-loaded').length,
  }
}

async function shot(page, name, width) {
  const box = await page.evaluate(() => {
    const e = document.querySelector('.monitor'); const r = e.getBoundingClientRect()
    return { x: 0, y: Math.round(r.top + scrollY), width: innerWidth, height: Math.min(Math.round(r.height), 1700) }
  })
  await page.screenshot({ path: `${SHOTS}/${name}-${width}.png`, clip: box })
}

async function run(name, width, { block = [], fakeProvider = false, before } = {}) {
  if (before) before()
  const ctx = await browser.createBrowserContext()
  const page = await ctx.newPage()
  await page.setViewport({ width, height: 900 })
  if (block.length || fakeProvider) {
    await page.setRequestInterception(true)
    page.on('request', (req) => {
      const u = req.url()
      if (block.some(b => u.includes(b))) return req.abort()
      if (fakeProvider && u.includes('api.open-meteo.com')) {
        return req.respond({ status: 200, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: JSON.stringify(omBody(u)) })
      }
      req.continue()
    })
  }
  await page.goto(BASE, { waitUntil: 'networkidle2', timeout: 60000 }).catch(e => console.log(name, 'goto', e.message))
  await sleep(6500)
  console.log(name, width, JSON.stringify(await page.evaluate(MEASURE)))
  await shot(page, name, width)
  if (name === 'fresh') {
    const el = await page.$('.mapwrap')
    if (el) await el.screenshot({ path: `${SHOTS}/map-${width}.png` })
  }
  await ctx.close()
}

// 1 fresh: the real grid file and a fresh reading
for (const w of [1366, 390]) await run('fresh', w, { before: () => { fs.copyFileSync('/tmp/forecast-grid.json', SERVE + '/forecast-grid.json'); fs.copyFileSync('/tmp/fx-fresh.json', SERVE + '/weather.json'); fs.copyFileSync('/tmp/fx-wadis.json', SERVE + '/wadis.json') } })

// 2 dry: provider answers zero, grid zero, reading zero
await run('dry', 1366, { fakeProvider: true, before: () => { fs.copyFileSync('/tmp/fx-grid-zero.json', SERVE + '/forecast-grid.json'); fs.copyFileSync('/tmp/fx-dry.json', SERVE + '/weather.json'); fs.copyFileSync('/tmp/fx-wadis-zero.json', SERVE + '/wadis.json') } })
await run('dry', 390, { fakeProvider: true })

// 3 one governorate missing from the reading
await run('partial', 1366, { fakeProvider: true, before: () => { fs.copyFileSync('/tmp/forecast-grid.json', SERVE + '/forecast-grid.json'); fs.copyFileSync('/tmp/fx-partial.json', SERVE + '/weather.json'); fs.copyFileSync('/tmp/fx-wadis.json', SERVE + '/wadis.json') } })

// 4 a grid older than the freshness window
await run('stale', 1366, { fakeProvider: true, before: () => { fs.copyFileSync('/tmp/fx-grid-stale.json', SERVE + '/forecast-grid.json'); fs.copyFileSync('/tmp/fx-fresh.json', SERVE + '/weather.json'); fs.copyFileSync('/tmp/fx-wadis.json', SERVE + '/wadis.json') } })

// 5 nothing at all: no files, provider and MET blocked
await run('down', 1366, { block: ['api.open-meteo.com', 'api.met.no'], before: () => { rm(SERVE + '/forecast-grid.json'); rm(SERVE + '/weather.json'); rm(SERVE + '/wadis.json') } })

// 6 the last good grid survives a missing file: one real load fills the cache, then the file goes away
{
  fs.copyFileSync('/tmp/forecast-grid.json', SERVE + '/forecast-grid.json')
  fs.copyFileSync('/tmp/fx-fresh.json', SERVE + '/weather.json')
  fs.copyFileSync('/tmp/fx-wadis.json', SERVE + '/wadis.json')
  const ctx = await browser.createBrowserContext()
  const page = await ctx.newPage()
  await page.setViewport({ width: 1366, height: 900 })
  await page.goto(BASE, { waitUntil: 'networkidle2', timeout: 60000 }).catch(() => {})
  await sleep(6000)
  console.log('cache-seeded', JSON.stringify(await page.evaluate(() => ({ keys: Object.keys(localStorage), grid: !!localStorage.getItem('seoul.grid.v1') }))))
  rm(SERVE + '/forecast-grid.json')
  await page.setRequestInterception(true)
  page.on('request', (req) => req.url().includes('api.open-meteo.com') ? req.abort() : req.continue())
  await page.reload({ waitUntil: 'networkidle2', timeout: 60000 }).catch(() => {})
  await sleep(6000)
  console.log('cached', 1366, JSON.stringify(await page.evaluate(MEASURE)))
  await shot(page, 'cached', 1366)
  await ctx.close()
}

await browser.close()
