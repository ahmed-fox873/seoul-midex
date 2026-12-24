// Verify the live site from the served bytes, not from the commit.
//   node verify-live.mjs [expected-build]
import puppeteer from 'puppeteer-core'

const SITE = 'https://ahmed-fox873.github.io/seoul-midex/'
const want = process.argv[2] || '36dc2f3'
const sleep = (ms) => new Promise(r => setTimeout(r, ms))

const bust = `?v=${Date.now()}`
const html = await (await fetch(SITE + bust, { headers: { 'cache-control': 'no-cache' } })).text()
const marker = (html.match(/build ([0-9a-f]{7})/) || [])[1] || 'none'
console.log(`served marker: ${marker} (expected ${want}) ${marker === want ? 'MATCH' : 'MISMATCH'}`)
console.log(`page bytes: ${html.length}`)

for (const f of ['weather.json', 'forecast-grid.json', 'wadis.json', 'basin-facts.json']) {
  const r = await fetch(SITE + f + bust, { method: 'GET' })
  console.log(`${f.padEnd(20)} ${r.status}${r.ok ? ` ${(await r.text()).length} B` : ''}`)
}

const browser = await puppeteer.launch({ executablePath: '/usr/bin/google-chrome', headless: 'new', args: ['--no-sandbox', '--disable-dev-shm-usage'] })
for (const [w, h] of [[1366, 900], [390, 844]]) {
  const page = await browser.newPage()
  await page.setViewport({ width: w, height: h })
  await page.goto(SITE + bust, { waitUntil: 'networkidle2', timeout: 90000 }).catch(e => console.log('goto', e.message))
  await sleep(8000)
  const m = await page.evaluate(() => {
    const txt = s => [...document.querySelectorAll(s)].map(e => e.textContent.replace(/\s+/g, ' ').trim())
    const r = document.querySelector('.map')?.getBoundingClientRect()
    const rows = [...document.querySelectorAll('.govlist li')].map(li => li.textContent.replace(/\s+/g, ' ').trim())
    return {
      map: r ? { w: Math.round(r.width), h: Math.round(r.height) } : null,
      geo: txt('.geolabel span'),
      caps: txt('.map-cap'),
      gov: rows.length, first: rows[0], dash: rows.filter(x => x.includes('—')).length,
      states: txt('.state'), dry: txt('.dry-line'),
      wadi: [...document.querySelectorAll('.tbl tbody tr')].map(tr => tr.textContent.replace(/\s+/g, ' ').trim()),
      monSrc: txt('.mon-src'),
      docW: document.documentElement.scrollWidth, winW: innerWidth,
      tiles: document.querySelectorAll('img.leaflet-tile-loaded').length,
    }
  })
  console.log(w, JSON.stringify(m))
  const box = await page.evaluate(() => { const e = document.querySelector('.monitor'); const r = e.getBoundingClientRect(); return { x: 0, y: Math.round(r.top + scrollY), width: innerWidth, height: Math.min(Math.round(r.height), 1700) } })
  await page.screenshot({ path: `/tmp/shots/live-${w}.png`, clip: box })
  await page.close()
}
await browser.close()
