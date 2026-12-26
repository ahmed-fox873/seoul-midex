# Sayl (seoul-midex) — handover for the long-lived agent

Written 26 December 2026 by the task agent "sayl self refresh" (agent-01MAQ2ZR3XZ36480JW8B88QZWY),
whose task expires 19:11 EET that day. Everything below was measured on that machine, not assumed.
A copy of this file is committed at the repository root as `HANDOVER.md`.

## 1. The site

- Repository: `ahmed-fox873/seoul-midex`, branch `main`, GitHub Pages.
- Live: https://ahmed-fox873.github.io/seoul-midex/
- Source lives under `source/` (React + TypeScript + Vite). The repository root holds the published
  `index.html` (one self-contained file, ~933–955 kB), `fonts/`, and the JSON readings the page fetches.
- The page is Arabic-first with an English toggle. It shows: observed rainfall frames, a 0.25° model
  grid, basins, governorates, a sky layer, an accuracy line, and a two-word switch between the rain
  estimate and the Meteosat cloud image.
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
| **Rain rate, observed, minutes old** | **not built** | see §7 |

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

## 4. Scripts (all under `source/scripts/`)

| Script | What it does | Cost / notes |
|---|---|---|
| `snapshot-govs.mjs` | governorate reading → `public/weather.json` | 27 Open-Meteo calls |
| `cloud-frame.mjs` | newest Meteosat frame → `public/cloud.json` | 1 HTTP request, no account |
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

## 6. Schedule state at handover

- A recurring refresh every 180 minutes (`wakeschedule-01MARDBDWB17WZZKCSXXJ1FVZ0`) ran
  `snapshot-govs → cloud-frame → grid --max-age-hours 6 → hindcast → build → inline → publish`, then
  verified marker and ages on the served URL. **It dies with this task at 19:11 EET on 26 December.**
- The 02:10 EET probe-and-rebuild wake was deleted on instruction, because it would have died with the
  task anyway. The grid is therefore still the 06:56Z build of 26 December until someone rebuilds it
  after the quota resets at 00:00:47Z (02:00 EET) on 27 December.
- Consequence to keep in mind: every refresh between 10:10Z on 26 Dec and 00:00Z on 27 Dec is refused.
  The page keeps its last readings and prints their ages; that is the intended behaviour, not a fault.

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
**Limitation that decides how it may be used:** EUMETView's legend graphic carries no numbers and the
style is undocumented, so the tile gives a rate *class*, not a trustworthy mm/h figure. It can be shown
as "rain now, 45 minutes old" honestly; it cannot yet put a number on a tapped dot. Recovering the
class boundaries needs the SLD/style from the service, which is not exposed publicly.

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
Confirm H60B's classification before a public launch; Meteosat imagery used today is Core. NASA GIBS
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
- Whether the H60B rain-rate layer goes on the page as a labelled "rain now" image (45 minutes old,
  no numbers) is not decided.
