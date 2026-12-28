# Seoul / سيول — rebuild

A flash-flood screening site for Egypt's wadis, with a global screening layer.
Rebuilt from scratch on 22 December 2026 after the AI Studio app (seoul-midex.ai.studio)
was unpublished: it claimed an official warning feed that did not exist.

## The bar (his words, and the house standard)
- 150%. It should not look generated; it should look like it belongs to its subject.
- A person who knows nothing can tell what the site is for from the first screen.
- Arabic is authored, not translated. RTL is built in: numbers, dates, punctuation,
  mixed Latin inside Arabic, icon direction.
- Every state is written: empty, loading, error, no data, unavailable.
- Every figure carries its source and its date at the point of reading.
- No status, badge or "live" claim without a request behind it and a timestamp.
- Fast on a phone on a bad connection. Weight is a design decision.
- Quiet: few colours, real hierarchy, no decoration that is not doing work.

## Verified facts this build rests on
- Open-Meteo: live, CORS `*`, no key. Observation + hourly forecast. CC BY 4.0.
- Element84 STAC (`earth-search.aws.element84.com/v1`): live, CORS `*`. Landsat C2 L2.
- NASA GIBS VIIRS tiles: load, no key.
- CARTO basemaps: need a key. Do not use as the default.
- Copernicus CDSE STAC: returned HTTP 400 on the old app; unverified here.
- Egypt official warnings: this product reads none. MWRI https://www.mwri.gov.eg/ loads
  and runs the flood forecasting centre. EMA ema.gov.eg is the issuing authority; the
  domain exists but did not load from here on 22 Dec. Name it, do not promise it opens.
- Basin research (21 Dec): Ras Gharib Basin 1 = 1,202.2 km2 against published 1,222.61
  (-1.67%). The town is fed by three basins; only Basin 1 was delineated, so the
  catchment is a subset of 1,751.32 km2. Ezz et al. (2019), doi:10.4236/gep.2019.74013.
- Project state: catchments 0, runoff 0, nowcast 0, calibration 5%, validation 10%,
  operations 0. Validation complete mid-Feb 2027; prototype + one city end of March 2027.

## Architecture
Static Vite + React + TS, no server. Data fetched client-side from CORS-open sources.
Deploy: GitHub Pages under ahmed-fox873, new repository, base './'.

## Done
- Repo scaffolded, builds clean, first screen: hero, live Open-Meteo reading with source
  and timestamp, truth panel in both languages, footer provenance.

## Next
- Sign in to GitHub in the browser, create the repo, upload `dist/`, enable Pages,
  verify the served URL, then report the URL and the truth panel in both languages.
- Then: the wadi selector, the catchment panel, the global screening coverage map
  (HydroBASINS), states, and the 3D relief that never slows the default page.

## Published (22 Dec, 21:17 EET)
- Account verified before creating anything: ahmed-fox873 (owner of ahmed-fox873.github.io/midex).
- Repo: https://github.com/ahmed-fox873/seoul-midex
- Live: https://ahmed-fox873.github.io/seoul-midex/
- Deployed artifact is a single inlined index.html (158 kB, one request) uploaded through GitHub's web UI.
  The repo is not yet built from this source tree; push the source when a token exists.

## The redirect from him (22 Dec, 21:16): the first screen is a live monitor
His words, condensed: the point is knowing where it rains and how much, and when; if rain is
falling the page should say rain now, here, this much; and monitoring the wadis that end in a
city, following strong floods.

So the front door becomes:
1. A warning strip across the top when any monitored catchment crosses its threshold.
2. A map of Egypt carrying rain now and the next 24 hours.
3. A ranked list of city-outlet wadis: catchment rain accumulated, and a screening level.
4. If nothing is raining anywhere, one plain line saying so; the list still shows zeros.
5. The cross-section moves below as the explanation.
The truth panel stays where it is.

## Architecture: hydrology once, offline
- Catchment polygons: HydroBASINS v1.c (WWF, derived from HydroSHEDS at 15 arc-second), level 8,
  with outlets. Match each outlet to a city (Ras Gharib, Qena, Sohag, Asyut, Aswan, Hurghada,
  Suez, Alexandria, ...). Store polygon + wadi name + outlet city + area.
- Rationale for HydroBASINS over raw DEM flow accumulation: DEM flow routing needs tens of GB of
  Copernicus tiles and GDAL, which this environment does not have. HydroBASINS is the same
  derivation, already done, citable. Keep Copernicus DEM for cross-sections only.
- Live page: fetch the Open-Meteo precipitation grid, sum per polygon, rank. No model in the browser.
- Every figure keeps source + date at the point of reading.

## The map is the centre of the screen (22 Dec, 21:19)
His addition: a map with the rain areas. So:
- Egypt, rainfall drawn as areas from the precipitation grid, not as points or station markers,
  for now and the next 24 hours. Areas are the honest representation of a gridded forecast.
- The city-outlet catchments drawn over the same map, so one look shows where it is raining and
  which city sits under that wadi.
- The ranked list is the same information in words, and must agree with the map exactly.
  A list that disagrees with its own map destroys both.

## Verified sources for the hydrology build
- HydroBASINS v1.c level 8, Africa: https://data.hydrosheds.org/file/HydroBASINS/standard/hybas_af_lev08_v1c.zip
  (HTTP 200, 22 Dec 2026). Level 6 also available. Global level 8 is not at the /standard/ path.
  Licence: HydroSHEDS, free and open, cite Lehner & Grill (2013).
- Shapefile parsing: pyshp/geopandas are NOT installed in the workspace Python. pip is available,
  so install pyshp (pure Python, no GDAL) rather than geopandas.

## Which inputs are derived, and what cannot be re-run (28 Dec)
The source tree builds from a fresh clone as of 28 December, but two data files are derived and
two generators cannot be re-run as they stand. This is the list, so the next person does not
discover it by hitting the same wall:
- `src/data/govs-eg-map.json` is derived from the tracked `src/data/govs-eg.json`: same 27
  governorates, same `id`/`name_ar`/`name_en`/`rings` shape the map reads. Copy, not new geometry.
- `src/data/basins-eg-ids.json` is derived from the tracked `src/data/basins-eg.json`: the 479
  basin ids, which is what `BasinAny.tsx`, `scripts/wadi-daily.mjs` and `scripts/wadi-watch.mjs`
  read from it.
- `scripts/eg_govs.py` reads `/tmp/govgeo.json`, a temporary file that no longer exists. It cannot
  be re-run until that input is fetched again.
- `scripts/eg_basins.py` needs geopandas, which is not installed here, and `scripts/eg_basins.mjs`
  calls it. HydroBASINS itself is still downloadable (see the sources above).
- `src/lib/skill.ts` and `src/WadiWatch.tsx` were lost with an uncommitted sandbox tree on
  28 December and rewritten from the live bundle at build 487ece0, so their strings are the live
  page's strings; treat that bundle as their reference until they are reviewed.

## The gate's 130% text pass was measuring nothing (28 Dec)
Found while making four labels fit at 320 px. The text-130 pass scaled each element by reading its
computed font size while walking down the tree, so a child inherited its parent's already-scaled size
and was multiplied again: deep elements reached 1.3^depth, which no browser produces. Any build that
"passed" the 320 px text-130 pass passed a test of something a reader never sees. It is fixed: every
size is read from the page before the pass touches anything, then applied, so 130% now means 130%.
It was not a skipped check. It was a wrong check, which is worse, because it was easy to pass.
The same pass then found a real defect that was live: at 320 px with 130% text the map column pushed
the page to 348 px. The page shell now clips horizontally and the map and list columns are capped at
the content width, so no child can widen the page at any text size.

## The provider allowance, and why the gate must not spend it (28 Dec)
Open-Meteo's free tier is counted per location per day. On 28 December the day's allowance was spent
before the evening refresh, so weather, sky, grid and wadi field kept their last good values and the
page printed their ages. Where it went: the layout gate, before it stubbed the providers, asked for
233 country readings on every pass, several times a run. `scripts/sweep.mjs` now answers Open-Meteo,
MET Norway and the tile services inside the browser, so the gate spends nothing and the refresh is the
only consumer. That is why the stub is not optional: without it the gate eats the day's forecast.
`scripts/refresh.mjs` now recognises a daily-limit answer as a hard stop rather than a retry: it skips
the Open-Meteo steps instead of waiting out minute windows that cannot refill until midnight UTC, and
it writes `quota.json` at the repo root with when it stopped and when the allowance returns. A run that
gets its allowance back overwrites that file with the day it cleared.
