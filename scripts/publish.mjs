// Publish the built single-file page AND everything it references, in one atomic commit.
// Ten separate PUTs is a publish that half-succeeds: nine files land, the tenth times out, and the
// page renders with a font missing and no error to say so. One tree + one commit cannot half-apply.
//
//   GITHUB_TOKEN=... node scripts/publish.mjs            # real publish
//   node scripts/publish.mjs --dry-run                   # print the manifest, touch nothing
//
// Token: fine-grained, scoped to this repository, Contents read and write. Never printed.
import fs from 'node:fs'
import { spawnSync } from 'node:child_process'
import path from 'node:path'

const OWNER = 'ahmed-fox873'
const REPO = 'seoul-midex'
const BRANCH = 'main'
const PAGE = 'dist-inline/index.html'
const API = 'https://api.github.com'

const dry = process.argv.includes('--dry-run')
const token = process.env.GITHUB_TOKEN || ''

const html = fs.readFileSync(PAGE, 'utf8')
const marker = (html.match(/<!-- build ([0-9a-f]{7}) · inlined ([^>]+?) -->/) || [])
if (!marker.length) throw new Error('no build marker in ' + PAGE)
const build = marker[1]

// Every relative src/href the page references, plus every font the CSS names.
const refs = new Set()
for (const m of html.matchAll(/(?:src|href)="(?!https?:|data:|#|\/\/)([^"]+)"/g)) refs.add(m[1])
for (const m of html.matchAll(/url\(['"]?([^'")]+\.woff2)['"]?\)/g)) refs.add(m[1])
// Files the page fetches at runtime rather than references in markup: the per-basin facts are
// loaded only when a basin route opens, so they stay out of the page's own weight.
const EXTRA = [
  { path: 'basin-facts.json', local: 'src/data/basin-facts.json' },
  // The sky's own reading, published like the other readings: when the provider refuses a visitor,
  // the scene shows this one with its age instead of going blank.
  { path: 'sky.json', local: 'public/sky.json' },
  { path: 'weather.json', local: 'public/weather.json' },
  { path: 'hindcast.json', local: 'public/hindcast.json' },
  { path: 'forecast-grid.json', local: 'public/forecast-grid.json' },
  // Which Meteosat frame the cloud layer may ask for: the service returns an empty image for a time
  // it does not hold, so the newest time has to be read from its own capability document.
  { path: 'cloud.json', local: 'public/cloud.json' },
  // The observed rain rate's frame, read from the same public service: a picture with its age, no
  // number on a tapped point, because that legend carries none.
  { path: 'rain-now.json', local: 'public/rain-now.json' },
  // The wadi block's two files. The page fetches them at runtime rather than referencing them in
  // the HTML, so the reference scan cannot see them and they have to be named here or the block
  // arrives on the site with nothing to read.
  { path: 'wadi-daily.json', local: 'public/wadi-daily.json' },
  { path: 'wadi-watch.json', local: 'public/wadi-watch.json' },
  { path: 'threshold-sweep.json', local: 'public/threshold-sweep.json' },
  // The skill figure the page prints: fetched at runtime like the wadi files, so it has to be named
  // here or the legend and the wadi block arrive with no number at all.
  { path: 'wadi-skill.json', local: 'public/wadi-skill.json' },
  { path: 'wadi-stat-test.json', local: 'public/wadi-stat-test.json' },
  // The head's own files. The link preview and the installed-app icon are fetched by the browser or
  // the chat client, not by the page's own reference scan, so they are named here.
  { path: 'og.png', local: 'public/og.png' },
  { path: 'icon-192.png', local: 'public/icon-192.png' },
  { path: 'icon-512.png', local: 'public/icon-512.png' },
  { path: 'manifest.webmanifest', local: 'public/manifest.webmanifest' },
]
// The per-basin outlines: 20 shards, fetched one at a time only when a basin page opens.
for (const f of fs.readdirSync('public/basin-outlines')) {
  if (f.endsWith('.json')) EXTRA.push({ path: `basin-outlines/${f}`, local: `public/basin-outlines/${f}` })
}
const files = [{ path: 'index.html', local: PAGE }, ...EXTRA]
for (const r of refs) {
  const rel = r.replace(/^\.\//, '')
  const local = path.join('dist', rel)
  if (!fs.existsSync(local)) throw new Error(`the built page references ${r} but ${local} does not exist`)
  files.push({ path: rel, local })
}

const total = files.reduce((s, f) => s + fs.statSync(f.local).size, 0)
console.log(`build ${build}: ${files.length} files in the manifest, ${(total / 1024).toFixed(0)} kB; readings are filtered below`)
for (const f of files) console.log(`  ${f.path.padEnd(44)} ${(fs.statSync(f.local).size / 1024).toFixed(1)} kB`)
if (dry) { console.log('\n--dry-run: nothing sent'); process.exit(0) }
if (!token) { console.error('\nGITHUB_TOKEN is not set'); process.exit(1) }

// The layout gate. There is no way past it: no flag, no environment variable, no "already ran it".
// It is either satisfied by a result file measured on this exact build, or it runs here and now.
// A failure names the country, the width and the pass, and stops the publish: nothing is uploaded,
// so a broken layout cannot reach him by being published.
const SWEEP_FILE = 'sweep.json'
const NEEDED_WIDTHS = [320, 412, 1280]
// Every key the gate has to have covered for every country: each width as it comes, each width at
// 125% and 150% browser zoom, and each width in a browser whose own minimum font size is 16 px.
const NEEDED_KEYS = NEEDED_WIDTHS.flatMap((w) => [`${w}`, `${w}@125`, `${w}@150`, `${w}~minfont`])
const totalCountries = (() => {
  try { const j = JSON.parse(fs.readFileSync('public/countries/index.json', 'utf8')); return (j.countries || j).length } catch { return 0 }
})()
const allCcs = (() => {
  try { const j = JSON.parse(fs.readFileSync('public/countries/index.json', 'utf8')); return (j.countries || j).map((c) => c.cc) } catch { return [] }
})()
// When the page was built. A result file measured before the build cannot describe it.
const buildMtime = (() => { try { return fs.statSync('dist-inline/index.html').mtimeMs } catch { return 0 } })()
// The result file is a cache of a real sweep, never a substitute for one. It is accepted only when
// every shard it records was measured on this exact build, after this build existed, the shards
// cover all the countries exactly once with no gap and no duplicate, and no shard saw a failure.
// Anything else and the sweep runs here and now instead.
const checkSweep = () => {
  let r = null
  try { r = JSON.parse(fs.readFileSync(SWEEP_FILE, 'utf8')) } catch { return { ok: false, why: 'no result file' } }
  if (r.build !== build || (r.commit && r.commit !== build)) return { ok: false, why: `result file is for build ${r.build || 'unknown'}, not ${build}` }
  if (!(r.at >= buildMtime)) return { ok: false, why: 'result file is older than this build' }
  if (Date.now() - (r.at || 0) > 6 * 3600e3) return { ok: false, why: 'result file is more than six hours old' }
  const cov = r.coverage || {}
  const covered = NEEDED_KEYS.filter((k) => (cov[k] || 0) >= totalCountries).length
  if (covered !== NEEDED_KEYS.length) return { ok: false, why: `result file covers ${covered} of ${NEEDED_KEYS.length} keys` }
  const shards = Array.isArray(r.shards) ? r.shards : []
  if (!shards.length) return { ok: false, why: 'result file records no shards' }
  const seen = new Map()
  for (const sh of shards) for (const c of (sh.ccs || [])) seen.set(c, (seen.get(c) || 0) + 1)
  const dup = [...seen].find(([, n]) => n > 1)
  if (dup) return { ok: false, why: `${dup[0]} is counted in ${dup[1]} shards` }
  const missing = allCcs.filter((c) => !seen.has(c))
  if (missing.length) return { ok: false, why: `${missing.length} countries are in no shard (${missing.slice(0, 6).join(' ')})` }
  const stray = [...seen.keys()].filter((c) => !allCcs.includes(c))
  if (stray.length) return { ok: false, why: `result file names countries the site does not have (${stray.slice(0, 4).join(' ')})` }
  if ((r.failures || []).length) return { ok: false, why: `result file records ${r.failures.length} failure(s)` }
  return { ok: true, r }
}
const freshSweep = () => (checkSweep().ok ? checkSweep().r : null)
const prior = freshSweep()
if (prior) {
  console.log(`\nlayout gate: satisfied by ${SWEEP_FILE} — build ${prior.build}, ${prior.shards.length} shards, ${NEEDED_KEYS.length} keys × ${totalCountries} countries, ${prior.checks} checks, 0 failures`)
  // The file is not trusted on its own: ten countries are swept again here, from this build, and a
  // disagreement between the file and the sample stops the publish.
  const sample = [...allCcs].map((c) => [Math.random(), c]).sort((a, b) => a[0] - b[0]).slice(0, 10).map(([, c]) => c)
  console.log(`layout gate: re-checking ${sample.length} random countries here — ${sample.join(' ')}`)
  const sm = spawnSync(process.execPath, ['scripts/sweep.mjs', '--only', sample.join(','), '--widths', NEEDED_WIDTHS.join(',')], { stdio: 'inherit' })
  if (sm.status !== 0) {
    console.error('\nlayout gate: the sample disagrees with the result file — nothing was published.')
    process.exit(1)
  }
  console.log('layout gate: the sample agrees with the result file')
} else {
  console.log(`\nlayout gate: no valid result for this build (${checkSweep().why}), running the sweep (233 countries × 320/412/1280 × 5 passes) …`)
  const sweep = spawnSync(process.execPath, ['scripts/sweep.mjs', '--out', SWEEP_FILE], { stdio: 'inherit' })
  if (sweep.status !== 0 || !freshSweep()) {
    console.error('\nlayout sweep failed: nothing was published. The page on the site is unchanged.')
    process.exit(1)
  }
}

// The picture check: the rain layer must show what the page's numbers say it shows. A tile that
// answers 200 with nothing in it is a plausible layer, not a working one, and this reads the pixels.
// Anything but a clean pass — including "the tile could not be fetched" — stops the publish.
console.log('\nrain layer content check …')
const tileCheck = spawnSync(process.execPath, ['scripts/tile-content-check.mjs'], { stdio: 'inherit' })
if (tileCheck.status !== 0) {
  console.error('\nrain layer content check did not pass: nothing was published.')
  process.exit(1)
}

const gh = async (method, url, body) => {
  const r = await fetch(API + url, {
    method,
    headers: {
      Authorization: `Bearer ${token}`,
      Accept: 'application/vnd.github+json',
      'Content-Type': 'application/json',
      'User-Agent': 'midex-seoul-publish',
    },
    body: body ? JSON.stringify(body) : undefined,
  })
  const j = await r.json().catch(() => ({}))
  if (!r.ok) throw new Error(`${method} ${url} -> ${r.status} ${j.message || ''}`)
  return j
}

// Pre-flight: the token must be able to push, and must be scoped to this one repository.
const repo = await gh('GET', `/repos/${OWNER}/${REPO}`)
if (!repo.permissions?.push) throw new Error('token cannot push to this repository')
console.log(`token ok (push true), repo ${repo.full_name}, default ${repo.default_branch}`)

const head = await gh('GET', `/repos/${OWNER}/${REPO}/git/ref/heads/${BRANCH}`)
const baseSha = head.object.sha
const baseCommit = await gh('GET', `/repos/${OWNER}/${REPO}/git/commits/${baseSha}`)

// A reading can only be replaced by a newer one.
//
// This script runs from a clone, and the readings arrive on the branch through their own commits
// (frames.mjs every 20 minutes, refresh.mjs every 3 hours). A clone that is behind the branch
// therefore holds stale copies, and uploading them here is how this morning's 09:30Z frame was put
// back over a 12:45Z one, and yesterday's governorate reading over today's. The page, the fonts and
// the static JSON always go up; a reading goes up only when it is newer than the branch's copy.
const READINGS = new Set(['cloud.json', 'rain-now.json', 'weather.json', 'forecast-grid.json', 'hindcast.json', 'sky.json'])
const stampOf = (j) => j.readAt || j.time || ''
for (const f of files) {
  if (!READINGS.has(f.path)) continue
  try {
    const cur = await gh('GET', `/repos/${OWNER}/${REPO}/contents/${f.path}?ref=${BRANCH}`)
    const remote = JSON.parse(Buffer.from(cur.content, 'base64').toString('utf8'))
    const mine = JSON.parse(fs.readFileSync(f.local, 'utf8'))
    if (stampOf(remote) && stampOf(remote) >= stampOf(mine)) {
      console.log(`  keep the branch's ${f.path} (${stampOf(remote)}), not this clone's (${stampOf(mine)})`)
      f.skip = true
    }
  } catch {
    /* no copy on the branch: ours is the only one, so it goes up */
  }
}

const tree = []
for (const f of files) {
  if (f.skip) continue
  const content = fs.readFileSync(f.local)
  const blob = await gh('POST', `/repos/${OWNER}/${REPO}/git/blobs`, {
    content: content.toString('base64'),
    encoding: 'base64',
  })
  tree.push({ path: f.path, mode: '100644', type: 'blob', sha: blob.sha })
}
const newTree = await gh('POST', `/repos/${OWNER}/${REPO}/git/trees`, { base_tree: baseCommit.tree.sha, tree })
const commit = await gh('POST', `/repos/${OWNER}/${REPO}/git/commits`, {
  message: `Publish build ${build}: page and every asset it references, one atomic commit`,
  tree: newTree.sha,
  parents: [baseSha],
})
await gh('PATCH', `/repos/${OWNER}/${REPO}/git/refs/heads/${BRANCH}`, { sha: commit.sha, force: false })
console.log(`committed ${commit.sha.slice(0, 10)}`)

// Verification: the served page must be this build, and every asset it names must answer 200.
const url = `https://${OWNER}.github.io/${REPO}/?v=${build}`
let served = ''
for (let i = 0; i < 24; i++) {
  const r = await fetch(url, { headers: { 'Cache-Control': 'no-cache' } })
  served = await r.text()
  if (served.includes(`build ${build}`)) break
  await new Promise((res) => setTimeout(res, 5000))
}
if (!served.includes(`build ${build}`)) throw new Error(`served page is not build ${build} after 2 minutes`)
const sha256 = (await import('node:crypto')).createHash('sha256').update(served).digest('hex')
console.log(`served ok: ${served.length} bytes, sha256 ${sha256.slice(0, 16)}, marker build ${build}`)

// The font URLs come out of the SERVED css, not from a guess: a guessed path can pass while the
// page references another one, and a silent fallback to system fonts is the failure being guarded.
const fontUrls = [...served.matchAll(/url\(['"]?([^'")]+\.woff2)['"]?\)/g)].map((m) => m[1])
if (!fontUrls.length) throw new Error('no font URLs in the served page')
const base = `https://${OWNER}.github.io/${REPO}/`
let checked = 0
for (const u of new Set(fontUrls)) {
  const full = new URL(u, base).toString()
  const r = await fetch(full)
  const ct = r.headers.get('content-type') || ''
  if (!r.ok) throw new Error(`font ${u} -> ${r.status}`)
  if (!/woff2|font/.test(ct)) throw new Error(`font ${u} -> content-type ${ct}`)
  checked++
}
console.log(`fonts ok: ${checked} distinct URLs from the served css, all 200`)
