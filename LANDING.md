# LANDING: w50-stats-ni

Branch `w50-stats-ni`, from main 10a17506f5, with `w50-stats-ui` (c0f3b1ec7f) merged in. Report: `D:/civgraph-intake/wave50-2026-12-08/reports/w50-stats-ni.md`.

## What lands
- `data/database/data-entries/ni.json`: 831 maps of 56 topics, and 37 of those topics' changes.
- `scripts/ingest/census/`: `build_ni_stats.py` (step `ni-stats` of the census plugin), `ni_stats_sources.py`, `ni_stats_topics.py`, `verify_ni_stats.py`, `ni-stats-breaks.mjs`, and three data files.
- The ni-stats unit test.

The 101 CSVs are not in git: `data/census/` is ignored. Their hashes and sums are in `ni-stats-checks.json`.

## Order
1. Land `w50-stats-ui` first.
2. Class limits. Some topics are also in `existing.json`, which gives them no `breaks`, and one topic must have one set at an area type. So 50 maps in `ni.json` have no limits yet. Add `breaks` to 63 entries of `existing.json` from `D:/civgraph-intake/wave50-2026-12-08/reports/w50-stats-ni-existing-breaks.json` (id to limits), then run `python -P scripts/ingest/census/build_ni_stats.py`, which fills in ours. Tried here and undone: the rules and tests pass. Without this step all the maps work, but on those 50 the same colour can mean different figures in different censuses.
3. `npm run build:data-entries`.
4. **R2 upload, needs the owner's yes.** The maps read their CSVs from R2. Files: `D:/civgraph-intake/wave50-2026-12-08/r2/w50-stats-ni/` (101 files, 10.6 MB). Keys, SHA-256 and sizes: `D:/civgraph-intake/wave50-2026-12-08/r2/w50-stats-ni-upload.tsv`. All 101 keys answered 404 on 8 Dec 2026: nothing is overwritten. Upload before publishing.

## With the other streams
`joinedErrors` gives no errors over `existing`, `ni`, `roi`, `beyond` and `history` as they stood on 8 Dec.

## Checks
`npm run check:stream`: static checks pass; **1 unit test fails**, "every retired contest slug is gone from the sitemap" (`armagh-county-council-1967-06-01-killyman`). It fails the same way on `w50-stats-ui` and `w50-stats-beyond`. No full rebuild was run.

## Architecture rules
- Rules touched: R12 (joins and totals are tested); R13 (new ids only)
- Exceptions added: none; baseline entries added: none
- check:architecture: new findings 0; baseline unchanged
- R2 no copies: yes (class limits come from `@civgraph/map/statistic-classes.mjs`)
- R3 real seams, no new dependencies: yes
- R4 one data door: yes (no page code)
- R8 cleanup beyond listeners (maps, workers, timers): not applicable
- R10 text keyed: not applicable (no interface text)
- R12 logic pure and tested: yes
- New sources recorded in the holdings list: no, the list is private and in the main checkout; the report names the files to add
- Prototype deferrals (R14): none
