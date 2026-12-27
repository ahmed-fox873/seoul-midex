# What the grid's sampling costs

27 December 2026, 00:18Z. Model grid 43 × 49 at 0.25°, model time 2026-12-27T00:00Z, 2,107 cells,
179 above 0.5 mm, highest 6.70 mm.

The question: the page colours a basin from the grid value at the basin's centre, but a basin is a
polygon and the grid is a rectangle. What does that choice cost?

Method: for each of the 479 basins, the bilinear grid value at its centre (the same interpolation the
page uses) against the mean of every grid cell whose centre falls inside the basin polygon — the
area-weighted value. Both from the same field, so the difference is the sampling, not the weather.

## The numbers

- 380 basins have both a centre and at least one cell inside them.
- **99 basins (21%) are smaller than a single 0.25° cell** and contain no cell centre at all. The grid
  cannot see them; for those the centre sample is the only value available, and it is a value for a
  0.25° square, not for the basin.
- Difference between the centre sample and the area mean: median 0.00 mm, p75 0.00, p90 0.00,
  p99 0.45, maximum 0.83 mm.
- Basins differing by more than 0.1 mm: 15 (4%). More than 0.5 mm: 3 (1%). More than 1 mm: none.
- 13 basins are wet by at least one method (≥ 0.5 mm). **4 of them disagree about whether it is wet at
  all**:

| Basin | Area | Cells inside | Centre | Area mean |
|---|---|---|---|---|
| 1070389740 | 934 km² | 1 | 0.83 mm | 0.00 mm |
| 1070001380 | 5,525 km² | 9 | 0.38 mm | 1.11 mm |
| 1070375190 | 2,263 km² | 3 | 0.44 mm | 1.17 mm |
| 1070351450 | 976 km² | 1 | 0.76 mm | 0.40 mm |

## What it means for the page

At this resolution the centre sample and the area mean agree within 0.1 mm for 96% of basins, because
the field is smooth at 0.25° and most basins sit inside one cell. The sampling is therefore not the
page's main source of error — the model's own accuracy is (POD 26%, false alarm 52.8% at the current
threshold).

Where it does bite, it bites in a way worth stating: a basin that straddles a cell boundary can read
wet at its centre and dry on average (or the reverse), and one fifth of the basins are smaller than a
cell, so no grid value describes them. For a warning, that means the basin-mean is the honest number
and the centre sample is a convenience; for the smallest basins neither the grid nor a single point is
enough, and the wadi warning has to lean on the basin's own area and relief rather than on a grid
value.

## A defect found on the way

The grid had not been rebuilt since 25 December 17:22Z, and the reason was not only the daily quota.
`grid.mjs` read Open-Meteo's `x-ratelimit-remaining` as if it were the daily allowance; it is the
minute window (600 a minute, and one batch of 400 points costs about 400 of them), so the script
concluded "0 calls left today" within a minute of starting and refused to build. It now waits the
minute window out (`x-ratelimit-reset`) and stops only on a real daily 429. That is why the grid is
fresh today.
