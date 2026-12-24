import fs from 'node:fs'
const catchments = JSON.parse(fs.readFileSync('/workspace/seoul-src/source/src/data/catchments.json','utf8'))
const towns = Object.keys(catchments.towns)
const iso = (h) => new Date(Date.now()+h*3600e3).toISOString()
const mk = (dry) => ({ source:'open-meteo', basis:'fixture', readAt: iso(0), modelTime: iso(-1),
  series: towns.map((t,i) => { const v = dry ? 0 : [1.2,0.4,0.0,2.6,0.2][i]; return { town:t, mean:v, max:v*1.3, points:30, past:v*0.6, next:v } }) })
fs.writeFileSync('/tmp/fx-wadis.json', JSON.stringify(mk(false)))
fs.writeFileSync('/tmp/fx-wadis-zero.json', JSON.stringify(mk(true)))
console.log('wadis fixture towns:', towns.join(', '))
