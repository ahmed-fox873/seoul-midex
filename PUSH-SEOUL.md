# Seoul: state after the 24 December evening round (not pushed)

Working copy: `/workspace/seoul-src`, commit `36dc2f3` (the page carries that marker). Stage:
`/workspace/stage`. Nothing is pushed: this sandbox has no GitHub token, so the push needs one
supplied by the owner. The live site still serves the 23 December build on 379 basins.

## Push (three commands)

```bash
cd /workspace/seoul-src/source
node scripts/inline.mjs                     # re-stamp the build marker with the current commit
cp dist-inline/index.html ../index.html
GITHUB_TOKEN=<token> node scripts/publish.mjs
GITHUB_TOKEN=<token> node scripts/push-source.mjs --dir /workspace/stage \
  --message "479 basins, the grid and basin series files, basemap without provider labels"
```

Dry runs pass: publish -> 32 files, 3,288 kB (page 728 kB, facts 52 kB, 20 outline shards 2.3 MB,
10 woff2); source -> see the stage count printed by `push-source.mjs --dry-run`.

Re-stage after any source edit:

```bash
rm -rf /workspace/stage && mkdir -p /workspace/stage/source
cd /workspace/seoul-src/source && cp -r README.md package.json package-lock.json tsconfig.json \
  vite.config.ts index.html docs scripts src public /workspace/stage/source/
cp /workspace/seoul-src/HANDOVER.md /workspace/stage/HANDOVER.md
cp -r /workspace/seoul-src/.github /workspace/stage/.github
```

## What changed this round

| Area | State |
| --- | --- |
| Basemap | Esri World_Imagery (no text on the tiles), darkened `grayscale(1) brightness(.42) contrast(1.2)`, plus five labels drawn by us: البحر المتوسط، فلسطين، مصر، سيناء، البحر الأحمر. Checked by eye at 1366 and 390 |
| Provider limits | 429/5xx retried three times with backoff and Retry-After; last good reading kept in localStorage and returned marked stale with its age |
| Stale labelling | amber line under the legend when the grid is old or cached; «قراءة محفوظة» on the governorate line; no number at all when nothing answered |
| Grid | `scripts/grid.mjs` produced the real 0.25° field: 43x49 = 2,107 cells, six requests of 400, 113 s, two 429s absorbed |
| Basin series | `scripts/wadis.mjs` ports the page's sampler and writes `wadis.json`; the table no longer costs 150 live points per visitor |
| Workflow | MET reading hourly; grid and basin series every 6 hours (the models rerun 00/06/12/18 UTC, and hourly trips the provider's hourly cap) |
| Footer credit | now names both Open-Meteo and MET Norway, because the published reading comes from MET |

## Tested on the built page

Both widths, the dry state, a governorate with no data, a stale grid, a cached grid, and the page
with nothing available at all: 1366 map 720x430, 390 map 348x340, no sideways scroll at either.
Screenshots in the task report (`fresh-1366`, `fresh-390`, `dry-1366`, `dry-390`, `partial-1366`,
`stale-1366`, `down-1366`, `cached-1366`, `maponly-1366`, `maponly-390`).

## Open

1. **No token in this sandbox.** The push is authorised by main but cannot be executed here.
2. **The `weather` workflow has never run.** GitHub lists 17 runs and all of them are
   `pages build and deployment`; the hourly cron has not produced a single run since the workflow
   was added at 13:46 UTC. Until it runs once, every visitor falls back to the live provider — the
   state that 429s. Check Settings -> Actions, then run it once by hand.
3. **`wadis.json` has not been produced yet**: the hourly provider cap was spent by the grid test.
   The script is a line-for-line port of the page's sampler; its first output is still to be seen.
4. **The IMERG observed layer** still waits on the owner's Earthdata account (10:00 Cairo).
5. The 65 Sinai basins and the 35 transboundary ones have no measured flow path, so their pages show
   no arrival time.
