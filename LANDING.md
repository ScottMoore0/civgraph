# LANDING: w50-stats-ui

Branch `w50-stats-ui`, with main 697496b47f merged in. Report: `D:/civgraph-intake/wave50-2026-12-08/reports/w50-stats-ui.md`. Land it before the data streams.

## What lands
- `data/database/data-entries/` (part files), joined by `npm run build:data-entries` into `data-entries.json` and into 64 small files the map fetches (`data/database/statistics/`, not committed, written by `npm run build`; the site build fails without them).
- Legend, ranges, class limits, Details page, `parts`, themes in the Statistics section.
- `existing.json`: 63 class limits from w50-stats-ni; 19 settlement maps of 2021 marked as estimates.
- `catalogue.source.json`: `themes` on subject census-statistics; the 1971 and 1981 "population present" maps moved to the row of the 1971–1981 change map, whose id stays.

## Order with the data streams
1. This branch, then roi, beyond, ni, history, island.
2. `python -P scripts/ingest/census/build_ni_stats.py` (fills the limits of 50 ni entries; without it the join is refused).
3. In history.json, 12 county entries have the provider "CSO, NISRA and the Registrar General for Northern Ireland": make it `["CSO", "NISRA", "Registrar General for Northern Ireland"]`, or the providers test fails.
4. `npm run build:data-entries`, `npm run i18n:build`, then the landing rebuild (catalogue, Browse, records, sitemaps, site figures).
5. Sign-offs: the catalogue check asks for one row a new map. Nothing is signed here.
6. The R2 uploads those streams list come before a publish.

All four data streams were joined in the scratch branch `w50-stats-scratch` (not for landing). There 2,770 unit tests pass and 3 fail: the provider above, the site figures and names.ga.json (steps 3 and 4).

`data/catalogue/catalogue.json` is main's with this branch's series, maps and subjects. This worktree's people and Browse inputs are old, so rebuild at landing.

## Architecture rules
- Rules touched: R2, R4 (the map's data service alone fetches statistics), R6 (themes are data), R10, R12, R13 (no id removed)
- Exceptions added: none; baseline entries added: none
- check:architecture: new findings 0; baseline unchanged
- R2 no copies: yes (the small files are generated)
- R3 real seams, no new dependencies: yes
- R4 one data door: yes
- R8 cleanup beyond listeners (maps, workers, timers): yes (nothing new to release)
- R10 text keyed: yes for interface text; theme names and chip labels are catalogue data, in English only
- R12 logic pure and tested: yes
- New sources recorded in the holdings list: none used
- Prototype deferrals (R14): none
