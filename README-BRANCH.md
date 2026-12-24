# build/24-dec-hold — what the build agent held outside the published branch

Nothing here is served. `main` is the GitHub Pages source; this branch is a shelf, not a deploy.

- `hold/weather.yml` — the two-job workflow, kept here because a `.github/workflows/` path cannot even be written to a branch without the Workflows permission (hourly MET reading; the 0.25° field and the
  five basins every six hours). It could not be committed to `main`: a fine-grained token needs the
  **Workflows: Read and write** permission for any path under `.github/workflows/`, and the deploy
  token carries Contents only (tree call with that path returns 403; the same call with a plain path
  returns 201). To land it: grant that permission and copy this file to `.github/workflows/weather.yml`
  on `main`, or paste it in the web editor. Its scripts (`source/scripts/met.mjs`, `grid.mjs`,
  `wadis.mjs`) are already on `main`.
- `tools/pt/` — the browser harness used to test the built page: `suite.mjs` (both widths, dry state,
  a governorate with no data, a stale grid, a cached grid, nothing-available), `verify-live.mjs`
  (checks the served marker, the data files and the rendered page), `fixtures.mjs`, `fixtures2.mjs`,
  `shot1.mjs`, `filt.mjs`, `probe.mjs`. Run with `node` from a directory that has `puppeteer-core`
  installed; Chrome is at `/usr/bin/google-chrome`.
- `shots/` — the screenshots those runs produced, including the live site after the publish.
- `PUSH-SEOUL.md` — the push recipe and the state at the time of the publish.
