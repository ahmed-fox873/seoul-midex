import puppeteer from 'puppeteer-core'
const b = await puppeteer.launch({ executablePath: '/usr/bin/google-chrome', headless: 'new', args: ['--no-sandbox','--disable-dev-shm-usage'] })
const p = await b.newPage()
await p.setViewport({ width: 1366, height: 900 })
await p.goto('http://127.0.0.1:8791/', { waitUntil: 'networkidle2', timeout: 60000 })
await new Promise(r=>setTimeout(r, 6000))
const el = await p.$('.mapwrap')
const vals = ['grayscale(1) brightness(.30) contrast(1.35)','grayscale(1) brightness(.40) contrast(1.22)','grayscale(1) brightness(.50) contrast(1.15)','grayscale(.85) brightness(.45) contrast(1.2)']
for (const [i,v] of vals.entries()) {
  await p.evaluate((v)=>{document.querySelectorAll('.leaflet-layer.base img.leaflet-tile').forEach(t=>{t.style.filter=v})}, v)
  await new Promise(r=>setTimeout(r,600))
  await el.screenshot({ path: `/tmp/shots/filt-${i}.png` })
  console.log(i, v)
}
await b.close()
