// scripts/push-countries.mjs — publish the country bundles a chunk at a time.
//
// The bundles are built by build-countries.py into public/countries (233 countries, ~470 files). GitHub's
// contents API takes about 0.7 s per file, so the whole tree is a five-minute upload that outlives a
// single command. This publishes one chunk per run instead, and merges the country list so the picker
// only ever offers a country whose files are actually there.
//
//   GITHUB_TOKEN=... node scripts/push-countries.mjs            # next 40 countries
//   GITHUB_TOKEN=... node scripts/push-countries.mjs --limit 60
//   node scripts/push-countries.mjs --dry-run                  # say what would go, send nothing
import fs from 'node:fs'
import path from 'node:path'
import { execFileSync } from 'node:child_process'

const HERE = path.dirname(new URL(import.meta.url).pathname)
const SRC = path.join(HERE, '..', 'public', 'countries')
const STAGE = process.env.COUNTRIES_STAGE || '/tmp/countries-push'
const OWNER = 'ahmed-fox873'
const REPO = 'seoul-midex'
const arg = (n, d) => { const i = process.argv.indexOf(n); return i > -1 ? process.argv[i + 1] : d }
const LIMIT = Number(arg('--limit', '40'))
const dry = process.argv.includes('--dry-run')
const token = process.env.GITHUB_TOKEN || ''

const local = JSON.parse(fs.readFileSync(path.join(SRC, 'index.json'), 'utf8'))
let published = { countries: [] }
try {
  const r = await fetch(`https://raw.githubusercontent.com/${OWNER}/${REPO}/main/countries/index.json?x=${Date.now()}`)
  if (r.ok) published = await r.json()
} catch {
  console.error('could not read the published country list; nothing published, nothing sent')
  process.exit(1)
}
const have = new Set((published.countries || []).map((c) => c.cc))
const missing = local.countries.filter((c) => !have.has(c.cc))
console.log(`local ${local.countries.length}, published ${have.size}, missing ${missing.length}`)
if (!missing.length) { console.log('every country is published; nothing to do'); process.exit(0) }

const chunk = missing.slice(0, LIMIT)
fs.rmSync(STAGE, { recursive: true, force: true })
fs.mkdirSync(path.join(STAGE, 'countries'), { recursive: true })
for (const c of chunk) {
  fs.cpSync(path.join(SRC, c.cc), path.join(STAGE, 'countries', c.cc), { recursive: true })
}
// The list published is the list that is actually there: what was already up, plus this chunk.
const merged = [...(published.countries || []), ...chunk].sort((a, b) => a.cc.localeCompare(b.cc))
fs.writeFileSync(path.join(STAGE, 'countries', 'index.json'),
  JSON.stringify({ source: local.source, count: merged.length, countries: merged }))
const files = chunk.reduce((n, c) => n + fs.readdirSync(path.join(SRC, c.cc)).length, 0) + 1
console.log(`chunk: ${chunk.length} countries (${chunk.map((c) => c.cc).join(' ')}), ${files} files, ${merged.length} in the list after`)
if (dry) { console.log('--dry-run: nothing sent'); process.exit(0) }
if (!token) { console.error('GITHUB_TOKEN is not set; the chunk is staged in ' + STAGE); process.exit(1) }
execFileSync('node', [path.join(HERE, 'push-source.mjs'), '--dir', STAGE,
  '--message', `Country bundles: ${chunk.length} more (${merged.length} of ${local.countries.length})`],
{ stdio: 'inherit', env: process.env })
