# Landing w48-roi-1974-99

Every count of the Republic's local elections for 644 areas: 171 of 1999, 174 of 1991, 160 of 1985 and 139 of 1979, from the Department's results books. 1974 has no count sheets.
Also the owner's approvals of 7 Dec 2026: question 18 (six results as the books give them, d73c353c5e) and question 19 (the 1999 local elections move from 10 to 11 June: data 8972356105, code and redirects b223fc7fff).
Full report: D:/civgraph-intake/wave48-2026-12-07/reports/w48-roi-1974-99.md

## Steps

1. Merge `w48-roi-1974-99`. Likely conflicts: source-checked-fixes.json, web-checked-sources.json, parity.json, sitemaps, person_id_kept_apart.csv, person_id_confirmed_merges.csv and label-blanked-identity-keys.csv (append-only: keep both sides). A branch landed later may bring back `ireland-local/1999-06-10` or `ireland-local__1999-06-10`: search for both after each merge.
2. Persons: **the first pass stops, on one person only: 138614 (Thomas Green) "retired with no redirect".** His one candidacy, Baltinglass 1985, is now Maura Greene's, and her number exists only once that pass has run. If it names anyone else, stop and report. If not:
   - Do not restore the registry and merge log, whatever the message says: 138614 is meant to be retired.
   - Run `python D:/civgraph-intake/wave48-2026-12-07/w48-roi-1974-99/row138614.py data/elections/persons/person_registry.json >> data/elections/persons/person_id_confirmed_merges.csv`. It adds the "Redirect only" row with her number.
   - Run the persons step again and commit the row with the registry. Tried on this branch with check:stream: the second pass gave PERSON IDS OK, the same ids, and 138614 redirected to her.
3. Expect 360 new person ids. Four published candidacies change person: Kildare 1991 (118871 to 131408, Con Carr), Longford 1991 (111161 to 127819, Philo Kelly), Thurles 1979 (131957 to 100483, Michael Lowry, with a redirect) and Baltinglass 1985. Codd (128126) moves from Wexford to Enniscorthy.
4. `data/elections/ni-local/name-review.csv` is out of date on main already (forename fills --check fails on 7d4a6e7b61 too): regenerate it.
5. Take a build slot and run `npm run rebuild -- --landing`. It also writes the Elections page's import map, which has one more module (build output, not in git).
6. Holdings: in the private master list `.claude/holdings/sources.json` (main checkout), the ie-local books are extracted for 1979-1999; 1974 has no counts.
7. Publishing needs the owner's yes, and so does the open-data upload to R2. That upload holds the 1999 files under both the new and the old names; until it runs, R2 has only the old ones.

Decisions needed, not in the branch: the date of the local government referendum of 1999 (still 10 June); twelve pinned people; the others are in the report.

## Architecture rules
- Rules touched: R1/R2 (one more step, `scans`, in the ingest plugin scripts/ingest/dhlgh-local); R13 (old addresses and keys of the 1999 local elections answer; tests/functions/election-date-renames.test.mjs)
- Exceptions added: none (the R6 one on RENAMED_ELECTION_DATES moved with the table from url-compat.mjs to packages/core/src/election-date-renames.mjs); baseline entries added: none
- check:architecture: passed in check:stream; baseline unchanged
- R2 no copies: yes
- R3 real seams, no new dependencies: yes
- R4 one data door: yes
- R8 cleanup beyond listeners (maps, workers, timers): yes (the page code changed only rewrites addresses)
- R10 text keyed: yes (no interface text added)
- R12 logic pure and tested: yes (tests/unit/roi-local-counts.test.mjs, tests/unit/url-compat.test.mjs)
- Prototype deferrals (R14): none
