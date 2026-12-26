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
That gives **577 settlements: 19 cities, 43 towns, 469 villages, 46 hamlets.** Below 50 km² a wadi
produces a flood that a single pixel of the model cannot see, so a warning would be noise; above
3,000 km² it stops being a wadi and becomes a river valley, where the mechanism is different and the
Nile dominates.

The largest catchments that carry a settlement are recognisable places, which is the check that the
arithmetic is sane: العين السخنة (Ain Sokhna, 2,926 km²), أبو منقار (2,442), منديشة and الباويطي in
Bahariya (2,388), موط in Dakhla (2,299), الكوامل قبلي near Sohag (2,543).

## 4. What the page does with 577

Warning is computed for all of them. Listing all of them is useless, so:

- the page lists the **top 20 by upstream area** that carry a name and are a city or town — the ones a
  person would recognise;
- **anything currently in warning appears regardless of rank**, so a village whose wadi is raining
  right now is never hidden behind a popularity list;
- one line underneath: **watched but not listed: N** — the honest count of the rest.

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
