# Landing w48-roi-1974-99

Every count of the Republic's local elections for 639 areas: 171 of 1999, 173 of 1991, 159 of 1985 and 136 of 1979, from the Department's results books. 1974 has no count sheets.
Full report: D:/civgraph-intake/wave48-2026-12-07/reports/w48-roi-1974-99.md

## Steps

1. Merge `w48-roi-1974-99`. Likely conflicts: source-checked-fixes.json, web-checked-sources.json, parity.json, person_id_kept_apart.csv and label-blanked-identity-keys.csv (append-only: keep both sides).
2. **Settle one persons stop first.** The re-stamp loses the published redirect 173057 -> 113211 (Seán Lynch, Drumlish). It is one person, kept together by the owner's approval of 12 Nov 2026 (person_id_confirmed_merges.csv, pair 113211 + 153912). Not bypassed here. A row 113211,173057 in person_id_confirmed_merges.csv (keep_years 1967-1985, drop_years 1982-2009), with that evidence, restores it: tried uncommitted in check:stream, which then passes the step with nothing else changed. Put back, as it is the coordinator's call.
3. `data/elections/ni-local/name-review.csv` is out of date on main already (forename fills --check fails on 7d4a6e7b61 too): regenerate it.
4. Take a build slot and run `npm run rebuild -- --landing`.
5. Update the holdings register line on the ie-local books (1979-1999 extracted; 1974 has no counts).
6. Publishing, and the open-data upload to R2, need the owner's yes.

Decisions needed, not in the branch: who was elected at Longford 1991, Ardee, Limerick No. 4, Wexford and Thurles 1979; Baltinglass 1985; twelve pinned people (see the report).

## Architecture rules
- Rules touched: R1/R2 (one more step, `scans`, in the ingest plugin scripts/ingest/dhlgh-local)
- Exceptions added: none; baseline entries added: none
- check:architecture: passed in check:stream; baseline unchanged
- R2 no copies: yes
- R3 real seams, no new dependencies: yes
- R4 one data door: yes
- R8 cleanup beyond listeners (maps, workers, timers): yes (no page code changed)
- R10 text keyed: yes (no interface text added)
- R12 logic pure and tested: yes (tests/unit/roi-local-counts.test.mjs)
- Prototype deferrals (R14): none
