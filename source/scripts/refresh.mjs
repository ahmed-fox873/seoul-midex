// scripts/refresh.mjs — refresh the three data files the page reads and commit them, in one command.
//
// This is the manual path, for as long as the workflow file on the branch is older than the scripts
// (a fine-grained token needs the Workflows: Read and write permission to change a file under
// .github/workflows/, and the deploy token only carries Contents). It does exactly what the workflow
// would do — the same three fetchers, the same file names, the same two locations (the repository
// root the page fetches from, and source/public where the workflow keeps its copy) — and it commits
// them through the same API helper the source push uses.
//
// Cost, measured 24 December 2026: 27 MET requests, then 2,107 grid points in six requests of 400,
// then 171 points for the five basins. That is the whole free-tier hour for the forecast provider, so
// run it at the cadence the workflow uses (every six hours), not on a whim: two runs inside an hour
// is what produced "Hourly API request limit exceeded" and left the page with nothing to colour from.
//
//   GITHUB_TOKEN=... node scripts/refresh.mjs            # fetch, then commit
//   node scripts/refresh.mjs --fetch-only                # fetch into /tmp/refresh, commit nothing
//   node scripts/refresh.mjs --no-met                    # keep the existing weather.json
//
// The token comes from the vault as a file and is read from the environment; it is never printed.

import fs from 'node:fs'
import path from 'node:path'
import { execFileSync } from 'node:child_process'

const HERE = path.dirname(new URL(import.meta.url).pathname)
const TMP = process.env.REFRESH_DIR || '/tmp/refresh'
const fetchOnly = process.argv.includes('--fetch-only')
const noMet = process.argv.includes('--no-met')
const token = process.env.GITHUB_TOKEN || ''

const runStarted = Date.now()
// A daily-limit answer is not a failure to retry: the allowance refills at midnight UTC, and a job
// that keeps asking after a hard no is how an address gets treated badly by a free service we depend
// on. The provider says which 429 it is, so this reads the answer rather than the status code.
const isDaily = (e) => /DAILY_LIMIT|Daily API request limit/i.test(String((e && e.message) || e))
let quotaSpent = null
fs.rmSync(TMP, { recursive: true, force: true })
fs.mkdirSync(path.join(TMP, 'source/public'), { recursive: true })

// The child's stderr is captured as well as shown: execFileSync's own message is only "Command
// failed", and the provider's answer — including whether a 429 was the daily allowance or the minute
// window — is in what the child printed, not in the exit code.
const run = (script, out) => {
  console.log(`— ${script}`)
  try {
    execFileSync('node', [path.join(HERE, script), out], { stdio: ['ignore', 'inherit', 'pipe'], env: { ...process.env, REPO_ROOT: path.join(HERE, '..') } })
  } catch (e) {
    const text = `${String(e.stderr || '')}\n${String(e.message || '')}`
    process.stderr.write(String(e.stderr || '').slice(-400))
    const e2 = new Error(text)
    if (/DAILY_LIMIT|Daily API request limit/i.test(text)) e2.code = 'DAILY_LIMIT'
    throw e2
  }
}

if (!noMet) {
  try {
    run('met.mjs', path.join(TMP, 'weather.json'))
  } catch (e) {
    if (isDaily(e)) quotaSpent = String(e.message).slice(0, 200)
    console.log(`  weather: failed, the published weather.json stays as it is (${String(e.message).split('\n')[0].slice(0, 160)})`)
  }
}
// The sky's own reading, one request for Cairo. Without this step sky.json sat at 25 December for two
// days while everything else was rebuilt, and the published fallback painted a night sky at noon.
try {
  execFileSync('node', [path.join(HERE, 'snapshot-govs.mjs'), '--sky-only'], {
    stdio: ['ignore', 'inherit', 'pipe'], env: { ...process.env, REPO_ROOT: path.join(HERE, '..') },
  })
} catch (e) {
  const text = `${String(e.stderr || '')}\n${String(e.message || '')}`
  if (isDaily({ message: text })) quotaSpent = text.trim().slice(0, 200)
  console.log(`  sky: failed, the published sky.json stays as it is (${text.trim().split('\n').slice(-1)[0].slice(0, 160)})`)
}
// snapshot-govs writes sky.json into the clone's public/, never into TMP, so the collector below
// reported "not produced" every run and the published sky.json stayed at 26 December while every
// other reading refreshed. Copy it in when this run wrote it.
try {
  const skyPub = path.join(HERE, '..', 'public', 'sky.json')
  if (fs.existsSync(skyPub) && fs.statSync(skyPub).mtimeMs >= runStarted - 5000) {
    fs.copyFileSync(skyPub, path.join(TMP, 'sky.json'))
  }
} catch {}
// The grid is the one step that can refuse on a quota floor, and when it refuses it writes nothing:
// the published grid then stays as it is and its age line on the page tells the truth. That refusal
// must not take the rest of the run with it — a good weather reading was being thrown away because
// the grid could not be rebuilt, which is the opposite of "publish nothing unless it is right".
if (quotaSpent) {
  console.log('  grid: skipped, the daily allowance is spent and the grid is not due until it refills')
} else {
  try {
    run('grid.mjs', path.join(TMP, 'forecast-grid.json'))
  } catch (e) {
    if (isDaily(e)) quotaSpent = String(e.message).slice(0, 200)
    console.log(`  grid: refused or failed, the published grid stays as it is (${String(e.message).split('\n')[0].slice(0, 160)})`)
  }
}
try {
  if (!quotaSpent) run('wadis.mjs', path.join(TMP, 'wadis.json'))
  else console.log('  basins: skipped, the daily allowance is spent')
} catch (e) {
  console.log(`  basins: failed, the published wadis.json stays as it is (${String(e.message).split('\n')[0].slice(0, 160)})`)
}
// No provider limit and no account: one capability request says which Meteosat frame exists.
run('cloud-frame.mjs')
// The observed rain rate, same service and same rule: the newest time the capability document holds.
// EUMETView's legend carries no numbers, so this frame may be shown as a picture with its age and may
// not be read as a millimetre figure. Attribution EUMETSAT / H-SAF is required; H60B's classification
// under EUMETSAT's Data Policy Article 20 is not confirmed, so no licence is named anywhere.
execFileSync('node', [path.join(HERE, 'cloud-frame.mjs'),
  '--layer', 'msg_fes:h60b', '--style', 'msg_h60b_h63', '--out', 'public/rain-now.json',
  '--title', 'H-SAF H60B precipitation rate, EUMETSAT public WMS'],
{ stdio: 'inherit', env: { ...process.env, REPO_ROOT: path.join(HERE, '..') } })

// The wadi warning's number: the basin-mean per watched place, computed where the polygons are. It
// depends on the grid, so it runs after it, and a missing grid means it is not produced — the page
// then says the warning field is unavailable rather than showing yesterday's numbers as today's.
try {
  // wadi-daily reads the grid from the clone, so the fresh grid has to be in the clone before it runs.
  // Without this it read yesterday's grid and published a field whose model time was hours behind the
  // grid the page was showing — two ages for one forecast.
  if (quotaSpent) throw new Error('DAILY_LIMIT: no fresh grid, so the wadi field is not rebuilt')
  fs.copyFileSync(path.join(TMP, 'forecast-grid.json'), path.join(HERE, '..', 'public', 'forecast-grid.json'))
  run('wadi-daily.mjs', path.join(TMP, 'wadi-daily.json'))
} catch (e) {
  console.log(`  wadi-daily: failed, the published field stays as it is (${String(e.message).split('\n')[0].slice(0, 160)})`)
}

for (const f of ['weather.json', 'sky.json', 'forecast-grid.json', 'wadis.json', 'wadi-daily.json']) {
  const p = path.join(TMP, f)
  if (!fs.existsSync(p)) { console.log(`  ${f}: not produced, will not be committed`); continue }
  fs.copyFileSync(p, path.join(TMP, 'source/public', f))
  const j = JSON.parse(fs.readFileSync(p, 'utf8'))
  console.log(`  ${f}: readAt ${j.readAt}${j.modelTime ? `, model ${j.modelTime}` : ''}, ${fs.statSync(p).size} B`)
}

// The branch is where the ages live, so the reason a window is missing is written there too, next to
// the readings it explains. A run that gets its allowance back overwrites this with the day it cleared.
{
  const now = new Date()
  const resumes = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() + 1))
  const marker = quotaSpent
    ? {
      provider: 'open-meteo', limit: 'daily', stoppedAt: now.toISOString(), resumesAt: resumes.toISOString(),
      detail: String(quotaSpent).replace(/\s+/g, ' ').trim().slice(0, 200),
      note: 'The free daily allowance was spent. Every reading kept its last good value and the page prints its age; nothing was replaced with a partial file. The layout gate does not spend this allowance: it answers the providers inside the browser (scripts/sweep.mjs).',
    }
    : { provider: 'open-meteo', limit: 'daily', clearedAt: now.toISOString(), note: 'The allowance answered this run; no limit was hit.' }
  fs.writeFileSync(path.join(TMP, 'quota.json'), JSON.stringify(marker, null, 1) + '\n')
  console.log(quotaSpent ? `  quota: spent, recorded in quota.json until ${resumes.toISOString()}` : '  quota: ok, recorded in quota.json')
}

if (fetchOnly) { console.log(`--fetch-only: files in ${TMP}, nothing committed`); process.exit(0) }
if (!token) { console.error('GITHUB_TOKEN is not set; files are in ' + TMP); process.exit(1) }

console.log('— committing')
execFileSync('node', [path.join(HERE, 'push-source.mjs'), '--dir', TMP, '--message', `weather data: ${new Date().toISOString().slice(0, 16)}Z`], { stdio: 'inherit' })
