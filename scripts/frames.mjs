// scripts/frames.mjs — keep the two observed frames current without rebuilding the page.
//
// cloud.json and rain-now.json are readings the page fetches at runtime. A new frame needs a commit,
// not a new bundle: rebuilding and republishing a 935 kB page every time a 15-minute frame moves would
// make the phone pay a megabyte for two hundred bytes of change.
//
//   GITHUB_TOKEN=... node scripts/frames.mjs
//   node scripts/frames.mjs --dry-run
//
// Both frames come from view.eumetsat.int/geoserver/wms, which needs no account and no quota: the cost
// is two capability requests and, only when a frame has actually moved, one small commit.
//
// Measured 26 December 2026: msg_fes:h60b newest frame 09:30Z at 10:14Z (44 minutes behind), 15-minute
// steps; mtg_fd:ir105_hrfi newest 09:50Z at 10:19Z (29 minutes behind), 10-minute steps. An hour apart,
// the two H60B frames differ in 8,952 of 262,144 pixels over Egypt, so the layer is live data and not a
// cached still.
import fs from 'node:fs'
import path from 'node:path'
import { execFileSync } from 'node:child_process'

const HERE = path.dirname(new URL(import.meta.url).pathname)
const STAGE = process.env.FRAMES_DIR || '/tmp/frames-push'
const REPO_ROOT_LOCAL = path.resolve(HERE, '..')
const dry = process.argv.includes('--dry-run')
const token = process.env.GITHUB_TOKEN || ''
const OWNER = 'ahmed-fox873'
const REPO = 'seoul-midex'
const PUBLISHED = `https://raw.githubusercontent.com/${OWNER}/${REPO}/main`

fs.rmSync(STAGE, { recursive: true, force: true })
fs.mkdirSync(STAGE, { recursive: true })

const frame = (out, extra) => execFileSync(
  'node',
  [path.join(HERE, 'cloud-frame.mjs'), '--out', out, ...extra],
  { stdio: 'inherit', env: { ...process.env, REPO_ROOT: STAGE } },
)

frame('cloud.json', [])
frame('rain-now.json', ['--layer', 'msg_fes:h60b', '--style', 'msg_h60b_h63',
  '--title', 'H-SAF H60B precipitation rate, EUMETSAT public WMS'])

// A commit only when a frame has actually moved. readAt and ageMinutes change on every run and are not
// a reason to write anything.
const publishedTime = async (f) => {
  try {
    const r = await fetch(`${PUBLISHED}/${f}?x=${Date.now()}`)
    if (!r.ok) return null
    return (await r.json()).time || null
  } catch {
    return null
  }
}

// The branch is the record; the edge is a mirror that can lag behind it. Reading only the served
// file made this job commit the same frame again whenever the CDN was still handing out the older
// copy, so the branch is asked first and the served copy is only the fallback.
const branchTime = async (f) => {
  try {
    const r = await fetch(`https://api.github.com/repos/ahmed-fox873/seoul-midex/contents/${f}?ref=main`, {
      headers: { Authorization: `Bearer ${token}`, Accept: 'application/vnd.github+json' },
    })
    if (!r.ok) return null
    const j = await r.json()
    return JSON.parse(Buffer.from(j.content, 'base64').toString('utf8')).time || null
  } catch {
    return null
  }
}

const moved = []
for (const f of ['cloud.json', 'rain-now.json']) {
  const mine = JSON.parse(fs.readFileSync(path.join(STAGE, f), 'utf8'))
  const theirs = (await branchTime(f)) || (await publishedTime(f))
  console.log(`  ${f}: published ${theirs || 'none'} -> newest ${mine.time} (${mine.ageMinutes} min old)`)
  if (mine.time !== theirs) moved.push(f)
}

if (!moved.length) { console.log('no frame has moved; nothing committed'); process.exit(0) }
if (dry) { console.log(`--dry-run: would commit ${moved.join(', ')}`); process.exit(0) }
if (!token) { console.error('GITHUB_TOKEN is not set; the frames are in ' + STAGE); process.exit(1) }

const message = `frames: ${moved.map((f) => JSON.parse(fs.readFileSync(path.join(STAGE, f), 'utf8')).time).join(' ')}`
execFileSync('node', [path.join(HERE, 'push-source.mjs'), '--dir', STAGE, '--message', message], { stdio: 'inherit', env: process.env })
// Keep the clone in step with what was just published, so a later publish or a local check is not
// reading a reading from hours ago.
for (const f of moved) fs.copyFileSync(path.join(STAGE, f), path.join(REPO_ROOT_LOCAL, 'public', f))
