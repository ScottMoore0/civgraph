# LANDING: w52-local-stat-rounds

Branch `w52-local-stat-rounds`, based on main c4f24f75ed. Report: `D:/civgraph-intake/wave52-2026-12-09/reports/w52-local-stat-rounds.md`. Owner decision: 10 Dec 2026, "1. B" (statistics-only rounds and council tables, from the w52-housing-elections report, section 4).

## What lands
- **A council table on the Republic's local election pages of 1942, 1950 and 1967**, above the contests: `/elections/ireland-local-1942-08-19/`, `/elections/ireland-local-1950-09-20/` and `/elections/ireland-local-1967-06-28/`.
  - Each council's electorate, poll (1942 "Poll (as given)"; 1950 and 1967 "Valid poll"; 1967 also "Votes cast") and turnout, worked out from those figures. A sentence under the table says what the turnout is.
  - The Department of Housing, Local Government and Heritage is cited: title linked to the dataset page, sheet or table and pages, licence CC BY-SA 4.0.
  - Councils with no election say "No election this year" (1942 Clare, Dublin; 1950 Dublin, Kerry).
  - The four printed turnouts the w52-housing-elections report records as misprints on these pages (1942 Limerick and Wexford; 1950 Cork and Limerick county borough) show the printed figure and are noted as misprints.
  - The printed totals, the source notes and the row notes are shown.
- **Not landed: the new rounds for 1934, 1955 and 1960.** No polling day can be proved: the Department prints none, and the sources held give "June 1934", "June 1955" and "23 to 30 June 1960". The repository's own `roi-local-years.mjs` (OT28) says these years' councils polled on different days. Per the brief, the work stopped on those rounds; the report gives the owner's options.
- **New public URLs: none.** No URL, id or route changed; no redirects.
- Counts (elections, contests, site figures) are unchanged. The sitemap lastmod moves for the three election records whose detail changed.

## Files
- `data/elections/roi-local-department-statistics.json`: `rowsWhere` for each round, and `printedPercentMisprint` on the eight rows the report records (1934 ×4, 1942 ×2, 1950 ×2). No figure changed.
- `packages/core/src/council-statistics.mjs` (new): the pure table model.
- `scripts/build/browse-indexes/elections.mjs` (`readCouncilStatistics`) and `scripts/build/build-browse-indexes.mjs`: the table goes on the election's Browse detail (`councilStatistics`), detail files only.
- `site/apps/elections/lib/council-statistics.js` (new) and `site/apps/elections/views/election.js` (one line): the section.
- `data/i18n/strings/elections.txt`: 20 keys, `elections.council_statistics.*`.
- `packages/api/src/v1/contracts/v1.js`: `ELECTION_DETAIL` gains the optional `councilStatistics` (an addition). Regenerated outputs: `packages/api/schemas/v1/elections.schema.json`, `openapi.json`, `packages/types/generated/api-v1.d.ts`, `tests/functions/api-v1-contracts.baseline.json`.
- Tests: `council-statistics.test.mjs`, `elections-app-council-statistics.test.mjs` (unit), `elections-council-statistics.spec.cjs` (browser).
- Build outputs: `data/database/sitemap-lastmod.tsv`, `site/sitemaps/browse-elections.xml` (3 lastmod lines).

## Lander
- Plain merge, then `npm run rebuild`. The records build writes the three details with `councilStatistics` into `election_details`, and the publish delta carries them to D1 civgraph-records. No other D1 or R2 action is needed.
- R2: nothing to upload. Holdings list: no new source.

## Tests run here
- `npm run rebuild` (stream rebuild, from no records build; build slot taken and released): every step ok.
  - records 379 s; records:check ok.
  - check:fast: CHECKS OK, 88 steps (test:unit included).
  - test:catalogue: 104 passed.
  - The rebuild's browser step: 19 passed.
- `council-statistics.test.mjs`: 6 pass. `elections-app-council-statistics.test.mjs`: 4 pass. `roi-local-department-statistics.test.mjs`: 3 pass.
- `api-v1-contracts.test.mjs`: 16 pass (baseline written for the addition).
- `elections-council-statistics.spec.cjs`: 3 passed.
- Elections and Browse specs: 222 passed, 14 skipped, 0 failed.
  - Specs run: `elections-app`, `-bodies`, `-app-stv`, `-app-fixes`, `-app-improve`, `-ux`, `-area-results`, `-context`, `-benchmark-bugs` and `-benchmark-fixes`, plus every `browse*.spec.cjs`.
- `npm run -s check:architecture`: clean against the baseline. eslint is clean on the changed files.

## Architecture rules
- Rules touched:
  - R2: the turnout model is in `packages/core`. The view reuses `fill` from `chart-data.js`.
  - R4: the page reads the table through the existing `view=detail` answer; no new fetch.
  - R5: the v1 detail contract lists the new field's fields; it is an addition, and the baseline is updated.
  - R6: no vocabulary literals; the council kinds are the Department's data values.
  - R10: every fixed word is keyed in `elections.txt` and parity-tested.
  - R12: pure model and renderer, unit-tested; the round page has a browser-spec case.
  - R13: additions only; no URL change.
- Exceptions added: none. Baseline entries added: none.
- check:architecture: new findings 0; baseline unchanged.
- R2 no copies: yes
- R3 real seams, no new dependencies: yes
- R4 one data door: yes
- R8 cleanup beyond listeners (maps, workers, timers): yes (static markup only)
- R10 text keyed: yes
- R12 logic pure and tested: yes
- New sources recorded in the holdings list: none used beyond those held (the Department's statistics, already held)
- Prototype deferrals (R14): none
