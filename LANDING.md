# Landing w48-roi-1974-99

Every count of the Republic's local elections for 639 areas: 171 of 1999, 173 of 1991, 159 of 1985 and 136 of 1979, from the Department's results books. 1974 has no count sheets.
Full report: D:/civgraph-intake/wave48-2026-12-07/reports/w48-roi-1974-99.md

## Steps

1. Merge `w48-roi-1974-99`. Likely conflicts: source-checked-fixes.json, web-checked-sources.json, parity.json, person_id_kept_apart.csv, person_id_confirmed_merges.csv and label-blanked-identity-keys.csv (append-only: keep both sides).
2. Persons: no stop left. check:stream gives 355 new person ids and no published id lost, merged or redirected; the redirect 173057 -> 113211 (Seán Lynch) is kept by a row in person_id_confirmed_merges.csv. One published candidacy changes person: Kildare 1991, 408 votes, Brian MacUaid (118871) to Con Carr (131408). check:stream also lists 49 groups "with another person id": an artefact of renumbered ballots (id-changes.csv, beside the report's folder: wave48-2026-12-07/w48-roi-1974-99).
3. `data/elections/ni-local/name-review.csv` is out of date on main already (forename fills --check fails on 7d4a6e7b61 too): regenerate it.
4. Take a build slot and run `npm run rebuild -- --landing`.
5. Update the holdings register line on the ie-local books (1979-1999 extracted; 1974 has no counts).
6. Publishing, and the open-data upload to R2, need the owner's yes.

Decisions needed, not in the branch: who was elected at Longford 1991, Ardee, Limerick No. 4, Wexford and Thurles 1979; Baltinglass 1985; the 1999 polling day; twelve pinned people (evidence and recommendations in the report's follow-up section).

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
