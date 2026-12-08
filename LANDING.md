# LANDING: w50-stats-roi

Branch `w50-stats-roi`, from main 10a17506f5, with `w50-stats-ui` c0f3b1ec7f (and main 3f63a52b2e) merged in. Report: `D:/civgraph-intake/wave50-2026-12-08/reports/w50-stats-roi.md`.

## What lands
- `data/database/data-entries/roi.json`: 560 entries (500 for one census, 60 change maps), 67 topic slugs.
- `scripts/ingest/census/build_roi_saps.py`, with its topics, its published figures and its report (`roi-saps-*.json`).
- `scripts/ingest/census/build_roi_lea_cso_2022.py` and the map it makes, `roi-lea-cso-2022`: a variant of `roi-lea-2019` in `maps.json`, with its layer, feature index and label record.
- `catalogue.source.json`: `roi-lea-cso-2022` is in `hidden`, so it is not in the Maps list. Nothing was added to `signedOff`.
- `roi-census-maps.test.mjs`. `catalogue-row-model.test.mjs` counts one more hidden part (29 linked, 24 followed).

## Order
1. **Owner's yes** to the uploads, the new map and the 560 statistics (see the report).
2. **R2 upload**, before this lands: 165 files, 126 MB, in `D:/civgraph-intake/wave50-2026-12-08/r2/w50-stats-roi/`. Keys, sizes and SHA-256: `D:/civgraph-intake/wave50-2026-12-08/r2/w50-stats-roi-files.tsv`. All are new names; four of them, one of each kind, were asked for on R2 and gave 404.
3. Land `w50-stats-ui`, then this branch, then `npm run build:data-entries` and the catalogue build.
4. After step 3 the catalogue check refuses the 560 statistics until each has a `signedOff` entry. Add those only on the owner's word.

## Checks
`npm run check:stream` **fails on unit tests**: 2,743 pass, 9 fail. The static checks pass. The same 9 fail on `w50-stats-ui` c0f3b1ec7f without this branch: 4 import maps, 2 on interface text, 2 on the language build, and main's "every retired contest slug is gone from the sitemap". Run it again once that branch is finished.
Also passing: `check:vector-promote-id`, the catalogue check (before the parts are joined), and this branch's tests. The part file also passes the joint rules with `existing`, `ni`, `beyond` and `history` as they stood on 8 Dec.
Not done: the maps have not been looked at in a browser, because their files are not on R2.

## Architecture rules
- Rules touched: R6 (topics, columns and published figures are data, not code); R12 (joins and totals are tested); R13 (ids are only added).
- Exceptions added: none; baseline entries added: none
- check:architecture: new findings 0; baseline unchanged
- R2 no copies: yes
- R3 real seams, no new dependencies: yes
- R4 one data door: yes (no page code)
- R8 cleanup beyond listeners (maps, workers, timers): not applicable
- R10 text keyed: not applicable (no interface text)
- R12 logic pure and tested: the results are tested (totals, joins, files); the Python has no unit tests of its own
- New sources recorded in the holdings list: none used (SAPS files and PxStat mirror already held)
- Prototype deferrals (R14): none
