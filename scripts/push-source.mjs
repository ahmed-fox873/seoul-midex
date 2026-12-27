// Push a directory of files into the repo in ONE commit, on top of the current branch head.
// Used for the source tree, which is not the published page: the repo root keeps the built
// index.html and fonts/ that GitHub Pages serves, and everything needed to rebuild lives under
// source/. A task agent's sandbox dies with the task, so a tree that only exists there is a tree
// the next agent does not have.
//
//   GITHUB_TOKEN=... node scripts/push-source.mjs --dir /tmp/srcstage --message "..."
//   node scripts/push-source.mjs --dir /tmp/srcstage --dry-run
import fs from 'node:fs'
import path from 'node:path'

const OWNER = 'ahmed-fox873'
const REPO = 'seoul-midex'
const BRANCH = 'main'
const API = 'https://api.github.com'
const MAX_BYTES = 40 * 1024 * 1024

const arg = (name, fallback) => {
  const i = process.argv.indexOf(name)
  return i > -1 ? process.argv[i + 1] : fallback
}
const dir = arg('--dir', '')
const message = arg('--message', 'Source tree')
const dry = process.argv.includes('--dry-run')
const token = process.env.GITHUB_TOKEN || ''
if (!dir || !fs.existsSync(dir)) throw new Error('--dir must name an existing directory')

const walk = (root, rel = '') => {
  const out = []
  for (const e of fs.readdirSync(path.join(root, rel), { withFileTypes: true })) {
    const r = rel ? `${rel}/${e.name}` : e.name
    if (e.isDirectory()) out.push(...walk(root, r))
    else if (e.isFile()) out.push(r)
  }
  return out
}

const files = walk(dir).map((rel) => ({ path: rel, local: path.join(dir, rel), size: fs.statSync(path.join(dir, rel)).size }))
const total = files.reduce((s, f) => s + f.size, 0)
console.log(`${files.length} files, ${(total / 1024).toFixed(0)} kB`)
for (const f of files) if (f.size > 100 * 1024) console.log(`  ${f.path.padEnd(50)} ${(f.size / 1024).toFixed(0)} kB`)
// A source push must never overwrite the published page. The built index.html carries a build marker
// and the source template does not, and on 27 December a staged source index.html went to the repo
// root and replaced the site with a 2.4 kB blank page for two minutes. Anything at the root that is a
// build artefact is refused here, before the commit is made.
const ROOT_ARTEFACTS = ['index.html']
for (const f of files) {
  if (!ROOT_ARTEFACTS.includes(f.path)) continue
  const body = fs.readFileSync(f.local, 'utf8')
  if (!/<!-- build [0-9a-f]+/.test(body)) {
    console.error(`refusing to push ${f.path}: it has no build marker, so it is the source template and would replace the published page.`)
    process.exit(1)
  }
}
const tooBig = files.filter((f) => f.size > MAX_BYTES)
if (tooBig.length) throw new Error('over 40 MB, cannot push: ' + tooBig.map((f) => f.path).join(', '))
if (dry) { console.log('--dry-run: nothing sent'); process.exit(0) }
if (!token) { console.error('GITHUB_TOKEN is not set'); process.exit(1) }

const gh = async (method, url, body) => {
  const r = await fetch(API + url, {
    method,
    headers: {
      Authorization: `Bearer ${token}`,
      Accept: 'application/vnd.github+json',
      'Content-Type': 'application/json',
      'User-Agent': 'midex-seoul-push-source',
    },
    body: body ? JSON.stringify(body) : undefined,
  })
  const j = await r.json().catch(() => ({}))
  if (!r.ok) throw new Error(`${method} ${url} -> ${r.status} ${j.message || ''}`)
  return j
}

const repo = await gh('GET', `/repos/${OWNER}/${REPO}`)
if (!repo.permissions?.push) throw new Error('token cannot push to this repository')
console.log(`token ok (push true), repo ${repo.full_name}`)

const head = await gh('GET', `/repos/${OWNER}/${REPO}/git/ref/heads/${BRANCH}`)
const baseSha = head.object.sha
const baseCommit = await gh('GET', `/repos/${OWNER}/${REPO}/git/commits/${baseSha}`)
const baseTree = await gh('GET', `/repos/${OWNER}/${REPO}/git/trees/${baseCommit.tree.sha}`)
console.log(`base ${baseSha.slice(0, 10)} root entries: ${baseTree.tree.map((e) => e.path).join(', ')}`)

const tree = []
for (const f of files) {
  const content = fs.readFileSync(f.local)
  const blob = await gh('POST', `/repos/${OWNER}/${REPO}/git/blobs`, {
    content: content.toString('base64'),
    encoding: 'base64',
  })
  tree.push({ path: f.path, mode: '100644', type: 'blob', sha: blob.sha })
}
const newTree = await gh('POST', `/repos/${OWNER}/${REPO}/git/trees`, { base_tree: baseCommit.tree.sha, tree })
const commit = await gh('POST', `/repos/${OWNER}/${REPO}/git/commits`, {
  message,
  tree: newTree.sha,
  parents: [baseSha],
})
await gh('PATCH', `/repos/${OWNER}/${REPO}/git/refs/heads/${BRANCH}`, { sha: commit.sha, force: false })
console.log(`committed ${commit.sha}`)

// Read the committed tree back: every file must be there, and the served page must be untouched.
const check = await gh('GET', `/repos/${OWNER}/${REPO}/git/trees/${newTree.sha}?recursive=1`)
const have = new Set(check.tree.map((e) => e.path))
const missing = files.map((f) => f.path).filter((p) => !have.has(p))
if (missing.length) throw new Error('missing from the committed tree: ' + missing.join(', '))
console.log(`tree ok: ${files.length} paths present, ${check.tree.length} entries in the commit`)
const served = await (await fetch(`https://${OWNER}.github.io/${REPO}/?v=check`, { headers: { 'Cache-Control': 'no-cache' } })).text()
const m = served.match(/build ([0-9a-f]{7})/)
console.log(`served page marker after push: ${m ? m[1] : 'none'} (${served.length} bytes)`)
