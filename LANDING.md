# LANDING: w52-local-stat-dates

Branch `w52-local-stat-dates`, based on main 69362f8a3c.
Report: `D:/civgraph-intake/wave52-2026-12-09/reports/w52-local-stat-dates.md`.
Owner decision: 10 Dec 2026, "1" (option (a)): research each council's polling day for 1934, 1955 and 1960, then file each council's Department statistics under its own day (OT28).

## What lands
- **9 statistics-only rounds**, one for each polling day proved by two independent sources, in the existing scheme `/elections/ireland-local-YYYY-MM-DD/`:
  - 1934: 26 June.
  - 1955: 23, 24, 28 and 30 June.
  - 1960: 23, 28, 29 and 30 June.
- **What each round's page holds:**
  - The Department of Housing's figures for the councils that polled that day (CC BY-SA 4.0, credited).
  - The day's sources, cited by paper, date and page, or by statutory instrument.
  - Links to the year's other days.
  - The councils with no election that year.
  - The councils not filed on any day.
  - A notice that Civgraph holds no contests, candidates or seats for the day.
  - The year's printed totals are not shown, as they are not the day's.
- **Not filed on any day** (probable or held; listed for the owner in the report):
  - 1934: the Cork, Dublin and Limerick county boroughs.
  - 1955: Mayo, where the sources disagree.
  - 1960: Wexford, and the Cork county borough.
- **No contests, candidates or seats were invented.**
  - The rounds are Browse election records (`statisticsOnly: true`, 0 contests, no constituencies), not manifest rounds.
  - Counts of elections, contests and seats in the manifest are unchanged.
  - The graph gains the 9 election entities and no contest entities. The site figures move by 9 entities and 45 statements.
- **The IrelandElection 1934, 1955 and 1960 contests (month null) are not imported.** The report lists the days that would let them be filed later.
- **The OT28 year entry (`roi-local__YYYY`) is not wired.** It needs a new address (`/elections/roi-local-1955/` or `/browse/elections/roi-local__1955`). Per the brief the work stopped there; the report gives the owner's options.
- **New public URLs:**
  - The 9 Elections app pages: `/elections/ireland-local-1934-06-26/` and the rest.
  - Their 9 Browse records: `/browse/elections/ireland-local-1934-06-26` and the rest. These are in the Browse sitemap.
  - Browse answers them from their detail through a new lookup (`lookupStatisticsOnlyDay`). Without it they would be a 404.
  - No existing URL changed.

## Files
- `data/elections/roi-local-poll-dates.json` (new): each council's day, status and source ids, and each source's citation.
- `packages/core/src/council-statistics.mjs`: `pollDayKey` and `pollDayRounds`.
- `scripts/build/browse-indexes/elections.mjs` and `scripts/build/build-browse-indexes.mjs`: these build the days' tables (`readCouncilStatistics`) and records (`buildStatisticsOnlyRounds`). `scripts/build/browse-indexes/types.mjs` adds `statisticsOnly`.
- The day's view:
  - `site/apps/elections/lib/council-statistics.js`: `pollDayHtml`, plus 7 new text keys.
  - `site/apps/elections/views/election.js`: `renderStatisticsOnly` (no summary fetch is awaited for these days).
- `data/i18n/strings/elections.txt`: 7 keys, `elections.council_statistics.{day_lead,statistics_only,day_heading,dated_by,other_days,no_election_year,unfiled}`.
- `packages/api/src/pages/browse-page.js` and `packages/api/src/queries/pages.js`: the Browse head of a statistics-only day, read from `election_details`.
- The contract:
  - `packages/api/src/v1/contracts/v1.js`: optional `councilStatistics.pollDay` and `statisticsOnly`. Both are additions.
  - Regenerated: `elections.schema.json`, `openapi.json`, `api-v1.d.ts`, `api-v1-contracts.baseline.json`.
- Tests:
  - `council-poll-days.test.mjs` (unit, new).
  - `browse-pages.test.mjs` (functions; 3 checks added).
  - `elections-council-poll-days.spec.cjs` (browser, new).
- Build outputs:
  - `data/elections/published-graph-ids.json`: 9 election ids.
  - `data/database/site-stats.json` and `site/pages/about.html`: the graph figures.
  - `data/database/sitemap-lastmod.tsv` and `site/sitemaps/browse-elections.xml`: 9 URLs.

## Lander
- Plain merge, then `npm run rebuild`.
  - The records build writes the 9 cards and details into `election_cards` and `election_details`.
  - The publish delta carries them to D1 civgraph-records.
  - No other D1 or R2 action is needed.
- R2: nothing to upload.
- Holdings list: the newspaper citations come from Irish Newspaper Archives search results (owner-cleared, 14 Nov), so there is no new holding. Nothing was downloaded.

## Tests run here
- `npm run rebuild` (stream rebuild): every step ok. It was run twice; the second run follows the change that drops the councils as constituencies. A build slot was taken and released.
  - check:fast: CHECKS OK, 88 steps.
  - test:catalogue: 104 passed.
  - The rebuild's browser step: 19 passed.
- `npm run -s check:fast` again after the last edit: CHECKS OK, 88 steps.
- Unit: `council-poll-days.test.mjs`, 5 pass; `council-statistics.test.mjs` and `elections-app-council-statistics.test.mjs`, 10 pass.
- `browse-pages.test.mjs`: 85 checks pass. `api-v1-contracts.test.mjs`: 17 pass (baseline written for the additions).
- Elections and Browse browser specs: 229 passed, 14 skipped, 0 failed.
  - Specs run: `elections-council-poll-days` (4 new), `elections-council-statistics`, `elections-app`, `-app-fixes`, `-app-improve`, `-app-stv`, `-area-results`, `-benchmark-bugs`, `-benchmark-fixes`, `-bodies`, `-context`, `-ux`, and every `browse*.spec.cjs`.
- `npm run -s check:architecture`: clean against the baseline. eslint is clean on the changed files.
- Screenshots: `D:/civgraph-intake/wave52-2026-12-09/screens/w52-local-stat-dates/`. They show the 1960-06-23 round, desktop and phone, light, and the 1955-06-24 Browse record.

## Architecture rules
- Rules touched:
  - R2: the day grouping is in `packages/core` (`pollDayRounds`). The view reuses the council table renderer.
  - R4: the page reads the day through the existing `view=detail` answer. The Browse head query is a named query in `queries/pages.js`.
  - R5: the v1 detail contract lists the new fields. They are additions, and the baseline is updated.
  - R6: no vocabulary literals. The statuses are the data file's own values.
  - R10: every fixed word is keyed in `elections.txt` and parity-tested.
  - R12: the model and renderer are pure and unit-tested. The day page and the Browse record have browser-spec cases.
  - R13: additions only; no URL changed.
- Exceptions added: none. Baseline entries added: none.
- check:architecture: new findings 0; baseline unchanged.
- R2 no copies: yes
- R3 real seams, no new dependencies: yes
- R4 one data door: yes
- R8 cleanup beyond listeners (maps, workers, timers): yes (static markup only)
- R10 text keyed: yes
- R12 logic pure and tested: yes
- New sources recorded in the holdings list: none (the INA search results are citations, not holdings; the Department's statistics are already held)
- Prototype deferrals (R14): none
