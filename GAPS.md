# What 100/100 means for this site

Written 26 December 2026. Every date here is work I can start now unless it says a decision is
needed first. Dates are honest, not optimistic: where something is uncertain the entry says so.

The measure is not "the page looks finished". It is: a visitor in any country opens the site on a
cheap phone on a slow line, sees rain with its own age on every layer, sees numbers that come from
something real, is told plainly when a source has stopped answering, and nothing the site shows can
be mistaken for a claim it cannot support.

## Live and proved

| Item | State | What is left | Date |
|---|---|---|---|
| Rain now, satellite (`مطر الآن`, H-SAF H60B) | live, ~45–60 min behind | millimetre values on a tapped dot (see below) | blocked |
| Cloud now (`سحب الآن`) | live, ~25–45 min behind | — | done |
| Rain observed (NASA GIBS IMERG) | live, 7–8 h behind | — | done |
| Model for Egypt, 0.25° grid + accuracy line | live, 4 builds/day | the accuracy line rests on 378 site-days; grow it | 1 week |
| Egypt by governorate (27 polygons, names, readings) | live | — | done |
| 479 named basins, toggleable | live | load the geometry only when the toggle is on | 27 Dec |
| An age line on every layer | live | — | done |
| Layout sweep: 233 countries × 12 keys × 5 passes | live in the publish path | — | done |
| Publish gate with no bypass | live | — | done |
| Second provider for province readings (MET Norway) | live, used only when the first refuses | — | done |

## Not live yet

| Item | State | What is left | Honest date |
|---|---|---|---|
| All 233 countries live | 70 live, 163 built and waiting | 5 more pushes at 40 per three hours | 27 December, morning |
| Model for countries other than Egypt | not built | a grid design that fits the free budget (shared regional grids rather than one grid per country), then the build; **his decision on the budget comes first** | 3 weeks after the decision |
| A cheaper, finer grid | a decision, not work | paid plan vs coarser grid; the arithmetic is in HANDOVER §5 | 2 days after the decision |
| Water arriving at cities (item four) | not built | city arrival list, travel time from the basin path we already sample, and an honest label for what the ±40% means | 2 weeks, plus his city list |
| Flood risk and warning | partly sampled (percentiles, records) | a risk index per basin, a warning threshold, and a decision on what "warning" means when we cannot verify an event | 3 weeks after that decision |
| Millimetre values on the satellite rain layer | checked 29 December, and it stays a picture | the ramp is not published anywhere we can reach. Checked that day: the PUM (SAF/HSAF/PUM-H60B/H63 v1.3, 1 Nov 2024) documents the data — `rr` in mm/h with `scale_factor = 0.1` — and has no colour table at all; `GetStyles` for `msg_fes:h60b` returns a bare RasterSymbolizer with ContrastEnhancement and zero ColorMapEntries; `GetFeatureInfo` on the layer answers with RED_BAND/GREEN_BAND/BLUE_BAND, the rendered colour and not the value; and the NetCDF behind it sits on an H-SAF FTP that needs an account, which we do not ask for. So the layer keeps its frame time and its credit and carries no number on a tapped dot | closed: no number, and that is the honest outcome |
| A second source for the model grid | none (province readings have MET Norway) | MET Norway has no grid API; this needs a different provider or our own tiling of it | 1 week |
| A second source for the satellite frames | none | if EUMETSAT refuses, the layer ages and says so. A second frame source is a real project, not a fallback | 1 week |
| Security and tamper review | this audit, `SECURITY-AUDIT.md` | the parts GitHub Pages makes impossible (CSP, headers) cannot be fixed there | done, with limits stated |
| Uptime monitoring | none | a check that the page and its data files answer, once an hour | half a day |
| Arabic names across 233 countries | audited 29 December against the CLDR Arabic locale: 233/233 have an Arabic name, 195 match CLDR exactly, and all 38 variants are recognised Arabic forms rather than transliterations. No data changed. See `source/docs/arabic-names-audit.md` | — | done |
| The source tarball in the branch | regenerated 29 December from the current tree (1.1 MB, 104 entries: src, scripts, data, docs, package files; `public/` and `node_modules` excluded because they are already in the branch) | — | done |

## Corrections to the list I was given

- "233 countries with provinces and Arabic names" is two facts, not one: all 233 are built, 70 are
  live. Saying "233 countries" as a finished item would be wrong today.
- "the cheaper finer grid" is not work, it is his decision. It belongs beside the model for other
  countries, because the same budget pays for both.
- "a second source for the model if the provider fails" is already half true: province readings fall
  back to MET Norway. Only the grid has no second source.
- "a full security and tamper review" cannot be completed to the standard that phrase suggests on
  GitHub Pages: several protections are impossible there. The audit says which, rather than implying
  they are done.

## What I would add that was not on the list

- A second source for the satellite frames (the rain layer is one provider deep).
- An hourly uptime check of the page and its data files.
- The Arabic name audit above.
- A decision record for the two open money/quality decisions, so a later run does not re-litigate
  them from memory.

## The number

Counting only what a visitor can see and trust today, and weighting the eight layers, the gates and
the two open money decisions equally: **about 62 of 100**. The visible product is close to finished;
what is missing is breadth (the other 163 countries), the model outside Egypt, and the two items he
has asked for that do not exist yet (water arriving, flood risk). None of those is a week of polish;
they are three to four weeks of real work, two of which need his decisions first.
