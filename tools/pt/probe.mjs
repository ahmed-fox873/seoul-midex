import puppeteer from 'puppeteer-core'
const b = await puppeteer.launch({ executablePath: '/usr/bin/google-chrome', headless: 'new', args: ['--no-sandbox','--disable-dev-shm-usage'] })
const p = await b.newPage()
await p.setViewport({ width: 1366, height: 900 })
await p.goto('http://127.0.0.1:8791/', { waitUntil: 'domcontentloaded', timeout: 60000 })
await new Promise(r=>setTimeout(r, 5000))
console.log(JSON.stringify(await p.evaluate(() => {
  const t = document.querySelector('img.leaflet-tile')
  const cs = t ? getComputedStyle(t) : null
  return { cls: t?.className, filter: cs?.filter, blend: cs?.mixBlendMode,
    paneBlend: getComputedStyle(document.querySelector('.leaflet-tile-pane')).mixBlendMode,
    rules: [...document.styleSheets].flatMap(s=>{try{return [...s.cssRules].map(r=>r.cssText).filter(x=>/leaflet-tile\.base|geolabel/.test(x))}catch{return []}}) }
})))
await b.close()
