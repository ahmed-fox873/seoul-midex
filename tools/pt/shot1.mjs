import puppeteer from 'puppeteer-core'
const URL = process.argv[2] || 'http://127.0.0.1:8791/'
const OUT = process.argv[3] || '/tmp/shots'
const browser = await puppeteer.launch({ executablePath: '/usr/bin/google-chrome', headless: 'new', args: ['--no-sandbox','--disable-dev-shm-usage'] })
for (const [w,h] of [[1366,900],[390,844]]) {
  const page = await browser.newPage()
  await page.setViewport({ width: w, height: h, deviceScaleFactor: 1 })
  await page.goto(URL, { waitUntil: 'networkidle2', timeout: 60000 }).catch(e=>console.log('goto', e.message))
  await new Promise(r=>setTimeout(r, 7000))
  const m = await page.evaluate(() => {
    const el = document.querySelector('.map')
    const r = el ? el.getBoundingClientRect() : null
    const geo = [...document.querySelectorAll('.geolabel span')].map(s=>s.textContent)
    const cap = [...document.querySelectorAll('.map-cap')].map(s=>s.textContent)
    return { map: r && {w: Math.round(r.width), h: Math.round(r.height)}, geo, cap,
      docW: document.documentElement.scrollWidth, winW: innerWidth,
      tiles: document.querySelectorAll('img.leaflet-tile-loaded').length,
      baseSrc: (document.querySelector('img.leaflet-tile-loaded')||{}).src }
  })
  console.log(w, JSON.stringify(m))
  await page.screenshot({ path: `${OUT}/map-${w}.png`, clip: await page.evaluate(()=>{const r=document.querySelector('.monitor').getBoundingClientRect();return {x:0,y:Math.max(0,r.top+window.scrollY),width:innerWidth,height:Math.min(r.height,1600)}}) })
  const el = await page.$('.mapwrap')
  if (el) await el.screenshot({ path: `${OUT}/maponly-${w}.png` })
  await page.close()
}
await browser.close()
