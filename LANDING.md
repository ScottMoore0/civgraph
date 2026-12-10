# LANDING: w52-housing-elections

Branch `w52-housing-elections`, based on main f7a21fe020. Report: `D:/civgraph-intake/wave52-2026-12-09/reports/w52-housing-elections.md`. Owner approval: 10 Dec 2026, "Yes" to adding the Department of Housing election data to the site's election data.

## What lands
- **Mayor of Limerick 2024** (`limerick-mayor/2024-06-07`): the Department of Housing, Local Government and Heritage's results volume is now a checked, official citation (`web-checked-sources.json`, batch `w52-housing-limerick-2026-12-10`).
  - Every count figure agrees with the Department (211 figures), and so do the quota, the polls and the invalid papers.
  - One figure added: electorate 157,672, from Table A, as a source-checked fix (`source-checked-fixes.json`, category electorate).
  - The contest file's references gain the Department and the corrected Wikipedia note.
  - Under the owner's rule of 1 Dec 2026 (`bindsTaken`), the contest moves into the CC BY-SA 4.0 download files.
- **Local elections 1942, 1950 and 1967**: each of the 196 contests cites the Department's council statistics (batch `w52-housing-local-stats-2026-12-10`, scope "same section", never checked).
  - 147 are "Partly checked" (a council total agrees exactly with the sum of the areas held) and 49 are "Not checked". The notes say what agrees and what differs.
  - No figure is changed.
- **The transcriptions**: `data/elections/roi-local-department-statistics.json`, with the council electorate and poll for 1934, 1942, 1950, 1955, 1960 and 1967 (27 county councils and 4 county boroughs each).
  - The scanned years were read from the page images and every column was summed against its printed total. Four known differences are in the Department's own tables.
- `scripts/ingest/dhlgh-local/local_statistics.py`: a new `statistics` step of the existing `dhlgh-local` plugin. It checks the totals, compares each council with the areas held, and writes the 196 citations (`--write`).
- **1934, 1955 and 1960 are not shown on the site.** No existing structure holds a round without contests. Two options are in the report for the owner.

## Files
- `data/elections/roi-local-department-statistics.json` (new)
- `data/elections/web-checked-sources.json` (2 batches, 197 records added)
- `data/elections/corrections/source-checked-fixes.json` (1 batch, 1 record)
- `data/elections-source/data/elections/limerick-mayor/2024-06-07/limerick-city-and-county.json` (references only)
- `scripts/ingest/dhlgh-local/local_statistics.py` (new), `scripts/ingest/dhlgh-local/plugin.mjs` (one step)
- `roi-local-department-statistics.test.mjs` (new unit test)
- Build outputs from `npm run rebuild` (provenance parts, site figures and the like), committed separately.

## Lander
- Plain merge, then `npm run rebuild` (the records build carries the new citations and the Limerick electorate into provenance, Browse and D1 at publish).
- R2: nothing to upload.
- Holdings list: entries for the coordinator are in the report, section 6 (`.claude/holdings/sources.json` is read-only to streams).
- The public source ledger entry `roi-housing-election-results` could name the new volumes (report, section 6). It is not edited here.

## Tests run here
- `npm run rebuild` (stream rebuild, build slot taken and released): every build step ok, records:check ok. check:fast failed once, on the intake parity ledger: the new `dhlgh-local/statistics` step had no entry. Fixed by making the step replace its batch in place, so a rerun leaves `web-checked-sources.json` byte-identical (two reruns, same SHA-256), and by adding the proved entry to `scripts/ingest/parity.json`.
- `npm run -s check:fast`: CHECKS OK, 88 steps (test:unit included).
- `roi-local-department-statistics.test.mjs`: 3 pass. `ingest-plugins.test.mjs`: 4 pass.
- `npm run -s test:catalogue`: 55 pass, 104 passed.
- `npm run -s check:architecture`: clean against the baseline.
- Playwright: the first full run had 59 failures, most from ephemeral-port exhaustion (`WinError 10048` in the test server's records-API proxy) while other worktrees were busy. Rerunning the failed tests left 7; a third serial run left 5 steady failures:
  - `eds-1931-1936.spec.cjs`: "eds-roi-1931 is not in the shipped catalogue card".
  - `visual-regression.spec.cjs`: the four home first-screen baselines (about 3% of pixels differ).
  This branch changes none of the files these load: no catalogue, home page, map code or maps.json. The landing rebuild on main will show whether main has them too.
- Provenance check: the built election provenance carries 196 Department citations (1940s 41, 1950s 47, 1960s 108) and the Limerick one.

## Architecture rules
- Rules touched:
  - R1: the new script is in the `dhlgh-local` ingest unit, registered as a plugin step.
  - R6: no vocabulary literals in code. The source kind is `official` from the registry; the scope is an existing provenance value.
  - R13: only additions; no URL, id or route changes.
- Exceptions added: none; baseline entries added: none
- check:architecture: new findings 0; baseline unchanged
- R2 no copies: yes
- R3 real seams, no new dependencies: yes
- R4 one data door: yes (data files read by the existing provenance and corrections builds)
- R8 cleanup beyond listeners (maps, workers, timers): yes (no browser code)
- R10 text keyed: yes (no interface text; the citation notes are data)
- R12 logic pure and tested: yes (`roi-local-department-statistics.test.mjs` checks the totals, the citations and the Limerick fix)
- New sources recorded in the holdings list: no. The Department's 1934-1967 statistics volumes and the Limerick mayoral volume need entries; the holdings list is read-only to this stream (report, section 6).
- Prototype deferrals (R14): none
