# Handover — Midex Seoul / سيول

> **State (24 December 2026, 20:45 EET).** The site is on **479 basins** and consistent end to end:
> 414 from HydroBASINS level 7 and 65 delineated for Sinai from the AWS z10 terrain tiles.
> **Published:** page build `36dc2f3` is live at https://ahmed-fox873.github.io/seoul-midex/
> (commit `3a69a95`), and the source tree is in the repository at commit `0f7fde3` — without
> `.github/`, because a fine-grained token needs the **Workflows: Read and write** permission to
> change a file under `.github/workflows/`, and the deploy token only had Contents. So the
> repository still carries the *old* weather workflow, which writes `weather.json` and nothing else.
> Until the workflow file is updated, `forecast-grid.json` and `wadis.json` do not exist and the page
> falls back to live provider calls for the basins and the five basins, which is the state that 429s.
> The source for both scripts is in the repository; only the workflow steps that call them are not.
> Never ship a mixed state: the map, the copy, the names, the facts and the outlines must all be on
> the same count, and a switch is one step. If a run runs out of time partway, stop and leave the
> previous count intact rather than half-switching.
>
> Sinai method and evidence: `source/staging/sinai/README.md`. The rules learned: a terminal on the
> grid edge is not an outlet; a sum of basin areas that exceeds the domain proves the domain is
> wrong; a published catchment is the accumulation at its outlet, not at a gauge.

## 24 December 2026, evening — the provider limit, the basemap labels, and the files the page now reads

Three changes this round, all on the built page and checked at 1366 and 390 (screenshots in the
report to main: `fresh-1366`, `fresh-390`, `dry-1366`, `stale-1366`, `down-1366`, `maponly-1366`,
`maponly-390`).

### 1. The map's place names are ours

The basemap was Esri `World_Dark_Gray_Base`, and its tiles have `ISRAEL` and `JORDAN` printed into
the pixels. Esri's canvas bases carry their labels inside the image, so there is nothing to override;
`World_Light_Gray_Base` does the same, and CARTO's `dark_nolabels` now answers "API KEY REQUIRED".
What works with no key: Esri `World_Imagery`, which carries no text at all, darkened in CSS
(`grayscale(1) brightness(.42) contrast(1.2)`), with the names the page wants drawn by us as markers:
البحر المتوسط، فلسطين، مصر، سيناء، البحر الأحمر. The owner's rule that Palestine displays as Palestine
is now met by the site's own layer, not by a provider's opinion.

Two traps found by measuring rather than looking:

- Leaflet puts a layer's `className` on its container div, not on the tile images, so the old
  `.leaflet-tile.base` rule matched nothing at all: the dark basemap was dark because its own tiles
  are, not because of the filter.
- Leaflet forces `mix-blend-mode: plus-lighter` on every tile image (a Chrome workaround). With
  imagery that adds light to the dark background, so the rule has to set `normal` or the darkening
  looks half-applied.

The cost, stated plainly: imagery has no place names, so every name on the map is one we drew, and
none of them come from the provider.

### 2. A 429 is retried, and an old reading says so

`lib/places.ts` now retries a 429 or a 5xx three times with backoff (0.4 s, 1.2 s, 3 s, jitter,
`Retry-After` honoured when sent) and keeps the last good reading in `localStorage`. The reading
comes back with `stale`, `fromCache` and its age. The page prints an amber line under the legend when
the forecast grid is older than its freshness window or came from the cache:
«شبكة النموذج من قراءة محفوظة، لا من قراءة الآن · <time> · <age>». The governorate line gets
«قراءة محفوظة» appended. When there is nothing at all, the blocks print the existing unavailable
copy and no number.

Freshness windows follow the refresh cadence: the grid and the basin series are rebuilt every six
hours, so anything younger than seven hours is current; the MET reading is hourly, and its window
stays three hours.

One more thing changed with it: the map colours and the national line read the grid first and the
live per-basin batch second. A provider that refuses live calls no longer blanks a map whose field is
sitting on disk, and a failed read can no longer print as a dry country — with no source at all the
line says the forecast is unavailable instead of «لا حوض فوق نصف مليمتر».

### 3. What the page reads, and what writes it

| File | Written by | Cadence | Read by |
| --- | --- | --- | --- |
| `weather.json` | `.github/workflows/weather.yml`, MET Norway, 27 capitals | hourly | governorate block |
| `forecast-grid.json` | same workflow, `scripts/grid.mjs`, Open-Meteo multi-point, 0.25° | every 6 h | map colours, national line, governorate mm |
| `wadis.json` | same workflow, `scripts/wadis.mjs`, 30+ points per basin | every 6 h | the five-basin table and the dry line |

`scripts/wadis.mjs` is a port of `lib/catchment.ts`'s sampler (grid over the bounding box, cells
whose centre is inside the ring, refined until 30 points survive). If the two ever drift apart the
file and the live path print different numbers for the same basin under the same weather, so keep
them in step.

**Why six hours and not hourly.** The national field at 0.25° is 2,107 points: six requests of 400,
measured 24 Dec 2026 at 113 s with two 429s absorbed by backoff. Asking for that every hour trips the
provider's hourly cap — which is exactly what happened at 18:30 UTC that evening, and it is why the
basin series could not be fetched at all until the limit reset. Four runs a day is 8,428 points plus
600 for the basins, inside the 10,000-a-day ceiling. Nothing is lost by the slower cadence: the
models behind the field rerun at 00, 06, 12 and 18 UTC, so a six-hourly field is the freshest one
that exists rather than a stale one.

**Licence basis, unchanged and still in our words, not the owner's:** the free tier is non-commercial;
the site is a graduation project with no revenue, which is what that tier covers; a commercial launch
needs the paid tier or a different source. `lib/weather.ts` is still the one module that knows a
provider, so that swap is a file, not a rewrite.

**What is still unproven.** The three files exist only after the workflow runs, and as of this
evening the `weather` workflow has **never run**: GitHub lists 17 runs in the repository and all of
them are `pages build and deployment`, and `?event=schedule` returns 0. The file is on the default
branch and its YAML parses, so the remaining suspects are the repository's Actions policy and the
scheduler; both are unreadable with a Contents-only token. The grid fetch itself is proven (the
2,107-point file above was produced by the same script, with retries doing their job); the basin
series script has not yet completed a run because the hourly limit was already spent, so its first
real output is still to be seen. The IMERG observed layer still waits on the owner's Earthdata
account.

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
- The live readings — `weather.json`, `forecast-grid.json` and `wadis.json` in the repository root,
  written by `.github/workflows/weather.yml` and committed by it. The page reads those files and
  calls a provider live only when a file is missing or too old, then prints the age of whatever it
  ends up showing. `scripts/snapshot.mjs` (build-time snapshot into `src/data/`) was the earlier idea
  and is superseded by this.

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

## Two rules this round added (24 December 2026)

**A route is not fixed until a tap renders it.** The hash router read `location.hash` during
render and subscribed to nothing, so every wadi link and «الطريقة والحدود» changed the address bar
and rendered the same page: the basin pages and the method page existed and were unreachable by
tapping, while the URL said otherwise. Reading a URL is not proof of a view; tap the control and
read the rendered page. `useHash()` in `src/App.tsx` now listens to `hashchange` and `popstate`,
and every route change scrolls to the top (a wadi is opened from a row part-way down the table).

**"Now" on a layer has to come from the layer.** The satellite legend said «الآن» while GIBS
`default/` served the newest frame that exists: on 23 December 2026 at 22:30 UTC that frame was
16:30 UTC, six hours old. The tile response carries `layer-time-actual`; `useSatelliteFrame()` in
`src/Monitor.tsx` fetches one tile for that header and the legend prints the frame time and its age,
falling back to "latest available frame" with no time when the header cannot be read. Leaflet draws
tiles as <img>, whose headers JS cannot read, which is why the probe exists at all.

## Licences and provider limits (checked 24 December 2026)

Free to users is not the same as non-commercial use. These sites are free and meant to be worth
selling, so a non-commercial clause is a transfer gate, not a detail.

- **FABDEM v1.2 is CC BY-NC-SA 4.0** — non-commercial *and* share-alike: derivatives must carry the
  same licence. Bristol invites separate commercial enquiries.
  https://data.bris.ac.uk/data/dataset/s5hqmjcdj8yo2ibzi9b4ew3sn
  Not used. The resolution question is answered with Copernicus GLO-30 instead, which is free with
  attribution and carries no non-commercial clause.
- **Open-Meteo's hosted free API is non-commercial**: its terms exclude commercial products and
  promotional activity, and the free tier has a **10,000 calls/day ceiling with no uptime
  guarantee**, even though the underlying data is CC BY 4.0. https://open-meteo.com/en/terms and
  /pricing. The page makes three calls per load (27 governorates, ~171 basin sample points, 379
  basin centres), so the ceiling is roughly 3,300 page loads a day shared across everyone.
  To move provider, write another object with the same two methods in `source/src/lib/weather.ts`
  and point `provider` at it; nothing else in the app names Open-Meteo.
- **NASA GIBS** (IMERG satellite layer) and **Esri Dark Gray** (basemap) are keyless and free; the
  GIBS tile response carries `layer-time-actual`, which is where the frame time on the legend
  comes from.
- **GeoNames** country dump (basin names) is CC BY 4.0.
- **HydroBASINS / HydroSHEDS** (basin boundaries) is CC BY 4.0; **Copernicus DEM GLO-90** via
  Open-Meteo elevation is free with attribution.

## Basin pages and the elevation source (24 December 2026)

Every one of the 379 level-7 basins has a page at `#b=<id>`. It carries: the basin's name (the
nearest settlement, marked as the basin's name and not where water arrives), the HydroBASINS
`SUB_AREA` beside an area measured from the polygon, the elevation range, the measured flow path,
the water-arrival time with its ±40% band, the 48-hour rain total at the basin, the lowest sampled
point, and the reading time. `basin-facts.json` (42 kB) holds the numbers and is fetched only when a
basin page opens; the national page does not carry it.

**The outline on a basin page is not the national outline.** The country layer draws basins at
0.04 deg so it stays light, and at that resolution a lake reads as a triangle. Each basin page
fetches its own outline at 0.002 deg from one of 20 shards under `basin-outlines/` (30-76 kB, ~1.0
MB in all), and keeps the coarse ring on screen until the detailed one lands.

**Elevation comes from AWS Terrain Tiles, not the metered point API.** Terrarium PNG tiles at z12
(s3.amazonaws.com/elevation-tiles-prod/terrarium/{z}/{x}/{y}.png) are free and unmetered; one tile
answers every point inside it, so all 379 basins were read without a rate limit. Result: no basin is
without a range (was 193). Eight points across Egypt's terrain were then cross-checked against
Open-Meteo's elevation endpoint: median difference 3 m, largest 33 m at the summit of Jabal
Katherina (tiles 2,604 m, Open-Meteo 2,571 m), which is what a 30 m source and a 90 m cell do at a
peak. Three basins are flat to the metre, and they are the three water surfaces (Lake Nasser,
Manzala, Burullus): they print one level and no travel time, because a level surface has no gradient
to travel down.

**Area: the field was right and the measurement was wrong.** The rings in the HydroBASINS shapefile
include holes wound the opposite way. Summing absolute ring areas added the holes instead of
subtracting them, which is what made a few basins look wrong against the published figure. With
signed areas summed, the median difference between the published SUB_AREA and the area measured from
the geometry is 0.044%, the 90th percentile 0.201%, and 9 of 379 basins differ by more than 1%. All
nine are under 50 km2, where one simplified vertex is a few percent of the whole: the worst is 6.2
km2 published against 5.9 km2 measured (4.8%). The page prints both numbers and says which of the
two it is looking at.

**Arabic names.** Of the 123 named basins, 76 carry an Arabic name from GeoNames' ar alternates or
from Wikidata; 47 carry none anywhere in the four sources tried (GeoNames ar, Arabic Wikipedia exact
title, Wikidata label, OSM) and are shown in Latin with a line saying the source has no Arabic form.
They are not transliterated. GeoNames also tags some transliterations as Arabic, spelled in Kurdish
or Persian letters (Alexandria came through as y+U+06D5+sk+U+06D5+nd+U+06D5+ry+U+06D5); the page only
shows a value as the Arabic name when it is written in Arabic letters Egyptian Arabic uses, and
otherwise falls back to the Latin name and the marker.

## How the Arabic names were recovered (24 December 2026)

Four passes, each one anchored to the place rather than to a plausible-looking string:

1. **GeoNames alternates with Arabic letters**, read from the country dump's alternatenames
   column even when the language tag is missing. 8 names.
2. **Arabic Wikipedia search** (`list=search`, not exact title, which cannot match a Latin title),
   then the candidate article's Wikidata QID, then **that item's P625 coordinate**, accepted only
   within 5 km of the settlement's GeoNames coordinate. 7 names. (ar.wikipedia's own
   `prop=coordinates` returns nothing for these pages; the coordinate has to come from Wikidata.)
3. **Wikidata search by the Latin name with the country set to Egypt**, same coordinate test. 1 name.
4. **Wikidata coordinate box** around the settlement, keeping only items whose Arabic label is a
   place name and whose English label matches the Latin name. This one needs the name filter or it
   returns the nearest mosque: eleven of sixteen candidates were مسجد …, and one was a charity
   office named after the town. 1 name.

Result: 92 of 123 basins carry an Arabic name, 30 do not and are shown in Latin with the marker.
Every accepted name has a recorded source and a distance; nothing was transliterated.

## Rule: a coordinate proves proximity, never identity (24 December 2026)

Any name resolved by location must also pass a label check against the thing being named. Asking
Wikidata for Arabic-labelled items near an Egyptian settlement returned the nearest **mosque**
eleven times out of sixteen, plus a canal, a temple and a charity office named after the town. The
coordinate anchor is necessary and not sufficient; the label is what decides identity.

## Percentile test on the four documented floods (24 December 2026)

An absolute millimetre threshold cannot serve Aswan (3 mm a year) and Alexandria (about 200) at
once. So each event's 48-hour total was placed inside that basin's own 42-year ERA5 record
(1984-2026, daily sums, every overlapping two-day window; 15,696 windows).

| place | event 2-day total | percentile of its own record | implied return period | record 2-day max |
| --- | --- | --- | --- | --- |
| Ras Gharib | 2.80 mm | 99.57 | about 1 in 1.3 years | 26.9 mm |
| Alexandria | 36.30 mm | 99.98 | about 1 in 27 years | 41.5 mm |
| Aswan | 1.60 mm | 99.83 | about 1 in 3.2 years | 5.9 mm |
| Nuweiba | 39.40 mm | 99.97 | about 1 in 18 years | 74.7 mm |

**What it shows.** All four documented floods are extreme for their own climate: each sits in the
top half of one percent of that basin's record. So a relative measure fixes the *ranking* problem
the absolute thresholds had — the two basins that failed do rank as extreme for their own climate.

**What it does not fix.** The return periods separate the events that an absolute threshold caught
from the ones it missed: Alexandria and Nuweiba are 1-in-27 and 1-in-18 year events, while Ras
Gharib is 1-in-1.3 and Aswan 1-in-3.2. A percentile rule set where it would be useful (say 1 in 10
years) still does not fire for the two floods that killed people, because ERA5 reads 2.8 mm where a
storm dropped its rain on one wadi in a few hours. Rescaling a threshold does not repair a wrong
input: the under-read is in the rain, not in the cut-off.

Conclusion held for now: keep the published absolute levels, add the percentile as a second column
in the validation table so a reader sees both, and state the under-read as a finding in the method
text. Do not change the published thresholds on four basins.

## Two corrections found while building the record set (24 December 2026)

**Ring coordinate order.** The basin rings in `basins-eg.json` are `[lon, lat]`, not `[lat, lon]`.
Every point-in-polygon test must be called as `inside(rings, lon, lat)`. Two rows of the validation
table were built before this was pinned down and one of them was wrong: Alexandria was mapped to
basin 1070034200, a 6.2 km2 basin that happens to carry the city's name, when the city point lies in
**1070034210**. Corrected in `src/data/flood-records.json`. Ras Gharib (1070000340) and Aswan
(1070319000) were right.

**The layer has no Sinai.** Of the 379 basins, none contains El Arish, central Sinai, Wadi Watir,
Saint Katherine, Ismailia or Port Said. The layer's eastern edge stops at the Gulf of Suez: it
covers the Nile valley and Delta, the Western Desert and the Red Sea coast, but not the Sinai
peninsula and not the canal-zone coast. Wadi el-Arish alone is about 20,000 km2, so this is a real
hole in a layer the page presents as the country's basins. It also means a record set built on Sinai
stations (the Sustainability 2020 tables) cannot be mapped to basins at all until the layer is
re-extracted with Sinai included.

## The 379 is short, and Sinai is not in HydroBASINS level 7 at all (24 December 2026)

Re-extracted HydroBASINS Africa level 7 v1c against Egypt's full outline (Natural Earth, 8 polygons;
the mainland polygon includes Sinai).

| test | basins | area |
| --- | --- | --- |
| centroid inside Egypt (what the shipped layer used) | 373 | 919,667 km2 |
| any vertex inside Egypt (basins touching the country) | **418** | - |

The 45 added by the touching test are the transboundary basins shared with Sudan, Libya and Israel;
the largest are 9,146, 8,843, 8,373, 7,356 and 7,352 km2. Sallum, on the Libyan border, sits inside
1070033400, which the shipped layer does not contain. **The current layer is short by about 45 basins
because the extract kept only basins whose centroid fell inside Egypt.** Where the layer does cover,
it is right: Ras Gharib 1070000340, Aswan 1070319000, Cairo 1070149880, Alexandria 1070034210 and
Hurghada 1070000500 all resolve to the same ids as the shipped data.

**Sinai is absent from level 7 in this product.** Even including every basin that touches Egypt, El
Arish, Nuweiba, Saint Katherine, central Sinai, Ismailia and Port Said fall inside no level-7
polygon. Wadi el-Arish and the Gulf of Aqaba wadis are not delineated at level 7 in the Africa
layer, so the peninsula needs level 8 or 9 (same product, finer cut) before the national layer can
claim to cover Egypt.

Consequence: the count changes from 379 to 418 plus whatever the Sinai levels add, and every place
the page states 379 changes with it. Regenerate the chain once, after the final set is decided, not
before. Scripts: `scripts/basin-coverage-check.py`, `scripts/basin-coverage-points.py`.

## Sinai: no HydroBASINS level delineates it (24 December 2026)

Measured on the Africa standard layers, in the box 32.15-35.0 E, 27.6-31.4 N:

| level | basins in the box | total km2 | bbox coverage | north-east (El Arish) | south-east (Aqaba) |
| --- | --- | --- | --- | --- | --- |
| 7 | 0 | 0 | 0% | 0% | 0% |
| 8 | 51 | 39,615 | 25.5% | 0% | 6% |
| 9 | 113 | 28,645 | 21% | 0% | 4% |

No level contains El Arish, Nuweiba or Saint Katherine. HydroSHEDS needs a defined channel to
accumulate flow, and northern Sinai's wadis are flat, sandy and lose their channels before the
coast, so Wadi el-Arish and the Aqaba wadis are absent from the product at every level tried.
**Covering Sinai means delineating it ourselves from a DEM** (the AWS terrain tiles at 30 m are
already in use for elevation), with a flow-accumulation threshold and its own verification. That is
its own milestone; until then the page must say Sinai is not delineated rather than draw 51 partial
basins over a quarter of the peninsula.

## Extract at level 7 with the touching test (24 December 2026)

Fresh extract of HydroBASINS Africa level 7 v1c against Egypt's full outline, keeping any basin whose
centroid is inside Egypt **or any of whose vertices falls inside it**:

- **416 basins**, 1,062,400 km2 in total, 82,646 vertices after Douglas-Peucker at 0.002 deg
- all 379 of the shipped basins are kept; **37 are added**, the largest 9,146, 8,843, 8,697, 8,373,
  7,356 and 7,352 km2 — the transboundary basins shared with Sudan, Libya and Israel
- the exact count depends on how densely the touching test samples a basin's vertices: every 7th
  vertex gave 418, every 10th gave 416. A rigorous test intersects ring segments with the national
  boundary; do that before the number is written anywhere on the page.

Output: `/tmp/pt/basins-418.json` (regenerate with `/tmp/pt/extract418c.py`, which needs the
level-7 shapefile and Natural Earth's Egypt outline). Not yet wired into `src/data/`: names, areas,
elevation, outlines and pages all still describe 379 basins.

### Final count from the rigorous touching test

418 basins, 1,068,944 km2, 83,149 vertices. 373 with the centroid inside Egypt, 45 touching only;
all 379 shipped basins kept, 39 added (largest 9,146, 8,843, 8,697, 8,373, 7,356, 7,352 km2). The
touching test samples the national boundary at 1 km (5,733 points) and tests those against each
basin, so there is no arbitrary vertex-sampling parameter left: vertex sampling gave 418 at every
7th and 416 at every 10th, which is why it was replaced. Geometry: `/tmp/pt/basins-418.json`
(1.51 MB), regenerated by `/tmp/pt/extract418d.py` from `/tmp/pt/ids_touch.json`.

## The count after the outlet rule: 414 (24 December 2026)

Rule agreed with main: keep a basin if its **outlet lies inside Egypt**, or if **at least 1% of its
area** does; drop only basins that fail both. The outlet is taken as **the lowest of the sampled
points inside the basin** (terrain tiles), not HydroBASINS' own outlet attribute, which the layer
does not carry; say so in the method.

Of the 39 basins the touching test added: 11 are kept because their outlet is inside Egypt, 24
because at least 1% of their area is, and **4 are dropped**:

| basin | share in Egypt | outlet (lat, lon) | where |
| --- | --- | --- | --- |
| 1070383470 | 0.8% | 21.869, 28.004 | Sudan |
| 1070043720 | 0.1% | 31.137, 24.536 | Libya |
| 1070297160 | 0.0% | 24.929, 24.219 | Libya/Sudan corner |
| 1070385360 | 0.2% | 21.929, 27.944 | Sudan |

**Final count for the chain: 414 basins** (379 shipped + 35 added). The 35 additions carry no name;
each page states that the basin crosses the border and what share of it is in Egypt. Areas on the
enlarged set: median difference from the published SUB_AREA 0.029%, p90 0.137%, max 6.45%, 3 of 418
over 1% — better than 9 of 379, which says the additions are large well-formed basins.

## The site is on 414 basins (24 December 2026)

The switch is done in one step, commit `474f3f9` plus the rebuild:

- `src/data/basins-eg.json` — 414 basins, 1.49 MB (was 379, 1.18 MB)
- `src/data/basins-map.json` — 414 basins at 0.04°, 104 kB (was 103 kB), so the page grew by 4 kB
- `src/data/basin-facts.json` — 414 entries, all with an elevation range (3+ samples)
- `src/data/basin-egypt-share.json` — the 35 transboundary basins and the share of each inside Egypt
- `public/basin-outlines/` — 20 shards regenerated for 414, 1.4 MB in total
- the method page states 414, the keep rule, the four dropped ids and the Sinai gap, in both languages
- a transboundary basin page states how much of it is in Egypt, and says plainly that it carries no
  Egyptian name because the sources we reached have none

Proof on the built page at 344 px: 12 basin-page checks pass, no sideways scroll (344 = 344), a tap
on the national map opened `#b=1070050690` and rendered its page, and 1070230420 renders with the
border note «هذا الحوض يعبر الحدود: 70٪ من مساحته داخل مصر». Publish dry run: 32 files, 2,405 kB.
Source dry run: 95 files, 3,652 kB.

## Delineation rules (learned the hard way, 24 December 2026)

**A delineation is only as good as its boundary.** A grid edge inside a drainage area merges
catchments along it: every terminal forced out through a handful of edge cells becomes one large
"basin". So extend the grid until no accepted outlet is within many cells of an edge, and treat any
basin touching the edge as unmeasured rather than as a result. A terminal on the grid edge is not an
outlet; only terminals adjacent to a masked sea cell count.

**A sum that exceeds the domain proves the domain is wrong.** After any delineation, sum the basin
areas and compare with the area of the domain. 300,981 km2 of basins inside a 60,000 km2 peninsula is
arithmetic telling you the lat/lon window is not a mask. Stop and build the mask.

**A published catchment is the accumulation at its outlet.** Check what a cited figure is a figure
about: to a gauge or to the mouth, over which bounding box, at which threshold.

Measured with these rules, on the extended z10 grid (26.5-32.6 N, 31.0-36.2 E): Wadi el-Arish
23,211 km2 at its mouth (31.149 N 33.808 E) against a published ~23,300 km2, factor 0.996. The
earlier 31,690 km2 and its 1.36 factor came from a mosaic cut at 31.7 N and are withdrawn.

## The quota problem: the site is not launch-safe until layer three exists (24 December 2026)

A live check on 24 December returned, from the machine that runs the tests:

```
HTTP 429 {"reason":"Hourly API request limit exceeded. Please try again in the next hour.","error":true}
```

One cause behind the basin 48-hour figure and the governorate block failing inside an hour: the
page's weather requests go from **the visitor's browser** straight to Open-Meteo, and the free tier
allows **600 calls/min, 5,000/hour, 10,000/day, 300,000/month, non-commercial only**. The page fires
four batched requests per load (basin rain, governorate now, rain field, transect), so about twenty
loads exhaust an hour. A thousand visitors on a rainy morning do the same in a minute — on the day
the site matters most. A site that 429s when it gets popular is not a site anyone can sell.

Three layers, in this order. All are build work; only the third needs his account.

1. **Last-good cache with its age, on every block.** The basin page already caches to localStorage for
   two hours; the monitor does not, which is why the governorates went blank. Every block keeps its
   last good reading and prints «آخر قراءة ناجحة … قبل ن دقيقة». A 429 means stale, not broken.
2. **One batched request per page load.** Every point the page needs in a single request, fired once,
   cached in memory and shared by every component. Faster page and a quarter of the calls.
3. **The request must not come from the visitor's browser.** Static GitHub Pages cannot hold this at
   any real traffic. Two routes: a **build-time snapshot** baked into the static build on a schedule
   (no infrastructure, but the data is as old as the last build and cannot cover a place the build
   did not know about), or a **small edge proxy** that fetches once an hour and serves every visitor
   (fresh, one upstream call per hour, and the same Cloudflare Worker already being considered for
   the Copernicus secret would do both jobs). **The edge proxy is the right shape** for a site whose
   whole value is "what is coming in the next hours", and it is the route to choose once he has the
   account. Do not build it before that; do make the fetch layer so either drops in without
   rewriting the page — one module, one function, no component naming a provider.

**Commercial licence is a real line item.** The free tier is non-commercial. The paid tiers are
priced on a monthly call budget: **Standard 1M calls/month, Professional 5M, Enterprise 50M+**, on a
dedicated `customer-api.open-meteo.com` endpoint with unlimited per-minute/hourly/daily limits and a
99.9% uptime target. The prices are not in the page's HTML (they render at checkout), so the number
still needs one step: open the plan card or the Stripe checkout and read the amount. Do not quote a
price until it is read from their page.

**Test procedure, to stop burning quota:** one page load per verification, reuse the loaded page
rather than reloading, and check the response code (429 in particular) before concluding a component
is broken. A verification that costs a fifth of the hourly quota cannot be run twenty times, and
twenty of them is what produced the 429 above.

## Weather source: MET Norway instead of Open-Meteo, fetched on a schedule (24 December 2026)

Probed live from this machine on 24 December, one request per source, for Cairo (30.0444 N, 31.2357 E):

| source | key | forecast for Egypt | hourly rain | stated limits | verdict |
| --- | --- | --- | --- | --- | --- |
| Open-Meteo | none, non-commercial | yes | yes | 600/min, 5,000/h, 10,000/day, 300,000/month | what we use now; the daily limit was hit today |
| **MET Norway Locationforecast** | **none** | **yes, HTTP 200, 41.6 kB, updated_at 13:15Z** | **yes: precipitation_amount mm per hour, plus cloud cover percent** | total traffic **under 20 requests/second**, identify yourself with a contact, cache per the product's update interval, truncate coordinates to 4 decimals | **best fit** |
| Bright Sky (DWD) | none | **no**: /forecast returns 404, observations and current only, though it does return Cairo observations | observations only | none stated | cannot answer "next 24 hours" |
| NASA POWER hourly | none | **no**: reanalysis and near-real-time archive, not a forecast | past only | none stated | not a forecast source |

MET returned 403 without an identifying User-Agent and 200 with one
(`github.com/ahmed-fox873/seoul-midex (contact: ...)`), so identification is enforced, not advisory. Its
licence is **CC BY 4.0**, so the site must credit MET Norway where the numbers are shown. One Cairo
response carried 93 hourly steps from 13:00Z to 3 January, so it answers "how much" and "when" together.

**Why a scheduled fetch is not optional.** Browser-direct calls are the problem, not the provider: at
1,000 visitors in a minute the site would issue roughly 66 requests per second against MET's stated
20/s ceiling, and MET says sites exceeding it are likely to be throttled or blocked. Any browser-direct
design fails at exactly the traffic that matters.

**What the scheduled job costs him.** In money: **nothing.** Standard GitHub-hosted runners are free for
public repositories (GitHub's billing documentation: standard GitHub-hosted runners in public
repositories do not reduce the included compute usage), and one MET request per cycle is one call. What
it costs is a decision: a workflow file in his repository, Actions enabled, and the site redeploying on
a schedule, which means **the site updates itself without him**. That is a publish he has not seen, so
it is his call. If he does not want self-publishing, the same job can write to a file he hosts
elsewhere (his Cloudflare account), at the cost of one more account.

**The job itself, when it exists:** MET takes one point per request, so 27 governorate capitals is 27
calls; fetch them once an hour with a random minute offset (MET asks for that explicitly), write a
single JSON, and have the page read that file, falling back to a live call only if it is missing or
stale. Keep the provider behind `src/lib/weather.ts` so either source drops in.

## The review bundle (24 December 2026, evening) - not pushed

Everything below is local. One push carries it all.

**1. Desktop layout.** `.mon-grid` gets `flex-wrap:wrap` and the legend its own row above the map,
scoped to `min-width:901px` so the phone layout does not move. Measured on the built page: map
722 x 430 px at 1366 and 350 x 340 at 390, legend 83 px tall on desktop, 115 on the phone, no
sideways scroll at either. The live site still renders the map 144 px wide because nothing is pushed.

**2. Legend is a key, not an explanation.** Three short lines: the ramp with its unit and the frame
time, what a filled basin and a hollow ring mean, and the counts. The explanatory paragraphs are gone
from the page and live on the method page.

**3. The dry-state copy.** No sentence, no observation claim, no safety claim. The basin line is
"0.00 mm - 24 h past - 0.00 mm - 24 h next" in Arabic and English; the governorate sentence is
removed and the rows carry the numbers. Verified in both languages with forced 0.00 and 0.49 states.

**4. The reading is reconciled to one window.** The governorate row used to print a 15-minute "now"
figure while the map coloured basins by the next 24 hours, so a 0.0 row could sit under a coloured
basin. The row now shows the same 24-hour total the map colours by, the window is printed on the
number, and the model's own update time sits beside the read time.

**5. The forecast grid, produced for real.** One 0.25 degree field over Egypt is the single source
for basin colours, the national line and the governorate totals. `scripts/grid.mjs` produced it on
24 Dec at 18:27 UTC: 43 x 49 = 2,107 cells, six requests of 400 points, 113 s, two 429s absorbed by
backoff, 6 cells above 0.5 mm, highest 3.50 mm, 5 kB. That file is what the page was tested against;
no synthetic grid ships. Running the same script hourly is what tripped the provider's hourly cap,
which is why the workflow now rebuilds it every six hours.

**6. The refresh job.** `.github/workflows/weather.yml`, one file, MET Norway, hourly, writes
`weather.json`. The page reads it first and falls back to a live call when it is missing or older
than three hours. Proven with the file removed: the page falls back and the block still fills.

**Licence basis for the forecast grid, recorded deliberately:** Open-Meteo's free tier is
non-commercial. The site is a graduation project with no revenue, which is what that tier covers.
A commercial launch needs the paid tier or a different source. Do not let that sentence get lost.

**7. The basemap carries no provider labels.** Esri World_Imagery (no text anywhere) darkened in CSS,
with البحر المتوسط، فلسطين، مصر، سيناء، البحر الأحمر drawn by us. See the section above for the two
Leaflet traps (className lands on the container, and plus-lighter must be turned off) and for why the
Esri canvas bases could not be used.

**8. A 429 is retried and an old reading is labelled.** Three attempts with backoff, Retry-After
honoured, the last good reading kept and marked with its age, an amber line under the legend when
the grid is stale or cached, «قراءة محفوظة» on the governorate line, and no number at all when
nothing answered. The map and the national line read the grid first, so a live refusal no longer
blanks a map whose field is on disk.

**9. The five-basin table reads a file.** `scripts/wadis.mjs` ports the page's sampler and writes
`wadis.json`, so the headline table no longer costs 150 live points per visitor. The script has not
completed a run yet (the hourly cap was spent by the grid test), so its output is unproven while the
port itself is line for line the browser's.
