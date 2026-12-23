# Handover — Midex Seoul / سيول

Written 23 December 2026 by the build task agent, whose sandbox does not outlive it. This file and
`source/` are the whole handover: the repository root holds only what GitHub Pages serves
(`index.html`, `fonts/`), and `source/` holds everything needed to rebuild it.

## Layout

- `index.html`, `fonts/` — the published page (build 8df6894) and the 10 self-hosted woff2 subsets.
  Pages serves these; do not overwrite `index.html` by hand, publish it with `source/scripts/publish.mjs`.
- `source/` — the Vite + React + TypeScript project. `source/index.html` is the Vite template, NOT
  the published page.
- `source/src/data/` — every dataset the build reads: `basins-eg.json` (379 level-7 basins at
  0.002°, 1.18 MB), `govs-eg.json` (27 governorates), `catchments.json`, `hindcast.json`,
  `transect.json`, `ensemble.json`, `rainline.json` (empty shell: the change-series panel has no
  series until a task with data quota runs `scripts/snapshot.mjs`).
- `source/scripts/` — the data and build scripts: `eg_basins.*`, `eg_govs.py`, `calib_*.py`,
  `snapshot.mjs`, `inline.mjs`, `ensemble.mjs`, `rainline.mjs`, `travel.mjs`, `publish.mjs`,
  `push-source.mjs`.
- `source/docs/security-bundle.md` — why the bundle loader is base64-in-a-blob.

## Rebuild and publish

```
cd source
npm ci                 # node_modules is deliberately not in the repo
npm run build          # tsc --noEmit && vite build  -> source/dist
node scripts/inline.mjs            # -> source/dist-inline/index.html, single file, build marker
GITHUB_TOKEN=... node scripts/publish.mjs   # one atomic commit: index.html + fonts, then verifies
```

`publish.mjs` needs a fine-grained token scoped to `ahmed-fox873/seoul-midex` with Contents
read and write; it refuses to run unless `permissions.push` is true, never prints the token, and
after pushing it polls `?v=<build>` until the served marker matches and then parses the woff2 URLs
out of the SERVED css and fetches each one. Delete the token in the GitHub UI afterwards.
`push-source.mjs --dir <dir> --message <msg>` pushes any directory in one commit the same way, which
is how this handover got here.

## What is not in the repo, and how it comes back

- `node_modules/` — `npm ci` from `package-lock.json`.
- `dist/`, `dist-inline/` — `npm run build` then `node scripts/inline.mjs`.
- The live readings — the page fetches Open-Meteo at load. The daily quota is exhausted after heavy
  use; the fix in progress is `scripts/snapshot.mjs`, which fetches once at build time and writes
  `src/data/snapshot.json`, so the page reads a dated snapshot instead of calling the API on load.

---

## A token value can surface in the agent's own tool output

On 23 December, extracting a freshly created fine-grained token out of the new-token page printed the
value into the build agent's tool result once (the page keeps it in a hidden input, and a debugging
`head` of the raw result showed it). It was deleted within four minutes and the API answered 401 with
it afterwards, so nothing was exposed beyond that agent's own transcript. The next agent will do the
same extraction: read the value with a single `execute-js` call that returns it, write it straight to
a file with `jq -r '.structured'`, and never print or `head` that file. Prefer the raw response's
structured field, not the whole JSON envelope.
# Seoul Midex — state after publish of build db353f4 (23 Dec 2026, 11:43 EET)

## Live
- URL: https://ahmed-fox873.github.io/seoul-midex/
- Served: 200, 502,037 bytes, sha256 begins 4e143cc3
- Marker first inside head: `<!-- build db353f4 · inlined 2026-12-23T09:40:39Z -->`
- `atob(` appears once (base64 loader path intact)
- Repo: https://github.com/ahmed-fox873/seoul-midex (index.html + seoul-midex-source.tar.gz)
- Pages takes ~35–90 s to serve a new upload; poll with a cache-buster and check the marker, not the timestamp.

## Build pipeline (workspace box)
1. `npm run build` (tsc --noEmit + vite)
2. `node scripts/inline.mjs` → dist-inline/index.html (490–500 kB, single file, base64 bundle)
   - marker = current git short hash + UTC inline time
   - commit BEFORE inlining so the marker is truthful
3. Publish = GitHub web upload (repo has NO git remote):
   - acquire lease with `--save-cookies` on config-b (signed-in profile)
   - navigate https://github.com/ahmed-fox873/seoul-midex/upload/main
   - read page, take the `Choose your files` ref (fresh, refs die on navigation)
   - `tools cloud_browser upload-file --ref <ref> --file-path /workspace/seoul-midex/dist-inline/index.html`
   - re-read/execute-js to confirm "index.html" staged and a `Commit changes` button enabled
   - click that ref → lands back on repo root = committed
   - verify served bytes with curl (marker + size + hash), then capture at 390, then release + `cloud_browser report --website github.com --outcome success --did submitted`

## Open-Meteo quota (23 Dec 2026)
Repeated local page renders exhausted the free DAILY limit: the API returned "Daily API request limit exceeded. Please try again tomorrow." A burst retry does not help. Consequence: the page's live-fetch design cannot be relied on for a demo. Fix in progress: `scripts/snapshot.mjs` fetches every reading once at build time (ranked series per catchment, the Ras Gharib rain line past/next 24 h, the reading card) and writes `src/data/snapshot.json` with a readAt stamp; the page should read that instead of calling the API on load, and a scheduled run refreshes and republishes it. The ensemble API (ensemble-api.open-meteo.com) and the archive API are separate hosts with their own quotas and were still answering at noon.

## Publish via API (the route to use when the web form fails)
The GitHub upload form's "Commit changes" submit returned HTTP 400 three times on 23 Dec (11:47–11:51) and once exposed no file input at all. The API route:
1. In the signed-in saving browser (config-b), create a fine-grained token at /settings/personal-access-tokens/new.
2. CRITICAL: before using it, open the token's own settings page and confirm it reads "Contents: Read and write" and lists exactly ONE repository. On 23 Dec the repo picker's selection did not stick (3 repos) and the Contents access dropdown stayed read-only, so the PUT returned 403 "Resource not accessible by personal access token". Drive those two menus with the browser's click tool on a freshly read page, element scrolled into view, not with a DOM click.
3. GET /repos/OWNER/REPO/contents/index.html with the token for the current blob sha.
4. PUT /repos/OWNER/REPO/contents/index.html with {message, content: base64, sha}. Content is ~677 KB of JSON for a 507 KB page.
5. Prove it landed: raw.githubusercontent.com/OWNER/REPO/main/index.html carries the new marker, then poll the Pages URL.
6. Delete the token in the UI and prove it: the token then returns 401 "Bad credentials".
Never print the token; capture it into a shell variable, write to a file, `tools workspace put` it, and delete the file after.

## Cache-buster rule (learned 23 Dec 2026, cost a round trip to the user)
GitHub Pages serves index.html with cache-control: max-age=600, so a phone that loaded the previous build keeps showing it for up to ten minutes and the user reports the old layout as the new one. Every link reported to main and every capture of a served page must carry `?v=<build>`, e.g. https://ahmed-fox873.github.io/seoul-midex/?v=edde5cb. The publish is not finished when the bytes land; it is finished when a fetch of the URL with a NEW query string shows the new marker and the capture is taken from that URL.

## Verification gotchas
- Bundle is base64 inside the HTML: Arabic/English strings are NOT greppable from the served file any more. Use marker/size/hash/`atob(` for byte checks; read wording from the rendered DOM or a capture.
- Cloud browser read-page returns `unchanged: true` when the page did not change between reads; that is not an error, use the last refs.
- Never pipe an acquire through jq in a way that can fail after the lease exists — check `cloud_browser_scheduler status` first and after.

## What is in the live build
Rain-first monitor (map first, ranked table: catchment total / level / arrival range / sample count), reading card, cross-section, basin pages at `#basin=<town>`, method+limits page at `#page=method` (footer), 2016 hindcast panel (ERA5, 25–29 Oct 2016) with the Ras Gharib miss stated, Esri Dark Gray keyless basemap (darkening now actually applied — the older more specific invert rule was deleted), Arabic town labels on leader lines, next-24h forecast field as circles with a caption stating what they are, the 0.5 mm draw threshold and an empty state in words, saved-value 2-hour expiry with age in words.

## HydroBASINS sizing for all of Egypt (measured 23 Dec 2026)
Source: data.hydrosheds.org/file/HydroBASINS/standard/hybas_af_lev{05,06,07}_v1c.zip (Africa sets; zips 10.7 / 17.9 / 30.2 MB). Counted with pyshp against Egypt's boundary from Nominatim (polygon_geojson=1, MultiPolygon, bbox 24.65-37.12 E, 21.99-31.83 N). "Centroid in Egypt" is the honest count; "any vertex inside" over-counts border basins.
- Level 6: 102 basins touch Egypt, 83 with centroid inside; 4 endorheic; SUB_AREA median 9,497 km2, max 56,951; 66,946 vertices total.
- Level 7: 417 touch, 379 centroid inside; 59 endorheic; median 1,485 km2, min 2.7; 126,463 vertices.
- Size buckets, centroid inside: L6 79 basins >=1000 km2, 4 at 100-1000, none smaller. L7 231 >=1000, 134 at 100-1000, 10 at 10-100, 4 under 10; endorheic 34/18/6/1.
- Reading: at level 6 the desert wadis merge into a handful of huge endorheic basins (4), so the thing the site exists to show disappears; at level 7 there are 59 endorheic basins at wadi scale and 379 polygons, which is renderable if the geometry is simplified (126k vertices raw). Level 6 is the overview, level 7 the working layer.

## Simplification budget for the level-7 basin layer (measured 23 Dec 2026)
Douglas-Peucker on the 379 centroid-in-Egypt level-7 basins (431 rings, 126,463 raw vertices), area error measured per ring:
- tol 0.001 deg (~110 m): 105,229 vertices (83%), no ring lost, max area error under 1%.
- tol 0.002 deg (~220 m): 72,452 vertices (57%), no ring lost, median area error 0.03%, p90 0.30%, worst 26.6% on a 445 km2 basin.
- tol 0.005 deg (~550 m): 33,874 vertices (27%), 14 rings collapse, median 0.17%, p90 1.53%, worst 70.1% on a 5,219 km2 basin.
- tol 0.01 deg: 17,914 (14%), 24 rings collapse. tol 0.02: 9,568 (7.6%), 34 collapse. tol 0.05: 4,469 (3.5%), 53 collapse.
Reading: 0.002 deg is the safe point — no ring is lost and the worst shape error is on a small basin; 0.005 halves the vertices again but starts deleting rings and can distort a mid-size basin badly. Simplification must be checked per ring for area error, not just by vertex count, or a wadi outline quietly becomes a triangle.
Note: closed rings must be simplified on the open ring (drop the duplicate last point) or Douglas-Peucker sees a zero-length segment and collapses everything to two points.

## Egypt build: decisions settled by main, 23 Dec 12:17
1. No labels on the 379 basins. HydroBASINS carries no wadi names, so nothing is invented: a basin answers a tap with its numbers (area, endorheic, stream order, distance to sink, and the reading), and the panel states that the dataset carries no name for it. The five named wadis keep their labels, their pages and their stories. The governorate layer carries names, in Arabic from OSM (الجيزة, not "Aj Jiza").
2. Serve basins-eg.json as its own file from our own Pages, fetched once and cached, never inlined: 326 KB gz on top of a 515 KB document is 850 KB before a reading. If it fails to load the page says so instead of drawing an empty country. Same rule for the snapshot file.
3. Optional: split the inlined bundle if it can be done without risking the build. Correct and slow beats fast and broken.

## Egypt data in the repo (committed f022c45)
- src/data/basins-eg.json — 379 level-7 basins (centroid in Egypt), DP 0.002 deg, 72,452 vertices, 1.18 MB raw / 326 KB gz. Fields: id (HYBAS_ID), area_km2, endorheic, order, dist_sink_km, rings[[lon,lat]] closed, 3-decimal precision (~110 m). 59 endorheic.
- src/data/govs-eg.json — 27 governorates, OSM admin_level 4 via Overpass (cached from /tmp/govgeo.json), ways stitched into closed rings, DP 0.002 deg, 1,593 vertices, 27 KB raw / 7 KB gz. Fields: id (OSM relation), name_ar, name_en, rings.
- Scripts: scripts/eg_basins.mjs + eg_basins.py, scripts/eg_govs.py (reads /tmp/govgeo.json; re-fetch with the Overpass query in this file if /tmp is wiped).

## 2016 hindcast removed from the public page (23 Dec 12:26, commit 8b1a299, NOT published)
The whole block is off the home page: the section, its table, the «رأس غارب: الشبكة أعطت ٢٫٨ ملم…» sentence and the «التفاصيل والمصادر» link that hung off it. src/Hindcast.tsx is no longer imported (the file is still there, unreferenced). The replay, its sourcing and the sourced-verdicts rule remain on the method page (`#page=method` → «إعادة تشغيل ٢٠١٦ بالتفصيل»), which is where the user needs it for his defence. Verified in the built page: home has zero matches for the hindcast sentences and no `hind-table`; the method page still carries the heading and «٢.٨ ملم على رأس غارب». Ships with the Egypt build tomorrow, one push.
Next piece after Egypt: calibration, not a disclaimer — compare the satellite series for the Ras Gharib catchment against what actually happened, quantify the under-read across the five towns where ground truth exists, and test whether a documented, sourced correction closes the gap. If it does not, say so to main and not to the visitor. A correction fitted to one event and sold as accuracy is worse than the under-read we just removed.

## Calibration survey, first answer (23 Dec 2026): a real gauge record exists
The blocker for a defensible calibration was whether Egypt has a gauge-versus-grid record at all, or only the two points we had (Hurghada 51 mm, Ras Gharib flooded with no gauge). Answer: yes, and it is big enough to fit and hold out.
Source: NOAA GHCN-Daily, every Egyptian station reporting PRCP. scripts/calib_gauge.py regenerates this from ghcnd-inventory.txt + by_station CSVs (no key, no quota).
- 22 stations report daily precipitation; the record spans 1884-2025, with 11 stations carrying substantial series.
- Totals: 196,884 gauge-days, 6,864 days with >=1 mm, 380 days with >=20 mm.
- Strongest stations by rain days: EG000062306 Marsa Matruh area (31.33N 27.22E, 1920-2025, 1,797 days >=1 mm, 107 >=20 mm), EGM00062318 Alexandria (31.18N 29.95E, 1,390 days, 109 >=20 mm), EGM00062337 El Arish (31.07N 33.84E, 1985-2025, 391 days), EGM00062305 Sallum (31.57N 25.13E, 1995-2025), EGM00062387 Minya (28.08N 30.73E), EG000062463 Hurghada (27.15N 33.72E, 34 days >=1 mm, 11 >=20 mm).
- So a calibration is buildable: station-days paired with the grid at the station coordinate, fitted on some years and tested on held-out years, with the heavy-day count (380) as the population that matters. Two points would have been a fit; this is a dataset.
- Still missing today: the grid side of the pairing, because Open-Meteo's daily quota is exhausted. That join is the first step tomorrow, and it can also use the ERA5 archive endpoint rather than the forecast endpoint.

## Calibration: first measured result (23 Dec 2026) — no single correction survives
scripts/calib_join.py joins GHCN-Daily gauges with the ERA5 archive (archive-api.open-meteo.com, a different host whose quota was NOT exhausted), daily precipitation, fit 1990-2014 and held out 2015-2025. The metric that matters is the grid/gauge ratio on heavy gauge days (>=20 mm), not the mean over all days.
- Marsa Matruh: fit ratio 0.012 on 42 heavy days; held-out 0.063 on 9.
- Alexandria: fit 0.115 (43 heavy); held-out 0.197 (28).
- El Arish: fit 0.080 (15 heavy); no held-out heavy days.
- Sallum: fit 0.053 (5); held-out 0.043 (5).
- Hurghada: fit 0.039 (9); held-out 0.000 (2).
- Minya: fit 0.000 (8); held-out 0.002 (4).
Pooled fit multiplier 16.7x, applied to held-out heavy days, gives corrected ratios of 1.05 (Matruh), 3.29 (Alexandria), 0.72 (Sallum), 0.00 (Hurghada), 0.03 (Minya). A single multiplier overshoots at Alexandria by 3x, is roughly right at Matruh and Sallum, and does nothing at all on the Red Sea where our five wadis are.
Conclusion for main: the under-read is real and severe on the days that matter, but it is regime-dependent by more than an order of magnitude, so no defensible single correction exists — least of all one fitted on the Mediterranean stations and applied to the Red Sea coast, where the only gauge (Hurghada) shows the grid giving essentially nothing on heavy days.
Caveat that must travel with these numbers: a gauge measures a point and ERA5 averages a ~28 km cell, so part of this ratio is spatial mismatch rather than model bias; and these numbers are ERA5's, not the ICON/GFS forecast grid the page shows, so they cannot be transferred to it without its own validation.

## How the under-read may appear on the page (main's constraint, 23 Dec 12:28)
Instead of a correction, a range — but built so it cannot become a new false precision:
- State what the reading is (a model grid, not a gauge), and what gauges in comparable places recorded on days like this one, with the source named.
- It must NOT read as a confidence interval around the number. The grid is not "probably within 20x"; it is known to miss heavy days badly and the distribution of the miss for the Red Sea coast is unknown.
- The Red Sea coast gets its own one-line sentence, because it is the weakest case: one gauge, and the grid reads zero there on days the gauge recorded rain. Saying so stops a reader treating zero as "no rain" when it means "the model cannot see it".
- When quoting the numbers, always carry both caveats: a point gauge against a ~28 km cell means the true model bias is smaller than the ratio; and the numbers are ERA5's, not the ICON/GFS forecast grid the page shows, so they do not transfer without that grid's own validation.

## The five jobs (user's spec, 23 Dec 12:33) — roadmap
«الهدف من الموقع معرفه كميه الامطار وموقع سقوطها و التنبؤ بالامطار وكميه سقوطها و متابعه السحب والانذر من السيول او المشاكل التي قد تحدث ومتابعة اهم الاوديه كل ده معا ربطه بخريطه» — five jobs on one map: (1) how much rain fell and where, (2) the forecast and how much it says, (3) following the clouds, (4) flash-flood warning and the problems it causes, (5) monitoring the most important wadis.
Exists in some form: 1, 2, 5. New: 3 and 4.
- Cloud following: a time sequence built from the snapshot, not a live loop — last N hours at a fixed interval, scrubbable, each frame carrying its own timestamp, rain field moving with it because both come from the same grid. A frame with no data behind it is skipped with the gap stated, never interpolated into existence.
- Flood warning: a threshold per basin that can be defended and is stated as a threshold on the page, plus a clear distinction between «the forecast exceeds the threshold» and «the grid reads rain now» — different claims, and conflating them turns a warning into noise. Where there is no gauge and no defensible threshold, the basin says so and does not warn. A warning that fires wrongly is worse than none.

## Sources off the page (done in code 23 Dec 12:33, ships with Egypt build)
«مش لازم تذكر مصدر الحاجات دي اقولها انا في ورقه بحثيه» — he carries sourcing in his research paper, not on the site. Removed from the page body: the reading card's «المصدر: Open-Meteo» span, the transect source line (read time kept), the transect's "both series come from the same grid" paragraph, the footer's «كل رقم يحمل مصدره ووقت قراءته» claim, and the basin page's long HydroBASINS method paragraph. Kept, because they are licence conditions rather than citation choices: the footer «بيانات الطقس: أوبن ميتيو · رخصة CC BY 4.0», the basin page «HydroBASINS v1.c · HydroSHEDS · CC BY 4.0», and the Leaflet/Esri/NASA attribution line. Verified in the built page: «Open-Meteo» zero occurrences on the home page, «CC BY 4.0» one, HydroBASINS only on a basin route.

## Screening level vs flood warning (main's ruling, 23 Dec 12:34)
With one event, one town and no gauge, a per-basin flood threshold would be invented. So the page ships the screening level and calls it what it is: a rainfall depth over the catchment, our own screening threshold, not a prediction that a wadi will flood. The sentence saying which of the two it is goes in the same place as the number, not in a footnote. The 2016 case stays attached to it internally — the one event we know the screening level would have missed — which is exactly why it is a screening level and not a warning.
Flood-record hunt is its own slot, not part of the Egypt build. What it needs: a record of where and when Egyptian wadis actually flooded, with dates and places — international disaster databases (EM-DAT, DesInventar, ECHO Daily Flash archive), Egyptian press archives for Red Sea and Sinai events, and academic case studies of named wadis. If usable, a defensible threshold becomes possible later; if not, the screening level is where this honestly stops, and that is worth knowing before promising warnings.

## Security pass on the inlined bundle (23 Dec 18:19)
- Secrets: none. Served bytes searched for sb_, eyJ, sk-, service_role, SUPABASE, apikey/api_key, password, secret, "Bearer ", ghp_, github_pat_, token, PRIVATE KEY, BEGIN RSA. Only eyJ matched (3), and all three decode to React bundle fragments, not a JWT. No Supabase in this site.
- Blob loader: dist/assets/index-*.js is base64-encoded at build time by scripts/inline.mjs; runtime does atob -> Uint8Array -> Blob(text/javascript) -> import(URL.createObjectURL(blob)). It is executed as code because it IS the app; a raw inline script broke the page on 23 Dec (a "</script" inside the bundle ended the tag). Nothing is fetched: the bytes come from the document, the blob URL is same-origin and ephemeral.
- User input: zero input elements/forms/contenteditable; no dangerouslySetInnerHTML, innerHTML, eval, new Function, document.write. Only URL query (?lang) and hash (#basin=, #page=), rendered as escaped React text. DEFECT FOUND AND FIXED (d21b612): an unknown #basin= name threw "Cannot read properties of undefined (reading 'ring')" and left a blank page; it now says «لا يوجد حوض بهذا الاسم…» with the way back.
- Outbound: arcgisonline tiles, NASA GIBS IMERG tiles, api.open-meteo.com — plus Google Fonts (fonts.googleapis.com, fonts.gstatic.com), which is a third-party request on every load and a fail mode. Fix pending with the Egypt build: self-host IBM Plex Sans Arabic + Mono subsets, or system fonts. No analytics, no error reporting, no other third-party script. localStorage holds only the cached reading and its timestamp.

## Fonts self-hosted (23 Dec 18:22, commit 2ee8a28) — publish now needs the fonts/ directory
IBM Plex Sans Arabic (300/400/500/600, arabic + latin subsets) and IBM Plex Mono (400/500, latin) are mirrored into public/fonts as 10 woff2 files, 285 kB total, with src/fonts.css carrying the @font-face rules and unicode-range. The three Google Fonts links are gone from index.html; the built page makes no request to fonts.googleapis.com or fonts.gstatic.com. Verified by rendering the built page locally: Arabic renders in Plex, and the font file serves 200.
CONSEQUENCE FOR THE PUBLISH: fonts are NOT inlined. src/fonts.css uses relative `url('fonts/…woff2')`, so the published repo must carry a `fonts/` directory beside index.html, or the page silently falls back to system fonts. The contents-API publish therefore uploads index.html AND the 10 font files (one commit via the git trees API, or 10 PUTs). The alternative — base64-inlining the fonts — would add ~394 kB to a 515 kB document and is not worth it on a phone in Egypt.
Also written: docs/security-bundle.md, the note main asked for, explaining what broke with a raw inline script (a `</script` inside the bundle ended the tag and dumped 165k characters of JS as text), what the base64 loader does instead, that the bytes come from the document with no remote origin, that the blob URL is same-origin and ephemeral, and the two consequences (single-file size, fonts not inlined). It exists so the next person does not simplify the loader back into the thing that broke the page.

## Publish is now atomic and self-verifying (scripts/publish.mjs, commit on 23 Dec 18:23)
`node scripts/publish.mjs --dry-run` prints the manifest; `GITHUB_TOKEN=… node scripts/publish.mjs` publishes.
- Manifest is derived, not remembered: it walks dist-inline/index.html for every relative src/href and every woff2 in the inlined CSS, and THROWS if any referenced file is missing from dist/. Current manifest: 11 files, 781 kB (index.html 500 kB + 10 font subsets).
- One blob per file, one tree with base_tree, one commit, one ref update — atomic, so a publish cannot half-apply.
- Pre-flight: GET /repos/… must return permissions.push true before anything is written.
- Verification after the push: poll the page with ?v=<build> until the marker matches, print size + sha256, then parse the woff2 URLs OUT OF THE SERVED CSS (not from a guess) and fetch each one expecting 200 and a font content type. A guessed path can pass while the page references another, and a silent font fallback is invisible in a screenshot.
- Token: fine-grained, scoped to this repo, Contents read and write, read from GITHUB_TOKEN and never printed; delete it in the UI afterwards and prove 401.

## Dry-state truthfulness fix ported and published (23 Dec 19:44)
Build c3b25f3, commit b19877f, live. The catchment dry line no longer claims observation: «تقدير من شبكة النموذج لا قياس أرضي: أعلى متوسط على الأحواض {p} مم في الـ24 ساعة الماضية و{n} مم في الـ24 القادمة.» with separate past and next 24-hour maxima computed independently in catchment.ts (TownSeries gained `past` and `next`). The live artifact's version used `r.past ?? r.mean`, which would print the 48-hour mean twice if past/next were absent; the source version computes them properly. Verified with a stubbed model host: constant rain → 0.24 / 0.24; past-wet future-dry → 0.46 / 0.00.
Also in this build: the «تراكم الحوض» column is now «تراكم 48 ساعة» at two decimals (a 0.48 total can no longer print as 0.5 beside a sentence calling it under half a millimetre); the transect zero line reads «تقدير النموذج صفر على كل نقطة من هذا الخط، في الـ24 ساعة الماضية وفي الـ24 القادمة»; the unknown-basin blank-page fix (d21b612); self-hosted fonts; and scripts/publish.mjs, which ran for real for the first time.
Publish evidence: 512,048 bytes, sha256 45fd247f, marker c3b25f3, ten font URLs parsed from the served CSS all 200, token deleted and proven 401.

## Open
- Change series UI is written and committed (7287487) but has no data: `src/data/rainline.json` is an empty shell, so the panel renders nothing. Fill it from `scripts/snapshot.mjs` (which also computes the same series) once the quota clears.
- Snapshot migration not done: Monitor.tsx and the reading card still fetch live. Script is ready at scripts/snapshot.mjs.
- This task agent expires 23 Dec 20:54 EET; the quota likely resets at 00:00 UTC, so the snapshot run probably belongs to a fresh task tomorrow.
- Ensemble view: `scripts/ensemble.mjs` (gfs025, 31 members) → `src/data/ensemble.json`; committed but no UI. All 31 members return zero rain for all five catchments in 48 h, so a spread panel would show nothing. Build it when there is spread, and caption it with member count + what agreement means.
- Candidates for next work: more basins beyond the five coastal towns; per-basin page depth.

## Data sources / numbers already verified
- Catchments: HydroBASINS v1.c level 8, 15 arc-sec. Ras Gharib published area 1,222.61 km² (Ezz et al. 2019, doi:10.4236/gep.2019.74013) printed beside the derived figure with the DOI on the row.
- Travel: Kirpich, outlet = lowest boundary vertex; Ras Gharib L 55.2 km, 0–1142 m, Tc 6.5 h; Hurghada 54.6/5.5; Safaga 20.9/2.7; Quseir 84.3/13.6; Matruh 60.3/14.6; page shows ±40%.
- Hindcast peaks 24 h: Hurghada 32.0 mm, Safaga 35.4, Quseir 27.8, Ras Gharib 2.8, Matruh 1.8. The 51 mm/24 h gauge figure belongs to Hurghada (ECHO Daily Flash 31 Oct 2016), not Ras Gharib.
- Table verification: counts 31/35/30/31/35 = 162 points, all means 0.000 mm, window 22 Dec 10:00Z – 24 Dec 09:00Z (`/tmp/verify.mjs`).

## Screenshots
/workspace/shots/: live-db353f4-390(-crop).png (served, 390, Arabic), fix1-desk/-crop (built page desktop, dark basemap + caption), fix1-390, fix1-en, plus earlier ar21/ar23/ar25/ar26/ar28/h4/h5/basin3/method1/field1/inline3.
