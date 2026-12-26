// scripts/hindcast-scores.mjs — how good the forecast actually is, measured against the archive.
//
// A hit rate alone is worthless over Egypt: it is dry almost every hour, so a forecast that always
// says "no rain" scores in the nineties while predicting nothing. So this prints the base rate beside
// the scores, uses the standard contingency scores (POD, FAR, CSI) and a Heidke skill score that
// corrects for chance and is allowed to come out low or negative.
//
// It is not circular: the forecast scored is the one the provider issued 24 hours earlier
// (previous-runs API, precipitation_previous_day1), and it is scored against the archive's observed
// rain (ERA5 reanalysis), not against the model output the page displays.
//
// The archive is itself a model. Where a real gauge exists — the 2016 Hurghada event the site already
// replays — the site says so separately; this file is reanalysis-anchored and says that too.
//
//   node scripts/hindcast-scores.mjs [--days 14] [--threshold 0.1] [--out public/hindcast.json]
import fs from 'node:fs'
import path from 'node:path'

const arg = (n, d) => {
  const i = process.argv.indexOf(n)
  return i > -1 ? process.argv[i + 1] : d
}
const ROOT = process.env.REPO_ROOT || process.cwd()
const DAYS = Number(arg('--days', '14'))
const THRESHOLD = Number(arg('--threshold', '0.1'))
const OUT = arg('--out', 'public/hindcast.json')
const GOVS = JSON.parse(fs.readFileSync(path.join(ROOT, 'src/data/govs-points.json'), 'utf8'))

const lat = GOVS.map((g) => g.lat.toFixed(4)).join(',')
const lon = GOVS.map((g) => g.lon.toFixed(4)).join(',')

const forecastUrl = 'https://previous-runs-api.open-meteo.com/v1/forecast'
  + `?latitude=${lat}&longitude=${lon}`
  + '&hourly=precipitation_previous_day1&past_days=' + DAYS + '&forecast_days=0&timezone=UTC'
const archiveUrl = 'https://archive-api.open-meteo.com/v1/archive'
  + `?latitude=${lat}&longitude=${lon}`
  + '&hourly=precipitation&past_days=' + DAYS + '&timezone=UTC'

const get = async (url) => {
  const r = await fetch(url)
  if (!r.ok) throw new Error(`${url.slice(0, 60)}… HTTP ${r.status}: ${(await r.text()).slice(0, 120)}`)
  const j = await r.json()
  return Array.isArray(j) ? j : [j]
}

const [fc, ob] = await Promise.all([get(forecastUrl), get(archiveUrl)])
if (fc.length !== GOVS.length || ob.length !== GOVS.length) {
  throw new Error(`expected ${GOVS.length} locations, got ${fc.length} forecasts and ${ob.length} archives`)
}

let H = 0, M = 0, F = 0, C = 0, n = 0
const per = []
const firstTime = fc[0].hourly.time[0]
const lastTime = fc[0].hourly.time[fc[0].hourly.time.length - 1]

for (let i = 0; i < GOVS.length; i++) {
  const f = fc[i].hourly.precipitation_previous_day1 ?? []
  const o = ob[i].hourly.precipitation ?? []
  let h = 0, m = 0, fa = 0, c = 0
  const len = Math.min(f.length, o.length)
  for (let k = 0; k < len; k++) {
    if (f[k] === null || o[k] === null || f[k] === undefined || o[k] === undefined) continue
    const said = f[k] >= THRESHOLD
    const fell = o[k] >= THRESHOLD
    n++
    if (said && fell) h++
    else if (said && !fell) fa++
    else if (!said && fell) m++
    else c++
  }
  H += h; M += m; F += fa; C += c
  per.push({ id: GOVS[i].id, hours: h + m + fa + c, hits: h, misses: m, falseAlarms: fa, observedHours: h + m })
}

const pod = H + M ? H / (H + M) : null
const far = H + F ? F / (H + F) : null
const csi = H + M + F ? H / (H + M + F) : null
const baseRate = n ? (H + M) / n : null
// Heidke skill score: 0 is no better than chance, negative is worse, 1 is perfect.
const expected = n ? (((H + M) * (H + F) + (C + M) * (C + F)) / n) : null
const hss = expected !== null && n - expected !== 0 ? (H + C - expected) / (n - expected) : null

const out = {
  method: 'forecast issued 24 h earlier (Open-Meteo previous-runs, precipitation_previous_day1) scored against the archive (ERA5 reanalysis, hourly precipitation)',
  caveat: 'The archive is a reanalysis, itself modelled. No rain gauge is used here; the Hurghada 2016 replay on the basin page is the site\'s gauge-anchored check.',
  period: { from: firstTime, to: lastTime, days: DAYS },
  thresholdMm: THRESHOLD,
  locations: GOVS.length,
  locationDays: +(GOVS.length * DAYS).toFixed(0),
  hours: n,
  baseRate: baseRate === null ? null : +baseRate.toFixed(4),
  contingency: { hits: H, misses: M, falseAlarms: F, correctNegatives: C },
  pod: pod === null ? null : +pod.toFixed(3),
  far: far === null ? null : +far.toFixed(3),
  csi: csi === null ? null : +csi.toFixed(3),
  hss: hss === null ? null : +hss.toFixed(3),
  wettest: per.slice().sort((a, b) => b.observedHours - a.observedHours).slice(0, 5),
  computedAt: new Date().toISOString(),
}
fs.mkdirSync(path.dirname(path.join(ROOT, OUT)), { recursive: true })
fs.writeFileSync(path.join(ROOT, OUT), JSON.stringify(out, null, 1))
console.log(JSON.stringify({ hours: n, locationDays: out.locationDays, baseRate: out.baseRate, pod, far, csi, hss, contingency: out.contingency }, null, 1))
