# Security and tamper review

26 December 2026. This is an audit of the published site, not a description of intentions. Every
claim below was checked against the bytes that are actually served.

What the site is: one static HTML file (1,006,880 B, the whole bundle inlined) plus JSON readings and
JSON geometry, served by GitHub Pages. No accounts, no database, no forms, no visitor input, no
cookies, no analytics, no third-party JavaScript, no server-side code of any kind. The only thing it
stores in the browser is a few readings in `localStorage`, keyed per country, with a fifteen-minute
expiry.

## 1. Secrets

Checked the served page and six data files (`rain-now.json`, `cloud.json`, `weather.json`, `sky.json`,
`hindcast.json`, `forecast-grid.json`) for token-shaped strings: `ghp_…`, `github_pat_…`, `Bearer …`,
`AIza…` (Google API keys), `sk-…` (Stripe-style), and `password`/`api_key` assignments. **None.**

The source tarball published in the branch (`seoul-midex-source.tar.gz`) was downloaded and scanned
the same way: **none**.

The deploy token exists in exactly two places: the vault file on the machine that publishes, and the
environment of the publish process. It is never written into the repository, never into the page, and
never into a build artefact. The site has no server, so there is no key for a visitor to find and
nothing for a visitor to authenticate to.

The fonts are self-hosted (`public/fonts`, ten `.woff2` files, IBM Plex). No Google Fonts, so no
request to a third party just to render text.

## 2. Every third-party request the page makes

All of them are plain `GET`s to public endpoints. None carries a cookie (they are cross-origin and the
page sets no credentials), none carries a visitor identifier, none carries anything the visitor typed,
because nothing is ever typed.

| Host | What it is for | What it is sent | What it could infer |
|---|---|---|---|
| `gibs.earthdata.nasa.gov` | NASA GIBS IMERG rain tiles | tile z/x/y | the area being viewed, plus IP and user agent |
| `view.eumetsat.int` | EUMETView WMS: cloud (`mtg_fd:ir105_hrfi`) and rain rate (`msg_fes:h60b`) | tile z/x/y and the frame time | the area being viewed and which frame |
| `server.arcgisonline.com` | Esri World Imagery basemap | tile z/x/y | the area being viewed |
| `api.open-meteo.com` | province readings and the sky | the coordinates of the country's province centres, to four decimals | **which country the visitor is looking at**, and therefore roughly where the visitor is |
| `api.met.no` | the same readings when Open-Meteo refuses | the same coordinates | the same |

The coordinates disclosure is the one privacy fact worth stating plainly: opening a country page
tells two weather providers which country that is. There is no way to fetch a country's weather
without saying which country it is. The mitigation available is architectural, not cosmetic: publish
the readings from the refresh job (which already happens for `weather.json` and `sky.json`) instead of
asking the visitor's browser to fetch them, so the visitor's IP never reaches the provider. That is
not done yet for the per-country lists, and it is the one change I would recommend from this audit.

Citation links to CNN, Al Jazeera, Copernicus NHESS, Ahram and NASA Worldview appear on the method
pages as sources. They are `<a href>`s: nothing is requested unless the reader clicks one.

## 3. What a visitor could tamper with, and what it would change

Everything the page displays comes from files served from the same origin. A visitor can tamper with
their own copy of anything (devtools, a proxy, a userscript) and see whatever they like; that affects
only them and is true of every website.

The real question is what someone who can change the *served* files could do. That means the token
holder, or GitHub. Nothing downstream checks integrity: there is no signature, no hash manifest, no
pinning. A changed `weather.json` would change the numbers and the age line a visitor sees, and the
site would present them as a real reading. The commit history on the branch is the only audit trail,
and it is public.

What is *not* at risk: there is no visitor data to steal, no session to hijack, no privileged action
to take. The worst outcome of a tampered reading is a wrong number attributed to a real source, which
is exactly why the age line and the source line are printed next to every figure.

A hash manifest would not fix this on its own: a manifest served from the same origin can be changed
by the same hand. It would only help if it were fetched from somewhere else, and it is not.

## 4. What GitHub Pages can and cannot do

Checked against the served response headers (`curl -I` on the live page, 26 Dec 2026):

Present: `strict-transport-security: max-age=31556952` (HSTS, one year), `cache-control: max-age=600`,
`access-control-allow-origin: *`, `etag`, HTTP/2, `server: GitHub.com`.

Absent, and **not settable on GitHub Pages**: `Content-Security-Policy`, `X-Frame-Options`,
`X-Content-Type-Options`, `Referrer-Policy`, `Permissions-Policy`, and any custom header at all. There
is no server-side redirect, no rate limiting, no geo restriction, no cookie control, and no way to
serve a file with different headers.

So: this site cannot have a CSP, cannot refuse to be framed, and cannot stop a browser from sniffing a
content type. Saying otherwise would be false. What replaces those protections is the shape of the
site itself: there is no script from a third party, no form, no user input, no session, and therefore
no injection point that a CSP would be defending. A tampered page is a different page, not an
exploited one.

If a CSP is ever required, the site has to move to a host that lets headers be set. That is a real
migration, not a configuration change.

## 5. Providers: terms, limits, and what happens when one refuses

| Provider | Terms and limits (read, not assumed) | When it refuses |
|---|---|---|
| Open-Meteo (free) | 10,000 calls a day counted per location; the arithmetic for this site is in HANDOVER §5 (Egypt's grid is 84% of the budget) | the old file stays and ages; province lists fall back to MET Norway |
| MET Norway `locationforecast/2.0` | identified by the browser's `Origin`; ≤20 req/s; coordinates to four decimals; caching required; CC BY 4.0 attribution | the list says the reading is unavailable and shows no stale numbers |
| EUMETSAT EUMETView (public WMS) | no key, no SLA, best-effort; attribution required | the last good frame stays and its age line speaks |
| NASA GIBS | public, attribution required | same |
| Esri World Imagery | public tiles, attribution required; not for bulk use | the basemap tiles go missing; overlays still draw |

Nothing in the page retries in a loop, and nothing pretends a refusal is data.

## 6. The dependency surface

One bundle: 721,577 B of JavaScript and 44,099 B of CSS, inlined with the fonts and the Egypt geometry
into a 1,006,880 B page. Runtime libraries: React 18.3.1, React DOM 18.3.1, Leaflet 1.9.4 (plus its
CSS). That is all of it. No analytics, no tag manager, no error reporter, no A/B framework, no
third-party script of any kind.

Build-time only, never shipped: Vite 5.4.21, TypeScript 5.9.3, and Playwright Core 1.49.1, which
exists only so the publish path can run the layout sweep in a real browser. The sweep uses a throwaway
Chrome profile under `/tmp`, never the user's browser profile.

## 7. Findings

1. **Coordinates go to two weather providers on every country page** (low severity, privacy). The fix
   is to publish per-country readings from the refresh job instead of fetching them in the browser.
   Recommended, not yet done.
2. **No integrity check on served readings** (low severity, inherent to a static site with a single
   origin). Mitigated only by the public commit history. Stated here so nobody believes otherwise.
3. **No CSP and no framing protection, and none possible on Pages** (informational, unfixable in
   place). Would need a different host.
4. Nothing found in: secrets in served bytes, secrets in the source tarball, third-party script,
   tracking, cookies, user input handling, server-side code. There is none of any of those.

The audit found nothing that needs fixing before the queue continues. Item 1 is the one change worth
making on its own merit.
