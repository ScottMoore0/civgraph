# LANDING: w52-local-stat-dates-2

Branch `w52-local-stat-dates-2`, based on main f4e0f5c0b2.
Report: `D:/civgraph-intake/wave52-2026-12-09/reports/w52-local-stat-dates.md`, section "Round 2 (owner's clarification request)".
Owner's request: in chat, 10 Dec 2026, "maximally disambiguate and clarify these through research".

## What lands
- **New day: 1934-11-08, Limerick county borough** (`/elections/ireland-local-1934-11-08/`). This is the first city election under the Limerick City Management Act, 1934.
  - The day is settled by the Limerick Leader of 3 November 1934 and the Kerry News of 9 November 1934.
  - The Department's electorate of 12,806 is the register the Limerick Leader printed on 24 October 1934.
- **1955 Mayo is filed on 23 June 1955.**
  - The Western People's "June 30th" was its Co. Sligo column. It is now cited for Sligo.
  - Mayo's day rests on the Ballina Herald and the two lists of exceptions.
  - 1955 now has every council on a proved day.
- **1955 Offaly, Roscommon and Waterford county gain direct local sources:** the Midland Tribune, the Roscommon Herald and the Munster Express. Kerry still rests on the two lists.
- **Still not filed:**
  - 1934 Cork county borough: probable, 27 June 1934. Only the Cork Examiner house gives the day; the Cork City Management Act, 1929 sets an annual poll between 23 June and 1 July.
  - 1934 Dublin county borough: held. The Local Government (Dublin) Act, 1930 allows no 1934 city election, so the row is most likely 27 June 1933, but its figures are unmatched.
  - 1960 Wexford and the Cork county borough: probable, each from one newspaper house.
- **Elections app fix (coordinator):** a polling day of a staggered year (1928, 1934, 1955, 1960) asks for its summary only after its detail shows it has contests. Statistics-only days no longer request `view=summary`, so the 404 console error is gone. Every other election still fetches both at once. The fix has two parts:
  - The shell's early prefetch in `index.template.html` skips those slugs. The build writes the pattern into the page's `el-modules` lists as `lateSummary`, from core `ROI_STAGGERED_LOCAL_YEARS` (`scripts/lib/elections-preload.mjs`).
  - The view (`views/election.js`) awaits the detail first for those slugs, through core `isRoiStaggeredRound`. The app reaches that module through a new `/pkg/` entry: `packages/served.json`, the shim `site/pkg/core/src/roi-local-years.mjs`, and the SERVED list in `served-pkg.test.mjs`.
- **New public URLs:** `/elections/ireland-local-1934-11-08/` and `/browse/elections/ireland-local-1934-11-08`. No URL changed.

## Files
- `data/elections/roi-local-poll-dates.json`: the round-2 statuses and sources. Three statutes are cited with links to the Irish Statute Book.
- `site/apps/elections/views/election.js`, `site/apps/elections/index.template.html`, `scripts/lib/elections-preload.mjs`, `packages/served.json` and `site/pkg/core/src/roi-local-years.mjs`: the summary fix.
- Tests: `council-poll-days.test.mjs`, `elections-app-ux.test.mjs` and `served-pkg.test.mjs` (unit); `elections-council-poll-days.spec.cjs` (browser). The new browser test checks that the 1934-11-08 and 1955-06-24 pages make no summary request and log no console error.
- Build outputs: the graph-id ledger (1 election id), the site figures, the sitemap and its lastmod.

## Lander
- Plain merge, then `npm run rebuild`. The records build writes the new day's card and detail, and the changed 1934, 1955 and 1960 details. The publish delta carries them to D1.
- R2: nothing to upload. Holdings list: nothing new, since the citations are search-result snippets and statutes and nothing was downloaded.

## Tests run here
- `npm run rebuild`: exit 0. It ran records build and check, check-fast (CHECKS OK, 88 steps, test:unit included), catalogue tests (104 passed) and its browser set (19 passed).
- `council-poll-days.test.mjs`: 7 passed. `elections-app-ux.test.mjs`: 10 passed. `served-pkg.test.mjs`: 6 passed.
- Elections and Browse browser specs (`elections-app*`, `elections-bodies*`, `elections-ux*`, `elections-area-results*`, `elections-context*`, `elections-benchmark*`, `elections-council-poll-days.spec.cjs`, `browse*`): 230 passed, 14 skipped (they need the extracts or DuckDB).
  - In an earlier run, `browse-search-lists.spec.cjs` "the Elections list…" timed out once under load. It passed on the rerun.
- `npm run check:architecture`: clean against the baseline.
- Screenshots: `D:/civgraph-intake/wave52-2026-12-09/screens/w52-local-stat-dates-2/`.

## Architecture rules
- Rules touched:
  - R2: the app reuses core `isRoiStaggeredRound` through `/pkg/` and has no copy of it.
  - R4: no new data door. The summary read is only deferred.
  - R12: the data rule has unit tests, and the page has a browser case (no summary request, no console error).
  - R13: one new URL; no URL changed.
- Exceptions added: none. Baseline entries added: none.
- R2 no copies: yes
- R3 real seams, no new dependencies: yes
- R4 one data door: yes
- R8 cleanup beyond listeners (maps, workers, timers): yes (static markup only)
- R10 text keyed: yes (no new fixed words)
- R12 logic pure and tested: yes
- New sources recorded in the holdings list: none
- Prototype deferrals (R14): none
