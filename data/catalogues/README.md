# NISRA file inventory

Complete enumeration of data files published on the NISRA website
(`nisra.gov.uk/publications`), built by crawling all 3,342 publications until
the paginated listing saturated.

- `nisra-file-inventory.csv` / `.json` — **5,723 unique data files** across
  1,260 publications. Per file: `type`, file name, `url`, parent publication
  title and slug.

Composition: **2,631 Excel** (1,795 `.xlsx` + 836 `.xls`), **2,378 PDF**,
442 `.ods`, 211 `.zip`, 61 `.csv`.

Scope: the `/publications` universe (where NISRA's data files live). Excludes
the NISRA Data Portal (structured PxStat cubes — a separate system, ingested to
`data/nisra-portal/cleaned/`) and any file linked only from a `/statistics/`
theme page. The census bulk ZIPs, NIMDM `.xls`, and historical-census files
already ingested elsewhere are a subset of this inventory.

## Files fetched on 9-10 December 2026

Fetched from www.nisra.gov.uk and the portal's data service after the gap audit
of 9 Dec 2026 found what the July mirror missed (it took only links under
`/files/nisra/`, not `/system/files/statistics/`). Each file is on R2 under a key
of its own; no earlier copy was replaced. Crown copyright, Open Government
Licence v3.0.

- `nisra-files-2026-12-09.csv` — **636 website files**: 310 census files under
  `data/census/ni-2026-12-09/` (285 commissioned tables of 2011 and 2021, 9 ad hoc
  EXT tables, the settlements-and-wards bulk download as re-issued in August 2026,
  the veterans tables, the Grid Square product, and 10 methodology files and
  bulletins) and 326 others under `data/nisra-files/2026-12-09/` (publications
  since July 2026, and 19 files the July inventory listed but never fetched).
  Per file: title, file name, format, the publication page it was found on and
  that page's date, bytes, sha256, the R2 copy (`mirror`) and NISRA's address.
- `nisra-portal-2026-12-09.csv` — **416 portal tables** as PxStat CSV: 200 new
  (`data/nisra-portal/2026-12-09/new/`) and 216 updated since the copies of
  16 Jul 2026 (`data/nisra-portal/revisions/2026-12-09/`). For an updated table
  the earlier copy (`earlier_copy`, `data/nisra-portal/cleaned/`) stays where it
  was, and the row says what changed: cells compared, figures changed, the
  periods they are in, and periods added. A figure counts as unchanged when the
  new one, rounded to the earlier copy's decimals, equals it. `cells_compared` 0
  means the table's labels changed, so no cell could be matched.

Built by `scripts/ingest/census/build_nisra_fetch_index.py` (census plugin step
`nisra-fetch-index`).

## Portal tables re-taken on 15 December 2026

- `nisra-portal-retake-2026-12-15.csv` — **258 portal tables** cleaned to the
  columns of `data/nisra-portal/cleaned/` (Geography Code, Geography Label, Time,
  the other dimensions, Statistic, Unit, Value; a blank figure is left out, a
  figure is NISRA's text): the 58 updated tables whose figures changed and the
  200 new ones. Each cleaned copy is on R2 under
  `data/nisra-portal/cleaned/2026-12-15/`, with a `manifest.json` in the held
  manifest's form. 9 tables NISRA updated again after 9 Dec 2026 were fetched
  again on 15 Dec 2026 (`data/nisra-portal/revisions/2026-12-15/`); the rest are
  the copies of 9 Dec 2026. For a revised table the row gives cells compared,
  figures changed, `rescaled` (held figures that are NISRA's times a power of
  ten), large changes, periods changed and added, and cells now blank or gone.
- `nisra-portal-retake-2026-12-15-large.csv` — every changed figure of a revised
  table that moved by 10% or more (rescaled ones apart): table, period, labels,
  held figure, re-taken figure, change.

Built by `scripts/ingest/census/build_nisra_portal_retake.py`
(census plugin step `nisra-portal-retake`), which refuses to write a table that
misses a figure in `nisra-portal-checks.json` or whose Northern Ireland figure is
a power of ten away from another table of the same title.

`nisra-portal-retake-2026-12-16.csv` is a second batch: WMMEQ and WMMLGD (Most pressing
issues in day-to-day lives), new on the portal on 10 Dec 2026, and INDHLEFEQ and INDHLEMEQ
(healthy life expectancy), revised on 15 Dec 2026. The revision adds 2023-25 and the 95%
confidence intervals; none of the 208 figures held before changed. The files are under
`data/nisra-portal/cleaned/2026-12-16/` and `data/nisra-portal/revisions/2026-12-16/`.

`nisra-portal-retake-2026-12-17.csv` is a third batch: the claimant count tables CCMLGD, CCMSOA
and CCMAA, revised on the portal on 15 Dec 2026 and fetched on 16 Dec 2026. Compared with the
copies of 9 Dec 2026, November 2026 is added and 291 figures changed, all of October 2026. The
files are under `data/nisra-portal/cleaned/2026-12-17/` and `data/nisra-portal/revisions/2026-12-17/`.

### Wrong figures in three held copies

The farm census tables as held from 16 Jul 2026 give Area farmed, Crops and Grass
(hectares) ten times too large. FCLGD, for example, has Northern Ireland farming
9,977,479 hectares in 2015, where NISRA gives 997,747.9. The files are kept as they
were; use the corrected copies of 15 Dec 2026.

| Wrong file | Years | Figures ten times too large | Corrected copy |
|---|---|---|---|
| `data/nisra-portal/cleaned/FCDEA.csv.gz` | 2015-2019 | 953 of 1,215 | [FCDEA](https://data.civgraph.net/data/nisra-portal/cleaned/2026-12-15/FCDEA.csv.gz) |
| `data/nisra-portal/cleaned/FCLGD.csv.gz` | 2013-2019 | 243 of 252 | [FCLGD](https://data.civgraph.net/data/nisra-portal/cleaned/2026-12-15/FCLGD.csv.gz) |
| `data/nisra-portal/cleaned/FCWARD.csv.gz` | 2012-2019 | 5,499 of 9,648 | [FCWARD](https://data.civgraph.net/data/nisra-portal/cleaned/2026-12-15/FCWARD.csv.gz) |

`nisra-portal-corrections.json` holds the same notes. Both portal lists give them in
`earlier_copy_note` and `earlier_copy_corrected`, and the public data index gives them
beside each file.
