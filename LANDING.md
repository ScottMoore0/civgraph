# w23-townland-census: townland census series 1841-1911 ("Stage 4")

Stream w23-townland-census, 24 Nov 2026. Approved by the owner on 24 Nov 2026 (test counties
Antrim and Fermanagh, then every county). Scripts and tests only: no data, nothing on the site,
R2 or D1. The outputs are private, in D:\civgraph-intake\wave19-2026-11-18\stage4-townlands\
(see REPORT-test.txt and PROGRESS.txt there).

## What it does

Reads the printed townland tables of the Census of Ireland county volumes held locally
(CSO historical reports, CC BY 4.0: 1851 Part I, 1891, 1901 and 1911 Table VII) into one row per
printed townland (or town) and census year 1841-1911, each with its source volume, file and
page, its own arithmetic check, the printed total it was checked against, a cross-check against
the later volume that reprints the figure, and its townland id (OSNI TOWNLAND_ID in the six
northern counties, Tailte Éireann OBJECTID/GUID elsewhere).

| file | role |
|---|---|
| scripts/ingest/census/townland_census_ocr.py | page image, deskew, ruled columns fitted to a volume template, rows from the number words, Tesseract strips (two resolutions), glyph bitmaps, cell re-reads |
| scripts/ingest/census/townland_census_glyphs.py | the volume's own digit reader (nearest neighbour on glyphs, trained on agreed cells) |
| scripts/ingest/census/townland_census_lib.py | pure: counts, candidates, row solver, fixes against printed totals, names |
| scripts/ingest/census/townland_census_parse.py | rows to barony/parish (1851, 1891) or union/district/DED (1901, 1911) and checks |
| scripts/ingest/census/townland_census_volume.py | one volume end to end (read, parse, re-read weak rows, parse) |
| scripts/ingest/census/townland_census_pages.py | finds a volume's table pages |
| scripts/ingest/census/townland_census_match.py | county gazetteer (townland layer + parish/barony by point) and matching |
| scripts/ingest/census/townland_census_series.py | joins volumes into the series, cross-checks |
| scripts/ingest/census/townland_census_county.py | resumable county driver, PROGRESS.txt |
| scripts/ingest/census/townland-census-layouts.json, townland-census-volumes.json | table layouts; held volumes per county |
| tests/unit/townland-census.test.mjs | unit tests of the pure steps |

Run: `CIVGRAPH_MAPS_DIR=<main checkout>/data/maps python scripts/ingest/census/townland_census_county.py
--counties Antrim,Fermanagh --out D:/civgraph-intake/wave19-2026-11-18/stage4-townlands --cache E:/civgraph-stage4-cache`
(data/maps is not tracked, so a worktree names the mirror). Needs Tesseract 5, PyMuPDF,
OpenCV, geopandas (all already on this machine). No new npm dependency.

## Status and follow-ups

- Antrim and Fermanagh are extracted (all four volumes); the other 30 counties were started as a
  detached, resumable run on 24 Nov (PROGRESS.txt). Accuracy is NOT publication grade
  (REPORT-test.txt: own-year persons mostly right; 1851-1881 columns of the 1891 volume and the
  printed-total checks weak; noise values inflate sums). Nothing here should be landed as data.
- Next pass before trusting any county: cell-box reading with a per-volume digit classifier,
  cross-volume consensus as a reader, then corrections files read from the page images.
- 1861, 1871 and 1881 low-resolution Southampton scans (Ulster) are not read: the 1891 volume
  reprints 1851-1881 for every townland, so they would only be a further cross-check.
- Limerick 1901 is not held; its 1901 figures come from the 1911 volume's 1901 column.

## Architecture rules
- Rules touched: R1 (new scripts in scripts/ingest/census, an existing unit); R11 (Python, outside the tsconfig areas; the test file is JSDoc-typed like hist-census-1926-61.test.mjs); R12 (the pure steps are in townland_census_lib.py with unit tests).
- Exceptions added: none; baseline entries added: none.
- check:architecture: run before landing (scripts only; no served code touched).
- R2 no copies: yes (the 1926-61 stream's helpers are on an unlanded branch and not copied; the page reader here works differently).
- R3 real seams, no new dependencies: yes (no package.json change).
- R4 one data door: yes (no records read or written; no D1, R2 or sqlite).
- R8 cleanup beyond listeners (maps, workers, timers): not applicable (offline scripts; process pools are closed by context managers).
- R10 text keyed: not applicable (no interface text).
- R12 logic pure and tested: yes for the arithmetic, candidate and name steps; the image steps are exercised by the runs, not unit tests.
- Prototype deferrals (R14): none.
