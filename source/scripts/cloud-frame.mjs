// scripts/cloud-frame.mjs — the newest Meteosat frame EUMETSAT's public WMS actually holds.
//
// The service answers a request for a time it does not have with an empty image, not with the nearest
// frame, so the page cannot simply ask for "now". This asks the capability document once per refresh
// and writes the newest available time for the cloud layer to public/cloud.json.
//
//   node scripts/cloud-frame.mjs [--layer mtg_fd:ir105_hrfi] [--style msg_h60b_h63]
//                                [--out public/cloud.json] [--title "..."]
//
// The same capability read serves every layer on that service: the cloud image and the observed rain
// rate (msg_fes:h60b, H-SAF H60B, style msg_h60b_h63) both come from view.eumetsat.int/geoserver/wms
// with no account, so --layer/--style/--out pick which frame file is written.
import fs from 'node:fs'
import path from 'node:path'

const ROOT = process.env.REPO_ROOT || process.cwd()
const arg = (n, d) => { const i = process.argv.indexOf(n); return i > -1 ? process.argv[i + 1] : d }
const LAYER = arg('--layer', 'mtg_fd:ir105_hrfi')
const STYLE = arg('--style', '')
const OUT = arg('--out', 'public/cloud.json')
const TITLE = arg('--title', 'Meteosat FCI infrared, EUMETSAT public WMS')
const CAPS = 'https://view.eumetsat.int/geoserver/wms?service=WMS&version=1.3.0&request=GetCapabilities'

const r = await fetch(CAPS)
if (!r.ok) { console.error(`capabilities HTTP ${r.status}`); process.exit(1) }
const xml = await r.text()
const i = xml.indexOf(`<Name>${LAYER}</Name>`)
if (i < 0) { console.error(`layer ${LAYER} not in the capability document`); process.exit(1) }
const seg = xml.slice(i, i + 12000)
// The dimension reads 2024-09-23T00:00:00.000Z/2026-12-26T08:50:00.000Z/PT10M
const m = seg.match(/(\d{4}-\d{2}-\d{2}T[\d:.]+Z)\/(\d{4}-\d{2}-\d{2}T[\d:.]+Z)\/PT(\d+)M/)
if (!m) { console.error('no parsable time dimension for the layer'); process.exit(1) }
const newest = m[2]
const stepMinutes = Number(m[3])

const out = {
  layer: LAYER,
  ...(STYLE ? { style: STYLE } : {}),
  title: TITLE,
  time: newest,
  stepMinutes,
  readAt: new Date().toISOString(),
  ageMinutes: Math.round((Date.now() - Date.parse(newest)) / 60000),
}
fs.writeFileSync(path.join(ROOT, OUT), JSON.stringify(out, null, 0))
console.log(`${OUT}: ${LAYER} newest ${newest}, ${out.ageMinutes} minutes old`)
