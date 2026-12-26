# Sayl (seoul-midex) — handover for the long-lived agent

Written 26 December 2026 by the task agent "sayl self refresh" (agent-01MAQ2ZR3XZ36480JW8B88QZWY),
whose task expires 19:11 EET that day. Everything below was measured on that machine, not assumed.
A copy of this file is committed at the repository root as `HANDOVER.md`.

**Updated the same day by the long-lived refresh and build agent (agent-01MARXKXCNGWY0PRB16CY7W846)**,
which built the observed rain-rate layer. Section 2, 3b, 4, 6, 7b and 10 carry that agent's
measurements; everything else is the original handover, unchanged.

## 1. The site

- Repository: `ahmed-fox873/seoul-midex`, branch `main`, GitHub Pages.
- Live: https://ahmed-fox873.github.io/seoul-midex/
- Source lives under `source/` (React + TypeScript + Vite). The repository root holds the published
  `index.html` (one self-contained file, ~933–955 kB), `fonts/`, and the JSON readings the page fetches.
- The page is Arabic-first with an English toggle. It shows: observed rainfall frames, a 0.25° model
  grid, basins, governorates, a sky layer, an accuracy line, and a three-way switch between the rain
  estimate (`مطر مرصود`, NASA IMERG, 7–8 h behind), the observed rain rate (`مطر الآن`, EUMETSAT
  H-SAF H60B, ~45–60 min behind) and the Meteosat cloud image (`سحب الآن`).
- The local clone used for this work: `/workspace/seoul-midex` (branch `main`). It is a normal clone;
  commits made there are **not** on the branch until pushed (see §3).

## 2. What is live and proved (26 Dec 2026)

| Layer | State | Evidence |
|---|---|---|
| Rain observed (NASA GIBS IMERG) | live, 7–8 h behind | tiles from `gibs.earthdata.nasa.gov`, frame time printed on the page |
| Cloud now (`سحب الآن`) | live, ~25–45 min behind | EUMETSAT public WMS `mtg_fd:ir105_hrfi`, build `67f9b79` |
| Model grid (Open-Meteo, 0.25°) | live, rebuilt at most every 6 h | `forecast-grid.json` |
| Governorate reading | live, hourly | `weather.json` (Open-Meteo) |
| Sky (sun/moon/cloud tint) | live | `sky.json` |
| Accuracy line (CSI/FAR) | live | `hindcast.json`, `scripts/hindcast-scores.mjs` |
| Rain rate, observed (`مطر الآن`) | live, ~45–60 min behind | EUMETView `msg_fes:h60b`, style `msg_h60b_h63`, frame time from `rain-now.json`, build `e023745`; see §7b |
| Country province reading, second provider | live, used only when the first refuses | `source/src/lib/fallback.ts`, MET Norway `locationforecast/2.0/compact`; the reading line says how many rows are its readings; see §5b |

## 3. Deploy route (the only one that works)

GitHub Pages builds from `main`; there is no CI deploy. Publishing is two scripts and one token.

```bash
# 1. the token (never printed; delete the file after use)
tools vault write-file --key password --name "GitHub deploy token — seoul-midex" \
  --return-channel app_chat --json          # -> {"path": "/home/sandbox/.vault/github-deploy-token-seoul-midex-819c66/password"}

# 2. build the page and publish it (page + every asset it references, one commit)
cd /workspace/seoul-midex/source
npm run build && node scripts/inline.mjs
GITHUB_TOKEN="$(cat <path from step 1>)" node scripts/publish.mjs
rm -f <path from step 1>

# 3. push source-tree changes (scripts, src/, source/public/*.json) in one commit
GITHUB_TOKEN="$(cat <path>)" node scripts/push-source.mjs --dir /tmp/srcstage --message "..."
```

`push-source.mjs --dir` takes a directory whose contents are laid out **relative to the repository
root**, so stage `source/scripts/grid.mjs` as `/tmp/srcstage/source/scripts/grid.mjs`.

Verify a deploy on the served URL, never on the local copy:

```bash
curl -s "https://ahmed-fox873.github.io/seoul-midex/?v=$(date +%s)" | grep -o 'build [0-9a-f]\{7\}'
curl -s "https://ahmed-fox873.github.io/seoul-midex/cloud.json?x=$(date +%s)"
```

- The build marker comes from `git rev-parse --short HEAD` at inline time, so **commit before
  building** or the marker repeats an older SHA.
- `publish.mjs` has been seen to serve the *previous* build; if the marker is not the one you expect,
  re-run `npm run build && node scripts/inline.mjs` and publish again before believing it.
- GitHub Pages' CDN caches the JSON readings for a minute or two. A stale read straight after a
  publish is usually the CDN, not a failed upload — check
  `https://raw.githubusercontent.com/ahmed-fox873/seoul-midex/main/cloud.json` to separate the two.

## 3a. The layout gate (do not skip it)

`source/scripts/publish.mjs` runs `source/scripts/sweep.mjs` before it uploads anything, and refuses
to publish when the sweep fails. It loads every country in `public/countries/index.json` at 320, 412
and 1280 px and checks, on each: no sideways scroll, no content element outside the viewport, the map
inside its column and the column inside the page, every layer button whole, every region row keeping
its name and number on one line, and the country title not squeezed. A failure names the country and
the width; nothing is uploaded, so the site keeps its last good page.

The sweep covers twelve keys per country: each of 320, 412 and 1280 px as it comes; each of those at
125% and 150% browser zoom (a smaller CSS viewport at the same glass width, which is what zoom does);
and each in a browser whose own minimum font size is 16 px, set in a throwaway profile before any page
is parsed (`/tmp/sweep-minfont-<pid>/Default/Preferences`, `webkit.webprefs.minimum_font_size`). No
launch flag does this; the profile does. Under every key the page is checked five ways: default text,
the longest region name in that country's own data pushed into the first row on purpose, and text at
130%, 150% and a 16 px floor.

That is 12 × 233 = 2,796 page visits and 7,689 checks, about thirteen minutes of browser work. Run it
in shards (`--from N --to M`, `--widths W`) when a single command cannot wait: the result file
accumulates coverage per key and only counts as valid when every key has every country.

There is no way past it. `publish.mjs` either finds a `sweep.json` measured on this exact build with
every width and no failures, or it runs the sweep itself before uploading. No flag, no environment
variable. `sweep.json` is a build artifact and is not committed.

Its first catch, 26 Dec: a region row's name column was `1fr`, which cannot shrink below its longest
word. Albania's «مقاطعة إشكودرة» took 71% of the row; a larger text size pushed the row past the
page and, in RTL, shifted the whole column right — the map ran off the right edge, the numbers
detached from the names, and a dead strip opened on the left. Fixed with `minmax(0,1fr)`, a wrapping
name and nowrap numbers; the layer switch wraps instead of squeezing a label.

## 3b. Data-only deploys (no page rebuild)

The page fetches its readings at runtime, so a reading that moved needs a commit, not a new bundle.
`publish.mjs` uploads the whole page and every asset (~1.1 MB of blobs) and is for source changes only.

```bash
cd /workspace/seoul-midex/source
GITHUB_TOKEN="$(cat /home/sandbox/.vault/github-deploy-token-seoul-midex-819c66/password)" \
  node scripts/frames.mjs                # cloud.json + rain-now.json, commits only what moved
GITHUB_TOKEN=... node scripts/refresh.mjs # weather.json + forecast-grid.json + wadis.json
```

`frames.mjs` reads both frame times, compares them with the published ones on
`raw.githubusercontent.com`, and commits only when a frame has actually moved: `readAt` and
`ageMinutes` change every run and are not a reason to write anything. Measured 26 December 2026: one
run is two capability requests and a 5-second commit; the page marker does not move, which is correct
because the page did not change.

## 4. Scripts (all under `source/scripts/`)

| Script | What it does | Cost / notes |
|---|---|---|
| `snapshot-govs.mjs` | governorate reading → `public/weather.json` | 27 Open-Meteo calls |
| `cloud-frame.mjs` | newest frame of any EUMETView layer → `public/cloud.json` (or `--layer/--style/--out/--title`) | 1 HTTP request, no account |
| `frames.mjs` | both frames → `cloud.json` + `rain-now.json`, committed only if one moved | 2 requests, no quota |
| `grid.mjs` | 0.25° model grid → `public/forecast-grid.json` | ~2,107 calls, see §5 |
| `hindcast-scores.mjs` | accuracy → `public/hindcast.json` | reads the IMERG archive |
| `sky.mjs` / sky builders | `public/sky.json` | Open-Meteo |
| `quota-probe.mjs` | measures what one Open-Meteo call costs | 2 calls; run after the daily reset |
| `publish.mjs` | publishes the page and the readings | needs `GITHUB_TOKEN` |
| `inline.mjs` | folds the bundle into one `index.html` | |
| `push-source.mjs` | pushes a staged tree in one commit | needs `GITHUB_TOKEN` |
| `refresh.mjs` | the whole chain in one command | see its header for the order |

`grid.mjs` is **resumable**: it caches each batch in `/tmp/seoul-grid-batches` and skips batches
younger than two hours. A bash call is capped at ~115 s, so a full build may need two calls; the
second resumes.

## 5. Open-Meteo: the numbers that matter

Free tier (terms page): **10,000 calls/day, 5,000/hour, 600/minute**, counted by IP and application.
Non-commercial use only.

Measured on 26 December 2026, when the day ran out at 10:10Z:

```
HTTP/1.1 429 Too Many Requests
X-RateLimit-Limit: 10000.0
X-RateLimit-Remaining: 0.0
X-RateLimit-Reset: 1798329647          (00:00:47Z next day)
X-RateLimit-Window: 86400
Retry-After: 49802
```

- **The budget is counted per location, not per request.** The pricing FAQ says one call is one HTTP
  request; the headers say otherwise (a few dozen HTTP requests had consumed 10,000). 2,107 locations
  × 8 builds a day = 16,856, which is exactly the shape of the exhaustion.
- **Batching still matters for latency, not for quota.** The multi-point endpoint takes comma-separated
  `latitude`/`longitude` and answers one object per point, in order. Measured: 400 points in one
  request, 561 kB, 0.2 s; **800 points is HTTP 414 (URI too long)**. So the cap is URL length, and the
  grid is six requests of 400.
- **Six-hour rule.** `grid.mjs --max-age-hours 6` (the default) refuses to rebuild a grid younger than
  six hours: the forecast model only issues a run every six hours, so a three-hourly refresh was paying
  twice for one run. That is four builds a day, ~8,428 calls, plus 216 for the governorates.
- **Quota floor.** `--quota-floor 1500` (default): if `X-RateLimit-Remaining` drops below it mid-build,
  the run stops and the published grid stays. `forecast-grid.json` records `quotaRemaining`.
- **Never publish a partial grid.** A half-filled grid colours half the country with nothing on the
  page to say why. A refused build keeps the previous file, which ages, and the page prints its age.

## 5b. The second provider (MET Norway), and its cost

Open-Meteo's free budget is per location per day, so the day it runs out every country page except
Egypt is a blank list. `source/src/lib/fallback.ts` asks MET Norway's `locationforecast/2.0/compact`
for the centres that came back empty (all of them if the first call failed outright).

- Terms read 26 Dec 2026 (`https://api.met.no/doc/TermsOfService`): identification is the browser's
  own `Origin` header (so a static page may call it directly), ≤20 req/s, coordinates to four decimals,
  caching required, attribution CC BY 4.0. All four are kept: 4 dp, six in flight, the page's existing
  15-minute cache, and `· MET Norway` on the reading line.
- CORS is `Access-Control-Allow-Origin: *`, verified by `curl -D-` on 26 Dec 2026.
- Cost measured: one request per centre, ~41 kB each. Eleven Australian regions = ~450 kB, which is
  the whole reason it is a fallback and not the first call.
- It is never blended silently: the line reads `قُرئ … · 11 من ميت نرويج` when part of the list came
  from it, and rows with no reading from either provider are not drawn at all (the line counts them).
- Verified by blocking the first provider in the browser: all 11 rows filled from MET Norway and the
  line named it; blocking both gave the error line and a names-only list with no dash column.

## 6. Schedule state

Set on 26 December 2026 by the long-lived agent. The old 180-minute chain died with its task at
19:11 EET; these two wakes replaced it, and both belong to the long-lived agent.

- **Frames, every 20 minutes**: `frames.mjs`. Free — two capability requests, no Open-Meteo quota, and
  a commit only when a frame moved. Keeps `مطر الآن` at roughly 45–65 minutes old and `سحب الآن` at
  roughly 25–45.
- **Readings, every 180 minutes**: `refresh.mjs` — governorates (27 calls) and the 0.25° grid
  (`--max-age-hours 6`, ~8,428 calls a day) plus the basins. This is the quota-shaped cadence from §5;
  do not shorten it.
- The page itself (`build → inline → publish`) is rebuilt only when `source/` changes, not on a timer.

Open-Meteo: the budget was exhausted at 10:10Z on 26 December and resets at 00:00:47Z on 27 December.
Every governorate or grid refresh before then is refused, which is expected: the page keeps its last
readings and prints their ages. The first grid rebuild after the reset should be the one that replaces
the 06:56Z grid of 26 December.

## 7. The two EUMETSAT findings (so nobody repeats them)

**a) Cloud is free and works; rain rate through the Data Store is not available to this user.**
`https://view.eumetsat.int/geoserver/wms` is a public GeoServer needing no account, sending
`Access-Control-Allow-Origin: *`, in EPSG:3857 and 4326. `mtg_fd:ir105_hrfi` gives a Meteosat FCI
infrared full-disk image in 10-minute steps, newest frame 25–45 minutes old, 256 px tiles of ~15 kB.
It is **cloud**, not rain: infrared brightness temperature. The page uses it as `سحب الآن`, screened
over the basemap (`mix-blend-mode: screen`), with the frame time and age in the legend.
The EUMETSAT **Data Store** needs an OAuth2 Consumer Key/Secret (`api.eumetsat.int/token`,
`grant_type=client_credentials`, Basic auth). The user could not produce one and asked for another
route; the portal sign-in with the stored item was rejected ("Your account is not recognised"), and a
vault request for a key stays unused. Do not chase it.

**b) EUMETView publishes a real rain-rate layer — corrected finding.**
An earlier note in this project said the public WMS has "no rain-rate layer of any kind". That was
wrong; a scan for `rain|precip|crr|convect|h60` over the 255-layer capability document finds:

- `msg_fes:h60b` — **H-SAF H60B, "precipitation rate at ground by blended SEVIRI IR / LEO MW"**,
  style `msg_h60b_h63`, **15-minute steps** (`PT15M`), time dimension runs to the newest frame,
  geographic box −77…77° (Egypt is inside), CRS EPSG:4326/CRS:84, and it also answers EPSG:3857
  requests (measured: HTTP 200, image/png, 7,196 bytes).
- `msg_h60b_h63` — the same product served as its own layer name.
- `msg_fes:rgb_convection`, `msg_iodc:rgb_convection` — convection RGB imagery, not a rate.

Measured 26 Dec 2026 10:14Z, newest frame `2026-12-26T09:30:00Z` → **~45 minutes behind**. A GetMap
over Egypt (bbox 21.75,24.5,32.25,36.5, 512×512) returned 606 non-transparent pixels of 262,144 and
82 distinct colours: transparent where dry, a colour ramp where wet. The underlying product is a
NetCDF field in **mm/h** (PUM `SAF/HSAF/PUM-H60B/H63` v1.3, `units = "mm/h"`).

**Built and live on 26 December 2026** (build `e023745`), as the third layer in the map switch:
`مطر الآن`, its own age line (`مطر الآن · إطار 26 ديسمبر 2026 · 09:30 UTC، قبل 54 دقائق`), the
service's own colour bar as the legend, and the credit `EUMETSAT / H-SAF` both in the Leaflet
attribution line and as a line in the legend. The frame time comes from `rain-now.json`, written by
`cloud-frame.mjs --layer msg_fes:h60b --style msg_h60b_h63` and refreshed by `frames.mjs`.

Measured on the live page (412 px Android viewport): 9 tiles requested, 9 loaded, ~1.6–4.8 kB each,
`mix-blend-mode: screen` over the darkened basemap, and the layer is only requested when it is chosen,
so a visitor who never taps it pays nothing. The service answers `cache-control: max-age=604800`, so
each frame's tiles are cached by the browser for a week — a frame's image never changes, its URL
carries its own time.

**Why it carries no number, still.** Three checks, all negative:
- `GetStyles` (WMS 1.1.1) answers, but the style is a bare `RasterSymbolizer` with
  `<sld:ContrastEnhancement/>` and no `ColorMap`: the service does not publish its class boundaries.
- The `GetLegendGraphic` image is a 640×80 bar of 12 discrete colours with tick marks and **no numbers**.
- The colours it does show are `#FFFFCC #E3F4C0 #C6E8B3 #A2DAB7 #7ECCBA #60C2BF #41B7C4 #2FA4C2
  #1D91BF #2078B4 #225EA8 #0C2C85`, which is what the legend bar in the page paints. Those are the
  class *colours*, not the class *edges*.

So a tapped point on this layer shows nothing numeric, by decision: an invented millimetre figure is
worse than none. If a rate is ever wanted, the class edges have to come from the published H-SAF PUM or
from a stable server-side read of the NetCDF, and the page must say which.

**It moves.** Two frames an hour apart over Egypt (`09:30Z` and `08:30Z`) differ in 8,952 of 262,144
pixels, and their bytes differ — this is live data, not a cached still.

**c) NASA GIBS.** `https://gibs.earthdata.nasa.gov/wmts/epsg3857/best/…` needs no authentication. The
IMERG layers are `IMERG_Precipitation_Rate` and `IMERG_Precipitation_Rate_30min`, both on tile matrix
`GoogleMapsCompatible_Level6` (zoom ≤ 6, so the 0.1° / ~11 km field is upsampled on screen). These are
the layers the site already uses; the palette is public
(`https://worldview.earthdata.nasa.gov/config/palettes/GPM_Precipitation_Rate.json`, 110 steps, first
0.1 mm/h), which is how the dot panel reads a rate back out of the tile. **Lag 7–8 hours** — that is
the reason the page has an honest heading and a separate model strip. GIBS adds nothing new over what
is already live.

**Licence.** EUMETSAT's Data Policy (amended 25 Nov 2025), Article 5: "Access to Core Data and Products
is granted to all users world-wide on a Free and Unrestricted basis under a CC-BY-4.0 licence"; SAF
products have their own Article 20. Attribution to EUMETSAT (and to H-SAF for H60B) is required.
Meteosat imagery used today is Core. **H60B's own classification is unconfirmed** — as a SAF product it
falls under Article 20, not Article 5 — so the page names no licence for it, and nobody should write
that it is CC-BY-4.0 until a primary EUMETSAT or H-SAF source says so. NASA GIBS
imagery is free to use with credit to NASA EOSDIS/GIBS.

## 8. Rules the page follows (learned from him, do not break them)

1. No explanatory text on the page — one or two words per label; explanation lives on the method page.
2. Every number carries its own time and age. A heading that implies "now" over a seven-hour-old frame
   is a lie, not a lag.
3. Anything he cannot see the point of is removed entirely, not softened (a five-basin table and an
   elevation profile were deleted).
4. Names and labels sit on the thing they name; hiding beats nudging (moving a label drifted it
   geographically).
5. No partial or empty data file is ever published; the previous file stays and ages.
6. He judges the site on whether its numbers agree with its own picture — a 20% chance printed as
   0.0 mm is the kind of contradiction he calls out.
7. Design language, wording style and layout are not to be changed beyond the task in hand.
8. The sun and the moon are drawn, not implied: a white-hot core with a warm corona and soft rays,
   and a cool moon with craters, a tight halo and a shadowed limb. Both are always placed; the one
   that is not showing waits just below the band, so a sunrise or sunset during a visit is a real
   handover (the sun goes down past the edge while the moon comes up) over 1.4 s of opacity and
   2.2 s of travel. Nothing animates on first paint: the bodies mount at their own values, and a
   change of country snaps (`[data-skysnap]` turns the transition off for one frame).
9. The sun or the moon sits in open sky, never behind text: the band between the hero's rule and the
   section heading on Egypt, and between the header rule and the country title on a country page
   (`.monitor.abroad` keeps that strip open for it).

## 9. Pitfalls measured here

- Playwright is `playwright-core` plus `/usr/bin/google-chrome` (`chromium.launch({executablePath:
  '/usr/bin/google-chrome', args: ['--no-sandbox']})`); `waitUntil: 'networkidle'` never settles on
  this page, use `domcontentloaded` plus explicit waits.
- The sandbox restarts between runs: background processes and shell state do not survive, and a token
  file from an earlier run may be gone.
- `npm run build` and `inline.mjs` must both run before `publish.mjs`, and the commit must exist first
  or the build marker repeats.
- Open-Meteo 429s are the normal failure mode; the code keeps the old file and says so. Do not narrow
  the grid to make a run pass.

## 10. Open decisions for the user (nothing chosen)

- The grid fits four builds a day at 0.25°. Options if more freshness is wanted: coarsen to 0.5°
  (550 points, eight builds a day, half the resolution), or a paid Open-Meteo plan (which also settles
  the non-commercial licence question). He chose neither on 26 December: keep the fine grid and the
  six-hour rebuild.
- ~~Whether the H60B rain-rate layer goes on the page~~ — done on 26 December 2026, as `مطر الآن`,
  with its age, its colours and the EUMETSAT / H-SAF credit, and no numbers.
- Which layer the map opens on. It still opens on `مطر مرصود` (the 7–8 h IMERG estimate, the one with
  the dots and the play button), because that is the existing design and the newest layer costs tiles
  the visitor would pay for on a 0.5 kB/s connection. Whether the newest observed rain should be the
  default is the user's call, not the agent's.
- H-SAF H60B's data-policy classification: EUMETSAT's Data Policy (25 Nov 2025) gives SAF products
  their own Article 20, and H60B is a SAF product. **Its classification is not confirmed, so do not
  describe H60B as CC-BY-4.0 anywhere — not on the page, not in a comment, not in this file.** The page
  credits `EUMETSAT / H-SAF`, which is correct and sufficient for now. Settle it from a primary
  EUMETSAT or H-SAF source before the site is described as launched.
