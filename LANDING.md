# LANDING: w50-stats-island

Branch `w50-stats-island`, with `w50-stats-ui` (d7b3f58ad2), `w50-stats-ni` and `w50-stats-roi` merged in. Report: `D:/civgraph-intake/wave50-2026-12-08/reports/w50-stats-island.md`.

## What lands
- `data/database/data-entries/island.json`: 96 census maps of the whole island (16 topics, 3 sizes of area, 2021 with 2022 and 2011 with 2011).
- `scripts/ingest/census/`: `build_island_stats.py` (step `island-stats` of the census plugin), `island-stats-breaks.mjs`, and three data files.
- `tests/unit/island-census-maps.test.mjs`.

The 18 new CSVs are not in git: `data/census/` is ignored. Their hashes are in `island-stats-report.json`.

## Order
1. Land `w50-stats-ui`, `w50-stats-ni` and `w50-stats-roi` first. This branch contains all three, so their own landing notes still apply.
2. `catalogue.json` on this branch is the ui branch's copy. Rebuild it, don't merge it by hand.
3. `npm run build:data-entries`, `npm run i18n:build`, `npm run catalogue:build`, and the site figures. Build the app bundle too: one built before `w50-stats-ui` draws only the Republic's half of these maps.
4. **R2 upload, needs the owner's yes.** 18 files, 4.4 MB, in `D:/civgraph-intake/wave50-2026-12-08/r2/w50-stats-island/`. Keys, SHA-256 and sizes: `D:/civgraph-intake/wave50-2026-12-08/r2/w50-stats-island-upload.tsv`. All 18 keys answered 404 on 8 Dec 2026, so nothing is overwritten. The maps also read CSVs of the NI and Republic streams, so those uploads must be done too, before publishing.
5. **Owner's yes to the new map `roi-lea-cso-2022`** (Republic stream). The 16 maps by LEA and DEA for 2021-2022 are drawn on it.
6. **Sign-off of the 96 maps.** None was added here.

## With the other streams
`joinedErrors` gives no errors over `existing`, `ni`, `roi`, `island`, `beyond` and `history` together (1,684 entries, 8 Dec).

## Checks
`npm run check:stream`: static checks pass. As committed, **2 unit tests fail**, both because generated files are not rebuilt on the branch for `roi-lea-cso-2022`:
- "on the catalogue: a hidden copy, version or part opens the map it links to" (`catalogue.json`);
- "A5: English, Irish and Ulster-Scots build exactly as committed" (`data/i18n/map-names.overlay.json`).

With step 3's first three commands run, both pass and one other fails: "the stamped map figure is the catalogue's", which needs the site figures stamped. The retired contest slug in the sitemap no longer fails. No full rebuild and no browser test suite was run.

## Architecture rules
- Rules touched: R12 (joins, totals and class limits are tested); R13 (new ids only)
- Exceptions added: none; baseline entries added: none
- check:architecture: new findings 0; baseline unchanged
- R2 no copies: yes (class limits come from `@civgraph/map/statistic-classes.mjs`; the readers are the NI and Republic streams')
- R3 real seams, no new dependencies: yes
- R4 one data door: yes (no page code)
- R8 cleanup beyond listeners (maps, workers, timers): not applicable
- R10 text keyed: not applicable (no interface text)
- R12 logic pure and tested: yes
- New sources recorded in the holdings list: no new source; the joint tables are in the CSO mirror already held
- Prototype deferrals (R14): none
