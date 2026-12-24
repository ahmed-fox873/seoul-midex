import fs from 'node:fs'
const govs = JSON.parse(fs.readFileSync('/workspace/seoul-src/source/src/data/govs-points.json','utf8'))
const iso = (h) => new Date(Date.now()+h*3600e3).toISOString()
const mk = (readAtH, opts={}) => {
  const points = govs.map((g,i) => {
    const wet = opts.dry ? 0 : (i%5===0 ? 2.4 : i%3===0 ? 0.3 : 0)
    return { id: g.id, now: { temp: 18+i%7, hum: 40+i%30, wind: 8+i%9, precip: wet, at: iso(0) },
      rain: { past: wet*0.4, next: wet, mean: wet*0.7 }, hist: [] }
  })
  return { source:'met-no', licence:'CC BY 4.0, MET Norway', readAt: iso(readAtH), modelTime: iso(readAtH-1), points }
}
const keep = process.argv[2]
fs.writeFileSync('/tmp/serve/weather.json', JSON.stringify(mk(0)))
fs.writeFileSync('/tmp/fx-dry.json', JSON.stringify(mk(0,{dry:true})))
const part = mk(0); part.points = part.points.filter(p => p.id !== govs[3].id)
fs.writeFileSync('/tmp/fx-partial.json', JSON.stringify(part))
fs.writeFileSync('/tmp/fx-stale.json', JSON.stringify(mk(-8)))
const g = JSON.parse(fs.readFileSync('/tmp/forecast-grid.json','utf8'))
fs.writeFileSync('/tmp/fx-grid-stale.json', JSON.stringify({...g, readAt: iso(-8)}))
const gz = {...g, totals: g.totals.map(()=>0)}
fs.writeFileSync('/tmp/fx-grid-zero.json', JSON.stringify(gz))
console.log('fixtures ok; govs', govs.length, 'grid cells', g.totals.length, 'max', Math.max(...g.totals))
