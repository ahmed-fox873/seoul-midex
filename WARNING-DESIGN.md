# The wadi warning: cities derived from data

26 December 2026. He will not name cities, so the list is computed. This records the design, the
numbers it produced on the first real run, and what is still open.

## 1. Settlements

Source: HOT's OSM populated-places export per country, published on HDX, keyed by ISO3
(`hotosm_<iso3>_populated_places`). It is a dated snapshot, so the date matters and is recorded with
it. Egypt, 2 December 2026: 16,584 features, of which 133 `city`, 234 `town`, 1,774 `village`,
281 `hamlet`, 6,883 `neighbourhood` and 7,119 with no `place` tag at all. Only `city`, `town`,
`village` and `hamlet` are candidates; a neighbourhood is part of a city and would multiply the list.

Coverage checked on ten countries (EGY, AUS, BRA, FRA, IND, NGA, JPN, USA, SAU, MAR): all present,
dated between 8 October and 3 December 2026. The source is per country and current, so the machinery
is not Egypt-only.

## 2. The graph, and why the level is the whole question

HydroBASINS carries `NEXT_DOWN` for every polygon, so upstream sets are a reverse walk and nothing is
guessed from distance. But the level decides whether the answer means anything, and the first run
proved it:

- **Level 6 is unusable for this.** All of Egypt's Delta and valley falls into a single polygon with
  3,057,773 km² upstream and 363 basins above it. A warning keyed to that basin would fire for every
  Delta village whenever it rains in the Ethiopian highlands. That is not a wadi warning; it is the
  Nile.
- **Level 7 separates the local catchment.** 12,345 level-7 basins in the Africa set; 126 of them hold
  Egyptian settlements. The level-7 polygon is the unit from here.

My own closure sum (walk the graph, add `SUB_AREA`) agrees with HydroBASINS' published `UP_AREA`
within 2% for 9,380 of 15,593 settlements at level 6; the disagreements are the basins whose upstream
crosses a continental set boundary. At level 7 the published `UP_AREA` is used directly and the walk is
kept as the check.

## 3. On a wadi, from the distribution

Upstream area at the Egyptian settlements that fall in a level-7 basin (15,593 of them), in km²:
median 5,281; p75 21,372; p90 2,845,150; p99 2,902,351; max 2,916,808. The tail is the Nile.

| Upstream area | Settlements |
|---|---|
| under 50 km² | 18 |
| 50–200 | 212 |
| 200–1,000 | 812 |
| 1,000–3,000 | 1,476 |
| 3,000–10,000 | 3,047 |
| 10,000–50,000 | 4,325 |
| over 50,000 | 5,703 |

Proposed band: **50 to 3,000 km² upstream, and the settlement is a city, town, village or hamlet.**
That gives 577 settlements on area alone: 19 cities, 43 towns, 469 villages, 46 hamlets — and then the
relief condition below cuts it to the number that means something. Below 50 km² a wadi
produces a flood that a single pixel of the model cannot see, so a warning would be noise; above
3,000 km² it stops being a wadi and becomes a river valley, where the mechanism is different and the
Nile dominates.

That band on its own is still wrong, and the graph says why: HydroBASINS models a flat delta as
terminal polygons, so Alexandria's level-7 basin (904 km²) and Mansoura's (2,204) have nothing
upstream at all, while the Nile's whole chain reaches Cairo — 1,247 basins and 3,045,520 km² above it.
Part of the 577 is therefore Delta and valley ground that happens to be small: Kafr el-Zayat and
Basioun and their villages sit in the band with ~2,862 km² "upstream" and are not wadi mouths.

So a second condition, and it is relief, not area: a wadi has slope, a Delta patch does not. Relief
across each catchment (highest minus lowest sampled point) over the 479 sampled basins: median 141 m,
p75 282 m, max 1,860 m. With **relief of at least 100 m** as well:

- **71 settlements qualify** — 1 city, 8 towns, 57 villages, 5 hamlets.
- At 50 m: 82. At 150 m: 23. At 200 m: 13.

The list at that threshold is unmistakably right, and it includes the city that actually flooded:
رأس غارب (Ras Gharib, 820 m relief, 1,479 km²), العين السخنة (Ain Sokhna, 882 m), موط in Dakhla
(177 m), قارة أم الصغير (284 m), قور حمرا (184 m).

### The relief distribution, the same way

Relief across each sampled catchment (highest minus lowest sampled point of the basin polygon, not of
the settlement's own cell — a village at the mouth of a steep wadi stands on flat ground and would
pass a cell test that means nothing):

| Relief over the catchment | Sampled basins |
|---|---|
| under 50 m | 98 |
| 50–100 m | 85 |
| 100–200 m | 113 |
| 200–400 m | 115 |
| over 400 m | 68 |
| median 141 m, p75 282 m, max 1,860 m | |

Settlements surviving both conditions, by relief floor:

| Relief floor | Settlements | Kinds |
|---|---|---|
| 50 m | 82 | 1 city, 11 towns, 65 villages, 5 hamlets |
| **100 m** | **71** | **1 city, 8 towns, 57 villages, 5 hamlets** |
| 150 m | 23 | 1 city, 3 towns, 17 villages, 2 hamlets |
| 200 m | 13 | 1 city, 2 towns, 8 villages, 2 hamlets |

100 m is the floor taken: it is below the median catchment relief, it keeps the city that actually
flooded, and it drops the Delta and valley polygons that are flat by nature.

## 3b. The scope, stated because it is narrower than it sounds

**The Delta is not covered.** HydroBASINS models a flat delta as terminal polygons: Alexandria's
level-7 basin has 904 km² and nothing upstream, Mansoura's 2,204 and nothing upstream. So this
machinery has no upstream set to warn from in the Delta, and the Delta is where most Egyptians live
and where the flooding that makes the news happens. The page must never imply a Delta city is being
watched. A Delta treatment is a separate piece of work — pluvial and drainage flooding inside a flat
city, driven by rainfall intensity and drainage capacity, not by an upstream catchment — and it is
named here as such rather than smuggled into this one.

**Cairo is explicitly outside.** Cairo's level-7 basin has 1,247 basins and 3,045,520 km² above it:
that is the whole Nile, not a wadi, and a warning at that scale means nothing. Cairo is excluded by
rule, not by accident.

What the warning covers, in one sentence: **wadi towns with a real catchment and real relief.** That
is narrower than "every city on a wadi", and it is the version the data supports.

## 4. What the page does with 71

Warning is computed for all of them. Listing all of them is useless, so:

- the page lists the **top 20 by upstream area** that carry a name and are a city or town — the ones a
  person would recognise;
- **anything currently in warning appears regardless of rank**, so a village whose wadi is raining
  right now is never hidden behind a popularity list;
- one line underneath: **watched but not listed: N** — the honest count of the rest.

What the page says about the places outside, in the fewest words that are still true:

- the block is headed «الوديان · 71 مكانًا مراقبًا» (wadis · 71 places watched), so its scope is in its
  own title and nobody reads it as a national flood warning;
- Cairo carries one line where a city list would put it: «القاهرة على النيل، لا على وادٍ» (Cairo is on
  the Nile, not on a wadi), and no warning badge;
- the Delta is named once on the method page, in one sentence: this warning does not cover it, and why;
- a place that is not watched is never shown as dry. It is absent, and the count line says how many
  are absent.

Population is used only where the settlement record carries it. In the Egyptian file most records do
not, so those are ranked by upstream area alone and population is printed as unknown. Nothing is
invented to fill the column.

## 5. Limits, stated now

- 991 settlements inside Egypt's bounding box fall in no basin polygon (coast, islands, gaps between
  polygons). They are not watched, and the page must not imply they are.
- A level-7 catchment is a drainage unit, not a flood model. The warning says "heavy rain in the
  catchment above this place", which is what the data supports.
- The rain threshold is still open and is the next piece: it has to come from the hindcast, where the
  current threshold scores POD 26% and false alarm 52.8%. A warning at that threshold would miss three
  floods in four and cry wolf on half its warnings.
- Settlement snapshots have a date. Refreshing them is a scheduled job, not a manual step, and the
  date must be shown wherever the list is used.
- For a country outside Africa the level-7 set is a different continental download (all eight sets
  exist: af, ar, as, au, eu, gr, na, sa). Downloaded once on the build machine, never shipped to the
  page.

## 6. The rain threshold, measured

27 December 2026, 30 days (27 November – 26 December), 27 governorate points, 810 location-days.
Forecast: the one issued 24 h earlier (previous-runs, `precipitation_previous_day1`). Observed: ERA5
hourly precipitation, rolled into daily totals. Script: `source/scripts/threshold-sweep.mjs`.

Observed daily totals over Egypt in that period: median 0.00 mm, p90 0.50, p95 1.40, p99 4.90, max
17.1. Rain on 18.9% of location-days. Forecast daily totals reach 7.9 mm at most: **the forecast never
predicts 10 mm at these points**, so a warning threshold above about 5 mm would never fire at all.

| Threshold | Events | Warnings | POD | FAR | CSI | HSS |
|---|---|---|---|---|---|---|
| 0.1 mm | 153 | 72 | 39% | 18% | 36% | 0.46 |
| 0.5 mm | 82 | 30 | 33% | 10% | 32% | 0.45 |
| 1 mm | 49 | 18 | 33% | 11% | 31% | 0.46 |
| 2 mm | 24 | 13 | 38% | 31% | 32% | 0.48 |
| 3 mm | 18 | 8 | 33% | 25% | 30% | 0.45 |
| 5 mm | 9 | 5 | 44% | 20% | 40% | 0.57 |
| 10 mm | 3 | 0 | 0% | – | 0% | 0.00 |

Two things this settles.

**The published score was a small-sample accident.** The site prints POD 26% and false alarm 52.8%
from a 14-day window (378 location-days). Over 30 days the same forecast at the same 0.1 mm threshold
scores POD 39% and FAR 18%. The page must not keep quoting the unlucky fortnight as if it were the
forecast's character; the honest thing is to print the window it was measured over and refresh it.

**Where a warning can sit.** The skill is flat between 0.1 and 3 mm and best at 5 mm (POD 44%, FAR
20%, HSS 0.57), but 5 mm rests on 9 events, which is not enough evidence to hang a warning on. The
defensible choice is **2 mm over the catchment, stated with its numbers**: 24 events, 13 warnings, POD
38%, FAR 31%, and a forecast tail that can still reach it. Above that the forecast's own ceiling makes
the warning mute, and below it the warning fires on a drizzle.

So the page prints, next to any warning: the threshold (2 mm), the window it was scored over, POD, FAR
and the age of the reading. A warning that hides its own error rates is a claim, not a warning.
