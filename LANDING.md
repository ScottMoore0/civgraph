# LANDING: w50-stats-beyond

Branch `w50-stats-beyond`, from main 10a17506f5, with main 3f63a52b2e merged in. Report: `D:/civgraph-intake/wave50-2026-12-08/reports/w50-stats-beyond.md`.

## What lands
- `data/database/data-entries/beyond.json`: 84 entries, 40 topics (25 Northern Ireland, 15 the Republic).
- `data/census/derived/beyond-*.csv`: 53 files, 358 KB. The folder is gitignored, so they were added with `git add -f`; the unit test reads them.
- `scripts/ingest/statistics/`: a new ingest plugin, its steps proved in `scripts/ingest/parity.json`.
- `tests/unit/statistics-beyond.test.mjs`.

## Order
1. Land `w50-stats-ui` first: it has the assembler and the schema. Then this branch, then `npm run build:data-entries`.
2. **R2 upload, needs the owner's yes.** The maps read their CSVs from R2, so upload before publishing or all 84 fail. Files: `D:/civgraph-intake/wave50-2026-12-08/r2/w50-stats-beyond/`. Keys, SHA-256 and sizes: `D:/civgraph-intake/wave50-2026-12-08/r2/w50-stats-beyond-upload.tsv`. All 53 keys answered 404 on 8 Dec 2026: nothing is overwritten.

## With the other streams
- The part file passes the ui stream's schema with `existing.json`, and its joint rules with `existing.json`, `roi.json` and `history.json` as they stood on 8 Dec. There was no `ni.json` to test against.
- Area types follow `w50-stats-roi` ("County or city 2019"). If it renames one, change `AREAS` in `beyond_build.py` and run the build again.
- `w50-stats-roi` draws on `roi-lea-cso-2022`, which is not a map in main's `maps.json`. If that map lands, GPIIA10 and CRP15 can move to it and the 27 blank areas fill in.

## Checks
`npm run check:stream`: static checks pass; unit tests 2,734 pass, **1 fails**: "every retired contest slug is gone from the sitemap" (`armagh-county-council-1967-06-01-killyman`). The test and the sitemap are the same as main's: main's landing rebuild had not reached the sitemaps. No full rebuild was run.

## Architecture rules
- Rules touched: R6 (providers are names already in the registry); R12 (joins, rates and totals are tested).
- Exceptions added: none; baseline entries added: none
- check:architecture: new findings 0; baseline unchanged
- R2 no copies: yes
- R3 real seams, no new dependencies: yes
- R4 one data door: yes (no page code)
- R8 cleanup beyond listeners (maps, workers, timers): not applicable
- R10 text keyed: not applicable (no interface text)
- R12 logic pure and tested: yes
- New sources recorded in the holdings list: none used (the NISRA portal tables and CSO cubes were already held)
- Prototype deferrals (R14): none
