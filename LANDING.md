# LANDING: w52-stats

Branch `w52-stats`, based on main 9bc2e9c6fd. Report: `D:/civgraph-intake/wave52-2026-12-09/reports/w52-stats.md`. Screens: `D:/civgraph-intake/wave52-2026-12-09/screens/w52-stats/`.

## What lands
- **Irish speakers by county** (owner's approval of 9 Dec 2026): 25 statistics from Phelim Birch's `irish.xlsx` (CC BY 4.0, provider `Phelim Birch`), one subject `irish-speakers-by-county` under Language, its own card beside "Irish language".
  - 1851-1911 (7 censuses) on `counties-ireland`; Antrim and Down carry "Antrim, Down and Belfast together" in 1851, 1861 and 1901.
  - 1926-2022 (14 censuses) on the Republic's local-authority edition of each census (`local-authorities-1921` ... `-2024`).
  - Northern Ireland 1991, 2001, 2011 and 2021 on `counties-ni-1915`.
  - Two new catalogue areas: "County or county borough" (1921 to 1994 editions) and "County or city 2002".
  - No description: the title, unit, source line and Phelim's own labels only. Legend notes are factual statements of what each figure is: as-then boundaries, the joined Belfast row, the answered-only base from 1996, and Dublin's three councils sharing one figure.
- `scripts/ingest/census/irish_county.py` (research step in the census plugin) writes the three CSVs (`data/census/derived/irish-speakers-*.csv`, force-added like the others) and `data/database/data-entries/irish-county.json`. It stops if a sum of unique areas misses the workbook's total, apart from three known gaps in the workbook (1871 and 1881 island totals; Northern Ireland 1991), which are listed in the report.
- **A time slider for a statistic of several census years**, using the timeline's own slider (`setTimelineItems`).
  - It is shown when exactly one statistic is on the map and no election or boundary series holds the slider.
  - Stepping it swaps the statistic through `changeStatistic` and keeps the view. It has no playback and no boundary changes.
  - Pure part: `statisticYears()` in `packages/map/src/views/statistic-choices.mjs`.
- **Phone and accessibility:**
  - The phone timeline's step buttons are 44 px (were 36) and its reset is 36 px (was 28); `--timeline-row-height` on phones is 90 px.
  - The statistic key popover is in the tab order (`tabindex=0`), so a long key can be scrolled by keyboard (axe `scrollable-region-focusable`).
  - The strip's styles move to a lazy stylesheet (`packages/map/app/statistic-strip.css`, built by `app-bundle.mjs`).
- **Design gallery:** three new specimens: `map-statistic-strip`, `map-statistic-compare` and `map-statistic-key`.
- Site figure: 1,707 statistics (`site-stats.json`, `site/index.html`, `site/pages/about.html`). The graph figures were kept from main; this worktree has no graph build.

## Owner or lander actions before publishing
1. **Sign-off:** `node scripts/check/rules/catalogue.mjs` lists the 25 new statistics with no sign-off. I did not add the signedOff row; it is the owner's (or a reviewer's) to add after review.
2. **R2:** the three new CSVs must be uploaded to the data bucket before the statistics draw on the live site. The browser tests answer them from the working tree.
3. **Holdings list:** `irish.xlsx` and `D:\civgraph-intake\phelim-drive-2026-12-09\` are not in `.claude/holdings/sources.json`. It is read-only to streams, so it is not edited here.
4. The open questions about the workbook (units, gaps, labels) are listed in the report for the owner. None was guessed silently; each choice made is named there.

## Merge
Plain merge. Rebuild `site/app/build` (`npm run build:test2:app`) and the catalogue (`npm run rebuild` plans this: catalogue, records, site figures).

## Tests run here
- Unit tests:
  - `irish-county-statistics.test.mjs` (6): State and island totals, keys against the feature indexes.
  - `statistic-cards.test.mjs`: slider years.
  - `map-views.test.mjs`: gallery specimens.
  - `site-map-figure.test.mjs`.
- Browser tests:
  - `tests/browser/statistic-cards.spec.cjs`: 22 pass. New tests cover the slider (keyboard, announcement, view kept, place change), the slider giving way to a boundary series, and axe plus touch-target sizes at 375x812 and 390x844 on the Statistics tab, strip, slider and key.
  - `site-shell.spec.cjs` gallery axe: 4 pass.
- `npm run check:stream`: OK. `npm run test:catalogue`: 55 unit and 104 browser pass. `check:types:packages` and `check:types:ui`: clean. `extract-ui-strings --missing`: 0 still to key.
- `npm run test:browser:maps`: 56 pass, 1 fails: `election-layout.spec.cjs:192`, a person's Election history. It waits for the person page's records build, which this worktree does not have; it does not touch statistics.
- `statistic-cards.spec.cjs:200` ("quick changes of area") failed in two full parallel runs. It failed the same way with the slider hook switched off, and passed 3 of 3 alone and in the last full run. It is a timing-sensitive test that already existed, not a regression from this branch.

## Architecture rules
- Rules touched:
  - R1: the new script is in the census ingest plugin, and the new stylesheet is a lazy sheet beside its siblings.
  - R2: the slider reuses the timeline's `setTimelineItems`; no second slider.
  - R6: the areas, editions and year-to-map choices are data (`irish-county.json`, catalogue source); each Python constant is in the script's tables and is documented.
  - R9: gallery specimens for the strip, compare controls and key. The specimen's colours come from the registry's viridis ramp via `views/colours.mjs`, not literals; a C8 finding on the first version was fixed.
  - R10: no new interface text outside existing keyed strings; `--missing` reports 0 still to key.
  - R11: `map-app.d.ts` types the new fields and methods.
  - R12: `statisticYears()` is pure and unit-tested, with a browser spec for the slider.
  - R13: only new ids are added; none is changed.
- Exceptions added: none; baseline entries added: none
- check:architecture: new findings 0; baseline unchanged
- R2 no copies: yes
- R3 real seams, no new dependencies: yes (axe and Playwright were already dev dependencies)
- R4 one data door: yes (the CSVs load through the census overlay like every statistic)
- R8 cleanup beyond listeners (maps, workers, timers): yes. No new listeners or timers; the popover is removed on close as before.
- R10 text keyed: yes
- R12 logic pure and tested: yes
- New sources recorded in the holdings list: no. `irish.xlsx` (Phelim Birch, delivered via Drive, copy of 22 Jul 2026) needs an entry; the holdings list is read-only to this stream.
- Prototype deferrals (R14): none
